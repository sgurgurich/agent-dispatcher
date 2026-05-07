use anyhow::Result;
use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

const FILE_NAME: &str = "secrets.json";

fn path(data_dir: &Path) -> PathBuf {
    data_dir.join(FILE_NAME)
}

fn load(data_dir: &Path) -> Result<Map<String, Value>> {
    let p = path(data_dir);
    if !p.exists() {
        return Ok(Map::new());
    }
    let bytes = fs::read(&p)?;
    let v: Value = serde_json::from_slice(&bytes)?;
    match v {
        Value::Object(m) => Ok(m),
        _ => Ok(Map::new()),
    }
}

fn save(data_dir: &Path, m: &Map<String, Value>) -> Result<()> {
    let p = path(data_dir);
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_vec_pretty(m)?;
    fs::write(&p, &json)?;
    let _ = restrict_perms(&p);
    Ok(())
}

#[cfg(unix)]
fn restrict_perms(p: &Path) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    let mut perms = fs::metadata(p)?.permissions();
    perms.set_mode(0o600);
    fs::set_permissions(p, perms)
}

#[cfg(not(unix))]
fn restrict_perms(_p: &Path) -> std::io::Result<()> {
    // Windows: file in app data dir is already user-isolated by ACL.
    Ok(())
}

pub fn get(data_dir: &Path, slot: &str) -> Result<Option<String>> {
    let m = load(data_dir)?;
    Ok(m.get(slot).and_then(|v| v.as_str()).map(String::from))
}

pub fn set(data_dir: &Path, slot: &str, value: &str) -> Result<()> {
    let mut m = load(data_dir)?;
    m.insert(slot.to_string(), Value::String(value.to_string()));
    save(data_dir, &m)
}

pub fn clear(data_dir: &Path, slot: &str) -> Result<()> {
    let mut m = load(data_dir)?;
    m.remove(slot);
    save(data_dir, &m)
}
