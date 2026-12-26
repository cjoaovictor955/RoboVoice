import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const serverBundle = path.resolve(scriptDirectory, '..', 'dist', 'server', 'server.cjs');
const requestedPort = Number(process.env.PORT);
const port = Number.isInteger(requestedPort) && requestedPort >= 1 && requestedPort <= 65_535
  ? requestedPort
  : 3000;
const localUrl = `http://127.0.0.1:${port}`;
const healthUrl = `${localUrl}/api/health`;

async function serverIsReady() {
  try {
    const response = await fetch(healthUrl, { signal: AbortSignal.timeout(1_500) });
    if (!response.ok) return false;
    const payload = await response.json();
    return payload?.status === 'ok';
  } catch {
    return false;
  }
}

async function waitForServer(timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await serverIsReady()) return;
    await new Promise((resolve) => setTimeout(resolve, 180));
  }
  throw new Error(`O servidor não respondeu em ${healthUrl} após ${Math.round(timeoutMs / 1000)} segundos.`);
}

function openDefaultBrowser(url) {
  let command;
  let args;
  if (process.platform === 'win32') {
    command = 'rundll32.exe';
    args = ['url.dll,FileProtocolHandler', url];
  } else if (process.platform === 'darwin') {
    command = 'open';
    args = [url];
  } else {
    command = 'xdg-open';
    args = [url];
  }
  const opener = spawn(command, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  opener.on('error', () => undefined);
  opener.unref();
}

process.env.NODE_ENV = 'production';

if (await serverIsReady()) {
  console.log(`O RoboVoice já está ativo em ${localUrl}.`);
  if (process.env.ROBOVOICE_OPEN_BROWSER !== '0') openDefaultBrowser(localUrl);
} else {
  await import(pathToFileURL(serverBundle).href);
  try {
    await waitForServer();
    console.log(`RoboVoice pronto em ${localUrl}.`);
    if (process.env.ROBOVOICE_OPEN_BROWSER !== '0') openDefaultBrowser(localUrl);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'O RoboVoice não conseguiu iniciar.');
    process.exitCode = 1;
  }
}
