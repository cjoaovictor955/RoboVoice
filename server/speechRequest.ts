import { readFileSync } from 'node:fs';

type Provider = 'openai' | 'elevenlabs' | 'azure' | 'groq';
interface Planner extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  reserve(size: number): number;
  prepare(): number;
  output(): number;
}
type Plan = { error: string; code?: string }
  | { model: string; voice: string; speed: number; chunks: string[] }
  | { region: string; ssml: string }
  | { voice: string; body: object }
  | { body: object };

let planner: Planner | undefined;

// O módulo embarcado controla os formatos. Chaves e destinos HTTP ficam no Node.
// Copie a resposta antes de liberar a chamada síncrona para o próximo pedido.
export function planSpeech(provider: Provider, body: Record<string, unknown>, defaultRegion?: string): Plan {
  const eleven = provider === 'elevenlabs';
  const input = body[eleven ? 'text' : 'input'];
  const speed = eleven || body.speed === undefined ? 1 : Number(body.speed);
  const field = (key: string) => {
    const value = body[key];
    return typeof value === 'string' || value === undefined ? value : null;
  };
  const data = Buffer.from(JSON.stringify({
    provider, speed, input: typeof input === 'string' ? input.trim() : null,
    voice: field(eleven ? 'voiceId' : 'voice'), model: field(eleven ? 'modelId' : 'model'),
    region: provider === 'azure' ? (body.region === undefined ? defaultRegion : field('region')) : undefined,
  }));
  if (data.length > 65536) return { error: 'A solicitação de voz ultrapassou o limite permitido.' };
  planner ??= new WebAssembly.Instance(new WebAssembly.Module(
    readFileSync('server/core/request.wasm'),
  )).exports as Planner;
  const address = planner.reserve(data.length);
  if (!address) throw new Error('Memória indisponível para a solicitação de voz.');
  new Uint8Array(planner.memory.buffer, address, data.length).set(data);
  const length = planner.prepare();
  if (!length || length > 131072) throw new Error('Falha ao preparar a solicitação de voz.');
  return JSON.parse(Buffer.from(planner.memory.buffer, planner.output(), length).toString('utf8'));
}
