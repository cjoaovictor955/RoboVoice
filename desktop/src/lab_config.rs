//! Single source of allowed arguments: the same embedded schemas as the MCP adapter.
use serde_json::{Value, json};
use std::sync::OnceLock;

pub(super) fn catalog() -> &'static [Value] {
    static CATALOG: OnceLock<Vec<Value>> = OnceLock::new();
    CATALOG.get_or_init(|| serde_json::from_str(include_str!("../tools.json")).unwrap_or_default())
}

fn field(value: &Value, schema: &Value) -> bool {
    match schema["type"].as_str() {
        Some("boolean") => value.is_boolean(),
        Some("string") => {
            let Some(s) = value.as_str() else {
                return false;
            };
            if schema.get("pattern").is_some() {
                return s.len() == 7
                    && s.starts_with('#')
                    && s.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit);
            }
            schema["enum"]
                .as_array()
                .is_some_and(|items| items.contains(value))
        }
        Some(kind @ ("number" | "integer")) => {
            let Some(n) = value.as_f64() else {
                return false;
            };
            if !n.is_finite() || (kind == "integer" && n.fract() != 0.0) {
                return false;
            }
            if let Some(items) = schema["enum"].as_array() {
                return items.iter().any(|item| item.as_f64() == Some(n));
            }
            let (Some(min), Some(max)) = (schema["minimum"].as_f64(), schema["maximum"].as_f64())
            else {
                return false;
            };
            if !(min..=max).contains(&n) {
                return false;
            }
            schema["multipleOf"].as_f64().is_none_or(|step| {
                let count = n / step;
                (count - count.round()).abs() < 1e-6
            })
        }
        _ => false,
    }
}

pub(crate) fn valid(name: &str, args: &Value) -> bool {
    let Some(tool) = catalog().iter().find(|tool| tool["name"] == name) else {
        return false;
    };
    let schema = &tool["inputSchema"];
    let Some(entries) = args.as_object() else {
        return false;
    };
    schema["required"].as_array().is_none_or(|keys| {
        keys.iter()
            .all(|k| k.as_str().is_some_and(|key| entries.contains_key(key)))
    }) && entries
        .iter()
        .all(|(key, v)| field(v, &schema["properties"][key]))
}

pub(super) fn merged(base: &Value, patch: &Value) -> Value {
    let mut result = base.clone();
    if let (Some(fields), Some(data)) = (result.as_object_mut(), patch.as_object()) {
        for (k, v) in data {
            // Decimal JSON notation for integer controls is legal. Normalize these for egui.
            let val = match v.as_f64() {
                Some(n) if n.fract() == 0. && n.abs() <= (1u64 << 53) as f64 => json!(n as i64),
                _ => v.clone(),
            };
            fields.insert(k.clone(), val);
        }
    }
    result
}

pub(super) fn filters_ok(values: &Value) -> bool {
    let (Some(rate), Some(hp), Some(lp)) = (
        values["rate"].as_f64(),
        values["highpassHz"].as_f64(),
        values["lowpassHz"].as_f64(),
    ) else {
        return false;
    };
    hp.max(lp) <= rate * 0.45 && (lp == 0. || hp < lp)
}

pub(crate) fn defaults() -> Value {
    let sound = json!({
        "gainDb":0,"gateDb":-50,"highpassHz":80,"lowpassHz":0,
        "limiterDb":-1,"gateReductionDb":18,"voiceMarginDb":8,
        "signal":"voice","rate":48000,"tone":440,"level":-18,"duration":2,
        "echoCancellation":true,"noiseSuppression":true,"autoGainControl":false,
        "speedRate":1,"pitch":1,"volume":70,"language":"pt-BR","interim":true,
    });
    let mut settings = merged(
        &sound,
        &json!({
            "presentation":"face-only","lightweight":true,"primaryColor":"#22d3ee","secondaryColor":"#a78bfa",
            "useProfileColors":true,"motionStyle":"natural","gestureMode":"contextual",
            "animationIntensity":1,"glowIntensity":1,"eyeScale":1,"mouthScale":1,
            "background":"aurora","eyeStyle":"orb","showGrid":true,"showRings":true,"showParticles":true,
            "showHalo":true,"showShoulders":true,
            "sweepStart":110,"sweepEnd":880,"sweepSteps":6,"sweepLevel":-18,"suiteRounds":3,
            "suiteSeconds":3,"suitePreset":"quick",
        }),
    );
    for (k, v) in [
        ("eyeWidth", 100),
        ("eyeHeight", 100),
        ("eyeTilt", 0),
        ("rim", 100),
        ("lower", 74),
        ("glass", 13),
        ("iris", 100),
        ("pupil", 100),
        ("ring", 100),
        ("sectors", 32),
        ("outer", 60),
        ("reflection", 100),
        ("browWidth", 100),
        ("browWeight", 100),
        ("browTilt", 0),
        ("arch", 10),
        ("browLift", 100),
        ("lipWidth", 100),
        ("lipWeight", 100),
        ("smile", 11),
        ("jaw", 100),
        ("lipFill", 16),
        ("blink", 100),
        ("travel", 100),
        ("breath", 100),
        ("pulse", 100),
        ("pulseTime", 1600),
    ] {
        settings[k] = json!(v);
    }
    for part in [
        "LeftEye",
        "RightEye",
        "LeftBrow",
        "RightBrow",
        "Mouth",
        "Iris",
    ] {
        settings[format!("tint{part}")] = json!("#22d3ee");
        settings[format!("use{part}")] = json!(false);
    }
    settings
}

pub(super) fn tablet_defaults() -> Value {
    json!({"ramMB":1024,"storageGB":8,"freeMB":256,"cores":2,"cpu":8,
        "width":800,"height":480,"colors":"normal","stallMs":0,"periodMs":3000})
}
