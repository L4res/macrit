use crate::model::{
    is_valid_profile_id, AppData, Macro, ProfileFile, SettingsFile, StartupWarning,
    APP_DATA_VERSION, PROFILE_FILE_VERSION, SETTINGS_FILE_VERSION,
};
use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// `%APPDATA%\Macrit` on Windows. The fallback is only used when the system
/// does not expose APPDATA (for example, in some test environments).
pub fn data_dir() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        return PathBuf::from(appdata).join("Macrit");
    }
    PathBuf::from(".").join("MacritData")
}

pub fn settings_file(root: &Path) -> PathBuf {
    root.join("settings.json")
}

pub fn profiles_dir(root: &Path) -> PathBuf {
    root.join("profiles")
}

pub fn profile_file(root: &Path, profile_id: &str) -> PathBuf {
    profiles_dir(root).join(format!("{profile_id}.json"))
}

pub fn legacy_data_file(root: &Path) -> PathBuf {
    root.join("macrit.json")
}

fn backups_dir(root: &Path) -> PathBuf {
    root.join("backups")
}

/// Writes a file atomically: the contents go to a temporary file in the same
/// directory, are flushed to disk, and only then replace the destination.
/// `std::fs::rename` replaces an existing file on Windows (MOVEFILE_REPLACE_
/// EXISTING) and on Unix, so a crash never leaves a half-written JSON.
fn storage_error(code: &str, detail: impl std::fmt::Display) -> String {
    // The detail stays in stderr for diagnostics; the UI receives a stable
    // code that the frontend translates into the active language.
    eprintln!("[macrit] armazenamento ({code}): {detail}");
    format!("i18n:error.{code}")
}

fn write_atomic(path: &Path, contents: &str) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| storage_error("storagePath", "caminho sem pasta"))?;
    fs::create_dir_all(parent)
        .map_err(|e| storage_error("storageCreateDir", format!("{e} (pasta de dados)")))?;
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| storage_error("storagePath", "nome inválido"))?;
    let tmp = parent.join(format!(".{name}.tmp"));
    {
        let mut file = fs::File::create(&tmp)
            .map_err(|e| storage_error("storageWrite", format!("{e} ({}).", tmp.display())))?;
        file.write_all(contents.as_bytes())
            .map_err(|e| storage_error("storageWrite", format!("{e} ({}).", tmp.display())))?;
        file.sync_all()
            .map_err(|e| storage_error("storageSync", format!("{e} ({}).", tmp.display())))?;
    }
    if let Err(error) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(storage_error(
            "storageRename",
            format!("{error} ({}).", path.display()),
        ));
    }
    Ok(())
}

fn write_json_atomic<T: serde::Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let json =
        serde_json::to_string_pretty(value).map_err(|e| storage_error("storageSerialize", e))?;
    write_atomic(path, &json)
}

/// Keeps the damaged file as `<id>.bak` and removes it from the active folder
/// so the rest of the application can keep working.
fn isolate_corrupted(path: &Path) {
    let bak = path.with_extension("bak");
    let _ = fs::copy(path, &bak);
    let _ = fs::remove_file(path);
}

fn scan_profile_ids(root: &Path) -> Vec<String> {
    let mut ids = Vec::new();
    let Ok(entries) = fs::read_dir(profiles_dir(root)) else {
        return ids;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
            if is_valid_profile_id(stem) {
                ids.push(stem.to_string());
            }
        }
    }
    ids.sort();
    ids
}

/// Applies the saved display order to a profile's macros. Unknown IDs are
/// ignored and macros missing from the list keep their relative file order,
/// which makes hand-edited or older files safe to load.
fn reorder_macros(macros: &mut Vec<Macro>, order: &[String]) {
    if order.is_empty() {
        return;
    }
    let mut remaining: Vec<_> = macros.drain(..).collect();
    let mut ordered = Vec::with_capacity(remaining.len());
    for id in order {
        if let Some(position) = remaining.iter().position(|m| &m.id == id) {
            ordered.push(remaining.remove(position));
        }
    }
    ordered.extend(remaining);
    *macros = ordered;
}

