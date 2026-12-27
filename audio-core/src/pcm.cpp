// A entrada do Web Audio é planar. O WAV recebe amostras intercaladas.
using U32 = unsigned int;
using Sample = short;
static_assert(sizeof(U32) == 4 && sizeof(Sample) == 2 && sizeof(float) == 4);

namespace {
Sample quantize(float sample) noexcept {
    // DataView.setInt16 converte NaN em zero. A multiplicação precisa de f64
    // para não arredondar valores logo abaixo de um inteiro antes do corte.
    if (sample != sample) return 0;
    const double value = sample < -1 ? -1 : sample > 1 ? 1 : sample;
    return static_cast<Sample>(value * (value < 0 ? 32768 : 32767));
}

Sample amplify(double value) noexcept {
    // Math.round desempata para cima, inclusive em -0,5.
    const int whole = static_cast<int>(value);
    const double fraction = value - whole;
    const int rounded = whole + (fraction >= 0.5) - (fraction < -0.5);
    return static_cast<Sample>(rounded > 32767 ? 32767 : rounded < -32768 ? -32768 : rounded);
}
}

// O Rust empresta duas regiões distintas por chamada, cada uma contendo
// frames * channels elementos. Nenhum ponteiro é guardado após o retorno.
extern "C" void rv_pcm16(const float* input, Sample* output, U32 frames, U32 channels) noexcept {
    if (channels == 1) {
        for (U32 i = 0; i < frames; ++i) output[i] = quantize(input[i]);
    } else if (channels == 2) {
        const float* right = input + frames;
        for (U32 i = 0; i < frames; ++i) {
            output[2 * i] = quantize(input[i]);
            output[2 * i + 1] = quantize(right[i]);
        }
    } else {
        for (U32 i = 0; i < frames; ++i) {
            for (U32 c = 0; c < channels; ++c) *output++ = quantize(input[c * frames + i]);
        }
    }
}

// A janela final participa do RMS do próximo trecho. Acumulá-la durante
// o ganho evita varrer e copiar a cauda novamente.
extern "C" double rv_gain(Sample* input, U32 count, double gain, U32 tail) noexcept {
    // Com amostras inteiras, ganhos maiores já saturam toda entrada não nula.
    // Limitar uma vez mantém a conversão para int definida em todo o bloco.
    if (gain != gain) gain = 0;
    if (gain > 32768) gain = 32768;
    if (gain < -32768) gain = -32768;
    const U32 start = count - tail;
    for (U32 i = 0; i < start; ++i) input[i] = amplify(input[i] * gain);
    unsigned long long squared = 0;
    for (U32 i = start; i < count; ++i) {
        const Sample sample = amplify(input[i] * gain);
        input[i] = sample;
        squared += sample * sample;
    }
    return static_cast<double>(squared);
}
