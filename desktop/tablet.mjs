import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const destination = 'http://127.0.0.1:48763/?diagnostico=1&tablet=1';
const options = {
  ramMB: [512, 1024, 1536], storageGB: [8, 16], cpu: [4, 8, 12, 20, 32],
  colors: ['normal', 'washed', 'warm', 'rgb565'], cores: [1, 2, 4],
};
const limits = { freeMB: [8, 1024], width: [480, 1280], height: [320, 900], stallMs: [0, 400], periodMs: [1000, 5000] };
let active;

function validate(config, token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token) || !config || typeof config !== 'object'
      || Array.isArray(config) || ![null, Object.prototype].includes(Object.getPrototypeOf(config))
      || Object.keys(config).length !== Object.keys(options).length + Object.keys(limits).length) return false;
  for (const [key, values] of Object.entries(options)) {
    if (!Object.hasOwn(config, key) || !values.includes(config[key])) return false;
  }
  for (const [key, [min, max]] of Object.entries(limits)) {
    if (!Object.hasOwn(config, key) || !Number.isInteger(config[key]) || config[key] < min || config[key] > max) return false;
  }
  return true;
}

function browserPath() {
  for (const key of ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA']) {
    const root = process.env[key];
    if (!root || !path.isAbsolute(root)) continue;
    for (const relative of ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe']) {
      const file = path.join(root, relative);
      if (existsSync(file)) return file;
    }
  }
  throw new Error('Instale o Chrome ou Edge para simular o tablet.');
}

export function tabletStatus() {
  const state = active;
  return {
    running: !!state?.ready, config: state ? { ...state.config } : null, heapMB: state?.heapMB ?? null,
    cpuApplied: !!state?.cpuApplied, pressureApplied: !!state?.pressureApplied,
  };
}

// Read only the private discovery file of the process we just created. Never enumerate other browsers.
async function connect(state) {
  let endpoint;
  for (let i = 0; i < 80 && !state.stopping; i++) {
    const text = await readFile(path.join(state.dir, 'DevToolsActivePort'), 'utf8').catch(() => '');
    const [port, resource] = text.trim().split(/\r?\n/);
    if (/^\d{1,5}$/.test(port) && Number(port) > 0 && Number(port) < 65536
        && /^\/devtools\/browser\/[0-9a-f-]{36}$/i.test(resource)) {
      endpoint = 'ws://127.0.0.1:' + port + resource;
      break;
    }
    await wait(75);
  }
  if (!endpoint || state.stopping) throw new Error();
  const ws = state.ws = new WebSocket(endpoint);
  let sequence = 0;
  const pending = new Map();
  ws.onmessage = event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    const handler = pending.get(message.id);
    if (handler) handler(message);
    if (message.method === 'Target.detachedFromTarget' && message.params.sessionId === state.session) {
      void shutdown(state);
    }
  };
  ws.onclose = () => {
    for (const handler of pending.values()) handler(null);
    void shutdown(state);
  };
  await new Promise((resolve, reject) => {
    const timer = setTimeout(reject, 2000);
    ws.onopen = () => { clearTimeout(timer); resolve(); };
    ws.onerror = () => { clearTimeout(timer); reject(); };
  });
  state.send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN || state.stopping) return reject();
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(); }, 4500);
    pending.set(id, message => {
      clearTimeout(timer);
      pending.delete(id);
      if (!message || message.error) reject();
      else resolve(message.result);
    });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
}

