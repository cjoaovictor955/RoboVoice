package br.org.cep.robovoice;

// PCM is only sampled during synthesis. Never keep the actual speech buffer.
final class SpeechEnvelope {
    static final int FRAME_MS = 50;
    private final short[] amplitude = new short[3000];
    private int frameSize, samples, peak, low = -1;
    private volatile int frames;

    // Serialize synthesis callbacks. The UI only reads completed frames.
    synchronized void configure(int sampleRate, int channels) {
        if (sampleRate < 4000 || sampleRate > 192000 || channels < 1 || channels > 8) return;
        int size = sampleRate * channels / (1000 / FRAME_MS);
        if (frameSize != size) {
            // A partial sample or frame belongs to the old format.
            low = -1;
            samples = peak = 0;
            frameSize = size;
        }
    }

    private static int blockPeak(byte[] pcm, int offset, int bytes) {
        // Small fragments cost less to scan here than to send through JNI.
        if (bytes >= 256) {
            int result = NativeVoice.peakPcm16(pcm, offset, bytes);
            if (result < 0) throw new IllegalArgumentException("Invalid PCM16 range");
            return result;
        }
        int peak = 0;
        for (int i = offset; i < offset + bytes; i += 2)
            peak = Math.max(peak, Math.abs(pcm[i + 1] * 256 + (pcm[i] & 255)));
        return peak;
    }

    synchronized void acceptPcm16(byte[] pcm) {
        if (frameSize == 0 || pcm == null) return;
        int count = frames;
        int i = 0;
        while (i < pcm.length && count < amplitude.length) {
            // A chunk may end halfway through a little-endian sample.
            if (low >= 0) {
                peak = Math.max(peak, Math.abs(pcm[i++] * 256 + low));
                low = -1;
                samples++;
            }
            int n = Math.min(frameSize - samples, (pcm.length - i) / 2);
            // Above 14,000 the displayed amplitude is already saturated.
            if (peak < 14000 && n > 0) peak = Math.max(peak, blockPeak(pcm, i, n * 2));
            samples += n;
            i += n * 2;
            if (samples == frameSize) {
                amplitude[count++] = (short) Math.min(1000, peak / 14);
                peak = samples = 0;
            } else if (i < pcm.length) {
                low = pcm[i++] & 255;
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
