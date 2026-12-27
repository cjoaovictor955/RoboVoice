#![deny(unsafe_op_in_unsafe_fn)]
mod meter;

use meter::{Meter, db, levels};
use std::sync::Mutex;
use std::time::Instant;

const BAD_HANDLE: i32 = -1;
const BAD_FORMAT: i32 = -2;
const BAD_BUFFER: i32 = -3;
const BAD_CONFIG: i32 = -4;
const CAPACITY: i32 = -5;
const BUSY: i32 = -6;
type Settings = [f32; 7];
type Readings = [f32; 12];
const DEFAULT: Settings = [0.0, -50.0, 80.0, 0.0, -1.0, 18.0, 8.0];
const STREAMS: usize = 32;

#[repr(C)]
#[derive(Default)]
struct Delay {
    z1: f64,
    z2: f64,
}

#[repr(C)]
struct State {
    hp: Delay,
    lp: Delay,
    envelope: f64,
    gate: f64,
    limiter: f64,
}

#[repr(C)]
struct Parameters {
    hp: [f64; 5],
    lp: [f64; 5],
    gain: f64,
    threshold: f64,
    floor: f64,
    ceiling: f64,
    attack: f64,
    release: f64,
    open: f64,
    close: f64,
    recovery: f64,
}
const _: () = assert!(size_of::<Parameters>() == 152 && size_of::<State>() == 56);

unsafe extern "C" {
    fn rv_render(
        state: *mut State,
        params: *const Parameters,
        input: *const i16,
        output: *mut i16,
        count: usize,
    );
}

// Butterworth high/low pass in transposed direct form II. A zero cutoff is identity.
fn biquad(hz: f64, rate: f64, high: bool) -> [f64; 5] {
    if hz == 0.0 {
        return [1.0, 0.0, 0.0, 0.0, 0.0];
    }
    let (s, c) = (std::f64::consts::TAU * hz.max(1.0) / rate).sin_cos();
    let alpha = s * std::f64::consts::FRAC_1_SQRT_2;
    let inv = (1.0 + alpha).recip();
    let sign = if high { -1.0 } else { 1.0 };
    let b = (1.0 - sign * c) * 0.5 * inv;
    [b, 2.0 * sign * b, b, -2.0 * c * inv, (1.0 - alpha) * inv]
}

impl Parameters {
    fn new(config: Settings, rate: usize) -> Option<Self> {
        let [gain, threshold, hp, lp, ceiling, reduction, margin] = config.map(f64::from);
        let fs = rate as f64;
        if !(-24.0..=24.0).contains(&gain)
            || !(-90.0..=-10.0).contains(&threshold)
            || !(0.0..=2000.0).contains(&hp)
            || !(0.0..=(fs * 0.45).min(20000.0)).contains(&lp)
            || (lp > 0.0 && hp >= lp)
            || !(-24.0..=0.0).contains(&ceiling)
            || !(0.0..=80.0).contains(&reduction)
            || !(1.0..=40.0).contains(&margin)
        {
            return None;
        }
        let smooth = |ms: f64| 1.0 - (-1000.0 / (ms * fs)).exp();
        Some(Self {
            hp: biquad(hp, fs, true),
            lp: biquad(lp, fs, false),
            gain: 10.0_f64.powf(gain / 20.0),
            threshold: 10.0_f64.powf(threshold / 10.0),
            floor: 10.0_f64.powf(-reduction / 20.0),
            ceiling: 10.0_f64.powf(ceiling / 20.0),
            attack: smooth(1.5),
            release: smooth(50.0),
            open: smooth(2.0),
            close: smooth(55.0),
            recovery: smooth(85.0),
        })
    }
}

struct Stream {
    rate: usize,
    config: Settings,
    meter: Meter,
    state: State,
}

impl Stream {
    fn new(rate: usize) -> Self {
        Self {
            rate,
            config: DEFAULT,
            meter: Meter::new(rate),
            state: State {
                hp: Delay::default(),
                lp: Delay::default(),
                envelope: 0.0,
                gate: 1.0,
                limiter: 1.0,
            },
        }
    }

    // SAFETY: the caller guarantees count valid PCM16 values, writable output
    // and either identical or disjoint input/output ranges. No borrow spans FFI.
    unsafe fn process(
        &mut self,
        input: *const i16,
        output: *mut i16,
        count: usize,
        config: Settings,
    ) -> Option<Readings> {
        let params = Parameters::new(config, self.rate)?;
        if config[2] != self.config[2] {
            self.state.hp = Delay::default();
        }
        if config[3] != self.config[3] {
            self.state.lp = Delay::default();
        }
        self.config = config;
        // SAFETY: count is bounded, and the input reference ends before rv_render writes.
        let mut metrics = self.meter.measure(
            unsafe { std::slice::from_raw_parts(input, count) },
            config[6],
        );
        // SAFETY: state and parameters have the same C layout as render.cpp;
        // the routine synchronously writes every output element and retains no pointers.
        unsafe { rv_render(&mut self.state, &params, input, output, count) };
        // SAFETY: the output is now initialized and no C++ references remain.
        let (peak, rms) = levels(unsafe { std::slice::from_raw_parts(output, count) });
        metrics[7..11].copy_from_slice(&[peak, rms, db(self.state.gate), db(self.state.limiter)]);
        Some(metrics)
    }
}

struct Slot {
    handle: i32,
    stream: Option<Stream>,
}

static SLOTS: [Mutex<Slot>; STREAMS] = [const {
    Mutex::new(Slot {
        handle: 0,
        stream: None,
    })
}; STREAMS];

