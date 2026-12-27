use std::io::{self, Read, Write};

#[link(name = "rvdsp", kind = "raw-dylib")]
unsafe extern "C" {
    fn rv_version() -> i32;
    fn rv_new(rate: i32) -> i32;
    fn rv_free(handle: i32) -> i32;
    fn rv_process(
        handle: i32,
        input: *const i16,
        output: *mut i16,
        n: i32,
        config: *const f32,
        metrics: *mut f32,
    ) -> i32;
    fn rv_bench(rate: i32, seconds: i32, metrics: *mut f32) -> i32;
}

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

struct Stream(i32);

impl Drop for Stream {
    fn drop(&mut self) {
        // SAFETY: only this object owns the handle and there are no callbacks.
        unsafe {
            rv_free(self.0);
        }
    }
}

fn check(status: i32) -> Result<()> {
    if status < 0 {
        return Err(format!("rvdsp error {status}").into());
    }
    Ok(())
}

fn read_frame(input: &mut impl Read, config: &mut [f32; 7], bytes: &mut Vec<u8>) -> Result<bool> {
    let mut header = [0_u8; 32];
    if input.read(&mut header[..1])? == 0 {
        return Ok(false);
    }
    input.read_exact(&mut header[1..])?;
    let count = u32::from_le_bytes(header[..4].try_into()?);
    if !(1..=96000).contains(&count) {
        return Err("invalid frame length".into());
    }
    for (field, word) in config.iter_mut().zip(header[4..].chunks_exact(4)) {
        *field = f32::from_le_bytes(word.try_into()?);
    }
    bytes.resize(count as usize * 2, 0);
    input.read_exact(bytes)?;
    Ok(true)
}

fn run() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let usage = "rvtool (analyze|metrics) RATE GAIN GATE HP LP LIMIT REDUCTION MARGIN | serve RATE | bench RATE SECONDS";
    if args.len() < 2 {
        return Err(usage.into());
    }
    // SAFETY: the library uses the C ABI and this call has no pointer arguments.
    if unsafe { rv_version() } != 1 {
        return Err("incompatible rvdsp.dll".into());
    }
    let rate = args[1].parse::<i32>()?;
    let mut output = io::BufWriter::new(io::stdout().lock());
    let mut config = [0_f32; 7];
    let continuous = match (args[0].as_str(), args.len()) {
        ("bench", 3) => {
            let mut result = [0_f32; 4];
            let seconds = args[2].parse()?;
            // SAFETY: exactly four writable floats, live until the call completes.
            check(unsafe { rv_bench(rate, seconds, result.as_mut_ptr()) })?;
            for value in result {
                output.write_all(&value.to_le_bytes())?;
            }
            output.flush()?;
            return Ok(());
        }
        ("serve", 2) => true,
        ("analyze" | "metrics", 9) => {
            for (value, arg) in config.iter_mut().zip(&args[2..]) {
                *value = arg.parse()?;
            }
            false
        }
        _ => return Err(usage.into()),
    };
    // SAFETY: sample rate is range checked by rv_new.
    let handle = unsafe { rv_new(rate) };
    check(handle)?;
    let stream = Stream(handle);
    let mut input = io::stdin().lock();
    let mut bytes = Vec::new();
    let mut pcm = Vec::new();
    if !continuous {
        input.by_ref().take(192001).read_to_end(&mut bytes)?;
        if !(2..=192000).contains(&bytes.len()) || bytes.len() % 2 != 0 {
            return Err("expected 1..96000 whole mono PCM16 samples".into());
        }
    }
    loop {
        if continuous && !read_frame(&mut input, &mut config, &mut bytes)? {
            break;
        }
        pcm.clear();
        pcm.extend(
            bytes
                .chunks_exact(2)
                .map(|x| i16::from_le_bytes([x[0], x[1]])),
        );
        let mut metrics = [0.0_f32; 12];
        let samples = pcm.as_mut_ptr();
        // SAFETY: in-place processing is supported. All arrays are correctly
        // sized and do not move or alias other buffers during this call.
        check(unsafe {
            rv_process(
                stream.0,
                samples,
                samples,
                pcm.len() as i32,
                config.as_ptr(),
                metrics.as_mut_ptr(),
            )
        })?;
        for value in metrics {
            output.write_all(&value.to_le_bytes())?;
        }
        if args[0] == "metrics" {
            // O laboratório só consome os medidores. Não serialize o PCM de volta.
            return Ok(output.flush()?);
        }
        for (word, sample) in bytes.chunks_exact_mut(2).zip(&pcm) {
            word.copy_from_slice(&sample.to_le_bytes());
        }
        output.write_all(&bytes)?;
        output.flush()?;
        if !continuous {
            break;
        }
    }
    Ok(())
}

fn main() -> std::process::ExitCode {
    match run() {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            std::process::ExitCode::FAILURE
        }
    }
}
