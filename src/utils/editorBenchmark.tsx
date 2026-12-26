import { useRef, useState, useEffect } from 'react';
import { FaceWorkshop } from '../components/FaceWorkshop';
import { PRESET_AVATARS } from './presets';
import { createDefaultConversationAppearance } from './conversationAppearance';
import App from '../App';

type Tablet = {ramMB:number;storageGB:number;freeMB:number;cpu:number;stallMs:number;periodMs:number;colors:string};
const host = window as Window & {__RV_TABLET__?:Tablet;__RV_TABLET_KEY__?:string};
const tablet=host.__RV_TABLET__;
const stalls={stalls:0,blockedMs:0};
async function observed() {
  const {quota=0,usage=0}=await navigator.storage.estimate();
  return new URLSearchParams(Object.entries({
    ...stalls,ramMB:((navigator as Navigator & {deviceMemory?:number}).deviceMemory??0)*1024,
    cores:navigator.hardwareConcurrency,width:innerWidth,height:innerHeight,storageGB:quota/1073741824,
    freeMB:(quota-usage)/1048576,colorsApplied:Number(getComputedStyle(document.body).filter!=='none')
  }).map(([k,v])=>[k,String(v)])).toString();
}
const original=createDefaultConversationAppearance();
const frame=()=>new Promise<number>(resolve=>requestAnimationFrame(()=>resolve(performance.now())));
const fields=['iris','pupil','ring','sectors','eyeWidth','eyeHeight','eyeTilt'];

async function measure(field:string, frames:number) {
  if(!fields.includes(field)||!Number.isInteger(frames)||frames<20||frames>160) throw Error();
  const tab=[...document.querySelectorAll<HTMLButtonElement>('.rv-inspector nav button')].find(b=>b.textContent===(field.startsWith('eye')?'Olhos':'Íris'));
  tab?.click();
  await frame();await frame();
  const input=document.querySelector<HTMLInputElement>('#tune-'+field);
  if(!input) throw Error();
  const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!;
  const times:number[]=[];
  let changes=0;
  const start=performance.now();
  let previous=await frame();
  for(let i=-10;i<frames;i++) {
    if(document.hidden || !input.isConnected || performance.now()-start>90000) throw Error();
    const step=10-Math.abs(10-((i+20)%20));
    const old=input.value;
    set.call(input,Number(input.min)+step*(Number(input.max)-Number(input.min))/10);
    input.dispatchEvent(new Event('input',{bubbles:true}));
    const now=await frame();
    if(i>=0) {times.push(now-previous); if(input.value!==old) changes++;}
    previous=now;
  }
  input.dispatchEvent(new Event('pointerup',{bubbles:true}));
  if(changes<frames*.8) throw Error();
  const durationMs=times.reduce((a,b)=>a+b);
  times.sort((a,b)=>a-b);
  return {frames,changes,durationMs:Math.round(durationMs),fps:Math.round(frames*1000/durationMs),
    medianMs:Math.round(times[Math.floor(frames/2)]),p95ms:Math.round(times[Math.ceil(frames*.95)-1]),
    maxMs:Math.round(times[frames-1]),over50:times.filter(v=>v>50).length};
}

