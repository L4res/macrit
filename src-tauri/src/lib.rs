mod autostart;
mod engine;
mod export;
mod import;
mod keys;
mod model;
mod open_programs;
mod profile_switch;
mod sound;
mod store;
mod tray;
mod updater;
mod window_state;

use engine::Engine;
use crate::export::export_profile;
use model::{
    default_pause_shortcut, default_profile_name, default_recording_shortcut,
    keyboard_binding_forbidden, normalize_keyboard_layout, normalize_keyboard_size,
    normalize_language, pause_shortcut_blocks_binding, pause_shortcut_conflicts,
    pause_shortcut_warnings, recording_shortcut_warnings, validate_actions_for_type,
    validate_pause_shortcut_against_recording,
    validate_recording_shortcut, Action, AppData, Binding, Device, Macro, MacroType,
    PauseShortcut, PauseShortcutApplyResult, PauseShortcutCaptureStatus, Profile, PublicState,
    RecordingStatus, StartupWarning, DEFAULT_KEYBOARD_LAYOUT, DEFAULT_KEYBOARD_SIZE,
};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::Manager;

const PENDING_IMPORT_TTL: Duration = Duration::from_secs(10 * 60);

struct PendingImport {
    parsed: import::ParsedImport,
    created: Instant,
}

pub struct AppState {
    data: Arc<Mutex<AppData>>,
    engine: Engine,
    /// Non-fatal problems found while opening the data folder. Reported to the
    /// frontend once so it can show a translated warning.
    warnings: Mutex<Vec<StartupWarning>>,
    /// Profiles that were selected and validated but not imported yet. The
    /// token keeps the confirmation step independent from the file on disk.
    pending_imports: Mutex<HashMap<String, PendingImport>>,
    /// ID of the initial profile created on a brand-new installation. Its name
    /// follows the first UI language reported by the webview; after that first
    /// sync it is never renamed by language changes again.
    fresh_initial_profile: Mutex<Option<String>>,
}

fn snapshot(state: &AppState) -> PublicState {
    let data = state.data.lock().unwrap();
    let active = data.active_profile_id.clone();
    PublicState {
        profiles: data.profiles.clone(),
        active_profile_id: active.clone(),
        macros: data
            .macros
            .iter()
            .filter(|m| m.profile_id == active)
            .cloned()
            .collect(),
        bindings: data
            .bindings
            .iter()
            .filter(|b| b.profile_id == active)
            .cloned()
            .collect(),
        engine_paused: state.engine.is_paused(),
        recording: state.engine.recording_status().0,
        language: data.language.clone(),
        close_to_tray: data.close_to_tray,
        start_with_windows: data.start_with_windows,
        auto_switch_profiles: data.auto_switch_profiles,
        pause_shortcut: data.pause_shortcut.clone(),
        recording_shortcut: data.recording_shortcut.clone(),
        sound_volume: data.sound_volume,
        sound_last_volume: data.sound_last_volume,
        macro_sound_volume: data.macro_sound_volume,
        macro_sound_last_volume: data.macro_sound_last_volume,
        profile_sound_volume: data.profile_sound_volume,
        profile_sound_last_volume: data.profile_sound_last_volume,
        recording_sound_volume: data.recording_sound_volume,
        recording_sound_last_volume: data.recording_sound_last_volume,
        manual_profile_id: data.manual_profile_id.clone(),
        warnings: state.warnings.lock().unwrap().clone(),
    }
}

fn save_locked(state: &AppState, data: &AppData) -> Result<(), String> {
    let warnings = store::save_with_warnings(data)?;
    if !warnings.is_empty() {
        state.warnings.lock().unwrap().extend(warnings);
    }
    Ok(())
}

fn ensure_not_recording(state: &AppState) -> Result<(), String> {
    if state.engine.is_recording() {
        return Err("i18n:recording.profileLocked".into());
    }
    Ok(())
}

#[tauri::command]
fn get_state(state: tauri::State<'_, AppState>) -> PublicState {
    snapshot(&state)
}

#[tauri::command]
fn set_engine_paused(state: tauri::State<'_, AppState>, paused: bool) -> PublicState {
    state.engine.set_paused(paused);
    snapshot(&state)
}

#[tauri::command]
fn create_profile(
    state: tauri::State<'_, AppState>,
    name: String,
    keyboard_size: Option<String>,
    keyboard_layout: Option<String>,
    programs: Option<Vec<String>>,
) -> Result<Profile, String> {
    ensure_not_recording(&state)?;
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("Informe um nome para o perfil.".into());
    }
    if name.chars().count() > 40 {
        return Err("O nome do perfil deve ter no máximo 40 caracteres.".into());
    }
    let keyboard_size =
        normalize_keyboard_size(keyboard_size.as_deref().unwrap_or(DEFAULT_KEYBOARD_SIZE));
    let keyboard_layout = normalize_keyboard_layout(
        keyboard_layout
            .as_deref()
            .unwrap_or(DEFAULT_KEYBOARD_LAYOUT),
    );
    let mut data = state.data.lock().unwrap();
    let previous_active = data.active_profile_id.clone();
    // Repeat names are allowed because every profile is identified by its own
    // ID/file. The frontend warns before creating a duplicate name.
    let profile_id = uuid::Uuid::new_v4().to_string();
    data.profiles.push(Profile {
        id: profile_id.clone(),
        name,
        is_default: false,
        keyboard_size,
        keyboard_layout,
        programs: Vec::new(),
    });
    // The UI already asked before moving a program that belonged to another
    // profile; assign_programs applies that move to keep the link unique.
    let linked = profile_switch::assign_programs(&mut data, &profile_id, &programs.unwrap_or_default());
    data.active_profile_id = profile_id.clone();
    data.manual_profile_id = profile_id.clone();
    let profile = data
        .profiles
        .iter()
        .find(|profile| profile.id == profile_id)
        .cloned()
        .unwrap();
    save_locked(&state, &data)?;
    drop(data);
    if linked.is_empty() {
        state.engine.stop_all();
    } else {
        // Programa recém-vinculado: ativa mesmo com o Macrit em foco e sem
        // entrar em modo manual.
        state.engine.force_activate_profile(&previous_active);
    }
    Ok(profile)
}

