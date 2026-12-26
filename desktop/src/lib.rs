//! A configuração é do computador. Não há senha no pacote nem em arquivos do perfil.
use rand::{RngCore, rngs::OsRng};
use subtle::ConstantTimeEq;
use windows_sys::{
    Win32::{System::Registry::*, UI::Shell::IsUserAnAdmin},
    core::w,
};

fn machine_key() -> Vec<u16> {
    "SOFTWARE\\RoboVoice\\Laboratorio\0"
        .encode_utf16()
        .collect()
}
const VALUE: *const u16 = w!("ScryptV1");
const SALT: usize = 24;
type Record = [u8; SALT + 32];

pub fn administrator() -> bool {
    // Consulta o token do processo. A gravação ainda exige as permissões do HKLM.
    unsafe { IsUserAnAdmin() != 0 }
}

fn read(root: HKEY, key: &[u16]) -> Option<Record> {
    let mut data = [0; SALT + 32];
    let mut len = data.len() as u32;
    if key.last() != Some(&0) {
        return None;
    }
    // A chave termina em NUL e len limita a escrita ao tamanho do buffer.
    let status = unsafe {
        RegGetValueW(
            root,
            key.as_ptr(),
            VALUE,
            RRF_RT_REG_BINARY,
            std::ptr::null_mut(),
            data.as_mut_ptr().cast(),
            &mut len,
        )
    };
    (status == 0 && len as usize == data.len()).then_some(data)
}

fn write(root: HKEY, key: &[u16], record: &Record) -> Result<(), String> {
    if key.last() != Some(&0) {
        return Err("Chave de registro inválida.".into());
    }
    // Um único valor evita leituras parciais durante uma troca de senha.
    let status = unsafe {
        RegSetKeyValueW(
            root,
            key.as_ptr(),
            VALUE,
            REG_BINARY,
            record.as_ptr().cast(),
            record.len() as u32,
        )
    };
    if status != 0 {
        return Err(format!("O Windows recusou a gravação (código {status})."));
    }
    if read(root, key).as_ref() != Some(record) {
        return Err("Não foi possível confirmar a configuração.".into());
    }
    Ok(())
}

fn derive(password: &str, salt: &[u8]) -> Option<Record> {
    if password.trim().chars().count() < 12 || password.chars().count() > 128 {
        return None;
    }
    let mut record = [0; SALT + 32];
    record[..SALT].copy_from_slice(salt);
    let params = scrypt::Params::new(15, 8, 1, 32).ok()?;
    scrypt::scrypt(password.as_bytes(), salt, &params, &mut record[SALT..]).ok()?;
    Some(record)
}

fn create(password: &str, again: &str) -> Result<Record, String> {
    if password != again {
        return Err("As senhas não coincidem.".into());
    }
    let mut salt = [0; SALT];
    OsRng
        .try_fill_bytes(&mut salt)
        .map_err(|_| "Falha ao gerar dados aleatórios.")?;
    derive(password, &salt).ok_or_else(|| "Use de 12 a 128 caracteres.".into())
}

fn verify(record: &Record, password: &str) -> bool {
    derive(password, &record[..SALT]).is_some_and(|actual| bool::from(actual.ct_eq(record)))
}

pub fn configure(password: &str, again: &str) -> Result<(), String> {
    if !administrator() {
        return Err("Abra RoboVoice-Admin.exe como administrador.".into());
    }
    write(
        HKEY_LOCAL_MACHINE,
        &machine_key(),
        &create(password, again)?,
    )
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Access(Record);
impl Access {
    pub fn current() -> Option<Self> {
        read(HKEY_LOCAL_MACHINE, &machine_key()).map(Self)
    }
    pub fn accepts(self, password: &str) -> bool {
        verify(&self.0, password)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn permission_and_confirmation() {
        assert!(create("abc", "abc").is_err());
        assert!(create("senha diferente", "outra").is_err());
        if !administrator() {
            assert!(configure("exemplo local de teste", "exemplo local de teste").is_err());
        }
    }

    #[test]
    fn isolated_registry_round_trip_and_rotation() {
        let key: Vec<u16> = format!("Software\\RoboVoiceTeste-{:016x}\0", OsRng.next_u64())
            .encode_utf16()
            .collect();
        let root = HKEY_CURRENT_USER;
        assert!(read(root, &key).is_none());
        let first = "palavra de teste 1";
        let second = "palavra de teste 2";
        let old = create(first, first).unwrap();
        write(root, &key, &old).unwrap();
        let stored = read(root, &key).unwrap();
        assert!(verify(&stored, first));
        assert!(!verify(&stored, second));
        let new = create(second, second).unwrap();
        write(root, &key, &new).unwrap();
        let stored = read(root, &key).unwrap();
        // Somente a chave de teste aleatória criada nesta execução.
        assert_eq!(unsafe { RegDeleteKeyW(root, key.as_ptr()) }, 0);
        assert_ne!(&stored[..SALT], &old[..SALT]);
        assert!(!verify(&stored, first));
        assert!(verify(&stored, second));
        assert!(read(root, &key).is_none());
    }
}
