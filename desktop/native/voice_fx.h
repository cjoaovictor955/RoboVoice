#pragma once
// Same filter frequencies and delay as src/utils/audioExporter.ts. Every
// synthesis and cloud stream is converted to 48 kHz mono before this stage.
enum class Effect : int { natural, robot, metallic, bass, radio };

int16_t limited(double sample, double peak = 1.) {
    return static_cast<int16_t>(std::lround(std::clamp(sample, -peak, peak) * 32767.));
}
struct Biquad {
    double b0, b1, b2, a1, a2;
    double z1 = 0, z2 = 0;
    double step(double x) {
        const double y = x * b0 + z1;
        z1 = x * b1 - a1 * y + z2;
        z2 = x * b2 - a2 * y;
        return y;
    }
    enum Kind { low, high, band, shelf };
    static Biquad create(Kind kind, double hz, double q = 1.122018) {
        const double angle = 2. * std::acos(-1.) * hz / 48000.;
        const double c = std::cos(angle), s = std::sin(angle);
        const double alpha = s / (2. * q), norm = 1. / (1. + alpha);
        if (kind == band)
            return {alpha * norm, 0., -alpha * norm, -2. * c * norm, (1. - alpha) * norm};
        if (kind == shelf) {
            const double a = std::pow(10., 8. / 40.);
            const double plus = a + 1., minus = a - 1., t = std::sqrt(2. * a) * s;
            const double factor = 1. / (plus + minus * c + t);
            return {a * (plus - minus * c + t) * factor, 2. * a * (minus - plus * c) * factor,
                    a * (plus - minus * c - t) * factor, -2. * (minus + plus * c) * factor,
                    (plus + minus * c - t) * factor};
        }
        const double side = kind == low ? -1. : 1.;
        const double first = (1. + side * c) * norm / 2.;
        return {first, -2. * side * first, first, -2. * c * norm, (1. - alpha) * norm};
    }
};
void applyEffect(Bytes& pcm, Effect effect) {
    if (effect == Effect::natural) return;
    const bool robot = effect == Effect::robot;
    auto first = robot ? Biquad::create(Biquad::band, 1800, 3.5) : Biquad::create(Biquad::high, 450);
    auto second = robot ? Biquad::create(Biquad::high, 320) : Biquad::create(Biquad::low, 3200);
    auto shelf = Biquad::create(Biquad::shelf, 220);
    std::array<float, 1344> delay{}; // 28 ms
    double envelope = 0., gain = 1.;
    const double attack = 1. - std::exp(-1. / (48000 * .003));
    const double release = 1. - std::exp(-1. / (48000 * .25));
    for (size_t i = 0; i < pcm.size(); i += 2) {
        if ((i & 8191) == 0) ensureActive();
        int16_t raw;
        memcpy(&raw, pcm.data() + i, sizeof(raw));
        const double x = raw / 32768.;
        double y;
        if (effect == Effect::metallic) {
            auto& tap = delay[(i / 2) % delay.size()];
            y = x * .8 + tap * .6;
            tap = static_cast<float>(x + tap * .45);
        } else if (effect == Effect::bass) {
            const double bass = shelf.step(x);
            envelope += (std::abs(bass) - envelope) * (std::abs(bass) > envelope ? attack : release);
            // Soft knee over 12 dB, ratio 6:1 above -18 dBFS.
            if ((i & 31) == 0) {
                const double over = 20. * std::log10(std::max(envelope, 1.e-6)) + 18.;
                const double excess = over < -6. ? 0. : over > 6. ? over : (over + 6.) * (over + 6.) / 24.;
                gain = std::pow(10., -excess * (5. / 6.) / 20.);
            }
            y = bass * gain;
        } else {
            y = second.step(first.step(x)) * (robot ? 1.3 : 1.4);
        }
        raw = limited(y);
        memcpy(pcm.data() + i, &raw, sizeof(raw));
    }
}

// Applied once per 20 ms capture packet. Increase gain only on speech, and
// retain the user's peak limit after both gain and noise-floor attenuation.
class InputGain {
    double gain = 1., suppression = 1.;
public:
    void adjust(std::span<int16_t> pcm, const std::array<float, RV_METRICS>& m,
                float ceilingDb, bool noise, bool automatic) {
        if (!noise && !automatic) return;
        const double before = gain * suppression;
        if (noise) {
            const double target = m[4] > .5f ? 1. : std::clamp((m[6] - 2.) / 10., .15, 1.);
            suppression += (target - suppression) * (target > suppression ? .95 : .25);
        }
        if (automatic) {
            const bool strong = m[4] > .5f || m[6] > 10.f;
            const double target = strong ? std::clamp(std::pow(10., (-21. - m[8]) / 20.), .35, 4.) : 1.;
            gain += (target - gain) * (target < gain ? .65 : .08);
        }
        const double slope = (gain * suppression - before) / static_cast<double>(pcm.size());
        const double peak = std::pow(10., ceilingDb / 20.);
        double scale = before;
        for (auto& sample : pcm) {
            scale += slope;
            sample = limited(sample * scale / 32768., peak);
        }
    }
};