#[tauri::command]
fn update_profile(
    state: tauri::State<'_, AppState>,
    profile_id: String,
    name: String,
    programs: Option<Vec<String>>,
) -> Result<Profile, String> {
    ensure_not_recording(&state)?;
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("Informe um nome para o perfil.".into());
    }
    if name.chars().count() > 40 {
        return Err("O nome do perfil deve ter no máximo 40 caracteres.".into());
    }
    let mut data = state.data.lock().unwrap();
    let previous_active = data.active_profile_id.clone();
    let Some(old_programs) = data
        .profiles
        .iter()
        .find(|profile| profile.id == profile_id)
        .map(|profile| profile.programs.clone())
    else {
        return Err("Perfil não encontrado.".into());
    };
    let mut newly_linked = false;
    if let Some(programs) = programs {
        let old_keys: std::collections::HashSet<String> = old_programs
            .iter()
            .map(|program| profile_switch::program_key(program))
            .collect();
        newly_linked = profile_switch::sanitize_programs(programs.iter().map(|p| p.as_str()))
            .iter()
            .any(|program| !old_keys.contains(&profile_switch::program_key(program)));
        profile_switch::assign_programs(&mut data, &profile_id, &programs);
    }
    if newly_linked {
        data.active_profile_id = profile_id.clone();
        data.manual_profile_id = profile_id.clone();
    }
    let Some(profile) = data.profiles.iter_mut().find(|p| p.id == profile_id) else {
        return Err("Perfil não encontrado.".into());
    };
    profile.name = name;
    let updated = profile.clone();
    save_locked(&state, &data)?;
    drop(data);
    if newly_linked {
        // Ativação forçada ao adicionar um programa novo; não cria override.
        state.engine.force_activate_profile(&previous_active);
    }
    Ok(updated)
}

#[tauri::command]
fn update_profile_keyboard(
    state: tauri::State<'_, AppState>,
    keyboard_size: String,
    keyboard_layout: String,
) -> Result<PublicState, String> {
    let keyboard_size = normalize_keyboard_size(&keyboard_size);
    let keyboard_layout = normalize_keyboard_layout(&keyboard_layout);
    let mut data = state.data.lock().unwrap();
    let active = data.active_profile_id.clone();
    let Some(profile) = data.profiles.iter_mut().find(|p| p.id == active) else {
        return Err("Perfil ativo não encontrado.".into());
    };
    profile.keyboard_size = keyboard_size;
    profile.keyboard_layout = keyboard_layout;
    save_locked(&state, &data)?;
    drop(data);
    Ok(snapshot(&state))
}

#[tauri::command]
fn rename_profile(
    state: tauri::State<'_, AppState>,
    profile_id: String,
    name: String,
) -> Result<Profile, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("Informe um nome para o perfil.".into());
    }
    if name.chars().count() > 40 {
        return Err("O nome do perfil deve ter no máximo 40 caracteres.".into());
    }
    let mut data = state.data.lock().unwrap();
    let Some(profile) = data.profiles.iter_mut().find(|p| p.id == profile_id) else {
        return Err("Perfil não encontrado.".into());
    };
    // Renaming updates the display name inside the profile file and makes the
    // next save move the file to the new name. The internal ID never changes.
    profile.name = name;
    let updated = profile.clone();
    save_locked(&state, &data)?;
    Ok(updated)
}

#[tauri::command]
fn select_profile(
    state: tauri::State<'_, AppState>,
    profile_id: String,
) -> Result<PublicState, String> {
    ensure_not_recording(&state)?;
    let mut data = state.data.lock().unwrap();
    if !data.profiles.iter().any(|p| p.id == profile_id) {
        return Err("Perfil não encontrado.".into());
    }
    let previous_active = data.active_profile_id.clone();
    data.active_profile_id = profile_id.clone();
    data.manual_profile_id = profile_id.clone();
    save_locked(&state, &data)?;
    drop(data);
    state.engine.stop_all();
    state.engine.notify_profile_changed(previous_active != profile_id);
    Ok(snapshot(&state))
}

#[tauri::command]
fn set_auto_switch_blocked(state: tauri::State<'_, AppState>, blocked: bool) {
    state.engine.set_auto_switch_blocked(blocked);
}

#[tauri::command]
fn profile_program_conflicts(
    state: tauri::State<'_, AppState>,
    programs: Vec<String>,
    exclude_profile_id: Option<String>,
) -> Vec<profile_switch::ProgramConflict> {
    let data = state.data.lock().unwrap();
    profile_switch::find_program_conflicts(
        &data.profiles,
        &programs,
        exclude_profile_id.as_deref(),
    )
}

