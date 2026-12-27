//! Bounded, synthetic-only diagnostics. The child executable loads the production DSP DLL.
//! A test never accesses input devices, transcripts or conversation settings.
use super::{config::filters_ok, elapsed_ms};
use serde_json::{Value, json};
use std::{
    io::{self, Read, Write},
    os::windows::process::CommandExt,
    path::PathBuf,
    process::{Command, Stdio},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::System::{
    ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS},
    SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX},
    Threading::GetCurrentProcess,
};

#[path = "lab_integrity.rs"]
mod integrity;

const DSP_ERROR: &str =
    "Falha no processador nativo. Confira rvtool.exe e rvdsp.dll na pasta runtime.";
const INVALID: &str = "O processador não devolveu uma medição válida.";
const AUDIO: [&str; 12] = [
    "peakDb",
    "rmsDb",
    "noiseDb",
    "clipFraction",
    "vad",
    "freqHz",
    "snrDb",
    "outPeakDb",
    "outRmsDb",
    "gateGainDb",
    "limiterGainDb",
    "zeroCrossingHz",
];
const PARAMS: [(&str, f64); 7] = [
    ("gainDb", 0.),
    ("gateDb", -50.),
    ("highpassHz", 0.),
    ("lowpassHz", 0.),
    ("limiterDb", -1.),
    ("gateReductionDb", 0.),
    ("voiceMarginDb", 8.),
];
type Measured<T> = Result<T, &'static str>;

pub(super) struct Work {
    pub root: PathBuf,
    pub cancel: Arc<AtomicBool>,
    pub deadline: Instant,
}

fn measure(data: &Value, field: &str) -> Measured<f64> {
    data[field]
        .as_f64()
        .filter(|n| n.is_finite())
        .ok_or(INVALID)
}

