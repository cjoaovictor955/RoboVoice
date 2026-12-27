//! Histórico do Estúdio. A leitura do disco é adiada até a primeira consulta ou gravação.
use super::*;
use std::collections::BTreeSet;

const PAGE_SIZE: usize = 8;
const LIMIT: usize = 100;

pub(super) struct Archive {
    rows: Vec<String>,
    favorites: BTreeSet<String>,
    query: String,
    only_favorites: bool,
    lower: Vec<String>,
    matches: Vec<usize>,
    page: usize,
    filter: Option<(String, bool)>,
    pending_write: bool,
}

impl Archive {
    pub(super) fn load() -> Self {
        Self::new(read("historico.json"), read("favoritos.json"))
    }

    fn new(rows: Vec<String>, favorites: BTreeSet<String>) -> Self {
        Self {
            rows,
            favorites,
            query: String::new(),
            only_favorites: false,
            lower: Vec::new(),
            matches: Vec::new(),
            page: 0,
            filter: None,
            pending_write: false,
        }
    }

    pub(super) fn remember(&mut self, text: &str) -> bool {
        if self.rows.first().is_some_and(|s| s == text) {
            return false;
        }
        let entry = self
            .rows
            .iter()
            .position(|s| s == text)
            .map(|i| self.rows.remove(i))
            .unwrap_or_else(|| text.to_owned());
        self.rows.insert(0, entry);
        if self.rows.len() > LIMIT
            && let Some(i) = self.rows.iter().rposition(|s| !self.favorites.contains(s))
        {
            self.rows.remove(i);
            if i == 0 {
                return false;
            }
        }
        self.lower.clear();
        self.filter = None;
        self.page = 0;
        true
    }

    fn toggle(&mut self, i: usize) {
        if !self.favorites.remove(&self.rows[i]) {
            self.favorites.insert(self.rows[i].clone());
        }
        self.filter = None;
    }

    fn remove(&mut self, i: usize) -> bool {
        if !self.lower.is_empty() {
            self.lower.remove(i);
        }
        self.filter = None;
        self.favorites.remove(&self.rows.remove(i))
    }

    fn store(
        &mut self,
        text: &str,
        persist: impl FnOnce(&Vec<String>) -> Result<(), String>,
    ) -> Result<(), String> {
        self.pending_write |= self.remember(text);
        if self.pending_write {
            persist(&self.rows)?;
            self.pending_write = false;
        }
        Ok(())
    }

    fn delete(
        &mut self,
        i: usize,
        save_rows: impl FnOnce(&Vec<String>) -> Result<(), String>,
        mut save_favorites: impl FnMut(&BTreeSet<String>) -> Result<(), String>,
    ) -> Result<(), String> {
        // Gravar primeiro a lista menor. Uma falha no histórico exige repor
        // o favorito, pois os dois arquivos têm leitores independentes.
        let text = self.rows[i].clone();
        let favorite = self.favorites.contains(&text);
        if favorite {
            self.favorites.remove(&text);
            if let Err(error) = save_favorites(&self.favorites) {
                self.favorites.insert(text);
                return Err(error);
            }
        }
        self.remove(i);
        if let Err(error) = save_rows(&self.rows) {
            self.rows.insert(i, text);
            self.lower.clear();
            if favorite {
                self.favorites.insert(self.rows[i].clone());
                if let Err(recovery) = save_favorites(&self.favorites) {
                    return Err(format!(
                        "{error} Não foi possível restaurar os favoritos. {recovery}"
                    ));
                }
            }
            return Err(error);
        }
        self.pending_write = false;
        Ok(())
    }

    fn refresh(&mut self) {
        if let Some((query, favorites)) = &self.filter {
            if self.query == *query && self.only_favorites == *favorites {
                return;
            }
            self.page = 0;
        }
        // A consulta muda com cada tecla. Os textos originais mudam só nas edições.
        let q = self.query.to_lowercase();
        if !q.is_empty() && self.lower.is_empty() {
            self.lower
                .extend(self.rows.iter().map(|row| row.to_lowercase()));
        }
        self.matches.clear();
        self.matches.extend((0..self.rows.len()).filter(|&i| {
            (!self.only_favorites || self.favorites.contains(&self.rows[i]))
                && (q.is_empty() || self.lower[i].contains(&q))
        }));
        self.page = self
            .page
            .min(self.matches.len().saturating_sub(1) / PAGE_SIZE);
        self.filter = Some((self.query.clone(), self.only_favorites));
    }

    fn page_items(&self) -> &[usize] {
        let start = self.page * PAGE_SIZE;
        &self.matches[start..self.matches.len().min(start + PAGE_SIZE)]
    }