#[tauri::command]
fn delete_profile(
    state: tauri::State<'_, AppState>,
    profile_id: String,
) -> Result<PublicState, String> {
    ensure_not_recording(&state)?;
    // Stop any running macro before touching the active profile so a deleted
    // profile cannot keep executing in the background.
    state.engine.stop_all();
    let mut data = state.data.lock().unwrap();
    let previous_active = data.active_profile_id.clone();
    let mut next = data.clone();
    next.delete_profile(&profile_id)?;
    let active_changed = next.active_profile_id != previous_active;
    save_locked(&state, &next)?;
    // Each profile has its own file; read it back to confirm the profile file
    // is really gone from disk before accepting the deletion in memory.
    if store::profile_exists_on_disk(&profile_id).unwrap_or(true) {
        let _ = save_locked(&state, &data);
        return Err("Não foi possível confirmar a remoção do perfil.".into());
    }
    *data = next;
    drop(data);
    state.engine.notify_profile_changed(active_changed);
    Ok(snapshot(&state))
}

#[tauri::command]
fn create_macro(
    state: tauri::State<'_, AppState>,
    name: String,
    macro_type: MacroType,
    actions: Vec<Action>,
) -> Result<Macro, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("Informe um nome para a macro.".into());
    }
    if name.chars().count() > 60 {
        return Err("O nome da macro deve ter no máximo 60 caracteres.".into());
    }
    if let Err(key) = validate_actions_for_type(&macro_type, &actions) {
        return Err(format!("i18n:{key}"));
    }
    let mut data = state.data.lock().unwrap();
    if !data
        .profiles
        .iter()
        .any(|profile| profile.id == data.active_profile_id)
    {
        return Err("Nenhum perfil ativo.".into());
    }
    let mac = Macro {
        id: uuid::Uuid::new_v4().to_string(),
        profile_id: data.active_profile_id.clone(),
        name,
        macro_type,
        actions,
    };
    data.macros.push(mac.clone());
    save_locked(&state, &data)?;
    Ok(mac)
}

#[tauri::command]
fn update_macro(
    state: tauri::State<'_, AppState>,
    id: String,
    name: String,
    macro_type: MacroType,
    actions: Vec<Action>,
) -> Result<Macro, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("Informe um nome para a macro.".into());
    }
    if name.chars().count() > 60 {
        return Err("O nome da macro deve ter no máximo 60 caracteres.".into());
    }
    if let Err(key) = validate_actions_for_type(&macro_type, &actions) {
        return Err(format!("i18n:{key}"));
    }
    let mut data = state.data.lock().unwrap();
    let Some(mac) = data.macros.iter_mut().find(|m| m.id == id) else {
        return Err("Macro não encontrada.".into());
    };
    mac.name = name;
    mac.macro_type = macro_type;
    mac.actions = actions;
    let updated = mac.clone();
    save_locked(&state, &data)?;
    drop(data);
    state.engine.stop_all();
    Ok(updated)
}

#[tauri::command]
fn delete_macro(state: tauri::State<'_, AppState>, id: String) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    data.macros.retain(|m| m.id != id);
    data.bindings
        .retain(|b| b.macro_id.as_deref() != Some(id.as_str()));
    save_locked(&state, &data)?;
    drop(data);
    state.engine.stop_all();
    Ok(())
}

fn upsert_binding(
    data: &mut AppData,
    device: Device,
    button_id: String,
    macro_id: Option<String>,
    disabled: bool,
) {
    let profile_id = data.active_profile_id.clone();
    if let Some(existing) = data
        .bindings
        .iter_mut()
        .find(|b| b.profile_id == profile_id && b.device == device && b.button_id == button_id)
    {
        existing.macro_id = macro_id;
        existing.disabled = disabled;
        return;
    }
    data.bindings.push(Binding {
        profile_id,
        device,
        button_id,
        macro_id,
        disabled,
    });
}

#[tauri::command]
fn reorder_macros(
    state: tauri::State<'_, AppState>,
    ordered_ids: Vec<String>,
) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let profile_id = data.active_profile_id.clone();
    let mut profile_macros: Vec<Macro> = data
        .macros
        .iter()
        .filter(|m| m.profile_id == profile_id)
        .cloned()
        .collect();
    if ordered_ids.len() != profile_macros.len() {
        return Err("A nova ordem não corresponde às macros do perfil.".into());
    }
    let mut rank = std::collections::HashMap::new();
    for (index, id) in ordered_ids.iter().enumerate() {
        if rank.contains_key(id) || !profile_macros.iter().any(|m| &m.id == id) {
            return Err("A nova ordem não corresponde às macros do perfil.".into());
        }
        rank.insert(id.clone(), index);
    }
    profile_macros.sort_by_key(|m| rank[&m.id]);
    let mut ordered = profile_macros.into_iter();
    data.macros = data
        .macros
        .drain(..)
        .map(|m| {
            if m.profile_id == profile_id {
                ordered.next().expect("ordem validada")
            } else {
                m
            }
        })
        .collect();
    save_locked(&state, &data)?;
    Ok(())
}

#[tauri::command]
fn reorder_profiles(
    state: tauri::State<'_, AppState>,
    ordered_ids: Vec<String>,
) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    data.reorder_profiles(&ordered_ids)?;
    save_locked(&state, &data)?;
    Ok(())
}

