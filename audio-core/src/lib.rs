#![no_std]

mod avatar;
mod face;
mod intent;
mod phonemes;
mod segments;
mod studio;
mod synth;
mod text;
mod transcript;
mod voice;
mod wav;

use core::{panic::PanicInfo, slice};
use text::space as speech_space;

// IDs compartilhados com voiceAnalysis.ts: dental/fricativo dependem do volume suavizado.
const SPECTRUM_NEUTRAL: u32 = 0;
const SPECTRUM_EE: u32 = 1;
const SPECTRUM_OO: u32 = 2;
const SPECTRUM_AA: u32 = 3;

extern "C" {
    fn rv_energy(input: *const u8, count: usize) -> u32;
}

/// # Safety
/// O chamador empresta len bytes de amostras durante a chamada.
#[no_mangle]
pub unsafe extern "C" fn mic_energy(samples: *const u8, len: usize) -> u32 {
    if len == 0 || samples.is_null() {
        return 0;
    }
    // SAFETY: C++ apenas lê os bytes fornecidos e não guarda o ponteiro.
    unsafe { rv_energy(samples, len) }
}

fn mean_band(frequency: &[u8], start_percent: usize, end_percent: usize) -> f64 {
    let start = frequency.len() * start_percent / 100;
    let end = (frequency.len() * end_percent / 100).max(start + 1);
    let sum: u32 = frequency[start..end].iter().map(|&sample| u32::from(sample)).sum();
    f64::from(sum) / (end - start) as f64
}

#[no_mangle]
pub unsafe extern "C" fn voice_frame(samples: *const u8, len: usize, bins: usize) -> u32 {
    if bins == 0 {
        return mic_energy(samples, len) * 4;
    }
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
