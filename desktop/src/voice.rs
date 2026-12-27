//! Blocking Windows voice operations. Run one job on a worker. The UI may call
//! stop/cancel/level/interim from another thread. No pointers survive a synchronous call.
use std::ffi::c_void;
use std::io::Write;
use std::path::Path;

#[repr(i32)]
#[derive(Clone, Copy)]
enum Job {
    Voices,
    Speak,
    Wave,
    Mp3,
    Listen,
    Record,
    Play,
    #[cfg(test)]
    Decode,
    #[cfg(test)]
    Recognize,
    Mode = 9,
    #[cfg(test)]
    Filtered,
    ConvertWave = 11,
    ConvertMp3,
}

#[repr(C)]
struct Reply {
    bytes: *mut u8,
    size: usize,
    message: [u16; 256],
}

unsafe extern "C" {
    fn rv_voice_job(
        job: i32,
        text: *const u16,
        voice: *const u16,
        rate: i32,
        volume: i32,
        pitch: i32,
        fx: i32,
        options: i32,
        audio: *const u8,
        count: usize,
        filters: *const f32,
        reply: *mut Reply,
    ) -> i32;
    fn rv_voice_release(bytes: *mut c_void);
    fn rv_voice_signal(cancel: i32);
    fn rv_voice_level() -> f32;
    fn rv_voice_interim(output: *mut u16, capacity: usize) -> usize;
}

impl Reply {
    fn valid_size(size: usize) -> bool {
        size <= 128 * 1024 * 1024
    }

    fn as_bytes(&self) -> Result<&[u8], String> {
        if self.size == 0 {
            return Ok(&[]);
        }
        if !Self::valid_size(self.size) || self.bytes.is_null() {
            return Err("Resposta de voz inválida.".into());
        }
        // SAFETY: rv_voice_job returned success. This private Reply owns one
        // initialized CoTaskMem allocation, aligned for u8. On x64 its checked
        // size fits isize. C++ retains no alias. The borrow ends before Drop.
        Ok(unsafe { std::slice::from_raw_parts(self.bytes, self.size) })
    }
}

impl Drop for Reply {
    fn drop(&mut self) {
        // SAFETY: owned CoTaskMem buffer (or null), released by its allocating module.
        unsafe { rv_voice_release(self.bytes.cast()) };
    }
}

fn wide(s: &str, max: usize) -> Result<Vec<u16>, String> {
    if s.contains('\0') || s.encode_utf16().count() > max {
        return Err(format!(
            "Texto inválido. O limite é de {max} caracteres UTF-16."
        ));
    }
    Ok(s.encode_utf16().chain([0]).collect())
}

type Speech<'a> = (&'a str, &'a str, i32, u16, i32);

fn invoke(
    job: Job,
    speech: Option<Speech<'_>>,
    audio: &[u8],
    filters: Option<&[f32; 7]>,
) -> Result<Vec<u8>, String> {
    process(job, speech, audio, filters, "natural", 0)
}

fn process(
    job: Job,
    speech: Option<Speech<'_>>,
    audio: &[u8],
    filters: Option<&[f32; 7]>,
    fx: &str,
    options: i32,
) -> Result<Vec<u8>, String> {
    let reply = process_volume(job, speech, audio, filters, fx, options, 100)?;
    Ok(reply.as_bytes()?.to_vec())
}

