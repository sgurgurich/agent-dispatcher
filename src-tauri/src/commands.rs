use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::agent::{self, SharedAgent};
use crate::db::Db;
use crate::fs as agent_fs;
use crate::secrets;
use crate::models::{Agent, Folder, Message, Project};
use crate::oauth;

fn err_to_string<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

// -------- projects --------

#[derive(Debug, Deserialize)]
pub struct CreateProjectInput {
    pub name: Option<String>,
    pub cwd: String,
    pub folder_id: Option<String>,
    /// Title for the default agent. Optional — defaults to "Main".
    pub agent_title: Option<String>,
    /// Model for the default agent. Required for now.
    pub model: String,
}

#[derive(Debug, Serialize)]
pub struct ProjectWithAgent {
    pub project: Project,
    pub agent: Agent,
}

#[tauri::command]
pub fn create_project(
    db: State<Db>,
    input: CreateProjectInput,
) -> Result<ProjectWithAgent, String> {
    let now = now_ms();
    let derived_name = input
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| basename(&input.cwd));

    let project = Project {
        id: uuid::Uuid::new_v4().to_string(),
        name: derived_name,
        cwd: input.cwd,
        folder_id: input.folder_id,
        position: 0,
        created_at: now,
        updated_at: now,
    };
    db.create_project(&project).map_err(err_to_string)?;

    let agent = Agent {
        id: uuid::Uuid::new_v4().to_string(),
        project_id: project.id.clone(),
        title: input
            .agent_title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .unwrap_or_else(|| "Main".to_string()),
        model: input.model,
        sdk_session_id: None,
        position: 0,
        created_at: now,
        updated_at: now,
    };
    db.create_agent(&agent).map_err(err_to_string)?;

    Ok(ProjectWithAgent { project, agent })
}

fn basename(path: &str) -> String {
    let trimmed = path.trim_end_matches('/');
    trimmed
        .rsplit('/')
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or("Project")
        .to_string()
}

#[tauri::command]
pub fn list_projects(db: State<Db>) -> Result<Vec<Project>, String> {
    db.list_projects().map_err(err_to_string)
}

#[tauri::command]
pub fn get_project(db: State<Db>, id: String) -> Result<Option<Project>, String> {
    db.get_project(&id).map_err(err_to_string)
}

#[tauri::command]
pub fn delete_project(db: State<Db>, id: String) -> Result<(), String> {
    db.delete_project(&id).map_err(err_to_string)
}

#[tauri::command]
pub fn rename_project(db: State<Db>, id: String, name: String) -> Result<(), String> {
    db.rename_project(&id, &name, now_ms()).map_err(err_to_string)
}

#[tauri::command]
pub fn reorder_projects_in_folder(
    db: State<Db>,
    folder_id: Option<String>,
    ordered_ids: Vec<String>,
) -> Result<(), String> {
    db.reorder_projects_in_folder(folder_id.as_deref(), &ordered_ids, now_ms())
        .map_err(err_to_string)
}

#[tauri::command]
pub fn move_project_to_folder(
    db: State<Db>,
    id: String,
    folder_id: Option<String>,
) -> Result<(), String> {
    db.move_project_to_folder(&id, folder_id.as_deref(), now_ms())
        .map_err(err_to_string)
}

// -------- agents --------

#[derive(Debug, Deserialize)]
pub struct CreateAgentInput {
    pub project_id: String,
    pub title: Option<String>,
    pub model: String,
}

#[tauri::command]
pub fn create_agent(db: State<Db>, input: CreateAgentInput) -> Result<Agent, String> {
    let now = now_ms();
    let agent = Agent {
        id: uuid::Uuid::new_v4().to_string(),
        project_id: input.project_id,
        title: input
            .title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .unwrap_or_else(|| "Agent".to_string()),
        model: input.model,
        sdk_session_id: None,
        position: 0,
        created_at: now,
        updated_at: now,
    };
    db.create_agent(&agent).map_err(err_to_string)?;
    Ok(agent)
}

