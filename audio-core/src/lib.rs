#![no_std]

mod avatar;
mod face;
mod intent;
mod segments;
mod synth;
mod text;
mod transcript;
mod voice;
mod wav;

use core::{panic::PanicInfo, slice};

// IDs compartilhados com voiceAnalysis.ts: dental/fricativo dependem do volume suavizado.
const SPECTRUM_NEUTRAL: u32 = 0;
const SPECTRUM_EE: u32 = 1;
const SPECTRUM_OO: u32 = 2;
const SPECTRUM_AA: u32 = 3;

#[no_mangle]
pub unsafe extern "C" fn mic_energy(samples: *const u8, len: usize) -> u32 {
    slice::from_raw_parts(samples, len)
        .iter()
        .map(|&sample| {
            let value = i32::from(sample) - 128;
            (value * value) as u32
        })
        .sum()
}

fn mean_band(frequency: &[u8], start_percent: usize, end_percent: usize) -> f64 {
    let start = frequency.len() * start_percent / 100;
    let end = (frequency.len() * end_percent / 100).max(start + 1);
    let sum: u32 = frequency[start..end].iter().map(|&sample| u32::from(sample)).sum();
    f64::from(sum) / (end - start) as f64
}

#[no_mangle]
pub unsafe extern "C" fn voice_frame(samples: *const u8, len: usize, bins: usize) -> u32 {
    let frequency = slice::from_raw_parts(samples.add(len), bins);
    let low = mean_band(frequency, 2, 18);
    let mid = mean_band(frequency, 18, 42);
    let high = mean_band(frequency, 42, 72);
    let spectrum = if high > mid * 1.08 {
        SPECTRUM_EE
    } else if low > mid * 1.22 {
        SPECTRUM_OO
    } else if mid > low * 1.04 {
        SPECTRUM_AA
    } else {
        SPECTRUM_NEUTRAL
    };
    mic_energy(samples, len) * 4 + spectrum
}

// As regras trabalham sobre UTF-16 para preservar a sequência do navegador.
fn phoneme_letter(unit: u16) -> u16 {
    match unit {
        0x41..=0x5A | 0x00C0..=0x00D6 | 0x00D8..=0x00DE => unit + 32,
        0x212A => b'k' as u16,
        _ => unit,
    }
}

fn phoneme_code(unit: u16) -> u8 {
    match unit {
        97 | 224..=228 => 1, // A Á À Â Ã Ä
        101 | 105 | 121 | 233 | 234 | 237 => 2,
        111 | 117 | 119 | 243..=246 | 250 | 252 => 3,
        109 | 98 | 112 => 4,
        102 | 118 => 5,
        115 | 122 | 99 | 231 | 116 | 100 | 110 | 108 | 114 | 106 | 103 | 120 | 107 | 113 => 6,
        33 | 63 | 161 | 191 => 7,
        _ => 0,
    }
}

fn digraph_code(first: u16, second: u16) -> Option<u8> {
    match (first, second) {
        (99, 104) => Some(8),  // CH
        (115, 104) => Some(9), // SH
        (115, 115) => Some(10), // SS
        (114, 114) => Some(11), // RR
        (108, 104) => Some(12), // LH
        (110, 104) => Some(13), // NH
        _ => None,
    }
}

fn mouth_code(code: u8) -> u8 {
    match code {
        8..=11 => 6,
        12..=13 => 2,
        _ => code,
    }
}

#[no_mangle]
pub unsafe extern "C" fn phoneme_word(input: *const u16, output: *mut u8, len: usize) -> usize {
    let word = slice::from_raw_parts(input, len);
    let output = slice::from_raw_parts_mut(output, len);
    classify(word, |index, code| output[index] = code)
}

fn classify(word: &[u16], mut emit: impl FnMut(usize, u8)) -> usize {
    let mut cursor = 0;
    let mut count = 0;
    let mut last_mouth = None;
    while cursor < word.len() {
        let first = phoneme_letter(word[cursor]);
        cursor += 1;
        if first == b'h' as u16 {
            continue;
        }
        let second = word.get(cursor).copied().map_or(0, phoneme_letter);
        let code = match digraph_code(first, second) {
            Some(code) => {
                cursor += 1;
                code
            }
            None => phoneme_code(first),
        };
        let mouth = mouth_code(code);
        if last_mouth != Some(mouth) || matches!(mouth, 1 | 3) {
            emit(count, code);
            count += 1;
            last_mouth = Some(mouth);
        }
    }
    count
}

