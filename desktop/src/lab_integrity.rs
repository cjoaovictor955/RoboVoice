//! Verify only files found by walking the private package. Never use a path supplied
//! by the manifest for opening a file. No credentials, file names or hashes leave this module.
use super::{Measured, Work};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File},
    io::Read,
    os::windows::fs::MetadataExt,
    path::Path,
};

const MANIFEST: &str = "runtime/integrity.json";
const LOCK: &str = "runtime/lock.json";
const INVALID: &str = "Inventário do pacote ausente ou inválido.";
const REPARSE_POINT: u32 = 0x400;

#[derive(Default)]
struct Counts {
    checked: usize,
    changed: usize,
    unexpected: usize,
    invalid: usize,
    entries: usize,
}

fn safe(name: &str) -> bool {
    name.len() <= 512
        && name.split('/').all(|s| {
            !s.is_empty()
                && !s.ends_with(['.', ' '])
                && !s
                    .chars()
                    .any(|c| c.is_control() || "\\:*?\"<>|".contains(c))
        })
}

fn scan(
    work: &Work,
    dir: &Path,
    depth: usize,
    expected: &mut BTreeMap<String, String>,
    count: &mut Counts,
) -> Measured<()> {
    if depth > 16 {
        return Err(INVALID);
    }
    for entry in fs::read_dir(dir).map_err(|_| INVALID)? {
        work.check()?;
        count.entries += 1;
        if count.entries > 8192 {
            return Err(INVALID);
        }
        let path = entry.map_err(|_| INVALID)?.path();
        let name = path
            .strip_prefix(&work.root)
            .map_err(|_| INVALID)?
            .to_str()
            .ok_or(INVALID)?
            .replace('\\', "/");
        let meta = path.symlink_metadata().map_err(|_| INVALID)?;
        if !safe(&name) || meta.file_attributes() & REPARSE_POINT != 0 {
            count.invalid += 1;
            continue;
        }
        if meta.is_dir() {
            scan(work, &path, depth + 1, expected, count)?;
            continue;
        }
        if !meta.is_file() {
            count.invalid += 1;
            continue;
        }
        if name.eq_ignore_ascii_case(MANIFEST) || name.eq_ignore_ascii_case(LOCK) {
            continue;
        }
        let Some(digest) = expected.remove(&name) else {
            count.unexpected += 1;
            continue;
        };
        let mut hash = Sha256::new();
        let mut file = File::open(path).map_err(|_| INVALID)?;
        let mut buf = [0u8; 32768];
        loop {
            work.check()?;
            let size = file.read(&mut buf).map_err(|_| INVALID)?;
            if size == 0 {
                break;
            }
            hash.update(&buf[..size]);
        }
        count.checked += 1;
        if !digest.eq_ignore_ascii_case(&format!("{:x}", hash.finalize())) {
            count.changed += 1;
        }
    }
    Ok(())
}

pub(super) fn verify(work: &Work) -> Measured<Value> {
    if !work.root.is_absolute() {
        return Err(INVALID);
    }
    let dir = work
        .root
        .join("runtime")
        .symlink_metadata()
        .map_err(|_| INVALID)?;
    if !dir.is_dir() || dir.file_attributes() & REPARSE_POINT != 0 {
        return Err(INVALID);
    }
    let file = work.root.join(MANIFEST);
    let meta = file.symlink_metadata().map_err(|_| INVALID)?;
    if !meta.is_file() || meta.file_attributes() & REPARSE_POINT != 0 || meta.len() > 1048576 {
        return Err(INVALID);
    }
    let mut raw = Vec::new();
    File::open(file)
        .map_err(|_| INVALID)?
        .take(1048576)
        .read_to_end(&mut raw)
        .map_err(|_| INVALID)?;
    let mut expected: BTreeMap<String, String> =
        serde_json::from_slice(raw.strip_prefix(&[239, 187, 191]).unwrap_or(&raw))
            .map_err(|_| INVALID)?;
    let total = expected.len();
    if total > 4096
        || [
            "RoboVoice.exe",
            "RoboVoice-MCP.exe",
            "runtime/rvtool.exe",
            "runtime/rvdsp.dll",
        ]
        .iter()
        .any(|p| !expected.contains_key(*p))
    {
        return Err(INVALID);
    }
    let mut seen = HashSet::new();
    for (name, hash) in &expected {
        if !safe(name)
            || name.eq_ignore_ascii_case(MANIFEST)
            || name.eq_ignore_ascii_case(LOCK)
            || !seen.insert(name.to_lowercase())
            || hash.len() != 64
            || !hash.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err(INVALID);
        }
    }
    let mut count = Counts::default();
    scan(work, &work.root, 0, &mut expected, &mut count)?;
    let ok =
        expected.is_empty() && count.changed == 0 && count.invalid == 0 && count.unexpected == 0;
    Ok(
        json!({"ok":ok,"expected":total,"checked":count.checked,"changed":count.changed,
        "unexpected":count.unexpected,"invalid":count.invalid,"missing":expected.len()}),
    )
}
