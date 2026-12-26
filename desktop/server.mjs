import { catalog, controls, valid, validateCall } from './catalog.mjs';
import { openTablet,closeTablet,tabletStatus } from './tablet.mjs';
import { diagnosticTools, runDiagnostic } from './diagnostics.mjs';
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

const suiteFields = ['running','completed','total','passed','failed','elapsedMs','latencyMs','latencyP95Ms','speedup','cpuPct','frameP95Ms','fps','heapMB','maxPitchErrorHz','maxPeakDb','meanGainDb'];
const renderFields = ['fps','p95ms','medianMs','maxMs','frames','over50','durationMs','changes','heapMiB'];
function ingest(s,body) {
  if (body?.values) s.values=Object.fromEntries(Object.entries(body.values)
    .filter(([key,value])=>Object.hasOwn(controls,key)&&valid(value,controls[key])));
  if (body?.results) s.results=pick(body.results,suiteFields);
}
function expire(s) {
  const now=Date.now();
  for(const job of s.jobs.values()) {
    if ((job.state==='queued'||job.state==='running') && now>job.until) job.state='expired';
  }
  s.queue=s.queue.filter(cmd=>s.jobs.get(cmd.id)?.state==='queued');
}
async function startTablet(s,config) {
  if (s.starting || tabletStatus().config) return {error:'Encerre a simulação atual.'};
  s.starting=true;
  s.tabletKey=secret();
  s.tabletPoll=0;
  s.observed={};
  try {
    return await openTablet({ramMB:1024,storageGB:8,freeMB:256,cores:2,cpu:8,width:800,height:480,
      colors:'normal',stallMs:0,periodMs:3000,...config},s.tabletKey);
  } finally { s.starting=false; }
}
async function endTablet(s) {
  s.tabletKey=undefined; s.tabletPoll=0;
  for (const job of s.jobs.values()) {
    if(job.target==='tablet' && ['queued','running'].includes(job.state)) job.state='cancelled';
  }
  return closeTablet();
}
function dequeue(s,target) {
  expire(s);
  const i=s.queue.findIndex(cmd=>cmd.target===target);
  if(i<0) return {action:null};
  const [cmd]=s.queue.splice(i,1);
  const job=s.jobs.get(cmd.id);
  job.state='running';
  job.until=Date.now()+120000;
  return cmd;
}
function dispatch(session, name, args) {
  if (!validateCall(name,args)) fail();
  expire(session);
  const panel=Date.now()-session.lastPoll<12000;
  const target=tabletStatus().running?'tablet':'editor';
  const renderer=Date.now()-(target==='tablet'?session.tabletPoll:session.renderPoll)<12000;
  if(name==='studio_tablet') return startTablet(session,args);
  if(name==='studio_tablet_close') return endTablet(session);
  if(name==='studio_tablet_status') return {...tabletStatus(),observed:session.observed};
  if (name==='studio_status') return {version:'4.1.0',uptimeSec:Math.floor(process.uptime()),serverMB:Math.round(process.memoryUsage().rss/1048576),pending:session.queue.length,panel,renderer,tools:catalog.length};
  if (name==='studio_settings') return session.values;
  if (name==='studio_results') return {suite:session.results,render:session.render};
  if (name==='studio_timeline') return {samples:session.timeline.slice(-(args.limit??30))};
  if (name==='studio_command'||name==='studio_cancel') {
    const job=session.jobs.get(args.id);
    if(!job) return {error:'Comando desconhecido ou fora do histórico.'};
    if(name==='studio_cancel') {
      if(job.state!=='queued') return {error:'A ação já saiu da fila.'};
      job.state='cancelled';
      expire(session);
    }
    return job;
  }
  if (diagnosticTools.some(t=>t.name===name)) {
    if(session.testing) return {error:'Um diagnóstico já está em andamento.'};
    session.testing=true;
    return Promise.resolve().then(()=>runDiagnostic(name,args,{benchmark,analyze})).finally(()=>{session.testing=false;});
  }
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
  if (session.queue.length>=8) return {error:'Fila cheia.'};
  const editor=name==='studio_render'||name==='studio_storage';
  if(name==='studio_storage' && target!=='tablet') fail();
  if(editor ? !renderer : !panel) return {error:'Mantenha a janela de destino aberta e visível.'};
  let command;
  if (name==='studio_configure') {
    if(!Object.keys(args).length) fail();
    const proposed={...session.values,...args};
    config(proposed,proposed.rate??48000);
    command={action:'configure',config:args};
  } else if(name==='studio_render') {
    command={action:'render',field:args.field??'iris',frames:args.frames??80};
  } else if(name==='studio_storage') command={action:'storage',sizeMB:args.sizeMB};
  else if(name==='studio_run') command={action:args.action};
  else if(name==='studio_suite') command={action:'suite',preset:args.preset};
  else if(name==='studio_snapshot'||name==='studio_restore') command={action:name.slice(7)};
  else fail();
  const id=++session.sequence;
  if(session.jobs.size>=100) {
    const done=[...session.jobs.values()].find(job=>!['queued','running'].includes(job.state));
    if(!done) fail();
    session.jobs.delete(done.id);
  }
  command.target=editor?target:'panel';
  session.jobs.set(id,{id,target:command.target,action:command.action,state:'queued',until:Date.now()+16000});
  session.queue.push({...command,id});
  return {id,queued:true,expiresInMs:16000};
}

