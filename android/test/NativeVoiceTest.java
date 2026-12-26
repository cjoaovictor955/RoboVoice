package br.org.cep.robovoice;

import static br.org.cep.robovoice.NativeVoice.*;

/** Runs the real JNI library in a desktop JVM. No microphone or network. */
public final class NativeVoiceTest {
    private static void expect(String operation, int expected, int actual) {
        if (actual != expected) {
            throw new AssertionError(operation + " expected " + expected + ", got " + actual);
        }
    }

    private static void turns() {
        int recording = next(IDLE, TAP, false);
        expect("start", LISTENING, recording);
        int captured = next(recording, RESULT, false);
        expect("no auto-send", WAITING, captured);
        expect("confirm", THINKING, next(captured, TAP, false));
        int stopping = next(recording, TAP, false);
        expect("await recognition", FINISHING, stopping);
        int pending = next(stopping, RESULT, false);
        expect("submit once", THINKING, pending);
        int playing = next(pending, REPLY, false);
        expect("speak", SPEAKING, playing);
        expect("stop", IDLE, next(playing, DONE, false));
        expect("interrupt", IDLE, next(playing, TAP, true));
        expect("typed input", THINKING, next(IDLE, TEXT, false));
        int state = next(IDLE, TAP, true);
        for (int i = 0; i < 1000; i++) {
            expect("new turn", LISTENING, state);
            state = next(state, RESULT, true);
            expect("auto submit", THINKING, state);
            state = next(state, REPLY, true);
            expect("auto speak", SPEAKING, state);
            expect("ignore extra transcript", SPEAKING, next(state, RESULT, true));
            state = next(state, DONE, true);
        }
        expect("reset", IDLE, next(state, RESET, true));
        expect("unexpected result", IDLE, next(IDLE, RESULT, true));
        expect("negative state", IDLE, next(Integer.MIN_VALUE, TAP, false));
        expect("invalid state", IDLE, next(Integer.MAX_VALUE, RESULT, true));
        expect("unknown event", WAITING, next(WAITING, Integer.MAX_VALUE, true));
    }

    private static void animation() {
        expect("before speech", 0, mouth(Integer.MIN_VALUE, 100));
        expect("before blink", 0, blink(-1));
        expect("open eyes", 0, blink(0));
        expect("closed eyes", 1000, blink(120));
        expect("reopened", 0, blink(240));
        expect("next blink", 1000, blink(4120));
        expect("open mouth", 708, mouth(96, 100));
        expect("close mouth", 0, mouth(192, 100));
        expect("slow clamp", 708, mouth(192, Integer.MIN_VALUE));
        expect("fast clamp", 708, mouth(48, Integer.MAX_VALUE));
        for (int end = 0; end < 4000; end++) {
            for (int ms : new int[]{end, Integer.MAX_VALUE - end}) {
                int lid = blink(ms), jaw = mouth(ms, 113);
                if (lid < 0 || lid > 1000 || jaw < 0 || jaw > 1000) {
                    throw new AssertionError("Out of bounds at " + ms);
                }
            }
        }
    }

    private static void pcmRanges() {
        byte[] pcm = new byte[8195];
        expect("null array", -1, peakPcm16(null, 0, 0));
        expect("negative offset", -1, peakPcm16(pcm, -1, 2));
        expect("negative size", -1, peakPcm16(pcm, 0, -2));
        expect("odd byte count", -1, peakPcm16(pcm, 0, 1));
        expect("offset overflow", -1, peakPcm16(pcm, Integer.MAX_VALUE, 2));
        expect("size overflow", -1, peakPcm16(pcm, 4, Integer.MAX_VALUE - 1));
        expect("empty range", 0, peakPcm16(pcm, pcm.length, 0));
        pcm[0] = (byte) 0x80;
        pcm[8194] = (byte) 0x80;
        pcm[8191] = (byte) 0xff;
        pcm[8192] = 0x7f;
        expect("odd offset across four regions", 32767, peakPcm16(pcm, 1, 8192));
        pcm[2050] = (byte) 0x80;
        expect("minimum signed sample", 32768, peakPcm16(pcm, 1, 8192));
        java.util.Random random = new java.util.Random(117);
        for (int length = 2; length <= 8192; length += 14) {
            random.nextBytes(pcm);
            int start = length % 3, peak = 0;
            for (int i = start; i < start + length; i += 2)
                peak = Math.max(peak, Math.abs(pcm[i + 1] * 256 + (pcm[i] & 255)));
            expect("PCM16 reference", peak, peakPcm16(pcm, start, length));
        }
    }

    public static void main(String[] args) {
        turns();
        animation();
        pcmRanges();
        System.out.println("JNI OK: manual, continuous, cancellation, integer limits, animation, PCM16");
    }
}
