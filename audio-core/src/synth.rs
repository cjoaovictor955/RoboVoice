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