async function emulate(state, token) {
  const c = state.config;
  const { targetInfos } = await state.send('Target.getTargets');
  const page = targetInfos.find(t => t.type === 'page' && ['about:blank', 'chrome://newtab/', 'edge://newtab/'].includes(t.url));
  if (!page) throw new Error();
  const { sessionId } = await state.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
  state.session = sessionId;
  const send = (method, params) => state.send(method, params, sessionId);
  await send('Page.enable');
  await send('Page.bringToFront');
  await send('Emulation.setDeviceMetricsOverride', {
    width: c.width, height: c.height, screenWidth: c.width, screenHeight: c.height,
    deviceScaleFactor: 1, mobile: true,
  });
  await send('Emulation.setHardwareConcurrencyOverride', { hardwareConcurrency: c.cores });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'if (self === top && location.href === ' + JSON.stringify(destination) + ') {'
      + 'Object.defineProperty(navigator,"deviceMemory",{get:()=> ' + (c.ramMB / 1024) + '});'
      + 'window.__RV_TABLET__=' + JSON.stringify(c) + ';window.__RV_TABLET_KEY__=' + JSON.stringify(token) + ';}',
  });
  await send('Emulation.setCPUThrottlingRate', { rate: c.cpu });
  state.cpuApplied = true;
  await state.send('Memory.simulatePressureNotification', { level: 'moderate' });
  state.pressureApplied = true;
  const navigation = await send('Page.navigate', { url: destination });
  if (navigation.errorText) throw new Error();
  for (let i = 0; i < 30; i++) {
    const { result } = await send('Runtime.evaluate', {
      expression: 'location.href === ' + JSON.stringify(destination) + ' && !!window.__RV_TABLET__ && performance.memory.jsHeapSizeLimit',
      returnByValue: true,
    }).catch(() => ({}));
    if (Number.isFinite(result?.value) && result.value > 0) {
      state.heapMB = Math.round(result.value / 1048576 * 100) / 100;
      state.ready = true;
      return;
    }
    if (state.stopping) break;
    await wait(80);
  }
  throw new Error();
}

function shutdown(state) {
  if (state.stopping) return state.stopping;
  state.ready = false;
  state.stopping = Promise.resolve().then(async () => {
    const { child, ws } = state;
    if (ws?.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify({ id: 0, method: 'Browser.close' })); } catch { /* Fall back to the owned child below. */ }
    }
    if (child && !state.exited) {
      await Promise.race([state.done, wait(1500, undefined, { ref: false })]);
      if (!state.exited) {
        child.kill();
        await Promise.race([state.done, wait(1500, undefined, { ref: false })]);
      }
    }
    ws?.close();
    await state.creating?.catch(() => {});
    if (state.dir && (!child || state.exited)) {
      await rm(state.dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });
    }
  }).catch(() => { state.cleanupFailed = true; }).finally(() => {
    if (active === state) active = undefined;
  });
  return state.stopping;
}

export async function closeTablet() {
  const state = active;
  if (state) {
    await shutdown(state);
    if (state.cleanupFailed || (state.child && !state.exited)) throw new Error('Não foi possível limpar a simulação do tablet.');
  }
  return tabletStatus();
}

export async function openTablet(config, token) {
  if (!validate(config, token)) throw new Error('Configuração inválida para o tablet.');
  if (active) throw new Error('Encerre a simulação atual antes de abrir outra.');
  const browser = browserPath();
  const c = { ...config };
  const state = active = { config: c };
  const heap = { 512: 24, 1024: 40, 1536: 64 }[c.ramMB];
  try {
    state.creating = mkdtemp(path.join(tmpdir(), 'RoboVoice-tablet-'));
    state.dir = await state.creating;
    if (state.stopping) throw new Error();
    const child = state.child = spawn(browser, [
      '--user-data-dir=' + state.dir, '--no-first-run', '--no-default-browser-check', '--disable-sync',
      '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-background-mode',
      '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
      '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--enable-precise-memory-info',
      // V8 adds three semi-spaces to the old-space budget in this Windows build.
      '--js-flags=--max-old-space-size=' + (heap - 3) + ' --max-semi-space-size=1',
      '--window-size=' + c.width + ',' + (c.height + 50), '--app=about:blank',
    ], { stdio: 'ignore', windowsHide: false });
    state.done = new Promise(resolve => {
      const onExit = () => { if (!state.exited) child.kill(); };
      process.once('exit', onExit);
      const ended = () => {
        process.removeListener('exit', onExit);
        state.exited = true;
        resolve();
        void shutdown(state);
      };
      child.once('error', ended);
      child.once('exit', ended);
    });
    await connect(state);
    await emulate(state, token);
    if (state.stopping) throw new Error();
    return tabletStatus();
  } catch {
    await shutdown(state);
    throw new Error('Não foi possível iniciar o tablet simulado. Verifique o navegador e o Estúdio local.');
  }
}
