use eframe::egui::*;
use serde_json::Value;
use std::f32::consts::TAU;
pub fn color(s: &str) -> Color32 {
    Color32::from_hex(s).unwrap_or(Color32::from_rgb(0, 223, 247))
}
pub fn num(v: &Value, key: &str, default: f32) -> f32 {
    v[key].as_f64().unwrap_or(default as f64) as f32
}
fn dim(c: Color32, k: f32) -> Color32 {
    c.gamma_multiply(k.clamp(0., 1.))
}
// Same aspect ratios and corner radii as the web stage, in normalized coordinates.
#[derive(Clone, Copy)]
struct Shell {
    ratio: f32,
    top: Vec2,
    bottom: Vec2,
    shield: bool,
    legacy: bool,
}
impl Shell {
    fn profile(v: &Value) -> Self {
        let legacy = v["faceMode"] == "legacy";
        let shape = v["faceShape"].as_str().unwrap_or("soft-square");
        let (ratio, top, bottom) = match (legacy, shape) {
            (_, "round") => (1., Vec2::splat(0.5), Vec2::splat(0.5)),
            (true, "oval") => (286. / 244., Vec2::splat(0.48), Vec2::splat(0.48)),
            (true, "wide") => (
                254. / 276.,
                vec2(58. / 276., 58. / 254.),
                vec2(58. / 276., 58. / 254.),
            ),
            (true, _) => (
                270. / 252.,
                vec2(66. / 252., 66. / 270.),
                vec2(66. / 252., 66. / 270.),
            ),
            (_, "oval") => (304. / 252., Vec2::splat(0.48), Vec2::splat(0.48)),
            (_, "wide") => (265. / 298., vec2(0.42, 0.34), vec2(0.34, 0.48)),
            (_, "android") => (300. / 274., vec2(0.30, 0.22), vec2(0.46, 0.58)),
            (_, "shield") => (304. / 282., Vec2::ZERO, Vec2::ZERO),
            _ => (300. / 280., vec2(0.36, 0.28), vec2(0.42, 0.52)),
        };
        Self {
            ratio,
            top,
            bottom,
            shield: !legacy && shape == "shield",
            legacy,
        }
    }
    fn outline(&self, center: Pos2, width: f32) -> Vec<Pos2> {
        let size = vec2(width, width * self.ratio);
        let at = |x: f32, y: f32| center + (vec2(x, y) - Vec2::splat(0.5)) * size;
        if self.shield {
            return [
                (0.12, 0.),
                (0.88, 0.),
                (1., 0.18),
                (0.94, 0.73),
                (0.75, 0.94),
                (0.5, 1.),
                (0.25, 0.94),
                (0.06, 0.73),
                (0., 0.18),
            ]
            .map(|(x, y)| at(x, y))
            .to_vec();
        }
        let mut points = Vec::with_capacity(52);
        for (corner, rx, ry, rad) in [
            (0, 1. - self.bottom.x, 1. - self.bottom.y, self.bottom),
            (1, self.bottom.x, 1. - self.bottom.y, self.bottom),
            (2, self.top.x, self.top.y, self.top),
            (3, 1. - self.top.x, self.top.y, self.top),
        ] {
            for i in 0..=12 {
                if i == 12 && self.ratio == 1. {
                    continue;
                }
                let (sin, cos) = ((corner * 12 + i) as f32 * TAU / 48.).sin_cos();
                points.push(at(rx + rad.x * cos, ry + rad.y * sin));
            }
        }
        points
    }
}

// The drag handles and the painter must use the same units.
pub fn face_scale(r: Rect, v: &Value) -> f32 {
    if v["presentation"] == "complete" {
        (r.width() / 960.).min(r.height() / (840. * Shell::profile(v).ratio + 72.))
    } else {
        (r.width() / 900.).min(r.height() / 490.)
    }
}

