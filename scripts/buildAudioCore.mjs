import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = 'wasm32v1-none';
const manifest = path.join(root, 'audio-core', 'Cargo.toml');
const buildDirectory = mkdtempSync(path.join(tmpdir(), 'robovoice-audio-'));

try {
  const result = spawnSync(process.env.ROBOVOICE_CARGO || 'cargo', [
    'build', '--manifest-path', manifest, '--target', target, '--target-dir',
    buildDirectory, '--release', '--locked',
  ], { stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    throw new Error(`Falha ao compilar o núcleo de áudio. Instale Rust e execute: rustup target add ${target}`, { cause: result.error });
  }

  const bytes = readFileSync(path.join(buildDirectory, target, 'release', 'robovoice_audio_core.wasm'));
  const module = new WebAssembly.Module(bytes);
  if (WebAssembly.Module.imports(module).length !== 0) {
    throw new Error('O núcleo de áudio deve funcionar sem importações externas.');
  }
  writeFileSync(path.join(root, 'audio-core', 'audio-core.wasm'), bytes);
  writeFileSync(
    path.join(root, 'src', 'utils', 'audioCoreBinary.ts'),
    `// Gerado por npm run build:audio-core. Não edite manualmente.\nexport const AUDIO_CORE_BASE64 = '${bytes.toString('base64')}';\n`,
  );
  console.log(`Núcleo Rust: ${bytes.length} bytes de WebAssembly.`);
} finally {
  rmSync(buildDirectory, { recursive: true, force: true });
}
