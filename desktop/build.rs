mod photo_build;
mod voice_build;
use std::{env, fs, path::PathBuf, process::Command};

fn windows_icon() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    println!("cargo:rerun-if-changed=native/robovoice.ico");
    println!("cargo:rerun-if-env-changed=WindowsSdkDir");
    let sdk = env::var_os("WindowsSdkDir")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            PathBuf::from(env::var_os("ProgramFiles(x86)").expect("Instale o Windows SDK"))
                .join("Windows Kits/10")
        });
    let rc = fs::read_dir(sdk.join("bin"))
        .expect("Windows SDK ausente")
        .filter_map(Result::ok)
        .map(|entry| entry.path().join("x64/rc.exe"))
        .filter(|path| path.is_file())
        .max()
        .expect("Instale o compilador de recursos do Windows SDK x64");
    let out = PathBuf::from(env::var_os("OUT_DIR").expect("OUT_DIR ausente"));
    let script = out.join("robovoice.rc");
    let resource = out.join("robovoice.res");
    fs::write(&script, "1 ICON \"native/robovoice.ico\"\r\n").expect("Erro ao preparar o ícone");
    let status = Command::new(rc)
        .args(["/nologo", "/fo"])
        .arg(&resource)
        .arg(&script)
        .status()
        .expect("Falha ao iniciar rc.exe");
    assert!(status.success(), "Falha ao compilar o ícone do RoboVoice");
    println!("cargo:rustc-link-arg-bins={}", resource.display());
}

fn main() {
    windows_icon();
    voice_build::build_voice();
    photo_build::build_photo();
}