fn process_volume(
    job: Job,
    speech: Option<Speech<'_>>,
    audio: &[u8],
    filters: Option<&[f32; 7]>,
    fx: &str,
    options: i32,
    media_volume: u16,
) -> Result<Reply, String> {
    let effect = match fx {
        "natural" => 0,
        "cyber_robot" => 1,
        "metallic_echo" => 2,
        "deep_bass_ai" => 3,
        "radio_comm" => 4,
        _ => return Err("Filtro de voz desconhecido.".into()),
    };
    let (text, voice, rate, volume, pitch) = speech.unwrap_or(("", "", 0, media_volume, 0));
    if speech.is_some() && text.trim().is_empty() {
        return Err("Digite uma frase para sintetizar.".into());
    }
    if !(-10..=10).contains(&rate) || volume > 100 || !(-10..=10).contains(&pitch) {
        return Err("Velocidade, volume ou tom fora do intervalo.".into());
    }
    if audio.len() > 64 * 1024 * 1024 {
        return Err("Áudio acima do limite de 64 MiB.".into());
    }
    let text = wide(text, 32000)?;
    let voice = wide(voice, 1024)?;
    let mut reply = Reply {
        bytes: std::ptr::null_mut(),
        size: 0,
        message: [0; 256],
    };
    // SAFETY: NUL-terminated strings, slices and the writable reply remain alive
    // throughout the call. The native side neither retains them nor unwinds.
    let status = unsafe {
        rv_voice_job(
            job as i32,
            text.as_ptr(),
            voice.as_ptr(),
            rate,
            volume.into(),
            pitch,
            effect,
            options,
            audio.as_ptr(),
            audio.len(),
            filters.map_or(std::ptr::null(), |v| v.as_ptr()),
            &mut reply,
        )
    };
    if status != 0 {
        let end = reply
            .message
            .iter()
            .position(|v| *v == 0)
            .unwrap_or(reply.message.len());
        return Err(String::from_utf16_lossy(&reply.message[..end]));
    }
    Ok(reply)
}

fn decode_text(bytes: &[u8]) -> Result<String, String> {
    if !bytes.len().is_multiple_of(2) {
        return Err("Texto do SAPI incompleto.".into());
    }
    let utf16: Vec<_> = bytes
        .as_chunks::<2>()
        .0
        .iter()
        .copied()
        .map(u16::from_le_bytes)
        .collect();
    String::from_utf16(&utf16).map_err(|_| "Resposta do SAPI em formato inválido.".into())
}

pub fn voices() -> Result<Vec<String>, String> {
    Ok(decode_text(&invoke(Job::Voices, None, &[], None)?)?
        .lines()
        .map(str::to_owned)
        .collect())
}

pub fn speak(text: &str, voice: &str, rate: i32, volume: u16, pitch: i32) -> Result<(), String> {
    speak_fx(text, voice, rate, volume, pitch, "natural")
}

pub fn speak_fx(
    text: &str,
    voice: &str,
    rate: i32,
    volume: u16,
    pitch: i32,
    fx: &str,
) -> Result<(), String> {
    process(
        Job::Speak,
        Some((text, voice, rate, volume, pitch)),
        &[],
        None,
        fx,
        0,
    )
    .map(drop)
}

pub fn export_fx(
    text: &str,
    voice: &str,
    rate: i32,
    volume: u16,
    pitch: i32,
    path: &Path,
    fx: &str,
) -> Result<(), String> {
    save(path, Some((text, voice, rate, volume, pitch)), &[], fx, 100)
}

pub fn export_bytes_fx(audio: &[u8], path: &Path, fx: &str) -> Result<(), String> {
    save(path, None, audio, fx, 100)
}

pub fn export_scaled_fx(audio: &[u8], path: &Path, fx: &str, volume: u16) -> Result<(), String> {
    if volume == 100 {
        return export_bytes_fx(audio, path, fx);
    }
    save(path, None, audio, fx, volume)
}