fn phoneme_weight(code: u8) -> u32 {
    match mouth_code(code) {
        1 | 3 => 16,
        2 => 14,
        4 => 7,
        6 => 9,
        _ => 10,
    }
}

#[no_mangle]
pub unsafe extern "C" fn phoneme_timing(
    input: *const u16,
    codes: *mut u8,
    durations: *mut u32,
    len: usize,
    total_ms: f64,
) -> usize {
    let count = phoneme_word(input, codes, len);
    if count == 0 {
        return 0;
    }
    let codes = slice::from_raw_parts(codes, count);
    let durations = slice::from_raw_parts_mut(durations, count);
    let total_weight: u32 = codes.iter().copied().map(phoneme_weight).sum();
    for (&code, duration) in codes.iter().zip(durations) {
        *duration = phoneme_duration(code, total_weight, total_ms);
    }
    count
}

fn phoneme_duration(code: u8, total_weight: u32, total_ms: f64) -> u32 {
    let time = f64::from(phoneme_weight(code)) / f64::from(total_weight) * total_ms;
    ((time + 0.5) as u32).max(30)
}

// Espaços de ECMAScript. U+FEFF separa palavras, U+0085 não separa.
fn speech_space(unit: u16) -> bool {
    matches!(unit, 9..=13 | 32 | 0xa0 | 0x1680 | 0x2000..=0x200a |
        0x2028 | 0x2029 | 0x202f | 0x205f | 0x3000 | 0xfeff)
}

/// Um par início/fim UTF-16 por palavra. Os movimentos começam no mesmo
/// deslocamento do texto, com fim acumulado em ms nos bits altos e código no byte baixo.
///
/// # Safety
/// O adaptador fornece regiões distintas e alinhadas de memória linear:
/// len u16 de entrada, ceil(len/2) u32 para posições e len u32 para movimentos.
#[no_mangle]
pub unsafe extern "C" fn speech_plan(
    input: *const u16,
    spans: *mut u32,
    motion: *mut u32,
    len: usize,
    rate: f64,
    conversation: u32,
) -> usize {
    if len == 0 || len > 16_384 || !rate.is_finite() || rate <= 0.0 {
        return 0;
    }
    // No máximo uma palavra a cada duas unidades, contando o separador.
    let text = unsafe { slice::from_raw_parts(input, len) };
    let spans = unsafe { slice::from_raw_parts_mut(spans, len.div_ceil(2)) };
    let motion = unsafe { slice::from_raw_parts_mut(motion, len) };
    motion.fill(0);
    let (scale, min_ms, max_ms) = if conversation == 0 {
        (70.0, 160.0, 800.0)
    } else {
        (66.0, 180.0, 680.0)
    };
    let mut index = 0;
    let mut words = 0;
    while index < len {
        if speech_space(text[index]) {
            index += 1;
            continue;
        }
        let start = index;
        while index < len && !speech_space(text[index]) {
            index += 1;
        }
        spans[words] = start as u32 | ((index as u32) << 16);
        words += 1;

        let word = &text[start..index];
        let total_ms = (word.len() as f64 * scale / rate).clamp(min_ms, max_ms);
        let mut weight = 0;
        let frames = &mut motion[start..index];
        let count = classify(word, |i, code| {
            weight += phoneme_weight(code);
            frames[i] = u32::from(code);
        });
        // Até 16.384 movimentos × 800 ms cabem nos 24 bits superiores.
        let mut end_ms = 0;
        for frame in &mut frames[..count] {
            end_ms += phoneme_duration(*frame as u8, weight, total_ms);
            *frame |= end_ms << 8;
        }
    }
    words
}

// state = [noise floor, first voiced frame, last voiced frame, level].
#[no_mangle]
pub unsafe extern "C" fn microphone_activity(
    rms: f64,
    state: *mut f64,
    elapsed: f64,
) -> u32 {
    let state = slice::from_raw_parts_mut(state, 4);
    state[3] = (rms * 5.0).min(1.0);
    if state[1] < 0.0 && elapsed < 700.0 && rms < 0.025 {
        state[0] = state[0] * 0.82 + rms * 0.18;
    } else if rms > (state[0] * 2.2).clamp(0.008, 0.05) {
        if state[1] < 0.0 {
            state[1] = elapsed;
        }
        state[2] = elapsed;
    }
    if state[1] < 0.0 {
        0
    } else if elapsed - state[1] > 650.0 && elapsed - state[2] > 1600.0 {
        2
    } else {
        1
    }
}

