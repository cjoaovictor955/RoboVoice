//! Playback state is kept by each caller, including when WASM loads mid-utterance.

/// Envelope follower, spectrum classification and minimum mouth pose duration.
/// Codes follow VOICE_POSES in voiceAnalysis.ts.
fn update_pose(frame: &mut [f64]) {
    let [rms, spectrum, now, level, pose, changed_at] = frame else {
        return;
    };
    let target = (*rms * 3.4).min(1.0);
    let smoothing = if target > *level { 0.52 } else { 0.2 };
    *level += (target - *level) * smoothing;

    let candidate = if *level <= 0.055 {
        0.0
    } else if *spectrum > 0.0 {
        *spectrum
    } else if *level > 0.42 {
        5.0
    } else {
        4.0
    };
    let hold = if candidate == 0.0 { 55.0 } else { 90.0 };
    if candidate != *pose && *now - *changed_at >= hold {
        *pose = candidate;
        *changed_at = *now;
    }
}

/// -2 skips a paint, -1 trusts the last boundary. The estimate must never cross
/// into the next queued utterance, even when rendering resumes after a long stall.
fn estimate_offset(frame: &mut [f64]) {
    let [now, painted, boundary, started, duration, start, length] = frame else {
        return;
    };
    if *now - *painted < 33.0 {
        *now = -2.0;
        return;
    }
    *painted = *now;
    *now = if *duration > 0.0 && *now - *boundary >= 340.0 {
        *start + ((*now - *started) / *duration).clamp(0.0, 0.999) * *length
    } else {
        -1.0
    };
}

/// # Safety
/// The caller must provide exclusive access to a single initialized allocation
/// of `len` f64 values for this call. AudioCore.runKernel owns the scratch area.
#[no_mangle]
pub unsafe extern "C" fn voice(data: *mut f64, len: usize) -> u32 {
    if !matches!(len, 6 | 7) || data.is_null() || !data.is_aligned() {
        return 0;
    }
    // SAFETY: the caller guarantees ownership, initialization and extent.
    // The checked size is at most 56 bytes and this function never calls out.
    let frame = unsafe { core::slice::from_raw_parts_mut(data, len) };
    if !frame.iter().all(|v| v.is_finite()) {
        return 0;
    }
    if len == 6 {
        if !matches!(frame[1], 0.0 | 1.0 | 2.0 | 3.0) {
            return 0;
        }
        update_pose(frame);
    } else {
        estimate_offset(frame);
    }
    1
}

/// Reúne energia, espectro e atualização temporal em uma chamada do navegador.
/// O resultado é 0, 1 ou 2 no microfone e 1 na reprodução. Um erro devolve -1
/// sem alterar o estado, para que a alternativa local possa usar o mesmo bloco.
///
/// # Safety
/// O navegador empresta exclusivamente 6 f64 alinhados (4 usados no microfone)
/// seguidos de len bytes de amostras e bins bytes de espectro, sem sobreposição.
/// A entrada não pode ser alterada nem a memória crescer durante a chamada.
#[no_mangle]
pub unsafe extern "C" fn analyse_block(
    state: *mut f64,
    len: usize,
    bins: usize,
    now: f64,
    previous: f64,
) -> i32 {
    if state.is_null()
        || !state.is_aligned()
        || len > 32768
        || bins > 32768
        || !now.is_finite()
        || !previous.is_finite()
    {
        return -1;
    }
    // SAFETY: o cabeçalho e os dois vetores contíguos pertencem ao mesmo bloco.
    let samples = unsafe { state.add(6).cast::<u8>() };
    let packed = unsafe { crate::voice_frame(samples, len, bins) };
    let rms = if len == 0 {
        0.0
    } else {
        libm::sqrt(f64::from(packed >> 2) / len as f64) / 128.0
    };
    if bins == 0 {
        // SAFETY: o microfone usa apenas os quatro primeiros campos do estado.
        return unsafe { crate::microphone_activity(rms, state, now) as i32 };
    }
    // SAFETY: as leituras de amostras terminaram e a região exclusiva tem 6 f64.
    let frame = unsafe { core::slice::from_raw_parts_mut(state, 6) };
    frame[0] = rms;
    frame[1] = f64::from(packed & 3);
    frame[2] = now;
    frame[3] = previous;
    update_pose(frame);
    1
}
