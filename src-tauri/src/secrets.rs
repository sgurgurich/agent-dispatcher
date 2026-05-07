use anyhow::{anyhow, Result};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use crate::file_store;
use crate::keychain;

// Slot names — same identifiers regardless of which backend stores them.
pub const API_KEY: &str = "anthropic_api_key";
pub const OAUTH_TOKEN: &str = "claude_code_oauth_token";
pub const AUTH_MODE: &str = "auth_mode";
const ALL_SLOTS: &[&str] = &[API_KEY, OAUTH_TOKEN, AUTH_MODE];

const PREF_FILE: &str = "secrets-backend.txt";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Backend {
    Keychain,
    File,
}

impl Backend {
    fn label(self) -> &'static str {
        match self {
            Backend::Keychain => "keychain",
            Backend::File => "file",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "keychain" => Some(Backend::Keychain),
            "file" => Some(Backend::File),
            _ => None,
        }
    }
}

static DATA_DIR: OnceLock<PathBuf> = OnceLock::new();

pub fn init(data_dir: PathBuf) {
    let _ = DATA_DIR.set(data_dir);
}

fn data_dir() -> Result<&'static Path> {
    DATA_DIR
        .get()
        .map(PathBuf::as_path)
        .ok_or_else(|| anyhow!("secrets module not initialized"))
}

fn pref_path() -> Result<PathBuf> {
    Ok(data_dir()?.join(PREF_FILE))
}

pub fn current_backend() -> Backend {
    let path = match pref_path() {
        Ok(p) => p,
        Err(_) => return Backend::Keychain,
    };
    if !path.exists() {
        return Backend::Keychain;
    }
    let raw = std::fs::read_to_string(&path).unwrap_or_default();
    Backend::parse(raw.trim()).unwrap_or(Backend::Keychain)
}

/// Switch backends, migrating every known slot from the old backend to the
/// new one. The keychain backend may prompt the OS once per slot during the
/// final read; once migrated to file, no further prompts ever occur.
pub fn set_backend(target: Backend) -> Result<()> {
    let current = current_backend();
    if current == target {
        write_backend_pref(target)?;
        return Ok(());
    }
    for slot in ALL_SLOTS {
        if let Some(v) = get_via(current, slot)? {
            set_via(target, slot, &v)?;
            let _ = clear_via(current, slot);
        }
    }
    write_backend_pref(target)
}

fn write_backend_pref(b: Backend) -> Result<()> {
    let path = pref_path()?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&path, b.label())?;
    Ok(())
}

pub fn get(slot: &str) -> Result<Option<String>> {
    get_via(current_backend(), slot)
}

pub fn set(slot: &str, value: &str) -> Result<()> {
    set_via(current_backend(), slot, value)
}

pub fn clear(slot: &str) -> Result<()> {
    clear_via(current_backend(), slot)
}

fn get_via(b: Backend, slot: &str) -> Result<Option<String>> {
    match b {
        Backend::Keychain => keychain::get(slot),
        Backend::File => file_store::get(data_dir()?, slot),
    }
}

fn set_via(b: Backend, slot: &str, value: &str) -> Result<()> {
    match b {
        Backend::Keychain => keychain::set(slot, value),
        Backend::File => file_store::set(data_dir()?, slot, value),
    }
}

fn clear_via(b: Backend, slot: &str) -> Result<()> {
    match b {
        Backend::Keychain => keychain::clear(slot),
        Backend::File => file_store::clear(data_dir()?, slot),
    }
}
