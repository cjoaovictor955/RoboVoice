// JNI static methods. Only scalar arguments cross this boundary. Neither
// JNIEnv nor the class is accessed, retained or passed to another thread.
using jint = __INT32_TYPE__;
using jboolean = unsigned char;
static_assert(sizeof(jint) == 4 && sizeof(jboolean) == 1);
extern "C" jint rv_next(jint state, jint event, jint automatic) noexcept;

#define RV_JNI(name) extern "C" __attribute__((visibility("default"))) jint Java_br_org_cep_robovoice_NativeVoice_##name

RV_JNI(next)(void*, void*, jint state, jint event, jboolean automatic) noexcept {
    return rv_next(state, event, automatic);
}

// Per-mille envelope. Used only when the speech engine provides no PCM.
// Bounded integer math keeps this independent of libm on old ARM tablets.
static constexpr jint pulse(jint phase, jint half) noexcept {
    const jint rise = phase > half ? 2 * half - phase : phase;
    return rise <= 0 ? 0 : rise * 1000 / half;
}

RV_JNI(mouth)(void*, void*, jint elapsed, jint rate) noexcept {
    if (elapsed < 0) return 0;
    const jint speed = rate < 50 ? 50 : rate > 200 ? 200 : rate;
    const jint time = (elapsed % 1000000) * speed / 100;
    const jint syllable = pulse(time % 192, 96);
    const jint accent = pulse(time % 704, 352);
    return syllable * (600 + accent * 2 / 5) / 1000;
}

RV_JNI(blink)(void*, void*, jint elapsed) noexcept {
    return elapsed < 0 ? 0 : pulse(elapsed % 4000, 120);
}
