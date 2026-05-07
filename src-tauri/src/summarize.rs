use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

use crate::db::Db;
use crate::prefs;
use crate::secrets;

const MESSAGES_ENDPOINT: &str = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION: &str = "2023-06-01";
const OAUTH_BETA: &str = "oauth-2025-04-20";
pub const DEFAULT_SUMMARY_MODEL: &str = "claude-haiku-4-5-20251001";
const MAX_TOKENS: u32 = 220;

const SYSTEM_PROMPT: &str = "You explain code snippets concisely. Respond with 1–3 short sentences describing what the code does — no preamble, no markdown headings, no quoting the code back. Be concrete: name the key behavior, inputs, and side effects.";

#[derive(Debug, Deserialize)]
pub struct SummarizeInput {
    pub code: String,
    pub language: String,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct SummaryResponse {
    pub text: String,
    pub from_cache: bool,
    pub model: String,
}

#[derive(Debug, Deserialize)]
struct MessagesResponse {
    content: Vec<ContentBlock>,
}

#[derive(Debug, Deserialize)]
struct ContentBlock {
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    text: Option<String>,
}

fn hash_str(s: &str) -> String {
    let mut h = DefaultHasher::new();
    s.hash(&mut h);
    format!("{:016x}", h.finish())
}

fn cache_key(
    path: &str,
    code_hash: &str,
    model: &str,
    kind: Option<&str>,
    name: Option<&str>,
) -> String {
    let composite = format!(
        "{}|{}|{}|{}|{}",
        path,
        code_hash,
        model,
        kind.unwrap_or(""),
        name.unwrap_or(""),
    );
    hash_str(&composite)
}

pub fn current_model() -> String {
    prefs::get(prefs::SUMMARY_MODEL).unwrap_or_else(|| DEFAULT_SUMMARY_MODEL.to_string())
}

pub async fn summarize(db: &Db, input: SummarizeInput) -> Result<SummaryResponse> {
    let model = current_model();
    let code_hash = hash_str(&input.code);
    let path_str = input.path.clone().unwrap_or_default();
    let key = cache_key(
        &path_str,
        &code_hash,
        &model,
        input.kind.as_deref(),
        input.name.as_deref(),
    );

    if let Some(cached) = db.get_summary_cache(&key)? {
        return Ok(SummaryResponse {
            text: cached,
            from_cache: true,
            model,
        });
    }

    let text = call_messages_api(&input, &model).await?;
    let now = chrono::Utc::now().timestamp_millis();
    db.put_summary_cache(
        &key,
        &path_str,
        &code_hash,
        &model,
        input.kind.as_deref(),
        input.name.as_deref(),
        &text,
        now,
    )?;
    // Lazy GC: drop other entries that share the same logical location but
    // had a different code hash. The fresh entry stays.
    let _ = db.prune_stale_summaries(
        &path_str,
        input.kind.as_deref(),
        input.name.as_deref(),
        &code_hash,
    );

    Ok(SummaryResponse {
        text,
        from_cache: false,
        model,
    })
}

async fn call_messages_api(input: &SummarizeInput, model: &str) -> Result<String> {
    let mode = secrets::get(secrets::AUTH_MODE)?
        .unwrap_or_else(|| "api_key".to_string());

    let header = match (input.kind.as_deref(), input.name.as_deref()) {
        (Some(k), Some(n)) => format!("{k} `{n}`"),
        (Some(k), None) => k.to_string(),
        _ => "snippet".to_string(),
    };
    let path_line = input
        .path
        .as_deref()
        .map(|p| format!("Path: {p}\n"))
        .unwrap_or_default();

    let user_text = format!(
        "{path_line}Language: {lang}\nKind: {header}\n\n```{lang}\n{code}\n```",
        lang = input.language,
        code = input.code,
    );

    let body = json!({
        "model": model,
        "max_tokens": MAX_TOKENS,
        "system": SYSTEM_PROMPT,
        "messages": [{ "role": "user", "content": user_text }],
    });

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()?;

    let mut req = client
        .post(MESSAGES_ENDPOINT)
        .header("anthropic-version", ANTHROPIC_VERSION)
        .header("content-type", "application/json");

    match mode.as_str() {
        "oauth" => {
            let token = secrets::get(secrets::OAUTH_TOKEN)?
                .ok_or_else(|| anyhow!("no OAuth token configured"))?;
            req = req
                .bearer_auth(token)
                .header("anthropic-beta", OAUTH_BETA);
        }
        _ => {
            let key = secrets::get(secrets::API_KEY)?
                .ok_or_else(|| anyhow!("no API key configured"))?;
            req = req.header("x-api-key", key);
        }
    }

    let resp = req.json(&body).send().await?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(anyhow!("messages endpoint returned {status}: {body}"));
    }
    let parsed: MessagesResponse = resp.json().await?;
    let text = parsed
        .content
        .into_iter()
        .filter(|b| b.kind == "text")
        .filter_map(|b| b.text)
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string();
    if text.is_empty() {
        return Err(anyhow!("model returned no text content"));
    }
    Ok(text)
}
