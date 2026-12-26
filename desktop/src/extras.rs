use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
#[derive(Default)]
pub struct Extras {
    pub eleven: Vec<(String, String)>,
    pub sources: Vec<(String, String)>,
    pub photo_request: bool,
    pub camera: bool,
    pub auto_photo: bool,
    pub photo: Option<TextureHandle>,
    pub png: Vec<u8>,
    pub send_photo: bool,
    pub autosave: bool,
    pub recognizer: String,
    pub fx: String,
    pub cancel: std::sync::Arc<std::sync::atomic::AtomicBool>,
    pub pending: Option<ColorImage>,
    pub pose_start: Option<Instant>,
    pub gesture: String,
}
fn png_image(im: &ColorImage) -> Result<Vec<u8>, String> {
    let mut png = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut png, im.width() as u32, im.height() as u32);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut out = enc.write_header().map_err(|e| e.to_string())?;
        let bytes: Vec<_> = im.pixels.iter().flat_map(|px| px.to_array()).collect();
        out.write_image_data(&bytes).map_err(|e| e.to_string())?;
        out.finish().map_err(|e| e.to_string())?;
    }
    Ok(png)
}
impl App {
    pub fn camera(&mut self) {
        self.extra.photo_request = false;
        if self.extra.camera {
            self.run("Fotografando", || photo::capture().map(Outcome::Photo));
        }
    }
    pub fn encode_photo(&mut self, ctx: &Context) {
        if self.extra.photo_request {
            Window::new("Capturar foto?")
                .collapsible(false)
                .resizable(false)
                .anchor(Align2::CENTER_CENTER, Vec2::ZERO)
                .show(ctx, |ui| {
                    ui.label("A câmera será usada para uma foto local.");
                    ui.horizontal(|ui| {
                        if action(ui, "Tirar foto") {
                            self.camera();
                        }
                        if ui.button("Cancelar").clicked() {
                            self.extra.photo_request = false;
                        }
                    });
                });
        }
        if let Some(image) = self.extra.pending.take() {
            match png_image(&image) {
                Ok(bytes) => {
                    self.extra.png = bytes;
                    self.extra.photo = Some(ctx.load_texture("Foto", image, Default::default()));
                    self.extra.send_photo = false;
                    if self.extra.auto_photo {
                        self.save_photo();
                    }
                }
                Err(e) => self.notice = e,
            }
        }
    }
    fn save_photo(&mut self) {
        use std::io::Write;
        let name = format!("Foto-{}.png", rand::random::<u64>());
        let result = fs::create_dir_all(dir())
            .and_then(|_| fs::File::create_new(dir().join(&name)))
            .and_then(|mut f| f.write_all(&self.extra.png))
            .map_err(|e| e.to_string());
        self.notify(
            result,
            &format!("Foto salva em RoboVoice / Native / {name}"),
        );
    }
    pub fn photo_url(&self) -> Option<String> {
        (self.extra.camera && self.extra.send_photo && !self.extra.png.is_empty())
            .then(|| format!("data:image/png;base64,{}", STANDARD.encode(&self.extra.png)))
    }
    pub fn photo_ui(&mut self, ui: &mut Ui) {
        if self.extra.camera && self.worker.is_none() && ui.button("Tirar foto").clicked() {
            self.camera();
        }
        if let Some(photo) = &self.extra.photo {
            ui.add(Image::from_texture(photo).max_size(vec2(390., 214.)));
            ui.horizontal_wrapped(|ui| {
                if ui.button("Salvar foto").clicked() {
                    self.save_photo();
                }
                if ui.button("Descartar foto").clicked() {
                    self.extra.photo = None;
                    self.extra.png.clear();
                    self.extra.send_photo = false;
                }
                if self.extra.camera && !self.config.demo {
                    ui.checkbox(
                        &mut self.extra.send_photo,
                        "Enviar a foto ao modelo na próxima pergunta",
                    );
                }
            });
        }
    }
    pub fn extra_config(&mut self, ui: &mut Ui) {
        if ui
            .checkbox(
                &mut self.config.demo,
                "Conversa em demonstração local sem IA",
            )
            .changed()
        {
            self.reset_chat();
        }
        small(
            ui,
            "Trocar de modo inicia outra conversa. A demonstração usa voz e reconhecimento do Windows.",
        );
        if ui
            .checkbox(
                &mut self.extra.camera,
                "Permitir foto local sob pedido nesta sessão",
            )
            .changed()
            && !self.extra.camera
        {
            self.extra.send_photo = false;
            self.extra.photo_request = false;
            self.extra.auto_photo = false;
        }
        if self.extra.camera {
            ui.checkbox(
                &mut self.extra.auto_photo,
                "Salvar as fotos automaticamente",
            );
        }
        ui.checkbox(
            &mut self.extra.autosave,
            "Salvar conversa automaticamente neste PC",
        );
        if ui.button("Recuperar conversa salva").clicked() {
            self.reset_chat();
            self.chat = read("conversa.json");
        }
        ui.label("Base de conhecimento");
        small(
            ui,
            "Cole o texto ou arraste até 6 arquivos TXT, MD, CSV ou JSON. A base acompanha suas perguntas online.",
        );
        ui.add(
            TextEdit::multiline(&mut self.config.knowledge)
                .desired_width(f32::INFINITY)
                .desired_rows(4)
                .char_limit(32000),
        );
        let drop = ui.input(|i| i.raw.dropped_files.clone());
        for file in drop.iter().take(6) {
            let Some(path) = &file.path else { continue };
            let allowed = matches!(
                path.extension().and_then(|s| s.to_str()),
                Some("txt" | "md" | "csv" | "json")
            );
            if !allowed
                || !path
                    .metadata()
                    .is_ok_and(|x| x.is_file() && x.len() <= 1_048_576)
            {
                self.notice = "Arquivo incompatível ou maior que 1 MiB.".into();
                continue;
            }
            match fs::read_to_string(path) {
                Ok(data) => {
                    let room = 32000usize.saturating_sub(self.config.knowledge.chars().count());
                    self.config
                        .knowledge
                        .extend("\n".chars().chain(data.chars()).take(room));
                    self.notice = "Base importada. Revise o conteúdo antes de usar.".into();
                }
                Err(e) => self.notice = e.to_string(),
            }
        }
        if ui.button("Salvar instruções e base").clicked() {
            self.notify(
                save("base.json", &[&self.config.system, &self.config.knowledge]),
                "Base salva localmente",
            );
        }
    }
    pub fn effect(&mut self, ui: &mut Ui) {
        ui.horizontal_wrapped(|ui| {
            ui.label("Efeito");
            let options = [
                ("natural", "Natural"),
                ("cyber_robot", "Robô"),
                ("metallic_echo", "Eco metálico"),
                ("deep_bass_ai", "Grave"),
                ("radio_comm", "Rádio"),
            ];
            let label = options
                .iter()
                .find(|t| t.0 == self.extra.fx)
                .unwrap_or(&options[0])
                .1;
            ComboBox::from_id_salt("efeito")
                .selected_text(label)
                .show_ui(ui, |ui| {
                    for (k, title) in options {
                        if ui
                            .selectable_value(&mut self.extra.fx, k.to_string(), title)
                            .changed()
                        {
                            self.look["fx"] = json!(k);
                        }
                    }
                });
        });
    }
    pub fn edit_preview(&mut self, ui: &mut Ui, compare: bool) {
        let size = vec2(ui.available_width(), 298.);
        let (r, response) = ui.allocate_exact_size(size, Sense::click_and_drag());
        let v = if compare { &self.before } else { &self.look };
        paint(ui, r, v, self.start.elapsed().as_secs_f32(), self.pose, "");
        let scale = face::face_scale(r, v);
        let keys = [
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
        let points = [
            (-205., -43.),
            (205., -43.),
            (-205., -132.),
            (205., -132.),
            (0., 103.),
            (205., -43.),
            (0., -200.),
            (0., 205.),
            (0., 36.),
            (375., 0.),
        ];
        let center = |i: usize| {
            let part = &v["parts"][keys[i]];
            r.center()
                + vec2(
                    points[i].0 + num(part, "x", 0.),
                    points[i].1 + num(part, "y", 0.),
                ) * scale
        };
        if compare {
            return;
        }
        if (response.drag_started() || response.clicked())
            && let Some(pos) = response.interact_pointer_pos()
        {
            let last = self.part;
            self.part = (0..if v["presentation"] == "complete" {
                10
            } else {
                6
            })
                .filter(|i| *i != 5 || last == 5)
                .min_by(|a, b| {
                    pos.distance(center(*a))
                        .total_cmp(&pos.distance(center(*b)))
                })
                .unwrap_or(0);
            self.group = 7;
            response.request_focus();
        }
        if self.group != 7 {
            return;
        }
        ui.painter()
            .circle_stroke(center(self.part), 12., Stroke::new(1_f32, GREEN));
        let mut d = response.drag_delta() / scale;
        if response.has_focus() {
            d += ui.input(|i| {
                vec2(
                    i.key_down(Key::ArrowRight) as u8 as f32
                        - i.key_down(Key::ArrowLeft) as u8 as f32,
                    i.key_down(Key::ArrowDown) as u8 as f32 - i.key_down(Key::ArrowUp) as u8 as f32,
                ) * if i.modifiers.shift { 3. } else { 0.5 }
            });
        }
        let zoom = if response.hovered() {
            ui.input(|i| {
                i.raw_scroll_delta.y.signum() * if i.raw_scroll_delta.y == 0. { 0. } else { 0.05 }
            })
        } else {
            0.
        };
        if d != Vec2::ZERO || zoom != 0. {
            if !response.dragged() || response.drag_started() {
                if self.past.len() >= 100 {
                    self.past.remove(0);
                }
                self.past.push(self.look.clone());
                self.future.clear();
            }
            let p = &mut self.look["parts"][keys[self.part]];
            p["x"] = json!((num(p, "x", 0.) + d.x).clamp(-150., 150.));
            p["y"] = json!((num(p, "y", 0.) + d.y).clamp(-120., 120.));
            p["size"] = json!((num(p, "size", 1.) + zoom).clamp(0.25, 1.75));
        }
    }
}
impl App {
    pub fn gesture(&self, ui: &Ui, r: Rect) {
        let Some(start) = self.extra.pose_start else {
            return;
        };
        let t = start.elapsed().as_secs_f32();
        if self.mode != "Falando" || self.look["gestureMode"] == "off" || t > 1.85 {
            return;
        }
        let p = ui.painter_at(r);
        let k = r.height() / 490.;
        let center = r.center() + vec2(250., 109. + 6. * (t * 7.).sin()) * k;
        let accent = color(self.look["primaryColor"].as_str().unwrap_or("#00ddff"));
        let line = Stroke::new(
            (4. * k).max(1.),
            accent.gamma_multiply(((1.85 - t) * 5.).min(1.)),
        );
        let draw = |v: &[(f32, f32)]| {
            p.add(Shape::line(
                v.iter().map(|&(x, y)| center + vec2(x, y) * k).collect(),
                line,
            ));
        };
        match self.extra.gesture.as_str() {
            "coração" => {
                let path = (0..=48)
                    .map(|i| {
                        let a = std::f32::consts::TAU * i as f32 / 48.;
                        (
                            32. * a.sin().powi(3),
                            -26. * a.cos()
                                + 10. * (2. * a).cos()
                                + 4. * (3. * a).cos()
                                + 2. * (4. * a).cos(),
                        )
                    })
                    .collect::<Vec<_>>();
                draw(&path);
            }
            "positivo" => draw(&[
                (-25., 25.),
                (-25., -8.),
                (-12., -8.),
                (1., -35.),
                (8., -33.),
                (6., -10.),
                (28., -10.),
                (21., 25.),
                (-25., 25.),
            ]),
            "ideia" => {
                p.circle_stroke(center, 20. * k, line);
                draw(&[(-10., 26.), (10., 26.)]);
                draw(&[(-6., 33.), (6., 33.)]);
            }
            "aceno" => {
                for i in 0..3 {
                    let y = 12. * i as f32 - 12.;
                    let pts = (0..22)
                        .map(|j| {
                            (
                                j as f32 * 3. - 32.,
                                y + (j as f32 * 0.3 + t * 8.).sin() * 6.,
                            )
                        })
                        .collect::<Vec<_>>();
                    draw(&pts);
                }
            }
            _ => (),
        }
    }
}