let active;
function lock() {
  const old = active;
  active = undefined;
  if(old?.tabletKey) void endTablet(old).catch(()=>undefined);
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
    if (Date.now()-last > (process.env.ROBOVOICE_QA==='1' ? 30000 : 180000)) process.exit(0);
  },10000).unref();
  app.use((req,res,next) => {
    if (req.headers.host !== '127.0.0.1:48763' || (req.headers.origin && req.headers.origin !== origin)
        || req.headers['sec-fetch-site'] === 'cross-site' || (req.method === 'POST' && req.headers.origin !== origin)) return res.sendStatus(403);
    last = Date.now();
    next();
  });
  app.get('/pc-ping',(_req,res) => res.set('Cache-Control','no-store').send('RoboVoice-PC-4.1.0'));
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
      active = { id:secret(), expires:Date.now()+8*3600000, metrics:{}, values:{}, results:{}, render:{}, jobs:new Map(), sequence:0, timeline:[], renderPoll:0, time:0, queue:[], lastPoll:0, lastSeen:Date.now() };
      if (req.body.mcp === 'on') await openBridge(active);
      res.cookie('rvtest',active.id,{path:'/tester',httpOnly:true,sameSite:'strict'}).redirect(303,'/tester/');
    } catch {
      lock();
      res.status(503).send(login('Falha ao iniciar a sessão local.'));
    } finally { checking = false; }
  });
  panel.use((req,res,next) => {
    if(active?.tabletKey && active.expires>Date.now() && req.headers['x-robovoice-tablet']===active.tabletKey &&
        (req.path==='/render'||req.path==='/ack')) {
      res.locals.session=active;
      res.locals.tablet=true;
      return next();
    }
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
  panel.post('/lock',(req,res) => {
    lock();
    if (process.env.ROBOVOICE_QA==='1' && req.headers['x-qa-end']==='1') {
      setTimeout(()=>process.exit(0),500).unref();
    }
    res.clearCookie('rvtest',{path:'/tester'}).sendStatus(204);
  });
  panel.post('/metrics',express.json({limit:16384}),(req,res) => {
    const s = res.locals.session;
    s.metrics = pick(req.body,metrics);
    ingest(s,req.body);
    s.time = Date.now();
    s.timeline.push({time:s.time,...pick(s.metrics,['fps','frameP95Ms','heapMB','lagMs','longTasks','latencyMs','cpuPct'])});
    if (s.timeline.length>60) s.timeline.shift();
    res.sendStatus(204);
  });
  panel.get('/commands',(_req,res) => {
    active.lastPoll = Date.now();
    res.json({...dequeue(active,'panel'),studio});
  });
  panel.get('/tablet',(_req,res)=>res.json(tabletStatus()));
  panel.post('/tablet',express.json({limit:2048}),async(req,res)=>{
    try {
      const state=await startTablet(res.locals.session,req.body);
      res.status(state.error?409:200).json(state);
    } catch { res.status(400).json({error:'Não foi possível abrir o simulador.'}); }
  });
  panel.post('/tablet/close',async(_req,res)=>{
    try {res.json(await endTablet(res.locals.session));}
    catch { res.sendStatus(500); }
  });
  panel.get('/render',(req,res)=>{
    if (res.locals.tablet) {
      active.tabletPoll=Date.now();
      const fields=['ramMB','cores','width','height','freeMB','storageGB','stalls','blockedMs','colorsApplied'];
      active.observed=pick(Object.fromEntries(fields.map(k=>[k,Number(req.query[k])])),fields);
    } else active.renderPoll=Date.now();
    res.json(dequeue(active,res.locals.tablet?'tablet':'editor'));
  });
  panel.post('/ack',express.json({limit:16384}),(req,res)=>{
    const s=res.locals.session;
    expire(s);
    const job=s.jobs.get(req.body?.id);
    if(!job || (job.target==='tablet')!==!!res.locals.tablet || job.state!=='running' || typeof req.body.ok!=='boolean') return res.sendStatus(409);
    job.state=req.body.ok?'done':'failed';
    job.finished=Date.now();
    if(job.action==='storage') job.result=pick(req.body.results,['sizeMB','freeMB','wouldFit']);
    else if(job.action==='render') {
      job.result=pick(req.body.results,renderFields);
      s.render={...job.result,id:job.id,ok:req.body.ok};
    } else {
      ingest(s,req.body);
      if(job.action==='suite') job.result=s.results;
    }
    res.sendStatus(204);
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
        if (await res.text() === 'RoboVoice-PC-4.1.0') return process.stdout.write('READY\n', () => process.exit(0));
      } catch { /* A different service is using the port. */ }
    }
    process.exit(1);
  });
}
