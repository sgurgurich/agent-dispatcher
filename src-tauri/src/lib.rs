mod agent;
mod anthropic;
mod commands;
mod db;
mod file_store;
mod fs;
mod keychain;
mod menu;
mod models;
mod oauth;
mod secrets;

use std::sync::Arc;
use tauri::{Emitter, Manager};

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
            secrets::init(data_dir.clone());
            app.manage(db);
            app.manage(Arc::new(AgentManager::new()));
            menu::install(app.handle()).expect("failed to install application menu");
            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id().as_ref() == menu::OPEN_SETTINGS_ID {
                let _ = app.emit("menu:open-settings", ());
            }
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
            commands::list_anthropic_models,
            commands::update_session_model,
            commands::list_folders,
            commands::create_folder,
            commands::rename_folder,
            commands::delete_folder,
            commands::reorder_folders,
            commands::move_session_to_folder,
            commands::reorder_sessions_in_folder,
            commands::get_secrets_backend,
            commands::set_secrets_backend,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
