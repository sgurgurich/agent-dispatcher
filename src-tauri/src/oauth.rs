use anyhow::{anyhow, Result};
use keyring::Entry;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

const CLAUDE_CLI_KEYRING_SERVICE: &str = "Claude Code-credentials";

#[derive(Debug, Deserialize)]
struct CredentialsFile {
    #[serde(rename = "claudeAiOauth")]
    claude_ai_oauth: Option<ClaudeAiOauth>,
}

#[derive(Debug, Deserialize)]
struct ClaudeAiOauth {
    #[serde(rename = "accessToken")]
    access_token: String,
    #[serde(rename = "expiresAt")]
    expires_at: Option<i64>,
    #[serde(rename = "subscriptionType")]
    subscription_type: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ImportedToken {
    pub access_token: String,
    pub expires_at: Option<i64>,
    pub subscription_type: Option<String>,
}

pub fn import_from_claude_cli() -> Result<ImportedToken> {
    let mut errors: Vec<String> = Vec::new();

    if let Some(json) = read_from_keyring(&mut errors) {
        return parse_credentials(&json);
    }

    let path = credentials_file_path()?;
    if path.exists() {
        let bytes = std::fs::read(&path)
            .map_err(|e| anyhow!("Failed to read {}: {e}", path.display()))?;
        return parse_credentials_bytes(&bytes);
    }
    errors.push(format!("no credentials file at {}", path.display()));

    Err(anyhow!(
        "Could not find Claude Code credentials. Tried:\n  - {}\n\nIf you signed in via `claude` recently, make sure you completed the login flow. If the OS keychain prompt was denied, run `claude` again and allow access.",
        errors.join("\n  - ")
    ))
}

fn read_from_keyring(errors: &mut Vec<String>) -> Option<String> {
    let user = match os_username() {
        Some(u) => u,
        None => {
            errors.push("could not resolve OS username for keyring lookup".to_string());
            return None;
        }
    };
    match Entry::new(CLAUDE_CLI_KEYRING_SERVICE, &user) {
        Ok(e) => match e.get_password() {
            Ok(v) => Some(v),
            Err(keyring::Error::NoEntry) => {
                errors.push(format!(
                    "no entry in OS keychain (service \"{}\", account \"{}\")",
                    CLAUDE_CLI_KEYRING_SERVICE, user
                ));
                None
            }
            Err(e) => {
                errors.push(format!("keychain read failed: {e}"));
                None
            }
        },
        Err(e) => {
            errors.push(format!("keychain entry init failed: {e}"));
            None
        }
    }
}

fn os_username() -> Option<String> {
    if let Ok(u) = std::env::var("USER") {
        if !u.is_empty() {
            return Some(u);
        }
    }
    if let Ok(u) = std::env::var("USERNAME") {
        if !u.is_empty() {
            return Some(u);
        }
    }
    if let Ok(u) = std::env::var("LOGNAME") {
        if !u.is_empty() {
            return Some(u);
        }
    }
    None
}

fn credentials_file_path() -> Result<PathBuf> {
    let home = dirs::home_dir().ok_or_else(|| anyhow!("Could not resolve home directory"))?;
    Ok(home.join(".claude").join(".credentials.json"))
}

fn parse_credentials(json: &str) -> Result<ImportedToken> {
    parse_credentials_bytes(json.as_bytes())
}

fn parse_credentials_bytes(bytes: &[u8]) -> Result<ImportedToken> {
    let parsed: CredentialsFile = serde_json::from_slice(bytes)
        .map_err(|e| anyhow!("Failed to parse credentials JSON: {e}"))?;
    let oauth = parsed
        .claude_ai_oauth
        .ok_or_else(|| anyhow!("No claudeAiOauth section in credentials"))?;
    Ok(ImportedToken {
        access_token: oauth.access_token,
        expires_at: oauth.expires_at,
        subscription_type: oauth.subscription_type,
    })
}
