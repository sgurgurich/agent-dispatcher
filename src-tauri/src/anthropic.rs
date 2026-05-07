use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};

use crate::secrets;

const MODELS_ENDPOINT: &str = "https://api.anthropic.com/v1/models?limit=100";
const ANTHROPIC_VERSION: &str = "2023-06-01";

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Model {
    pub id: String,
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ModelsResponse {
    data: Vec<Model>,
}

pub async fn list_models() -> Result<Vec<Model>> {
    let mode = secrets::get(secrets::AUTH_MODE)?
        .unwrap_or_else(|| "api_key".to_string());

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()?;

    let mut req = client
        .get(MODELS_ENDPOINT)
        .header("anthropic-version", ANTHROPIC_VERSION);

    match mode.as_str() {
        "oauth" => {
            let token = secrets::get(secrets::OAUTH_TOKEN)?
                .ok_or_else(|| anyhow!("no OAuth token configured"))?;
            req = req.bearer_auth(token);
        }
        _ => {
            let key = secrets::get(secrets::API_KEY)?
                .ok_or_else(|| anyhow!("no API key configured"))?;
            req = req.header("x-api-key", key);
        }
    }

    let resp = req.send().await?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(anyhow!("models endpoint returned {status}: {body}"));
    }
    let parsed: ModelsResponse = resp.json().await?;
    Ok(parsed.data)
}
