package br.org.cep.robovoice;

// As páginas guardam somente a abertura da boca. O PCM pertence ao motor de voz.
final class SpeechEnvelope {
    static final int FRAME_MS = 50;
    private static final int PAGE = 300, LIMIT = 3000;
    private int[][] pages;
    // Estado do acumulador Rust. Só os callbacks de síntese escrevem nele.
    private int[] state;
    private volatile int frames;

    synchronized void configure(int sampleRate, int channels) {
        if (sampleRate < 4000 || sampleRate > 192000 || channels < 1 || channels > 8) return;
        int bytes = (sampleRate * channels / (1000 / FRAME_MS)) * 2;
        if (state == null) state = new int[5];
        if (state[0] != bytes) {
            state[0] = bytes;
            // Descarte a amostra incompleta, preservando os quadros já publicados.
            state[1] = state[2] = state[3] = 0;
        }
    }

    synchronized void acceptPcm16(byte[] pcm) {
        if (state == null || pcm == null || pcm.length == 0 || frames == LIMIT) return;
        if (pages == null) pages = new int[LIMIT / PAGE][];
        for (int offset = 0; offset < pcm.length && frames < LIMIT;) {
            int page = frames / PAGE;
            int index = frames % PAGE;
            if (pages[page] == null) pages[page] = new int[PAGE / 3];
            int bytes = Math.min(pcm.length - offset, (PAGE - index) * state[0] - state[1]);
            int completed = NativeVoice.envelope(pcm, offset, bytes, state, pages[page], index);
            if (completed < 0) throw new IllegalArgumentException("Bloco PCM16 inválido");
            // Publicação após a escrita da página. Os bits já publicados nunca mudam.
            frames += completed;
            offset += bytes;
        }
    }

    private int amplitude(int frame) {
        int word = pages[frame / PAGE][frame % PAGE / 3];
        return (word >>> (10 * (frame % 3))) & 1023;
    }

    int at(int elapsedMs) {
        int frame = elapsedMs / FRAME_MS;
        if (elapsedMs < 0 || frame >= frames) return -1;
        int current = amplitude(frame);
        return frame == 0 ? current : (current * 2 + amplitude(frame - 1)) / 3;
    }
}