fn read_profile(
    root: &Path,
    profile_id: &str,
    warnings: &mut Vec<StartupWarning>,
) -> Option<ProfileFile> {
    if !is_valid_profile_id(profile_id) {
        warnings.push(StartupWarning::with_name("corruptedProfile", profile_id));
        return None;
    }
    let path = profile_file(root, profile_id);
    let raw = match fs::read_to_string(&path) {
        Ok(raw) => raw,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            warnings.push(StartupWarning::with_name("missingProfile", profile_id));
            return None;
        }
        Err(_) => {
            // A transient read error (antivirus, permissions) must not delete
            // the profile. It is skipped for this run only.
            warnings.push(StartupWarning::with_name("unreadableProfile", profile_id));
            return None;
        }
    };
    let mut file: ProfileFile = match serde_json::from_str(&raw) {
        Ok(file) => file,
        Err(_) => {
            isolate_corrupted(&path);
            warnings.push(StartupWarning::with_name("corruptedProfile", profile_id));
            return None;
        }
    };
    if file.profile.id != profile_id {
        // The file name and the internal ID must agree, otherwise two files
        // could claim the same profile.
        isolate_corrupted(&path);
        warnings.push(StartupWarning::with_name("corruptedProfile", profile_id));
        return None;
    }

    // A profile file only owns its own macros and bindings. Forcing the owner
    // here prevents a hand-edited file from injecting into another profile.
    for mac in &mut file.macros {
        mac.profile_id = profile_id.to_string();
    }
    reorder_macros(&mut file.macros, &file.macro_order);
    for binding in &mut file.bindings {
        binding.profile_id = profile_id.to_string();
    }
    let macro_ids: HashSet<String> = file.macros.iter().map(|m| m.id.clone()).collect();
    file.bindings.retain(|binding| {
        binding
            .macro_id
            .as_ref()
            .map(|id| macro_ids.contains(id))
            .unwrap_or(true)
    });
    Some(file)
}

fn load_new_format(root: &Path, warnings: &mut Vec<StartupWarning>) -> Result<AppData, String> {
    let raw = fs::read_to_string(settings_file(root))
        .map_err(|e| format!("Não foi possível ler o índice de perfis: {e}"))?;
    let settings: SettingsFile = serde_json::from_str(&raw)
        .map_err(|e| format!("O índice de perfis está corrompido: {e}"))?;

    let mut order = settings.profile_order;
    if order.is_empty() {
        order = scan_profile_ids(root);
    }

    let mut profiles = Vec::new();
    let mut macros = Vec::new();
    let mut bindings = Vec::new();
    let mut seen = HashSet::new();
    for id in order {
        if !seen.insert(id.clone()) {
            continue;
        }
        let Some(file) = read_profile(root, &id, warnings) else {
            continue;
        };
        profiles.push(file.profile);
        macros.extend(file.macros);
        bindings.extend(file.bindings);
    }

    let mut data = AppData {
        version: APP_DATA_VERSION,
        profiles,
        active_profile_id: settings.active_profile_id,
        macros,
        bindings,
        language: settings.language,
        close_to_tray: settings.close_to_tray,
        start_with_windows: settings.start_with_windows,
        tray_notice_shown: settings.tray_notice_shown,
    };
    data.normalize();
    Ok(data)
}

/// Rebuilds the index from the profile files when `settings.json` itself is
/// unreadable. Profile files are independent, so this recovers the data.
fn rebuild_from_profiles(root: &Path, warnings: &mut Vec<StartupWarning>) -> AppData {
    let ids = scan_profile_ids(root);
    let mut profiles = Vec::new();
    let mut macros = Vec::new();
    let mut bindings = Vec::new();
    for id in ids {
        if let Some(file) = read_profile(root, &id, warnings) {
            profiles.push(file.profile);
            macros.extend(file.macros);
            bindings.extend(file.bindings);
        }
    }
    let mut data = AppData {
        version: APP_DATA_VERSION,
        profiles,
        active_profile_id: crate::model::DEFAULT_PROFILE_ID.to_string(),
        macros,
        bindings,
        ..AppData::default()
    };
    data.normalize();
    data
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0)
}

fn backup_legacy(root: &Path) -> Result<PathBuf, String> {
    let legacy = legacy_data_file(root);
    let dir = backups_dir(root);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Não foi possível criar a pasta de backups: {e}"))?;
    let target = dir.join(format!("macrit-legacy-{}.json", timestamp()));
    fs::copy(&legacy, &target)
        .map_err(|e| format!("Não foi possível criar a cópia de segurança: {e}"))?;
    Ok(target)
}