fn save(
    path: &Path,
    speech: Option<Speech<'_>>,
    audio: &[u8],
    fx: &str,
    volume: u16,
) -> Result<(), String> {
    let ext = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default();
    let kind = if ext.eq_ignore_ascii_case("wav") {
        if speech.is_some() {
            Job::Wave
        } else {
            Job::ConvertWave
        }
    } else if ext.eq_ignore_ascii_case("mp3") {
        if speech.is_some() {
            Job::Mp3
        } else {
            Job::ConvertMp3
        }
    } else {
        return Err("Use a extensão .wav ou .mp3.".into());
    };
    let reply = process_volume(kind, speech, audio, None, fx, 0, volume)?;
    let bytes = reply.as_bytes()?;
    if bytes.is_empty() {
        return Err("O sintetizador não gerou áudio.".into());
    }
    // Avoid overwriting another file or leaving an incomplete recording.
    let mut out = std::fs::File::create_new(path)
        .map_err(|error| format!("Não foi possível criar o arquivo. {error}"))?;
    if let Err(error) = out.write_all(bytes).and_then(|()| out.sync_all()) {
        drop(out);
        let _ = std::fs::remove_file(path);
        return Err(format!("Falha ao salvar o áudio. {error}"));
    }
    Ok(())
}

pub fn play_bytes(audio: &[u8]) -> Result<(), String> {
    play_bytes_fx(audio, "natural")
}

pub fn play_bytes_fx(audio: &[u8], fx: &str) -> Result<(), String> {
    process(Job::Play, None, audio, None, fx, 0).map(drop)
}

pub fn play_scaled_fx(audio: &[u8], fx: &str, volume: u16) -> Result<(), String> {
    if volume == 100 {
        return play_bytes_fx(audio, fx);
    }
    process_volume(Job::Play, None, audio, None, fx, 0, volume).map(drop)
}

fn capture_options(automatic: bool, echo: bool, noise: bool, agc: bool) -> i32 {
    i32::from(automatic) | (i32::from(echo) << 1) | (i32::from(noise) << 2) | (i32::from(agc) << 3)
}

pub fn record_fx(
    automatic: bool,
    filters: &[f32; 7],
    echo: bool,
    noise: bool,
    agc: bool,
) -> Result<Vec<u8>, String> {
    process(
        Job::Record,
        None,
        &[],
        Some(filters),
        "natural",
        capture_options(automatic, echo, noise, agc),
    )
}

pub fn listen_fx(
    automatic: bool,
    filters: &[f32; 7],
    echo: bool,
    noise: bool,
    agc: bool,
) -> Result<String, String> {
    decode_text(&process(
        Job::Listen,
        None,
        &[],
        Some(filters),
        "natural",
        capture_options(automatic, echo, noise, agc),
    )?)
}

pub fn recognition_mode() -> Result<String, String> {
    decode_text(&invoke(Job::Mode, None, &[], None)?)
}

pub fn stop() {
    // SAFETY: atomics only, no ownership transfer.
    unsafe { rv_voice_signal(0) }
}
pub fn cancel() {
    // SAFETY: atomics only, no ownership transfer.
    unsafe { rv_voice_signal(1) }
}
pub fn level() -> f32 {
    // SAFETY: reads an atomic scalar.
    unsafe { rv_voice_level() }
}

/// Recent local SAPI text, only while processing the captured audio. Engines
/// may omit hypotheses. This is display-only and never a completed utterance.
pub fn interim() -> String {
    let mut buffer = [0u16; 512];
    // SAFETY: writable UTF-16 units owned by this call. The Windows side
    // copies a bounded snapshot under a shared lock and retains no pointer.
    let count = unsafe { rv_voice_interim(buffer.as_mut_ptr(), buffer.len()) };
    String::from_utf16_lossy(&buffer[..count])
}

#[cfg(test)]
mod tests {
    use super::*;
    static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[test]
    fn empty_and_invalid_native_responses_are_never_dereferenced() {
        let mut response = Reply {
            bytes: std::ptr::null_mut(),
            size: 0,
            message: [0; 256],
        };
        assert_eq!(response.as_bytes().unwrap(), &[] as &[u8]);
        response.size = 2;
        assert!(response.as_bytes().is_err());
        assert!(Reply::valid_size(128 * 1024 * 1024));
        assert!(!Reply::valid_size(128 * 1024 * 1024 + 1));
        response.size = 128 * 1024 * 1024 + 1;
        assert!(response.as_bytes().is_err());
    }