// Disk budget only in the disposable test profile. Never fill the host disk.
function applyTablet(config:Tablet) {
  const capacity=config.freeMB*1048576;
  const proto=Storage.prototype;
  const write=proto.setItem;
  const used=()=>Object.keys(localStorage).reduce((n,k)=>n+2*(k.length+(localStorage.getItem(k)?.length??0)),0);
  proto.setItem=function(key,value) {
    if(this===localStorage){
      const prev=this.getItem(key);
      const size=used()+2*(String(value).length+(prev===null?key.length:-prev.length));
      if(size>capacity) throw new DOMException('Sem espaço no perfil de teste','QuotaExceededError');
    }
    write.call(this,key,value);
  };
  if(navigator.storage) Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>{
    const quota=config.storageGB*1073741824;
    return {quota,usage:quota-capacity+used()};
  }});
  const filter = config.colors==='washed'?'saturate(.35) contrast(.65) brightness(1.1)':config.colors==='warm'?'sepia(.55) saturate(1.4)':config.colors==='rgb565'?'url(#rv565)':'';
  document.body.style.filter=filter;
  let stalled=0;
  const timer=window.setInterval(()=>{
    if(document.hidden||!config.stallMs||stalled>=50) return;
    const stop=performance.now()+Math.min(config.stallMs,400);
    // Deliberate main-thread delay, bounded to this isolated renderer.
    while(performance.now()<stop) { /* simulate scheduler stalls */ }
    stalled++;
    stalls.stalls=stalled;
    stalls.blockedMs+=config.stallMs;
  },Math.max(config.periodMs,1000));
  return ()=>{clearInterval(timer);proto.setItem=write;document.body.style.filter='';};
}
const levels=(n:number)=>Array.from({length:n},(_,i)=>i/(n-1)).join(' ');
export function EditorBenchmark() {
  const focus=useRef<HTMLButtonElement>(null);
  const [status,setStatus]=useState('Preparando editor…');
  const [key,reset]=useState(0);
  const [studio,setStudio]=useState(false);
  const [running,setRunning]=useState(false);
  const busy=useRef(false);
  const [authorized,setAuthorized]=useState(false);
  const call=async (route:string, data?:object)=>{
    const res=await fetch('/tester/'+route,{method:data?'POST':'GET',
      headers:{'X-RoboVoice':'1','Content-Type':'application/json',...(tablet?{'X-RoboVoice-Tablet':host.__RV_TABLET_KEY__!}:{})},
      body:data?JSON.stringify(data):undefined,cache:'no-store',signal:AbortSignal.timeout(5000)});
    if(!res.ok) throw Error();
    return res.status===204?null:res.json();
  };
  async function run(field:string,frames:number,id?:number) {
    if(busy.current)return;
    busy.current=true;setRunning(true);setStatus('Medindo '+field+'…');
    let results;
    try {
      results=await measure(field,frames);
      setStatus(results.fps+' FPS · P95 '+results.p95ms+' ms · '+results.over50+'/'+frames+' acima de 50 ms');
    } catch {setStatus('Medição interrompida. Deixe o editor visível.');}
    finally {
      if(id) await call('ack',{id,ok:!!results,results}).catch(()=>setStatus('Sessão encerrada'));
      reset(x=>x+1);setRunning(false);busy.current=false;
    }
  }
  useEffect(()=>tablet?applyTablet(tablet):undefined,[]);
  useEffect(()=>{
    let stopped=false;
    async function poll(){
      if(stopped||busy.current||document.hidden||studio) return;
      try{
        const cmd=await call(tablet?'render?'+await observed():'render');
        if(stopped)return;
        setAuthorized(true);
        setStatus(v=>v==='Preparando editor…'?'Pronto para medir':v);
        if(cmd.action==='render')await run(cmd.field,cmd.frames,cmd.id);
        if(cmd.action==='storage' && tablet){
          const {quota=0,usage=0}=await navigator.storage.estimate();
          const freeMB=(quota-usage)/1048576;
          const wouldFit=Number(cmd.sizeMB<=freeMB);
          setStatus(cmd.sizeMB+' MB · '+(wouldFit?'espaço suficiente':'sem espaço no tablet'));
          await call('ack',{id:cmd.id,ok:true,results:{freeMB,sizeMB:cmd.sizeMB,wouldFit}});
        }
      } catch {if(!stopped){setAuthorized(false);setStatus('Abra o Modo teste e desbloqueie o painel.');}}
    }
    void poll();
    const timer=setInterval(poll,1000);
    return ()=>{stopped=true;clearInterval(timer);};
  },[studio]);
  return <>
    {tablet?.colors==='rgb565'&&<svg width="0" height="0" style={{position:'absolute'}}><defs><filter id="rv565" colorInterpolationFilters="sRGB"><feComponentTransfer>
      <feFuncR type="discrete" tableValues={levels(32)}/><feFuncG type="discrete" tableValues={levels(64)}/><feFuncB type="discrete" tableValues={levels(32)}/>
    </feComponentTransfer></filter></defs></svg>}
    <div style={{display:'flex',flexDirection:'column',height:studio?'auto':'100dvh'}}>
      <div className="flex flex-wrap items-center gap-2 bg-slate-900 px-3 py-2 text-xs">
        {tablet&&<span className={studio?'':'max-sm:sr-only'}>{tablet.ramMB} MB · {tablet.storageGB} GB · {tablet.freeMB} MB livres · CPU ×{tablet.cpu}</span>}
        {!studio&&<><output className="mr-auto min-w-0 flex-1">{status}</output>
        <button disabled={!authorized||running} className="rounded bg-cyan-200 px-3 py-2 text-black" onClick={()=>void run('iris',80)}>Medir íris</button></>}
        {tablet&&<button disabled={running} className="rounded border px-3 py-2" onClick={()=>setStudio(v=>!v)}>{studio?'Voltar ao teste':'Simular Estúdio'}</button>}
      </div>
      {studio?<App/>:authorized&&<div inert={running} className="min-h-0 flex-1">
        <FaceWorkshop key={key} original={original} profile={PRESET_AVATARS[0]} titleId="rv-measure" focusRef={focus}
          apply={()=>{reset(v=>v+1);setStatus('Diagnóstico temporário. Perfil preservado.');}} cancel={()=>reset(v=>v+1)}/>
      </div>}
    </div>
  </>;
}
