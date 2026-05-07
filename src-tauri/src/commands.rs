use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::agent::{self, SharedAgent};
use crate::db::Db;
use crate::fs as agent_fs;
use crate::secrets;
use crate::models::{Folder, Message, Session};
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
    pub folder_id: Option<String>,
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
        folder_id: input.folder_id,
        position: 0,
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
    let mode = secrets::get(secrets::AUTH_MODE)
        .map_err(err_to_string)?
        .unwrap_or_else(|| "api_key".to_string());
    let has_api_key = secrets::get(secrets::API_KEY)
        .map_err(err_to_string)?
        .is_some();
    let has_oauth_token = secrets::get(secrets::OAUTH_TOKEN)
        .map_err(err_to_string)?
        .is_some();
    Ok(AuthStatus { mode, has_api_key, has_oauth_token })
}

#[tauri::command]
pub fn set_auth_mode(mode: String) -> Result<(), String> {
    if mode != "api_key" && mode != "oauth" {
        return Err(format!("invalid auth mode: {mode}"));
    }
    secrets::set(secrets::AUTH_MODE, &mode).map_err(err_to_string)
}

#[tauri::command]
pub fn set_api_key(value: String) -> Result<(), String> {
    secrets::set(secrets::API_KEY, &value).map_err(err_to_string)
}

#[tauri::command]
pub fn clear_api_key() -> Result<(), String> {
    secrets::clear(secrets::API_KEY).map_err(err_to_string)
}

#[tauri::command]
pub fn set_oauth_token(value: String) -> Result<(), String> {
    secrets::set(secrets::OAUTH_TOKEN, &value).map_err(err_to_string)
}

#[tauri::command]
pub fn clear_oauth_token() -> Result<(), String> {
    secrets::clear(secrets::OAUTH_TOKEN).map_err(err_to_string)
}

#[tauri::command]
pub fn import_claude_cli_token() -> Result<oauth::ImportedToken, String> {
    let imported = oauth::import_from_claude_cli().map_err(err_to_string)?;
    secrets::set(secrets::OAUTH_TOKEN, &imported.access_token).map_err(err_to_string)?;
    Ok(imported)
}

#[tauri::command]
pub fn get_secrets_backend() -> String {
    match secrets::current_backend() {
        secrets::Backend::Keychain => "keychain".to_string(),
        secrets::Backend::File => "file".to_string(),
    }
}

#[tauri::command]
pub fn set_secrets_backend(backend: String) -> Result<(), String> {
    let b = secrets::Backend::parse(&backend)
        .ok_or_else(|| format!("invalid secrets backend: {backend}"))?;
    secrets::set_backend(b).map_err(err_to_string)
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

#[tauri::command]
pub async fn list_anthropic_models() -> Result<Vec<crate::anthropic::Model>, String> {
    crate::anthropic::list_models().await.map_err(err_to_string)
}

#[tauri::command]
pub fn update_session_model(
    db: State<Db>,
    id: String,
    model: String,
) -> Result<(), String> {
    db.update_session_model(&id, &model, now_ms())
        .map_err(err_to_string)
}

#[tauri::command]
pub fn list_folders(db: State<Db>) -> Result<Vec<Folder>, String> {
    db.list_folders().map_err(err_to_string)
}

#[derive(Debug, Deserialize)]
pub struct CreateFolderInput {
    pub name: String,
}

#[tauri::command]
pub fn create_folder(db: State<Db>, input: CreateFolderInput) -> Result<Folder, String> {
    let now = now_ms();
    let position = db.next_folder_position().map_err(err_to_string)?;
    let f = Folder {
        id: uuid::Uuid::new_v4().to_string(),
        name: input.name,
        position,
        created_at: now,
        updated_at: now,
    };
    db.create_folder(&f).map_err(err_to_string)?;
    Ok(f)
}

#[tauri::command]
pub fn rename_folder(db: State<Db>, id: String, name: String) -> Result<(), String> {
    db.rename_folder(&id, &name, now_ms()).map_err(err_to_string)
}

#[tauri::command]
pub fn delete_folder(db: State<Db>, id: String) -> Result<(), String> {
    db.delete_folder(&id, now_ms()).map_err(err_to_string)
}

#[tauri::command]
pub fn reorder_folders(db: State<Db>, ordered_ids: Vec<String>) -> Result<(), String> {
    db.reorder_folders(&ordered_ids, now_ms())
        .map_err(err_to_string)
}

#[tauri::command]
pub fn move_session_to_folder(
    db: State<Db>,
    id: String,
    folder_id: Option<String>,
) -> Result<(), String> {
    db.move_session_to_folder(&id, folder_id.as_deref(), now_ms())
        .map_err(err_to_string)
}

#[tauri::command]
pub fn reorder_sessions_in_folder(
    db: State<Db>,
    folder_id: Option<String>,
    ordered_ids: Vec<String>,
) -> Result<(), String> {
    db.reorder_sessions_in_folder(folder_id.as_deref(), &ordered_ids, now_ms())
        .map_err(err_to_string)
}