fn same_data(a: &AppData, b: &AppData) -> bool {
    serde_json::to_value(a).ok() == serde_json::to_value(b).ok()
}

/// Converts the old single `macrit.json` into the split format.
///
/// A copy of the legacy file is made first. The new files are written and read
/// back; only when the read-back matches the legacy data is `macrit.json`
/// removed.
fn migrate_legacy(root: &Path, warnings: &mut Vec<StartupWarning>) -> Result<AppData, String> {
    let raw = fs::read_to_string(legacy_data_file(root))
        .map_err(|e| format!("Não foi possível ler os dados antigos: {e}"))?;
    let mut legacy: AppData = serde_json::from_str(&raw)
        .map_err(|e| format!("Os dados antigos estão corrompidos: {e}"))?;
    legacy.normalize();

    // Never migrate without a safety copy.
    backup_legacy(root)?;
    save_to(root, &legacy)?;

    let mut validation_warnings = Vec::new();
    let check = load_new_format(root, &mut validation_warnings)?;
    if !same_data(&legacy, &check) {
        // Keep the legacy file so the user can retry/recover.
        warnings.push(StartupWarning::new("legacyMigrationFailed"));
        return Err("Não foi possível validar a migração dos dados antigos.".into());
    }

    let _ = fs::remove_file(legacy_data_file(root));
    warnings.push(StartupWarning::new("legacyMigrated"));
    Ok(check)
}

pub fn load() -> (AppData, Vec<StartupWarning>) {
    load_from(&data_dir())
}

fn load_from(root: &Path) -> (AppData, Vec<StartupWarning>) {
    let mut warnings = Vec::new();

    if settings_file(root).exists() {
        match load_new_format(root, &mut warnings) {
            Ok(data) => {
                // Persist the cleaned index when a profile was isolated, so a
                // missing/corrupt file is not reported on every startup. A
                // transient read error is not persisted; it may recover.
                let should_persist = warnings
                    .iter()
                    .any(|w| w.code == "corruptedProfile" || w.code == "missingProfile");
                if should_persist {
                    let _ = save_to(root, &data);
                }
                return (data, warnings);
            }
            Err(_) => {
                warnings.push(StartupWarning::new("settingsCorrupted"));
                let data = rebuild_from_profiles(root, &mut warnings);
                let _ = save_to(root, &data);
                return (data, warnings);
            }
        }
    }

    if legacy_data_file(root).exists() {
        match migrate_legacy(root, &mut warnings) {
            Ok(data) => return (data, warnings),
            Err(_) => {
                // Migration could not be validated. Keep working from the
                // legacy data in memory and leave the old file untouched.
                if let Ok(raw) = fs::read_to_string(legacy_data_file(root)) {
                    if let Ok(mut data) = serde_json::from_str::<AppData>(&raw) {
                        data.normalize();
                        return (data, warnings);
                    }
                }
            }
        }
    }

    let data = AppData::default();
    let _ = save_to(root, &data);
    (data, warnings)
}

pub fn save(data: &AppData) -> Result<(), String> {
    save_to(&data_dir(), data)
}

fn save_to(root: &Path, data: &AppData) -> Result<(), String> {
    fs::create_dir_all(profiles_dir(root)).map_err(|e| storage_error("storageProfilesDir", e))?;

    for profile in &data.profiles {
        if !is_valid_profile_id(&profile.id) {
            return Err(storage_error("storageInvalidProfile", &profile.id));
        }
        let profile_macros: Vec<_> = data
            .macros
            .iter()
            .filter(|m| m.profile_id == profile.id)
            .cloned()
            .collect();
        let file = ProfileFile {
            version: PROFILE_FILE_VERSION,
            profile: profile.clone(),
            macro_order: profile_macros.iter().map(|m| m.id.clone()).collect(),
            macros: profile_macros,
            bindings: data
                .bindings
                .iter()
                .filter(|b| b.profile_id == profile.id)
                .cloned()
                .collect(),
        };
        write_json_atomic(&profile_file(root, &profile.id), &file)?;
    }

    // The index is written after the profile files: a crash in between leaves
    // orphan profile files (ignored) instead of an index pointing at missing
    // files.
    let settings = SettingsFile {
        version: SETTINGS_FILE_VERSION,
        active_profile_id: data.active_profile_id.clone(),
        profile_order: data.profiles.iter().map(|p| p.id.clone()).collect(),
        language: data.language.clone(),
        close_to_tray: data.close_to_tray,
        start_with_windows: data.start_with_windows,
        tray_notice_shown: data.tray_notice_shown,
    };
    write_json_atomic(&settings_file(root), &settings)?;

    // Remove files of profiles that were deleted. `.bak` files are kept.
    let valid: HashSet<&str> = data.profiles.iter().map(|p| p.id.as_str()).collect();
    if let Ok(entries) = fs::read_dir(profiles_dir(root)) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            if !valid.contains(stem) {
                fs::remove_file(&path).map_err(|e| storage_error("storageRemoveProfile", e))?;
            }
        }
    }
    Ok(())
}

