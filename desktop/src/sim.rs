use crate::{controls, face, lab::Lab};
use eframe::egui::*;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use windows_sys::Win32::System::{Memory::*, Threading::*};

struct Limits {
    mask: usize,
    ram: Option<(usize, usize, u32)>,
}
impl Limits {
    fn install(config: &Value, observed: &mut Value) -> Self {
        let mut restore = Self { mask: 0, ram: None };
        // Only this process is constrained. Preserve any restrictions set by its parent.
        unsafe {
            let h = GetCurrentProcess();
            let (mut proc, mut sys) = (0, 0);
            if GetProcessAffinityMask(h, &mut proc, &mut sys) != 0 {
                let mut mask = 0usize;
                for i in 0..usize::BITS {
                    let core = 1usize << i;
                    if core & proc != 0
                        && (mask.count_ones() as u64) < config["cores"].as_u64().unwrap_or(1)
                    {
                        mask |= core;
                    }
                }
                if mask != 0 && SetProcessAffinityMask(h, mask) != 0 {
                    restore.mask = proc;
                    observed["cores"] = json!(mask.count_ones());
                }
            }
            let (mut min, mut max, mut flags) = (0, 0, 0);
            if GetProcessWorkingSetSizeEx(h, &mut min, &mut max, &mut flags) != 0 {
                let mut budget = config["ramMB"].as_u64().unwrap_or(512) as usize * 1048576;
                if flags & QUOTA_LIMITS_HARDWS_MAX_ENABLE != 0 {
                    budget = budget.min(max);
                }
                if min <= budget
                    && SetProcessWorkingSetSizeEx(h, min, budget, QUOTA_LIMITS_HARDWS_MAX_ENABLE)
                        != 0
                {
                    restore.ram = Some((min, max, flags));
                    observed["workingSetLimitMiB"] = json!(budget / 1048576);
                }
            }
        }
        observed["pressureApplied"] = json!(restore.ram.is_some());
        restore
    }
}
impl Drop for Limits {
    fn drop(&mut self) {
        // The pseudo-handle belongs to this process and must not be closed.
        unsafe {
            let h = GetCurrentProcess();
            if self.mask != 0 && SetProcessAffinityMask(h, self.mask) == 0 {
                eprintln!("Falha ao restaurar afinidade");
            }
            if let Some((min, max, flags)) = self.ram {
                let flag = if flags & QUOTA_LIMITS_HARDWS_MAX_ENABLE != 0 {
                    QUOTA_LIMITS_HARDWS_MAX_ENABLE
                } else {
                    QUOTA_LIMITS_HARDWS_MAX_DISABLE
                };
                if SetProcessWorkingSetSizeEx(h, min, max, flag) == 0 {
                    eprintln!("Falha ao restaurar memória");
                }
            }
        }
    }
}
pub fn preset(n: usize) -> Value {
    let (ram, storage, cores, cpu, width, height, colors, stall) = match n {
        0 => (1536, 16, 4, 4, 1280, 800, "warm", 0),
        1 => (1024, 8, 2, 12, 800, 480, "washed", 90),
        2 => (512, 8, 1, 20, 640, 360, "rgb565", 160),
        _ => (512, 8, 1, 32, 480, 320, "washed", 400),
    };
    json!({"ramMB":ram,"storageGB":storage,"freeMB":32,"cores":cores,"cpu":cpu,"width":width,"height":height,"colors":colors,"stallMs":stall,"periodMs":1500})
}
#[derive(Default)]
pub struct Sim {
    limits: Option<Limits>,
    last_stall: Option<Instant>,
    last: Option<Instant>,
    frame: usize,
    times: Vec<f64>,
    stall_base: u64,
    changes: usize,
    previous: f64,
    pub report: Value,
}
impl Sim {
    pub fn setup(&mut self, l: &mut Lab) {
        if let Some(c) = &l.tablet {
            if self.limits.is_none() || l.observed["width"].is_null() {
                self.limits = None;
                l.observed = c.clone();
                l.observed["cores"] = json!(0);
                l.observed["stalls"] = json!(0);
                l.observed["blockedMs"] = json!(0);
                l.observed["colorsApplied"] = json!(u8::from(c["colors"] != "normal"));
                l.observed["cpuApplied"] = json!(true);
                self.limits = Some(Limits::install(c, &mut l.observed));
                self.last_stall = Some(Instant::now());
            }
        } else {
            self.limits = None;
            self.last_stall = None;
        }
        if l.render.is_none() {
            self.frame = 0;
            self.last = None;
            self.times.clear();
        }
    }
    pub fn delay(&mut self, l: &mut Lab, start: Instant) {
        let Some(cfg) = l.tablet.as_ref() else { return };
        // Model the measured UI work. Never scale time waiting for VSync or a deliberate stall.
        let delay = start
            .elapsed()
            .mul_f64(cfg["cpu"].as_f64().unwrap_or(1.) - 1.);
        std::thread::sleep(delay.min(Duration::from_millis(250)));
        let stall = cfg["stallMs"].as_u64().unwrap_or(0);
        let count = l.observed["stalls"].as_u64().unwrap_or(0);
        if stall > 0
            && count < 50
            && self.last_stall.is_some_and(|t| {
                t.elapsed().as_millis() >= cfg["periodMs"].as_u64().unwrap_or(3000) as u128
            })
        {
            self.last_stall = Some(Instant::now());
            std::thread::sleep(Duration::from_millis(stall));
            l.observed["stalls"] = json!(count + 1);
            l.observed["blockedMs"] = json!(stall * (count + 1));
        }
    }
    pub fn draw(&mut self, ui: &mut Ui, l: &mut Lab, t: f32) {
        let req = l.render.as_ref().unwrap();
        let n = req["frames"].as_u64().unwrap_or(80) as usize;
        let key = req["field"].as_str().unwrap_or("iris");
        let time = Instant::now();
        if self.frame == 10 {
            // Align the first stall to land inside the timed interval, even on fast monitors.
            self.stall_base = l.observed["stalls"].as_u64().unwrap_or(0);
            if let Some(cfg) = &l.tablet
                && cfg["stallMs"].as_u64().unwrap_or(0) > 0
            {
                let period = cfg["periodMs"].as_u64().unwrap_or(1500);
                self.last_stall = Some(time - Duration::from_millis(period.saturating_sub(100)));
            }
            self.changes = 0;
        }
        if self.frame >= 11
            && let Some(prev) = self.last
        {
            self.times
                .push(time.duration_since(prev).as_secs_f64() * 1000.);
        }
        self.last = Some(time);
        if self.times.len() >= n {
            let sum = self.times.iter().sum::<f64>();
            self.times.sort_by(f64::total_cmp);
            self.report = json!({"fps":(10000.*n as f64/sum).round()/10.,"frames":n,"changes":self.changes,"stalls":l.observed["stalls"].as_u64().unwrap_or(0).saturating_sub(self.stall_base),"durationMs":sum.round(),"medianMs":self.times[n/2].round(),"p95ms":self.times[(n*95).div_ceil(100)-1].round(),"maxMs":self.times[n-1].round(),"over50":self.times.iter().filter(|v|**v>50.).count()});
            l.finish_render(self.report.clone());
            self.last = None;
            self.frame = 0;
            self.times.clear();
            return;
        }
        let mut v = l.values.clone();
        let def = &controls::schema(false)[key];
        let lo = def["minimum"].as_f64().unwrap_or(0.);
        let hi = def["maximum"].as_f64().unwrap_or(100.);
        let f = (10 - (self.frame as i32 % 20 - 10).abs()) as f64 / 10.;
        let next = (lo + f * (hi - lo)).round();
        if self.frame >= 10 && self.previous != next {
            self.changes += 1;
        }
        self.previous = next;
        v[key] = json!(next);
        ui.heading(format!(
            "Medição  /  {key}   ·   {} de {n}",
            self.frame.saturating_sub(10)
        ));
        ui.add(ProgressBar::new(f as f32).desired_width(ui.available_width()));
        let r = ui.available_rect_before_wrap();
        let cfg = l.tablet.as_ref().unwrap_or(&Value::Null);
        let size = vec2(
            face::num(cfg, "width", r.width()),
            face::num(cfg, "height", r.height()),
        );
        let rect = Rect::from_center_size(r.center(), size * (r.size() / size).min_elem().min(1.));
        face::paint(
            ui,
            rect,
            &v,
            t,
            "Repouso",
            cfg["colors"].as_str().unwrap_or(""),
        );
        self.frame += 1;
    }
}
