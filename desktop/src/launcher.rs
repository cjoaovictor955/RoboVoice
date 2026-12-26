#![windows_subsystem = "windows"]
mod checks;
mod cloud;
mod controls;
mod extras;
mod face;
mod lab;
mod panel;
mod photo;
mod sim;
mod voice;
use cloud::{CHAT, Config, TTS};
use controls::{GROUPS, fields};
use eframe::egui::*;
use face::{color, num, paint};
use lab::Lab;
use serde_json::{Value, json};
use std::{
    env, fs,
    path::PathBuf,
    sync::mpsc::{self, Receiver},
    time::{Duration, Instant},
};
const PROMPT: &str = "Responda em português brasileiro, em frases curtas, claras e adequadas ao público do CEP Bairro da Juventude de Criciúma.";
const GREEN: Color32 = Color32::from_rgb(72, 229, 197);
const CYAN: Color32 = Color32::from_rgb(113, 214, 255);
const SUB: Color32 = Color32::from_rgb(149, 174, 198);
const INK: Color32 = Color32::from_rgb(7, 14, 24);
const CARD: Color32 = Color32::from_rgb(15, 28, 44);
const PAGES: [&str; 9] = [
    "Estúdio",
    "Conversa",
    "Perfis",
    "Histórico",
    "Fonemas",
    "Personalizar",
    "Conexões",
    "Modo teste",
    "Apresentar",
];
const PRESETS: [(&str, &str, &str, f32, f32, &str); 6] = [
    ("AURA-7", "#00e5ff", "#08e8fc", 1.15, 1.05, "orb"),
    ("BOLT-X", "#f59e0b", "#fbbf24", 0.85, 0.95, "capsule"),
    ("NEO-9", "#ec4899", "#f43f5e", 1., 1.2, "digital"),
    ("ECHO-1", "#10b981", "#34d399", 0.95, 0.9, "minimal"),
    ("TITAN-V", "#ef4444", "#f87171", 0.65, 0.85, "anime"),
    ("PIXEL-BOT", "#a855f7", "#c084fc", 1.35, 1.15, "pixel"),
];
fn preset(base: &Value, index: usize) -> Value {
    let (name, a, b, pitch, rate, eye) = PRESETS[index];
    let mut v = base.clone();
    for (k, x) in [
        ("name", json!(name)),
        ("faceMode", json!("evolved")),
        ("faceShape", json!("soft-square")),
        ("profileEye", json!(a)),
        ("profileLip", json!(b)),
        ("pitch", json!(pitch)),
        ("speedRate", json!(rate)),
        ("eyeStyle", json!(eye)),
    ] {
        v[k] = x;
    }
    v
}
fn profile(saved: Value, defaults: &Value) -> Value {
    let mut clean = preset(defaults, 0);
    let Some(items) = saved.as_object() else {
        return clean;
    };
    for (key, value) in items {
        if defaults.get(key).is_some()
            && lab::config::valid("studio_configure", &json!({(key):value}))
        {
            clean[key] = value.clone();
        }
    }
    controls::restore_stage(&mut clean, &saved);
    for key in ["name", "profileEye", "profileLip", "fx"] {
        if let Some(s) = saved[key].as_str().filter(|s| s.chars().count() <= 60) {
            clean[key] = json!(s);
        }
    }
    for part in [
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
    ] {
        let source = &saved["parts"][part];
        if !source.is_object() {
            continue;
        }
        let target = &mut clean["parts"][part];
        for (field, min, max) in [
            ("x", -150., 150.),
            ("y", -120., 120.),
            ("size", 0.25, 1.75),
            ("angle", -45., 45.),
        ] {
            if let Some(x) = source[field].as_f64() {
                target[field] = json!(x.clamp(min, max));
            }
        }
        target["hidden"] = json!(source["hidden"] == true);
    }
    clean
}
#[test]
fn profile_coordinates_and_invalid_ranges() {
    let defaults = lab::config::defaults();
    let loaded = profile(
        json!({"pulseTime":0,"sectors":9999999,"iris":77,"parts":{"LeftEye":{"size":990},"Mouth":"broken"}}),
        &defaults,
    );
    assert_eq!(loaded["sectors"], 32);
    assert_eq!(loaded["pulseTime"], 1600);
    assert_eq!(loaded["iris"], 77);
    assert_eq!(loaded["parts"]["LeftEye"]["size"], 1.75);
    assert!(loaded["parts"]["Mouth"].is_null());
}

#[test]
fn scrolled_profiles_skip_hidden_faces_and_keep_actions() {
    let ctx = Context::default();
    let defaults = lab::config::defaults();
    let look = preset(&defaults, 0);
    let presets: [Value; PRESETS.len()] = std::array::from_fn(|i| preset(&defaults, i));
    let mut custom = vec![look.clone(); 10];
    custom[3]["name"] = json!("Salvo");
    let frame = |events| {
        let mut action = (None, None);
        let output = ctx.run(
            RawInput {
                screen_rect: Some(Rect::from_min_size(Pos2::ZERO, vec2(800., 240.))),
                events,
                ..Default::default()
            },
            |ctx| {
                CentralPanel::default().show(ctx, |ui| {
                    ScrollArea::vertical()
                        .vertical_scroll_offset(560.)
                        .show(ui, |ui| {
                            action = App::profile_grid(ui, &presets, &custom, &look, 0.);
                        });
                });
            },
        );
        (action, output.shapes)
    };
    let (_, shapes) = frame(vec![]);
    let click = |label: &str| {
        let pos = shapes
            .iter()
            .find_map(|s| match &s.shape {
                Shape::Text(t) if t.galley.text() == label => {
                    Some(t.visual_bounding_rect().center())
                }
                _ => None,
            })
            .expect("visible profile action");
        let button = |pressed| Event::PointerButton {
            pos,
            button: PointerButton::Primary,
            pressed,
            modifiers: Modifiers::NONE,
        };
        frame(vec![Event::PointerMoved(pos), button(true), button(false)]).0
    };
    assert_eq!(click("Salvo"), (Some(custom[3].clone()), None));
    assert_eq!(click("Excluir"), (None, Some(3)));
    assert!(shapes.iter().any(|s| matches!(s.shape, Shape::Circle(_))));
    assert!(
        shapes
            .iter()
            .all(|s| !matches!(s.shape, Shape::Circle(_)) || s.clip_rect.is_positive())
    );
}

