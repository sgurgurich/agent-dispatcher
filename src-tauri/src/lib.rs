mod agent;
mod commands;
mod db;
mod fs;
mod keychain;
mod models;
mod oauth;

use std::sync::Arc;
use tauri::Manager;

use crate::agent::AgentManager;
use crate::db::Db;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data dir");
            let db_path = data_dir.join("agent-manager.sqlite");
            let db = Db::open(&db_path).expect("failed to open database");
            app.manage(db);
            app.manage(Arc::new(AgentManager::new()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::create_session,
            commands::list_sessions,
            commands::get_session,
            commands::delete_session,
            commands::rename_session,
            commands::list_messages,
            commands::send_prompt,
            commands::interrupt_session,
            commands::is_session_running,
            commands::get_auth_status,
            commands::set_auth_mode,
            commands::set_api_key,
            commands::clear_api_key,
            commands::set_oauth_token,
            commands::clear_oauth_token,
            commands::import_claude_cli_token,
            commands::read_dir,
            commands::read_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
