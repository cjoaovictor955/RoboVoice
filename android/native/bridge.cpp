#include "br_org_cep_robovoice_NativeVoice.h"

#if defined(_WIN64)
// The freestanding Win64 test DLL has no CRT to supply Clang's FP marker.
extern "C" int _fltused = 0;
#endif

// Rust's slice prefix check lowers to memcmp. This freestanding library
// links without a C runtime and exports only Java_* symbols.
extern "C" int memcmp(const void* left, const void* right, __SIZE_TYPE__ size) noexcept {
    const auto* a = static_cast<const unsigned char*>(left);
    const auto* b = static_cast<const unsigned char*>(right);
    for (__SIZE_TYPE__ i = 0; i < size; ++i) {
        if (a[i] != b[i]) return int(a[i]) - int(b[i]);
    }
    return 0;
}

static_assert(sizeof(jshort) == 2 && __BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__);
static_assert(sizeof(jint) == 4 && sizeof(jboolean) == 1);
extern "C" jint rv_next(jint state, jint event, jint automatic) noexcept;
extern "C" jint rv_intent(const unsigned char* text, jint bytes) noexcept;

#define RV_JNI(name) extern "C" JNIEXPORT jint JNICALL Java_br_org_cep_robovoice_NativeVoice_##name
#define RV_CONST(name) br_org_cep_robovoice_NativeVoice_##name

RV_JNI(next)(JNIEnv*, jclass, jint state, jint event, jboolean automatic) {
    return rv_next(state, event, automatic);
}

RV_JNI(localIntent)(JNIEnv* env, jclass, jbyteArray text) {
    if (!text) return -1;
    const jint bytes = env->GetArrayLength(text);
    if (!bytes) return 0;
    jbyte* data = env->GetByteArrayElements(text, nullptr);
    if (!data) return -1;
    const jint result = rv_intent(reinterpret_cast<const unsigned char*>(data), bytes);
    env->ReleaseByteArrayElements(text, data, JNI_ABORT);
    return result;
}

extern "C" jint rv_envelope(jint*, const unsigned char*, jint, jint, jint*) noexcept;

RV_JNI(envelope)(JNIEnv* env, jclass, jbyteArray pcm, jint offset, jint bytes,
                 jintArray state, jintArray page, jint index) {
    if (!pcm || !state || !page || offset < 0 || bytes <= 0 || index < 0 || index >= 300
        || offset > env->GetArrayLength(pcm) - bytes || env->GetArrayLength(state) != 5
        || env->GetArrayLength(page) != 100) return -1;
    jint s[5];
    env->GetIntArrayRegion(state, 0, 5, s);
    if (env->ExceptionCheck() || s[0] < 400 || s[0] > 153600 || s[1] < 0 || s[1] >= s[0]
        || bytes > (300 - index) * s[0] - s[1]) return -1;
    constexpr jint block = 2048;
    jbyte buffer[block];
    jint slot = index;
    while (bytes > 0) {
        const jint n = bytes < block ? bytes : block;
        env->GetByteArrayRegion(pcm, offset, n, buffer);
        if (env->ExceptionCheck()) return -1;
        jint packed[3] = {};
        const jint done = rv_envelope(s, reinterpret_cast<const unsigned char*>(buffer), n, slot, packed);
        if (done < 0 || done > 6 || slot + done > 300) return -1;
        if (done) {
            env->SetIntArrayRegion(page, slot / 3, (slot % 3 + done + 2) / 3, packed);
            if (env->ExceptionCheck()) return -1;
            slot += done;
        }
        bytes -= n;
        offset += n;
    }
    env->SetIntArrayRegion(state, 0, 5, s);
    return env->ExceptionCheck() ? -1 : slot - index;
}

// Per-mille envelope. Used only when the speech engine provides no PCM.
// Bounded integer math keeps this independent of libm on old ARM tablets.
static constexpr jint pulse(jint phase, jint half) noexcept {
    const jint rise = phase > half ? 2 * half - phase : phase;
    return rise <= 0 ? 0 : rise * 1000 / half;
}

static jint mouth(jint elapsed, jint rate) noexcept {
    if (elapsed < 0) return 0;
    const jint speed = rate < 50 ? 50 : rate > 200 ? 200 : rate;
    const jint time = (elapsed % 1000000) * speed / 100;
    const jint syllable = pulse(time % 192, 96);
    const jint accent = pulse(time % 704, 352);
    return syllable * (600 + accent * 2 / 5) / 1000;
}

RV_JNI(mouth)(JNIEnv*, jclass, jint elapsed, jint rate) {
    return mouth(elapsed, rate);
}

RV_JNI(blink)(JNIEnv*, jclass, jint elapsed) {
    return elapsed < 0 ? 0 : pulse(elapsed % 4000, 120);
}

