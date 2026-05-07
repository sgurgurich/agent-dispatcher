use anyhow::{anyhow, Result};
use parking_lot::Mutex;
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

// Non-secret application preferences. Stored as a single JSON file in the
// app data directory. Secrets belong in `secrets.rs`.

pub const SUMMARY_MODEL: &str = "summary_model";

const FILE_NAME: &str = "prefs.json";

static DATA_DIR: OnceLock<PathBuf> = OnceLock::new();
static CACHE: Mutex<Option<Map<String, Value>>> = Mutex::new(None);

pub fn init(data_dir: PathBuf) {
    let _ = DATA_DIR.set(data_dir);
}

fn data_dir() -> Result<&'static Path> {
    DATA_DIR
        .get()
        .map(PathBuf::as_path)
        .ok_or_else(|| anyhow!("prefs module not initialized"))
}

fn file_path() -> Result<PathBuf> {
    Ok(data_dir()?.join(FILE_NAME))
}

fn load() -> Map<String, Value> {
    let path = match file_path() {
        Ok(p) => p,
        Err(_) => return Map::new(),
    };
    if !path.exists() {
        return Map::new();
    }
    let raw = std::fs::read_to_string(&path).unwrap_or_default();
    serde_json::from_str(&raw).unwrap_or_default()
}

fn save(map: &Map<String, Value>) -> Result<()> {
    let path = file_path()?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&path, serde_json::to_string_pretty(map)?)?;
    Ok(())
}

pub fn get(key: &str) -> Option<String> {
    let mut cache = CACHE.lock();
    if cache.is_none() {
        *cache = Some(load());
    }
    cache
        .as_ref()
        .and_then(|m| m.get(key).and_then(|v| v.as_str().map(String::from)))
}

pub fn set(key: &str, value: &str) -> Result<()> {
    let mut cache = CACHE.lock();
    if cache.is_none() {
        *cache = Some(load());
    }
    let map = cache.as_mut().unwrap();
    map.insert(key.to_string(), Value::String(value.to_string()));
    save(map)
}
