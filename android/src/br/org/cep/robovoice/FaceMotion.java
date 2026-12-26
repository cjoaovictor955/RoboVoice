package br.org.cep.robovoice;

import static br.org.cep.robovoice.NativeVoice.*;

/** Mutable pose, in the face's 1000-unit coordinate system. The clock is monotonic. */
final class FaceMotion {
    private static final int[] BLINKS = {860, 4490, 4820, 9500, 12920};
    // First and last instants of each gaze transition in the 16 second cycle.
    private static final int[] CHANGES = {170, 930, 3350, 4310, 7460, 7990, 11000, 12150, 14250, 14970, 16000};
    boolean economical;
    private long entered, changed, touched = -2000;
    private float targetX, targetY, oldFocus, oldThought, oldCuriosity;
    int state = IDLE;
    float x, y, lift, focus, thought, curiosity, wink, smile;
    int blinkPhase, delay;

    void enter(long now) {
        entered = now;
        touched = -2000;
    }

    void change(int next, long now) {
        if (state == next) return;
        oldFocus = focus;
        oldThought = thought;
        oldCuriosity = curiosity;
        state = next;
        changed = now;
    }

    void lookAt(float horizontal, float vertical, long now) {
        targetX = Math.max(-1, Math.min(1, horizontal));
        targetY = Math.max(-1, Math.min(1, vertical));
        touched = now;
    }

    private static float ease(float x) {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        return x * x * (3 - 2 * x);
    }

    // Quick refocus, a pause to see the visitor, then a gentler return.
    private static float glance(int ms, int hold) {
        return ease(ms / 190f) * (1 - ease((ms - hold) / 360f));
    }

    void sample(long now, boolean animated, boolean talking) {
        int t = (int) ((now - entered) % 16000);
        float blend = animated ? ease((now - changed) / 235f) : 1;
        focus = oldFocus * (1 - blend) + (state == LISTENING ? blend : 0);
        float thinking = state == THINKING ? 1 : state == FINISHING ? .48f : 0;
        thought = oldThought * (1 - blend) + thinking * blend;
        curiosity = oldCuriosity * (1 - blend) + (state == WAITING ? blend : 0);
        x = 17 * thought;
        y = -18 * thought;
        smile = lift = wink = 0;
        blinkPhase = -1;
        delay = 0;
        if (!animated) return;

        float welcome = 1 - ease((now - entered) / 470f);
        float breath = 1 - Math.abs((now - entered) % 4000 - 2000) / 2000f;
        boolean quiet = economical && state == IDLE && !talking;
        lift = (quiet ? 0 : ease(breath) * 10 - 5) - welcome * 24;
        float left = glance(t - 170, 760) + glance(t - 11000, 1150);
        float right = glance(t - 3350, 960) + glance(t - 7460, 530) + glance(t - 14250, 720);
        float wander = (1 - thought) * (1 - .86f * focus) * (talking ? .44f : 1);
        x += (right - left) * 19 * wander;
        y += (right * 7 - left * 13) * wander;
        curiosity += (1 - curiosity) * left * wander;
        delay = talking ? SpeechEnvelope.FRAME_MS : 140;
        if (quiet) {
            for (int change : CHANGES) {
                if (change >= t) {
                    delay = change == t ? 40 : change - t;
                    break;
                }
            }
        }
        if ((left > 0 && left < 1) || (right > 0 && right < 1) || welcome > 0 || blend < 1) delay = 40;

        long age = now - touched;
        if (age >= 0 && age < 1390) {
            int ms = (int) age;
            float follow = glance(ms, 1030);
            x += (targetX * 22 - x) * follow;
            y += (targetY * 20 - y) * follow;
            float closed = ease((ms - 160) / 100f) * (1 - ease((ms - 365) / 175f));
            wink = targetX < 0 ? -closed : closed;
            smile = follow;
            delay = 40;
        } else {
            for (int start : BLINKS) {
                int phase = t - start;
                if (phase >= 0 && phase < 240) {
                    blinkPhase = phase;
                    delay = 40;
                    break;
                }
                if (phase < 0) {
                    delay = Math.min(delay, -phase);
                    break;
                }
            }
        }
    }
}