fn envelope((last, previous): (f32, f32), now: f32, level: f32) -> f32 {
    let level = if level.is_finite() {
        level.clamp(0., 1.)
    } else {
        0.
    };
    let elapsed = now - last;
    if !(0.0..=0.2).contains(&elapsed) {
        return level;
    }
    let tau = if level > previous { 0.021 } else { 0.054 };
    let value = level + (previous - level) * (-elapsed / tau).exp();
    if value < 0.008 { 0. } else { value }
}

/// Only live speech uses the playback meter. The same native meter serves the
/// microphone while listening, so never sample it in that state.
pub fn paint_live(ui: &mut Ui, r: Rect, v: &Value, t: f32, mode: &str, filter: &str) {
    let id = ui.id().with("playback-jaw");
    let level = if mode == "Falando" {
        let sample = crate::voice::level();
        ui.data_mut(|data| {
            let previous = data.get_temp::<(f32, f32)>(id).unwrap_or((t - 1., 0.));
            let value = envelope(previous, t, sample);
            data.insert_temp(id, (t, value));
            value
        })
    } else {
        ui.data_mut(|data| data.remove::<(f32, f32)>(id));
        0.
    };
    draw(ui, r, v, t, mode, filter, level);
}

pub fn paint(ui: &mut Ui, r: Rect, v: &Value, t: f32, mode: &str, filter: &str) {
    let level = if mode == "Falando" {
        (t * 13.).sin().abs() * 0.8 + (t * 5.).sin().abs() * 0.2
    } else {
        0.
    };
    draw(ui, r, v, t, mode, filter, level);
}

