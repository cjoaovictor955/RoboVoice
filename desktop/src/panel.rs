use super::*;
const TABS: [&str; 7] = [
    "Desempenho",
    "Bancada",
    "Sinal e filtros",
    "Fala e escuta",
    "Rosto e palco",
    "Simular tablet",
    "Eventos",
];
pub fn number(v: &Value, k: &str) -> String {
    v[k].as_f64()
        .map(|n| format!("{n:.1}"))
        .unwrap_or("—".into())
}
pub(super) struct Session {
    opened: Instant,
    last_input: Instant,
    last_check: Instant,
    access: Option<robovoice_pc::Access>,
}

impl Session {
    fn new(now: Instant) -> Self {
        Self {
            opened: now,
            last_input: now,
            last_check: now,
            access: None,
        }
    }

    pub(super) fn revoked(&mut self, now: Instant) -> bool {
        if now.saturating_duration_since(self.last_check) < Duration::from_secs(1) {
            return false;
        }
        self.last_check = now;
        self.access.is_none() || self.access != robovoice_pc::Access::current()
    }

    pub(super) fn expired(&mut self, now: Instant, panel_input: bool) -> bool {
        if now.saturating_duration_since(self.opened) >= Duration::from_secs(8 * 3600)
            || now.saturating_duration_since(self.last_input) >= Duration::from_secs(15 * 60)
        {
            return true;
        }
        if panel_input {
            self.last_input = now;
        }
        false
    }
}

