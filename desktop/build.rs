mod photo_build;
mod voice_build;
fn main() {
    voice_build::build_voice();
    photo_build::build_photo();
}
