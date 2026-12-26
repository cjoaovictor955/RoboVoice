import mp3 from '@audio/encode-mp3';

export interface Mp3Settings {
  channels: number;
  sampleRate: number;
  bitrate: number;
  frames: number;
}

export async function createMp3Encoder(settings: Mp3Settings) {
  if (settings.channels !== 1 && settings.channels !== 2) throw new Error('MP3 requer áudio mono ou estéreo.');
  const encoder = await mp3(settings);
  const parts: BlobPart[] = [];
  let frames = 0;
  function append(chunk: Uint8Array) {
    if (!chunk.length) return;
    // Cada saída do codificador já tem armazenamento independente.
    parts.push(chunk.buffer instanceof ArrayBuffer && chunk.byteLength === chunk.buffer.byteLength
      ? chunk.buffer : chunk.slice().buffer);
  }

  return {
    push(channels: Float32Array[]) {
      const count = channels[0]?.length;
      if (channels.length !== settings.channels || !count || channels.some(c => c.length !== count)
          || count > settings.frames - frames) throw new Error('Bloco PCM inválido.');
      append(encoder.encode(channels));
      frames += count;
    },
    finish(): Blob {
      try {
        if (!frames || frames !== settings.frames) throw new Error('Faltam amostras para finalizar o MP3.');
        append(encoder.flush());
        const file = new Blob(parts, { type: 'audio/mpeg' });
        // O tamanho e o atraso corretos só estão disponíveis após o último bloco.
        const header = encoder.head?.();
        if (!header?.length || header.byteLength >= file.size) throw new Error('Cabeçalho MP3 inválido.');
        return new Blob([header.slice(), file.slice(header.byteLength)], { type: file.type });
      } finally {
        encoder.free();
      }
    },
  };
}
