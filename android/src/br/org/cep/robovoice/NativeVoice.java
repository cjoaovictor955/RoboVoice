package br.org.cep.robovoice;

/** Scalar JNI contract shared by the Android controller and the native tests. */
final class NativeVoice {
    static final int IDLE = 0, LISTENING = 1, FINISHING = 2, THINKING = 3,
        SPEAKING = 4, WAITING = 5;
    static final int TAP = 10, RESULT = 11, REPLY = 12, DONE = 13,
        RESET = 14, TEXT = 15;

    static { System.loadLibrary("robovoice"); }
    private NativeVoice() {}
    static native int next(int state, int event, boolean auto);
    static native int mouth(int elapsedMs, int ratePercent);
    static native int blink(int elapsedMs);
}