/// Reads back the persisted files and tells whether a profile file still
/// exists. Used to confirm that a deletion really reached the disk.
pub fn profile_exists_on_disk(profile_id: &str) -> Result<bool, String> {
    if !is_valid_profile_id(profile_id) {
        return Ok(false);
    }
    Ok(profile_file(&data_dir(), profile_id).exists())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{
        Binding, Device, Macro, MacroType, Profile, DEFAULT_KEYBOARD_LAYOUT, DEFAULT_KEYBOARD_SIZE,
        DEFAULT_PROFILE_ID,
    };

    fn temp_root() -> PathBuf {
        let mut root = std::env::temp_dir();
        root.push(format!("macrit-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        root
    }

    fn profile(id: &str, name: &str) -> Profile {
        Profile {
            id: id.into(),
            name: name.into(),
            is_default: id == DEFAULT_PROFILE_ID,
            keyboard_size: DEFAULT_KEYBOARD_SIZE.into(),
            keyboard_layout: DEFAULT_KEYBOARD_LAYOUT.into(),
        }
    }

    fn data_with_two_profiles() -> AppData {
        let mut data = AppData::default();
        data.profiles.push(profile("p1", "Game"));
        data.macros.push(Macro {
            id: "m1".into(),
            profile_id: "p1".into(),
            name: "Macro".into(),
            macro_type: MacroType::Once,
            actions: Vec::new(),
        });
        data.bindings.push(Binding {
            profile_id: "p1".into(),
            device: Device::Keyboard,
            button_id: "F1".into(),
            macro_id: Some("m1".into()),
            disabled: false,
        });
        data
    }

    #[test]
    fn writes_one_file_per_profile_plus_index() {
        let root = temp_root();
        let data = data_with_two_profiles();
        save_to(&root, &data).unwrap();

        assert!(settings_file(&root).exists());
        assert!(profile_file(&root, "default").exists());
        assert!(profile_file(&root, "p1").exists());
        assert!(!legacy_data_file(&root).exists());

        let index: SettingsFile =
            serde_json::from_str(&fs::read_to_string(settings_file(&root)).unwrap()).unwrap();
        assert_eq!(index.version, SETTINGS_FILE_VERSION);
        assert_eq!(index.profile_order, vec!["default", "p1"]);

        let p1: ProfileFile =
            serde_json::from_str(&fs::read_to_string(profile_file(&root, "p1")).unwrap()).unwrap();
        assert_eq!(p1.version, PROFILE_FILE_VERSION);
        assert_eq!(p1.profile.name, "Game");
        assert_eq!(p1.macro_order, vec!["m1"]);
        assert_eq!(p1.macros.len(), 1);
        assert_eq!(p1.bindings.len(), 1);

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn loads_split_files_without_mixing_profiles() {
        let root = temp_root();
        save_to(&root, &data_with_two_profiles()).unwrap();
        let (loaded, warnings) = load_from(&root);
        assert!(warnings.is_empty());
        assert_eq!(loaded.profiles.len(), 2);
        assert_eq!(loaded.macros.len(), 1);
        assert_eq!(loaded.macros[0].profile_id, "p1");
        assert_eq!(loaded.bindings.len(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn applies_saved_macro_order_and_ignores_unknown_ids() {
        let root = temp_root();
        let mut data = AppData::default();
        for (id, name) in [("a", "A"), ("b", "B"), ("c", "C")] {
            data.macros.push(Macro {
                id: id.into(),
                profile_id: DEFAULT_PROFILE_ID.into(),
                name: name.into(),
                macro_type: MacroType::Once,
                actions: Vec::new(),
            });
        }
        save_to(&root, &data).unwrap();

        let path = profile_file(&root, DEFAULT_PROFILE_ID);
        let mut file: ProfileFile =
            serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        file.macro_order = vec!["c".into(), "a".into(), "missing".into()];
        fs::write(&path, serde_json::to_string_pretty(&file).unwrap()).unwrap();

        let (loaded, warnings) = load_from(&root);
        assert!(warnings.is_empty());
        let ids: Vec<_> = loaded.macros.iter().map(|m| m.id.as_str()).collect();
        assert_eq!(ids, vec!["c", "a", "b"]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn loads_version_3_profile_without_screenshot_action() {
        let root = temp_root();
        save_to(&root, &data_with_two_profiles()).unwrap();

        // Rewrites the profile with the previous format version and without
        // macroOrder, as an older Macrit installation would have saved it.
        let path = profile_file(&root, "p1");
        let mut file: ProfileFile =
            serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        file.version = 3;
        file.macro_order.clear();
        fs::write(&path, serde_json::to_string_pretty(&file).unwrap()).unwrap();

        let (loaded, warnings) = load_from(&root);
        assert!(warnings.is_empty());
        assert!(loaded.profiles.iter().any(|p| p.id == "p1"));
        assert!(loaded.macros.iter().any(|m| m.id == "m1"));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn corrupt_profile_is_isolated_and_backed_up() {
        let root = temp_root();
        save_to(&root, &data_with_two_profiles()).unwrap();
        fs::write(profile_file(&root, "p1"), "{ not valid json").unwrap();

        let (loaded, warnings) = load_from(&root);
        assert!(warnings
            .iter()
            .any(|w| w.code == "corruptedProfile" && w.name.as_deref() == Some("p1")));
        assert!(!profile_file(&root, "p1").exists());
        assert!(profile_file(&root, "p1").with_extension("bak").exists());
        // Default profile and the index keep working.
        assert!(loaded.profiles.iter().any(|p| p.id == DEFAULT_PROFILE_ID));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn deleting_a_profile_removes_only_its_file() {
        let root = temp_root();
        let mut data = data_with_two_profiles();
        save_to(&root, &data).unwrap();
        data.delete_profile("p1").unwrap();
        save_to(&root, &data).unwrap();

        assert!(!profile_file(&root, "p1").exists());
        assert!(profile_file(&root, "default").exists());
        let index: SettingsFile =
            serde_json::from_str(&fs::read_to_string(settings_file(&root)).unwrap()).unwrap();
        assert_eq!(index.profile_order, vec!["default"]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn migrates_legacy_file_and_keeps_a_backup() {
        let root = temp_root();
        let legacy = data_with_two_profiles();
        fs::create_dir_all(&root).unwrap();
        fs::write(
            legacy_data_file(&root),
            serde_json::to_string_pretty(&legacy).unwrap(),
        )
        .unwrap();

        let (loaded, warnings) = load_from(&root);
        assert!(warnings.iter().any(|w| w.code == "legacyMigrated"));
        assert!(!legacy_data_file(&root).exists());
        assert!(profile_file(&root, "p1").exists());
        assert!(settings_file(&root).exists());
        let backups: Vec<_> = fs::read_dir(backups_dir(&root))
            .unwrap()
            .flatten()
            .collect();
        assert_eq!(backups.len(), 1);
        assert_eq!(loaded.profiles.len(), 2);
        assert_eq!(loaded.macros.len(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rebuilds_from_profile_files_when_index_is_corrupted() {
        let root = temp_root();
        save_to(&root, &data_with_two_profiles()).unwrap();
        fs::write(settings_file(&root), "{ broken").unwrap();

        let (loaded, warnings) = load_from(&root);
        assert!(warnings.iter().any(|w| w.code == "settingsCorrupted"));
        assert_eq!(loaded.profiles.len(), 2);
        assert_eq!(loaded.macros.len(), 1);
        fs::remove_dir_all(root).unwrap();
    }
}
