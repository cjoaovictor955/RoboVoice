// A entrada do Web Audio é planar. O WAV recebe amostras intercaladas.
using U32 = unsigned int;
using Sample = short;
static_assert(sizeof(U32) == 4 && sizeof(Sample) == 2 && sizeof(float) == 4);

namespace {
Sample quantize(float sample) noexcept {
    // DataView.setInt16 converte NaN em zero. A multiplicação precisa de f64
    // para não arredondar valores logo abaixo de um inteiro antes do corte.
    // Na faixa habitual, um único teste de magnitude exclui a saturação
    // e os valores não finitos antes de converter para inteiro.
    if (__builtin_fabsf(sample) < 1.0f) {
        return static_cast<Sample>(double(sample) * (sample < 0 ? 32768.0 : 32767.0));
    }
    return sample >= 1 ? 32767 : sample <= -1 ? -32768 : 0;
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

// AnalyserNode fornece 8 bits sem sinal com centro em 128. Os quatro
// acumuladores independentes evitam encadear cada soma à amostra anterior.
// O adaptador limita o bloco a 32768 amostras, no máximo 2^29 de energia.
extern "C" U32 rv_energy(const unsigned char* input, U32 count) noexcept {
    const auto squared = [](unsigned char x) -> U32 {
        const int centered = int(x) - 128;
        return static_cast<U32>(centered * centered);
    };
    U32 a = 0, b = 0, c = 0, d = 0;
    while (count >= 4) {
        a += squared(input[0]);
        b += squared(input[1]);
        c += squared(input[2]);
        d += squared(input[3]);
        input += 4;
        count -= 4;
    }
    for (U32 i = 0; i < count; ++i) a += squared(input[i]);
    return (a + b) + (c + d);
}
