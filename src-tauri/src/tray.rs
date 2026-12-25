//! Ícone da bandeja do sistema e aviso de primeiro plano.

use crate::AppState;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

pub const TRAY_ID: &str = "macrit-tray";

static EXIT_ALLOWED: AtomicBool = AtomicBool::new(false);

pub fn allow_exit() {
    EXIT_ALLOWED.store(true, Ordering::SeqCst);
}

pub fn exit_allowed() -> bool {
    EXIT_ALLOWED.load(Ordering::SeqCst)
}
const TRAY_OPEN_ID: &str = "tray-open";
const TRAY_PAUSE_ID: &str = "tray-pause";
const TRAY_QUIT_ID: &str = "tray-quit";

fn labels(language: &str) -> (&'static str, &'static str, &'static str) {
    match language {
        "en" => ("Open Macrit", "Pause / Resume macros", "Quit"),
        "es" => ("Abrir Macrit", "Pausar / Reanudar macros", "Salir"),
        _ => ("Abrir Macrit", "Pausar / Retomar macros", "Sair"),
    }
}

fn notice_text(language: &str) -> (&'static str, &'static str) {
    match language {
        "en" => ("Macrit", "Macrit is still running in the system tray."),
        "es" => (
            "Macrit",
            "Macrit sigue ejecutándose en la bandeja del sistema.",
        ),
        _ => (
            "Macrit",
            "O Macrit continua em execução na bandeja do sistema.",
        ),
    }
}

fn build_menu(app: &AppHandle, language: &str) -> tauri::Result<Menu<tauri::Wry>> {
    let (open, pause, quit) = labels(language);
    let open_item = MenuItem::with_id(app, TRAY_OPEN_ID, open, true, None::<&str>)?;
    let pause_item = MenuItem::with_id(app, TRAY_PAUSE_ID, pause, true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, TRAY_QUIT_ID, quit, true, None::<&str>)?;
    Menu::with_items(app, &[&open_item, &pause_item, &quit_item])
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn quit(app: &AppHandle) {
    allow_exit();
    if let Some(state) = app.try_state::<AppState>() {
        state.engine.stop_all_and_wait();
    }
    crate::window_state::save(app);
    app.exit(0);
}

fn toggle_paused(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        let paused = !state.engine.is_paused();
        state.engine.set_paused(paused);
    }
}

pub fn create(app: &AppHandle, language: &str) -> tauri::Result<()> {
    let menu = build_menu(app, language)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Macrit")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            TRAY_OPEN_ID => show_main_window(app),
            TRAY_PAUSE_ID => toggle_paused(app),
            TRAY_QUIT_ID => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
            | TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => show_main_window(tray.app_handle()),
            _ => {}
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

pub fn refresh_language(app: &AppHandle, language: &str) -> Result<(), String> {
    let menu = build_menu(app, language)
        .map_err(|error| format!("Não foi possível atualizar o menu da bandeja: {error}"))?;
    let tray = app
        .tray_by_id(TRAY_ID)
        .ok_or_else(|| "Ícone da bandeja não encontrado.".to_string())?;
    tray.set_menu(Some(menu))
        .map_err(|error| format!("Não foi possível atualizar o menu da bandeja: {error}"))
}

/// Mostra o balão nativo do ícone da bandeja. O `tray-icon` (usado pelo
/// Tauri) começa o contador interno em 1 e o Macrit cria um único ícone.
#[cfg(windows)]
pub fn show_notice(app: &AppHandle, language: &str) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::{
        Shell_NotifyIconW, NIF_INFO, NIIF_INFO, NIM_MODIFY, NOTIFYICONDATAW,
    };

    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let Ok(hwnd) = tray.with_inner_tray_icon(|inner| inner.window_handle() as isize) else {
        return;
    };
    if hwnd == 0 {
        return;
    }

    let (title, body) = notice_text(language);
    unsafe {
        let mut data = NOTIFYICONDATAW::default();
        data.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
        data.hWnd = HWND(hwnd as _);
        data.uID = 1;
        data.uFlags = NIF_INFO;
        data.dwInfoFlags = NIIF_INFO;
        copy_wide(&mut data.szInfoTitle, title);
        copy_wide(&mut data.szInfo, body);
        let _ = Shell_NotifyIconW(NIM_MODIFY, &data);
    }
}

#[cfg(windows)]
fn copy_wide(target: &mut [u16], value: &str) {
    let encoded: Vec<u16> = value
        .encode_utf16()
        .take(target.len().saturating_sub(1))
        .collect();
    target[..encoded.len()].copy_from_slice(&encoded);
}
