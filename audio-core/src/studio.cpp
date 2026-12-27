// O worker empresta um bloco de PCM ao núcleo durante uma única chamada.
// Não há alocação, retenção de ponteiros ou retorno ao JavaScript entre pulsos.
using U32 = unsigned int;
static_assert(sizeof(U32) == 4 && sizeof(float) == 4 && sizeof(double) == 8);

extern "C" double rv_sin(double) noexcept;
extern "C" double rv_cos(double) noexcept;
extern "C" double rv_pow(double, double) noexcept;
extern "C" void synth_pulse(const double*, float*, U32) noexcept;

namespace {
constexpr double Pi = 3.141592653589793;
constexpr double Rate = 44100;
constexpr double Formants[] = {500, 850, 1400, 2100, 700};

U32 boundary(U32 index, double period) noexcept {
    const double position = index * period;
    const auto first = static_cast<U32>(position);
    return first + (first < position);
}
}

// Apenas o adaptador Rust faz chamadas externas. Ele verifica os comprimentos,
// os limites numéricos e o alinhamento antes de emprestar o destino.
extern "C" U32 rv_render(float* output, U32 capacity, U32 frames, U32 count,
                         U32 index, double period, double base) noexcept {
    U32 written = 0;
    const U32 first = index;
    const double duration = period * 0.82;
    const double decay = rv_pow(0.001 / 0.35, 1.0 / (duration - 882));
    while (index < count) {
        const U32 start = boundary(index, period);
        const U32 end = index + 1 == count ? frames : boundary(index + 1, period);
        if (end <= start || end - start > capacity - written) break;
        const double inflection = rv_sin(static_cast<double>(index) / count * Pi) * 15;
        const double frequency = base + inflection;
        const double target = base * 0.95 + inflection;
        const double omega = 2 * Pi * Formants[index % 5] / Rate;
        const double alpha = rv_sin(omega) / 8;
        const double params[] = {
            frequency / Rate, rv_pow((target < 40 ? 40 : target) / frequency, 1.0 / duration),
            decay, alpha / (1 + alpha), -2 * rv_cos(omega) / (1 + alpha),
            (1 - alpha) / (1 + alpha), index * period, duration,
        };
        synth_pulse(params, output + written, end - start);
        written += end - start;
        ++index;
    }
    // Até 120 pulsos por bloco e até 131072 amostras, sem BigInt no navegador.
    return ((index - first) << 18) | written;
}
