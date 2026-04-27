use anyhow::{anyhow, Result};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

use crate::db::Db;
use crate::keychain;

#[derive(Default)]
pub struct AgentManager {
    procs: Mutex<HashMap<String, CommandChild>>,
}

impl AgentManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn is_running(&self, session_id: &str) -> bool {
        self.procs.lock().contains_key(session_id)
    }

    pub fn interrupt(&self, session_id: &str) -> Result<()> {
        if let Some(child) = self.procs.lock().remove(session_id) {
            child.kill()?;
        }
        Ok(())
    }
}

pub type SharedAgent = Arc<AgentManager>;

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(tag = "type")]
pub enum SidecarEvent {
    #[serde(rename = "session")]
    Session { session_id: String },
    #[serde(rename = "message")]
    Message { data: serde_json::Value },
    #[serde(rename = "error")]
    Error { error: String },
    #[serde(rename = "done")]
    Done,
}

#[derive(Debug, Serialize, Clone)]
pub struct AgentEvent {
    pub session_id: String,
    pub kind: String,
    pub data: serde_json::Value,
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn role_from_message(data: &serde_json::Value) -> &'static str {
    match data.get("type").and_then(|v| v.as_str()) {
        Some("assistant") => "assistant",
        Some("user") => "user",
        Some("system") => "system",
        Some("result") => "result",
        _ => "other",
    }
}

pub async fn send_prompt(
    app: AppHandle,
    db: Db,
    agent: SharedAgent,
    session_id: String,
    prompt: String,
) -> Result<()> {
    if agent.is_running(&session_id) {
        return Err(anyhow!("Session already has an active turn"));
    }
    let session = db
        .get_session(&session_id)?
        .ok_or_else(|| anyhow!("Session not found"))?;
    let mode = keychain::get(keychain::AUTH_MODE)?.unwrap_or_else(|| "api_key".to_string());
    let (env_name, secret) = match mode.as_str() {
        "oauth" => {
            let tok = keychain::get(keychain::OAUTH_TOKEN)?.ok_or_else(|| {
                anyhow!("No OAuth token set. Add one in Settings or import from Claude Code.")
            })?;
            ("CLAUDE_CODE_OAUTH_TOKEN", tok)
        }
        _ => {
            let key = keychain::get(keychain::API_KEY)?
                .ok_or_else(|| anyhow!("No API key set. Add one in Settings."))?;
            ("ANTHROPIC_API_KEY", key)
        }
    };

    // Persist + emit user message immediately.
    let user_payload = serde_json::json!({ "type": "user_text", "text": prompt });
    db.insert_message(
        &session_id,
        "user",
        &serde_json::to_string(&user_payload)?,
        now_ms(),
    )?;
    let _ = app.emit(
        "agent:event",
        AgentEvent {
            session_id: session_id.clone(),
            kind: "user_message".to_string(),
            data: user_payload,
        },
    );

    let shell = app.shell();
    let mut cmd = shell
        .sidecar("agent-sidecar")
        .map_err(|e| anyhow!("Failed to locate sidecar: {e}"))?
        .args(["--cwd", &session.cwd, "--model", &session.model])
        .env(env_name, &secret);
    if let Some(rid) = session.sdk_session_id.as_deref() {
        cmd = cmd.args(["--resume", rid]);
    }

    let (mut rx, mut child) = cmd.spawn().map_err(|e| anyhow!("Spawn failed: {e}"))?;

    // Send prompt as one JSON line on stdin.
    let line = serde_json::to_string(&serde_json::json!({ "prompt": prompt }))? + "\n";
    child
        .write(line.as_bytes())
        .map_err(|e| anyhow!("Failed to write to sidecar stdin: {e}"))?;

    // Track for interrupts.
    agent.procs.lock().insert(session_id.clone(), child);

    let app_clone = app.clone();
    let db_clone = db.clone();
    let agent_clone = agent.clone();
    let sid = session_id.clone();

    tokio::spawn(async move {
        let mut stderr_buf = String::new();
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => {
                    let line = String::from_utf8_lossy(&bytes).to_string();
                    for raw in line.split('\n') {
                        let trimmed = raw.trim();
                        if trimmed.is_empty() {
                            continue;
                        }
                        match serde_json::from_str::<SidecarEvent>(trimmed) {
                            Ok(SidecarEvent::Session { session_id: sdk_id }) => {
                                let _ = db_clone.update_session_sdk_id(&sid, &sdk_id, now_ms());
                                let _ = app_clone.emit(
                                    "agent:event",
                                    AgentEvent {
                                        session_id: sid.clone(),
                                        kind: "sdk_session".to_string(),
                                        data: serde_json::json!({ "sdkSessionId": sdk_id }),
                                    },
                                );
                            }
                            Ok(SidecarEvent::Message { data }) => {
                                let role = role_from_message(&data);
                                let json_str = serde_json::to_string(&data)
                                    .unwrap_or_else(|_| "{}".to_string());
                                let _ = db_clone.insert_message(&sid, role, &json_str, now_ms());
                                let _ = app_clone.emit(
                                    "agent:event",
                                    AgentEvent {
                                        session_id: sid.clone(),
                                        kind: "message".to_string(),
                                        data,
                                    },
                                );
                            }
                            Ok(SidecarEvent::Error { error }) => {
                                let _ = app_clone.emit(
                                    "agent:event",
                                    AgentEvent {
                                        session_id: sid.clone(),
                                        kind: "error".to_string(),
                                        data: serde_json::json!({ "error": error }),
                                    },
                                );
                            }
                            Ok(SidecarEvent::Done) => {
                                // Will also be emitted on Terminated.
                            }
                            Err(e) => {
                                eprintln!("sidecar JSON parse error: {e} on line: {trimmed}");
                            }
                        }
                    }
                }
                CommandEvent::Stderr(bytes) => {
                    stderr_buf.push_str(&String::from_utf8_lossy(&bytes));
                }
                CommandEvent::Error(e) => {
                    let _ = app_clone.emit(
                        "agent:event",
                        AgentEvent {
                            session_id: sid.clone(),
                            kind: "error".to_string(),
                            data: serde_json::json!({ "error": e }),
                        },
                    );
                }
                CommandEvent::Terminated(payload) => {
                    agent_clone.procs.lock().remove(&sid);
                    let _ = app_clone.emit(
                        "agent:event",
                        AgentEvent {
                            session_id: sid.clone(),
                            kind: "done".to_string(),
                            data: serde_json::json!({
                                "code": payload.code,
                                "stderr": stderr_buf,
                            }),
                        },
                    );
                    break;
                }
                _ => {}
            }
        }
        let _ = app_clone;
    });

    let _ = app.app_handle();
    Ok(())
}