#[tauri::command]
fn set_binding(
    state: tauri::State<'_, AppState>,
    device: Device,
    button_id: String,
    macro_id: String,
) -> Result<(), String> {
    if device == Device::Mouse && button_id == "M1" {
        return Err("O clique primário (M1) não pode receber macros.".into());
    }
    if device == Device::Keyboard && keyboard_binding_forbidden(&button_id) {
        if button_id == "Fn" {
            return Err("i18n:keyboard.fnLockedTooltip".into());
        }
        return Err("i18n:keyboard.metaRightUnavailable".into());
    }
    let mut data = state.data.lock().unwrap();
    if pause_shortcut_blocks_binding(&data.pause_shortcut, &device, &button_id) {
        return Err("i18n:pauseShortcut.errorBindingReserved".into());
    }
    if pause_shortcut_blocks_binding(&data.recording_shortcut, &device, &button_id) {
        return Err("i18n:recordingShortcut.errorBindingReserved".into());
    }
    let profile_id = data.active_profile_id.clone();
    let valid = data
        .macros
        .iter()
        .any(|m| m.id == macro_id && m.profile_id == profile_id);
    if !valid {
        return Err("A macro não pertence ao perfil atual.".into());
    }
    // Uma macro pode estar no teclado e no mouse ao mesmo tempo, mas só em um
    // botão de cada dispositivo. Ao vincular em outro botão do mesmo
    // dispositivo, ela é movida (o vínculo antigo é removido).
    data.bindings.retain(|b| {
        !(b.profile_id == profile_id
            && b.device == device
            && b.button_id != button_id
            && b.macro_id.as_deref() == Some(macro_id.as_str()))
    });
    upsert_binding(&mut data, device, button_id, Some(macro_id), false);
    save_locked(&state, &data)?;
    drop(data);
    state.engine.stop_all();
    Ok(())
}

#[tauri::command]
fn reset_binding(
    state: tauri::State<'_, AppState>,
    device: Device,
    button_id: String,
) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let profile_id = data.active_profile_id.clone();
    data.bindings.retain(|b| {
        !(b.profile_id == profile_id && b.device == device && b.button_id == button_id)
    });
    save_locked(&state, &data)?;
    drop(data);
    state.engine.stop_all();
    Ok(())
}

#[tauri::command]
fn disable_binding(
    state: tauri::State<'_, AppState>,
    device: Device,
    button_id: String,
) -> Result<(), String> {
    if device == Device::Mouse && button_id == "M1" {
        return Err("O clique primário (M1) não pode ser desativado.".into());
    }
    let mut data = state.data.lock().unwrap();
    upsert_binding(&mut data, device, button_id, None, true);
    save_locked(&state, &data)?;
    drop(data);
    state.engine.stop_all();
    Ok(())
}

#[tauri::command]
fn start_recording(state: tauri::State<'_, AppState>) -> RecordingStatus {
    state.engine.start_recording();
    let (active, count, actions) = state.engine.recording_status();
    RecordingStatus {
        active,
        count,
        actions,
    }
}

#[tauri::command]
fn stop_recording(
    state: tauri::State<'_, AppState>,
    drop_stop_click: Option<bool>,
) -> Result<Vec<Action>, String> {
    Ok(state
        .engine
        .stop_recording(drop_stop_click.unwrap_or(false)))
}

#[tauri::command]
fn recording_status(state: tauri::State<'_, AppState>) -> RecordingStatus {
    let (active, count, actions) = state.engine.recording_status();
    RecordingStatus {
        active,
        count,
        actions,
    }
}

#[tauri::command]
fn start_pause_shortcut_capture(
    state: tauri::State<'_, AppState>,
) -> PauseShortcutCaptureStatus {
    state.engine.start_pause_shortcut_capture()
}

#[tauri::command]
fn pause_shortcut_capture_status(
    state: tauri::State<'_, AppState>,
) -> PauseShortcutCaptureStatus {
    state.engine.pause_shortcut_capture_status()
}

#[tauri::command]
fn cancel_pause_shortcut_capture(
    state: tauri::State<'_, AppState>,
) -> PauseShortcutCaptureStatus {
    state.engine.cancel_pause_shortcut_capture()
}

#[tauri::command]
fn set_pause_shortcut_focus(state: tauri::State<'_, AppState>, text_field_focused: bool) {
    state.engine.set_pause_shortcut_focus(text_field_focused);
}

#[tauri::command]
fn pause_hotkey_status(state: tauri::State<'_, AppState>) -> model::PauseHotkeyStatus {
    state.engine.pause_hotkey_status()
}

fn apply_pause_shortcut_locked(
    state: &AppState,
    shortcut: PauseShortcut,
    confirm: bool,
) -> Result<PauseShortcutApplyResult, String> {
    let recording = state.data.lock().unwrap().recording_shortcut.clone();
    if let Err(code) = validate_pause_shortcut_against_recording(&shortcut, &recording) {
        return Err(format!("i18n:{code}"));
    }
    let warnings: Vec<String> = pause_shortcut_warnings(&shortcut)
        .into_iter()
        .map(str::to_string)
        .collect();
    let conflicts;
    {
        let data = state.data.lock().unwrap();
        conflicts = pause_shortcut_conflicts(&data, &shortcut);
    }
    if (!warnings.is_empty() || !conflicts.is_empty()) && !confirm {
        state.engine.clear_pause_shortcut_capture();
        return Ok(PauseShortcutApplyResult {
            saved: false,
            shortcut,
            warnings,
            conflicts,
        });
    }
    let mut data = state.data.lock().unwrap();
    data.pause_shortcut = shortcut.clone();
    save_locked(state, &data)?;
    drop(data);
    state.engine.set_pause_shortcut(shortcut.clone());
    state.engine.clear_pause_shortcut_capture();
    Ok(PauseShortcutApplyResult {
        saved: true,
        shortcut,
        warnings,
        conflicts,
    })
}

