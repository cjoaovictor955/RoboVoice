// Integration test against the extracted Windows build. No live provider or microphone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const root = path.resolve(process.env.RV_PACKAGE || 'desktop/out/RoboVoice');
const url = 'http://127.0.0.1:48763';
const password = process.env.RV_TEST_PASSWORD;
delete process.env.RV_TEST_PASSWORD;
assert.ok(password,'Defina RV_TEST_PASSWORD');
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'rvpc-'));
const env = {...process.env,LOCALAPPDATA:temp,TEMP:temp,TMP:temp};
const called = new Set();
const run = (name,args,input) => execFileSync(path.join(root,name),args,{env,cwd:root,windowsHide:true,timeout:20000,encoding:'utf8',input});
function mcp(name,args={},expected=true){
  const req = (id,method,params) => JSON.stringify({id,jsonrpc:'2.0',method,params});
  const input = [req(1,'initialize',{protocolVersion:'2025-06-18',clientInfo:{name:'qa',version:'1'},capabilities:{}}),
    req(undefined,'notifications/initialized',{}),req(2,'tools/list',{}),req(3,'tools/call',{name,arguments:args})].join('\n')+'\n';
  const [hello,list,call] = run('RoboVoice-MCP.exe',[],input).trim().split('\n').map(s=>JSON.parse(s).result);
  assert.equal(hello.protocolVersion,'2025-06-18');
  assert.equal(list.tools.length,31);
  assert.equal(new Set(list.tools.map(t=>t.name)).size,31);
  if (expected) called.add(name);
  assert.equal(call.isError,!expected,name+' '+(call.isError?call.content[0].text:''));
  return JSON.parse(call.content[0].text);
}
async function until(fn,label) {
  for(let i=0;i<160;i++) { if(await fn()) return;await delay(250); }
  throw Error('Tempo excedido em '+label);
}
const other = await fetch(url+'/pc-ping',{signal:AbortSignal.timeout(1000)}).catch(()=>null);
assert.ok(!other,'Feche a instância ativa do app antes do teste.');
const launch=spawnSync(path.join(root,'RoboVoice.exe'),['--tester','--qa-window'],{env,cwd:root,stdio:'ignore',timeout:18000});
assert.equal(launch.status,0,'Falha no iniciador do Windows');
const portFile=path.join(temp,'rvqa-'+launch.pid,'DevToolsActivePort');
await until(()=>fs.existsSync(portFile),'janela do aplicativo');
const port=Number(fs.readFileSync(portFile,'utf8').split(/\r?\n/)[0]);
assert.ok(port>0 && port<65536);
const browser=await chromium.connectOverCDP('http://127.0.0.1:'+port);
const ctx=browser.contexts()[0];
const p=ctx.pages()[0] || await ctx.waitForEvent('page');
p.setDefaultTimeout(15000);
await p.waitForURL(url+'/tester/');
console.log('Janela Windows aberta',await p.title());
const errors=[];
ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
const shot = async (p,name) => {
  if(process.env.RV_REVIEW) await p.screenshot({path:path.join(process.env.RV_REVIEW,'pc-'+name+'.png'),fullPage:true});
};
try {
  p.on("pageerror",e=>errors.push(e.message));
  const main = await ctx.newPage();
  await main.setViewportSize({width:1366,height:860});
  main.setDefaultTimeout(10000);
  await main.goto(url);
  const version=JSON.parse(fs.readFileSync(path.join(root,'dist/client/app-version.json'),'utf8'));
  assert.deepEqual(await (await main.request.get(url+'/app-version.json')).json(),version);
  assert.equal((await main.request.get(url+'/pc-ping')).status(),200);
  console.log('Versão e build conferidos',version);
  await main.locator('#speech-input').fill('Verificação local do Estúdio.');
  await shot(main,'studio');
  await main.setViewportSize({width:800,height:480});
  await main.evaluate(()=>window.scrollTo(0,0));
  const speak=await main.getByRole('button',{name:'Sintetizar e falar'}).boundingBox();
  assert.ok(speak && speak.y >= 0 && speak.y+speak.height <= 480,'A fala precisa caber na primeira tela');
  await shot(main,'tablet');
  await main.setViewportSize({width:1366,height:860});
  assert.equal(await main.locator('a[href="/tester/"]').count(),1);
  await p.bringToFront();
  await p.setViewportSize({width:1366,height:860});
  await p.waitForSelector('input[name=password]');
  await shot(p,'login');
  const api='/tester/';
  const check = async (resource,code) => assert.equal((await p.request.get(url+api+resource)).status(),code);
  await check('panel.js',401);
  await check('bench',401);
  mcp('studio_status',{},false);
  const post = await p.request.post(url+api+'unlock',{headers:{origin:'https://example.org'},form:{password:'fake'}});
  assert.equal(post.status(),403);
  const enter = async (value,allow) => {
    await p.fill('input[name=password]',value);
    if (allow) await p.check('input[name=mcp]');
    await p.locator('form button').click();
  };
  await enter('senha-incorreta',false);
  await p.getByText('Senha incorreta.').waitFor();
  await enter(password,false);
  await p.locator('#lock').waitFor();
  mcp('studio_status',{},false);
  await p.click('#lock');
  await enter(password,true);
  await p.locator('#connection').filter({hasText:'MCP ativo'}).waitFor();
  console.log('Windows + Estúdio + bloqueio + login + MCP opcional OK',mcp('studio_status'));
  await until(()=>mcp('studio_metrics').studio?.startupMs>0,'tempo do Estúdio');
  await check('bench',403);
  const cmd=async (name,args={})=>{
    const {id}=mcp('studio_'+name,args);
    let status;
    await until(()=>{ status=mcp('studio_command',{id});return !['running','queued'].includes(status.state); },name);
    assert.equal(status.state,'done',JSON.stringify(status));
    return status.result;
  };
  for (const name of ['integrity','system','memory','event_loop','frequency_sweep','gain','noise','clipping','gate','limiter','regression','batch_benchmark']){
    const result=mcp('studio_'+name);
    assert.ok(Object.keys(result).length && result.ok!==false,JSON.stringify(result));
    console.log(name,JSON.stringify(result).slice(0,105));
  }
  await until(()=>Object.keys(mcp('studio_settings')).length>=84,'registro de parâmetros');
  const draft=mcp('studio_settings');
  console.log('Parâmetros recebidos',Object.keys(draft).length);
  await cmd('snapshot');
  await cmd('configure',{iris:79,eyeStyle:'capsule',pitch:1.25,tone:660,signal:'sine',speedRate:1.1,rate:24000,tintLeftEye:'#7055cc',useLeftEye:true});
  assert.equal(mcp('studio_settings').iris,79);
  await cmd('restore');
  assert.deepEqual(mcp('studio_settings'),draft);
  mcp('studio_configure',{apiKey:'teste'},false);
  mcp('studio_configure',{eyeStyle:'inválido'},false);
  mcp('studio_render',{frames:300},false);
  mcp('studio_tablet',{cpu:500},false);
  await cmd('run',{action:'reset-metrics'});
  const queued=mcp('studio_snapshot');
  assert.equal(mcp('studio_cancel',{id:queued.id}).state,'cancelled');
  const bench=mcp('studio_benchmark',{rate:48000,seconds:10});
  assert.ok(bench.elapsedMs>0 && bench.speedup>0);
  console.log('DSP 10s',bench);
  for (const hz of [110,220,440,880,2000]) {
    const data=mcp('studio_probe',{hz});
    assert.ok(Math.abs(data.freqHz-hz)<5,JSON.stringify(data));
    assert.ok(!Object.hasOwn(data,'pcm'));
  }
  for (const [tool,args] of [['studio_configure',{gainDb:25}],['studio_run',{action:'record'}],['studio_probe',{hz:9999}],['studio_benchmark',{seconds:100}]]) mcp(tool,args,false);
  await cmd('configure',{gainDb:6,highpassHz:120});
  await until(async()=>await p.inputValue('#gainDb')==='6','ganho MCP');
  const metrics=()=>mcp('studio_metrics').metrics;
  for(const [action,observed] of [['latency',m=>m.latencyMs>0],['benchmark',m=>m.speedup>0],['analyze-tone',m=>m.freqHz>0],['pause',m=>m.paused===1],['resume',m=>m.paused===0]]) {
    await cmd('run',{action});
    await until(()=>observed(metrics()),action);
  }
  const report=mcp('studio_metrics');
  console.log('Painel',report.metrics.latencyMs,report.metrics.freqHz,'Estúdio',report.studio);
  await shot(p,'monitor');
  const tab=async id=>{await p.locator('nav a[href="#'+id+'"]').click();await p.locator('#'+id).waitFor();};
  await tab('bancada');
  for(const preset of ['quick','audio','performance','full']){
    const row=await cmd('suite',{preset});
    assert.equal(row.passed,row.total);
    console.log('Bancada',preset,row.passed,row.total);
    if(preset==='quick')await p.click('#setReference');
  }
  assert.ok(mcp('studio_results').suite.total>0);
  assert.ok(mcp('studio_timeline',{limit:10}).samples.length>0);
  await shot(p,'bancada');
  await tab('tablet');
  await shot(p,'simulator');
  for (const [ramMB,storageGB,cpu,colors,stallMs,width,height] of [
    [1536,16,4,'warm',0,800,480],[1024,8,12,'washed',90,800,480],
    [512,8,20,'rgb565',160,800,480],[512,8,32,'washed',400,480,320]
  ]) {
    const state=mcp('studio_tablet',{ramMB,storageGB,cpu,colors,stallMs,width,height,cores:1,periodMs:1500,freeMB:32});
    assert.ok(state.running&&state.cpuApplied&&state.pressureApplied);
    await until(()=>mcp('studio_tablet_status').observed?.width===width,'inicialização do tablet');
    const stats=await cmd('render',{field:'iris',frames:40});
    assert.ok(stats.changes>=32);
    assert.equal((await cmd('storage',{sizeMB:4})).wouldFit,1);
    assert.equal((await cmd('storage',{sizeMB:64})).wouldFit,0);
    const {observed}=mcp('studio_tablet_status');
    console.log('Tablet',ramMB,cpu,state.heapMB,JSON.stringify(stats),JSON.stringify(observed));
    assert.equal(observed.storageGB,storageGB);
    assert.equal(observed.ramMB,ramMB);
    assert.equal(observed.cores,1);
    assert.equal(observed.colorsApplied,1);
    assert.equal(observed.height,height);
    if(stallMs)assert.ok(observed.stalls>0);
    const profile=fs.readdirSync(temp).find(name=>name.startsWith('RoboVoice-tablet-'));
    const tabletPort=Number(fs.readFileSync(path.join(temp,profile,'DevToolsActivePort'),'utf8').split('\n')[0]);
    assert.ok(tabletPort>0 && tabletPort<65536);
    const sim=await chromium.connectOverCDP('http://127.0.0.1:'+tabletPort);
    const screen=sim.contexts()[0].pages()[0];
    screen.on('pageerror',e=>errors.push(e.message));
    assert.equal(screen.url(),url+'/?diagnostico=1&tablet=1');
    await screen.locator('#tune-eyeWidth').waitFor();
    const preview=await screen.locator('.rv-screen').boundingBox();
    const fields=await screen.locator('.rv-fields').boundingBox();
    assert.ok(preview.height>=90 && fields.height>=90,JSON.stringify({width,height,preview,fields}));
    await shot(screen,'editor'+cpu);
    await screen.getByRole('button',{name:'Simular Estúdio'}).click();
    await screen.locator('#speech-input').fill('Teste em resolução baixa');
    assert.equal(await screen.locator('#speech-input').inputValue(),'Teste em resolução baixa');
    await screen.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await shot(screen,'estudio'+cpu);
    await screen.getByRole('button',{name:'Voltar ao teste'}).click();
    await screen.locator('#tune-eyeWidth').waitFor();
    assert.equal(mcp('studio_tablet_close').running,false);
    await p.bringToFront();
  }
  await tab('sinal');
  await p.selectOption('#signal','sine');
  for (const rate of [16000,24000,44100,48000]) {
    await p.selectOption('#rate',String(rate));
    await p.click('#generate');
    const done=p.waitForResponse(r=>r.url().includes('/analyze?'));
    await p.click('#analyze');
    const response=await done;
    assert.ok(response.ok());
    const data=await response.json();
    assert.equal(Buffer.from(data.pcm,'base64').length,rate*4);
    assert.ok(Math.abs(data.freqHz-440)<5);
  }
  await shot(p,'sinal');
  await tab('voz');await shot(p,'voz');
  await tab('rosto');
  await p.selectOption('#eyeStyle','capsule');
  await p.click('#save');
  await shot(p,'rosto');
  await main.waitForSelector('.rv-tablet-eye[data-eye=capsule]');
  await main.reload();
  await main.waitForSelector('.rv-tablet-eye[data-eye=capsule]');
  await shot(main,'custom');
  await p.bringToFront();
  await tab('eventos');await shot(p,'eventos');
  const down=p.waitForEvent('download');
  await p.click('#export');
  const file=await (await down).path();
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.ok(Object.keys(data.values).length>=40);
  assert.ok(!JSON.stringify(data).includes(password));
  console.log('Ajustes',Object.keys(data.values).length);
  await p.setInputFiles('#file',file);
  assert.equal(called.size,31,'Cobertura de ferramentas MCP');
  console.log('Ferramentas MCP',called.size);
  await p.click('#lock');
  await p.waitForSelector('input[name=password]');
  await check('panel.js',401);
  mcp('studio_status',{},false);
  assert.ok(!fs.existsSync(path.join(temp,'RoboVoice','bridge.json')));
  assert.deepEqual(errors,[]);
} finally {
  try {
    if (!await p.locator('input[name=password]').count()) await p.click('#lock',{timeout:2500});
    await p.waitForSelector('input[name=password]',{timeout:3000});
    await p.fill('input[name=password]',password);
    await p.locator('form button').click();
    await p.waitForSelector('#lock',{timeout:3000});
    await p.evaluate(()=>fetch('/tester/lock',{method:'POST',headers:{'X-RoboVoice':'1','X-QA-End':'1'}}));
  } finally {
    await (await browser.newBrowserCDPSession()).send('Browser.close').catch(()=>undefined);
    await browser.close();
    // Chromium helpers may keep profile files locked briefly after the window closes.
    await delay(1500);
    await fs.promises.rm(temp,{recursive:true,force:true,maxRetries:12,retryDelay:200});
  }
}
console.log('OK Windows, MCP, painel de testes e limpeza do perfil');
