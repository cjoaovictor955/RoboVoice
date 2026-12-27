use super::*;

#[test]
fn catalog_and_defaults_agree() {
    assert_eq!(catalog().len(), 31);
    let mut lab = Lab::new();
    assert_eq!(lab.values.as_object().unwrap().len(), 84);
    assert!(valid("studio_configure", &lab.values));
    assert!(!lab.mcp_enabled());
    assert_eq!(lab.call("studio_settings", json!({})), lab.values);
    for (name, args) in [
        ("studio_configure", json!({"apiKey":"rejected"})),
        ("studio_configure", json!({"gainDb":25})),
        (
            "studio_configure",
            json!({"highpassHz":300,"lowpassHz":200}),
        ),
        ("studio_configure", json!({"tone":5.1})),
        ("studio_configure", json!({"primaryColor":"invalid"})),
        ("studio_configure", json!({"rate":16000,"lowpassHz":7500})),
        ("studio_run", json!({"action":"record"})),
        ("studio_tablet", json!({"cpu":3})),
        ("studio_system", json!({"path":"unexpected"})),
        ("studio_command", json!({})),
        ("studio_probe", json!(null)),
        ("unknown", json!({})),
    ] {
        assert!(lab.call(name, args).get("error").is_some(), "{name}");
    }
    assert!(!lab.busy());
}

#[test]
fn tablet_rejects_invalid_options_without_starting_simulation() {
    let mut lab = Lab::new();
    let defaults = config::tablet_defaults();
    assert!(valid("studio_tablet", &defaults));
    for patch in [
        json!({"ramMB":0}),
        json!({"storageGB":4}),
        json!({"freeMB":7}),
        json!({"cpu":3}),
        json!({"width":400}),
        json!({"height":901}),
        json!({"colors":"unknown"}),
        json!({"stallMs":401}),
        json!({"periodMs":999}),
        json!({"cores":8}),
        json!({"freeMB":8.5}),
        json!({"cpu":"8"}),
        json!({"userDataDir":"."}),
        json!({"url":"unknown"}),
    ] {
        let result = lab.call("studio_tablet", merged(&defaults, &patch));
        assert!(result.get("error").is_some(), "{patch}");
        assert!(lab.tablet.is_none());
    }
}

#[test]
fn cancel_before_tick_and_snapshot_round_trip() {
    let mut lab = Lab::new();
    let initial = lab.values.clone();
    let job = lab.call("studio_configure", json!({"iris":78}));
    assert_eq!(
        lab.call("studio_cancel", json!({"id":job["id"]}))["state"],
        "cancelled"
    );
    lab.tick();
    assert_eq!(lab.values, initial);
    for (name, args) in [
        ("studio_snapshot", json!({})),
        (
            "studio_configure",
            json!({"iris":78,"tintLeftEye":"#aA56bC","speedRate":1.15}),
        ),
        ("studio_restore", json!({})),
    ] {
        let ack = lab.call(name, args);
        lab.tick();
        assert_eq!(
            lab.call("studio_command", json!({"id":ack["id"]}))["state"],
            "done"
        );
        if name == "studio_configure" {
            assert_eq!(lab.values["iris"], 78);
        }
    }
    assert_eq!(lab.values, initial);
}

use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    net::{Ipv4Addr, TcpStream},
    thread,
};

struct Temp(PathBuf);
impl Temp {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("rv-lab-test-{:032x}", rand::random::<u128>()));
        fs::create_dir(&dir).unwrap();
        Self(dir)
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

fn run(lab: &mut Lab, name: &str, args: Value) -> Value {
    let ack = lab.call(name, args);
    let id = ack["id"]
        .as_u64()
        .unwrap_or_else(|| panic!("{name}: {ack}"));
    let limit = Instant::now() + Duration::from_secs(12);
    loop {
        lab.tick();
        let job = lab.call("studio_command", json!({"id":id}));
        match job["state"].as_str() {
            Some("running" | "queued") => (),
            Some("done") => return job["result"].clone(),
            _ => panic!("{name}: {job}"),
        }
        assert!(Instant::now() < limit, "timeout {name}");
        thread::park_timeout(Duration::from_millis(3));
    }
}

