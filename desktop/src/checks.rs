// Local opt-in integration run. It only uses a new isolated profile and the normal password check.
use super::*;
pub struct Check {
    step: usize,
    pub ready: bool,
    pending: bool,
    started: Instant,
}
impl Check {
    pub fn start() -> Option<Self> {
        if !env::args().any(|x| x == "--verify") {
            return None;
        }
        if !dir().parent()?.join("qa.marker").exists() || dir().exists() {
            std::process::exit(2);
        }
        fs::create_dir_all(dir()).ok()?;
        Some(Self {
            step: 0,
            ready: false,
            pending: false,
            started: Instant::now(),
        })
    }
    fn fail(msg: &str) -> ! {
        let _ = fs::write(dir().join("erro.txt"), msg);
        std::process::exit(3)
    }
    pub fn step(&mut self, a: &mut App, ctx: &Context) {
        if self.started.elapsed() > Duration::from_secs(600) {
            Self::fail("Tempo esgotado");
        }
        if self.ready {
            if dir().join("encerrar").is_file() {
                a.lock();
                ctx.send_viewport_cmd(ViewportCommand::Close);
            }
            return;
        }
        if self.pending {
            let pic = ctx.input(|i| {
                i.events.iter().find_map(|e| {
                    if let Event::Screenshot { image, .. } = e {
                        Some(image.clone())
                    } else {
                        None
                    }
                })
            });
            if let Some(image) = pic {
                let f =
                    fs::File::create_new(dir().join(format!("tela-{:02}.png", self.step))).unwrap();
                let mut png = png::Encoder::new(
                    std::io::BufWriter::new(f),
                    image.width() as u32,
                    image.height() as u32,
                );
                png.set_color(png::ColorType::Rgba);
                png.set_depth(png::BitDepth::Eight);
                let mut w = png.write_header().unwrap();
                let bytes: Vec<_> = image.pixels.iter().flat_map(|p| p.to_array()).collect();
                w.write_image_data(&bytes).unwrap();
                w.finish().unwrap();
                self.pending = false;
                self.step += 1;
            }
            return;
        }
        if a.worker.is_some() {
            return;
        }
        match self.step {
            0 => {
                if a.custom.is_some() || a.history.is_some() {
                    Self::fail("Perfis e histórico foram abertos durante a inicialização.");
                }
                if a.voices.is_empty() {
                    Self::fail(&a.notice);
                }
                a.page = 7;
                a.password = "invalid-test".into();
                a.login();
                if a.unlocked.is_some() {
                    Self::fail("Aceitou senha incorreta");
                }
            }
            1 => {
                if a.next_try > Instant::now() {
                    return;
                }
                a.password = env::var("RV_TEST_PASSWORD").unwrap_or_default();
                a.login();
                if a.unlocked.is_none() || a.lab.mcp_enabled() {
                    Self::fail("Login ou estado inicial MCP inválido.");
                }
                a.page = 0;
                a.audio("Verificação de voz do RoboVoice".into(), "wav");
            }
            2 => {
                a.audio("Verificação de voz do RoboVoice".into(), "mp3");
                a.page = 1;
            }
            3 => {
                let files = fs::read_dir(dir().join("Áudios"))
                    .unwrap()
                    .flatten()
                    .filter(|f| f.metadata().is_ok_and(|m| m.len() > 100))
                    .count();
                if files != 2 {
                    Self::fail(&a.notice);
                }
                a.page = 2;
            }
            4 => {
                if a.custom.is_none() || a.history.is_some() {
                    Self::fail("Leitura fora da tela de Perfis.");
                }
                a.history
                    .get_or_insert_with(history::Archive::load)
                    .remember("Verificação da busca");
                a.page = 3;
            }
            5 => {
                a.page = 4;
                a.phoneme = 1;
            }
            6..=13 => {
                a.page = 5;
                a.group = self.step - 6;
            }
            14 => {
                a.page = 6;
                a.qr = true;
            }
            15..=21 => {
                a.page = 7;
                a.tab = self.step - 15;
            }
            22 => {
                a.go(8, ctx);
                if a.notice != "Pronto" {
                    Self::fail("Aviso privado do operador visível na apresentação.");
                }
            }
            23 => {
                a.go(1, ctx);
                a.say_reply = false;
                a.input = "Quem é você?".into();
                a.ask();
            }
            24 => {
                if !a
                    .chat
                    .last()
                    .is_some_and(|(who, msg)| who == "assistant" && msg.contains("RoboVoice"))
                {
                    Self::fail("Resposta de demonstração inválida");
                }
                a.go(5, ctx);
                let before = a.look.clone();
                a.look["iris"] = json!(77);
                a.go(0, ctx);
                if a.look != before {
                    Self::fail("Ajuste não aplicado foi mantido");
                }
                if dir().join("conversa.json").exists() || dir().join("historico.json").exists() {
                    Self::fail("Histórico indevido");
                }
                a.extra.send_photo = true;
                a.reset_chat();
                if !a.chat.is_empty() || a.extra.send_photo {
                    Self::fail("O turno não foi descartado");
                }
            }
            25..=30 => {
                a.page = 5;
                a.group = 6;
                a.look["presentation"] = json!("complete");
                a.look["faceShape"] = json!(
                    ["soft-square", "oval", "round", "wide", "android", "shield"][self.step - 25]
                );
                if profile(a.look.clone(), &a.defaults)["faceShape"] != a.look["faceShape"] {
                    Self::fail("Formato não restaurado");
                }
            }
            31 => {
                a.look["faceMode"] = json!("legacy");
                if profile(a.look.clone(), &a.defaults)["faceMode"] != "legacy" {
                    Self::fail("Modo anterior não restaurado");
                }
            }
            32 => {
                a.go(0, ctx);
                a.config.tts = 3;
                a.output("Voz sem credenciais".into(), "wav", false);
            }
            33 => {
                if !a.notice.contains("chave") {
                    Self::fail("Síntese online sem credenciais deveria falhar");
                }
                a.config.tts = 0;
                a.go(1, ctx);
                a.extra.camera = true;
                a.input = "Tire uma foto".into();
                a.ask();
                if !a.extra.photo_request || a.worker.is_some() {
                    Self::fail("A foto requer confirmação");
                }
            }
            34 => {
                a.reset_chat();
                a.extra.camera = false;
                a.extra.autosave = true;
                a.input = "Obrigado".into();
                a.ask();
            }
            35 => {
                if read::<Vec<(String, String)>>("conversa.json") != a.chat || a.chat.len() != 2 {
                    Self::fail("A conversa não foi salva");
                }
                a.reset_chat();
                a.go(7, ctx);
                a.tab = 0;
            }
            _ => {
                a.page = 7;
                a.tab = 0;
                a.lab.enable_mcp().unwrap_or_else(|e| Self::fail(&e));
                self.ready = true;
                save("pronto.json",&json!({"screens":self.step,"voices":a.voices.len(),"version":env!("CARGO_PKG_VERSION"),"ms":self.started.elapsed().as_millis()})).unwrap();
                return;
            }
        }
        ctx.send_viewport_cmd(ViewportCommand::Screenshot(Default::default()));
        self.pending = true;
    }
}
