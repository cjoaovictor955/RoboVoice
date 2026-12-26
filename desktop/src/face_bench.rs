use super::*;
use serde_json::json;
use std::time::Instant;

fn report(name: &str, stage: &str, shapes: usize, mut samples: Vec<u128>) {
    samples.sort_unstable();
    let frames = samples.len();
    println!(
        "{name} {stage} frames={frames} shapes={shapes} p50={}ns p95={}ns",
        samples[frames.div_ceil(2) - 1],
        samples[(frames * 95).div_ceil(100) - 1]
    );
}

#[test]
#[ignore = "manual profile grid benchmark, run in release mode with --ignored --nocapture"]
fn benchmark_profile_grid() {
    const WARMUP: usize = 60;
    const FRAMES: usize = 600;
    let defaults = crate::lab::config::defaults();
    let look = crate::preset(&defaults, 0);
    let presets: [Value; crate::PRESETS.len()] =
        std::array::from_fn(|i| crate::preset(&defaults, i));
    let custom: Vec<_> = (1..=50)
        .map(|i| {
            let mut v = look.clone();
            v["name"] = json!(format!("Perfil {i}"));
            v
        })
        .collect();
    for count in [0, 50] {
        let ctx = Context::default();
        let rect = Rect::from_min_size(Pos2::ZERO, vec2(800., 480.));
        let mut grid_ns = Vec::with_capacity(FRAMES);
        let mut mesh_ns = Vec::with_capacity(FRAMES);
        let mut shapes = 0;
        for i in 0..WARMUP + FRAMES {
            let offset = if count == 0 {
                0.
            } else {
                (i as i32 % 120 - 60).abs() as f32 * 48.
            };
            let start = Instant::now();
            let output = ctx.run(
                RawInput {
                    screen_rect: Some(rect),
                    time: Some(i as f64 / 60.),
                    ..Default::default()
                },
                |ctx| {
                    CentralPanel::default().show(ctx, |ui| {
                        ScrollArea::vertical()
                            .vertical_scroll_offset(offset)
                            .show(ui, |ui| {
                                crate::App::profile_grid(
                                    ui,
                                    &presets,
                                    &custom[..count],
                                    &look,
                                    i as f32 / 60.,
                                );
                            });
                    });
                },
            );
            let grid = start.elapsed();
            let n = output.shapes.len();
            let start = Instant::now();
            let primitives = ctx.tessellate(output.shapes, output.pixels_per_point);
            let mesh = start.elapsed();
            assert!(!primitives.is_empty());
            if i >= WARMUP {
                shapes += n;
                grid_ns.push(grid.as_nanos());
                mesh_ns.push(mesh.as_nanos());
            }
        }
        let total = grid_ns
            .iter()
            .zip(&mesh_ns)
            .map(|(draw, mesh)| draw + mesh)
            .collect();
        let name = format!("custom={count}");
        report(&name, "grid", shapes, grid_ns);
        report(&name, "tessellate", shapes, mesh_ns);
        report(&name, "total", shapes, total);
    }
}

#[test]
#[ignore = "manual CPU benchmark, run in release mode with --ignored --nocapture"]
fn benchmark_face() {
    const WARMUP: usize = 300;
    const FRAMES: usize = 3000;
    let defaults = crate::lab::config::defaults();
    let tablet = crate::sim::preset(2);
    let size = vec2(num(&tablet, "width", 0.), num(&tablet, "height", 0.));
    let filter = tablet["colors"].as_str().unwrap();
    let editor = crate::preset(&defaults, 0);
    let mut full = editor.clone();
    full["presentation"] = json!("complete");
    let mut hidden = editor.clone();
    hidden["parts"] =
        json!({"LeftBrow":{"hidden":true},"RightBrow":{"hidden":true},"Mouth":{"hidden":true}});
    for (name, mut settings, size, mode, filter) in [
        ("tablet", defaults, size, "Repouso", filter),
        ("editor", editor, vec2(800., 480.), "Falando", ""),
        ("complete", full, vec2(800., 480.), "Falando", ""),
        ("hidden", hidden, vec2(800., 480.), "Falando", ""),
    ] {
        let ctx = Context::default();
        let rect = Rect::from_min_size(Pos2::ZERO, size);
        let mut draw_ns = Vec::with_capacity(FRAMES);
        let mut mesh_ns = Vec::with_capacity(FRAMES);
        let mut shapes = 0;
        for i in 0..WARMUP + FRAMES {
            let t = i as f32 / 60.;
            let step = 10 - (i as i32 % 20 - 10).abs();
            settings["iris"] = json!((50. + 6.5 * step as f32).round());
            ctx.begin_pass(RawInput {
                screen_rect: Some(rect),
                ..Default::default()
            });
            let mut ui = Ui::new(
                ctx.clone(),
                Id::new("stage"),
                UiBuilder::new().max_rect(rect),
            );
            let start = Instant::now();
            paint(&mut ui, rect, &settings, t, mode, filter);
            let draw = start.elapsed();
            drop(ui);
            let output = ctx.end_pass();
            let count = output.shapes.len();
            let start = Instant::now();
            let primitives = ctx.tessellate(output.shapes, output.pixels_per_point);
            let mesh = start.elapsed();
            assert!(!primitives.is_empty());
            if i >= WARMUP {
                shapes += count;
                draw_ns.push(draw.as_nanos());
                mesh_ns.push(mesh.as_nanos());
            }
        }
        report(name, "paint", shapes, draw_ns);
        report(name, "tessellate", shapes, mesh_ns);
    }
}
