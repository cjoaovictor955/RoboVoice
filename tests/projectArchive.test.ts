import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectProjectSourceFiles,
  createProjectArchivePlan,
  createProjectSourceZipBuffer,
  prepareLatestPortableBuild,
} from '../server/projectArchive';

test('o ZIP inclui os códigos necessários e exclui segredos e dependências', async () => {
  const files = await collectProjectSourceFiles(process.cwd());
  const paths = files.map((file) => file.archivePath.replace(/\\/gu, '/'));

  assert.ok(paths.includes('src/App.tsx'));
  assert.ok(paths.includes('src/components/ConversationAppearancePanel.tsx'));
  assert.ok(paths.includes('src/utils/conversationAppearance.ts'));
  assert.ok(paths.includes('server.ts'));
  assert.ok(paths.includes('package.json'));
  assert.ok(paths.includes('INICIAR_ROBOVOICE.cmd'));
  assert.ok(paths.includes('INICIAR_ROBOVOICE.sh'));
  assert.ok(paths.includes('COMPARTILHAR_NA_REDE.cmd'));
  assert.ok(paths.includes('PORTABILIDADE.md'));
  for (const required of ['GUIA.md', 'SECURITY.md', 'CHANGELOG.md', 'CONTRIBUTING.md',
    'desktop/native/robovoice.ico', 'public/robovoice-icon-192.png',
    'audio-core/build.rs', 'audio-core/src/studio.cpp', 'audio-core/src/voice.rs', 'audio-core/src/face.rs',
    'audio-core/src/avatar.rs', 'server/core/src/lib.rs', 'server/core/Cargo.toml', 'server/core/Cargo.lock',
    'server/core/request.wasm', 'src/utils/voices.json', 'audio-core/audio-core.wasm', 'audio-core/src/lib.rs', 'audio-core/src/intent.rs',
    'audio-core/src/segments.rs', 'audio-core/src/wav.rs', 'audio-core/src/synth.rs']) {
    assert.ok(paths.includes(required), required);
  }
  for (const file of ['tools.json', 'native/rvdsp.h', 'src/lab.rs', 'src/mcp.rs',
    'src/sim.rs', 'test-native.ps1', 'verify-native.ps1']) {
    assert.ok(paths.includes('desktop/' + file), file);
  }
  assert.deepEqual(paths.filter(name =>
    /^desktop\/(panel\/|(?:server|catalog|diagnostics|tablet)\.mjs$)/.test(name)), []);
  assert.ok(paths.includes('scripts/buildPortable.mjs'));
  assert.ok(paths.includes('scripts/share.mjs'));
  assert.ok(paths.includes('public/manifest.webmanifest'));
  assert.ok(paths.includes('public/sw.js'));
  assert.ok(paths.includes('android/native/voice.rs'));
  assert.ok(paths.includes('android/native/bridge.cpp'));
  assert.ok(paths.includes('android/build.ps1'));
  assert.equal(paths.some((name) => /\.(?:p12|jks|keystore|idsig)$/iu.test(name) || name.startsWith('android/build/')), false);
  assert.ok(paths.some((file) => file.startsWith('tests/')));
  assert.equal(paths.some((file) => file === '.env' || file === '.env.local'), false);
  assert.equal(paths.some((file) => file.startsWith('node_modules/')), false);
  assert.equal(paths.some((file) => file.startsWith('dist/')), false);
  assert.equal(paths.some((file) => file.includes('robovoice_groq_credentials')), false);
});

test('materializa um ZIP completo com tamanho conhecido antes do envio', async () => {
  await prepareLatestPortableBuild(process.cwd());
  const plan = await createProjectArchivePlan(process.cwd());
  const archive = await createProjectSourceZipBuffer(process.cwd(), plan);

  assert.equal(archive.plan.revision, plan.revision);
  assert.ok(archive.buffer.byteLength > 100_000);
  assert.deepEqual([...archive.buffer.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const directory = archive.buffer.toString('latin1');
  assert.match(directory, /robovoice-studio\/ABRIR_ROBOVOICE\.html/u);
  assert.match(directory, /robovoice-studio\/EXPORTACAO_ATUAL\.json/u);
});
