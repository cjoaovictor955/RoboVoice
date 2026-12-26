use eframe::egui::*;
use serde_json::{Value, json};
use std::sync::OnceLock;
pub const GROUPS: [(&str, &str); 12] = [
    (
        "Olhos",
        "eyeStyle eyeScale eyeWidth eyeHeight eyeTilt rim lower glass",
    ),
    ("Íris", "iris pupil ring sectors outer reflection"),
    (
        "Sobrancelhas",
        "browWidth browWeight browTilt arch browLift",
    ),
    ("Boca", "mouthScale lipWidth lipWeight smile jaw lipFill"),
    (
        "Movimento",
        "motionStyle gestureMode animationIntensity blink travel breath pulse pulseTime",
    ),
    (
        "Cores",
        "useProfileColors primaryColor secondaryColor glowIntensity useLeftEye tintLeftEye useRightEye tintRightEye useLeftBrow tintLeftBrow useRightBrow tintRightBrow useMouth tintMouth useIris tintIris",
    ),
    (
        "Palco",
        "presentation lightweight background showGrid showRings showParticles showHalo showShoulders",
    ),
    ("Voz", "language speedRate pitch volume interim"),
    (
        "Microfone",
        "gainDb gateDb highpassHz lowpassHz limiterDb gateReductionDb voiceMarginDb echoCancellation noiseSuppression autoGainControl",
    ),
    (
        "Sinal",
        "signal rate tone level duration sweepStart sweepEnd sweepSteps sweepLevel",
    ),
    ("Bancada", "suitePreset suiteRounds suiteSeconds"),
    (
        "Tablet",
        "ramMB storageGB freeMB cores cpu width height colors stallMs periodMs",
    ),
];
const LABELS: [&str; 12] = [
    "Estilo|Escala|Largura|Altura|Inclinação|Aro|Contorno inferior|Vidro",
    "Diâmetro|Pupila|Anel|Setores|Contorno externo|Reflexo",
    "Largura|Traço|Inclinação|Arco|Elevação",
    "Escala|Largura|Traço|Sorriso|Abertura|Preenchimento",
    "Estilo|Gestos|Intensidade|Piscar|Olhar|Respiração|Pulso|Período (ms)",
    "Cores do perfil|Cor primária|Cor secundária|Brilho|Olho esquerdo|Cor esquerda|Olho direito|Cor direita|Sobrancelha esquerda|Cor esquerda|Sobrancelha direita|Cor direita|Boca|Cor da boca|Íris|Cor da íris",
    "Apresentação|Modo leve|Fundo|Grade|Anéis|Partículas|Halo|Ombros",
    "Idioma|Velocidade|Tom|Volume|Texto parcial",
    "Ganho (dB)|Limiar (dB)|Passa-altas (Hz)|Passa-baixas (Hz)|Limitador (dB)|Redução (dB)|Margem de voz (dB)|Proteção contra retorno|Reduzir ruído|Ganho automático",
    "Fonte|Amostras/s|Tom (Hz)|Nível (dB)|Duração (s)|Início (Hz)|Final (Hz)|Passos|Nível de varredura",
    "Plano|Rodadas|Duração (s)",
    "RAM (MB)|Disco (GB)|Livre (MB)|Núcleos|Fator de CPU|Largura|Altura|Cores|Pausa (ms)|Intervalo (ms)",
];
pub fn schema(tablet: bool) -> &'static Value {
    static TOOLS: OnceLock<Vec<Value>> = OnceLock::new();
    let catalog = TOOLS
        .get_or_init(|| serde_json::from_str(include_str!("../tools.json")).expect("catálogo"));
    &catalog
        .iter()
        .find(|t| {
            t["name"]
                == if tablet {
                    "studio_tablet"
                } else {
                    "studio_configure"
                }
        })
        .expect("comando")["inputSchema"]["properties"]
}
fn label(s: &str) -> &str {
    match s {
        "orb" => "Íris viva",
        "capsule" => "Cápsula",
        "minimal" => "Minimal",
        "digital" => "Digital",
        "pixel" => "Pixel",
        "anime" => "Anime",
        "calm" => "Calmo",
        "expressive" => "Expressivo",
        "off" => "Desligados",
        "contextual" => "Contextuais",
        "face-only" => "Só o rosto",
        "complete" => "Completo",
        "sunset" => "Pôr do sol",
        "midnight" => "Meia-noite",
        "nebula" => "Nebulosa",
        "matrix" => "Matriz",
        "sine" => "Senoide",
        "voice" => "Voz",
        "noise" => "Ruído",
        "silence" => "Silêncio",
        "quick" => "Rápido",
        "performance" => "Desempenho",
        "audio" => "Áudio",
        "full" => "Completo",
        "warm" => "Quente",
        "washed" => "Desbotado",
        other => other,
    }
}
const MODES: [(&str, &str); 2] = [("evolved", "Aura Prime"), ("legacy", "Legacy")];
const SHAPES: [(&str, &str); 6] = [
    ("soft-square", "Equilíbrio"),
    ("oval", "Orgânico"),
    ("round", "Amigável"),
    ("wide", "Cinemático"),
    ("android", "Sintético"),
    ("shield", "Sentinela"),
];

