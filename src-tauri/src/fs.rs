use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use anyhow::{anyhow, Result};
use serde::Serialize;

use crate::db::Db;

const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const SKIP_DIR_NAMES: &[&str] = &[".git", "node_modules", ".DS_Store"];

#[derive(Debug, Serialize)]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[derive(Debug, Serialize)]
pub struct FileContent {
    pub path: String,
    pub content: String,
    pub size: u64,
    pub truncated: bool,
}

pub fn read_dir(db: &Db, project_id: &str, path: &str) -> Result<Vec<DirEntry>> {
    let cwd = resolve_cwd(db, project_id)?;
    let target = canonicalize_within(&cwd, Path::new(path))?;
    if !target.is_dir() {
        return Err(anyhow!("path is not a directory"));
    }

    let mut entries = Vec::new();
    for entry in fs::read_dir(&target)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().to_string();
        if SKIP_DIR_NAMES.contains(&name.as_str()) {
            continue;
        }
        let metadata = entry.metadata()?;
        entries.push(DirEntry {
            name,
            path: entry.path().to_string_lossy().to_string(),
            is_dir: metadata.is_dir(),
        });
    }

    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });

    Ok(entries)
}

pub fn read_file(db: &Db, project_id: &str, path: &str) -> Result<FileContent> {
    let cwd = resolve_cwd(db, project_id)?;
    let target = canonicalize_within(&cwd, Path::new(path))?;

    let metadata = fs::metadata(&target)?;
    if metadata.is_dir() {
        return Err(anyhow!("path is a directory"));
    }
    let size = metadata.len();

    let f = fs::File::open(&target)?;
    let mut bytes = Vec::new();
    f.take(MAX_FILE_BYTES).read_to_end(&mut bytes)?;

    let scan = &bytes[..bytes.len().min(8192)];
    if scan.contains(&0u8) {
        return Err(anyhow!("file appears to be binary"));
    }

    Ok(FileContent {
        path: target.to_string_lossy().to_string(),
        content: String::from_utf8_lossy(&bytes).into_owned(),
        size,
        truncated: size > MAX_FILE_BYTES,
    })
}

fn resolve_cwd(db: &Db, project_id: &str) -> Result<PathBuf> {
    let project = db
        .get_project(project_id)?
        .ok_or_else(|| anyhow!("project not found"))?;
    Ok(PathBuf::from(&project.cwd).canonicalize()?)
}

fn canonicalize_within(root: &Path, requested: &Path) -> Result<PathBuf> {
    let target = if requested.as_os_str().is_empty() {
        root.to_path_buf()
    } else if requested.is_absolute() {
        requested.canonicalize()?
    } else {
        root.join(requested).canonicalize()?
    };

    if !target.starts_with(root) {
        return Err(anyhow!("path escapes project cwd"));
    }
    Ok(target)
}
