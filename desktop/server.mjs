import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const origin = 'http://127.0.0.1:48763';
const secret = () => randomBytes(32).toString('hex');
const runtime = path.resolve('runtime');
const profile = path.join(process.env.LOCALAPPDATA || '.', 'RoboVoice');
const bridgePath = path.join(profile, 'bridge.json');
const fields = {
  gainDb: [0,-24,24], gateDb: [-50,-90,-10], highpassHz: [80,0,2000],
  lowpassHz: [0,0,20000], limiterDb: [-1,-24,0], gateReductionDb: [18,0,80], voiceMarginDb: [8,1,40],
};
const audioKeys = ['peakDb','rmsDb','noiseDb','clipFraction','vad','freqHz','snrDb','outPeakDb','outRmsDb','gateGainDb','limiterGainDb','zeroCrossingHz'];
const benchKeys = ['elapsedMs','speedup','cpuPct','checksum'];
const metrics = [...audioKeys,...benchKeys,...Object.keys(fields),'fps','frameP95Ms','heapMB','lagMs','longTasks','latencyMs','rate','paused','speechStartMs','recognitionFirstMs'];
const studioFields = ['startupMs','studioMs','typingMs','heapMB','nodes'];
let studio = {};
const pick = (data, keys) => Object.fromEntries(keys.filter(k => Number.isFinite(data?.[k])).map(k => [k,data[k]]));
const fail = (msg = 'Parâmetros inválidos.') => { throw new Error(msg); };
function number(value, [fallback, min, max], integer = false) {
  if (value === undefined) return fallback;
  if (typeof value === 'string' && value.trim()) value = Number(value);
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) fail();
  return value;
}
function config(data, rate) {
  const result = Object.fromEntries(Object.entries(fields).map(([key, range]) => [key,number(data[key],range)]));
  const {highpassHz,lowpassHz} = result;
  if (Math.max(highpassHz, lowpassHz) > rate * .45 || (lowpassHz && highpassHz >= lowpassHz)) fail();
  return result;
}
let busy = 0;
async function native(args, keys, pcm) {
  if (busy >= 3) fail('Processador ocupado.');
  busy++;
  try {
    const out = await new Promise((resolve,reject) => {
      const child = execFile(path.join(runtime,'rvtool.exe'),args.map(String),
        { windowsHide:true, encoding:'buffer', timeout:10000, maxBuffer:200000 },
        (err, data) => err ? reject(new Error('Falha no processador nativo.')) : resolve(data));
      child.stdin.on('error', reject);
      child.stdin.end(pcm);
    });
    const offset = keys.length * 4;
    if (out.length !== offset + (pcm?.length || 0)) fail('Resposta de áudio incompleta.');
    const result = Object.fromEntries(keys.map((k,i) => [k,out.readFloatLE(4*i)]));
    if (!Object.values(result).every(Number.isFinite)) fail('Medição inválida.');
    if (pcm) result.pcm = out.toString('base64',offset);
    return result;
  } finally { busy--; }
}
const sampleRate = args => number(args.rate,[48000,8000,96000],true);
const benchmark = args => native(['bench',sampleRate(args),number(args.seconds,[3,1,60],true)],benchKeys);
function analyze(args, pcm) {
  if (!Buffer.isBuffer(pcm) || !pcm.length || pcm.length % 2 || pcm.length > 192000) fail();
  const rate = sampleRate(args);
  return native(['analyze',rate,...Object.values(config(args,rate))],audioKeys,pcm);
}

