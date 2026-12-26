import { createMp3Encoder, type Mp3Settings } from './mp3Encoder';

let encoder: Awaited<ReturnType<typeof createMp3Encoder>> | undefined;

// O produtor só envia o próximo bloco após o aviso de conclusão deste.
self.onmessage = async ({ data }: MessageEvent<Mp3Settings | Float32Array[] | null>) => {
  try {
    if (data === null) {
      if (!encoder) throw new Error('Codificador ausente.');
      self.postMessage(encoder.finish());
      return;
    }
    if (Array.isArray(data)) {
      if (!encoder) throw new Error('Codificador ausente.');
      encoder.push(data);
    } else {
      encoder = await createMp3Encoder(data);
    }
    self.postMessage('ready');
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Erro ao gerar o MP3.' });
  }
};
