#![windows_subsystem = "windows"]

use std::env;
use std::io::{self, BufRead, BufReader};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};

const NO_WINDOW: u32 = 0x0800_0000;
const URL: &str = "http://127.0.0.1:48763/";

fn open_window(url: &str) -> io::Result<()> {
    for folder in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
        if let Some(root) = env::var_os(folder) {
            for browser in [
                r"Google\Chrome\Application\chrome.exe",
                r"Microsoft\Edge\Application\msedge.exe",
            ] {
                let path = PathBuf::from(&root).join(browser);
                if path.is_file() {
                    let mut app = Command::new(path);
                    app.arg(format!("--app={url}")).arg("--no-first-run");
                    if env::args().nth(2).as_deref() == Some("--qa-window") {
                        // Test automation must never attach to the user's normal studio profile.
                        let profile = env::temp_dir().join(format!("rvqa-{}", std::process::id()));
                        std::fs::create_dir(&profile)?;
                        app.arg(format!("--user-data-dir={}", profile.display()))
                            .arg("--remote-debugging-port=0")
                            .arg("--no-default-browser-check")
                            .arg("--disable-background-networking")
                            .arg("--disable-component-update")
                            .arg("--disable-sync");
                    } else if let Some(home) = env::var_os("LOCALAPPDATA") {
                        let profile = PathBuf::from(home).join("RoboVoice").join(
                            if browser.contains("Edge") {
                                "Edge"
                            } else {
                                "Chrome"
                            },
                        );
                        app.arg(format!("--user-data-dir={}", profile.display()));
                    }
                    if app.spawn().is_ok() {
                        return Ok(());
                    }
                }
            }
        }
    }
    let system =
        PathBuf::from(env::var_os("SystemRoot").ok_or(io::ErrorKind::NotFound)?).join("System32");
    Command::new(system.join("rundll32.exe"))
        .args(["url.dll,FileProtocolHandler", url])
        .spawn()?;
    Ok(())
}

fn start() -> io::Result<()> {
    let exe = env::current_exe()?;
    let root = exe.parent().ok_or(io::ErrorKind::NotFound)?;
    let runtime = root.join("runtime");
    let mut child = Command::new(runtime.join("node.exe"))
        .current_dir(root)
        .arg(runtime.join("studio.cjs"))
        .env_remove("NODE_OPTIONS")
        .env_remove("NODE_PATH")
        .env("ROBOVOICE_PC", "1")
        .env(
            "ROBOVOICE_QA",
            if env::args().nth(2).as_deref() == Some("--qa-window") {
                "1"
            } else {
                "0"
            },
        )
        .env("NODE_ENV", "production")
        .creation_flags(NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let out = child.stdout.take().ok_or(io::ErrorKind::BrokenPipe)?;
    let mut line = String::new();
    BufReader::new(out).read_line(&mut line)?;
    if line.trim() != "READY" {
        return Err(io::Error::other("O servidor local não iniciou."));
    }
    let mode = env::args().nth(1);
    if mode.as_deref() == Some("--server") {
        return Ok(());
    }
    let suffix = if mode.as_deref() == Some("--tester") {
        "tester/"
    } else {
        ""
    };
    open_window(&format!("{URL}{suffix}"))
}

fn main() {
    if start().is_err() {
        if env::args().nth(1).as_deref() != Some("--server") {
            let message: Vec<u16> = "Não foi possível abrir o RoboVoice. Extraia o ZIP inteiro e confira se a porta 48763 está livre.\0".encode_utf16().collect();
            #[link(name = "user32")]
            unsafe extern "system" {
                fn MessageBoxW(
                    window: usize,
                    text: *const u16,
                    title: *const u16,
                    flags: u32,
                ) -> i32;
            }
            // Both strings are terminated and live until the modal window closes.
            unsafe {
                MessageBoxW(0, message.as_ptr(), std::ptr::null(), 16);
            }
        }
        std::process::exit(1);
    }
}