pub fn restore_stage(clean: &mut Value, saved: &Value) {
    for (key, options) in [
        ("faceMode", MODES.as_slice()),
        ("faceShape", SHAPES.as_slice()),
    ] {
        if let Some(id) = saved[key].as_str()
            && options.iter().any(|(valid, _)| *valid == id)
        {
            clean[key] = json!(id);
        }
    }
}

fn stage_options(ui: &mut Ui, v: &mut Value) -> bool {
    if v["presentation"] != "complete" {
        ui.small("Escolha Completo para ver os formatos do rosto.");
        return false;
    }
    let mut changed = false;
    for (key, title, options) in [
        ("faceMode", "Versão", MODES.as_slice()),
        ("faceShape", "Formato", SHAPES.as_slice()),
    ] {
        let legacy = key == "faceShape" && v["faceMode"] == "legacy";
        let selected = options
            .iter()
            .find(|(id, _)| v[key] == *id)
            .filter(|(id, _)| !legacy || !matches!(*id, "android" | "shield"))
            .unwrap_or(&options[0]);
        ui.horizontal_wrapped(|ui| {
            ui.add_sized([124., 26.], Label::new(title));
            ComboBox::from_id_salt(key)
                .width(132.)
                .selected_text(selected.1)
                .show_ui(ui, |ui| {
                    for &(id, label) in options {
                        let enabled = !legacy || !matches!(id, "android" | "shield");
                        ui.add_enabled_ui(enabled, |ui| {
                            if ui.selectable_label(id == selected.0, label).clicked() {
                                v[key] = json!(id);
                                changed = true;
                            }
                        });
                    }
                });
        });
    }
    changed
}
pub fn fields(ui: &mut Ui, v: &mut Value, i: usize) -> bool {
    let mut changed = false;
    let defs = schema(i == 11);
    ui.spacing_mut().slider_width = (ui.available_width() - 224.).clamp(68., 225.);
    for (k, title) in GROUPS[i].1.split_whitespace().zip(LABELS[i].split('|')) {
        let s = &defs[k];
        ui.push_id(k, |ui| {
            ui.horizontal_wrapped(|ui| {
                ui.add_sized([124., 26.], Label::new(title).wrap());
                let x = &mut v[k];
                if let Some(options) = s["enum"].as_array() {
                    let disp = |x: &Value| {
                        label(
                            &x.as_str()
                                .map(str::to_owned)
                                .unwrap_or_else(|| x.to_string()),
                        )
                        .to_owned()
                    };
                    ComboBox::from_id_salt(k)
                        .width(132.)
                        .selected_text(disp(x))
                        .show_ui(ui, |ui| {
                            for o in options {
                                changed |= ui.selectable_value(x, o.clone(), disp(o)).changed();
                            }
                        });
                } else if s["type"] == "boolean" {
                    let mut b = x.as_bool().unwrap_or(false);
                    if ui.checkbox(&mut b, "").changed() {
                        *x = json!(b);
                        changed = true;
                    }
                } else if s["pattern"].is_string() {
                    let mut c = crate::face::color(x.as_str().unwrap_or(""));
                    if ui.color_edit_button_srgba(&mut c).changed() {
                        *x = json!(format!("#{:02x}{:02x}{:02x}", c.r(), c.g(), c.b()));
                        changed = true;
                    }
                    ui.monospace(x.as_str().unwrap_or(""));
                } else {
                    let mut f = x.as_f64().unwrap_or_default();
                    let lo = s["minimum"].as_f64().unwrap_or_default();
                    let hi = s["maximum"].as_f64().unwrap_or_default();
                    let step = s["multipleOf"].as_f64().unwrap_or(1.);
                    if ui.add(Slider::new(&mut f, lo..=hi).step_by(step)).changed() {
                        *x = if step >= 1. {
                            json!(f.round() as i64)
                        } else {
                            json!((f * 100.).round() / 100.)
                        };
                        changed = true;
                    }
                }
            });
        });
        // The profile editor owns the shell. Keep the MCP settings schema independent.
        if k == "presentation" && v.get("faceMode").is_some() {
            changed |= stage_options(ui, v);
        }
    }
    changed
}
pub fn position(ui: &mut Ui, v: &mut Value, selected: &mut usize) {
    let names = [
        "LeftEye",
        "RightEye",
        "LeftBrow",
        "RightBrow",
        "Mouth",
        "Iris",
        "Halo",
        "Shoulders",
        "Nose",
        "Ears",
    ];
    ui.horizontal_wrapped(|ui| {
        for (i, n) in [
            "Olho E", "Olho D", "Arco E", "Arco D", "Boca", "Íris", "Halo", "Ombros", "Nariz",
            "Orelhas",
        ]
        .iter()
        .enumerate()
        {
            ui.selectable_value(selected, i, *n);
        }
    });
    let part = &mut v["parts"][names[*selected]];
    for (name, k, lo, hi, base) in [
        ("Horizontal", "x", -150., 150., 0.),
        ("Vertical", "y", -120., 120., 0.),
        ("Escala", "size", 0.25, 1.75, 1.),
        ("Giro", "angle", -45., 45., 0.),
    ] {
        let mut f = part[k].as_f64().unwrap_or(base);
        if ui.add(Slider::new(&mut f, lo..=hi).text(name)).changed() {
            part[k] = json!(f);
        }
    }
    let mut b = part["hidden"] == true;
    if ui.checkbox(&mut b, "Ocultar").changed() {
        part["hidden"] = json!(b);
    }
    if ui.button("Restaurar posição").clicked() {
        *part = Value::Null;
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stage_accepts_only_web_modes_and_shapes() {
        let mut profile = json!({"faceMode":"evolved","faceShape":"soft-square"});
        restore_stage(
            &mut profile,
            &json!({"faceMode":"legacy","faceShape":"shield"}),
        );
        restore_stage(
            &mut profile,
            &json!({"faceMode":false,"faceShape":"invalid"}),
        );
        assert_eq!(profile, json!({"faceMode":"legacy","faceShape":"shield"}));
    }
    #[test]
    fn every_control_reachable() {
        let mut keys = std::collections::HashSet::new();
        for (i, (_, list)) in GROUPS.iter().enumerate() {
            assert_eq!(
                list.split_whitespace().count(),
                LABELS[i].split('|').count()
            );
            for k in list.split_whitespace() {
                assert!(schema(i == 11)[k].is_object(), "{k}");
                assert!(keys.insert(k));
            }
        }
        assert_eq!(keys.len(), 94);
    }
}