fn dir() -> PathBuf {
    PathBuf::from(env::var_os("LOCALAPPDATA").expect("LOCALAPPDATA"))
        .join("RoboVoice")
        .join("Native")
}
fn read<T: serde::de::DeserializeOwned + Default>(name: &str) -> T {
    let file = dir().join(name);
    if file.metadata().is_ok_and(|m| m.len() < 4_000_000)
        && let Ok(b) = fs::read(file)
        && let Ok(v) = serde_json::from_slice(&b)
    {
        v
    } else {
        T::default()
    }
}
fn save(name: &str, v: &impl serde::Serialize) -> Result<(), String> {
    let temp = dir().join(format!("{}.tmp", rand::random::<u64>()));
    fs::create_dir_all(dir())
        .and_then(|_| fs::write(&temp, serde_json::to_vec_pretty(v)?))
        .and_then(|_| fs::rename(&temp, dir().join(name)))
        .map_err(|e| format!("Erro ao salvar {name} · {e}"))
}

fn panel() -> Frame {
    Frame::new()
        .inner_margin(18)
        .fill(CARD)
        .stroke(Stroke::new(1_f32, color("#22364a")))
        .corner_radius(14)
}
fn action(ui: &mut Ui, text: &str) -> bool {
    ui.add(
        Button::new(RichText::new(text).color(INK).strong())
            .fill(GREEN)
            .min_size(vec2(98., 38.)),
    )
    .clicked()
}
fn small(ui: &mut Ui, text: &str) {
    ui.label(RichText::new(text).color(SUB).size(13.));
}
enum Outcome {
    Captured(Vec<u8>),
    Saved(PathBuf),
    Spoken,
    Heard(String),
    Reply((String, Vec<(String, String)>)),
    Eleven(Vec<(String, String)>),
    Photo(ColorImage),
    List(Vec<String>, String),
    Sample(Vec<u8>),
}
type Job = Result<Outcome, String>;
struct App {
    extra: extras::Extras,
    lab: Lab,
    sim: sim::Sim,
    config: Config,
    start: Instant,
    page: usize,
    notice: String,
    mode: &'static str,
    look: Value,
    defaults: Value,
    presets: Option<[Value; PRESETS.len()]>,
    custom: Vec<Value>,
    history: Vec<String>,
    favorites: std::collections::BTreeSet<String>,
    favorites_only: bool,
    search: String,
    profile_name: String,
    before: Value,
    past: Vec<Value>,
    future: Vec<Value>,
    part: usize,
    group: usize,
    pose: &'static str,
    speech: String,
    input: String,
    chat: Vec<(String, String)>,
    automatic: bool,
    handsfree: bool,
    repeat: bool,
    say_reply: bool,
    voices: Vec<String>,
    worker: Option<Receiver<Job>>,
    discard: bool,
    sample: Vec<u8>,
    password: String,
    unlocked: Option<panel::Session>,
    allow_mcp: bool,
    next_try: Instant,
    failures: u32,
    tab: usize,
    labgroup: usize,
    tablet: Value,
    measure: String,
    frames: usize,
    store: u64,
    baseline: Value,
    qr: bool,
    phoneme: usize,
    qa: Option<checks::Check>,
    last_page: usize,
}
impl App {
    fn new(ctx: &Context) -> Self {
        let mut s = Style {
            visuals: Visuals::dark(),
            ..Default::default()
        };
        s.spacing.item_spacing = vec2(9., 9.);
        s.spacing.button_padding = vec2(13., 8.);
        s.spacing.interact_size.y = 32.;
        s.visuals.window_fill = CARD;
        s.visuals.panel_fill = INK;
        s.visuals.extreme_bg_color = color("#07111e");
        s.visuals.widgets.inactive.bg_fill = color("#1b3147");
        s.visuals.widgets.hovered.bg_fill = color("#244659");
        s.visuals.selection.bg_fill = color("#165659");
        s.visuals.selection.stroke.color = GREEN;
        s.visuals.override_text_color = Some(color("#e3effa"));
        s.text_styles
            .insert(TextStyle::Heading, FontId::proportional(22.));
        s.text_styles
            .insert(TextStyle::Body, FontId::proportional(15.));
        s.text_styles
            .insert(TextStyle::Button, FontId::proportional(14.));
        ctx.set_style(s);
        let lab = Lab::new();
        let defaults = lab.values.clone();
        let look = profile(read("perfil.json"), &defaults);
        let custom = read::<Vec<Value>>("perfis.json")
            .into_iter()
            .filter(Value::is_object)
            .take(50)
            .map(|v| profile(v, &defaults))
            .collect();
        let qa = checks::Check::start();
        let saved: Vec<String> = read("base.json");
        let mut app = Self {
            extra: extras::Extras {
                fx: look["fx"].as_str().unwrap_or("natural").into(),
                ..Default::default()
            },
            start: Instant::now(),
            page: if env::args().any(|x| x == "--tester") {
                7
            } else {
                0
            },
            last_page: 0,
            notice: "Pronto".into(),
            mode: "Repouso",
            defaults,
            presets: None,
            before: look.clone(),
            look,
            lab,
            sim: Default::default(),
            config: Config {
                voices: [
                    String::new(),
                    "autumn".into(),
                    "coral".into(),
                    String::new(),
                    "pt-BR-FranciscaNeural".into(),
                ],
                region: "brazilsouth".into(),
                demo: true,
                speed: 1.,
                model: CHAT[0].1.into(),
                system: PROMPT.into(),
                stt_model: "whisper-large-v3-turbo".into(),
                ..Default::default()
            },
            custom,
            history: read("historico.json"),
            favorites: read("favoritos.json"),
            favorites_only: false,
            search: String::new(),
            profile_name: String::new(),
            past: vec![],
            future: vec![],
            group: 0,
            part: 0,
            pose: "Repouso",
            speech: "Olá! Como posso ajudar?".into(),
            input: String::new(),
            chat: vec![],
            automatic: false,
            handsfree: false,
            repeat: false,
            say_reply: true,
            voices: vec![],
            worker: None,
            discard: false,
            sample: vec![],
            password: String::new(),
            unlocked: None,
            allow_mcp: false,
            next_try: Instant::now(),
            failures: 0,
            tab: 0,
            labgroup: 0,
            tablet: sim::preset(1),
            measure: "iris".into(),
            frames: 100,
            store: 64,
            baseline: Value::Null,
            qr: false,
            phoneme: 0,
            qa,
        };
        if saved.len() == 2 {
            app.config.system = saved[0].clone();
            app.config.knowledge = saved[1].clone();
        }
        app.run("Carregando vozes", || {
            voice::voices().map(|v| {
                Outcome::List(
                    v,
                    voice::recognition_mode().unwrap_or_else(|_| "Sem reconhecimento local".into()),
                )
            })
        });
        app
    }
    fn go(&mut self, page: usize, ctx: &Context) {
        if page == self.page {
            return;
        }
        if matches!(
            self.mode,
            "Ouvindo"
                | "Gravando"
                | "Transcrevendo"
                | "Pensando"
                | "Buscando e respondendo"
                | "Consultando vozes"
                | "Fotografando"
        ) || self.repeat
            || (self.page == 8 && self.mode == "Falando")
        {
            self.stop();
        }
        self.extra.send_photo = false;
        self.extra.photo_request = false;
        if page == 8 || self.page == 8 {
            ctx.send_viewport_cmd(ViewportCommand::Fullscreen(page == 8));
        }
        if self.page == 5 {
            self.look = self.before.clone();
        }
        if page == 5 {
            self.before = self.look.clone();
            self.past.clear();
            self.future.clear();
        }
        self.last_page = self.page;
        self.page = page;
    }
    fn notify(&mut self, r: Result<(), String>, ok: &str) {
        self.notice = r.err().unwrap_or_else(|| ok.to_string());
    }
    fn run(&mut self, mode: &'static str, job: impl FnOnce() -> Job + Send + 'static) {
        if self.worker.is_some() {
            return;
        }
        self.mode = mode;
        self.notice = mode.into();
        self.discard = false;
        let (tx, rx) = mpsc::channel();
        self.worker = Some(rx);
        std::thread::spawn(move || {
            let _ = tx.send(job());
        });
    }
    fn audio(&mut self, text: String, export: &str) {
        self.output(text, export, false);
    }
    fn output(&mut self, text: String, export: &str, reply: bool) {
        if self.worker.is_some() || text.trim().is_empty() {
            return;
        }
        let mut c = self.config.clone();
        let ext = export.to_owned();
        let fx = self.extra.fx.clone();
        self.extra.cancel = Default::default();
        let cancel = self.extra.cancel.clone();
        c.cancel = cancel.clone();
        if reply && c.demo {
            c.tts = 0;
        }
        c.speed = num(&self.look, "speedRate", 1.);
        let v = &self.look;
        let (speed, pitch, volume) = (
            ((num(v, "speedRate", 1.) - 1.) * 10.).round() as i32,
            ((num(v, "pitch", 1.) - 1.) * 10.).round() as i32,
            num(v, "volume", 70.) as u16,
        );
        if export.is_empty() {
            self.extra.pose_start = Some(Instant::now());
            let low = text.to_lowercase();
            self.extra.gesture = if low.contains("olá") || low.contains("bem-vind") {
                "aceno"
            } else if low.contains("obrigad") {
                "coração"
            } else if low.contains("ideia") {
                "ideia"
            } else if low.contains("ótim") || low.contains("cert") {
                "positivo"
            } else {
                ""
            }
            .into();
        }
        if self.page != 3 && !reply && export.is_empty() && self.history.first() != Some(&text) {
            self.history.retain(|s| s != &text);
            self.history.insert(0, text.clone());
            if self.history.len() > 100
                && let Some(index) = self
                    .history
                    .iter()
                    .rposition(|s| !self.favorites.contains(s))
            {
                self.history.remove(index);
            }
            if let Err(e) = save("historico.json", &self.history) {
                self.notice = e;
            }
        }
        self.run(
            if export.is_empty() {
                "Falando"
            } else {
                "Exportando"
            },
            move || {
                let voice = &c.voices[0];
                if !ext.is_empty() {
                    let folder = dir().join("Áudios");
                    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
                    let file = folder.join(format!(
                        "Fala-{}.{ext}",
                        std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .unwrap_or_default()
                            .as_millis()
                    ));
                    if c.tts == 0 {
                        voice::export_fx(&text, voice, speed, volume, pitch, &file, &fx)?;
                    } else {
                        let b = c.speech(&text)?;
                        if cancel.load(std::sync::atomic::Ordering::Acquire) {
                            return Err("Cancelado".into());
                        }
                        voice::export_scaled_fx(&b, &file, &fx, volume)?;
                    }
                    return Ok(Outcome::Saved(file));
                }
                if c.tts == 0 {
                    voice::speak_fx(&text, voice, speed, volume, pitch, &fx)?;
                } else {
                    let audio = c.speech(&text)?;
                    if !cancel.load(std::sync::atomic::Ordering::Acquire) {
                        voice::play_scaled_fx(&audio, &fx, volume)?;
                    }
                }
                Ok(Outcome::Spoken)
            },
        )
    }
    fn filters(&self, test: bool) -> [f32; 7] {
        let v = if test { &self.lab.values } else { &self.look };
        [
            "gainDb",
            "gateDb",
            "highpassHz",
            "lowpassHz",
            "limiterDb",
            "gateReductionDb",
            "voiceMarginDb",
        ]
        .map(|k| num(v, k, num(&self.defaults, k, 0.)))
    }
    fn listen(&mut self) {
        let filters = self.filters(false);
        let auto = self.automatic;
        let c = self.config.clone();
        self.repeat = self.handsfree;
        let [echo, noise, agc] = ["echoCancellation", "noiseSuppression", "autoGainControl"]
            .map(|k| self.look[k] == true);
        self.extra.cancel = Default::default();
        let cancel = self.extra.cancel.clone();
        self.run("Ouvindo", move || {
            if c.whisper && !c.demo {
                if c.keys[0].is_empty() {
                    return Err("Configure a chave Groq em Conexões.".into());
                }
                let audio = voice::record_fx(auto, &filters, echo, noise, agc)?;
                if cancel.load(std::sync::atomic::Ordering::Acquire) {
                    return Err("Cancelado".into());
                }
                Ok(Outcome::Captured(audio))
            } else {
                voice::listen_fx(auto, &filters, echo, noise, agc).map(Outcome::Heard)
            }
        });
    }
    fn ask(&mut self) {
        if self.worker.is_some() || self.input.trim().is_empty() {
            return;
        }
        let text = std::mem::take(&mut self.input);
        self.chat.push(("user".into(), text));
        if self.chat.len() > 60 {
            self.chat.drain(0..2);
        }
        if self.extra.camera
            && self.chat.last().is_some_and(|(_, msg)| {
                let q = msg.to_lowercase();
                q.contains("foto") && ["tir", "captur", "bat"].iter().any(|w| q.contains(w))
            })
        {
            self.extra.photo_request = true;
            self.repeat = false;
            return;
        }
        self.extra.cancel = Default::default();
        let mut c = self.config.clone();
        c.cancel = self.extra.cancel.clone();
        if !c.demo {
            c.picture = self.photo_url();
        }
        self.extra.send_photo = false;
        let history = self.chat.clone();
        self.extra.sources.clear();
        self.run(
            if c.search && !c.demo {
                "Buscando e respondendo"
            } else {
                "Pensando"
            },
            move || c.reply_with_sources(&history).map(Outcome::Reply),
        );
    }
    fn poll(&mut self) {
        let Some(rx) = &self.worker else { return };
        let result = match rx.try_recv() {
            Err(mpsc::TryRecvError::Empty) => return,
            Err(_) => Err("O serviço foi interrompido.".into()),
            Ok(x) => x,
        };
        self.worker = None;
        self.mode = "Repouso";
        self.notice = "Pronto".into();
        if self.discard {
            return;
        }
        match result {
            Ok(Outcome::Photo(im)) => self.extra.pending = Some(im),
            Ok(Outcome::List(v, m)) => {
                self.voices = v;
                self.extra.recognizer = m;
            }
            Ok(Outcome::Captured(audio)) => {
                let mut c = self.config.clone();
                c.cancel = self.extra.cancel.clone();
                c.language = self.look["language"].as_str().unwrap_or("pt-BR").into();
                self.run("Transcrevendo", move || {
                    c.transcribe(audio).map(Outcome::Heard)
                });
            }
            Ok(Outcome::Heard(t)) => {
                self.input = t;
                self.ask();
            }
            Ok(Outcome::Eleven(voices)) => self.extra.eleven = voices,
            Ok(Outcome::Reply((t, sources))) => {
                self.extra.sources = sources;
                self.chat.push(("assistant".into(), t.clone()));
                if self.extra.autosave {
                    self.notify(save("conversa.json", &self.chat), "Conversa salva");
                }
                if self.say_reply {
                    self.output(t, "", true);
                } else if self.repeat {
                    self.listen();
                }
            }
            Ok(Outcome::Spoken) => {
                if self.repeat && self.handsfree {
                    self.listen();
                }
            }
            Ok(Outcome::Saved(p)) => {
                self.notice = format!(
                    "Salvo em RoboVoice / Native / Áudios / {}",
                    p.file_name().unwrap_or_default().to_string_lossy()
                )
            }
            Ok(Outcome::Sample(w)) => {
                self.notice = format!("Amostra local · {} bytes", w.len());
                self.sample = w;
            }
            Err(e) => {
                self.notice = e;
                self.repeat = false;
            }
        }
    }
    fn reset_chat(&mut self) {
        if self.worker.is_some() && self.mode != "Carregando vozes" {
            self.stop();
        }
        self.chat.clear();
        self.extra.sources.clear();
        self.input.clear();
        self.repeat = false;
        self.extra.send_photo = false;
        self.extra.photo_request = false;
        self.extra.pending = None;
        self.extra.photo = None;
        self.extra.png.clear();
    }
    fn stop(&mut self) {
        self.extra
            .cancel
            .store(true, std::sync::atomic::Ordering::Release);
        self.repeat = false;
        self.discard = true;
        voice::cancel();
        self.notice = "Interrompendo…".into();
    }
    fn mic(&mut self, ui: &mut Ui) {
        match self.mode {
            "Repouso" => {
                if action(ui, "Ouvir") {
                    self.listen();
                }
            }
            "Ouvindo" | "Gravando" => {
                if action(
                    ui,
                    if self.mode == "Gravando" {
                        "Finalizar"
                    } else {
                        "Parar e enviar"
                    },
                ) {
                    voice::stop();
                }
                ui.add(ProgressBar::new(voice::level().clamp(0., 1.)).desired_width(78.));
                if self.mode == "Ouvindo"
                    && self.look["interim"] == true
                    && (!self.config.whisper || self.config.demo)
                {
                    let text = voice::interim();
                    if !text.is_empty() {
                        small(ui, &text);
                    }
                }
            }
            _ => {
                ui.label(self.mode);
            }
        }
        if self.worker.is_some() && ui.button("Cancelar").clicked() {
            self.stop();
        }
    }
    fn preview(&self, ui: &mut Ui, h: f32, v: &Value, mode: &str) {
        let (r, _) = ui.allocate_exact_size(vec2(ui.available_width(), h.max(80.)), Sense::hover());
        let renderer = if std::ptr::eq(v, &self.look) && self.mode == mode {
            face::paint_live
        } else {
            paint
        };
        renderer(ui, r, v, self.start.elapsed().as_secs_f32(), mode, "");
        if mode == "Falando" {
            self.gesture(ui, r);
        }
    }
    fn studio(&mut self, ui: &mut Ui, ctx: &Context) {
        ui.columns(2,|cols|{
 panel().show(&mut cols[0],|ui|{
 ui.horizontal(|ui|{ui.heading("Rosto do robô");ui.colored_label(GREEN,self.mode);});
 self.preview(ui,ui.available_width()*0.65,&self.look,self.mode);
 ui.horizontal_wrapped(|ui|{if action(ui,"Apresentar"){self.go(8,ctx);}
 if ui.button("Personalizar").clicked(){self.go(5,ctx);}
 self.mic(ui);});
 small(ui,"Toque em Ouvir para começar. Toque de novo para enviar a fala.");
 });
 panel().show(&mut cols[1],|ui|{
 ui.heading("Estúdio de voz");small(ui,"Roteiro");
 ui.add(TextEdit::multiline(&mut self.speech).desired_width(f32::INFINITY).desired_rows(5).char_limit(6000));
 ui.horizontal_wrapped(|ui|{
 if self.worker.is_none(){if action(ui,"Sintetizar e falar"){self.audio(self.speech.clone(),"");}
 for format in ["wav","mp3"]{if ui.button(format!("Exportar {}",format.to_uppercase())).clicked(){self.audio(self.speech.clone(),format);}}}
 else if ui.button("Interromper").clicked(){self.stop();}
 });
 ui.horizontal_wrapped(|ui|{
 if ui.button("Copiar").clicked(){ctx.copy_text(self.speech.clone())}
 if ui.button("Limpar").clicked(){self.speech.clear();}
 ComboBox::from_id_salt("frases").selected_text("Frases de exemplo").show_ui(ui,|ui|{
 for msg in ["Olá! Como posso ajudar?","Bem-vindo ao CEP Bairro da Juventude.","Pode repetir, por favor?","Obrigado pela visita!"]{if ui.button(msg).clicked(){self.speech=msg.into();ui.close();}}
 });
 });
 ui.separator();
 self.voice_choice(ui);self.effect(ui);
 fields(ui,&mut self.look,7);
 small(ui,"O idioma é usado pelo Whisper. O reconhecimento local usa português do Brasil. A prévia parcial depende do reconhecedor do Windows.");
 if self.config.tts!=0{small(ui,"Síntese online pode gerar cobrança. Tom disponível apenas na voz do Windows.");}
 if ui.button("Salvar ajustes").clicked(){self.notify(save("perfil.json",&self.look),"Ajustes salvos");}
 });
 });
    }
    fn voice_choice(&mut self, ui: &mut Ui) {
        ui.horizontal_wrapped(|ui| {
            ComboBox::from_id_salt("motor")
                .selected_text(TTS[self.config.tts])
                .show_ui(ui, |ui| {
                    for (i, label) in TTS.iter().enumerate() {
                        ui.selectable_value(&mut self.config.tts, i, *label);
                    }
                });
            let voice = &mut self.config.voices[self.config.tts];
            if self.config.tts == 0 {
                ComboBox::from_id_salt("voz")
                    .selected_text(if voice.is_empty() {
                        "Voz padrão"
                    } else {
                        voice.as_str()
                    })
                    .show_ui(ui, |ui| {
                        ui.selectable_value(voice, String::new(), "Voz padrão");
                        for name in &self.voices {
                            ui.selectable_value(voice, name.clone(), name);
                        }
                    });
            } else {
                ui.label("Voz / ID");
                ui.text_edit_singleline(voice);
                if self.config.tts == 3 && !self.extra.eleven.is_empty() {
                    ComboBox::from_id_salt("catalogo")
                        .selected_text(
                            self.extra
                                .eleven
                                .iter()
                                .find(|(id, _)| id == voice)
                                .map_or("Vozes da conta", |(_, name)| name.as_str()),
                        )
                        .show_ui(ui, |ui| {
                            for (id, name) in &self.extra.eleven {
                                ui.selectable_value(voice, id.clone(), name);
                            }
                        });
                }
                if self.config.tts == 3
                    && self.worker.is_none()
                    && ui.button("Consultar vozes").clicked()
                {
                    let mut c = self.config.clone();
                    self.extra.cancel = Default::default();
                    c.cancel = self.extra.cancel.clone();
                    self.run("Consultando vozes", move || {
                        c.eleven_voices().map(Outcome::Eleven)
                    });
                }
            }
        });
    }
    fn conversation(&mut self, ui: &mut Ui) {
        ui.heading("Conversa");
        if self.config.demo {
            ui.colored_label(GREEN, "Demonstração local · Configure a IA em Conexões");
        } else {
            small(
                ui,
                &format!("{}   /   {}", CHAT[self.config.chat].0, self.config.model),
            );
        }
        panel().show(ui,|ui|{
 ScrollArea::vertical().id_salt("log").max_height(265.).stick_to_bottom(true).show(ui,|ui|{
 ui.set_min_size(vec2(ui.available_width(),120.));
 if self.chat.is_empty(){small(ui,if self.extra.autosave{"A conversa será salva neste computador."}else{"O histórico desta conversa fica na sessão."});}
 for (role,msg) in &self.chat{ui.colored_label(if role=="user"{CYAN}else{GREEN},if role=="user"{"Você"}else{"RoboVoice"});ui.label(msg);}});
 if !self.extra.sources.is_empty(){
    ui.collapsing(format!("Fontes da busca ({})", self.extra.sources.len()),|ui|{
       for (title,url) in &self.extra.sources{
           ui.horizontal_wrapped(|ui|{ui.label(title);if ui.button("Copiar link").clicked(){ui.ctx().copy_text(url.clone());}});
           small(ui,url);
       }
    });
 }
 let r=ui.add(TextEdit::singleline(&mut self.input).desired_width(f32::INFINITY).char_limit(4000).hint_text("Escreva uma mensagem…"));
 let enter=r.lost_focus()&&ui.input(|i|i.key_pressed(Key::Enter));
 ui.horizontal_wrapped(|ui|{
 if action(ui,"Enviar")||enter{self.ask();}
 self.mic(ui);
 if ui.button("Limpar conversa").clicked(){self.reset_chat();}
 if ui.button("Apagar conversa salva").clicked(){self.notify(save("conversa.json",&Vec::<String>::new()),"Conversa salva removida");}
 });
 ui.horizontal_wrapped(|ui|{ui.checkbox(&mut self.automatic,"Parar no silêncio");ui.checkbox(&mut self.handsfree,"Retomar escuta após resposta");ui.checkbox(&mut self.say_reply,"Ler resposta");});
 if !self.handsfree{self.repeat=false;}
 self.photo_ui(ui);small(ui,&self.extra.recognizer);
 small(ui,if self.config.whisper&&!self.config.demo{"Ao concluir a gravação, o áudio vai para a Groq. Cancele antes de enviar para descartar."}else{"Reconhecimento local do Windows. Sem ditado livre instalado, a escuta fica restrita a frases do CEP."});
 });
    }
    fn connections(&mut self, ui: &mut Ui) {
        ui.columns(2,|cols|{
 panel().show(&mut cols[0],|ui|{
 ui.heading("Conexões");small(ui,"Até 8 chaves por serviço separadas por espaços, só nesta sessão. A conversa, a busca e as vozes online usam os provedores selecionados e podem gerar cobrança.");
 for (i,k) in cloud::KEYS.iter().enumerate(){ui.label(*k);ui.add(TextEdit::singleline(&mut self.config.keys[i]).password(true).desired_width(f32::INFINITY).hint_text("Chave pessoal")); }
 if ui.button("Esquecer chaves").clicked(){if self.worker.is_some() && self.mode!="Carregando vozes"{self.stop();}self.extra.eleven.clear();self.config.keys=Default::default();}
 });
 panel().show(&mut cols[1],|ui|{
 ui.heading("Modelo e voz");
 ui.horizontal_wrapped(|ui|{for (i,(name,model,_)) in CHAT.iter().enumerate(){if ui.selectable_value(&mut self.config.chat,i,*name).changed(){self.config.model=(*model).into();}}});
 ui.label("Modelo");ui.text_edit_singleline(&mut self.config.model);
 ui.label("Instruções do assistente");ui.add(TextEdit::multiline(&mut self.config.system).desired_rows(4).desired_width(f32::INFINITY));
 ui.checkbox(&mut self.config.search,"Buscar na web com Brave antes de responder");
 ui.checkbox(&mut self.config.whisper,"Transcrever microfone com Groq Whisper");
 if self.config.whisper{ui.text_edit_singleline(&mut self.config.stt_model);}
 self.voice_choice(ui);
 ui.separator();
 if self.config.tts==4{ui.label("Região Azure");ui.text_edit_singleline(&mut self.config.region);}self.extra_config(ui);
 if ui.button("QR Code do site").clicked(){self.qr = !self.qr;}
 if self.qr{qr(ui);}
 });
 });
    }
    fn profile_grid(
        ui: &mut Ui,
        presets: &[Value],
        custom: &[Value],
        look: &Value,
        t: f32,
    ) -> (Option<Value>, Option<usize>) {
        let mut load = None;
        let mut remove = None;
        let mut profiles = presets.iter().chain(custom).enumerate();
        for _ in (0..presets.len() + custom.len()).step_by(3) {
            ui.columns(3, |c| {
                for (ui, (ix, v)) in c.iter_mut().zip(&mut profiles) {
                    panel().show(ui, |ui| {
                        let (rect, _) = ui
                            .allocate_exact_size(vec2(ui.available_width(), 120.), Sense::hover());
                        paint(ui, rect, v, t, "Repouso", "");
                        ui.horizontal_wrapped(|ui| {
                            if ui
                                .selectable_label(
                                    look["name"] == v["name"],
                                    v["name"].as_str().unwrap_or("Perfil"),
                                )
                                .clicked()
                            {
                                load = Some(v.clone());
                            }
                            if ix >= presets.len() && ui.button("Excluir").clicked() {
                                remove = Some(ix - presets.len());
                            }
                        });
                    });
                }
            });
        }
        (load, remove)
    }
    fn profiles(&mut self, ui: &mut Ui) {
        ui.heading("Perfis");
        small(ui, "Escolha um perfil para o Estúdio e a apresentação.");
        // Built-in profiles depend only on the fixed defaults, never on editor changes.
        let presets = self
            .presets
            .get_or_insert_with(|| std::array::from_fn(|i| preset(&self.defaults, i)));
        let (load, remove) = Self::profile_grid(
            ui,
            presets,
            &self.custom,
            &self.look,
            self.start.elapsed().as_secs_f32(),
        );
        if let Some(i) = remove {
            self.custom.remove(i);
            self.notify(save("perfis.json", &self.custom), "Perfil removido");
        }
        if let Some(v) = load {
            self.extra.fx = v["fx"].as_str().unwrap_or("natural").into();
            self.look = v;
            self.notify(save("perfil.json", &self.look), "Perfil aplicado");
        }
        ui.horizontal_wrapped(|ui| {
            ui.add(
                TextEdit::singleline(&mut self.profile_name)
                    .hint_text("Nome do perfil")
                    .char_limit(60),
            );
            if ui
                .add_enabled(
                    self.custom.len() < 50 && !self.profile_name.trim().is_empty(),
                    Button::new("Criar com ajustes atuais"),
                )
                .clicked()
            {
                let mut v = self.look.clone();
                v["name"] = json!(self.profile_name);
                self.custom.push(v);
                self.profile_name.clear();
                self.notify(save("perfis.json", &self.custom), "Perfil criado");
            }
        });
    }
    fn history(&mut self, ui: &mut Ui, ctx: &Context) {
        ui.heading("Histórico de falas");
        ui.checkbox(&mut self.favorites_only, "Só favoritos");
        ui.add(
            TextEdit::singleline(&mut self.search)
                .hint_text("Pesquisar no histórico")
                .desired_width(380.),
        );
        if self.history.is_empty() {
            small(ui, "Nenhuma fala registrada.");
        }
        let mut remove = None;
        let q = self.search.to_lowercase();
        for i in 0..self.history.len() {
            let msg = self.history[i].clone();
            let favorite = self.favorites.contains(&msg);
            if (self.favorites_only && !favorite)
                || (!q.is_empty() && !msg.to_lowercase().contains(&q))
            {
                continue;
            }
            panel().show(ui, |ui| {
                ui.label(&msg);
                ui.horizontal_wrapped(|ui| {
                    if ui
                        .button(if self.config.tts == 0 {
                            "Repetir"
                        } else {
                            "Sintetizar online novamente"
                        })
                        .clicked()
                    {
                        self.output(msg.clone(), "", false);
                        return;
                    }
                    if ui
                        .button(if favorite {
                            "Desfavoritar"
                        } else {
                            "Favoritar"
                        })
                        .clicked()
                    {
                        if favorite {
                            self.favorites.remove(&msg);
                        } else {
                            self.favorites.insert(msg.clone());
                        }
                        self.notify(
                            save("favoritos.json", &self.favorites),
                            "Favoritos atualizados",
                        );
                    }
                    if ui.button("Editar").clicked() {
                        self.speech = msg.clone();
                        self.go(0, ctx);
                    }
                    if ui.button("Copiar").clicked() {
                        ctx.copy_text(msg.clone());
                    }
                    if ui.button("Excluir").clicked() {
                        remove = Some(i);
                    }
                });
            });
        }
        if let Some(i) = remove {
            let item = self.history.remove(i);
            if self.favorites.remove(&item)
                && let Err(e) = save("favoritos.json", &self.favorites)
            {
                self.notice = e;
                return;
            }
            self.notify(save("historico.json", &self.history), "Fala removida");
        }
    }
    fn phonemes(&mut self, ui: &mut Ui) {
        ui.heading("Laboratório de fonemas");
        let choices = [
            ("Repouso", 0, 105, 0),
            ("AA", 115, 100, 8),
            ("EE", 36, 128, 10),
            ("OO", 106, 55, 1),
            ("FV", 20, 88, 0),
            ("TH / SZ", 12, 92, 0),
            ("MBP", 0, 68, 0),
            ("Sorriso", 25, 134, 24),
            ("Surpresa", 150, 55, -3),
        ];
        ui.horizontal_wrapped(|ui| {
            for (i, (k, ..)) in choices.iter().enumerate() {
                ui.selectable_value(&mut self.phoneme, i, *k);
            }
        });
        let (k, j, w, s) = choices[self.phoneme];
        let mut v = self.look.clone();
        v["jaw"] = json!(j);
        v["lipWidth"] = json!(w);
        v["smile"] = json!(s);
        v["gestureMode"] = json!("contextual");
        self.preview(ui, 375., &v, "Falando");
        ui.label(format!("{k}    ·    Abertura {j}%    ·    Largura {w}%"));
    }
    fn editor(&mut self, ui: &mut Ui, ctx: &Context) {
        ui.horizontal_wrapped(|ui| {
            ui.heading("Ajuste avançado");
            if ui
                .add_enabled(!self.past.is_empty(), Button::new("Desfazer"))
                .clicked()
            {
                self.future.push(self.look.clone());
                self.look = self.past.pop().unwrap();
            }
            if ui
                .add_enabled(!self.future.is_empty(), Button::new("Refazer"))
                .clicked()
            {
                self.past.push(self.look.clone());
                self.look = self.future.pop().unwrap();
            }
            if action(ui, "Aplicar") {
                match save("perfil.json", &self.look) {
                    Ok(()) => {
                        self.before = self.look.clone();
                        self.extra.fx = self.look["fx"].as_str().unwrap_or("natural").into();
                        self.notice = "Aparência aplicada".into();
                        self.go(0, ctx);
                    }
                    Err(e) => self.notice = e,
                }
            }
            if ui.button("Restaurar padrão").clicked() {
                self.past.push(self.look.clone());
                self.look = preset(&self.defaults, 0);
                self.future.clear();
            }
            if ui.button("Cancelar").clicked() {
                self.go(0, ctx);
            }
        });
        ui.columns(2, |cols| {
            panel().show(&mut cols[0], |ui| {
                let compare = ui
                    .button("Segure para comparar")
                    .is_pointer_button_down_on();
                self.edit_preview(ui, compare);
                small(
                    ui,
                    "Arraste uma parte do rosto. Use a roda para ajustar o tamanho.",
                );
                ui.horizontal_wrapped(|ui| {
                    for m in ["Repouso", "Ouvindo", "Pensando", "Falando"] {
                        ui.selectable_value(&mut self.pose, m, m);
                    }
                });
            });
            panel().show(&mut cols[1], |ui| {
                ui.horizontal_wrapped(|ui| {
                    for (i, (k, _)) in GROUPS.iter().take(7).enumerate() {
                        ui.selectable_value(&mut self.group, i, *k);
                    }
                    ui.selectable_value(&mut self.group, 7, "Posição");
                });
                ui.separator();
                let old = self.look.clone();
                if self.group == 7 {
                    controls::position(ui, &mut self.look, &mut self.part);
                } else {
                    fields(ui, &mut self.look, self.group);
                }
                if self.look != old {
                    if self.past.len() >= 100 {
                        self.past.remove(0);
                    }
                    self.past.push(old);
                    self.future.clear();
                }
            });
        });
    }
    fn presentation(&mut self, ui: &mut Ui, ctx: &Context) {
        let r = ui.max_rect();
        face::paint_live(
            ui,
            r,
            &self.look,
            self.start.elapsed().as_secs_f32(),
            self.mode,
            "",
        );
        self.gesture(ui, r);
        if let Some(photo) = &self.extra.photo {
            ui.add(Image::from_texture(photo).max_size(vec2(290., 175.)));
            if ui.button("Fechar foto").clicked() {
                self.extra.photo = None;
                self.extra.png.clear();
                self.extra.send_photo = false;
            }
        }
        let show = ui.input(|i| i.pointer.delta().length_sq() > 0. || i.pointer.any_pressed());
        if show || ui.input(|i| i.pointer.hover_pos().is_some_and(|p| p.y < 80.)) {
            ui.horizontal(|ui| {
                if ui.button("Sair    Esc").clicked() {
                    self.go(
                        if self.last_page == 8 {
                            0
                        } else {
                            self.last_page
                        },
                        ctx,
                    );
                }
                if ui.button("Editar rosto").clicked() {
                    self.go(5, ctx);
                }
            });
        }
        ui.with_layout(Layout::bottom_up(Align::Center), |ui| {
            ui.add_space(12.);
            if self.mode == "Repouso"
                && self.notice != "Pronto"
                && !self.notice.contains(std::path::MAIN_SEPARATOR)
            {
                small(ui, &self.notice);
            }
            ui.horizontal(|ui| {
                ui.add_space((r.width() * 0.5 - 140.).max(0.));
                self.mic(ui);
                ui.checkbox(&mut self.automatic, "Automático");
            });
        });
    }
}
fn qr(ui: &mut Ui) {
    if let Ok(q) = qrcode::QrCode::new("https://cjoaovictor955.github.io/RoboVoice/") {
        let w = q.width();
        let size = 4.;
        let (r, _) = ui.allocate_exact_size(Vec2::splat((w + 8) as f32 * size), Sense::hover());
        ui.painter().rect_filled(r, 0., Color32::WHITE);
        for y in 0..w {
            for x in 0..w {
                if q[(x, y)] == qrcode::Color::Dark {
                    ui.painter().rect_filled(
                        Rect::from_min_size(
                            r.min + vec2((x + 4) as f32, (y + 4) as f32) * size,
                            Vec2::splat(size),
                        ),
                        0.,
                        Color32::BLACK,
                    );
                }
            }
        }
    }
}
impl eframe::App for App {
    fn update(&mut self, ctx: &Context, _frame: &mut eframe::Frame) {
        let start = Instant::now();
        self.poll();
        self.encode_photo(ctx);
        if self.unlocked.as_mut().is_some_and(|session| {
            if session.revoked(start) {
                return true;
            }
            // Só a interação no painel renova a sessão. Consultas MCP não contam.
            let panel_input = self.page == 7
                && ctx.input(|input| {
                    input.focused
                        && input.events.iter().any(|event| {
                            matches!(
                                event,
                                Event::PointerButton { pressed: true, .. }
                                    | Event::Key { pressed: true, .. }
                            )
                        })
                });
            session.expired(start, panel_input)
        }) {
            self.lock();
        }
        if self.unlocked.is_some() {
            self.lab.tick();
        }
        self.sim.setup(&mut self.lab);
        if let Some(mut check) = self.qa.take() {
            check.step(self, ctx);
            self.qa = Some(check);
        }
        if ctx.input(|i| i.key_pressed(Key::Escape)) {
            if self.page == 8 {
                self.go(0, ctx);
            } else if self.worker.is_some() {
                self.stop();
            }
        }
        let render = self.lab.render.is_some();
        if self.page != 8 && !render {
            TopBottomPanel::top("navigation")
                .frame(Frame::new().fill(CARD).inner_margin(14))
                .show(ctx, |ui| {
                    ui.horizontal_wrapped(|ui| {
                        ui.label(RichText::new("RoboVoice").size(20.).color(GREEN).strong());
                        ui.add_space(12.);
                        for (i, page) in PAGES.iter().enumerate() {
                            if ui.selectable_label(self.page == i, *page).clicked() {
                                self.go(i, ctx);
                            }
                        }
                    });
                });
            TopBottomPanel::bottom("status")
                .frame(Frame::new().fill(CARD).inner_margin(10))
                .show(ctx, |ui| {
                    ui.horizontal_wrapped(|ui| {
                        ui.colored_label(GREEN, "●");
                        ui.strong(self.look["name"].as_str().unwrap_or("RoboVoice"));
                        small(ui, &self.notice);
                        if self.lab.mcp_enabled() {
                            ui.colored_label(GREEN, "MCP ativo");
                        }
                        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                            small(
                                ui,
                                concat!(
                                    "CEP Bairro da Juventude   /   ",
                                    env!("CARGO_PKG_VERSION")
                                ),
                            );
                        });
                    });
                });
        }
        CentralPanel::default()
            .frame(
                Frame::new()
                    .fill(if self.page == 8 { Color32::BLACK } else { INK })
                    .inner_margin(if self.page == 8 { 0 } else { 18 }),
            )
            .show(ctx, |ui| {
                if render {
                    self.sim
                        .draw(ui, &mut self.lab, self.start.elapsed().as_secs_f32());
                    return;
                }
                if self.page == 8 {
                    self.presentation(ui, ctx);
                    return;
                }
                ScrollArea::vertical()
                    .id_salt(("content", self.page, self.tab))
                    .auto_shrink([false, false])
                    .show(ui, |ui| match self.page {
                        0 => self.studio(ui, ctx),
                        1 => self.conversation(ui),
                        2 => self.profiles(ui),
                        3 => self.history(ui, ctx),
                        4 => self.phonemes(ui),
                        5 => self.editor(ui, ctx),
                        6 => self.connections(ui),
                        7 => self.tester(ui),
                        _ => (),
                    });
            });
        if self.lab.tablet.is_some() {
            self.sim.delay(&mut self.lab, start);
        }
        if render
            || self.qa.as_ref().is_some_and(|x| !x.ready)
            || self.lab.busy()
            || (self.page == 7 && self.unlocked.is_some() && self.tab == 0)
            || self.mode == "Falando"
            || self.mode == "Ouvindo"
        {
            ctx.request_repaint();
        } else {
            let ms = if matches!(self.page, 0 | 4 | 5 | 8)
                || self.page == 7 && matches!(self.tab, 4 | 5)
            {
                16
            } else if self.lab.mcp_enabled() || self.worker.is_some() {
                45
            } else {
                250
            };
            ctx.request_repaint_after(Duration::from_millis(ms));
        }
    }
}
impl Drop for App {
    fn drop(&mut self) {
        voice::cancel();
        self.lab.disable_mcp();
    }
}
fn main() {
    let icon =
        eframe::icon_data::from_png_bytes(include_bytes!("../../public/robovoice-icon-192.png"))
            .expect("O ícone incorporado ao RoboVoice deve ser um PNG válido");
    let opts = eframe::NativeOptions {
        viewport: ViewportBuilder::default()
            .with_title("RoboVoice Studio 5 · Experimental")
            .with_icon(icon)
            .with_inner_size([1260., 780.])
            .with_min_inner_size([830., 540.]),
        ..Default::default()
    };
    if let Err(e) = eframe::run_native(
        "RoboVoice Studio 5",
        opts,
        Box::new(|cc| Ok(Box::new(App::new(&cc.egui_ctx)))),
    ) {
        let msg =
            format!("Falha ao iniciar a janela do RoboVoice. Verifique o driver gráfico.\n{e}\0")
                .encode_utf16()
                .collect::<Vec<_>>();
        // The message is UTF-16 and remains valid until the dialog closes.
        unsafe {
            windows_sys::Win32::UI::WindowsAndMessaging::MessageBoxW(
                std::ptr::null_mut(),
                msg.as_ptr(),
                std::ptr::null(),
                16,
            );
        }
        std::process::exit(1)
    }
}