impl App {
    pub fn login(&mut self) {
        if self.next_try > Instant::now() {
            self.notice = "Aguarde antes de tentar novamente.".into();
            return;
        }
        let Some(record) = robovoice_pc::Access::current() else {
            self.password.clear();
            self.notice = "Configuração indisponível. Abra RoboVoice-Admin.exe como administrador para definir a senha.".into();
            return;
        };
        let access = Some(record).filter(|record| record.accepts(&self.password));
        self.password.clear();
        if access.is_none() {
            self.failures += 1;
            self.notice = "Senha incorreta.".into();
            self.next_try =
                Instant::now() + Duration::from_millis(500 * (self.failures as u64).min(20));
            return;
        }
        self.failures = 0;
        self.unlocked = Some(Session {
            access,
            ..Session::new(Instant::now())
        });
        self.notice = "Laboratório desbloqueado".into();
        if self.allow_mcp {
            let r = self.lab.enable_mcp();
            self.notify(r, "MCP local ativo");
        }
    }
    pub fn lock(&mut self) {
        if self.mode == "Gravando" {
            self.stop();
        }
        self.lab.disable_mcp();
        self.lab = Lab::new();
        self.sim = Default::default();
        self.sample.clear();
        self.baseline = Value::Null;
        self.unlocked = None;
        self.allow_mcp = false;
        self.password.clear();
        self.notice = "Painel bloqueado".into();
    }
    fn command(&mut self, name: &str, args: Value) {
        let res = self.lab.call(name, args);
        self.notice = res["error"]
            .as_str()
            .unwrap_or(if res["queued"] == true {
                "Teste agendado"
            } else {
                "Concluído"
            })
            .into();
    }
    fn measure_ui(&mut self, ui: &mut Ui) {
        ui.horizontal_wrapped(|ui| {
            ComboBox::from_id_salt("field")
                .selected_text(&self.measure)
                .show_ui(ui, |ui| {
                    for key in [
                        "iris",
                        "pupil",
                        "ring",
                        "sectors",
                        "eyeWidth",
                        "eyeHeight",
                        "eyeTilt",
                    ] {
                        ui.selectable_value(&mut self.measure, key.into(), key);
                    }
                });
            ui.add(Slider::new(&mut self.frames, 20..=160).text("quadros"));
            if action(ui, "Medir editor") {
                self.command(
                    "studio_render",
                    json!({"frames":self.frames,"field":self.measure}),
                );
            }
        });
        if self.sim.report.is_object() {
            ui.colored_label(
                GREEN,
                format!(
                    "{} FPS     P95 {} ms     Máx. {} ms      {} quadros acima de 50 ms",
                    number(&self.sim.report, "fps"),
                    number(&self.sim.report, "p95ms"),
                    number(&self.sim.report, "maxMs"),
                    self.sim.report["over50"]
                ),
            );
        }
    }
    pub fn tester(&mut self, ui: &mut Ui) {
        if self.unlocked.is_none() {
            ui.add_space(90.);
            ui.vertical_centered(|ui| {
                ui.set_max_width(430.);
                panel().show(ui, |ui| {
                    ui.set_min_width(360.);
                    ui.colored_label(GREEN, "ROBOVOICE    /    WINDOWS");
                    ui.heading("Modo teste");
                    small(ui, "Bloqueio após 15 min sem interação no painel.");
                    small(ui, "Defina ou troque a senha de 12 a 128 caracteres no RoboVoice-Admin.exe como administrador.");
                    small(ui, "Senha do laboratório");
                    let r = ui.add(
                        TextEdit::singleline(&mut self.password)
                            .password(true)
                            .char_limit(128)
                            .desired_width(330.),
                    );
                    let enter = r.lost_focus() && ui.input(|i| i.key_pressed(Key::Enter));
                    ui.checkbox(&mut self.allow_mcp, "Permitir MCP local nesta sessão");
                    if action(ui, "Entrar") || enter {
                        self.login();
                    }
                    small(ui, &self.notice);
                });
            });
            return;
        }
        ui.horizontal_wrapped(|ui|{
 ui.heading("Modo teste");
 let mut mcp=self.lab.mcp_enabled();
 if ui.checkbox(&mut mcp,"MCP local").changed(){if mcp{let r=self.lab.enable_mcp();self.notify(r,"MCP ativo");}else{self.lab.disable_mcp();}}
 if ui.button("Salvar referência").clicked(){self.baseline=self.lab.metrics.clone();}
 if ui.button("Exportar relatório").clicked(){self.notify(save("relatorio.json",&json!({"metrics":self.lab.metrics,"reference":self.baseline,"suite":self.lab.results,"render":self.sim.report,"events":self.lab.events,"last":self.lab.last})),"Relatório salvo em RoboVoice / Native");}
 if ui.button("Bloquear").clicked(){self.lock();}
 });
        if self.unlocked.is_none() {
            return;
        }
        ui.horizontal_wrapped(|ui| {
            for (i, n) in TABS.iter().enumerate() {
                ui.selectable_value(&mut self.tab, i, *n);
            }
        });
        ui.separator();
        if self.lab.busy() {
            ui.colored_label(CYAN, "Executando diagnóstico…");
        }
        match self.tab {
            0 => {
                ui.columns(4, |cols| {
                    for (i, (label, key)) in [
                        ("Quadros / s", "fps"),
                        ("P95 · ms", "frameP95Ms"),
                        ("Memória · MiB", "rssMiB"),
                        ("Atraso · ms", "lagMs"),
                    ]
                    .iter()
                    .enumerate()
                    {
                        panel().show(&mut cols[i], |ui| {
                            ui.set_min_width(ui.available_width());
                            small(ui, label);
                            ui.label(
                                RichText::new(number(&self.lab.metrics, key))
                                    .size(26.)
                                    .color(CYAN),
                            );
                            if !self.baseline.is_null() {
                                small(ui, &format!("Referência  {}", number(&self.baseline, key)));
                            }
                        });
                    }
                });
                ui.horizontal_wrapped(|ui| {
                    for (key, label) in [
                        ("reset-metrics", "Zerar métricas"),
                        ("pause", "Pausar"),
                        ("resume", "Retomar"),
                        ("latency", "Medir latência"),
                        ("benchmark", "Motor DSP"),
                    ] {
                        if ui.button(label).clicked() {
                            self.command("studio_run", json!({"action":key}));
                        }
                    }
                });
                panel().show(ui,|ui|{
 ui.heading("Ritmo da janela");small(ui,"Intervalo entre atualizações do painel. Use Medir editor para testar a animação.");
 let data=self.lab.call("studio_timeline",json!({"limit":60}));
 let (rect,_)=ui.allocate_exact_size(vec2(ui.available_width(),95.),Sense::hover());
 ui.painter().rect_filled(rect,4.,INK);
 if let Some(samples)=data["samples"].as_array(){let points=samples.iter().enumerate().map(|(i,v)|pos2(rect.min.x+rect.width()*i as f32/59.,rect.bottom()-num(v,"fps",0.).min(180.)/180.*rect.height())).collect();
 ui.painter().add(Shape::line(points,Stroke::new(2_f32,GREEN)));}
 self.measure_ui(ui);
 });
            }
            1 => {
                panel().show(ui, |ui| {
                    fields(ui, &mut self.lab.values, 10);
                    ui.horizontal_wrapped(|ui| {
                        if action(ui, "Executar plano") {
                            self.command(
                                "studio_suite",
                                json!({"preset":self.lab.values["suitePreset"]}),
                            );
                        }
                        for (name, label) in [
                            ("integrity", "Integridade"),
                            ("memory", "Memória"),
                            ("system", "Sistema"),
                            ("event_loop", "Latência"),
                            ("batch_benchmark", "Repetições"),
                            ("regression", "Regressão"),
                        ] {
                            if ui.button(label).clicked() {
                                self.command(&format!("studio_{name}"), json!({}));
                            }
                        }
                    });
                });
                if let Some(rows) = self.lab.results["rows"].as_array() {
                    let r = &self.lab.results;
                    ui.heading(format!(
                        "{} de {} aprovados    ·    {} ms",
                        r["passed"],
                        r["total"],
                        number(r, "elapsedMs")
                    ));
                    Grid::new("checks").striped(true).show(ui, |ui| {
                        for item in rows {
                            let ok = item["ok"] == true;
                            ui.colored_label(
                                if ok { GREEN } else { Color32::LIGHT_RED },
                                if ok { "OK" } else { "Revisar" },
                            );
                            ui.label(item["key"].as_str().unwrap_or("Teste"));
                            ui.monospace(number(item, "value"));
                            ui.label(item["unit"].as_str().unwrap_or(""));
                            ui.end_row();
                        }
                    });
                }
            }
            2..=4 => {
                ui.horizontal_wrapped(|ui| {
                    if ui.button("Guardar rascunho").clicked() {
                        self.command("studio_snapshot", json!({}));
                    }
                    if ui.button("Restaurar").clicked() {
                        self.command("studio_restore", json!({}));
                    }
                    if ui.button("Exportar ajustes").clicked() {
                        self.notify(
                            save("ajustes.json", &self.lab.values),
                            "Ajustes salvos em RoboVoice / Native",
                        );
                    }
                    if ui.button("Importar ajustes").clicked() {
                        let v: Value = read("ajustes.json");
                        self.command("studio_configure", v);
                    }
                    if action(ui, "Aplicar ao Estúdio") {
                        let v = self.lab.call("studio_settings", json!({}));
                        if v["error"].is_null() {
                            for (k, x) in v.as_object().unwrap() {
                                self.look[k] = x.clone();
                            }
                            self.notify(save("perfil.json", &self.look), "Perfil atualizado");
                        } else {
                            self.notice = v["error"].to_string();
                        }
                    }
                });
                ui.columns(2, |c| {
                    panel().show(&mut c[0], |ui| match self.tab {
                        2 => {
                            fields(ui, &mut self.lab.values, 9);
                        }
                        3 => {
                            fields(ui, &mut self.lab.values, 7);
                            fields(ui, &mut self.lab.values, 8);
                        }
                        _ => {
                            self.preview(ui, 250., &self.lab.values, self.pose);
                            ui.horizontal_wrapped(|ui| {
                                for p in ["Repouso", "Ouvindo", "Pensando", "Falando"] {
                                    ui.selectable_value(&mut self.pose, p, p);
                                }
                            });
                        }
                    });
                    panel().show(&mut c[1], |ui| match self.tab {
                        2 => {
                            ui.heading("Processamento");
                            fields(ui, &mut self.lab.values, 8);
                            ui.horizontal_wrapped(|ui| {
                                for (name, label) in [
                                    ("frequency_sweep", "Varredura"),
                                    ("gain", "Ganho"),
                                    ("gate", "Porta"),
                                    ("noise", "Ruído"),
                                    ("clipping", "Saturação"),
                                    ("limiter", "Limitador"),
                                ] {
                                    if ui.button(label).clicked() {
                                        self.command(&format!("studio_{name}"), json!({}));
                                    }
                                }
                                if action(ui, "Analisar sinal") {
                                    self.command("studio_run", json!({"action":"analyze-tone"}));
                                }
                            });
                        }
                        3 => {
                            ui.heading("Amostra local");
                            small(ui, "A gravação fica em memória até o bloqueio.");
                            if self.worker.is_none() {
                                if action(ui, "Gravar microfone") {
                                    let f = self.filters(true);
                                    let [e, n, g] =
                                        ["echoCancellation", "noiseSuppression", "autoGainControl"]
                                            .map(|k| self.lab.values[k] == true);
                                    self.run("Gravando", move || {
                                        voice::record_fx(false, &f, e, n, g).map(Outcome::Sample)
                                    });
                                }
                                if !self.sample.is_empty() && ui.button("Reproduzir").clicked() {
                                    let b = self.sample.clone();
                                    self.run("Falando", move || {
                                        voice::play_bytes(&b).map(|_| Outcome::Spoken)
                                    });
                                }
                                if ui.button("Testar voz do Windows").clicked() {
                                    let v = &self.lab.values;
                                    let rate = ((num(v, "speedRate", 1.) - 1.) * 10.) as i32;
                                    let pitch = ((num(v, "pitch", 1.) - 1.) * 10.) as i32;
                                    let volume = num(v, "volume", 70.) as u16;
                                    let voice = self.config.voices[0].clone();
                                    self.run("Falando", move || {
                                        voice::speak(
                                            "Teste de voz do robô.",
                                            &voice,
                                            rate,
                                            volume,
                                            pitch,
                                        )
                                        .map(|_| Outcome::Spoken)
                                    });
                                }
                            }
                            self.mic(ui);
                        }
                        _ => {
                            ui.horizontal_wrapped(|ui| {
                                for (i, (k, _)) in GROUPS.iter().take(7).enumerate() {
                                    ui.selectable_value(&mut self.labgroup, i, *k);
                                }
                            });
                            fields(ui, &mut self.lab.values, self.labgroup);
                        }
                    });
                });
            }
            5 => {
                ui.columns(2,|c|{
 panel().show(&mut c[0],|ui|{
 ui.horizontal_wrapped(|ui|{for(i,k) in ["Amplo","Básico","Limitado","Extremo"].iter().enumerate(){if ui.button(*k).clicked(){self.tablet=sim::preset(i);}}});
 ui.add_enabled_ui(self.lab.tablet.is_none(),|ui|fields(ui,&mut self.tablet,11));
 if self.lab.tablet.is_some(){if ui.button("Encerrar simulação").clicked(){self.command("studio_tablet_close",json!({}));}}
 else if action(ui,"Iniciar simulação"){self.command("studio_tablet",self.tablet.clone());}
 });
 panel().show(&mut c[1],|ui|{
 ui.heading("Simular tablet");small(ui,"A afinidade e o limite de memória afetam este processo. O fator multiplica o tempo medido de preparação da interface. O armazenamento é virtual. Pausas interrompem a janela até 50 vezes.");
 let cfg=self.lab.tablet.as_ref().unwrap_or(&self.tablet);
 let size=vec2(num(cfg,"width",800.),num(cfg,"height",480.));
 let(r,_)=ui.allocate_exact_size(size*(ui.available_width()/size.x).min(1.),Sense::hover());
 paint(ui,r,&self.lab.values,self.start.elapsed().as_secs_f32(),"Repouso",cfg["colors"].as_str().unwrap_or(""));
 if self.lab.tablet.is_some(){
 ui.label(format!("{} núcleos    ·    {} MiB    ·    {} bloqueios",self.lab.observed["cores"],self.lab.observed["workingSetLimitMiB"],self.lab.observed["stalls"]));
 self.measure_ui(ui);ui.add(Slider::new(&mut self.store,1..=2048).text("MB"));
 if ui.button("Verificar espaço").clicked(){self.command("studio_storage",json!({"sizeMB":self.store}));}
 }});
 });
            }
            _ => {
                ui.heading("Eventos da sessão");
                for e in self.lab.events.iter().rev() {
                    ui.label(e);
                }
            }
        }
        if self.lab.last.as_object().is_some_and(|x| !x.is_empty())
            && self.lab.last != self.lab.results
        {
            ui.separator();
            small(ui, "ÚLTIMO RESULTADO");
            ui.label(
                RichText::new(serde_json::to_string_pretty(&self.lab.last).unwrap_or_default())
                    .monospace()
                    .color(CYAN),
            );
        }
    }
}
#[cfg(test)]
mod session_tests {
    use super::*;

    #[test]
    fn idle_or_late_input_cannot_reopen_session() {
        let start = Instant::now();
        let mut session = Session::new(start);
        assert!(!session.expired(start + Duration::from_secs(899), false));
        assert!(session.expired(start + Duration::from_secs(900), true));
        assert!(session.expired(start + Duration::from_secs(901), false));
    }

    #[test]
    fn panel_input_renews_idle_time_only() {
        let start = Instant::now();
        let mut session = Session::new(start);
        for minutes in (10..480).step_by(10) {
            assert!(!session.expired(start + Duration::from_secs(minutes * 60), true));
        }
        assert!(session.expired(start + Duration::from_secs(480 * 60), true));
    }
}
