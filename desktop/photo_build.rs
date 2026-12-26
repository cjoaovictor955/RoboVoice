pub fn build_photo() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    println!("cargo:rerun-if-changed=native/photo.cpp");
    cc::Build::new()
        .cpp(true)
        .file("native/photo.cpp")
        .flag("/std:c++20")
        .flag("/EHsc")
        .flag("/utf-8")
        .flag("/GS")
        .compile("rvphoto");
    // Only the COM runtime and GUIDs are linked. The capture DLLs are optional.
    for library in ["ole32", "uuid", "mfuuid"] {
        println!("cargo:rustc-link-lib={library}");
    }
}
