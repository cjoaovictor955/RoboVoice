#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <span>

// All state belongs to an individual Rust stream. No process-global mixer,
// heap operations or locks on the sample loop.
struct Biquad {
    double b0, b1, b2, a1, a2;
};
struct Parameters {
    Biquad highpass, lowpass;
    double gain, threshold, floor, ceiling;
    double attack, release, open, close, recovery;
};
struct Delay { double z1, z2; };
struct State {
    Delay hp, lp;
    double envelope, gate, limiter;
};
static_assert(sizeof(Parameters) == 19 * sizeof(double));
static_assert(sizeof(State) == 7 * sizeof(double));

namespace {
double filter(double sample, const Biquad& c, Delay& delay) noexcept {
    const auto y = sample * c.b0 + delay.z1;
    delay.z1 = sample * c.b1 - y * c.a1 + delay.z2;
    delay.z2 = sample * c.b2 - y * c.a2;
    return y;
}

// Avoid long-lived subnormal tails after disconnecting a microphone.
void clear_tail(Delay& delay) noexcept {
    if (std::abs(delay.z1) < 1e-18 && std::abs(delay.z2) < 1e-18) {
        delay = {};
    }
}
}

extern "C" void rv_render(State* state, const Parameters* parameters,
                           const std::int16_t* src, std::int16_t* dst, std::size_t count) noexcept {
    const auto input = std::span<const std::int16_t>{src, count};
    auto output = std::span<std::int16_t>{dst, count};
    auto& s = *state;
    const auto& p = *parameters;
    const int limit = std::min(32768, static_cast<int>(p.ceiling * 32768.0));
    for (std::size_t i = 0; i < count; ++i) {
        const auto x = static_cast<double>(input[i]) / 32768.0;
        const auto filtered = filter(filter(x, p.highpass, s.hp), p.lowpass, s.lp);

        // The noise gate senses the filtered input *before* makeup gain.
        const auto power = filtered * filtered;
        s.envelope += (power - s.envelope) * (power > s.envelope ? p.attack : p.release);
        const auto target = s.envelope >= p.threshold ? 1.0 : p.floor;
        s.gate += (target - s.gate) * (target > s.gate ? p.open : p.close);
        if (p.floor == 1.0) s.gate = 1.0;

        const auto sample = filtered * p.gain * s.gate;
        const auto magnitude = std::abs(sample);
        const auto max_gain = magnitude > p.ceiling ? p.ceiling / magnitude : 1.0;
        s.limiter = std::min(max_gain, s.limiter + (1.0 - s.limiter) * p.recovery);
        const auto value = sample * s.limiter * 32768.0;
        const auto rounded = static_cast<int>(value + (value < 0.0 ? -0.5 : 0.5));
        output[i] = static_cast<std::int16_t>(std::clamp(rounded, -limit, std::min(limit, 32767)));
    }
    clear_tail(s.hp);
    clear_tail(s.lp);
    if (s.envelope < 1e-30) s.envelope = 0.0;
}