#[panic_handler]
fn panic(_: &PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

extern "C" {
    static __heap_base: u8;
}

// The host grows linear memory and supplies aligned, disjoint scratch regions.
// These exports are private to the TypeScript adapter in audioCore.ts.
#[no_mangle]
pub extern "C" fn scratch_base() -> *const u8 {
    &raw const __heap_base
}

extern "C" {
    fn rv_pcm16(input: *const f32, output: *mut i16, frames: usize, channels: usize);
    fn rv_gain(input: *mut i16, count: usize, gain: f64, tail: usize) -> f64;
}

/// # Safety
/// The host lends disjoint, aligned input and output buffers for frames *
/// channels elements. The product must fit in the host scratch allocation.
#[no_mangle]
pub unsafe extern "C" fn encode_pcm16(
    input: *const f32,
    output: *mut i16,
    frames: usize,
    channels: usize,
    clip: bool,
) {
    if frames == 0 || channels == 0 {
        return;
    }
    if clip {
        // SAFETY: rv_pcm16 uses the same element counts, alignment and lifetime.
        return unsafe { rv_pcm16(input, output, frames, channels) };
    }
    let input = slice::from_raw_parts(input, frames * channels);
    let output = slice::from_raw_parts_mut(output, frames * channels);
    let quantize = |sample: f32| {
        let sample = f64::from(sample);
        let value = sample * if sample < 0.0 { 32768.0 } else { 32767.0 };
        if value >= i32::MIN as f64 && value <= i32::MAX as f64 {
            value as i32 as i16
        } else {
            // Audio sent to the MP3 encoder used Int16Array conversion (wrapping).
            (value % 65536.0) as i32 as i16
        }
    };
    for (frame, samples) in output.chunks_exact_mut(channels).enumerate() {
        for (channel, sample) in samples.iter_mut().enumerate() {
            *sample = quantize(input[channel * frames + frame]);
        }
    }
}

#[no_mangle]
pub unsafe extern "C" fn pcm_silence_edge(
    input: *const i16,
    frames: usize,
    channels: usize,
    from_end: bool,
) -> usize {
    let input = slice::from_raw_parts(input, frames * channels);
    let is_silent = |frame: &[i16]| frame.iter().all(|sample| sample.unsigned_abs() <= 160);
    let frames = input.chunks_exact(channels);
    if from_end {
        frames.rev().take_while(|frame| is_silent(frame)).count()
    } else {
        frames.take_while(|frame| is_silent(frame)).count()
    }
}

#[no_mangle]
pub unsafe extern "C" fn pcm_squared_sum(input: *const i16, samples: usize) -> f64 {
    slice::from_raw_parts(input, samples).iter().copied().map(squared_sample).sum::<i64>() as f64
}

fn squared_sample(sample: i16) -> i64 {
    let value = i64::from(sample);
    value * value
}

fn round_pcm(value: f64) -> i16 {
    // Math.round breaks ties toward positive infinity, including negative ties.
    let integer = value as i32;
    let fraction = value - f64::from(integer);
    let rounded = integer + i32::from(fraction >= 0.5) - i32::from(fraction < -0.5);
    rounded.clamp(-32768, 32767) as i16
}

#[no_mangle]
pub unsafe extern "C" fn pcm_gain_tail_squared_sum(
    input: *mut i16,
    samples: usize,
    gain: f64,
    tail_samples: usize,
) -> f64 {
    // SAFETY: the host lends an exclusive PCM block for this call.
    unsafe { rv_gain(input, samples, gain, tail_samples.min(samples)) }
}

#[no_mangle]
pub unsafe extern "C" fn pcm_crossfade(
    left: *mut i16,
    right: *const i16,
    frames: usize,
    channels: usize,
) {
    let left = slice::from_raw_parts_mut(left, frames * channels);
    let right = slice::from_raw_parts(right, frames * channels);
    for (frame, (left, right)) in left
        .chunks_exact_mut(channels)
        .zip(right.chunks_exact(channels))
        .enumerate()
    {
        let mix = (frame + 1) as f64 / (frames + 1) as f64;
        for (left, right) in left.iter_mut().zip(right) {
            *left = round_pcm(f64::from(*left) * (1.0 - mix) + f64::from(*right) * mix);
        }
    }
}
