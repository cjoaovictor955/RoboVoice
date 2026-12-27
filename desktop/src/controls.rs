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

// Os controles consultam o perfil em todo quadro. Só precisamos copiar o
// estado anterior no primeiro ajuste efetivo de um quadro do editor.
struct Edit<'a> {
    value: &'a mut Value,
    keep_undo: bool,
    original: Option<Value>,
    changed: bool,
}

impl<'a> Edit<'a> {
    fn new(value: &'a mut Value, keep_undo: bool) -> Self {
        Self {
            value,
            keep_undo,
            original: None,
            changed: false,
        }
    }

    fn write(&mut self) -> &mut Value {
        if self.keep_undo && !self.changed {
            self.original = Some(self.value.clone());
        }
        self.changed = true;
        self.value
    }

    fn set(&mut self, key: &str, next: Value) {
        if self.value[key] != next {
            self.write()[key] = next;
        }
    }
}

pub fn profile_controls(
    ui: &mut Ui,
    value: &mut Value,
    group: usize,
    part: &mut usize,
) -> Option<Value> {
    let mut edit = Edit::new(value, true);
    if group == 7 {
        position(ui, &mut edit, part);
    } else {
        show_fields(ui, &mut edit, group);
    }
    edit.original
}

fn stage_options(ui: &mut Ui, edit: &mut Edit<'_>) {
    if edit.value["presentation"] != "complete" {
        ui.small("Escolha Completo para ver os formatos do rosto.");
        return;
    }
    for (key, title, options) in [
        ("faceMode", "Versão", MODES.as_slice()),
        ("faceShape", "Formato", SHAPES.as_slice()),
    ] {
        let legacy = key == "faceShape" && edit.value["faceMode"] == "legacy";
        let selected = options
            .iter()
            .find(|(id, _)| edit.value[key] == *id)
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
                                edit.set(key, json!(id));
                            }
                        });
                    }
                });
        });
    }
}
pub fn fields(ui: &mut Ui, v: &mut Value, i: usize) -> bool {
    let mut edit = Edit::new(v, false);
    show_fields(ui, &mut edit, i);
    edit.changed
}

fn show_fields(ui: &mut Ui, edit: &mut Edit<'_>, i: usize) {
    let defs = schema(i == 11);
    ui.spacing_mut().slider_width = (ui.available_width() - 224.).clamp(68., 225.);
    for (k, title) in GROUPS[i].1.split_whitespace().zip(LABELS[i].split('|')) {
        let s = &defs[k];
        ui.push_id(k, |ui| {
            ui.horizontal_wrapped(|ui| {
                // add_sized justifica até as letras de palavras longas em telas estreitas.
                ui.allocate_ui_with_layout(vec2(124., 26.), Layout::top_down(Align::Min), |ui| {
                    ui.set_min_width(124.);
                    ui.add(Label::new(title).wrap());
                });
                let x = &edit.value[k];
                if let Some(options) = s["enum"].as_array() {
                    let disp = |x: &Value| match x.as_str() {
                        Some(text) => label(text).to_owned(),
                        None => x.to_string(),
                    };
                    ComboBox::from_id_salt(k)
                        .width(132.)
                        .selected_text(disp(x))
                        .show_ui(ui, |ui| {
                            for o in options {
                                if ui.selectable_label(edit.value[k] == *o, disp(o)).clicked() {
                                    edit.set(k, o.clone());
                                }
                            }
                        });
                } else if s["type"] == "boolean" {
                    let mut b = x.as_bool().unwrap_or(false);
                    if ui.checkbox(&mut b, "").changed() {
                        edit.set(k, json!(b));
                    }
                } else if s["pattern"].is_string() {
                    let mut c = crate::face::color(x.as_str().unwrap_or(""));
                    if ui.color_edit_button_srgba(&mut c).changed() {
                        edit.set(
                            k,
                            json!(format!("#{:02x}{:02x}{:02x}", c.r(), c.g(), c.b())),
                        );
                    }
                    ui.monospace(edit.value[k].as_str().unwrap_or(""));
                } else {
                    let mut f = x.as_f64().unwrap_or_default();
                    let lo = s["minimum"].as_f64().unwrap_or_default();
                    let hi = s["maximum"].as_f64().unwrap_or_default();
                    let step = s["multipleOf"].as_f64().unwrap_or(1.);
                    if ui.add(Slider::new(&mut f, lo..=hi).step_by(step)).changed() {
                        let next = if step >= 1. {
                            json!(f.round() as i64)
                        } else {
                            json!((f * 100.).round() / 100.)
                        };
                        edit.set(k, next);
                    }
                }
            });
        });
        // The profile editor owns the shell. Keep the MCP settings schema independent.
        if k == "presentation" && edit.value.get("faceMode").is_some() {
            stage_options(ui, edit);
        }
    }
}
fn position(ui: &mut Ui, edit: &mut Edit<'_>, selected: &mut usize) {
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
    let name = names[*selected];
    for (name, k, lo, hi, base) in [
        ("Horizontal", "x", -150., 150., 0.),
        ("Vertical", "y", -120., 120., 0.),
        ("Escala", "size", 0.25, 1.75, 1.),
        ("Giro", "angle", -45., 45., 0.),
    ] {
        let mut f = edit.value["parts"][name][k].as_f64().unwrap_or(base);
        if ui.add(Slider::new(&mut f, lo..=hi).text(name)).changed() {
            edit.write()["parts"][name][k] = json!(f);
        }
    }
    let mut b = edit.value["parts"][name]["hidden"] == true;
    if ui.checkbox(&mut b, "Ocultar").changed() {
        edit.write()["parts"][name]["hidden"] = json!(b);
    }
    if ui.button("Restaurar posição").clicked() && !edit.value["parts"][name].is_null() {
        edit.write()["parts"][name] = Value::Null;
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn editor_only_takes_one_snapshot_at_the_first_change() {
        let mut value = json!({"iris": 45, "presentation": "complete"});
        let original = value.clone();
        let mut edit = Edit::new(&mut value, true);
        edit.set("iris", json!(45));
        assert!(!edit.changed && edit.original.is_none());
        edit.set("iris", json!(46));
        edit.set("iris", json!(47));
        edit.set("presentation", json!("face-only"));
        assert_eq!(edit.original, Some(original));
        assert_eq!(edit.value["iris"], 47);
        let mut lab = Edit::new(&mut value, false);
        lab.set("iris", json!(48));
        assert!(lab.changed && lab.original.is_none());
    }

    #[test]
    fn idle_position_does_not_create_an_empty_part_or_undo_step() {
        let ctx = Context::default();
        let mut value = json!({});
        let mut part = 0;
        let _ = ctx.run(RawInput::default(), |ctx| {
            CentralPanel::default().show(ctx, |ui| {
                assert!(profile_controls(ui, &mut value, 7, &mut part).is_none());
            });
        });
        assert_eq!(value, json!({}));
    }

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
