use std::{env, path::PathBuf, process::Command};

fn main() {
    // O executável de testes do computador não pode vincular objetos WASM.
    if env::var("CARGO_CFG_TARGET_ARCH").as_deref() != Ok("wasm32") {
        return;
    }
    // O adaptador usa a arena após __heap_base para PCM, texto e movimento.
    // O núcleo é iterativo. Não reserve a pilha padrão de 1 MiB em cada
    // instância (página e worker de síntese).
    println!("cargo:rustc-link-arg=-zstack-size=131072");
    println!("cargo:rerun-if-env-changed=ROBOVOICE_ZIG");
    for name in ["studio", "pcm"] {
        compile(name);
    }
}

fn compile(name: &str) {
    let source = format!("src/{name}.cpp");
    println!("cargo:rerun-if-changed={source}");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join(format!("{name}.o"));
    let zig = env::var_os("ROBOVOICE_ZIG").unwrap_or_else(|| "zig".into());
    let status = Command::new(zig)
        .args([
            "c++",
            "-target",
            "wasm32-freestanding",
            "-mcpu=baseline",
            "-std=c++17",
            "-O3",
            "-g0",
            "-ffp-contract=off",
            "-fno-exceptions",
            "-fno-rtti",
            "-Wall",
            "-Wextra",
            "-Werror",
            "-c",
            &source,
            "-o",
        ])
        .arg(&out)
        .status()
        .expect("Instale Zig 0.14.1 no PATH ou defina ROBOVOICE_ZIG");
    assert!(status.success(), "Erro ao compilar {source}");
    println!("cargo:rustc-link-arg={}", out.display());
}
