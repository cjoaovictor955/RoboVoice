//! An authenticated loopback endpoint for the existing stdio adapter.
//! Each enabled session owns its listener, token, request channel and stop flag.
use rand::{RngCore, rngs::OsRng};
use serde_json::{Value, json};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, SocketAddrV4, TcpListener, TcpStream},
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, SyncSender},
    },
    thread,
    time::{Duration, Instant},
};

const MAX_REQUEST: u64 = 8192;
const MAX_CLIENTS: usize = 8;
const SESSION_TIME: Duration = Duration::from_secs(8 * 3600);

pub(super) struct Request {
    pub name: String,
    pub args: Value,
    pub when: Instant,
    pub reply: SyncSender<Value>,
}

pub(super) struct Bridge {
    pub incoming: Receiver<Request>,
    path: PathBuf,
    port: u16,
    stop: Arc<AtomicBool>,
    listener: Option<thread::JoinHandle<()>>,
    expires: Instant,
}

impl Bridge {
    pub fn start(path: PathBuf) -> io::Result<Self> {
        let folder = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
        fs::create_dir_all(folder)?;
        if path.exists() {
            let info = fs::symlink_metadata(&path)?;
            if !info.is_file() || info.len() > 2048 {
                return Err(io::ErrorKind::AlreadyExists.into());
            }
            let old: Value = serde_json::from_reader(File::open(&path)?.take(2048))?;
            let port = old["port"]
                .as_u64()
                .and_then(|v| u16::try_from(v).ok())
                .ok_or(io::ErrorKind::InvalidData)?;
            if TcpStream::connect_timeout(
                &SocketAddrV4::new(Ipv4Addr::LOCALHOST, port).into(),
                Duration::from_millis(80),
            )
            .is_ok()
            {
                return Err(io::ErrorKind::AddrInUse.into());
            }
            fs::remove_file(&path)?;
        }
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        listener.set_nonblocking(true)?;
        let port = listener.local_addr()?.port();
        let mut secret = [0; 32];
        OsRng
            .try_fill_bytes(&mut secret)
            .map_err(|_| io::ErrorKind::Other)?;
        let token: String = secret.iter().map(|b| format!("{b:02x}")).collect();
        let mut file = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&path)?;
        let (tx, incoming) = mpsc::sync_channel(MAX_CLIENTS);
        let stop = Arc::new(AtomicBool::new(false));
        let expires = Instant::now() + SESSION_TIME;
        let mut this = Bridge {
            incoming,
            path,
            port,
            stop: stop.clone(),
            expires,
            listener: None,
        };
        writeln!(file, "{}", json!({"port":port, "token":token}))?;
        drop(file);
        this.listener = Some(
            thread::Builder::new()
                .name("rv-mcp".into())
                .spawn(move || {
                    let mut clients = Vec::new();
                    while !stop.load(Ordering::Acquire) && Instant::now() < expires {
                        clients.retain(|t: &thread::JoinHandle<()>| !t.is_finished());
                        match listener.accept() {
                            Ok((stream, addr))
                                if addr.ip().is_loopback() && clients.len() < MAX_CLIENTS =>
                            {
                                let (token, tx, stop) = (token.clone(), tx.clone(), stop.clone());
                                if let Ok(t) = thread::Builder::new()
                                    .name("rv-request".into())
                                    .spawn(move || {
                                        let _ = serve(stream, &token, tx, &stop, expires);
                                    })
                                {
                                    clients.push(t);
                                }
                            }
                            Ok(_) => (),
                            Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                                thread::sleep(Duration::from_millis(15))
                            }
                            Err(_) => break,
                        }
                    }
                    stop.store(true, Ordering::Release);
                })?,
        );
        Ok(this)
    }

    pub fn live(&self) -> bool {
        !self.stop.load(Ordering::Acquire) && Instant::now() < self.expires
    }
}

impl Drop for Bridge {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        // Closing the listener before returning lets a new session bind immediately.
        if let Some(listener) = self.listener.take() {
            let _ = listener.join();
        }
        // A newer process may already own discovery. Never remove its record.
        let metadata = File::open(&self.path)
            .ok()
            .and_then(|f| serde_json::from_reader::<_, Value>(f.take(2048)).ok());
        if metadata.is_some_and(|v| v["port"] == self.port) {
            let _ = fs::remove_file(&self.path);
        }
    }
}

fn serve(
    mut stream: TcpStream,
    token: &str,
    tx: SyncSender<Request>,
    stop: &AtomicBool,
    expires: Instant,
) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(2)))?;
    stream.set_write_timeout(Some(Duration::from_secs(1)))?;
    let deadline = Instant::now() + Duration::from_secs(2);
    let mut reader = BufReader::new(&stream);
    let mut line = Vec::new();
    while line.len() <= MAX_REQUEST as usize && !stop.load(Ordering::Acquire) {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Ok(());
        }
        stream.set_read_timeout(Some(remaining))?;
        let data = reader.fill_buf()?;
        if data.is_empty() {
            return Ok(());
        }
        let count = data
            .iter()
            .position(|&b| b == b'\n')
            .map_or(data.len(), |end| end + 1);
        line.extend_from_slice(&data[..count]);
        reader.consume(count);
        if line.ends_with(b"\n") {
            break;
        }
    }
    if line.len() > MAX_REQUEST as usize || !line.ends_with(b"\n") {
        return Ok(());
    }
    let mut data: Value = serde_json::from_slice(&line)?;
    if data["token"].as_str() != Some(token)
        || stop.load(Ordering::Acquire)
        || Instant::now() >= expires
    {
        return Ok(());
    }
    let name = data["name"]
        .as_str()
        .ok_or(io::ErrorKind::InvalidInput)?
        .to_owned();
    let (reply, rx) = mpsc::sync_channel(1);
    let item = Request {
        name,
        args: data["args"].take(),
        when: Instant::now(),
        reply,
    };
    let result = if tx.try_send(item).is_err() {
        json!({"error":"Laboratório ocupado."})
    } else {
        rx.recv_timeout(Duration::from_secs(13))
            .unwrap_or_else(|_| json!({"error":"O laboratório não respondeu a tempo."}))
    };
    if !stop.load(Ordering::Acquire) && Instant::now() < expires {
        writeln!(stream, "{result}")?;
    }
    Ok(())
}