function dispatch(session, name, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) fail();
  const allowed = {studio_status:[],studio_metrics:[],studio_benchmark:['seconds','rate'],studio_probe:['hz','gainDb'],
    studio_run:['action'],studio_configure:Object.keys(fields)};
  if (!Object.hasOwn(allowed,name) || Object.keys(args).some(k => !allowed[name].includes(k))) fail();
  if (name === 'studio_status') return {version:'4.0.0',uptimeSec:Math.floor(process.uptime()),serverMB:Math.round(process.memoryUsage().rss/1048576),pending:session.queue.length};
  if (name === 'studio_metrics') return {ageMs:session.time ? Date.now()-session.time : null,metrics:session.metrics,studio};
  if (name === 'studio_benchmark') return benchmark(args);
  if (name === 'studio_probe') {
    const hz = number(args.hz,[440,80,3000],true);
    const tone = Buffer.alloc(96000);
    for (let i=0;i<48000;i++) tone.writeInt16LE(Math.round(12000*Math.sin(2*Math.PI*i*hz/48000)),i*2);
    return analyze({gainDb:args.gainDb},tone).then(data => ({
      ...pick(data,audioKeys), freqHz: hz > 1200 ? data.zeroCrossingHz : data.freqHz, sourceHz:hz,
    }));
  }
  if (session.queue.length >= 8 || Date.now() - session.lastPoll > 12000) fail('Abra o painel para receber comandos.');
  if (name === 'studio_configure') {
    const patch = pick(args,Object.keys(fields));
    if (Object.keys(patch).length !== Object.keys(args).length || !Object.keys(patch).length) fail();
    config({...pick(session.metrics,Object.keys(fields)),...patch},session.metrics.rate ?? 48000);
    session.queue.push({action:'configure',config:patch});
  } else {
    if (!['benchmark','latency','analyze-tone','reset-metrics','pause','resume'].includes(args.action)) fail();
    session.queue.push({action:args.action});
  }
  const command = session.queue.at(-1);
  command.until = Date.now()+16000;
  return {queued:true,expiresInMs:16000};
}

let active;
function lock() {
  const old = active;
  active = undefined;
  if (old?.server) {
    old.server.close();
    if (fs.existsSync(bridgePath)) fs.unlinkSync(bridgePath);
  }
}
async function openBridge(session) {
  const token = secret();
  const server = net.createServer(socket => {
    socket.on('error', () => socket.destroy());
    socket.setTimeout(15000, () => socket.destroy());
    let line = '';
    socket.setEncoding('utf8').on('data', async chunk => {
      line += chunk;
      if (line.length > 8192) return socket.destroy();
      if (!line.includes('\n')) return;
      socket.pause();
      try {
        const request = JSON.parse(line);
        if (active !== session || request.token !== token || session.expires < Date.now()) return socket.destroy();
        const result = await dispatch(session, request.name, request.args);
        if (active === session) socket.end(JSON.stringify(result)+'\n');
        else socket.destroy();
      } catch { socket.end('{"error":"Falha ou argumentos inválidos. Verifique o painel e os limites."}\n'); }
    });
  });
  server.maxConnections = 8;
  await new Promise((resolve,reject) => server.once('error',reject).listen(0,'127.0.0.1',resolve));
  if (active !== session) { server.close(); fail(); }
  session.server = server;
  fs.mkdirSync(profile,{recursive:true});
  fs.writeFileSync(bridgePath,JSON.stringify({token,port:server.address().port}),{mode:0o600});
}

