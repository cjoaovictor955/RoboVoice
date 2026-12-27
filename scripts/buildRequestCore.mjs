import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../server/core/', import.meta.url));
const target = 'wasm32-unknown-unknown';
// O serde_json inclui caminhos de origem em algumas mensagens de erro.
const flags = process.env.CARGO_ENCODED_RUSTFLAGS || process.env.RUSTFLAGS?.trim().split(/\s+/).join('\x1f');
const remap = '--remap-path-prefix=' + homedir() + '=/build';
const env = { ...process.env, CARGO_ENCODED_RUSTFLAGS: [flags, remap].filter(Boolean).join('\x1f') };
const build = spawnSync(process.env.ROBOVOICE_CARGO || 'cargo',
  ['build', '--target', target, '--target-dir', 'target', '--release', '--locked'], { cwd, env, stdio: 'inherit' });
if (build.error || build.status) throw new Error('Falha ao compilar o planejador Rust de voz.', { cause: build.error });
const bytes = readFileSync(cwd + 'target/' + target + '/release/robovoice_request_core.wasm');
if (homedir().length > 3 && bytes.includes(Buffer.from(homedir()))) throw new Error('Caminho pessoal no binário.');
const module = new WebAssembly.Module(bytes);
if (WebAssembly.Module.imports(module).length) throw new Error('Importação externa inesperada no planejador.');
writeFileSync(cwd + 'request.wasm', bytes);
console.log('Planejador local de voz, bytes', bytes.length);
