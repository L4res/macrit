use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::AppState;

/// The update found by `check_for_update` is kept here until the user asks to
/// install it, so the installer does not need to be discovered twice.
#[derive(Default)]
pub struct PendingUpdate(pub Mutex<Option<Update>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub version: String,
    pub notes: Option<String>,
    pub date: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProgress {
    downloaded: u64,
    total: Option<u64>,
    percent: Option<u64>,
}

#[tauri::command]
pub fn get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// Startup update check. It is deliberately silent: timeouts, offline
/// machines and endpoint errors all resolve to `None` so the window opens
/// normally without any message.
#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<Option<UpdateInfo>, String> {
    let updater = match app.updater() {
        Ok(updater) => updater,
        Err(_) => return Ok(None),
    };

    let checked = tokio::time::timeout(Duration::from_secs(3), updater.check()).await;
    let update = match checked {
        Ok(Ok(Some(update))) => update,
        _ => return Ok(None),
    };

    let info = UpdateInfo {
        current_version: update.current_version.clone(),
        version: update.version.clone(),
        notes: update.body.clone(),
        date: update.date.map(|date| date.to_string()),
    };
    *pending.0.lock().unwrap() = Some(update);
    Ok(Some(info))
}

/// Downloads and installs the pending update. The updater plugin verifies the
/// package signature before handing the bytes over to the NSIS installer and,
/// on Windows, exits the app and relaunches it after a successful install.
#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    pending: State<'_, PendingUpdate>,
) -> Result<(), String> {
    // Keep the pending update so a failed download can be retried without
    // checking the endpoint again.
    let Some(update) = pending.0.lock().unwrap().clone() else {
        return Err("update-not-pending".into());
    };

    // Never keep injecting macro events while the app is being replaced.
    state.engine.stop_all_and_wait();

    let mut downloaded: u64 = 0;
    let mut last_emit: u64 = 0;
    let mut last_percent: Option<u64> = None;

    let bytes = update
        .download(
            |chunk_length, content_length| {
                downloaded = downloaded.saturating_add(chunk_length as u64);
                let percent = content_length
                    .filter(|total| *total > 0)
                    .map(|total| downloaded.saturating_mul(100) / total);
                let should_emit =
                    percent != last_percent || downloaded.saturating_sub(last_emit) >= 128 * 1024;
                if should_emit {
                    last_emit = downloaded;
                    last_percent = percent;
                    let _ = app.emit(
                        "update-download-progress",
                        UpdateProgress {
                            downloaded,
                            total: content_length,
                            percent,
                        },
                    );
                }
            },
            || {
                let _ = app.emit("update-download-finished", ());
            },
        )
        .await
        .map_err(|_| "update-download-failed".to_string())?;

    // Stop again right before the installer runs in case a macro was started
    // while the download was in progress.
    state.engine.stop_all_and_wait();

    // O updater encerra o processo sem passar pelo evento de saída normal do
    // Tauri; grava a posição/tamanho antes de entregar ao instalador.
    crate::window_state::save(&app);
    update
        .install(bytes)
        .map_err(|_| "update-install-failed".to_string())?;
    Ok(())
}