#[test]
fn check_native_audio_and_reference_suites() {
    let mut lab = Lab::new();
    let benchmark = run(&mut lab, "studio_benchmark", json!({"seconds":1}));
    assert!(benchmark["elapsedMs"].as_f64().unwrap() > 0.);
    assert!(benchmark["speedup"].as_f64().unwrap() > 0.);
    for hz in [110, 220, 440, 880, 2000] {
        let tone = run(&mut lab, "studio_probe", json!({"hz":hz}));
        assert!((tone["freqHz"].as_f64().unwrap() - hz as f64).abs() < 5.);
        assert!(tone.get("pcm").is_none());
    }
    for rate in [8000, 44100, 48000, 96000] {
        let test = run(&mut lab, "studio_regression", json!({"rate":rate}));
        assert_eq!(test["ok"], true, "{}", test["checks"]);
    }
    for command in [
        "studio_noise",
        "studio_clipping",
        "studio_gate",
        "studio_limiter",
        "studio_gain",
        "studio_frequency_sweep",
        "studio_batch_benchmark",
    ] {
        let report = run(&mut lab, command, json!({}));
        let rows = report["rows"].as_array().unwrap();
        assert!(rows.len() >= 3);
        assert!(report.to_string().len() < 12000);
        match command {
            "studio_noise" => assert_eq!(rows[0]["rmsDb"].as_f64(), Some(-120.)),
            "studio_clipping" => assert!(rows[2]["clipFraction"].as_f64().unwrap() > 0.6),
            "studio_gate" => assert!(rows[0]["gateGainDb"].as_f64().unwrap() < -20.),
            "studio_limiter" => assert!(
                rows.iter()
                    .all(|r| r["overshootDb"].as_f64().unwrap() <= 0.001)
            ),
            "studio_gain" => assert!(
                rows.iter()
                    .all(|r| r["errorDb"].as_f64().unwrap().abs() < 0.1)
            ),
            "studio_frequency_sweep" => assert!(rows[0]["deltaDb"].as_f64().unwrap() < -10.),
            _ => assert!(report["medianMs"].as_f64().unwrap() > 0.),
        }
    }
    let batch = run(
        &mut lab,
        "studio_batch_benchmark",
        json!({"runs":4, "seconds":1}),
    );
    let mut times: Vec<_> = batch["rows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["elapsedMs"].as_f64().unwrap())
        .collect();
    assert_eq!(times.len(), 4);
    times.sort_by(f64::total_cmp);
    assert_eq!(batch["medianMs"], (times[1] + times[2]) / 2.);
    for preset in ["quick", "audio", "performance", "full"] {
        let suite = run(&mut lab, "studio_suite", json!({"preset":preset}));
        assert_eq!(suite["passed"], suite["total"], "{suite}");
        assert_eq!(suite["completed"], suite["rows"].as_array().unwrap().len());
        assert_eq!(lab.call("studio_results", json!({}))["suite"], suite);
    }
    run(&mut lab, "studio_run", json!({"action":"analyze-tone"}));
    assert!(
        lab.call("studio_metrics", json!({}))["metrics"]["freqHz"]
            .as_f64()
            .unwrap()
            > 430.
    );
    for kind in ["silence", "noise", "sine", "voice"] {
        let patch = json!({"signal":kind,"duration":0.5});
        run(&mut lab, "studio_configure", patch);
        let measurement = run(&mut lab, "studio_run", json!({"action":"analyze-tone"}));
        assert_eq!(measurement["signal"], kind);
        assert_eq!(measurement["duration"], 0.5);
        let rms = measurement["rmsDb"].as_f64().unwrap();
        if kind == "silence" {
            assert_eq!(rms, -120.);
        } else {
            assert!(rms > -40. && rms < -17.);
        }
    }
}

#[test]
fn bounded_queue_expires_and_preserves_fifo() {
    let mut lab = Lab::new();
    let first = lab.call("studio_configure", json!({"gainDb":10}));
    for gain in 1..8 {
        assert_eq!(
            lab.call("studio_configure", json!({"gainDb":gain}))["queued"],
            true
        );
    }
    assert!(
        lab.call("studio_snapshot", json!({}))
            .get("error")
            .is_some()
    );
    lab.queue.front_mut().unwrap().expires = Instant::now();
    lab.tick();
    assert_eq!(
        lab.call("studio_command", json!({"id":first["id"]}))["state"],
        "expired"
    );
    assert_eq!(lab.values["gainDb"], 0);
    for gain in 1..8 {
        lab.tick();
        assert_eq!(lab.values["gainDb"], gain);
    }
    for _ in 0..120 {
        run(&mut lab, "studio_snapshot", json!({}));
    }
    assert_eq!(lab.events.len(), 100);
    assert_eq!(lab.history.len(), 100);
}

#[test]
fn render_requires_a_completed_measurement_and_tablet_closure_cancels_pending() {
    let mut lab = Lab::new();
    assert!(
        lab.call("studio_storage", json!({"sizeMB":32}))
            .get("error")
            .is_some()
    );
    assert_eq!(
        lab.call("studio_tablet", json!({"ramMB":512,"freeMB":32}))["running"],
        true
    );
    lab.observed = json!({"width":800,"private":"hidden","cores":2,"cpuApplied":true});
    let status = lab.call("studio_tablet_status", json!({}));
    assert_eq!(status["observed"]["cores"], 2);
    assert!(status["observed"].get("private").is_none());
    for (size, ok) in [(4, 1), (32, 1), (33, 0)] {
        assert_eq!(
            run(&mut lab, "studio_storage", json!({"sizeMB":size}))["wouldFit"],
            ok
        );
    }
    let a = lab.call("studio_render", json!({"frames":30,"field":"ring"}));
    lab.tick();
    assert_eq!(lab.render.as_ref().unwrap()["field"], "ring");
    assert_eq!(
        lab.call("studio_command", json!({"id":a["id"]}))["state"],
        "running"
    );
    lab.finish_render(json!({"fps":60,"p95ms":20,"frames":30,"name":"private"}));
    let report = lab.call("studio_results", json!({}));
    assert_eq!(report["render"]["fps"], 60);
    assert!(report["render"].get("name").is_none());
    let b = lab.call("studio_render", json!({}));
    lab.tick();
    let c = lab.call("studio_storage", json!({"sizeMB":64}));
    assert_eq!(lab.call("studio_tablet_close", json!({}))["running"], false);
    for job in [b, c] {
        assert_eq!(
            lab.call("studio_command", json!({"id":job["id"]}))["state"],
            "cancelled"
        );
    }
    assert!(!lab.busy());
    assert!(lab.render.is_none());
}

#[test]
fn monitor_and_privacy() {
    let mut lab = Lab::new();
    let status = lab.call("studio_status", json!({}));
    assert_eq!(status["tools"], 31);
    assert!(status["serverMB"].as_f64().unwrap() > 0.);
    let system = run(&mut lab, "studio_system", json!({}));
    assert!(system.get("hostname").is_none());
    assert!(system["parallelism"].as_u64().unwrap() > 0);
    let memory = run(&mut lab, "studio_memory", json!({}));
    assert!(memory["totalMiB"].as_f64().unwrap() > memory["freeMiB"].as_f64().unwrap());
    let events = run(&mut lab, "studio_event_loop", json!({"durationMs":100}));
    assert!(events["durationMs"].as_f64().unwrap() >= 100.);
    run(&mut lab, "studio_run", json!({"action":"latency"}));
    assert!(lab.metrics["latencyMs"].as_f64().unwrap() > 0.);
    lab.sampled = Instant::now() - Duration::from_secs(2);
    lab.tick();
    assert_eq!(
        lab.call("studio_timeline", json!({"limit":1}))["samples"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    run(&mut lab, "studio_run", json!({"action":"pause"}));
    assert!(lab.paused);
    run(&mut lab, "studio_run", json!({"action":"reset-metrics"}));
    assert_eq!(lab.timeline.len(), 0);
    run(&mut lab, "studio_run", json!({"action":"resume"}));
    assert_eq!(lab.metrics["paused"], 0);
}

#[test]
fn integrity_reports_counts_only() {
    let root = Temp::new();
    let mut lab = Lab::new();
    lab.root = root.0.clone();
    fs::create_dir(root.0.join("runtime")).unwrap();
    let mut inventory = json!({});
    for name in [
        "RoboVoice.exe",
        "RoboVoice-MCP.exe",
        "RoboVoice-Admin.exe",
        "runtime/rvdsp.dll",
        "runtime/rvtool.exe",
    ] {
        fs::write(root.0.join(name), b"demo").unwrap();
        inventory[name] = json!(format!("{:x}", Sha256::digest(b"demo")));
    }
    let save = |inventory: &Value| {
        fs::write(root.0.join("runtime/integrity.json"), inventory.to_string()).unwrap()
    };
    save(&inventory);
    assert_eq!(run(&mut lab, "studio_integrity", json!({}))["ok"], true);
    fs::write(root.0.join("runtime/lock.json"), b"old fixture").unwrap();
    assert_eq!(
        run(&mut lab, "studio_integrity", json!({}))["unexpected"],
        1
    );
    fs::write(root.0.join("RoboVoice.exe"), b"changed").unwrap();
    fs::write(root.0.join("extra.txt"), b"unexpected").unwrap();
    fs::remove_file(root.0.join("runtime/rvdsp.dll")).unwrap();
    let result = run(&mut lab, "studio_integrity", json!({}));
    assert_eq!(
        result,
        json!({"ok":false,"expected":5,"checked":4,"missing":1,"changed":1,"unexpected":2,"invalid":0})
    );
    for path in [
        "../extra",
        "C:/tmp/data",
        "runtime/lock.json",
        "runtime\\rvdsp.dll",
        "/absolute",
    ] {
        let mut unsafe_map = inventory.clone();
        unsafe_map[path] = inventory["RoboVoice.exe"].clone();
        save(&unsafe_map);
        let work = worker::Work {
            root: root.0.clone(),
            cancel: Arc::new(AtomicBool::new(false)),
            deadline: Instant::now() + Duration::from_secs(2),
        };
        assert!(
            work.execute("integrity", &json!({}), &json!({}), &json!({}))
                .is_err()
        );
    }
}

#[test]
fn bridge_discovery_auth_and_repeated_shutdown() {
    let root = Temp::new();
    let path = root.0.join("bridge.json");
    let mut lab = Lab::new();
    let mut previous = None;
    for _ in 0..2 {
        lab.bridge = Some(bridge::Bridge::start(path.clone()).unwrap());
        assert!(lab.mcp_enabled());
        assert!(bridge::Bridge::start(path.clone()).is_err());
        let discovery: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        let port = discovery["port"].as_u64().unwrap() as u16;
        let token = discovery["token"].as_str().unwrap().to_owned();
        assert_eq!(token.len(), 64);
        assert!(previous.as_ref() != Some(&token));
        let send = move |name: &str, args: Value, key: String| {
            let payload = json!({"name":name,"args":args,"token":key});
            thread::spawn(move || {
                let mut tcp = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
                tcp.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
                writeln!(tcp, "{payload}").unwrap();
                let mut text = String::new();
                tcp.read_to_string(&mut text).unwrap();
                serde_json::from_str::<Value>(&text).unwrap_or(Value::Null)
            })
        };
        let wrong = send("studio_status", json!({}), "wrong".into());
        assert!(wrong.join().unwrap().is_null());
        let mut call = |name: &str, args: Value| {
            let task = send(name, args, token.clone());
            let limit = Instant::now() + Duration::from_secs(5);
            while !task.is_finished() {
                lab.tick();
                assert!(Instant::now() < limit);
                thread::park_timeout(Duration::from_millis(3));
            }
            let result = task.join().unwrap();
            assert!(!result.to_string().contains(&token));
            result
        };
        assert_eq!(call("studio_status", json!({}))["tools"], 31);
        assert!(call("studio_system", json!({}))["parallelism"].is_number());
        assert!(
            call("studio_configure", json!({"secret":"forbidden"}))
                .get("error")
                .is_some()
        );
        assert_eq!(call("studio_snapshot", json!({}))["queued"], true);
        assert_eq!(call("studio_tablet", json!({"cpu":4}))["running"], true);
        previous = Some(token);
        lab.disable_mcp();
        assert!(lab.tablet.is_none());
        assert!(!lab.mcp_enabled() && !path.exists() && !lab.busy());
    }
}
