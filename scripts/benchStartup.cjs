// Run from the repository root. Examples: node scripts/benchStartup.cjs dist/client 32 3
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const express = require('express');
const assert = require('node:assert/strict');
const [dir='dist/client', slowdown='32', count='3'] = process.argv.slice(2);

async function sample(browser,url) {
  const page = await browser.newPage({viewport:{width:800,height:480},hasTouch:true,serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  const c = await page.context().newCDPSession(page);
  await c.send('Emulation.setCPUThrottlingRate',{rate:+slowdown});
  await c.send('Emulation.setHardwareConcurrencyOverride',{hardwareConcurrency:2});
  await c.send('Network.enable');
  await c.send('Network.setCacheDisabled',{cacheDisabled:true});
  await c.send('Performance.enable');
  await page.addInitScript(() => {
    Object.defineProperty(navigator,'deviceMemory',{value:1});
    window.markUI = (selector,t0=0) => new Promise(resolve=>{
      const check=()=>{
        if (!document.querySelector(selector)) return;
        observer.disconnect();
        requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(Math.round(performance.now()-t0))));
      };
      const observer=new MutationObserver(check);
      observer.observe(document,{childList:true,subtree:true});
      check();
    });
    window.first = window.markUI('.rv-tablet, #speech-input');
  });
  await page.goto(url,{waitUntil:'commit'});
  await page.locator('.rv-tablet,#speech-input').first().waitFor({timeout:60000});
  const startup=await page.evaluate(()=>window.first);
  const info=await page.evaluate(()=>({
    jsKiB:Math.round(performance.getEntriesByType('resource').filter(r=>r.name.endsWith('.js')).reduce((n,r)=>n+r.decodedBodySize,0)/1024),
    limitMiB:Math.round(performance.memory.jsHeapSizeLimit/1048576)
  }));
  await c.send('Memory.simulatePressureNotification',{level:'critical'});
  await page.waitForTimeout(900);
  const studio=await page.getByRole('button',{name:'Estúdio',exact:true}).first().evaluate(b=>{
    const ready = window.markUI('#speech-input',performance.now());
    b.click();
    return ready;
  });
  await page.locator('#speech-input').fill('Teste do Estúdio em baixa memória');
  const perf=Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  assert.deepEqual(errors,[]);
  await page.close();
  return {startup,studio,...info,heapMiB:Math.round(perf.JSHeapUsedSize/1048576),scriptMs:Math.round(perf.ScriptDuration*1000),nodes:perf.Nodes};
}
(async()=>{
  const app=express();
  app.get('/api/capabilities',(_,res)=>res.json({tts:{},ai:{}}));
  app.use('/RoboVoice/',express.static(dir));
  const server=app.listen(0,'127.0.0.1');
  const browser=await chromium.launch({channel:'chrome',args:['--js-flags=--max-old-space-size=16 --max-semi-space-size=1','--enable-precise-memory-info','--disable-gpu']});
  try {
    const samples=[];
    console.log(browser.version(),dir,slowdown);
    for (let i=0;i<+count;i++) {
      const s=await sample(browser,'http://127.0.0.1:'+server.address().port+'/RoboVoice/');
      console.log(JSON.stringify(s));
      samples.push(s);
    }
    console.log('median',JSON.stringify(Object.fromEntries(Object.keys(samples[0]).map(k=>[k,samples.map(s=>s[k]).sort((a,b)=>a-b)[Math.floor(samples.length/2)]]))));
  } finally { await browser.close();server.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
