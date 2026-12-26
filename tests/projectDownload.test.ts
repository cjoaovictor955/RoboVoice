import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canSaveProjectToLocalDownloads,
  createProjectDownloadRequest,
} from '../src/utils/projectDownload';
import { getSiteShareUrl, PUBLIC_SITE_URL } from '../src/utils/siteLinks';

test('cria um endereço HTTP direto e rastreável sem blob intermediário', () => {
  const first = createProjectDownloadRequest(1_700_000_000_000);
  const second = createProjectDownloadRequest(1_700_000_000_000);

  assert.notEqual(first.id, second.id);
  assert.match(first.id, /^[a-z0-9-]{12,80}$/iu);
  assert.equal(first.url.startsWith('/api/project/source.zip?'), true);
  assert.equal(first.url.includes('fresh=1700000000000'), true);
  assert.equal(first.url.includes(`requestId=${encodeURIComponent(first.id)}`), true);
  assert.equal(first.url.startsWith('blob:'), false);
  assert.equal(first.statusUrl, `/api/project/source-status/${encodeURIComponent(first.id)}`);
});

test('usa salvamento direto somente quando o navegador está no próprio computador', () => {
  assert.equal(canSaveProjectToLocalDownloads({ protocol: 'http:', hostname: '127.0.0.1' } as Location), true);
  assert.equal(canSaveProjectToLocalDownloads({ protocol: 'http:', hostname: 'localhost' } as Location), true);
  assert.equal(canSaveProjectToLocalDownloads({ protocol: 'https:', hostname: '::1' } as Location), true);
  assert.equal(canSaveProjectToLocalDownloads({ protocol: 'http:', hostname: '192.168.0.20' } as Location), false);
  assert.equal(canSaveProjectToLocalDownloads({ protocol: 'file:', hostname: '' } as Location), false);
});

test('compartilha um endereço que outro dispositivo pode abrir', () => {
  assert.equal(getSiteShareUrl(new URL('http://localhost:3000/')), PUBLIC_SITE_URL);
  assert.equal(getSiteShareUrl(new URL('http://[::1]:3000/')), PUBLIC_SITE_URL);
  assert.equal(getSiteShareUrl(new URL('file:///C:/Downloads/ABRIR_ROBOVOICE.html')), PUBLIC_SITE_URL);
  assert.equal(getSiteShareUrl(new URL('http://192.168.0.20:3000/?tab=studio#roteiro')), 'http://192.168.0.20:3000/');
  assert.equal(getSiteShareUrl(new URL('https://robo.example/?tab=studio')), 'https://robo.example/');
});