    #[test]
    fn rejects_invalid_input_without_playback() {
        assert!(wide("a\0b", 8).is_err());
        assert!(wide("oi", 1).is_err());
        assert!(speak("", "", 0, 100, 0).is_err());
        assert!(speak("teste", "", 11, 100, 0).is_err());
        assert!(
            play_scaled_fx(&[], "natural", 101)
                .unwrap_err()
                .contains("volume")
        );
        assert!(decode_text(&[1]).is_err());
        assert_eq!(size_of::<Reply>(), 528);
        assert_eq!(std::mem::offset_of!(Reply, message), 16);
    }

    #[test]
    #[ignore = "requer voz SAPI e recursos de mídia instalados"]
    fn scales_encoded_audio_after_effects_without_playback() {
        let _guard = SERIAL.lock().unwrap();
        let mp3 = invoke(
            Job::Mp3,
            Some(("Teste de volume.", "", 0, 100, 0)),
            &[],
            None,
        )
        .unwrap();
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let convert = |ext: &str, fx: &str, volume: u16| {
            let path = std::env::temp_dir().join(format!("rv-volume-{nonce}.{ext}"));
            export_scaled_fx(&mp3, &path, fx, volume).unwrap();
            let data = std::fs::read(&path).unwrap();
            std::fs::remove_file(&path).unwrap();
            data
        };
        assert_eq!(convert("mp3", "natural", 100), mp3);
        let muted = convert("mp3", "natural", 0);
        let decoded = invoke(Job::Decode, None, &muted, None).unwrap();
        assert!(decoded.len() > 10000 && decoded.iter().all(|&b| b == 0));
        for fx in ["natural", "deep_bass_ai"] {
            let full = convert("wav", fx, 100);
            let half = convert("wav", fx, 50);
            assert_eq!(full.len(), half.len());
            assert!(full[44..].iter().any(|&b| b != 0));
            for (a, b) in full[44..]
                .as_chunks::<2>()
                .0
                .iter()
                .zip(half[44..].as_chunks::<2>().0)
            {
                assert_eq!(i16::from_le_bytes(*a) / 2, i16::from_le_bytes(*b));
            }
        }
    }

