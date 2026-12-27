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

fn chat_models() {
    let catalog = "../src/utils/providers.json";
    println!("cargo:rerun-if-changed={catalog}");
    let providers: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(catalog).expect("Catálogo da IA ausente"))
            .expect("Catálogo da IA inválido");
    let mut output = String::from("pub const CHAT: [(&str, &str, &str); 4] = [\n");
    // A ordem também indexa o cofre de chaves já instalado.
    for (id, endpoint) in [
        ("groq", "https://api.groq.com/openai/v1/chat/completions"),
        ("cerebras", "https://api.cerebras.ai/v1/chat/completions"),
        (
            "openrouter",
            "https://openrouter.ai/api/v1/chat/completions",
        ),
        (
            "gemini",
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        ),
    ] {
        let service = &providers[id];
        let label = service["shortName"].as_str().expect("Nome da IA ausente");
        let default = service["defaultModel"].as_str().expect("Modelo ausente");
        let models = service["models"]
            .as_array()
            .expect("Lista de modelos ausente");
        assert!(
            !default.is_empty() && models.iter().any(|v| v["id"] == default),
            "Modelo padrão desconhecido para {id}"
        );
        output.push_str(&format!("({label:?}, {default:?}, {endpoint:?}),\n"));
    }
    output.push_str("];\n");
    let path = PathBuf::from(env::var_os("OUT_DIR").expect("OUT_DIR")).join("chat_models.rs");
    fs::write(path, output).expect("Falha ao gerar modelos de IA");
}

fn main() {
    chat_models();
    windows_icon();
    voice_build::build_voice();
    photo_build::build_photo();
}
