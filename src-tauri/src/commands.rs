use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::agent::{self, SharedAgent};
use crate::db::Db;
use crate::keychain;
use crate::models::{Message, Session};

fn err_to_string<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

#[derive(Debug, Deserialize)]
pub struct CreateSessionInput {
    pub title: Option<String>,
    pub cwd: String,
    pub model: Option<String>,
}

#[tauri::command]
pub fn create_session(db: State<Db>, input: CreateSessionInput) -> Result<Session, String> {
    let now = now_ms();
    let s = Session {
        id: uuid::Uuid::new_v4().to_string(),
        title: input.title.unwrap_or_else(|| "New Session".to_string()),
        cwd: input.cwd,
        model: input.model.unwrap_or_else(|| "claude-sonnet-4-6".to_string()),
        sdk_session_id: None,
        created_at: now,
        updated_at: now,
    };
    db.create_session(&s).map_err(err_to_string)?;
    Ok(s)
}

#[tauri::command]
pub fn list_sessions(db: State<Db>) -> Result<Vec<Session>, String> {
    db.list_sessions().map_err(err_to_string)
}

#[tauri::command]
pub fn get_session(db: State<Db>, id: String) -> Result<Option<Session>, String> {
    db.get_session(&id).map_err(err_to_string)
}

#[tauri::command]
pub fn delete_session(db: State<Db>, id: String) -> Result<(), String> {
    db.delete_session(&id).map_err(err_to_string)
}

#[tauri::command]
pub fn rename_session(db: State<Db>, id: String, title: String) -> Result<(), String> {
    db.update_session_title(&id, &title, now_ms()).map_err(err_to_string)
}

#[tauri::command]
pub fn list_messages(db: State<Db>, session_id: String) -> Result<Vec<Message>, String> {
    db.list_messages(&session_id).map_err(err_to_string)
}

#[tauri::command]
pub async fn send_prompt(
    app: AppHandle,
    db: State<'_, Db>,
    agent: State<'_, SharedAgent>,
    session_id: String,
    prompt: String,
) -> Result<(), String> {
    let db_clone = db.inner().clone();
    let agent_clone = agent.inner().clone();
    agent::send_prompt(app, db_clone, agent_clone, session_id, prompt)
        .await
        .map_err(err_to_string)
}

#[tauri::command]
pub fn interrupt_session(agent: State<SharedAgent>, session_id: String) -> Result<(), String> {
    agent.interrupt(&session_id).map_err(err_to_string)
}

#[tauri::command]
pub fn is_session_running(agent: State<SharedAgent>, session_id: String) -> bool {
    agent.is_running(&session_id)
}

#[derive(Debug, Serialize)]
pub struct ApiKeyStatus {
    pub has_key: bool,
}

#[tauri::command]
pub fn has_api_key() -> Result<ApiKeyStatus, String> {
    let key = keychain::get_api_key().map_err(err_to_string)?;
    Ok(ApiKeyStatus { has_key: key.is_some() })
}

#[tauri::command]
pub fn set_api_key(value: String) -> Result<(), String> {
    keychain::set_api_key(&value).map_err(err_to_string)
}

#[tauri::command]
pub fn clear_api_key() -> Result<(), String> {
    keychain::clear_api_key().map_err(err_to_string)
}