    fn draw(&mut self, ui: &mut Ui, online: bool) -> Option<Command> {
        ui.heading("Histórico de falas");
        ui.checkbox(&mut self.only_favorites, "Só favoritos");
        ui.add(
            TextEdit::singleline(&mut self.query)
                .hint_text("Pesquisar no histórico")
                .desired_width(380.),
        );
        self.refresh();
        if self.matches.is_empty() {
            small(
                ui,
                if self.rows.is_empty() {
                    "Nenhuma fala registrada."
                } else {
                    "Nenhuma fala encontrada."
                },
            );
            return None;
        }
        let pages = self.matches.len().div_ceil(PAGE_SIZE);
        if pages > 1 {
            ui.horizontal_wrapped(|ui| {
                if ui
                    .add_enabled(self.page > 0, Button::new("Anterior"))
                    .clicked()
                {
                    self.page -= 1;
                }
                ui.label(format!("Página {} de {pages}", self.page + 1));
                if ui
                    .add_enabled(self.page + 1 < pages, Button::new("Próxima"))
                    .clicked()
                {
                    self.page += 1;
                }
            });
        }
        let mut pending = None;
        for &i in self.page_items() {
            let text = &self.rows[i];
            let favorite = self.favorites.contains(text);
            panel().show(ui, |ui| {
                ui.label(text);
                ui.horizontal_wrapped(|ui| {
                    if ui
                        .button(if online {
                            "Sintetizar online novamente"
                        } else {
                            "Repetir"
                        })
                        .clicked()
                    {
                        pending = Some(Command::Play(i));
                    }
                    if ui
                        .button(if favorite {
                            "Desfavoritar"
                        } else {
                            "Favoritar"
                        })
                        .clicked()
                    {
                        pending = Some(Command::Toggle(i));
                    }
                    if ui.button("Editar").clicked() {
                        pending = Some(Command::Edit(i));
                    }
                    if ui.button("Copiar").clicked() {
                        ui.ctx().copy_text(text.clone());
                    }
                    if ui.button("Excluir").clicked() {
                        pending = Some(Command::Remove(i));
                    }
                });
            });
        }
        pending
    }
}

enum Command {
    Play(usize),
    Edit(usize),
    Toggle(usize),
    Remove(usize),
}

impl App {
    pub(super) fn record(&mut self, text: &str) -> Result<(), String> {
        let archive = self.history.get_or_insert_with(Archive::load);
        archive.store(text, |rows| save("historico.json", rows))
    }

