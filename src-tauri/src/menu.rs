use anyhow::Result;
use tauri::{
    menu::{Menu, MenuItemBuilder, SubmenuBuilder},
    AppHandle,
};

pub const OPEN_SETTINGS_ID: &str = "open-settings";

pub fn install(app: &AppHandle) -> Result<()> {
    let settings = MenuItemBuilder::new("Settings\u{2026}")
        .id(OPEN_SETTINGS_ID)
        .accelerator("CmdOrCtrl+,")
        .build(app)?;

    let mut app_menu = SubmenuBuilder::new(app, "Agent Manager")
        .about(Some(Default::default()))
        .separator()
        .item(&settings)
        .separator();

    // macOS-only standard items (services, hide, etc.) — the SubmenuBuilder
    // helpers exist cross-platform but only render meaningfully on macOS.
    #[cfg(target_os = "macos")]
    {
        app_menu = app_menu
            .services()
            .separator()
            .hide()
            .hide_others()
            .show_all()
            .separator();
    }

    let app_menu = app_menu.quit().build()?;

    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    let window_menu = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .close_window()
        .build()?;

    let menu = Menu::with_items(app, &[&app_menu, &edit_menu, &window_menu])?;
    app.set_menu(menu)?;
    Ok(())
}