// Read bounded regions without pinning the JVM array or retaining the audio.
RV_JNI(peakPcm16)(JNIEnv* env, jclass, jbyteArray pcm, jint offset, jint bytes) {
    if (!pcm || offset < 0 || bytes < 0 || bytes % 2 || offset > env->GetArrayLength(pcm) - bytes) return -1;
    jshort hi = 0, lo = 0;
    constexpr jint block = 2048;
    jbyte buffer[block];
    while (bytes > 0) {
        const jint n = bytes < block ? bytes : block;
        env->GetByteArrayRegion(pcm, offset, n, buffer);
        if (env->ExceptionCheck()) return -1;
        for (jint i = 0; i < n; i += 2) {
            // Unaligned PCM16 loads must also be valid at odd offsets on ARM.
            jshort sample;
            __builtin_memcpy(&sample, buffer + i, sizeof sample);
            if (sample > hi) hi = sample;
            if (sample < lo) lo = sample;
        }
        offset += n;
        bytes -= n;
    }
    return hi > -lo ? hi : -lo;
}

static float ease(float x) noexcept {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    return x * x * (3 - 2 * x);
}

static float glance(float ms, float hold) noexcept {
    // All but one gaze window are inactive at any given time.
    if (ms <= 0 || ms >= hold + 360) return 0;
    return ease(ms / 190.f) * (1 - ease((ms - hold) / 360.f));
}

// One transition per draw, including eyelids and the fallback mouth.
RV_JNI(pose)(JNIEnv* env, jclass, jint t, jfloat sinceEntry, jfloat sinceChange, jfloat sinceTouch,
        jint state, jboolean economical, jboolean animated, jboolean talking,
        jfloat oldFocus, jfloat oldThought, jfloat oldCuriosity, jfloat targetX, jfloat targetY,
        jint fallbackElapsed, jint rate, jfloatArray output) {
    if (!output || t < 0 || t >= 16000 || env->GetArrayLength(output) < RV_CONST(POSE_SIZE)) return -1;
    const float blend = animated ? ease(sinceChange / 235.f) : 1;
    const float focus = oldFocus * (1 - blend) + (state == RV_CONST(LISTENING) ? blend : 0);
    const float thinking = state == RV_CONST(THINKING) ? 1 : state == RV_CONST(FINISHING) ? .48f : 0;
    const float thought = oldThought * (1 - blend) + thinking * blend;
    float curiosity = oldCuriosity * (1 - blend) + (state == RV_CONST(WAITING) ? blend : 0);
    float x = 17 * thought, y = -18 * thought, lift = 0, wink = 0, smile = 0;
    jint blinkPhase = -1, delay = 0;
    if (animated) {
        const float welcome = 1 - ease(sinceEntry / 470.f);
        const int breathPhase = t % 4000 - 2000;
        const float breath = 1 - (breathPhase < 0 ? -breathPhase : breathPhase) / 2000.f;
        const bool quiet = economical && state == RV_CONST(IDLE) && !talking;
        lift = (quiet ? 0 : ease(breath) * 10 - 5) - welcome * 24;
        const float left = glance(t - 170, 760) + glance(t - 11000, 1150);
        const float right = glance(t - 3350, 960) + glance(t - 7460, 530) + glance(t - 14250, 720);
        const float wander = (1 - thought) * (1 - .86f * focus) * (talking ? .44f : 1);
        x += (right - left) * 19 * wander;
        y += (right * 7 - left * 13) * wander;
        curiosity += (1 - curiosity) * left * wander;
        delay = talking ? RV_CONST(SPEECH_FRAME_MS) : 140;
        if (quiet) {
            // First and last instant of each glance in the 16-second cycle.
            static constexpr int changes[] = {170, 930, 3350, 4310, 7460, 7990, 11000, 12150, 14250, 14970, 16000};
            for (int change : changes) {
                if (change >= t) {
                    delay = change == t ? 40 : change - t;
                    break;
                }
            }
        }
        if ((left > 0 && left < 1) || (right > 0 && right < 1) || welcome > 0 || blend < 1) delay = 40;
        if (sinceTouch >= 0 && sinceTouch < 1390) {
            smile = glance(sinceTouch, 1030);
            x += (targetX * 22 - x) * smile;
            y += (targetY * 20 - y) * smile;
            const float closed = ease((sinceTouch - 160) / 100.f) * (1 - ease((sinceTouch - 365) / 175.f));
            wink = targetX < 0 ? -closed : closed;
            delay = 40;
        } else {
            static constexpr int blinks[] = {860, 4490, 4820, 9500, 12920};
            for (int start : blinks) {
                const int phase = t - start;
                if (phase >= 0 && phase < 240) {
                    blinkPhase = phase;
                    delay = 40;
                    break;
                }
                if (phase < 0) {
                    if (-phase < delay) delay = -phase;
                    break;
                }
            }
        }
    }
    const jfloat values[] = {x, y, lift, focus, thought, curiosity, wink, smile,
            float(blinkPhase), float(pulse(blinkPhase, 120)), float(mouth(fallbackElapsed, rate))};
    static_assert(sizeof(values) / sizeof(jfloat) == RV_CONST(POSE_SIZE));
    env->SetFloatArrayRegion(output, 0, RV_CONST(POSE_SIZE), values);
    return delay;
}