function login(message = '') {
  return '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>RoboVoice · Modo teste</title>'+
    '<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{color:#e3edf5;background:#080e17;font:16px/1.5 system-ui;display:grid;place-items:center;min-height:100svh;margin:0}main{width:min(84vw,350px);padding:32px;background:#101b2a;border:1px solid #283b51;border-radius:18px}small,a{color:#62dbcf}h1{margin:.4em 0}p{color:#fdb490}input[type=password],button{border-radius:9px;padding:14px;font:inherit;width:100%;box-sizing:border-box;margin:8px 0 20px}input{accent-color:#62dbcf}input[type=password]{background:#080f1b;color:white;border:1px solid #60748a}button{margin-top:22px;background:#62dbcf;border:none;color:#08181f;font-weight:700;cursor:pointer}</style>'+
    '<script src="/tester/keepalive.js"></script><main><small>ROBOVOICE &nbsp; / &nbsp; PC</small><h1>Modo teste</h1><p role="alert">'+message+
    '</p><form method="post" action="/tester/unlock"><label>Senha do laboratório<input name="password" type="password" autocomplete="off" maxlength="128" required autofocus></label>'+
    '<label><input type="checkbox" name="mcp"> Permitir MCP local nesta sessão</label><button>Entrar</button></form><a href="/">Voltar ao Estúdio</a></main></html>';
}
export function installDesktop(app) {
  const verifier = JSON.parse(fs.readFileSync(path.join(runtime,'lock.json'),'utf8'));
  let last = Date.now(), tries = 0, until = 0, checking = false;
  process.on('exit',lock);
  setInterval(() => {
    if (active && (active.expires < Date.now() || Date.now() - active.lastSeen > 150000)) lock();
    if (Date.now()-last > 180000) process.exit(0);
  },10000).unref();
  app.use((req,res,next) => {
    if (req.headers.host !== '127.0.0.1:48763' || (req.headers.origin && req.headers.origin !== origin)
        || req.headers['sec-fetch-site'] === 'cross-site' || (req.method === 'POST' && req.headers.origin !== origin)) return res.sendStatus(403);
    last = Date.now();
    next();
  });
  app.get('/pc-ping',(_req,res) => res.set('Cache-Control','no-store').send('RoboVoice-PC-4'));
  app.post('/pc-metrics',express.json({limit:1024}),(req,res) => {
    studio = { ...pick(req.body,studioFields), updated:Date.now() };
    res.sendStatus(204);
  });
  app.use('/api/project',(_req,res) => res.sendStatus(404));
  const panel = express.Router();
  app.use('/tester',panel);
  panel.use((_req,res,next) => {
    res.set({'Referrer-Policy':'same-origin','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'"});
    next();
  });
  panel.get('/keepalive.js',(_req,res)=>res.type('js').send("setInterval(()=>fetch('/pc-ping').catch(()=>{}),30000);"));
  panel.post('/unlock',express.urlencoded({extended:false,limit:1024}),async (req,res) => {
    if (checking || Date.now() < until) return res.status(429).send(login('Aguarde um minuto e tente novamente.'));
    checking = true;
    try {
      const key = await promisify(scrypt)(String(req.body?.password || ''),verifier.salt,32);
      if (!timingSafeEqual(key,Buffer.from(verifier.digest,'hex'))) {
        if (++tries >= 5) { until = Date.now()+60000; tries = 0; }
        return res.status(401).send(login('Senha incorreta.'));
      }
      tries = 0;
      lock();
      active = { id:secret(), expires:Date.now()+8*3600000, metrics:{}, time:0, queue:[], lastPoll:0, lastSeen:Date.now() };
      if (req.body.mcp === 'on') await openBridge(active);
      res.cookie('rvtest',active.id,{path:'/tester',httpOnly:true,sameSite:'strict'}).redirect(303,'/tester/');
    } catch {
      lock();
      res.status(503).send(login('Falha ao iniciar a sessão local.'));
    } finally { checking = false; }
  });
  panel.use((req,res,next) => {
    if (!active || active.expires <= Date.now() || !req.headers.cookie?.split(/;\s*/).includes('rvtest='+active.id)) {
      if (req.method === 'GET' && req.path === '/') return res.send(login());
      return res.sendStatus(401);
    }
    active.lastSeen = Date.now();
    res.locals.session = active;
    next();
  });
  panel.get('/ping',(_req,res) => res.set('X-RoboVoice-MCP',active.server?'1':'0').sendStatus(204));
  panel.use(express.static(path.join(runtime,'panel')));
  panel.use((req,res,next) => req.headers['x-robovoice'] === '1' ? next() : res.sendStatus(403));
  panel.post('/lock',(_req,res) => { lock(); res.clearCookie('rvtest',{path:'/tester'}).sendStatus(204); });
  panel.post('/metrics',express.json({limit:4096}),(req,res) => {
    const s = res.locals.session;
    s.metrics = pick(req.body,metrics);
    s.time = Date.now();
    res.sendStatus(204);
  });
  panel.get('/commands',(_req,res) => {
    active.lastPoll = Date.now();
    while (active.queue.length && active.queue[0].until < active.lastPoll) active.queue.shift();
    res.json({ ...active.queue.shift() || {action:null}, studio });
  });
  const measure = fn => async (req,res) => {
    try { res.json(await fn(req.query,req.body)); }
    catch { res.status(400).json({error:'Confira o áudio, os limites e o processador nativo.'}); }
  };
  panel.get('/bench',measure(benchmark));
  panel.post('/analyze',express.raw({limit:192000,type:()=>true,inflate:false}),measure(analyze));
  panel.use((_req,res) => res.sendStatus(404));
  panel.use((_error,_req,res,_next) => res.sendStatus(400));
}
export function reportDesktopStart(server) {
  server.once('listening', () => process.stdout.write('READY\n'));
  server.once('error',async error => {
    if (error.code === 'EADDRINUSE') {
      try {
        const res = await fetch(origin+'/pc-ping',{signal:AbortSignal.timeout(1500),redirect:'error'});
        if (await res.text() === 'RoboVoice-PC-4') return process.stdout.write('READY\n', () => process.exit(0));
      } catch { /* A different service is using the port. */ }
    }
    process.exit(1);
  });
}
