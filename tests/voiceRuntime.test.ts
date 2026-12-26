import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canUseLiveMicrophoneMeter,
  describeMicrophoneAccessError,
  isLoopbackHostname,
  microphoneCapabilityError,
} from '../src/utils/voiceRuntime';

test('reconhece os endereços locais que podem usar microfone sem HTTPS', () => {
  assert.equal(isLoopbackHostname('127.0.0.1'), true);
  assert.equal(isLoopbackHostname('localhost'), true);
  assert.equal(isLoopbackHostname('[::1]'), true);
  assert.equal(isLoopbackHostname('192.168.0.25'), false);
});

test('explica o bloqueio de microfone em um tablet conectado por HTTP', () => {
  assert.match(microphoneCapabilityError({
    secureContext: false,
    hostname: '192.168.0.25',
    hasGetUserMedia: false,
    hasMediaRecorder: false,
  }) || '', /HTTPS/);
});

test('diferencia permissão negada, microfone ausente e dispositivo ocupado', () => {
  const context = { secureContext: true, hostname: '127.0.0.1' };
  assert.match(describeMicrophoneAccessError('NotAllowedError', context), /Permita o microfone/);
  assert.match(describeMicrophoneAccessError('NotFoundError', context), /Nenhum microfone/);
  assert.match(describeMicrophoneAccessError('NotReadableError', context), /ocupado/);
});

test('não confia no detector de silêncio enquanto o contexto de áudio está suspenso', () => {
  assert.equal(canUseLiveMicrophoneMeter('suspended'), false);
  assert.equal(canUseLiveMicrophoneMeter('running'), true);
});
