// Integration test against the extracted Windows build. No live provider or microphone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const root = path.resolve(process.env.RV_PACKAGE || 'desktop/out/RoboVoice');
const url = 'http://127.0.0.1:48763';
const password = process.env.RV_TEST_PASSWORD;
delete process.env.RV_TEST_PASSWORD;
assert.ok(password,'Defina RV_TEST_PASSWORD');
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'rvpc-'));
const env = {...process.env,LOCALAPPDATA:temp};
const run = (name,args,input) => execFileSync(path.join(root,name),args,{env,cwd:root,windowsHide:true,timeout:20000,encoding:'utf8',input});
function mcp(name,args={},expected=true){
  const req = (id,method,params) => JSON.stringify({id,jsonrpc:'2.0',method,params});
  const input = [req(1,'initialize',{protocolVersion:'2025-06-18',clientInfo:{name:'qa',version:'1'},capabilities:{}}),
    req(undefined,'notifications/initialized',{}),req(2,'tools/list',{}),req(3,'tools/call',{name,arguments:args})].join('\n')+'\n';
  const [hello,list,call] = run('RoboVoice-MCP.exe',[],input).trim().split('\n').map(s=>JSON.parse(s).result);
  assert.equal(hello.protocolVersion,'2025-06-18');
  assert.equal(list.tools.length,6);
  assert.equal(call.isError,!expected,name);
  return JSON.parse(call.content[0].text);
}
async function until(fn,label) {
  for(let i=0;i<25;i++) { if(await fn()) return;await delay(250); }
  throw Error('Tempo excedido em '+label);
}
const other = await fetch(url+'/pc-ping',{signal:AbortSignal.timeout(1000)}).catch(()=>null);
assert.ok(!other,'Feche a instância ativa do app antes do teste.');
execFileSync(path.join(root,'RoboVoice.exe'),['--server'],{env,cwd:root,stdio:'ignore',windowsHide:true,timeout:10000});
const browser=await chromium.launch({channel:'chrome'});
const ctx=await browser.newContext({viewport:{width:1366,height:860}});
const errors=[];
ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
const shot = async (p,name) => {
  if(process.env.RV_REVIEW) await p.screenshot({path:path.join(process.env.RV_REVIEW,'pc-'+name+'.png'),fullPage:true});
};
try {
  const main = await ctx.newPage();
  main.setDefaultTimeout(10000);
  await main.goto(url);
  await main.locator('#speech-input').fill('Verificação local do Estúdio.');
  await shot(main,'studio');
  await main.setViewportSize({width:800,height:480});
  await main.evaluate(()=>window.scrollTo(0,0));
  const speak=await main.getByRole('button',{name:'Sintetizar e falar'}).boundingBox();
  assert.ok(speak && speak.y >= 0 && speak.y+speak.height <= 480,'A fala precisa caber na primeira tela');
  await shot(main,'tablet');
  await main.setViewportSize({width:1366,height:860});
  assert.equal(await main.locator('a[href="/tester/"]').count(),1);
  const opening=ctx.waitForEvent('page');
  await main.getByText('Modo teste',{exact:true}).click();
  const p=await opening;
  p.setDefaultTimeout(9000);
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
  const bench=mcp('studio_benchmark',{rate:48000,seconds:10});
  assert.ok(bench.elapsedMs>0 && bench.speedup>0);
  console.log('DSP 10s',bench);
  for (const hz of [110,220,440,880,2000]) {
    const data=mcp('studio_probe',{hz});
    assert.ok(Math.abs(data.freqHz-hz)<5,JSON.stringify(data));
    assert.ok(!Object.hasOwn(data,'pcm'));
  }
  for (const [tool,args] of [['studio_configure',{gainDb:25}],['studio_run',{action:'record'}],['studio_probe',{hz:9999}],['studio_benchmark',{seconds:100}]]) mcp(tool,args,false);
  mcp('studio_configure',{gainDb:6,highpassHz:120});
  await until(async()=>await p.inputValue('#gainDb')==='6','ganho MCP');
  const metrics=()=>mcp('studio_metrics').metrics;
  for(const [action,observed] of [['latency',m=>m.latencyMs>0],['benchmark',m=>m.speedup>0],['analyze-tone',m=>m.freqHz>0],['pause',m=>m.paused===1],['resume',m=>m.paused===0]]) {
    mcp('studio_run',{action});
    await until(()=>observed(metrics()),action);
  }
  const report=mcp('studio_metrics');
  console.log('Painel',report.metrics.latencyMs,report.metrics.freqHz,'Estúdio',report.studio);
  await shot(p,'monitor');
  const tab=async id=>{await p.locator('nav a[href="#'+id+'"]').click();await p.locator('#'+id).waitFor();};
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
  await p.click('#lock');
  await p.waitForSelector('input[name=password]');
  await check('panel.js',401);
  mcp('studio_status',{},false);
  assert.ok(!fs.existsSync(path.join(temp,'RoboVoice','bridge.json')));
  assert.deepEqual(errors,[]);
  console.log('OK Windows, MCP e painel de testes');
} finally {
  await browser.close();
  fs.rmSync(temp,{recursive:true,force:true});
}
