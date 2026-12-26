pub fn build_voice() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    for file in [
        "native/voice.cpp",
        "native/voice_media.h",
        "native/voice_fx.h",
        "native/rvdsp.h",
    ] {
        println!("cargo:rerun-if-changed={file}");
    }
    cc::Build::new()
        .cpp(true)
        .file("native/voice.cpp")
        .flag("/std:c++20")
        .flag("/EHsc")
        .flag("/utf-8")
        .flag("/GS")
        .compile("rvvoice");
    for lib in ["sapi", "ole32", "uuid", "winmm", "mfuuid"] {
        println!("cargo:rustc-link-lib={lib}");
    }
}