    pub(super) fn history(&mut self, ui: &mut Ui, ctx: &Context) {
        let archive = self.history.get_or_insert_with(Archive::load);
        match archive.draw(ui, self.config.tts != 0) {
            Some(Command::Play(i)) => {
                let text = archive.rows[i].clone();
                self.output(text, "", false);
            }
            Some(Command::Edit(i)) => {
                self.speech.clone_from(&archive.rows[i]);
                self.go(0, ctx);
            }
            Some(Command::Toggle(i)) => {
                archive.toggle(i);
                let result = save("favoritos.json", &archive.favorites);
                if result.is_err() {
                    archive.toggle(i);
                }
                self.notify(result, "Favoritos atualizados");
            }
            Some(Command::Remove(i)) => {
                let result = archive.delete(
                    i,
                    |rows| save("historico.json", rows),
                    |favorites| save("favoritos.json", favorites),
                );
                self.notify(result, "Fala removida");
            }
            None => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn archive() -> Archive {
        Archive::new(
            (0..20).map(|i| format!("Teste do robô {i}")).collect(),
            BTreeSet::from(["Teste do robô 10".into()]),
        )
    }

    #[test]
    fn failed_history_save_is_retried_even_when_repeating_the_same_line() {
        let mut h = archive();
        assert!(h.store("nova", |_| Err("disco cheio".into())).is_err());
        let mut written = Vec::new();
        h.store("nova", |rows| {
            written = rows.clone();
            Ok(())
        })
        .unwrap();
        assert_eq!(written[0], "nova");
        assert_eq!(written.len(), 21);
        h.store("nova", |_| panic!("Gravação redundante")).unwrap();
    }

    #[test]
    fn failed_delete_restores_list_filter_and_favorites() {
        let mut h = archive();
        h.query = "robô 10".into();
        h.refresh();
        let original = h.rows.clone();
        let mut disk = h.favorites.clone();
        let result = h.delete(
            10,
            |_| Err("disco cheio".into()),
            |v| {
                disk = v.clone();
                Ok(())
            },
        );
        assert_eq!(result, Err("disco cheio".into()));
        h.refresh();
        assert_eq!(h.page_items(), &[10]);
        assert_eq!(h.rows, original);
        assert!(disk.contains(&original[10]));
        assert_eq!(h.favorites, disk);
        assert!(
            h.delete(
                10,
                |_| panic!("não deveria gravar"),
                |_| Err("negado".into())
            )
            .is_err()
        );
        assert_eq!(h.rows, original);
        assert_eq!(h.favorites, disk);
        h.delete(
            10,
            |r| {
                assert_eq!(r.len(), 19);
                Ok(())
            },
            |v| {
                disk = v.clone();
                Ok(())
            },
        )
        .unwrap();
        assert!(disk.is_empty());
        h.refresh();
        assert!(h.page_items().is_empty());
    }

    #[test]
    fn page_navigation_and_edit_target_the_displayed_sentence() {
        let ctx = Context::default();
        let mut archive = archive();
        let mut frame = |events| {
            let mut action = None;
            let output = ctx.run(
                RawInput {
                    screen_rect: Some(Rect::from_min_size(Pos2::ZERO, vec2(800., 480.))),
                    events,
                    ..Default::default()
                },
                |ctx| {
                    CentralPanel::default().show(ctx, |ui| {
                        action = archive.draw(ui, false);
                    });
                },
            );
            (action, output.shapes)
        };
        let click = |shapes: &[eframe::egui::epaint::ClippedShape], label: &str| {
            let pos = shapes
                .iter()
                .find_map(|s| match &s.shape {
                    Shape::Text(t) if t.galley.text() == label => {
                        Some(t.visual_bounding_rect().center())
                    }
                    _ => None,
                })
                .expect("Botão visível");
            let button = |pressed| Event::PointerButton {
                pos,
                button: PointerButton::Primary,
                pressed,
                modifiers: Modifiers::NONE,
            };
            vec![Event::PointerMoved(pos), button(true), button(false)]
        };
        let (_, first) = frame(vec![]);
        frame(click(&first, "Próxima"));
        let (_, second) = frame(vec![]);
        assert!(matches!(
            frame(click(&second, "Editar")).0,
            Some(Command::Edit(8))
        ));
        frame(click(&second, "Anterior"));
        let (_, first) = frame(vec![]);
        assert!(matches!(
            frame(click(&first, "Editar")).0,
            Some(Command::Edit(0))
        ));
    }

    #[test]
    fn paging_uses_source_positions_and_never_loses_the_last_page() {
        let mut h = archive();
        h.refresh();
        assert_eq!(h.page_items().len(), PAGE_SIZE);
        h.page = 2;
        assert_eq!(h.page_items(), &[16, 17, 18, 19]);
        for _ in 0..4 {
            h.remove(16);
        }
        h.refresh();
        assert_eq!(h.page, 1);
        assert_eq!(h.page_items(), &[8, 9, 10, 11, 12, 13, 14, 15]);
    }

    #[test]
    fn filters_reuse_case_folding_and_follow_favorites() {
        let mut h = archive();
        h.refresh();
        assert!(h.lower.is_empty());
        h.query = "ROBÔ 1".into();
        h.refresh();
        assert_eq!(h.page_items()[0], 1);
        assert_eq!(h.matches.len(), 11);
        let cached = h.lower[1].as_ptr();
        h.only_favorites = true;
        h.refresh();
        assert_eq!(h.page_items(), &[10]);
        assert_eq!(h.lower[1].as_ptr(), cached);
        h.toggle(10);
        h.refresh();
        assert!(h.page_items().is_empty());
        h.toggle(11);
        h.refresh();
        assert_eq!(h.page_items(), &[11]);
        assert!(h.remove(11));
        h.refresh();
        assert!(h.page_items().is_empty());
        assert!(h.favorites.is_empty());
    }

    #[test]
    fn remember_moves_existing_text_and_preserves_favorites_at_capacity() {
        let mut h = archive();
        h.query = "robô 10".into();
        h.refresh();
        assert!(h.remember("Teste do robô 10"));
        assert!(!h.remember("Teste do robô 10"));
        h.refresh();
        assert_eq!(h.page_items(), &[0]);
        assert_eq!(h.rows.len(), 20);
        for i in 0..115 {
            h.remember(&format!("Outra fala {i}"));
        }
        assert_eq!(h.rows.len(), 100);
        assert_eq!(h.rows[0], "Outra fala 114");
        h.refresh();
        assert_eq!(h.page_items(), &[99]);
    }
}