#[tauri::command]
pub fn list_agents(db: State<Db>, project_id: String) -> Result<Vec<Agent>, String> {
    db.list_agents(&project_id).map_err(err_to_string)
}

#[tauri::command]
pub fn get_agent(db: State<Db>, id: String) -> Result<Option<Agent>, String> {
    db.get_agent(&id).map_err(err_to_string)
}

#[tauri::command]
pub fn delete_agent(db: State<Db>, id: String) -> Result<(), String> {
    db.delete_agent(&id).map_err(err_to_string)
}

#[tauri::command]
pub fn rename_agent(db: State<Db>, id: String, title: String) -> Result<(), String> {
    db.rename_agent(&id, &title, now_ms()).map_err(err_to_string)
}

#[tauri::command]
pub fn update_agent_model(db: State<Db>, id: String, model: String) -> Result<(), String> {
    db.update_agent_model(&id, &model, now_ms()).map_err(err_to_string)
}

#[tauri::command]
pub fn reorder_agents(
    db: State<Db>,
    project_id: String,
    ordered_ids: Vec<String>,
) -> Result<(), String> {
    db.reorder_agents(&project_id, &ordered_ids, now_ms())
        .map_err(err_to_string)
}

// -------- messages / runtime --------

#[tauri::command]
pub fn list_messages(db: State<Db>, agent_id: String) -> Result<Vec<Message>, String> {
    db.list_messages(&agent_id).map_err(err_to_string)
}

#[tauri::command]
pub async fn send_prompt(
    app: AppHandle,
    db: State<'_, Db>,
    runtime: State<'_, SharedAgent>,
    agent_id: String,
    prompt: String,
) -> Result<(), String> {
    let db_clone = db.inner().clone();
    let runtime_clone = runtime.inner().clone();
    agent::send_prompt(app, db_clone, runtime_clone, agent_id, prompt)
        .await
        .map_err(err_to_string)
}

#[tauri::command]
pub fn interrupt_agent(runtime: State<SharedAgent>, agent_id: String) -> Result<(), String> {
    runtime.interrupt(&agent_id).map_err(err_to_string)
}

#[tauri::command]
pub fn is_agent_running(runtime: State<SharedAgent>, agent_id: String) -> bool {
    runtime.is_running(&agent_id)
}

// -------- auth --------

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

// -------- file system (scoped to project) --------

#[tauri::command]
pub fn read_dir(
    db: State<Db>,
    project_id: String,
    path: String,
) -> Result<Vec<agent_fs::DirEntry>, String> {
    agent_fs::read_dir(db.inner(), &project_id, &path).map_err(err_to_string)
}

#[tauri::command]
pub fn read_file(
    db: State<Db>,
    project_id: String,
    path: String,
) -> Result<agent_fs::FileContent, String> {
    agent_fs::read_file(db.inner(), &project_id, &path).map_err(err_to_string)
}

// -------- models / summaries --------

#[tauri::command]
pub async fn list_anthropic_models() -> Result<Vec<crate::anthropic::Model>, String> {
    crate::anthropic::list_models().await.map_err(err_to_string)
}

#[tauri::command]
pub async fn summarize_code(
    db: State<'_, Db>,
    input: crate::summarize::SummarizeInput,
) -> Result<crate::summarize::SummaryResponse, String> {
    let db = db.inner().clone();
    crate::summarize::summarize(&db, input)
        .await
        .map_err(err_to_string)
}

#[tauri::command]
pub fn get_summary_model() -> String {
    crate::summarize::current_model()
}

#[tauri::command]
pub fn set_summary_model(model: String) -> Result<(), String> {
    let trimmed = model.trim();
    if trimmed.is_empty() {
        return Err("model id required".to_string());
    }
    crate::prefs::set(crate::prefs::SUMMARY_MODEL, trimmed).map_err(err_to_string)
}

// -------- folders --------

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
