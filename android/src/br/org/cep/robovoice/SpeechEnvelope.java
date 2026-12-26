package br.org.cep.robovoice;

// PCM is only sampled during synthesis. Never keep the actual speech buffer.
final class SpeechEnvelope {
    static final int FRAME_MS = 50;
    private final short[] amplitude = new short[3000];
    private int frameSize, samples, peak, low = -1;
    private volatile int frames;

    void configure(int sampleRate, int channels) {
        if (sampleRate < 4000 || sampleRate > 192000 || channels < 1 || channels > 8) return;
        frameSize = sampleRate * channels / (1000 / FRAME_MS);
    }

    void acceptPcm16(byte[] pcm) {
        if (frameSize == 0 || pcm == null) return;
        // A synthesis chunk can end in the middle of a little-endian sample.
        int count = frames;
        for (int i = 0; i < pcm.length && count < amplitude.length; i++) {
            if (low < 0) {
                low = pcm[i] & 255;
                continue;
            }
            // A fixed stride can skip one side of a stereo signal entirely.
            peak = Math.max(peak, Math.abs(pcm[i] * 256 + low));
            low = -1;
            if (++samples == frameSize) {
                amplitude[count++] = (short) Math.min(1000, peak / 14);
                peak = samples = 0;
            }
        }
        frames = count;
    }

    int at(int elapsedMs) {
        int frame = elapsedMs / FRAME_MS;
        if (elapsedMs < 0 || frame >= frames) return -1;
        int current = amplitude[frame];
        return frame == 0 ? current : (current * 2 + amplitude[frame - 1]) / 3;
    }
}
