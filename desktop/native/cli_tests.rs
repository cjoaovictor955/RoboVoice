use std::io::{Read, Write};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

const ANALYZE: [&str; 9] = [
    "analyze", "16000", "6", "-50", "80", "4000", "-3", "12", "8",
];

fn child(args: &[&str]) -> Child {
    Command::new(
        std::env::current_exe()
            .unwrap()
            .with_file_name("rvtool.exe"),
    )
    .args(args)
    .stdin(Stdio::piped())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .spawn()
    .unwrap()
}

fn request(args: &[&str], bytes: &[u8]) -> std::process::Output {
    let mut tool = child(args);
    tool.stdin.take().unwrap().write_all(bytes).unwrap();
    tool.wait_with_output().unwrap()
}

fn frame(pcm: &[u8]) -> Vec<u8> {
    let mut bytes = ((pcm.len() / 2) as u32).to_le_bytes().to_vec();
    for arg in &ANALYZE[2..] {
        bytes.extend(arg.parse::<f32>().unwrap().to_le_bytes());
    }
    bytes.extend(pcm);
    bytes
}

#[test]
fn live_pipe_replies_before_eof_and_preserves_history() {
    let raw: Vec<u8> = (0..640_i32)
        .flat_map(|i| ((i * 251) as i16).to_le_bytes())
        .collect();
    let once = request(&ANALYZE, &raw);
    assert!(once.status.success() && once.stderr.is_empty());
    assert_eq!(once.stdout.len(), 48 + raw.len());
    assert_ne!(&once.stdout[48..], raw.as_slice());
    let mut tool = child(&["serve", "16000"]);
    let mut stream = tool.stdin.take().unwrap();
    let mut output = tool.stdout.take().unwrap();
    let (tx, rx) = mpsc::channel();
    let reader = std::thread::spawn(move || {
        for _ in 0..2 {
            let mut block = [0_u8; 688];
            output.read_exact(&mut block).unwrap();
            tx.send(block).unwrap();
        }
    });
    let mut processed = Vec::new();
    for segment in raw.chunks_exact(640) {
        let packet = frame(segment);
        for fragment in packet.chunks(17) {
            stream.write_all(fragment).unwrap();
        }
        let block = rx
            .recv_timeout(Duration::from_secs(4))
            .unwrap_or_else(|error| {
                let _ = tool.kill();
                panic!("speech worker missing frame: {error}");
            });
        processed.extend_from_slice(&block[48..]);
    }
    drop(stream);
    reader.join().unwrap();
    assert!(tool.wait().unwrap().success());
    assert_eq!(processed, &once.stdout[48..]);
}

#[test]
fn malformed_frame_fails_without_binary_output() {
    let mut invalid = frame(&[0, 0]);
    invalid[4..8].copy_from_slice(&f32::NAN.to_le_bytes());
    for payload in [&invalid[..], &invalid[..1], &invalid[..33], &[255; 32]] {
        let out = request(&["serve", "16000"], payload);
        assert_eq!(out.status.code(), Some(1));
        assert!(out.stdout.is_empty() && !out.stderr.is_empty());
    }
    for pcm in [vec![], vec![0], vec![255; 192002]] {
        let out = request(&ANALYZE, &pcm);
        assert_eq!(out.status.code(), Some(1));
        assert!(out.stdout.is_empty());
    }
}

#[test]
fn metrics_matches_analyze_without_returning_audio() {
    let mut args = ANALYZE;
    args[0] = "metrics";
    let pcm: Vec<_> = (0..96000_i32)
        .flat_map(|n| (n as i16).to_le_bytes())
        .collect();
    for sample in [&pcm[..2], &pcm[..640], &pcm[..]] {
        let full = request(&ANALYZE, sample);
        let readings = request(&args, sample);
        assert!(full.status.success() && readings.status.success());
        assert_eq!(full.stdout.len(), 48 + sample.len());
        assert_eq!(readings.stdout, &full.stdout[..48]);
    }
    for invalid in [&[][..], &pcm[..3]] {
        let err = request(&args, invalid);
        assert!(!err.status.success() && err.stdout.is_empty());
    }
}

#[test]
fn benchmark_response_has_four_little_endian_floats() {
    let out = request(&["bench", "48000", "3"], &[]);
    assert!(out.status.success());
    assert_eq!(out.stdout.len(), 16);
    let floats: Vec<f32> = out
        .stdout
        .chunks_exact(4)
        .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
        .collect();
    assert!(floats[0] > 0.0 && (floats[0] * floats[1] - 3000.0).abs() < 0.01);
    assert!((floats[1] * floats[2] - 100.0).abs() < 0.01 && floats[3] < 0.0);
}
