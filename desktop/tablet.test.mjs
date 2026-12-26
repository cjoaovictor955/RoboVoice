import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { openTablet, closeTablet, tabletStatus } from './tablet.mjs';

const base = { ramMB: 512, storageGB: 8, freeMB: 80, cpu: 4, width: 800, height: 480,
  colors: 'rgb565', stallMs: 100, periodMs: 2000, cores: 2 };
const token = randomBytes(32).toString('hex');

test('reject invalid tablet input before launching a browser', async () => {
  for (const config of [null, [], {}, ...[
    { ramMB: 0 }, { storageGB: 4 }, { freeMB: 7 }, { cpu: 3 }, { width: 400 }, { height: 901 },
    { colors: 'unknown' }, { stallMs: 401 }, { periodMs: 999 }, { cores: 8 }, { freeMB: 8.5 },
    { cpu: '8' }, { userDataDir: '.' }, { url: 'unknown' },
  ].map(patch => ({ ...base, ...patch }))]) {
    await assert.rejects(openTablet(config, token), /inválida/);
  }
  for (const key of ['', null, '0'.repeat(63), 'Z'.repeat(64)]) {
    await assert.rejects(openTablet(base, key), /inválida/);
  }
  assert.equal((await closeTablet()).running, false);
  assert.equal(tabletStatus().config, null);
});

test('Chrome on an ephemeral loopback origin receives emulation before its page script', {
  skip: process.platform !== 'win32' && 'Requires Windows with Chrome or Edge',
}, async () => {
  let report, frameSawConfig;
  const server = createServer((req, res) => {
    if (req.url === '/report' && req.method === 'POST') {
      let data = '';
      req.on('data', chunk => { data += chunk; });
      req.on('end', () => { report = JSON.parse(data); res.end(); });
    } else if (req.url === '/frame') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<script>fetch("/frame-report?leak="+Number("__RV_TABLET_KEY__" in self || "__RV_TABLET__" in self))</script>');
    } else if (req.url.startsWith('/frame-report?')) {
      frameSawConfig = req.url !== '/frame-report?leak=0';
      res.end();
    } else if (req.url === '/?diagnostico=1&tablet=1') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<meta name="viewport" content="width=device-width, initial-scale=1"><script>'
        + 'fetch("/report",{method:"POST",body:JSON.stringify({config:window.__RV_TABLET__,'
        + 'hasKey:window.__RV_TABLET_KEY__?.length===64, width:screen.width,height:screen.height,'
        + 'ram:navigator.deviceMemory,cores:navigator.hardwareConcurrency,heap:performance.memory.jsHeapSizeLimit})})'
        + '</script><iframe src="/frame"></iframe>');
    } else res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  // The production module has no user-supplied URL or profile option. Change only the test copy in memory.
  const port = server.address().port;
  const source = await readFile(new URL('./tablet.mjs', import.meta.url), 'utf8');
  const isolated = source.replace('127.0.0.1:48763', '127.0.0.1:' + port);
  assert.ok(port !== 48763 && !isolated.includes('127.0.0.1:48763'));
  const tablet = await import('data:text/javascript;base64,' + Buffer.from(isolated).toString('base64'));
  try {
    for (const [ramMB, requested] of [[512, 24], [1024, 40], [1536, 64]]) {
      report = undefined;
      frameSawConfig = undefined;
      const input = { ...base, ramMB, cpu: ramMB === 1536 ? 32 : 4 };
      const status = await tablet.openTablet(input, token);
      assert.ok(status.running && status.cpuApplied && status.pressureApplied);
      assert.ok(!JSON.stringify(status).includes(token));
      await assert.rejects(tablet.openTablet(input, token), /Encerre/);
      for (let i = 0; i < 50 && (!report || frameSawConfig === undefined); i++) await wait(50);
      assert.ok(report?.hasKey);
      assert.equal(frameSawConfig, false);
      assert.deepEqual(report.config, input);
      assert.equal(report.ram, ramMB / 1024);
      assert.equal(report.cores, input.cores);
      assert.equal(report.width, input.width);
      assert.equal(report.height, input.height);
      assert.equal(status.heapMB, Math.round(report.heap / 1048576 * 100) / 100);
      console.log('V8 requested:', requested, 'MiB, measured:', status.heapMB, 'MiB, CPU slowdown:', input.cpu);
      assert.equal(status.heapMB, requested);
      assert.equal((await tablet.closeTablet()).running, false);
    }
  } finally {
    await tablet.closeTablet();
    server.closeAllConnections();
    server.close();
  }
});
