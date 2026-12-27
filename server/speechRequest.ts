import { readFileSync } from 'node:fs';
import type { BraveWebResult } from './webSearch';
export { providerText } from '../src/utils/unicodeText';

type Provider = 'openai' | 'elevenlabs' | 'azure' | 'groq';
interface Planner extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  reserve(size: number): number;
  prepare(): number;
  reserve_provider(size: number): number;
  prepare_provider(): number;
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
  return execute(data, 'speech');
}

type Voice = { id: string; name: string; category: string; gender: string; accent: string };

type Operations = {
  dialog: [{ rounds: unknown[]; search: boolean; photo: boolean; vision: boolean }, Record<string, unknown>[]];
  query: [{ query: string }, string];
  results: [{ results: Partial<BraveWebResult>[] }, BraveWebResult[]];
  catalog: [{ voices: Partial<Voice>[] }, Voice[]];
  models: [{ models: string[] }, string[]];
  recording: [{ mime: string; header?: number[] }, boolean];
  retry: [{ status: number; attempt: number; seconds: number; random: number }, number | null];
  error: [{ provider: 'OpenAI' | 'ElevenLabs' | 'Azure'; status: number }, { status: number; error: string; code: string }];
};

export function planProvider<K extends keyof Operations>(operation: K, fields: Operations[K][0]): Operations[K][1] {
  return execute(Buffer.from(JSON.stringify({ ...fields, operation })), 'provider', operation === 'dialog' ? 3 * 1024 * 1024 : 262144);
}

function execute<T>(data: Buffer, kind: 'speech' | 'provider', limit = 131072): T {
  planner ??= new WebAssembly.Instance(new WebAssembly.Module(
    readFileSync('server/core/request.wasm'),
  )).exports as Planner;
  const address = kind === 'speech' ? planner.reserve(data.length) : planner.reserve_provider(data.length);
  if (!address) throw new Error('O pedido excedeu a capacidade do planejador local.');
  new Uint8Array(planner.memory.buffer, address, data.length).set(data);
  const length = kind === 'speech' ? planner.prepare() : planner.prepare_provider();
  if (!length || length > limit) throw new Error('Falha no planejador local.');
  return JSON.parse(Buffer.from(planner.memory.buffer, planner.output(), length).toString('utf8'));
}
