#include "rvdsp.h"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <numbers>
#include <span>
#include <thread>
#include <vector>

namespace {
using Settings = std::array<float, RV_CONFIG>;
using Readings = std::array<float, RV_METRICS>;
using Audio = std::vector<int16_t>;
constexpr Settings bypass{0, -50, 0, 0, 0, 0, 8};

void require(bool ok, const char* name) {
    if (!ok) {
        std::cerr << "FAILED: " << name << '\n';
        std::exit(1);
    }
}

Audio tone(int rate, int hz, int peak = 16384) {
    Audio signal(static_cast<size_t>(rate / 10));
    for (size_t i = 0; i < signal.size(); ++i) {
        const auto phase = static_cast<double>(i) * 2.0 * std::numbers::pi * hz / rate;
        signal[i] = static_cast<int16_t>(std::lround(std::sin(phase) * peak));
    }
    return signal;
}

Readings process(int h, std::span<int16_t> pcm, const Settings& options = bypass) {
    Readings values{};
    require(rv_process(h, pcm.data(), pcm.data(), static_cast<int32_t>(pcm.size()),
                       options.data(), values.data()) == RV_OK, "process");
    for (auto x : values) require(std::isfinite(x), "finite metric");
    return values;
}

void measurement(int rate) {
    const auto h = rv_new(rate);
    require(h > 0, "open");
    Audio silence(static_cast<size_t>(rate / 10));
    auto m = process(h, silence);
    require(m[0] == -120 && m[1] == -120 && m[4] == 0 && m[5] == 0, "silence");
    auto sine = tone(rate, 220);
    const auto original = sine;
    m = process(h, sine);
    require(original == sine, "exact unity pass through");
    require(std::abs(m[0] + 6.02) < .05 && std::abs(m[1] + 9.03) < .05, "half scale sine");
    require(m[4] == 1 && m[6] > 30 && std::abs(m[5] - 220) < 2, "voiced pitch");
    require(std::abs(m[11] - 220) <= 5.1, "crossing rate");
    Audio clipped{-32768, 0, 32767, 100};
    m = process(h, clipped);
    require(m[3] == 0.5 && clipped.front() == -32768 && clipped[2] == 32767, "clipping");
    require(rv_free(h) == 0, "free");
}

void dynamics() {
    const auto h = rv_new(48000);
    auto signal = tone(48000, 440, 4096);
    auto cfg = bypass;
    cfg[0] = 6;
    auto m = process(h, signal, cfg);
    require(std::abs((m[8] - m[1]) - 6) < 0.02, "gain");
    cfg[0] = 24;
    cfg[4] = -9;
    m = process(h, signal, cfg);
    require(m[10] < -8 && m[7] <= -9 && m[7] > -9.1, "limiter ceiling");
    require(rv_reset(h) == 0, "reset");
    cfg = bypass;
    cfg[1] = -35;
    cfg[5] = 36;
    for (int pass = 0; pass < 7; ++pass) {
        signal = tone(48000, 330, 40);
        m = process(h, signal, cfg);
    }
    require(m[9] < -35 && m[8] < m[1] - 25, "gate closes");
    signal = tone(48000, 330, 4000);
    m = process(h, signal, cfg);
    require(m[9] > -0.1 && m[8] > m[1] - 1, "gate reopens");

    cfg = bypass;
    cfg[2] = 400;
    signal = tone(48000, 40);
    m = process(h, signal, cfg);
    require(m[8] < m[1] - 30, "HP rejects rumble");
    cfg[2] = 0;
    cfg[3] = 1000;
    signal = tone(48000, 8000);
    m = process(h, signal, cfg);
    require(m[8] < m[1] - 30, "LP rejects high frequencies");
    cfg[2] = 75;
    signal = tone(48000, 330);
    m = process(h, signal, cfg);
    require(std::abs(m[8] - m[1]) < 0.5, "speech band survives");
    require(rv_free(h) == 0, "release dynamics");
}

void stream() {
    const auto h = rv_new(44100);
    auto pcm = tone(44100, 330);
    const auto original = pcm;
    Audio reference(pcm.size());
    Readings m{};
    require(rv_process(h, pcm.data(), reference.data(), static_cast<int32_t>(pcm.size()),
                        nullptr, m.data()) == RV_OK, "default options");
    require(pcm == original && pcm != reference, "disjoint output, unchanged source");
    require(rv_reset(h) == RV_OK, "reset stream");
    auto remaining = std::span{pcm};
    while (!remaining.empty()) {
        const auto count = std::min<size_t>(113, remaining.size());
        m = process(h, remaining.first(count), Settings{0, -50, 80, 0, -1, 18, 8});
        remaining = remaining.subspan(count);
    }
    require(pcm == reference && std::abs(m[5] - 330) < 2, "irregular packet continuity");
    require(rv_reset(h) == 0, "reset noise meter");
    uint32_t seed = 17;
    for (int pass = 0; pass < 20; ++pass) {
        for (auto& value : pcm) {
            seed = seed * 1664525u + 1013904223u;
            value = static_cast<int16_t>(static_cast<int>(seed >> 21) - 1024);
        }
        m = process(h, pcm);
    }
    require(std::abs(m[2] - m[1]) < 1 && m[4] == 0 && m[5] == 0, "noise calibration");
    require(rv_free(h) == 0 && rv_free(h) == RV_BAD_HANDLE, "double free rejected");
    const auto next = rv_new(44100);
    require(next > 0 && next != h && rv_reset(h) == RV_BAD_HANDLE, "stale handle rejected");
    require(rv_free(next) == 0, "Release second stream");
}

void invalid() {
    require(rv_version() == 1 && rv_new(7999) == RV_BAD_FORMAT && rv_new(96001) == RV_BAD_FORMAT, "ABI and rates");
    const auto h = rv_new(16000);
    Audio values(96001, 1234);
    Readings metrics{};
    require(rv_process(h, nullptr, values.data(), 1, nullptr, metrics.data()) == RV_BAD_BUFFER, "null input");
    require(rv_process(h, values.data(), values.data(), 1, nullptr, nullptr) == RV_BAD_BUFFER, "null meters");
    require(rv_process(h, values.data(), values.data() + 1, 2, nullptr, metrics.data()) == RV_BAD_BUFFER, "overlap");
    require(rv_process(h, values.data(), values.data(), 0, nullptr, metrics.data()) == RV_BAD_FORMAT, "empty");
    require(rv_process(h, values.data(), values.data(), 96001, nullptr, metrics.data()) == RV_BAD_FORMAT, "oversize");
    for (size_t i = 0; i < bypass.size(); ++i) {
        auto cfg = bypass;
        cfg[i] = std::numeric_limits<float>::quiet_NaN();
        require(rv_process(h, values.data(), values.data(), 1, cfg.data(), metrics.data()) == RV_BAD_CONFIG, "nonfinite");
    }
    auto reversed = bypass;
    reversed[2] = 500;
    reversed[3] = 400;
    require(rv_process(h, values.data(), values.data(), 1, reversed.data(), metrics.data()) == RV_BAD_CONFIG, "crossed filters");
    require(values.front() == 1234, "invalid config preserves buffer");
    process(h, std::span{values}.first(RV_MAX_SAMPLES));
    require(rv_free(h) == 0, "free invalid test");
    std::array<int32_t, 32> handles{};
    for (auto& handle : handles) { handle = rv_new(16000); require(handle > 0, "open pool"); }
    require(rv_new(16000) == RV_CAPACITY, "pool limit");
    for (auto handle : handles) require(rv_free(handle) == 0, "free pool");
}
}

int main() {
    invalid();
    stream();
    dynamics();
    {
        std::vector<std::jthread> workers;
        for (int rate : {8000, 11025, 16000, 22050, 44100, 48000, 96000}) {
            workers.emplace_back(measurement, rate);
        }
    }
    std::array<float, RV_BENCH> result{};
    require(rv_bench(16000, 0, result.data()) == RV_BAD_FORMAT, "bench length");
    require(rv_bench(48000, 2, result.data()) == 0 && result[0] > 0 && result[1] > 0
            && std::abs(result[1] * result[2] - 100.0f) < .01f && result[3] < 0, "benchmark");
    std::cout << "PASS: ABI, validation, 7 parallel rates, meters, filters, dynamics, stream and benchmark\n";
}