fn draw(ui: &mut Ui, r: Rect, v: &Value, t: f32, mode: &str, filter: &str, level: f32) {
    let p = ui.painter_at(r);
    // A clipped preview still reserves its layout space and updates its live meter.
    if !p.clip_rect().is_positive() {
        return;
    }
    let scale = face_scale(r, v);
    if scale <= 0. {
        return;
    }
    let n = |key, d| num(v, key, d);
    let pct = |key| n(key, 100.) / 100.;
    let flag = |key: &str| v[key] == true;
    let full = v["presentation"] == "complete";
    let profile = flag("useProfileColors");
    let col = |key: &str| {
        let v = color(v[key].as_str().unwrap_or("#00e3f8"));
        let (a, b, c) = (v.r(), v.g(), v.b());
        match filter {
            "washed" => Color32::from_rgb(a / 3 + 91, b / 3 + 91, c / 3 + 91),
            "warm" => Color32::from_rgb(a.saturating_add(54), b, c / 2),
            "rgb565" => Color32::from_rgb(a & 248, b & 252, c & 248),
            _ => v,
        }
    };
    let a = if profile && v["profileEye"].is_string() {
        col("profileEye")
    } else {
        col("primaryColor")
    };
    let b = if profile && v["profileLip"].is_string() {
        col("profileLip")
    } else {
        col("secondaryColor")
    };
    let tint = |k: &str, c| {
        if flag(&format!("use{k}")) {
            col(&format!("tint{k}"))
        } else {
            c
        }
    };
    let motion = n("animationIntensity", 1.)
        * match v["motionStyle"].as_str() {
            Some("calm") => 0.45,
            Some("expressive") => 1.35,
            _ => 1.,
        };
    let m = if v["gestureMode"] == "off" { "" } else { mode };
    let talk = mode == "Falando" && level > 0.;
    let listen = m == "Ouvindo";
    let pulse = (t * TAU * 1000. / n("pulseTime", 1600.)).sin() * motion * pct("pulse");
    let glow = n("glowIntensity", 1.) * (1. + pulse * 0.15);
    let center = r.center() + vec2(0., (t * 1.35).sin() * 3. * motion * pct("breath") * scale);
    let bg = if full {
        match v["background"].as_str() {
            Some("matrix") => 0x031a11,
            Some("sunset") => 0x241020,
            Some("nebula") => 0x130d29,
            Some("midnight") => 0x030810,
            _ => 0x041221,
        }
    } else if filter == "washed" {
        0x191919
    } else {
        0
    };
    p.rect_filled(
        r,
        6.,
        Color32::from_rgb((bg >> 16) as u8, (bg >> 8) as u8, bg as u8),
    );
    let stroke = |w: f32, c| Stroke::new((w * scale).max(0.55), c);
    let part = |id: &str| {
        let x = &v["parts"][id];
        (
            vec2(num(x, "x", 0.), num(x, "y", 0.)) * scale,
            num(x, "size", 1.),
            num(x, "angle", 0.),
            x["hidden"] != true,
        )
    };
    if full {
        let shell = Shell::profile(v);
        let radius = 420. * shell.ratio;
        let (off, size, _, show) = part("Halo");
        if flag("showGrid") {
            for i in -16..=16 {
                let d = i as f32 * 44. * scale;
                p.vline(center.x + d, r.y_range(), stroke(1., dim(a, 0.085)));
                p.hline(r.x_range(), center.y + d, stroke(1., dim(a, 0.085)));
            }
        }
        if flag("showHalo") && show {
            for i in 1..=6 {
                p.circle_filled(
                    center + off,
                    scale * size * (400. + i as f32 * 34.),
                    dim(a, 0.023 * glow),
                );
            }
        }
        if flag("showRings") {
            for i in [470., 496., 570.] {
                p.circle_stroke(center, scale * (i + 2. * pulse), stroke(2., dim(a, 0.28)));
            }
        }
        if flag("showParticles") {
            for i in 1..33 {
                let j = i as f32;
                p.circle_filled(
                    pos2(
                        r.left() + r.width() * (j * 0.3043).fract(),
                        r.bottom() - r.height() * (j * 0.731 + t * motion * 0.014).fract(),
                    ),
                    scale * 1.8,
                    dim(b, 0.5),
                );
            }
        }
        let (off, size, tilt, show) = part("Shoulders");
        let rot = emath::Rot2::from_angle(tilt.to_radians());
        if !shell.legacy && flag("showShoulders") && show {
            for s in [-1., 1.] {
                p.line_segment(
                    [
                        center + off + rot * vec2(s * 152., radius - 80.) * scale * size,
                        center + off + rot * vec2(s * 645., radius + 26.) * scale * size,
                    ],
                    stroke(8., dim(b, 0.44)),
                );
            }
        }
        let plate = |width: f32, fill, border| {
            p.add(Shape::convex_polygon(
                shell.outline(center, width * scale),
                fill,
                border,
            ));
        };
        if shell.legacy {
            plate(
                840.,
                Color32::from_rgb(15, 24, 38),
                stroke(3., dim(Color32::WHITE, 0.25)),
            );
            let cap = center - vec2(0., radius * 0.87) * scale;
            let half = vec2(94., 0.) * scale;
            p.line_segment(
                [cap - half, cap + half],
                stroke(10., dim(Color32::WHITE, 0.12)),
            );
            for index in -3..=3 {
                let x = index as f32;
                let bottom = center + vec2(x * 25., radius * 0.8) * scale;
                let height = (10. + level * (42. - x.abs() * 6.)) * scale;
                p.line_segment(
                    [bottom, bottom - vec2(0., height)],
                    stroke(9., dim(a, 0.28 + level * 0.6)),
                );
            }
            for side in [-1., 1.] {
                let c = if side < 0. { b } else { a };
                let pos = center + vec2(245. * side, radius * 0.16) * scale;
                for i in 0..4 {
                    let d = i as f32 * 7.;
                    let span = vec2(44. + d, 0.) * scale;
                    p.line_segment(
                        [pos - span, pos + span],
                        stroke(16. + d, dim(c, 0.04 + level * 0.024)),
                    );
                }
            }
        } else {
            plate(
                840.,
                Color32::from_rgb(20, 35, 49),
                stroke(4., dim(a, 0.7 * glow)),
            );
            plate(
                805.,
                Color32::from_rgb(5, 12, 24),
                stroke(3., dim(Color32::WHITE, 0.22)),
            );
            plate(
                766.,
                Color32::from_rgb(2, 7, 14),
                stroke(3., dim(a, 0.23 * glow)),
            );
            let (off, size, tilt, show) = part("Ears");
            if show {
                for side in [-1., 1.] {
                    let pos = center + off + vec2(side * 375., 0.) * scale;
                    let rot = emath::Rot2::from_angle(tilt.to_radians());
                    for i in -2..=2 {
                        let y = i as f32 * 20.;
                        let c = pos + rot * vec2(0., y) * scale * size;
                        let d = rot * vec2(12. - y.abs() * 0.15, 0.) * scale * size;
                        p.line_segment([c - d, c + d], stroke(6., dim(a, 0.75)));
                    }
                }
            }
        }
        let (off, size, tilt, show) = part("Nose");
        if show {
            let pos = center + off + vec2(0., 28.) * scale;
            let rot = emath::Rot2::from_angle(tilt.to_radians());
            let points = if shell.legacy {
                [(0., -24.), (0., 0.), (0., 35.)]
            } else {
                [(-9., 1.), (0., -9.), (9., 1.)]
            };
            p.add(Shape::line(
                points
                    .map(|(x, y)| pos + rot * vec2(x, y) * scale * size)
                    .to_vec(),
                stroke(3., dim(a, 0.45)),
            ));
        }
    }
    let blink = if n("blink", 100.) > 0. && motion > 0. {
        let phase = (t * pct("blink") + 1.7) % 4.1;
        (1. - (phase - 2.05).abs() * 9.).max(0.)
    } else {
        0.
    };

    for s in [-1., 1.] {
        let (eye, brow) = if s < 0. {
            ("LeftEye", "LeftBrow")
        } else {
            ("RightEye", "RightBrow")
        };
        let (offset, k, tilt, visible) = part(eye);
        let c = tint(eye, a);
        let e = center + vec2(s * 205., -43.) * scale + offset;
        let w = 133. * scale * k * n("eyeScale", 1.) * pct("eyeWidth");
        let h = (1. - blink * 0.947)
            * 49.
            * scale
            * k
            * n("eyeScale", 1.)
            * pct("eyeHeight")
            * if listen { 1.11 } else { 1. };
        let rot = emath::Rot2::from_angle((tilt + s * n("eyeTilt", 0.)).to_radians());
        let pt = |x, y| e + rot * vec2(x * w, y * h);
        let style = v["eyeStyle"].as_str().unwrap_or("orb");
        if visible {
            if style == "minimal" || style == "pixel" || style == "digital" {
                let count = match style {
                    "pixel" => 5,
                    "digital" => 11,
                    _ => 1,
                };
                for i in 0..count {
                    let x = (2. * i as f32 + 1.) / count as f32 - 1.;
                    let u = pt(x, 0.);
                    let ht = if count == 1 {
                        0.48
                    } else {
                        (1.1 - x.abs() * 0.75) * pct("iris")
                    };
                    p.rect_filled(
                        Rect::from_center_size(u, vec2(w * 1.75 / count as f32, h * ht)),
                        if count == 1 { 24. } else { 2. },
                        c,
                    );
                }
            } else {
                let points = |lower: bool| {
                    (0..=28)
                        .map(|j| {
                            let x = j as f32 / 14. - 1.;
                            let f = match style {
                                "capsule" => (1. - x.powi(6)).sqrt(),
                                "anime" => (1. - x * x) * (1. + s * x * 0.38),
                                _ => (1. - x * x) * (1. + 0.17 * x * x),
                            };
                            pt(x, if lower { f } else { -f })
                        })
                        .collect::<Vec<_>>()
                };
                let top = points(false);
                let bottom = points(true);
                let mut path = top.clone();
                path.extend(bottom.iter().rev().copied().skip(1).take(27));
                p.add(Shape::convex_polygon(
                    path,
                    dim(c, n("glass", 13.) / 140.),
                    Stroke::NONE,
                ));
                if !flag("lightweight") {
                    p.add(Shape::line(top.clone(), stroke(11., dim(c, 0.09 * glow))));
                }
                if pct("rim") > 0. {
                    p.add(Shape::line(top, stroke(5. * pct("rim"), c)));
                }
                if pct("lower") > 0. {
                    p.add(Shape::line(bottom, stroke(3., dim(c, pct("lower") * 0.78))));
                }
            }
            if h > 6. && !matches!(style, "minimal" | "pixel" | "digital") {
                let (off, is, _, show) = part("Iris");
                let rad = (38. * scale * k * n("eyeScale", 1.) * pct("iris") * is).min(h * 0.94);
                let cx = if m == "Pensando" {
                    0.15
                } else {
                    (t * 1.8).sin() * 0.055 * motion * pct("travel")
                };
                let pos = pt(cx, 0.) + off;
                let ic = tint("Iris", c);
                if show {
                    for (fraction, alpha) in [(1.24, 0.08), (1.0, 0.19), (0.91, 0.17), (0.72, 0.16)]
                    {
                        p.circle_filled(pos, rad * fraction, dim(ic, alpha * glow));
                    }
                    p.circle_stroke(pos, rad * 0.63, stroke(1.5, dim(ic, 0.84)));
                    p.circle_filled(pos, rad * 0.56 * pct("pupil"), Color32::BLACK);
                    let th = stroke(3. * pct("ring"), ic);
                    p.circle_stroke(pos, rad, th);
                    if pct("outer") > 0. {
                        p.circle_stroke(pos, rad * 1.1, stroke(1.6, dim(ic, pct("outer") * glow)));
                    }
                    let count = n("sectors", 32.) as usize;
                    let sector_stroke = stroke(1., dim(ic, 0.58));
                    p.extend((0..count).map(|j| {
                        let d = Vec2::angled(j as f32 * TAU / count as f32) * rad;
                        Shape::LineSegment {
                            points: [pos + d * 0.71, pos + d * 0.9],
                            stroke: sector_stroke,
                        }
                    }));
                    p.circle_filled(
                        pos + vec2(0.26, -0.41) * rad,
                        rad * 0.105,
                        dim(Color32::WHITE, pct("reflection")),
                    );
                }
            }
        }
        let (off, size, tilt, show) = part(brow);
        if show {
            let brow_center = center
                + vec2(
                    s * 205.,
                    -43. - 89. * pct("browLift") - if listen { 14. } else { 0. },
                ) * scale
                + off;
            let rot = emath::Rot2::from_angle((tilt + s * n("browTilt", 0.)).to_radians());
            let width = pct("browWidth");
            let arch = n("arch", 10.);
            let pts = (0..=22)
                .map(|i| {
                    let x = i as f32 / 11. - 1.;
                    brow_center
                        + rot
                            * vec2(x * 112. * width, x * x * arch * 2. + s * x * 6.)
                            * (scale * size)
                })
                .collect();
            p.add(Shape::line(
                pts,
                stroke(5. * pct("browWeight"), tint(brow, c)),
            ));
        }
    }
    let (off, k, angle, visible) = part("Mouth");
    if visible {
        let lip = tint("Mouth", b);
        let r = emath::Rot2::from_angle(angle.to_radians());
        let mid = center + vec2(0., 103.) * scale + off;
        let jaw = level * 40.;
        let opening = pct("jaw");
        let width = pct("lipWidth");
        let smile = 1.65 * n("smile", 11.);
        let mouth_scale = scale * k * n("mouthScale", 1.);
        let lipline = |d: f32| {
            let bend = smile + d * jaw * opening;
            (0..=24)
                .map(|i| {
                    let x = i as f32 / 12. - 1.;
                    mid + r * vec2(x * 103. * width, (1. - x * x) * bend) * mouth_scale
                })
                .collect::<Vec<_>>()
        };
        let lo = lipline(1.);
        if talk && opening > 0. {
            let up = lipline(-0.75);
            // During quiet syllables both lips curve down. A single convex fill
            // would paint across the smile even when the opening is tiny.
            let fill = dim(lip, pct("lipFill"));
            if fill.a() > 0 {
                let mut mesh = epaint::Mesh::default();
                mesh.vertices.reserve(2 * lo.len());
                mesh.indices.reserve(6 * (lo.len() - 1));
                for (index, (&a, &b)) in up.iter().zip(&lo).enumerate() {
                    mesh.colored_vertex(a, fill);
                    mesh.colored_vertex(b, fill);
                    if index > 0 {
                        let i = 2 * index as u32;
                        mesh.add_triangle(i - 2, i, i - 1);
                        mesh.add_triangle(i - 1, i, i + 1);
                    }
                }
                p.add(mesh);
            }
            p.add(Shape::line(up, stroke(4., lip)));
        }
        p.add(Shape::line(lo, stroke(6. * pct("lipWeight"), lip)));
    }
}

