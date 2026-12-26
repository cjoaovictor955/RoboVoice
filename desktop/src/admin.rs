#![windows_subsystem = "windows"]
use eframe::egui::*;
use robovoice_pc::{Access, administrator, configure};

#[derive(Default)]
struct Setup {
    password: String,
    again: String,
    message: String,
    saved: bool,
}

impl eframe::App for Setup {
    fn update(&mut self, ctx: &Context, _: &mut eframe::Frame) {
        CentralPanel::default().frame(Frame::new().fill(Color32::from_rgb(9, 19, 31)).inner_margin(24)).show(ctx, |ui| {
            ui.colored_label(Color32::from_rgb(90, 230, 220), "ROBOVOICE   /   WINDOWS");
            ui.add_space(10.);
            ui.heading("Senha do Modo Teste");
            ui.add_space(12.);
            if !administrator() {
                ui.label("Feche esta janela. Clique com o botão direito em RoboVoice-Admin.exe e escolha “Executar como administrador”.");
            } else if self.saved {
                ui.label("Senha salva para este computador. Abra RoboVoice.exe normalmente e entre no Modo Teste.");
            } else {
                let change = Access::current().is_some();
                ui.label(if change { "Alterar a senha encerra as sessões do laboratório neste PC." } else { "Defina uma senha exclusiva para este PC." });
                ui.add_space(12.);
                for (label, field) in [("Nova senha (12 a 128 caracteres)", &mut self.password), ("Confirmar senha", &mut self.again)] {
                    ui.label(label);
                    ui.add(TextEdit::singleline(field).password(true).char_limit(128).desired_width(f32::INFINITY));
                    ui.add_space(8.);
                }
                if ui.button(if change { "Alterar senha" } else { "Definir senha" }).clicked() {
                    match configure(&self.password,&self.again) {
                        Ok(()) => { self.saved = true; self.message.clear(); }
                        Err(message) => self.message = message,
                    }
                    self.password.clear();
                    self.again.clear();
                }
                ui.colored_label(Color32::LIGHT_RED, &self.message);
            }
            ui.add_space(10.);
            if ui.button("Fechar").clicked() { ctx.send_viewport_cmd(ViewportCommand::Close); }
        });
    }
}

fn main() -> eframe::Result {
    let icon =
        eframe::icon_data::from_png_bytes(include_bytes!("../../public/robovoice-icon-192.png"))
            .expect("Ícone inválido");
    eframe::run_native(
        "RoboVoice • Administrador",
        eframe::NativeOptions {
            viewport: ViewportBuilder::default()
                .with_icon(icon)
                .with_inner_size([460., 380.])
                .with_min_inner_size([440., 370.]),
            ..Default::default()
        },
        Box::new(|cc| {
            cc.egui_ctx.set_visuals(Visuals::dark());
            Ok(Box::<Setup>::default())
        }),
    )
}
