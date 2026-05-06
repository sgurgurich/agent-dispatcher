use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::agent::{self, SharedAgent};
use crate::db::Db;
use crate::fs as agent_fs;
use crate::keychain;
use crate::models::{Message, Session};
use crate::oauth;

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
pub struct AuthStatus {
    pub mode: String,
    pub has_api_key: bool,
    pub has_oauth_token: bool,
}

#[tauri::command]
pub fn get_auth_status() -> Result<AuthStatus, String> {
    let mode = keychain::get(keychain::AUTH_MODE)
        .map_err(err_to_string)?
        .unwrap_or_else(|| "api_key".to_string());
    let has_api_key = keychain::get(keychain::API_KEY)
        .map_err(err_to_string)?
        .is_some();
    let has_oauth_token = keychain::get(keychain::OAUTH_TOKEN)
        .map_err(err_to_string)?
        .is_some();
    Ok(AuthStatus { mode, has_api_key, has_oauth_token })
}

#[tauri::command]
pub fn set_auth_mode(mode: String) -> Result<(), String> {
    if mode != "api_key" && mode != "oauth" {
        return Err(format!("invalid auth mode: {mode}"));
    }
    keychain::set(keychain::AUTH_MODE, &mode).map_err(err_to_string)
}

#[tauri::command]
pub fn set_api_key(value: String) -> Result<(), String> {
    keychain::set(keychain::API_KEY, &value).map_err(err_to_string)
}

#[tauri::command]
pub fn clear_api_key() -> Result<(), String> {
    keychain::clear(keychain::API_KEY).map_err(err_to_string)
}

#[tauri::command]
pub fn set_oauth_token(value: String) -> Result<(), String> {
    keychain::set(keychain::OAUTH_TOKEN, &value).map_err(err_to_string)
}

#[tauri::command]
pub fn clear_oauth_token() -> Result<(), String> {
    keychain::clear(keychain::OAUTH_TOKEN).map_err(err_to_string)
}

#[tauri::command]
pub fn import_claude_cli_token() -> Result<oauth::ImportedToken, String> {
    let imported = oauth::import_from_claude_cli().map_err(err_to_string)?;
    keychain::set(keychain::OAUTH_TOKEN, &imported.access_token).map_err(err_to_string)?;
    Ok(imported)
}

#[tauri::command]
pub fn read_dir(
    db: State<Db>,
    session_id: String,
    path: String,
) -> Result<Vec<agent_fs::DirEntry>, String> {
    agent_fs::read_dir(db.inner(), &session_id, &path).map_err(err_to_string)
}

#[tauri::command]
pub fn read_file(
    db: State<Db>,
    session_id: String,
    path: String,
) -> Result<agent_fs::FileContent, String> {
    agent_fs::read_file(db.inner(), &session_id, &path).map_err(err_to_string)
}
