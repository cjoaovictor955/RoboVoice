import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const serverBundle = path.resolve(scriptDirectory, '..', 'dist', 'server', 'server.cjs');
const port = Number(process.env.PORT) || 3000;
const addresses = [];

for (const entries of Object.values(os.networkInterfaces())) {
  for (const entry of entries || []) {
    if (entry.family === 'IPv4' && !entry.internal) addresses.push(entry.address);
  }
}

process.env.NODE_ENV = 'production';
process.env.HOST = '0.0.0.0';

console.log('\nRoboVoice para apresentação na rede local');
console.log('Abra um destes endereços no tablet conectado ao mesmo Wi-Fi:');
for (const address of [...new Set(addresses)]) console.log(`  http://${address}:${port}`);
console.log('\nUse somente em uma rede confiável e encerre com Ctrl+C ao terminar.');
console.log('Microfone, câmera e instalação PWA exigem HTTPS em muitos navegadores; o modo visual e a voz do dispositivo continuam disponíveis.\n');

await import(pathToFileURL(serverBundle).href);
