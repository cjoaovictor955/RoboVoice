package br.org.cep.robovoice;

import static br.org.cep.robovoice.NativeVoice.*;

/** Simulated monotonic time. Measures scheduled poses, not device frame rate. */
public final class FaceMotionTest {
    private static void check(boolean ok, String description) {
        if (!ok) throw new AssertionError(description);
    }

    private static void idle() {
        FaceMotion pose = new FaceMotion();
        pose.enter(0);
        pose.sample(0, true, false);
        float first = pose.lift;
        pose.sample(450, true, false);
        check(pose.lift > first + 20 && pose.x < -10, "Arrival and curious glance");
        int previous = -1000, blinks = 0, scheduled = 0;
        boolean doubleBlink = false;
        for (int t = 0; t < 16000; t += pose.delay) {
            pose.sample(t, true, false);
            check(pose.delay > 0 && pose.delay <= 140, "Bounded frame delay");
            check(Math.abs(pose.x) <= 22 && Math.abs(pose.y) <= 20, "Pupil stays in eye");
            if (pose.blinkPhase == 0) {
                blinks++;
                doubleBlink |= t - previous < 500;
                previous = t;
            }
            scheduled++;
        }
        check(blinks >= 3 && doubleBlink, "Schedule reaches both blinks");
        check(scheduled < 16 * 12, "Idle animation should spend time at rest");
        pose.sample(15999, true, false);
        float last = pose.lift;
        pose.sample(16000, true, false);
        check(Math.abs(last - pose.lift) < .01f && pose.x == 0 && pose.y == 0, "Loop seam");
        System.out.println("Idle schedule over 16 s: " + scheduled + " poses, " + blinks + " blinks");
    }

    private static void economy() {
        FaceMotion pose = new FaceMotion();
        pose.economical = true;
        pose.enter(0);
        int scheduled = 0, blinks = 0;
        for (int t = 0; t < 16000; t += pose.delay) {
            pose.sample(t, true, false);
            check(pose.delay > 0 && pose.delay < 4000, "Wake for the next expression");
            if (pose.blinkPhase == 0) blinks++;
            scheduled++;
        }
        check(blinks == 5 && scheduled < 150, "Idle rests between all five blinks");
        pose.lookAt(1, 0, 16000);
        pose.sample(16230, true, false);
        check(pose.delay == 40 && pose.x == 22, "Touch immediately wakes economy mode");
        pose.change(SPEAKING, 18000);
        pose.sample(18500, true, true);
        check(pose.delay <= SpeechEnvelope.FRAME_MS, "Speech remains responsive");
        for (FaceSetting setting : FaceSetting.values()) {
            check(setting.clamp(Integer.MAX_VALUE) == setting.max && setting.clamp(Integer.MIN_VALUE) == setting.min,
                    "Clamp saved settings");
            check(setting.clamp(setting.initial) == setting.initial, "Valid default");
        }
        System.out.println("Economy schedule over 16 s: " + scheduled + " poses, " + blinks + " blinks");
    }

    private static void events() {
        FaceMotion pose = new FaceMotion();
        long start = 4_000_000_000L;
        pose.enter(start);
        pose.change(LISTENING, start);
        pose.sample(start + 300, true, false);
        check(pose.focus == 1 && Math.abs(pose.x) < 4, "Listening looks ahead");
        pose.change(THINKING, start + 300);
        pose.sample(start + 600, true, false);
        check(pose.x > 0 && pose.y < 0 && pose.thought == 1, "Thinking looks up");
        pose.lookAt(-2, 3, start + 600);
        pose.sample(start + 900, true, false);
        check(pose.x == -22 && pose.y == 20 && pose.wink == -1, "Look and wink left");
        check(pose.blinkPhase == -1, "Wink suppresses a coinciding blink");
        pose.lookAt(.7f, -.6f, start + 910);
        pose.sample(start + 1200, true, false);
        check(pose.x > 0 && pose.y < 0 && pose.wink == 1, "Latest tap wins");
        pose.change(SPEAKING, start + 1200);
        pose.sample(start + 2500, true, true);
        check(pose.delay <= SpeechEnvelope.FRAME_MS && pose.wink == 0, "Mouth cadence");
        pose.sample(start + 2501, false, true);
        check(pose.delay == 0 && pose.lift == 0 && pose.wink == 0 && pose.blinkPhase < 0,
                "Reduced motion stops the clock");
        pose.change(WAITING, start + 2502);
        pose.sample(start + 2502, false, false);
        check(pose.curiosity == 1 && pose.delay == 0, "State changes remain visible without motion");
    }

    public static void main(String[] args) {
        idle();
        economy();
        events();
    }
}