#[cfg(test)]
#[path = "face_bench.rs"]
mod bench;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn iris_brow_and_lip_controls_follow_the_current_frame() {
        let ctx = Context::default();
        let rect = Rect::from_min_size(Pos2::ZERO, vec2(900., 490.));
        let mut profile = crate::lab::config::defaults();
        for (width, level, sectors, expected) in [(100, 0., 0, 368.625), (50, 0.5, 48, 381.125)] {
            profile["sectors"] = json!(sectors);
            profile["browWidth"] = json!(width);
            profile["arch"] = json!(15);
            profile["smile"] = json!(10);
            profile["lipWidth"] = json!(80);
            profile["mouthScale"] = json!(1.25);
            profile["jaw"] = json!(50);
            let output = ctx.run(RawInput::default(), |ctx| {
                let mut ui = Ui::new(
                    ctx.clone(),
                    Id::new("stage"),
                    UiBuilder::new().max_rect(rect),
                );
                draw(&mut ui, rect, &profile, 0., "Falando", "", level);
            });
            let lines = output
                .shapes
                .iter()
                .filter(|s| matches!(s.shape, Shape::LineSegment { .. }));
            assert_eq!(lines.count(), sectors * 2);
            let paths = |len| {
                output.shapes.iter().filter_map(move |s| match &s.shape {
                    Shape::Path(path) if path.points.len() == len => Some(&path.points),
                    _ => None,
                })
            };
            let brows: Vec<_> = paths(23).collect();
            assert_eq!(brows.len(), 2);
            let half = if width == 100 { 112. } else { 56. };
            assert_eq!(brows[0][0], pos2(245. - half, 149.));
            assert_eq!(brows[1][0], pos2(655. - half, 137.));
            let lips: Vec<_> = paths(25).collect();
            assert_eq!(lips.len(), if level == 0. { 1 } else { 2 });
            let lower = lips.last().unwrap();
            assert_eq!(lower[0], pos2(347., 348.));
            assert_eq!(lower[12], pos2(450., expected));
            if level > 0. {
                assert_eq!(lips[0][12], pos2(450., 359.25));
            }
        }
    }

    #[test]
    fn live_meter_smooths_syllables_and_resets_after_a_pause() {
        let peak = envelope((0., 0.), 0.03, 1.);
        assert!(peak > 0.6 && peak < 1.);
        let quiet = envelope((0.03, peak), 0.06, 0.);
        assert!(quiet > 0. && quiet < peak);
        assert_eq!(envelope((0.06, quiet), 0.5, 0.), 0.);
        assert_eq!(envelope((0., 0.), 0.5, f32::NAN), 0.);
    }

    #[test]
    fn full_shells_fit_the_stage_and_face_only_keeps_the_old_scale() {
        let viewport = Rect::from_min_size(Pos2::ZERO, vec2(900., 490.));
        for shape in ["soft-square", "oval", "round", "wide", "android", "shield"] {
            let mut v = json!({"faceShape":shape,"presentation":"face-only"});
            assert_eq!(face_scale(viewport, &v), 1.);
            v["presentation"] = json!("complete");
            for mode in ["legacy", "evolved"] {
                v["faceMode"] = json!(mode);
                let shell = Shell::profile(&v);
                let outline = shell.outline(viewport.center(), 840. * face_scale(viewport, &v));
                assert!(outline.iter().all(|p| viewport.contains(*p)));
                assert_eq!(shell.shield, shape == "shield" && mode == "evolved");
            }
        }
    }
}
