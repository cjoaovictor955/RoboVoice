//! Native laboratory. The application thread exclusively owns the controls and job history.
use serde_json::{Value, json};
use std::time::{Duration, Instant};

#[cfg(test)]
#[path = "lab_tests.rs"]
mod tests;

#[path = "lab_bridge.rs"]
mod bridge;
#[path = "lab_config.rs"]
pub(crate) mod config;
#[path = "lab_worker.rs"]
mod worker;
use config::{catalog, filters_ok, merged, valid};
use std::{
    collections::VecDeque,
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, SyncSender},
    },
};

struct Job {
    id: u64,
    target: &'static str,
    name: String,
    action: String,
    args: Value,
    ready: Instant,
    expires: Instant,
    remote: bool,
    reply: Option<SyncSender<Value>>,
}

impl Job {
    fn status(&self, state: &str) -> Value {
        json!({"id":self.id,"action":self.action,"target":self.target,"state":state})
    }
}

struct Active {
    job: Job,
    cancel: Arc<AtomicBool>,
    result: Option<Receiver<Value>>,
    started: Instant,
    intervals: Vec<f64>,
}

pub struct Lab {
    pub values: Value,
    pub metrics: Value,
    pub results: Value,
    pub last: Value,
    pub tablet: Option<Value>,
    pub observed: Value,
    pub paused: bool,
    pub render: Option<Value>,
    pub events: Vec<String>,
    bridge: Option<bridge::Bridge>,
    remote_tablet: bool,
    root: PathBuf,
    queue: VecDeque<Job>,
    current: Option<Active>,
    history: VecDeque<Value>,
    snapshot: Option<Value>,
    next_id: u64,
    started: Instant,
    previous: Instant,
    sampled: Instant,
    frames: VecDeque<f64>,
    timeline: VecDeque<Value>,
    render_result: Value,
}

impl Default for Lab {
    fn default() -> Self {
        Self::new()
    }
}

fn error(message: &str) -> Value {
    json!({"error":message})
}
fn elapsed_ms(span: Duration) -> f64 {
    span.as_secs_f64() * 1000.0
}

fn numeric(data: &Value) -> Value {
    let mut output = json!({});
    if let Some(entries) = data.as_object() {
        for (k, v) in entries {
            if (v.is_number() || v.is_boolean())
                && k.len() <= 40
                && output.as_object().is_some_and(|o| o.len() < 40)
            {
                output[k] = v.clone();
            }
        }
    }
    output
}

fn frame_stats(frames: &[f64]) -> Value {
    if frames.is_empty() {
        return json!({});
    }
    let mut sorted = frames.to_vec();
    sorted.sort_unstable_by(f64::total_cmp);
    let p95 = sorted[(sorted.len() * 95).div_ceil(100) - 1];
    let mean = sorted.iter().sum::<f64>() / sorted.len() as f64;
    json!({"frameP95Ms":p95,"fps":1000./mean.max(0.001),"maxMs":sorted.last(),
        "latencyMs":sorted[sorted.len()/2],"latencyP95Ms":p95})
}