fn with_slot(handle: i32, action: impl FnOnce(&mut Slot) -> i32) -> i32 {
    if handle <= 0 {
        return BAD_HANDLE;
    }
    let Ok(mut slot) = SLOTS[(handle as usize - 1) % STREAMS].try_lock() else {
        return BUSY;
    };
    if slot.handle != handle || slot.stream.is_none() {
        return BAD_HANDLE;
    }
    action(&mut slot)
}

#[unsafe(no_mangle)]
pub extern "C" fn rv_version() -> i32 {
    1
}

#[unsafe(no_mangle)]
pub extern "C" fn rv_new(rate: i32) -> i32 {
    if !(8000..=96000).contains(&rate) {
        return BAD_FORMAT;
    }
    for (index, slot) in SLOTS.iter().enumerate() {
        if let Ok(mut slot) = slot.try_lock() {
            if slot.stream.is_some() {
                continue;
            }
            let Some(handle) = slot.handle.checked_add(if slot.handle == 0 {
                index as i32 + 1
            } else {
                STREAMS as i32
            }) else {
                continue;
            };
            slot.handle = handle;
            slot.stream = Some(Stream::new(rate as usize));
            return handle;
        }
    }
    CAPACITY
}

#[unsafe(no_mangle)]
pub extern "C" fn rv_reset(handle: i32) -> i32 {
    with_slot(handle, |slot| {
        if let Some(stream) = &mut slot.stream {
            *stream = Stream::new(stream.rate);
        }
        0
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn rv_free(handle: i32) -> i32 {
    with_slot(handle, |slot| {
        slot.stream = None;
        0
    })
}

fn collision(a: usize, a_bytes: usize, b: usize, b_bytes: usize) -> bool {
    a < b.saturating_add(b_bytes) && b < a.saturating_add(a_bytes)
}

/// # Safety
/// Pass contiguous allocated buffers of count i16 for PCM and 12 f32 for metrics.
/// Config is either null or 7 initialized f32. Keep the buffers live and exclusively
/// available through return. Input and output may be identical.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rv_process(
    handle: i32,
    input: *const i16,
    output: *mut i16,
    count: i32,
    config: *const f32,
    metrics: *mut f32,
) -> i32 {
    if !(1..=96000).contains(&count) {
        return BAD_FORMAT;
    }
    let bytes = count as usize * size_of::<i16>();
    let config_bytes = size_of::<Settings>();
    let metrics_bytes = size_of::<Readings>();
    let (i, o, m, c) = (
        input as usize,
        output as usize,
        metrics as usize,
        config as usize,
    );
    if input.is_null()
        || output.is_null()
        || metrics.is_null()
        || !input.is_aligned()
        || !output.is_aligned()
        || !metrics.is_aligned()
        || !config.is_aligned()
        || (i != o && collision(i, bytes, o, bytes))
        || collision(i, bytes, m, metrics_bytes)
        || collision(o, bytes, m, metrics_bytes)
        || (c != 0
            && (collision(c, config_bytes, m, metrics_bytes)
                || collision(c, config_bytes, o, bytes)
                || collision(c, config_bytes, i, bytes)))
    {
        return BAD_BUFFER;
    }
    // SAFETY: config has seven caller-initialized floats and its alignment was checked.
    let settings = if config.is_null() {
        DEFAULT
    } else {
        unsafe { config.cast::<Settings>().read() }
    };
    with_slot(handle, |slot| {
        let Some(stream) = &mut slot.stream else {
            return BAD_HANDLE;
        };
        // SAFETY: contract and checks above establish the PCM ranges for this call.
        let Some(result) = (unsafe { stream.process(input, output, count as usize, settings) })
        else {
            return BAD_CONFIG;
        };
        // SAFETY: caller provides 12 writable floats, distinct from PCM and config.
        unsafe { metrics.cast::<Readings>().write(result) };
        0
    })
}

/// # Safety
/// Supply four exclusive writable f32 values. No audio device is accessed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rv_bench(rate: i32, seconds: i32, metrics: *mut f32) -> i32 {
    if !(8000..=96000).contains(&rate) || !(1..=60).contains(&seconds) {
        return BAD_FORMAT;
    }
    if metrics.is_null() || !metrics.is_aligned() {
        return BAD_BUFFER;
    }
    let mut stream = Stream::new(rate as usize);
    let mut input = [0_i16; 1920];
    let mut output = [0_i16; 1920];
    // A 20 ms, 200 Hz synthetic test signal; no microphone, network or audio output.
    for (i, sample) in input.iter_mut().enumerate() {
        *sample = ((i as f64 * std::f64::consts::TAU * 200.0 / rate as f64).sin() * 12000.0) as i16;
    }
    let mut checksum = 0.0;
    let mut remaining = (rate * seconds) as usize;
    let start = Instant::now();
    while remaining != 0 {
        let n = remaining.min(rate as usize / 50);
        // SAFETY: both arrays own at least n elements and do not overlap.
        let Some(block) =
            (unsafe { stream.process(input.as_ptr(), output.as_mut_ptr(), n, DEFAULT) })
        else {
            return BAD_CONFIG;
        };
        checksum += std::hint::black_box(block)[8];
        remaining -= n;
    }
    let ms = (start.elapsed().as_secs_f32() * 1000.0).max(f32::EPSILON);
    let speedup = seconds as f32 * 1000.0 / ms;
    // SAFETY: caller supplies four writable floats, checked above for null/alignment.
    unsafe {
        metrics
            .cast::<[f32; 4]>()
            .write([ms, speedup, 100.0 / speedup, checksum])
    };
    0
}
