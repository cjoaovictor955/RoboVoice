//! Offline robot voice, mono 44.1 kHz. Each pulse starts with a fresh oscillator
//! and bandpass state, just like the independent Web Audio nodes.

// Smooth the two samples around each sawtooth wrap (polynomial BLEP).
fn saw(phase: f64, step: f64) -> f64 {
    let correction = if phase < step {
        let t = 1.0 - phase / step;
        t * t
    } else if phase > 1.0 - step {
        let t = 1.0 - (1.0 - phase) / step;
        -t * t
    } else {
        0.0
    };
    // The built-in band-limited saw is normalized including its overshoot.
    (2.0 * phase - 1.0 + correction) * 0.85
}

/// # Safety
/// AudioCore provides eight aligned f64 coefficients and a distinct, writable,
/// aligned buffer of at most 131072 f32 samples in the current Wasm memory.
#[no_mangle]
pub unsafe extern "C" fn synth_pulse(params: *const f64, output: *mut f32, frames: usize) {
    if frames > 131_072 {
        return;
    }
    // SAFETY: the host reserves both regions before calling this export.
    let [mut step, glide, decay, b0, a1, a2, start, duration] =
        unsafe { *params.cast::<[f64; 8]>() };
    let output = unsafe { core::slice::from_raw_parts_mut(output, frames) };
    // Match the original Chromium graph at sub-quantum starts: the oscillator
    // keeps its 440 Hz default until the first automated frequency samples.
    let whole = start as u32;
    let first = whole.saturating_add(u32::from(start > f64::from(whole)));
    let offset = f64::from(first) - start;
    let position = first as usize % 128;
    let initial = position.min(128 - position);
    let mut phase = 0.5 + offset * step;
    let mut envelope = 0.35;
    let (mut x1, mut x2, mut y1, mut y2) = (0.0, 0.0, 0.0, 0.0);
    for (index, sample) in output.iter_mut().enumerate() {
        let time = index as f64 + offset;
        let (source, gain) = if time < duration {
            let increment = if index < initial {
                440.0 / 44100.0
            } else {
                step
            };
            let source = saw(phase, increment);
            phase += increment;
            if phase >= 1.0 {
                phase -= 1.0;
            }
            step *= glide;
            let gain = if time < 882.0 {
                0.001 + 0.349 * time / 882.0
            } else {
                let value = envelope;
                envelope *= decay;
                value
            };
            (source, gain)
        } else {
            // Let the filter ring out after the oscillator stops.
            (0.0, 0.001)
        };
        let filtered = b0 * (source - x2) - a1 * y1 - a2 * y2;
        (x2, x1, y2, y1) = (x1, source, y1, filtered);
        *sample = (filtered * gain) as f32;
    }
}

extern "C" {
    fn rv_render(
        out: *mut f32,
        capacity: u32,
        frames: u32,
        count: u32,
        index: u32,
        period: f64,
        base: f64,
    ) -> u32;
}

#[no_mangle]
extern "C" fn rv_sin(x: f64) -> f64 {
    libm::sin(x)
}
#[no_mangle]
extern "C" fn rv_cos(x: f64) -> f64 {
    libm::cos(x)
}
#[no_mangle]
extern "C" fn rv_pow(x: f64, y: f64) -> f64 {
    libm::pow(x, y)
}

/// # Safety
/// O worker reserva capacity amostras f32 alinhadas e graváveis. O bloco é
/// exclusivo durante a chamada. Nenhum ponteiro sobrevive ao retorno.
#[no_mangle]
pub unsafe extern "C" fn synth_block(
    out: *mut f32,
    capacity: u32,
    frames: u32,
    count: u32,
    index: u32,
    period: f64,
    base: f64,
) -> u32 {
    let length = period * f64::from(count);
    if capacity == 0
        || capacity > 131_072
        || index >= count
        || !(period > 1100.0 && period <= 131_072.0)
        || !(12.0..=360.0).contains(&base)
        || length > f64::from(u32::MAX - 1)
        || (length - f64::from(frames)).abs() > 1.000001
    {
        return 0;
    }
    // SAFETY: os limites acima garantem conversões e índices representáveis.
    // O C++ limita cada pulso à capacidade restante do bloco emprestado.
    unsafe { rv_render(out, capacity, frames, count, index, period, base) }
}