#[tauri::command]
fn apply_pause_shortcut(
    state: tauri::State<'_, AppState>,
    shortcut: PauseShortcut,
    confirm: Option<bool>,
) -> Result<PauseShortcutApplyResult, String> {
    apply_pause_shortcut_locked(&state, shortcut, confirm.unwrap_or(false))
}

#[tauri::command]
fn reset_pause_shortcut(
    state: tauri::State<'_, AppState>,
    confirm: Option<bool>,
) -> Result<PauseShortcutApplyResult, String> {
    apply_pause_shortcut_locked(&state, default_pause_shortcut(), confirm.unwrap_or(false))
}

fn apply_recording_shortcut_locked(
    state: &AppState,
    shortcut: PauseShortcut,
    confirm: bool,
) -> Result<PauseShortcutApplyResult, String> {
    let pause = state.data.lock().unwrap().pause_shortcut.clone();
    if let Err(code) = validate_recording_shortcut(&shortcut, &pause) {
        return Err(format!("i18n:{code}"));
    }
    let warnings: Vec<String> = recording_shortcut_warnings(&shortcut)
        .into_iter()
        .map(str::to_string)
        .collect();
    let conflicts;
    {
        let data = state.data.lock().unwrap();
        conflicts = pause_shortcut_conflicts(&data, &shortcut);
    }
    if (!warnings.is_empty() || !conflicts.is_empty()) && !confirm {
        state.engine.clear_recording_shortcut_capture();
        return Ok(PauseShortcutApplyResult {
            saved: false,
            shortcut,
            warnings,
            conflicts,
        });
    }
    let mut data = state.data.lock().unwrap();
    data.recording_shortcut = shortcut.clone();
    save_locked(state, &data)?;
    drop(data);
    state.engine.set_recording_shortcut(shortcut.clone());
    state.engine.clear_recording_shortcut_capture();
    Ok(PauseShortcutApplyResult {
        saved: true,
        shortcut,
        warnings,
        conflicts,
    })
}

#[tauri::command]
fn apply_recording_shortcut(
    state: tauri::State<'_, AppState>,
    shortcut: PauseShortcut,
    confirm: Option<bool>,
) -> Result<PauseShortcutApplyResult, String> {
    apply_recording_shortcut_locked(&state, shortcut, confirm.unwrap_or(false))
}

#[tauri::command]
fn reset_recording_shortcut(
    state: tauri::State<'_, AppState>,
    confirm: Option<bool>,
) -> Result<PauseShortcutApplyResult, String> {
    apply_recording_shortcut_locked(
        &state,
        default_recording_shortcut(),
        confirm.unwrap_or(false),
    )
}

#[tauri::command]
fn recording_hotkey_status(state: tauri::State<'_, AppState>) -> model::PauseHotkeyStatus {
    state.engine.recording_hotkey_status()
}

#[tauri::command]
fn set_recording_context(
    state: tauri::State<'_, AppState>,
    editor_open: bool,
    modal_open: bool,
) {
    state.engine.set_recording_context(editor_open, modal_open);
}

/// Fallback used by the webview to report keys while the Macrit window is
/// focused. The global hook also records them when it is not preempted.
#[tauri::command]
fn record_ui_key(state: tauri::State<'_, AppState>, id: String, down: bool) {
    state.engine.record_ui_key(&id, down);
}

/// Fallback used by the webview to report mouse buttons while the Macrit
/// window is focused. The global hook also records them when possible.
#[tauri::command]
fn record_ui_mouse(state: tauri::State<'_, AppState>, button: String, down: bool) {
    state.engine.record_ui_mouse(&button, down);
}

