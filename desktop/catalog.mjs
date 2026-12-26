import { FACE_LIMITS } from '../src/utils/faceDetails.ts';
import { diagnosticTools } from './diagnostics.mjs';

const num = (minimum,maximum,multipleOf) => ({type:'number',minimum,maximum,...(multipleOf ? {multipleOf} : {})});
const choice = (...values) => ({type:'string',enum:values});
const flag = {type:'boolean'};
const color = {type:'string',pattern:'^#[0-9a-fA-F]{6}$'};
export const controls = {
  gainDb:num(-24,24),gateDb:num(-90,-10),highpassHz:num(0,2000),lowpassHz:num(0,20000),
  limiterDb:num(-24,0),gateReductionDb:num(0,80),voiceMarginDb:num(1,40),
  signal:choice('voice','sine','noise','silence'),rate:{type:'number',enum:[16000,24000,44100,48000]},
  tone:num(60,4000,10),level:num(-72,-3,1),duration:num(.5,2,.5),
  echoCancellation:flag,noiseSuppression:flag,autoGainControl:flag,speedRate:num(.5,2,.05),pitch:num(.5,2,.05),
  volume:num(0,100,1),language:choice('pt-BR','pt-PT','en-US','es-ES'),interim:flag,
  presentation:choice('face-only','complete'),lightweight:flag,primaryColor:color,secondaryColor:color,
  useProfileColors:flag,motionStyle:choice('calm','natural','expressive'),gestureMode:choice('contextual','off'),
  animationIntensity:num(0,1.5,.01),glowIntensity:num(0,1.5,.01),eyeScale:num(.75,1.3,.01),mouthScale:num(.75,1.35,.01),
  background:choice('aurora','nebula','sunset','midnight','matrix'),eyeStyle:choice('orb','capsule','minimal','digital','anime','pixel'),
  showGrid:flag,showRings:flag,showParticles:flag,showHalo:flag,showShoulders:flag,
  sweepStart:num(80,500,1),sweepEnd:num(550,1200,1),sweepSteps:num(3,12,1),sweepLevel:num(-48,-3,1),
  suiteRounds:num(1,5,1),suiteSeconds:num(1,10,1),suitePreset:choice('quick','audio','performance','full'),
};
for(const [key,[lo,hi]] of Object.entries(FACE_LIMITS)) controls[key]=num(lo,hi,1);
for(const name of ['LeftEye','RightEye','LeftBrow','RightBrow','Mouth','Iris']){
  controls['tint'+name]=color;
  controls['use'+name]=flag;
}
export function valid(value,schema) {
  if (!schema || (schema.enum && !schema.enum.includes(value))) return false;
  if (schema.type==='boolean') return typeof value==='boolean';
  if (schema.type==='string') return typeof value==='string' && (!schema.pattern || new RegExp(schema.pattern).test(value));
  if (!Number.isFinite(value) || value<schema.minimum || value>schema.maximum) return false;
  if (schema.type==='integer' && !Number.isInteger(value)) return false;
  const n=value/schema.multipleOf;
  return !schema.multipleOf || Math.abs(n-Math.round(n))<1e-6;
}
const tool=(name,description,properties={},required=[],readOnlyHint=true)=>({
  name:'studio_'+name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},
  annotations:{readOnlyHint,destructiveHint:false,openWorldHint:false},
});
const id={id:num(1,Number.MAX_SAFE_INTEGER,1)};
export const catalog=[
  tool('status','Versão, processo local, filas e disponibilidade do painel e editor.'),
  tool('metrics','Últimas medições do painel e do Estúdio.'),
  tool('benchmark','Cronometra o motor nativo com sinal sintético.',{rate:num(8000,96000,1),seconds:num(1,60,1)}),
  tool('probe','Analisa um tom de teste sem microfone.',{hz:num(80,3000,1),gainDb:num(-24,24)}),
  tool('run','Agenda uma ação no painel. Verifique o id com studio_command.',{action:choice('benchmark','latency','analyze-tone','reset-metrics','pause','resume')},['action'],false),
  tool('configure','Ajusta o rascunho do painel. Não grava o perfil nem inicia dispositivos.',controls,[],false),
  tool('settings','Lê apenas parâmetros permitidos, sem texto, áudio ou chaves.'),
  tool('snapshot','Guarda uma cópia temporária dos ajustes do painel.',{},[],false),
  tool('restore','Restaura a cópia temporária dos ajustes no painel.',{},[],false),
  tool('suite','Executa uma bateria de testes na Bancada.',{preset:controls.suitePreset},['preset'],false),
  tool('results','Último resultado da Bancada e do arraste no editor.'),
  tool('timeline','Série de até 60 amostras de desempenho da sessão.',{limit:num(1,60,1)}),
  tool('command','Situação de uma ação pelo id.',id,['id']),
  tool('cancel','Cancela um comando ainda na fila.',id,['id'],false),
  tool('tablet','Abre uma simulação descartável de tablet no PC. Feche a anterior antes de repetir.',{
    ramMB:{type:'integer',enum:[512,1024,1536]},storageGB:{type:'integer',enum:[8,16]},freeMB:num(8,1024,1),
    cores:{type:'integer',enum:[1,2,4]},cpu:{type:'integer',enum:[4,8,12,20,32]},
    width:num(480,1280,1),height:num(320,900,1),colors:choice('normal','washed','warm','rgb565'),
    stallMs:num(0,400,1),periodMs:num(1000,5000,1)
  },[],false),
  tool('tablet_close','Fecha apenas o simulador e descarta seu perfil.',{},[],false),
  tool('tablet_status','Estado, limites e observações do tablet descartável.'),
  tool('storage','Testa uma reserva virtual no tablet. Não grava arquivos.',{sizeMB:num(1,2048,1)},['sizeMB'],false),
  tool('render','Mede a prévia do editor aberto por Medir editor de rosto. Não aplica mudanças.',{frames:num(20,160,1),field:choice('iris','pupil','ring','sectors','eyeWidth','eyeHeight','eyeTilt')},[],false),
  ...diagnosticTools,
];
export function validateCall(name,args) {
  const schema=catalog.find(t=>t.name===name)?.inputSchema;
  return schema && args && typeof args==='object' && !Array.isArray(args) &&
    (schema.required||[]).every(key=>Object.hasOwn(args,key)) &&
    Object.entries(args).every(([key,value])=>Object.hasOwn(schema.properties,key) && valid(value,schema.properties[key]));
}
