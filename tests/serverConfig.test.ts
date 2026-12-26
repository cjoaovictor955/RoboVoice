import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SERVER_HOST,
  formatServerAddress,
  resolveServerHost,
} from '../server/serverConfig';

test('restringe o servidor à interface local quando HOST não foi configurado', () => {
  assert.equal(resolveServerHost(undefined), DEFAULT_SERVER_HOST);
  assert.equal(resolveServerHost(''), DEFAULT_SERVER_HOST);
  assert.equal(resolveServerHost('   '), DEFAULT_SERVER_HOST);
  assert.equal(DEFAULT_SERVER_HOST, '127.0.0.1');
});

test('aceita outra interface somente quando HOST foi informado explicitamente', () => {
  assert.equal(resolveServerHost(' 0.0.0.0 '), '0.0.0.0');
  assert.equal(resolveServerHost('::1'), '::1');
  assert.equal(formatServerAddress('::1', 3000), 'http://[::1]:3000');
});
