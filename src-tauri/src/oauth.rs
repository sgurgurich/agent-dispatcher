use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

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

fn credentials_path() -> Result<PathBuf> {
    let home = dirs::home_dir().ok_or_else(|| anyhow!("Could not resolve home directory"))?;
    Ok(home.join(".claude").join(".credentials.json"))
}

pub fn import_from_claude_cli() -> Result<ImportedToken> {
    let path = credentials_path()?;
    if !path.exists() {
        return Err(anyhow!(
            "Claude Code credentials not found at {}. Install Claude Code CLI and run `claude` to log in.",
            path.display()
        ));
    }
    let bytes = std::fs::read(&path)
        .map_err(|e| anyhow!("Failed to read {}: {e}", path.display()))?;
    let parsed: CredentialsFile = serde_json::from_slice(&bytes)
        .map_err(|e| anyhow!("Failed to parse credentials JSON: {e}"))?;
    let oauth = parsed
        .claude_ai_oauth
        .ok_or_else(|| anyhow!("No claudeAiOauth section in credentials file"))?;
    Ok(ImportedToken {
        access_token: oauth.access_token,
        expires_at: oauth.expires_at,
        subscription_type: oauth.subscription_type,
    })
}
