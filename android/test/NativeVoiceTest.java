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

    public static void main(String[] args) {
        turns();
        animation();
        System.out.println("JNI OK: manual, continuous, cancellation, integer limits, animation");
    }
}
