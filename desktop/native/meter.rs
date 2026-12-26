// Quantities in dB refer to a full-scale sample, not calibrated sound pressure.
pub fn db(linear: f64) -> f32 {
    (20.0 * linear.max(1.0e-6).log10()) as f32
}

pub fn levels(samples: &[i16]) -> (f32, f32) {
    let mut peak = 0;
    let mut power = 0_i64;
    for &value in samples {
        let x = i64::from(value);
        peak = peak.max(x.abs());
        power += x * x;
    }
    (
        db(peak as f64 / 32768.0),
        db((power as f64 / samples.len() as f64).sqrt() / 32768.0),
    )
}

pub struct Meter {
    rate: usize,
    // A short decimated history allows a pitch estimate even for tiny callbacks.
    waveform: [f64; 512],
    stride: usize,
    sum: i32,
    phase: usize,
    filled: usize,
    write: usize,
    last_sign: i8,
    pitch: f32,
    elapsed: usize,
    noise: f32,
    hangover: usize,
}

impl Meter {
    pub fn new(rate: usize) -> Self {
        Self {
            rate,
            waveform: [0.0; 512],
            stride: (rate + 4_000) / 8_000,
            sum: 0,
            phase: 0,
            filled: 0,
            write: 0,
            last_sign: 0,
            pitch: 0.0,
            elapsed: 0,
            noise: -65.0,
            hangover: 0,
        }
    }

    fn estimate_pitch(&self) -> f32 {
        let hz = self.rate as f64 / self.stride as f64;
        let n = self.filled;
        if n < (hz * 0.008) as usize {
            return 0.0;
        }
        let mut wave = [0.0; 512];
        let start = (self.write + 512 - n) % 512;
        let mut mean = 0.0;
        for (i, value) in wave[..n].iter_mut().enumerate() {
            *value = self.waveform[(start + i) % 512];
            mean += *value;
        }
        for sample in &mut wave[..n] {
            *sample -= mean / n as f64;
        }
        let min_lag = (hz / 1_200.0) as usize;
        let max_lag = ((hz / 60.0) as usize).min(n / 2 - 1);
        let (mut prev2, mut prev) = (1.0, 1.0);
        for lag in (min_lag - 1)..=(max_lag + 1) {
            let (mut a, mut b, mut cross) = (0.0, 0.0, 0.0);
            for i in lag..n {
                a += wave[i] * wave[i];
                b += wave[i - lag] * wave[i - lag];
                cross += wave[i] * wave[i - lag];
            }
            let score = cross / (a * b).sqrt().max(1.0);
            // First credible maximum avoids choosing a harmonic of the period.
            if prev > 0.70 && prev > prev2 && prev >= score {
                let delta = (prev2 - score) * 0.5 / (prev2 - 2.0 * prev + score);
                return (hz / ((lag - 1) as f64 + delta)) as f32;
            }
            prev2 = prev;
            prev = score;
        }
        0.0
    }

    pub fn measure(&mut self, samples: &[i16], margin: f32) -> [f32; 12] {
        let (peak, rms) = levels(samples);
        let mut clips = 0;
        let mut crossings = 0;
        for &value in samples {
            clips += usize::from(value == i16::MIN || value == i16::MAX);
            if value != 0 {
                let sign = value.signum() as i8;
                crossings += usize::from(self.last_sign != 0 && sign != self.last_sign);
                self.last_sign = sign;
            }
            self.sum += i32::from(value);
            self.phase += 1;
            if self.phase == self.stride {
                self.waveform[self.write] = self.sum as f64 / self.stride as f64;
                self.write = (self.write + 1) % 512;
                self.filled = (self.filled + 1).min(512);
                self.sum = 0;
                self.phase = 0;
            }
        }
        let count = samples.len();
        let seconds = count as f32 / self.rate as f32;
        let crossing_hz = crossings as f32 / (seconds * 2.0);
        self.elapsed += count;
        if rms < -80.0 {
            self.pitch = 0.0;
        } else if self.elapsed >= self.rate / 100 {
            self.pitch = self.estimate_pitch();
            self.elapsed = 0;
        }
        // Estimate background faster during pauses and broadband hiss. Freeze
        // its rise on periodic signals so a held vowel does not teach silence.
        let broadband = crossing_hz > 1_600.0 && self.pitch == 0.0;
        let noise_target = rms.clamp(-95.0, -12.0);
        let tau = if noise_target < self.noise {
            0.16
        } else if broadband || rms < self.noise + margin {
            0.35
        } else if self.pitch > 0.0 {
            f32::INFINITY
        } else {
            4.0
        };
        self.noise += (noise_target - self.noise) * (1.0 - (-seconds / tau).exp());
        let snr = (rms - self.noise).max(0.0);
        let voiced = snr >= margin
            && rms > -58.0
            && !broadband
            && (self.pitch > 0.0 || (45.0..=1_600.0).contains(&crossing_hz));
        self.hangover = if voiced {
            self.rate / 8
        } else {
            self.hangover.saturating_sub(count)
        };
        let active = rms > -75.0 && self.hangover != 0;
        [
            peak,
            rms,
            self.noise,
            clips as f32 / count as f32,
            if active { 1.0 } else { 0.0 },
            self.pitch,
            snr,
            0.0,
            0.0,
            0.0,
            0.0,
            crossing_hz,
        ]
    }
}