    // Opt in on Windows machines with installed SAPI voices. No playback or microphone.
    #[test]
    #[ignore = "requer voz SAPI e recursos de mídia instalados"]
    fn synthetic_export_roundtrip() {
        let _guard = SERIAL.lock().unwrap();
        let all = voices().unwrap();
        assert!(!all.is_empty());
        assert_eq!(voices().unwrap(), all);
        for voice in &all {
            let wav = invoke(
                Job::Wave,
                Some(("Dois < três & quatro", voice, 0, 82, 0)),
                &[],
                None,
            )
            .unwrap();
            assert!(wav.len() > 44);
        }
        println!("{} vozes SAPI disponíveis.", all.len());
        let sentence = "Olá, bom dia! Eu sou a Aura. Como posso ajudar você hoje?";
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("voz-robô-{now}"));
        for ext in ["wav", "mp3"] {
            let dst = path.with_extension(ext);
            export_fx(sentence, &all[0], 0, 90, 2, &dst, "natural").unwrap();
            let bytes = std::fs::read(&dst).unwrap();
            std::fs::remove_file(&dst).unwrap();
            if ext == "wav" {
                assert_eq!(&bytes[..4], b"RIFF");
                assert_eq!(
                    u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize,
                    bytes.len() - 8
                );
                assert_eq!(&bytes[8..16], b"WAVEfmt ");
                assert_eq!(&bytes[20..24], &[1, 0, 1, 0]); // PCM mono
                assert_eq!(&bytes[32..36], &[2, 0, 16, 0]);
                assert_eq!(u32::from_le_bytes(bytes[28..32].try_into().unwrap()), 96000);
                assert_eq!(&bytes[36..40], b"data");
                assert_eq!(
                    u32::from_le_bytes(bytes[40..44].try_into().unwrap()) as usize,
                    bytes.len() - 44
                );
                assert_eq!(u32::from_le_bytes(bytes[24..28].try_into().unwrap()), 48000);
            }
            let pcm = invoke(Job::Decode, None, &bytes, None).unwrap();
            assert!(pcm.len() > 48000);
            assert!(
                pcm.as_chunks::<2>()
                    .0
                    .iter()
                    .any(|s| i16::from_le_bytes(*s).unsigned_abs() > 500)
            );
            println!(
                "{ext}: {} bytes, {} amostras decodificadas.",
                bytes.len(),
                pcm.len() / 2
            );
        }
        assert!(invoke(Job::Decode, None, b"nao e audio", None).is_err());
        assert!(
            invoke(
                Job::Wave,
                Some(("Oi", "Voz que nao existe", 0, 100, 0)),
                &[],
                None
            )
            .is_err()
        );
        assert_eq!(level(), 0.);
    }

    #[test]
    #[ignore = "requer voz e reconhecedor SAPI em português do Brasil"]
    fn synthetic_pt_br_recognition() {
        let _guard = SERIAL.lock().unwrap();
        let mode = recognition_mode().unwrap();
        assert!(interim().is_empty());
        let mut previews = 0;
        println!("Modo de reconhecimento: {mode}");
        for phrase in [
            "como funciona o robô",
            "quem é você",
            "bom dia",
            "olá",
            "obrigado",
            "quais são os cursos",
        ] {
            let bytes = invoke(Job::Wave, Some((phrase, "", -1, 100, 0)), &[], None).unwrap();
            let mut pcm = vec![0; 16000];
            for sample in bytes[44..].as_chunks::<6>().0 {
                pcm.extend_from_slice(&sample[..2]);
            }
            pcm.resize(pcm.len() + 40000, 0);
            let worker = std::thread::spawn(move || invoke(Job::Recognize, None, &pcm, None));
            while !worker.is_finished() {
                let snapshot = interim();
                if !snapshot.is_empty() {
                    assert!(snapshot.encode_utf16().count() <= 512);
                    assert!(!snapshot.contains(['\0', '\u{fffd}']));
                    previews += 1;
                }
                std::thread::sleep(std::time::Duration::from_millis(1));
            }
            let answer = decode_text(&worker.join().unwrap().unwrap()).unwrap();
            assert!(interim().is_empty());
            println!("Fala sintética: {answer}");
            assert_eq!(
                answer
                    .trim_matches(|c: char| !c.is_alphanumeric())
                    .to_lowercase(),
                phrase
            );
        }
        println!("Leituras com prévia local do SAPI: {previews}");
    }

    #[test]
    #[ignore = "requer rvdsp.dll ao lado do binário de teste"]
    fn synthetic_microphone_filters() {
        let _guard = SERIAL.lock().unwrap();
        let filters = [6., -50., 0., 0., -6., 0., 8.];
        let pcm: Vec<_> = (0..16003)
            .flat_map(|n| if n % 2 == 0 { 20000_i16 } else { -20000_i16 }.to_le_bytes())
            .collect();
        let out = invoke(Job::Filtered, None, &pcm, Some(&filters)).unwrap();
        assert_eq!(out.len(), pcm.len());
        let peak = out
            .as_chunks::<2>()
            .0
            .iter()
            .map(|p| i16::from_le_bytes(*p).unsigned_abs())
            .max()
            .unwrap();
        assert!((16000..=16500).contains(&peak), "pico de saída {peak}");
        assert_eq!(capture_options(true, true, true, true), 15);
        let filters = [0., -50., 0., 0., -1., 0., 8.];
        let process_signal = |amplitude: i16, noise: bool, automatic: bool| {
            let seed: Vec<u8> = (0..16000)
                .flat_map(|i| {
                    let phase = i as f32 * std::f32::consts::TAU * 200.0 / 16000.0;
                    ((amplitude as f32 * phase.sin()).round() as i16).to_le_bytes()
                })
                .collect();
            let out = process(
                Job::Filtered,
                None,
                &seed,
                Some(&filters),
                "natural",
                capture_options(false, false, noise, automatic),
            )
            .unwrap();
            out[out.len() / 2..]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|p| i16::from_le_bytes(*p).unsigned_abs())
                .max()
                .unwrap()
        };
        assert!(process_signal(2500, false, true) > process_signal(2500, false, false));
        assert!(process_signal(6, true, false) < process_signal(6, false, false));
        assert!(invoke(Job::Filtered, None, &pcm, Some(&[0.; 7])).is_err());
        assert_eq!(level(), 0.);
    }

    #[test]
    #[ignore = "requer SAPI e Media Foundation"]
    fn native_effects_and_conversion() {
        let _guard = SERIAL.lock().unwrap();
        let speech = Some(("Este é um teste de voz.", "", 1, 85, -1));
        let clean = invoke(Job::Wave, speech, &[], None).unwrap();
        // Match the recorder's 16 kHz mono WAV without opening an input device.
        let mut recorded = clean[..44].to_vec();
        for frame in clean[44..].as_chunks::<6>().0 {
            recorded.extend_from_slice(&frame[..2]);
        }
        let len = recorded.len() as u32;
        recorded[4..8].copy_from_slice(&(len - 8).to_le_bytes());
        recorded[24..28].copy_from_slice(&16000_u32.to_le_bytes());
        recorded[28..32].copy_from_slice(&32000_u32.to_le_bytes());
        recorded[40..44].copy_from_slice(&(len - 44).to_le_bytes());
        let converted = invoke(Job::Decode, None, &recorded, None).unwrap();
        assert!(converted.len().abs_diff(clean.len() - 44) < 2048);
        let mut previous = Vec::<u8>::new();
        for fx in ["cyber_robot", "metallic_echo", "deep_bass_ai", "radio_comm"] {
            let wav = process(Job::ConvertWave, None, &clean, None, fx, 0).unwrap();
            assert_eq!(wav.len(), clean.len());
            assert!(wav[44..] != clean[44..] && wav != previous);
            assert!(
                wav[44..]
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .any(|p| i16::from_le_bytes(*p).unsigned_abs() > 100)
            );
            let mp3 = process(Job::Mp3, speech, &[], None, fx, 0).unwrap();
            let decoded = invoke(Job::Decode, None, &mp3, None).unwrap();
            assert!(decoded.len() > 10000);
            assert!(process(Job::ConvertMp3, None, &mp3, None, "natural", 0).unwrap() == mp3);
            previous = wav;
        }
        assert!(process(Job::Wave, speech, &[], None, "unknown", 0).is_err());
    }

    #[test]
    #[ignore = "requer voz SAPI instalada"]
    fn interrupt_then_synthesize_again() {
        let _guard = SERIAL.lock().unwrap();
        for interrupt in [stop, cancel] {
            let worker = std::thread::spawn(|| {
                let sentence = "Teste de interrupção de voz. ".repeat(60);
                invoke(Job::Wave, Some((&sentence, "", 0, 90, 0)), &[], None)
            });
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(4);
            while !worker.is_finished() && std::time::Instant::now() < deadline {
                interrupt();
                std::thread::yield_now();
            }
            let message = worker.join().unwrap().unwrap_err();
            assert!(message.contains("interrompida"), "{message}");
            assert!(interim().is_empty());
            let data = invoke(Job::Wave, Some(("Olá", "", 0, 90, 0)), &[], None).unwrap();
            assert!(data.len() > 44);
        }
    }
}