#[tauri::command]
fn pick_executable() -> Option<String> {
    rfd::FileDialog::new()
        .add_filter("Aplicativos", &["exe"])
        .set_title("Escolha o aplicativo")
        .pick_file()
        .map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
fn pick_import_profile(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> import::ImportPickOutcome {
    let language = state.data.lock().unwrap().language.clone();
    let mut dialog = rfd::FileDialog::new()
        .add_filter(import::filter_label(&language), &["json"])
        .set_title(import::pick_title(&language));
    // rfd maps this to IFileDialog::SetFolder on Windows, which initializes the
    // dialog in the given folder instead of the last folder the shell remembers.
    if let Some(directory) = import::initial_directory(
        app.path().download_dir().ok(),
        app.path().desktop_dir().ok(),
    ) {
        dialog = dialog.set_directory(directory);
    }
    let picked = dialog.pick_file();
    let Some(path) = picked else {
        return import::ImportPickOutcome {
            canceled: true,
            preview: None,
            issues: Vec::new(),
        };
    };
    let parsed =
        match import::read_profile_file(&path).and_then(|raw| import::parse_profile_json(&raw)) {
            Ok(parsed) => parsed,
            Err(issues) => {
                return import::ImportPickOutcome {
                    canceled: false,
                    preview: None,
                    issues,
                }
            }
        };

    let token = uuid::Uuid::new_v4().to_string();
    let mut preview = import::preview(token.clone(), &parsed);
    {
        let data = state.data.lock().unwrap();
        let (_, conflicts) =
            profile_switch::resolve_import_programs(&data.profiles, &parsed.profile.programs);
        preview.program_conflicts = conflicts;
    }
    let mut pending = state.pending_imports.lock().unwrap();
    pending.retain(|_, item| item.created.elapsed() < PENDING_IMPORT_TTL);
    pending.insert(
        token,
        PendingImport {
            parsed,
            created: Instant::now(),
        },
    );
    import::ImportPickOutcome {
        canceled: false,
        preview: Some(preview),
        issues: Vec::new(),
    }
}

#[tauri::command]
fn confirm_import_profile(
    state: tauri::State<'_, AppState>,
    token: String,
    name: String,
) -> Result<Profile, String> {
    ensure_not_recording(&state)?;
    let pending = state
        .pending_imports
        .lock()
        .unwrap()
        .remove(&token)
        .ok_or_else(|| "i18n:import.tokenExpired".to_string())?;
    if pending.created.elapsed() >= PENDING_IMPORT_TTL {
        return Err("i18n:import.tokenExpired".into());
    }
    let mut prepared = import::prepare_for_save(&pending.parsed, &name).map_err(|issues| {
        issues
            .first()
            .map(|issue| format!("i18n:{}", issue.code))
            .unwrap_or_else(|| "i18n:import.invalidField".to_string())
    })?;

    let mut data = state.data.lock().unwrap();
    let mut next = data.clone();
    // A program link that already belongs to another profile is not applied.
    let (kept_programs, _) =
        profile_switch::resolve_import_programs(&next.profiles, &prepared.profile.programs);
    prepared.profile.programs = kept_programs;
    let had_active = next
        .profiles
        .iter()
        .any(|profile| profile.id == next.active_profile_id);
    next.profiles.push(prepared.profile.clone());
    next.macros.extend(prepared.macros);
    next.bindings.extend(prepared.bindings);
    if !had_active {
        next.active_profile_id = prepared.profile.id.clone();
        next.manual_profile_id = prepared.profile.id.clone();
    }
    store::save_imported_profile(&next, &prepared.profile)?;
    *data = next;
    drop(data);
    Ok(prepared.profile)
}

#[tauri::command]
fn open_data_folder() -> Result<(), String> {
    let dir = store::data_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer.exe")
            .arg(&dir)
            .creation_flags(0x0800_0000)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn set_settings(
    state: tauri::State<'_, AppState>,
    close_to_tray: bool,
    start_with_windows: bool,
    auto_switch_profiles: bool,
) -> Result<PublicState, String> {
    // Só mexe no registro quando o valor realmente muda. Assim, alternar
    // "fechar para a bandeja" não reativa uma inicialização desligada no
    // Gerenciador de Tarefas.
    if start_with_windows != autostart::is_enabled() {
        autostart::set_enabled(start_with_windows)?;
    }
    let mut data = state.data.lock().unwrap();
    data.close_to_tray = close_to_tray;
    data.start_with_windows = autostart::is_enabled();
    data.auto_switch_profiles = auto_switch_profiles;
    save_locked(&state, &data)?;
    drop(data);
    Ok(snapshot(&state))
}

#[tauri::command]
fn set_sound_settings(
    state: tauri::State<'_, AppState>,
    sound_volume: i64,
    sound_last_volume: i64,
    macro_sound_volume: i64,
    macro_sound_last_volume: i64,
    profile_sound_volume: i64,
    profile_sound_last_volume: i64,
    recording_sound_volume: i64,
    recording_sound_last_volume: i64,
) -> Result<PublicState, String> {
    let sound_volume = model::normalize_sound_volume(sound_volume);
    let sound_last_volume = model::normalize_sound_last_volume(sound_last_volume);
    let macro_sound_volume = model::normalize_sound_volume(macro_sound_volume);
    let macro_sound_last_volume = model::normalize_sound_last_volume(macro_sound_last_volume);
    let profile_sound_volume = model::normalize_sound_volume(profile_sound_volume);
    let profile_sound_last_volume = model::normalize_sound_last_volume(profile_sound_last_volume);
    let recording_sound_volume = model::normalize_sound_volume(recording_sound_volume);
    let recording_sound_last_volume =
        model::normalize_sound_last_volume(recording_sound_last_volume);
    {
        let mut data = state.data.lock().unwrap();
        if data.sound_volume == sound_volume
            && data.sound_last_volume == sound_last_volume
            && data.macro_sound_volume == macro_sound_volume
            && data.macro_sound_last_volume == macro_sound_last_volume
            && data.profile_sound_volume == profile_sound_volume
            && data.profile_sound_last_volume == profile_sound_last_volume
            && data.recording_sound_volume == recording_sound_volume
            && data.recording_sound_last_volume == recording_sound_last_volume
        {
            return Ok(snapshot(&state));
        }
        data.sound_volume = sound_volume;
        data.sound_last_volume = sound_last_volume;
        data.macro_sound_volume = macro_sound_volume;
        data.macro_sound_last_volume = macro_sound_last_volume;
        data.profile_sound_volume = profile_sound_volume;
        data.profile_sound_last_volume = profile_sound_last_volume;
        data.recording_sound_volume = recording_sound_volume;
        data.recording_sound_last_volume = recording_sound_last_volume;
        save_locked(&state, &data)?;
    }
    // Mutar (volume 0) interrompe na hora o som daquela linha; a linha de
    // Pausar/Retomar continua tendo prioridade sobre as demais.
    if sound_volume == 0 {
        state.engine.stop_sound();
    } else if profile_sound_volume == 0 {
        state.engine.stop_profile_sound();
    } else if macro_sound_volume == 0 {
        state.engine.stop_macro_sound();
    } else if recording_sound_volume == 0 {
        state.engine.stop_recording_sound();
    }
    Ok(snapshot(&state))
}

#[tauri::command]
fn test_sound(state: tauri::State<'_, AppState>, kind: String) {
    let cue = match kind.as_str() {
        "resume" => sound::Cue::Resume,
        "pause" => sound::Cue::Pause,
        "macro_activate" => sound::Cue::MacroActivate,
        "macro_deactivate" => sound::Cue::MacroDeactivate,
        "profile_switch" => sound::Cue::ProfileSwitch,
        "recording_start" => sound::Cue::RecordingStart,
        "recording_stop" => sound::Cue::RecordingStop,
        "recording_error" => sound::Cue::RecordingError,
        _ => return,
    };
    state.engine.play_test_sound(cue);
}

#[tauri::command]
fn list_open_programs() -> Vec<open_programs::OpenProgram> {
    open_programs::list_open_programs()
}

#[tauri::command]
fn program_icons(paths: Vec<String>) -> std::collections::HashMap<String, String> {
    open_programs::program_icons(&paths)
}

#[tauri::command]
fn set_ui_language(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    language: String,
) -> Result<(), String> {
    let language = normalize_language(&language);
    let fresh_profile_id = state.fresh_initial_profile.lock().unwrap().take();
    {
        let mut data = state.data.lock().unwrap();
        let mut changed = false;
        if data.language != language {
            data.language = language.clone();
            changed = true;
        }
        if let Some(fresh_id) = fresh_profile_id {
            if let Some(profile) = data.profiles.iter_mut().find(|p| p.id == fresh_id) {
                let localized = default_profile_name(&language).to_string();
                if profile.name != localized {
                    profile.name = localized;
                    changed = true;
                }
            }
        }
        if changed {
            save_locked(&state, &data)?;
        }
    }
    tray::refresh_language(&app, &language)
}

#[cfg(windows)]
fn claim_single_instance() -> bool {
    use std::sync::atomic::{AtomicIsize, Ordering};
    use windows::core::w;
    use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS};
    use windows::Win32::System::Threading::CreateMutexW;

    static MUTEX_HANDLE: AtomicIsize = AtomicIsize::new(0);
    unsafe {
        match CreateMutexW(None, true, w!("Local\\MacritSingleInstance")) {
            Ok(handle) => {
                if GetLastError() == ERROR_ALREADY_EXISTS {
                    return false;
                }
                MUTEX_HANDLE.store(handle.0 as isize, Ordering::SeqCst);
                true
            }
            // Se a criação falhar, não bloqueie o aplicativo.
            Err(_) => true,
        }
    }
}

/// Evento nomeado usado para avisar a instância já em execução que a janela
/// deve ser trazida para frente. O evento em si não mostra a janela: quem a
/// mostra é o Tauri, dentro da instância existente, para manter o estado
/// interno de visibilidade/minimização sincronizado.
#[cfg(windows)]
fn create_show_event() -> Option<isize> {
    use windows::core::w;
    use windows::Win32::System::Threading::CreateEventW;

    unsafe {
        CreateEventW(None, false, false, w!("Local\\MacritShowWindow"))
            .ok()
            .map(|handle| handle.0 as isize)
    }
}

#[cfg(windows)]
fn notify_existing_instance() {
    use std::time::Duration;
    use windows::core::w;
    use windows::Win32::System::Threading::{OpenEventW, SetEvent, EVENT_MODIFY_STATE};
    use windows::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY};

    // A segunda instância acabou de ser aberta pelo usuário, então pode
    // transferir o direito de ficar em primeiro plano para a instância antiga.
    unsafe {
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }

    for _ in 0..40 {
        unsafe {
            if let Ok(handle) = OpenEventW(EVENT_MODIFY_STATE, false, w!("Local\\MacritShowWindow"))
            {
                let _ = SetEvent(handle);
                return;
            }
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

#[cfg(windows)]
fn spawn_show_listener(app: tauri::AppHandle, event: isize) {
    use windows::Win32::Foundation::{HANDLE, WAIT_OBJECT_0};
    use windows::Win32::System::Threading::{WaitForSingleObject, INFINITE};

    std::thread::spawn(move || unsafe {
        let handle = HANDLE(event as _);
        loop {
            if WaitForSingleObject(handle, INFINITE) != WAIT_OBJECT_0 {
                break;
            }
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                tray::show_main_window(&handle);
            });
        }
    });
}

pub fn run() {
    let launched_by_autostart = std::env::args().any(|arg| arg == "--autostart");

    #[cfg(windows)]
    let show_event = {
        if !claim_single_instance() {
            // Um início automático enquanto já existe uma instância não deve
            // trazer a janela para frente; apenas uma abertura manual deve.
            if !launched_by_autostart {
                notify_existing_instance();
            }
            return;
        }
        create_show_event()
    };

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(window_state::STATE_FLAGS)
                .skip_initial_state("main")
                .build(),
        )
        .manage(updater::PendingUpdate::default())
        .setup(move |app| {
            let (mut loaded, warnings, fresh_initial_profile) = store::load_with_fresh();
            // O registro é a fonte de verdade para a inicialização automática.
            let startup_enabled = autostart::is_enabled();
            if loaded.start_with_windows != startup_enabled {
                loaded.start_with_windows = startup_enabled;
                let _ = store::save_without_renaming(&loaded);
            }
            // Instalações antigas gravaram o comando sem `--autostart`; a
            // migração também corrige o caminho após atualizações.
            let _ = autostart::ensure_autostart_argument();
            let start_hidden = launched_by_autostart && loaded.close_to_tray;
            let language = loaded.language.clone();
            let data = Arc::new(Mutex::new(loaded));
            let hwnd = app
                .get_webview_window("main")
                .and_then(|w| w.hwnd().ok())
                .map(|h| h.0 as isize)
                .unwrap_or(0);
            let engine = Engine::new(data.clone(), hwnd, app.handle().clone());
            engine.start();
            app.manage(AppState {
                data,
                engine,
                warnings: Mutex::new(warnings),
                pending_imports: Mutex::new(HashMap::new()),
                fresh_initial_profile: Mutex::new(fresh_initial_profile),
            });
            // Posiciona a janela antes de qualquer show(): restaura o estado
            // salvo válido ou aplica o padrão centralizado no monitor principal.
            app.manage(window_state::PlacementTracker::default());
            if let Err(error) = window_state::apply_startup_placement(app.handle()) {
                eprintln!("[macrit] estado da janela: {error}");
            }
            tray::create(app.handle(), &language)?;
            #[cfg(windows)]
            if let Some(event) = show_event {
                spawn_show_listener(app.handle().clone(), event);
            }
            // O início automático só fica oculto quando o usuário escolheu ir
            // para a bandeja ao fechar. Abertura manual sempre mostra a janela.
            if !start_hidden {
                tray::show_main_window(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if matches!(
                event,
                tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_)
            ) && !window.is_minimized().unwrap_or(false)
                && !window.is_maximized().unwrap_or(false)
            {
                if let (Ok(position), Ok(size)) =
                    (window.outer_position(), window.inner_size())
                {
                    window_state::track(
                        window.app_handle(),
                        position.x,
                        position.y,
                        size.width,
                        size.height,
                    );
                }
                return;
            }
            if let tauri::WindowEvent::Focused(_) = event {
                let state = window.app_handle().state::<AppState>();
                state.engine.refresh_pause_hotkey();
                state.engine.refresh_recording_hotkey();
                return;
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if tray::exit_allowed() {
                    return;
                }
                let app = window.app_handle();
                let state = app.state::<AppState>();
                let close_to_tray = state.data.lock().unwrap().close_to_tray;
                if close_to_tray {
                    api.prevent_close();
                    // Ir para a bandeja também é uma parada: nenhuma macro
                    // pode continuar injetando eventos com a janela fechada.
                    state.engine.stop_all_and_wait();
                    // Persiste já o estado ao ir para a bandeja, sem gravar
                    // visibilidade/estado minimizado.
                    window_state::save(app);
                    let _ = window.hide();
                    maybe_show_tray_notice(app, &state);
                } else {
                    state.engine.stop_all_and_wait();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_state,
            set_engine_paused,
            create_profile,
            update_profile,
            update_profile_keyboard,
            rename_profile,
            select_profile,
            delete_profile,
            set_auto_switch_blocked,
            profile_program_conflicts,
            reorder_profiles,
            create_macro,
            update_macro,
            delete_macro,
            reorder_macros,
            set_binding,
            reset_binding,
            disable_binding,
            start_recording,
            stop_recording,
            recording_status,
            start_pause_shortcut_capture,
            pause_shortcut_capture_status,
            cancel_pause_shortcut_capture,
            apply_pause_shortcut,
            reset_pause_shortcut,
            set_pause_shortcut_focus,
            pause_hotkey_status,
            apply_recording_shortcut,
            reset_recording_shortcut,
            recording_hotkey_status,
            set_recording_context,
            record_ui_key,
            record_ui_mouse,
            pick_executable,
            pick_import_profile,
            confirm_import_profile,
            export_profile,
            open_data_folder,
            set_settings,
            set_sound_settings,
            test_sound,
            list_open_programs,
            program_icons,
            set_ui_language,
            updater::get_app_version,
            updater::check_for_update,
            updater::install_update
        ])
        .build(tauri::generate_context!())
        .expect("error while building Macrit");
    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            window_state::save(app_handle);
        }
    });
}

fn maybe_show_tray_notice(app: &tauri::AppHandle, state: &AppState) {
    let (show, language) = {
        let mut data = state.data.lock().unwrap();
        if data.tray_notice_shown {
            return;
        }
        data.tray_notice_shown = true;
        let language = data.language.clone();
        let _ = save_locked(&state, &data);
        (true, language)
    };
    if show {
        tray::show_notice(app, &language);
    }
}
