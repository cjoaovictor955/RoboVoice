use rand::RngCore;
use std::io::{Read, Write};
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut password = String::new();
    std::io::stdin().take(1024).read_to_string(&mut password)?;
    let password = password.trim_end_matches(['\r', '\n']);
    if password.is_empty() || password.chars().count() > 128 {
        return Err("Use de 1 a 128 caracteres.".into());
    }
    let mut salt = [0u8; 24];
    rand::rngs::OsRng
        .try_fill_bytes(&mut salt)
        .map_err(|_| "Gerador indisponível")?;
    let salt = hex(&salt);
    let mut digest = [0u8; 32];
    scrypt::scrypt(
        password.as_bytes(),
        salt.as_bytes(),
        &scrypt::Params::new(14, 8, 1, 32).unwrap(),
        &mut digest,
    )
    .map_err(|_| "Falha no verificador")?;
    std::fs::File::create_new(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("lock.json"))?
        .write_all(
            serde_json::to_string(&serde_json::json!({"salt":salt,"digest":hex(&digest)}))?
                .as_bytes(),
        )?;
    Ok(())
}