pub(super) fn memory() -> Value {
    let mut ram = MEMORYSTATUSEX {
        dwLength: size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    let mut process = PROCESS_MEMORY_COUNTERS {
        cb: size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
        ..Default::default()
    };
    // SAFETY: initialized Windows structs have the exact sizes supplied. Both APIs
    // write synchronously and GetCurrentProcess returns a borrowed pseudo-handle.
    let ok = unsafe {
        GlobalMemoryStatusEx(&mut ram) != 0
            && K32GetProcessMemoryInfo(
                GetCurrentProcess(),
                &mut process,
                size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
            ) != 0
    };
    if !ok {
        return json!({"error":"Não foi possível consultar a memória do Windows."});
    }
    let mib = |bytes: u64| bytes as f64 / 1048576.;
    json!({"totalMiB":mib(ram.ullTotalPhys),"freeMiB":mib(ram.ullAvailPhys),"loadPct":ram.dwMemoryLoad,
        "rssMiB":mib(process.WorkingSetSize as u64),"peakRssMiB":mib(process.PeakWorkingSetSize as u64),
        "pageFaults":process.PageFaultCount})
}

fn signal(rate: u32, peak_db: f64, hz: f64, kind: &str, duration: f64) -> Vec<u8> {
    let peak = 32768. * 10f64.powf(peak_db / 20.);
    let samples = (f64::from(rate) * duration).round().clamp(1., 96000.) as usize;
    if kind == "silence" {
        return vec![0; samples * 2];
    }
    let mut pcm = Vec::with_capacity(samples * 2);
    let mut seed = 8731u32;
    for i in 0..samples {
        let t = i as f64 / f64::from(rate);
        let unit = if matches!(kind, "noise" | "voice") {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            let noise = f64::from(seed) / 2147483648. - 1.;
            if kind == "voice" {
                // Amplitude-modulated pulses plus a low, deterministic noise floor.
                let pulse = 0.2 + 0.7 * (std::f64::consts::TAU * t).cos().powi(4);
                pulse * (std::f64::consts::TAU * hz * t).sin() + 0.03 * noise
            } else {
                noise
            }
        } else {
            (std::f64::consts::TAU * hz * t).sin()
        };
        pcm.extend_from_slice(&((peak * unit).round() as i16).to_le_bytes());
    }
    pcm
}

#[test]
fn diagnostic_pcm_is_deterministic_and_bounded() {
    let noise = signal(96000, -12., 0., "noise", 1.);
    assert_eq!(noise.len(), 192000);
    assert!(noise.iter().any(|&v| v != 0));
    assert_eq!(noise, signal(96000, -12., 0., "noise", 2.));
    assert_eq!(signal(16000, -12., 0., "silence", 0.5), vec![0; 16000]);
}

impl Work {
    fn check(&self) -> Measured<()> {
        if self.cancel.load(Ordering::Acquire) || Instant::now() >= self.deadline {
            return Err("Teste cancelado ou tempo esgotado.");
        }
        Ok(())
    }

    fn run(&self, args: &[String], input: Vec<u8>, keys: &[&str]) -> Measured<Value> {
        self.check()?;
        let runtime = self.root.join("runtime");
        #[cfg(test)]
        let runtime = std::env::var_os("RV_TEST_DSP_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                if runtime.is_dir() {
                    runtime
                } else {
                    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("native/build")
                }
            });
        if !runtime.is_absolute() {
            return Err(DSP_ERROR);
        }
        let mut child = Command::new(runtime.join("rvtool.exe"))
            .args(args)
            .env_remove("RV_TEST_PASSWORD")
            .current_dir(&runtime)
            .creation_flags(0x08000000)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| DSP_ERROR)?;
        let size = keys.len() * size_of::<f32>();
        let sender = child.stdin.take();
        let receiver = child.stdout.take();
        // Tanto metrics como bench devolvem apenas os indicadores em float32.
        // The worker supervises the deadline even when either pipe is blocked.
        let pipe = thread::Builder::new().name("rv-dsp-io".into()).spawn(
            move || -> io::Result<Vec<u8>> {
                let mut tx = sender.ok_or(io::ErrorKind::BrokenPipe)?;
                tx.write_all(&input)?;
                drop(tx);
                let mut bytes = Vec::with_capacity(size);
                receiver
                    .ok_or(io::ErrorKind::BrokenPipe)?
                    .take(size as u64 + 1)
                    .read_to_end(&mut bytes)?;
                Ok(bytes)
            },
        );
        let Ok(pipe) = pipe else {
            let _ = child.kill();
            let _ = child.wait();
            return Err(DSP_ERROR);
        };
        let status = loop {
            if let Err(reason) = self.check() {
                break Err(reason);
            }
            match child.try_wait() {
                Ok(Some(status)) if status.success() => break Ok(()),
                Ok(None) => thread::sleep(Duration::from_millis(3)),
                _ => break Err(DSP_ERROR),
            }
        };
        if status.is_err() {
            let _ = child.kill();
            let _ = child.wait();
        }
        let data = pipe.join().map_err(|_| DSP_ERROR)?.map_err(|_| DSP_ERROR)?;
        status?;
        if data.len() != size {
            return Err(INVALID);
        }
        let mut out = json!({});
        for (key, chunk) in keys.iter().zip(data.as_chunks::<4>().0) {
            let value = f32::from_le_bytes(*chunk);
            if !value.is_finite() {
                return Err(INVALID);
            }
            out[*key] = json!(value);
        }
        Ok(out)
    }

    fn bench(&self, rate: u32, seconds: u32) -> Measured<Value> {
        let row = self.run(
            &["bench".into(), rate.to_string(), seconds.to_string()],
            Vec::new(),
            &["elapsedMs", "speedup", "cpuPct", "checksum"],
        )?;
        if measure(&row, "speedup")? <= 0.
            || measure(&row, "elapsedMs")? <= 0.
            || measure(&row, "cpuPct")? < 0.
        {
            return Err(INVALID);
        }
        Ok(row)
    }

    fn probe(&self, rate: u32, hz: f64, level: f64, settings: &Value) -> Measured<Value> {
        self.analyze(
            rate,
            hz,
            level,
            settings,
            if hz == 0. { "noise" } else { "sine" },
            1.,
        )
    }

    fn analyze(
        &self,
        rate: u32,
        hz: f64,
        level: f64,
        settings: &Value,
        kind: &str,
        duration: f64,
    ) -> Measured<Value> {
        self.check()?;
        let mut args = vec!["metrics".into(), rate.to_string()];
        for (key, fallback) in PARAMS {
            args.push(settings[key].as_f64().unwrap_or(fallback).to_string());
        }
        let mut data = self.run(&args, signal(rate, level, hz, kind, duration), &AUDIO)?;
        data["deltaDb"] = json!(measure(&data, "outRmsDb")? - measure(&data, "rmsDb")?);
        if kind == "sine" && hz > 1200. {
            data["freqHz"] = data["zeroCrossingHz"].clone();
        }
        Ok(data)
    }

    pub(super) fn execute(
        &self,
        name: &str,
        args: &Value,
        settings: &Value,
        frames: &Value,
    ) -> Measured<Value> {
        self.check()?;
        let rate = args["rate"].as_f64().unwrap_or(48000.) as u32;
        let seconds = args["seconds"].as_f64().unwrap_or(3.) as u32;
        let rows = match name {
            "system" => {
                return Ok(
                    json!({"platform":std::env::consts::OS,"arch":std::env::consts::ARCH,
                "parallelism":thread::available_parallelism().ok().map(usize::from),"version":env!("CARGO_PKG_VERSION")}),
                );
            }
            "memory" => return Ok(memory()),
            "integrity" => return integrity::verify(self),
            "benchmark" => return self.bench(rate, seconds),
            "probe" | "analyze-tone" => {
                let (rate, hz, level, config) = if name == "probe" {
                    (
                        rate,
                        args["hz"].as_f64().unwrap_or(440.),
                        20. * (12000f64 / 32768.).log10(),
                        args,
                    )
                } else {
                    if !filters_ok(settings) {
                        return Err("Combinação de filtros inválida.");
                    }
                    (
                        measure(settings, "rate")? as u32,
                        measure(settings, "tone")?,
                        measure(settings, "level")?,
                        settings,
                    )
                };
                let kind = args["signal"].as_str().unwrap_or("sine");
                let duration = args["duration"].as_f64().unwrap_or(1.);
                let mut data = self.analyze(rate, hz, level, config, kind, duration)?;
                data["signal"] = json!(kind);
                data["duration"] = json!(duration);
                if matches!(kind, "sine" | "voice") {
                    data["sourceHz"] = json!(hz);
                }
                return Ok(data);
            }
            "suite" => {
                return self.suite(args["preset"].as_str().ok_or(INVALID)?, settings, frames);
            }
            "batch_benchmark" => {
                let runs = args["runs"].as_f64().unwrap_or(3.) as usize;
                let mut rows = Vec::new();
                let mut times = Vec::new();
                for _ in 0..runs {
                    let row = self.bench(rate, seconds)?;
                    times.push(measure(&row, "elapsedMs")?);
                    rows.push(row);
                }
                times.sort_unstable_by(f64::total_cmp);
                return Ok(
                    json!({"rate":rate,"seconds":seconds,"rows":rows,"minMs":times.first(),"maxMs":times.last(),
                    "medianMs":(times[runs/2]+times[(runs-1)/2])*0.5}),
                );
            }
            "regression" => {
                let silence = self.probe(rate, 0., f64::NEG_INFINITY, &Value::Null)?;
                let tone = self.probe(rate, 440., -24., &json!({"gainDb":6}))?;
                let quiet = self.probe(
                    rate,
                    440.,
                    -65.,
                    &json!({"gateDb":-45,"gateReductionDb":24}),
                )?;
                let loud = self.probe(rate, 440., 6., &json!({"limiterDb":-6}))?;
                let checks = json!({
                    "silence":measure(&silence,"outPeakDb")?<=-100.&&measure(&silence,"vad")?==0.,
                    "gain":(measure(&tone,"deltaDb")?-6.).abs()<=0.1,
                    "frequency":(measure(&tone,"zeroCrossingHz")?-440.).abs()<=1.,
                    "gate":(measure(&quiet,"gateGainDb")?+24.).abs()<0.2,
                    "limiter":(measure(&loud,"outPeakDb")?+6.).abs()<=0.1,
                    "clipping":(0.6..0.75).contains(&measure(&loud,"clipFraction")?)&&measure(&tone,"clipFraction")?==0.,
                });
                let ok = checks
                    .as_object()
                    .is_some_and(|data| data.values().all(|v| v == true));
                return Ok(
                    json!({"ok":ok,"rate":rate,"checks":checks,"silence":silence,"tone":tone,"quiet":quiet,"loud":loud}),
                );
            }
            "frequency_sweep" => {
                let mut rows = Vec::new();
                for hz in [
                    60, 100, 200, 440, 1000, 2000, 3000, 3500, 6000, 10000, 16000,
                ] {
                    if hz as f64 > rate as f64 * 0.45 {
                        continue;
                    }
                    let mut row = self.probe(
                        rate,
                        hz as f64,
                        -18.,
                        &json!({"highpassHz":200,"lowpassHz":3000}),
                    )?;
                    row["hz"] = json!(hz);
                    rows.push(row);
                }
                rows
            }
            "noise" | "gate" | "clipping" | "gain" | "limiter" => {
                let levels: &[f64] = match name {
                    "noise" => &[f64::NEG_INFINITY, -60., -40., -20.],
                    "gate" => &[-65., -52., -38., -20.],
                    "gain" => &[-12., 0., 6., 12.],
                    "limiter" => &[-12., -6., -1.],
                    _ => &[-6., 1., 6.],
                };
                let mut rows = Vec::new();
                for &level in levels {
                    let (key, input, config) = match name {
                        "gate" => ("levelDb", level, json!({"gateDb":-45,"gateReductionDb":24})),
                        "gain" => ("gainDb", -24., json!({"gainDb":level})),
                        "limiter" => ("limiterDb", -3., json!({"gainDb":12,"limiterDb":level})),
                        _ => ("levelDb", level, Value::Null),
                    };
                    let mut row = self.probe(
                        rate,
                        if name == "noise" { 0. } else { 440. },
                        input,
                        &config,
                    )?;
                    row[key] = if level.is_finite() {
                        json!(level)
                    } else {
                        Value::Null
                    };
                    if name == "gain" {
                        row["errorDb"] = json!(measure(&row, "deltaDb")? - level);
                    }
                    if name == "limiter" {
                        row["overshootDb"] = json!((measure(&row, "outPeakDb")? - level).max(0.));
                    }
                    rows.push(row);
                }
                rows
            }
            _ => return Err("Teste desconhecido."),
        };
        Ok(json!({"rate":rate,"rows":rows}))
    }

    fn suite(&self, preset: &str, config: &Value, frames: &Value) -> Measured<Value> {
        let started = Instant::now();
        let rate = measure(config, "rate")? as u32;
        let quick = preset == "quick";
        let mut rows = Vec::new();
        let mut result = json!({"preset":preset,"running":0});
        if preset != "audio" {
            if let Some(latency) = frames["latencyMs"].as_f64() {
                rows.push(json!({"key":"latency","value":latency,"unit":"ms","ok":latency<=50.}));
                result["latencyMs"] = json!(latency);
                result["latencyP95Ms"] = frames["latencyP95Ms"].clone();
                if !quick {
                    let p95 = measure(frames, "frameP95Ms")?;
                    result["frameP95Ms"] = json!(p95);
                    result["fps"] = frames["fps"].clone();
                    rows.push(json!({"key":"frames","value":p95,"unit":"ms","ok":p95<=50.}));
                }
            }
            let count = if quick {
                1
            } else {
                measure(config, "suiteRounds")? as usize
            };
            let mut speeds = Vec::new();
            let mut costs = Vec::new();
            for i in 1..=count {
                let row = self.bench(rate, measure(config, "suiteSeconds")? as u32)?;
                let speed = measure(&row, "speedup")?;
                speeds.push(speed);
                costs.push(measure(&row, "cpuPct")?);
                rows.push(
                    json!({"key":format!("engine-{i}"),"value":speed,"unit":"×","ok":speed>=1.}),
                );
            }
            speeds.sort_unstable_by(f64::total_cmp);
            costs.sort_unstable_by(f64::total_cmp);
            result["speedup"] = json!(speeds[(count - 1) / 2]);
            result["cpuPct"] = json!(costs[(count - 1) / 2]);
        }
        if preset != "performance" {
            if !filters_ok(config) {
                return Err("Confira os limites dos filtros de áudio.");
            }
            let silence = self.probe(rate, 0., f64::NEG_INFINITY, &Value::Null)?;
            let peak = measure(&silence, "outPeakDb")?;
            let mut max_peak = peak;
            rows.push(json!({"key":"silent","value":peak,"unit":"dBFS","ok":peak<=-90. && measure(&silence,"vad")?==0.}));
            if !quick {
                let limited = self.probe(rate, 440., -3., &json!({"gainDb":12,"limiterDb":-6}))?;
                let level = measure(&limited, "outPeakDb")?;
                max_peak = max_peak.max(level);
                rows.push(
                    json!({"key":"limit","value":level,"unit":"dBFS","ok":(level+6.).abs()<=0.25}),
                );
            }
            let start = measure(config, "sweepStart")?;
            let end = measure(config, "sweepEnd")?;
            let steps = if quick {
                1
            } else {
                measure(config, "sweepSteps")? as usize
            };
            let mut max_error = 0f64;
            let mut sum = 0.;
            for i in 0..steps {
                let hz = if quick {
                    440.
                } else {
                    (start * (end / start).powf(i as f64 / (steps - 1) as f64)).round()
                };
                let tone = self.probe(rate, hz, measure(config, "sweepLevel")?, config)?;
                let delta = (measure(&tone, "freqHz")? - hz).abs();
                let peak = measure(&tone, "outPeakDb")?;
                let gain = measure(&tone, "deltaDb")?;
                let pass =
                    delta <= (hz * 0.02).max(5.) && peak <= measure(config, "limiterDb")? + 0.25;
                sum += gain;
                max_peak = max_peak.max(peak);
                max_error = max_error.max(delta);
                rows.push(json!({"key":format!("tone-{hz}"),"hz":hz,"value":gain,"unit":"dB","ok":pass,"errorHz":delta}));
            }
            result["maxPeakDb"] = json!(max_peak);
            result["meanGainDb"] = json!(sum / steps as f64);
            result["maxPitchErrorHz"] = json!(max_error);
        }
        let total = rows.len();
        let passed = rows.iter().filter(|row| row["ok"] == true).count();
        result["total"] = json!(total);
        result["completed"] = json!(total);
        result["passed"] = json!(passed);
        result["failed"] = json!(total - passed);
        result["elapsedMs"] = json!(elapsed_ms(started.elapsed()));
        result["rows"] = json!(rows);
        Ok(result)
    }
}
