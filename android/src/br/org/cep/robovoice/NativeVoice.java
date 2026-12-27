package br.org.cep.robovoice;

/** JNI contract shared by the Android controller and the native tests. */
final class NativeVoice {
    static final int IDLE = 0, LISTENING = 1, FINISHING = 2, THINKING = 3,
        SPEAKING = 4, WAITING = 5;
    static final int TAP = 10, RESULT = 11, REPLY = 12, DONE = 13,
        RESET = 14, TEXT = 15;
    static final int POSE_SIZE = 11, SPEECH_FRAME_MS = SpeechEnvelope.FRAME_MS;

    static { System.loadLibrary("robovoice"); }
    private NativeVoice() {}
    static native int next(int state, int event, boolean auto);
    // Caller supplies an unshared array of normalized ASCII text.
    static native int localIntent(byte[] text);
    static native int mouth(int elapsedMs, int ratePercent);
    static native int peakPcm16(byte[] pcm, int offset, int bytes);
    static native int envelope(byte[] pcm, int offset, int bytes, int[] state, int[] page, int index);
    static native int blink(int elapsedMs);
    static native int pose(int phase, float sinceEntry, float sinceChange, float sinceTouch,
            int state, boolean economical, boolean animated, boolean talking,
            float oldFocus, float oldThought, float oldCuriosity, float targetX, float targetY,
            int fallbackElapsed, int rate, float[] output);
}
