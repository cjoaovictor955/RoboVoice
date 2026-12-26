package br.org.cep.robovoice;

import static br.org.cep.robovoice.NativeVoice.*;

/** Mutable pose, in the face's 1000-unit coordinate system. The clock is monotonic. */
final class FaceMotion {
    private final float[] output = new float[POSE_SIZE];
    boolean economical;
    private long entered, changed, touched = -2000;
    private float targetX, targetY, oldFocus, oldThought, oldCuriosity;
    int state = IDLE;
    float x, y, lift, focus, thought, curiosity, wink, smile;
    int blinkPhase, delay, lid, fallbackMouth;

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

    void sample(long now, boolean animated, boolean talking) {
        sample(now, animated, talking, -1, 100);
    }

    void sample(long now, boolean animated, boolean talking, int fallbackElapsed, int rate) {
        // Reduce the long clock before conversion so the cycle stays exact after days of uptime.
        long elapsed = now - entered;
        delay = NativeVoice.pose((int) (elapsed % 16000), elapsed, now - changed, now - touched,
                state, economical, animated, talking, oldFocus, oldThought, oldCuriosity,
                targetX, targetY, fallbackElapsed, rate, output);
        if (delay < 0) throw new IllegalStateException("Invalid native pose");
        x = output[0];
        y = output[1];
        lift = output[2];
        focus = output[3];
        thought = output[4];
        curiosity = output[5];
        wink = output[6];
        smile = output[7];
        blinkPhase = (int) output[8];
        lid = (int) output[9];
        fallbackMouth = (int) output[10];
    }
}