impl Lab {
    pub fn new() -> Self {
        let now = Instant::now();
        let root = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(PathBuf::from))
            .unwrap_or_default();
        Self {
            values: config::defaults(),
            metrics: json!({"paused":0}),
            results: Value::Null,
            last: Value::Null,
            tablet: None,
            observed: json!({}),
            paused: false,
            render: None,
            events: Vec::new(),
            bridge: None,
            remote_tablet: false,
            root,
            queue: VecDeque::new(),
            current: None,
            history: VecDeque::new(),
            snapshot: None,
            next_id: 1,
            started: now,
            previous: now,
            sampled: now,
            frames: VecDeque::new(),
            timeline: VecDeque::new(),
            render_result: json!({}),
        }
    }

    pub fn log(&mut self, line: impl Into<String>) {
        if self.events.len() >= 100 {
            self.events.remove(0);
        }
        self.events.push(format!(
            "+{}s · {}",
            self.started.elapsed().as_secs(),
            line.into()
        ));
    }

    pub fn busy(&self) -> bool {
        self.current.is_some() || !self.queue.is_empty()
    }
    pub fn mcp_enabled(&self) -> bool {
        self.bridge.as_ref().is_some_and(bridge::Bridge::live)
    }

    pub fn enable_mcp(&mut self) -> Result<(), String> {
        if self.mcp_enabled() {
            return Ok(());
        }
        self.disable_mcp();
        let home = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .ok_or_else(|| "Perfil local do Windows indisponível.".to_owned())?;
        self.bridge = Some(
            bridge::Bridge::start(home.join("RoboVoice").join("bridge.json")).map_err(|_| {
                "Não foi possível abrir o MCP. Verifique se já existe uma sessão ativa.".to_owned()
            })?,
        );
        self.log("MCP local ativo até o bloqueio do painel.");
        Ok(())
    }

    pub fn disable_mcp(&mut self) {
        if self.bridge.take().is_some() {
            self.queue.retain(|job| !job.remote);
            if self.current.as_ref().is_some_and(|task| task.job.remote) {
                self.complete(error("MCP encerrado."), "cancelled");
            }
            if self.remote_tablet {
                self.call("studio_tablet_close", json!({}));
            }
            self.log("MCP local encerrado.");
        }
    }

    fn tablet_status(&self) -> Value {
        json!({"running":self.tablet.is_some(),"config":self.tablet,"observed":numeric(&self.observed),
            "native":true,"cpuApplied":self.observed["cpuApplied"],"pressureApplied":self.observed["pressureApplied"]})
    }

    pub fn call(&mut self, name: &str, args: Value) -> Value {
        self.handle(name, args, None)
    }

    fn handle(&mut self, name: &str, args: Value, reply: Option<SyncSender<Value>>) -> Value {
        if !valid(name, &args) {
            return error("Comando ou parâmetros inválidos.");
        }
        let remote = reply.is_some();
        let args = merged(&json!({}), &args);
        match name {
            "studio_status" => {
                return json!({"version":env!("CARGO_PKG_VERSION"),"uptimeSec":self.started.elapsed().as_secs(),
                "serverMB":worker::memory()["rssMiB"],"pending":self.queue.len(),"panel":true,"renderer":true,
                "tools":catalog().len(),"mcp":self.mcp_enabled()});
            }
            "studio_settings" => {
                return if valid("studio_configure", &self.values) && filters_ok(&self.values) {
                    self.values.clone()
                } else {
                    error("Revise os ajustes do painel.")
                };
            }
            "studio_metrics" => {
                return json!({"metrics":numeric(&self.metrics),"ageMs":self.sampled.elapsed().as_millis(),
                "studio":numeric(&self.metrics)});
            }
            "studio_results" => return json!({"suite":self.results,"render":self.render_result}),
            "studio_timeline" => {
                let count = args["limit"].as_u64().unwrap_or(30) as usize;
                return json!({"samples":self.timeline.iter().skip(self.timeline.len().saturating_sub(count)).collect::<Vec<_>>()});
            }
            "studio_command" | "studio_cancel" => {
                return self.find_job(args["id"].as_u64().unwrap_or(0), name == "studio_cancel");
            }
            "studio_tablet" => {
                if self.tablet.is_some()
                    || self.render.is_some()
                    || self.queue.iter().any(|job| job.target == "editor")
                {
                    return error("Encerre a simulação ou medição atual.");
                }
                self.tablet = Some(merged(&config::tablet_defaults(), &args));
                self.remote_tablet = remote;
                self.observed = json!({});
                self.log("Simulação de tablet iniciada.");
                return self.tablet_status();
            }
            "studio_tablet_close" => {
                self.tablet = None;
                self.remote_tablet = false;
                self.observed = json!({});
                if self
                    .current
                    .as_ref()
                    .is_some_and(|task| task.job.target == "tablet")
                {
                    self.complete(error("Simulação encerrada."), "cancelled");
                }
                let mut i = 0;
                while i < self.queue.len() {
                    if self.queue[i].target == "tablet" {
                        if let Some(job) = self.queue.remove(i) {
                            self.record(job, "cancelled", Value::Null);
                        }
                    } else {
                        i += 1;
                    }
                }
                self.log("Simulação encerrada.");
                return self.tablet_status();
            }
            "studio_tablet_status" => return self.tablet_status(),
            "studio_storage" if self.tablet.is_none() => return error("Abra o tablet simulado."),
            "studio_configure" => {
                let proposed = merged(&self.values, &args);
                if args.as_object().is_none_or(|m| m.is_empty()) || !filters_ok(&proposed) {
                    return error("Confira os filtros e a taxa de amostragem.");
                }
            }
            _ => (),
        }
        let direct = !matches!(
            name,
            "studio_configure"
                | "studio_snapshot"
                | "studio_restore"
                | "studio_suite"
                | "studio_run"
                | "studio_render"
                | "studio_storage"
        );
        if self.queue.len() >= 8 || (remote && direct && self.busy()) {
            return error("Laboratório ocupado. Aguarde o teste atual.");
        }
        let id = self.next_id;
        self.next_id += 1;
        let target = if matches!(name, "studio_render" | "studio_storage") {
            if self.tablet.is_some() {
                "tablet"
            } else {
                "editor"
            }
        } else {
            "panel"
        };
        let now = Instant::now();
        let action = args["action"]
            .as_str()
            .unwrap_or_else(|| name.trim_start_matches("studio_"))
            .to_owned();
        let job = Job {
            id,
            target,
            name: name.to_owned(),
            action,
            args,
            // Give stdio clients a cancellation window, independent of the egui redraw rate.
            ready: now + Duration::from_millis(if remote && !direct { 450 } else { 0 }),
            expires: now + Duration::from_secs(16),
            remote,
            reply: if direct { reply } else { None },
        };
        self.queue.push_back(job);
        if direct && remote {
            Value::Null
        } else {
            json!({"id":id,"queued":true,"expiresInMs":16000})
        }
    }

    fn find_job(&mut self, id: u64, cancel: bool) -> Value {
        if let Some(idx) = self.queue.iter().position(|job| job.id == id) {
            if !cancel {
                return self.queue[idx].status("queued");
            }
            if let Some(job) = self.queue.remove(idx) {
                let response = job.status("cancelled");
                self.record(job, "cancelled", Value::Null);
                return response;
            }
        }
        if cancel {
            return error("A ação já saiu da fila.");
        }
        if let Some(active) = self.current.as_ref().filter(|active| active.job.id == id) {
            return active.job.status("running");
        }
        self.history
            .iter()
            .find(|record| record["id"] == id)
            .cloned()
            .unwrap_or_else(|| error("Comando fora do histórico."))
    }

    fn record(&mut self, job: Job, state: &str, result: Value) {
        let mut status = job.status(state);
        let action = match state {
            "done" => "Concluído",
            "cancelled" => "Cancelado",
            "expired" => "Expirado",
            _ => "Falhou",
        };
        self.log(format!("{action} · {} #{}", job.action, job.id));
        self.last = result.clone();
        status["result"] = result.clone();
        if let Some(reply) = job.reply {
            let _ = reply.try_send(result);
        }
        if self.history.len() >= 100 {
            self.history.pop_front();
        }
        self.history.push_back(status);
    }

    fn complete(&mut self, result: Value, state: &str) {
        if let Some(active) = self.current.take() {
            self.render = None;
            active.cancel.store(true, Ordering::Release);
            self.record(active.job, state, result);
        }
    }

    pub fn finish_render(&mut self, result: Value) {
        if self
            .current
            .as_ref()
            .is_none_or(|active| active.job.name != "studio_render")
        {
            return;
        }
        let clean = numeric(&result);
        if result.get("error").is_some() || clean.as_object().is_none_or(|v| v.is_empty()) {
            self.complete(error("Não foi possível medir a prévia."), "failed");
        } else {
            self.render_result = clean.clone();
            self.complete(clean, "done");
        }
    }

    fn start(&mut self, job: Job) {
        let cancel = Arc::new(AtomicBool::new(false));
        let mut active = Active {
            job,
            cancel: cancel.clone(),
            result: None,
            started: Instant::now(),
            intervals: Vec::new(),
        };
        let job = &mut active.job;
        job.expires = active.started
            + Duration::from_secs(if job.name == "studio_render" { 120 } else { 10 });
        let immediate = match job.action.as_str() {
            "snapshot" => {
                if valid("studio_configure", &self.values) && filters_ok(&self.values) {
                    self.snapshot = Some(self.values.clone());
                    Some(json!({"saved":true}))
                } else {
                    Some(error("Verifique os ajustes antes da cópia."))
                }
            }
            "restore" => Some(if let Some(data) = &self.snapshot {
                self.values = data.clone();
                json!({"restored":true})
            } else {
                error("Ainda não há cópia dos ajustes.")
            }),
            "configure" => {
                let proposed = merged(&self.values, &job.args);
                Some(
                    if valid("studio_configure", &proposed) && filters_ok(&proposed) {
                        self.values = proposed;
                        json!({"applied":true,"changed":job.args.as_object().map(|o|o.len())})
                    } else {
                        error("Combinação de parâmetros inválida.")
                    },
                )
            }
            "pause" | "resume" => {
                self.paused = job.action == "pause";
                self.frames.clear();
                self.metrics["paused"] = json!(u8::from(self.paused));
                Some(json!({"paused":self.paused}))
            }
            "reset-metrics" => {
                self.frames.clear();
                self.timeline.clear();
                self.metrics = json!({"paused":u8::from(self.paused)});
                self.sampled = Instant::now();
                Some(json!({"reset":true}))
            }
            "storage" => {
                let free = self.tablet.as_ref().and_then(|v| v["freeMB"].as_u64());
                let size = job.args["sizeMB"].as_u64().unwrap_or(0);
                Some(if let Some(free) = free {
                    json!({"wouldFit":u8::from(size<=free),"freeMB":free,"sizeMB":size})
                } else {
                    error("Tablet inativo.")
                })
            }
            "render" => {
                self.render = Some(
                    json!({"id":job.id,"field":job.args["field"].as_str().unwrap_or("iris"),
                    "frames":job.args["frames"].as_u64().unwrap_or(80),"target":job.target}),
                );
                None
            }
            "event_loop" | "latency" => None,
            _ => {
                let (tx, rx) = mpsc::sync_channel(1);
                let root = self.root.clone();
                let action = job.action.clone();
                let mut args = job.args.clone();
                if !job.remote && job.action == "analyze-tone" {
                    args["signal"] = self.values["signal"].clone();
                    args["duration"] = self.values["duration"].clone();
                }
                if job.name == "studio_run" && job.action == "benchmark" {
                    args =
                        json!({"rate":self.values["rate"],"seconds":self.values["suiteSeconds"]});
                }
                let settings = self.values.clone();
                let frames = frame_stats(self.frames.make_contiguous());
                let deadline = job.expires;
                let child = std::thread::Builder::new()
                    .name("rv-diagnostic".into())
                    .spawn(move || {
                        let work = worker::Work {
                            root,
                            cancel,
                            deadline,
                        };
                        let output = work
                            .execute(&action, &args, &settings, &frames)
                            .unwrap_or_else(error);
                        let _ = tx.try_send(output);
                    });
                if child.is_ok() {
                    active.result = Some(rx);
                    None
                } else {
                    Some(error("Não foi possível iniciar a tarefa."))
                }
            }
        };
        if let Some(value) = immediate {
            let state = if value.get("error").is_some() {
                "failed"
            } else {
                "done"
            };
            self.record(active.job, state, value);
        } else {
            self.current = Some(active);
        }
    }

    fn poll_active(&mut self, interval: f64) {
        let Some(task) = self.current.as_mut() else {
            return;
        };
        if task.job.expires <= Instant::now() {
            self.complete(error("Tempo do teste esgotado."), "expired");
            return;
        }
        let result = if let Some(rx) = &task.result {
            match rx.try_recv() {
                Ok(v) => v,
                Err(mpsc::TryRecvError::Empty) => return,
                Err(mpsc::TryRecvError::Disconnected) => error("O teste foi interrompido."),
            }
        } else if task.job.action == "render" {
            return;
        } else {
            task.intervals.push(interval);
            let duration = elapsed_ms(task.started.elapsed());
            let latency = task.job.action == "latency";
            if (latency && task.intervals.len() < 5)
                || (!latency && duration < task.job.args["durationMs"].as_f64().unwrap_or(250.0))
            {
                return;
            }
            let mut data = frame_stats(&task.intervals);
            data["durationMs"] = json!(duration);
            data["samples"] = json!(task.intervals.len());
            data
        };
        if result.get("error").is_some() {
            self.complete(result, "failed");
            return;
        }
        match task.job.action.as_str() {
            "suite" => self.results = result.clone(),
            "analyze-tone" | "benchmark" | "probe" => {
                if result.get("sourceHz").is_none()
                    && task.job.action == "analyze-tone"
                    && let Some(metrics) = self.metrics.as_object_mut()
                {
                    metrics.remove("sourceHz");
                }
                self.metrics = merged(&self.metrics, &numeric(&result));
                self.sampled = Instant::now();
            }
            "latency" => {
                self.metrics["latencyMs"] = result["latencyMs"].clone();
            }
            _ => (),
        }
        self.complete(result, "done");
    }

    /// Call once per egui frame. No file or audio processing on the rendering thread.
    pub fn tick(&mut self) {
        let now = Instant::now();
        let interval = elapsed_ms(now.saturating_duration_since(self.previous));
        self.previous = now;
        if self.bridge.as_ref().is_some_and(|bridge| !bridge.live()) {
            self.disable_mcp();
        }
        for _ in 0..8 {
            let Some(incoming) = self
                .bridge
                .as_ref()
                .and_then(|b| b.incoming.try_recv().ok())
            else {
                break;
            };
            if incoming.when.elapsed() > Duration::from_secs(2) {
                let _ = incoming.reply.try_send(error("O painel está ocupado."));
                continue;
            }
            let result = self.handle(&incoming.name, incoming.args, Some(incoming.reply.clone()));
            if !result.is_null() {
                let _ = incoming.reply.try_send(result);
            }
        }
        self.poll_active(interval);
        if self.current.is_none()
            && self.queue.front().is_some_and(|j| j.ready <= now)
            && let Some(job) = self.queue.pop_front()
        {
            if now >= job.expires {
                self.record(job, "expired", error("O comando não iniciou a tempo."));
            } else {
                self.start(job);
            }
        }
        if !self.paused {
            if self.frames.len() >= 240 {
                self.frames.pop_front();
            }
            self.frames.push_back(interval);
            if now.saturating_duration_since(self.sampled) >= Duration::from_secs(1) {
                let stats = frame_stats(self.frames.make_contiguous());
                self.metrics["fps"] = stats["fps"].clone();
                self.metrics["frameP95Ms"] = stats["frameP95Ms"].clone();
                // Report the slowest frame's excess over a 60 Hz display budget.
                self.metrics["lagMs"] =
                    json!((stats["maxMs"].as_f64().unwrap_or(0.) - 1000. / 60.).max(0.));
                self.metrics["rssMiB"] = worker::memory()["rssMiB"].clone();
                self.sampled = now;
                if self.timeline.len() >= 60 {
                    self.timeline.pop_front();
                }
                let mut sample = numeric(&self.metrics);
                sample["timeMs"] = json!(self.started.elapsed().as_millis());
                self.timeline.push_back(sample);
            }
        }
    }
}

impl Drop for Lab {
    fn drop(&mut self) {
        if let Some(task) = &self.current {
            task.cancel.store(true, Ordering::Release);
        }
        self.bridge = None;
    }
}
