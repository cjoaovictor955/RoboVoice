import test from 'node:test';
import assert from 'node:assert/strict';
import {createDefaultAssistantPreferences, loadAssistantPreferences, saveAssistantPreferences} from '../src/utils/aiProviders';

test('câmera e download exigem nova escolha mesmo com preferências antigas', () => {
  const preferences = createDefaultAssistantPreferences();
  assert.equal(preferences.enableCamera, false);
  const enabled = {...preferences, enableCamera: true, autoSavePhotos: true};
  const restored = loadAssistantPreferences({getItem: () => JSON.stringify(enabled)});
  assert.equal(restored.enableCamera, false);
  assert.equal(restored.autoSavePhotos, false);
  let value = '';
  saveAssistantPreferences({setItem: (_, json) => { value = json; }}, enabled);
  assert.equal(JSON.parse(value).enableCamera, false);
  assert.equal(JSON.parse(value).autoSavePhotos, false);
  assert.equal(enabled.enableCamera, true);
});
import { requestCameraPhoto } from '../src/utils/cameraCapture';

const photo = { id: 'local', dataUrl: 'data:image/jpeg;base64,AA==', width: 1, height: 1, capturedAt: 1 };
const options = { enabled: true, facingMode: 'user' as const, signal: new AbortController().signal, save: false, visionProvider: 'Provedor' };

test('câmera desligada ou recusada não inicia a captura', async () => {
  const capture = async () => assert.fail('captura indevida');
  assert.equal(await requestCameraPhoto({...options, enabled: false}, () => assert.fail(), capture), null);
  assert.equal(await requestCameraPhoto(options, () => false, capture), null);
});

test('enviar foto exige confirmação específica para o provedor', async () => {
  for (const send of [false, true]) {
    const prompts: string[] = [];
    const answer = await requestCameraPhoto({...options, save: true}, message => {
      prompts.push(message);
      return prompts.length === 1 || send;
    }, async () => photo);
    assert.deepEqual(answer, { photo, send });
    assert.equal(prompts.length, 2);
    assert.match(prompts[0], /salva/);
    assert.match(prompts[1], /Provedor/);
  }
});

test('sem visão não há envio e cancelar uma captura descarta o resultado', async () => {
  let count = 0;
  const accept = () => { count++; return true; };
  assert.deepEqual(await requestCameraPhoto({...options, visionProvider: undefined}, accept, async () => photo), {photo, send: false});
  assert.equal(count, 1);
  const controller = new AbortController();
  assert.equal(await requestCameraPhoto({...options, signal: controller.signal}, accept, async () => {
    controller.abort();
    return photo;
  }), null);
  assert.equal(count, 2);
});
