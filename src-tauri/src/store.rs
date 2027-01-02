use crate::model::{
    is_valid_profile_id, AppData, Macro, Profile, ProfileFile, SettingsFile, StartupWarning,
    APP_DATA_VERSION, DEFAULT_SOUND_VOLUME, PROFILE_FILE_VERSION, SETTINGS_FILE_VERSION,
};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const MAX_FILE_STEM_CHARS: usize = 100;
const RENAME_RETRIES: usize = 5;
const RENAME_RETRY_DELAY_MS: u64 = 50;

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

pub fn legacy_data_file(root: &Path) -> PathBuf {
    root.join("macrit.json")
}

fn backups_dir(root: &Path) -> PathBuf {
    root.join("backups")
}

fn storage_error(code: &str, detail: impl std::fmt::Display) -> String {
    // The detail stays in stderr for diagnostics; the UI receives a stable
    // code that the frontend translates into the active language.
    eprintln!("[macrit] armazenamento ({code}): {detail}");
    format!("i18n:error.{code}")
}

fn rename_with_retry(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut last_error = None;
    for attempt in 0..RENAME_RETRIES {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(error) => {
                last_error = Some(error);
                if attempt + 1 < RENAME_RETRIES {
                    std::thread::sleep(Duration::from_millis(RENAME_RETRY_DELAY_MS));
                }
            }
        }
    }
    Err(last_error.unwrap_or_else(|| std::io::Error::other("rename failed")))
}

fn remove_with_retry(path: &Path) -> std::io::Result<()> {
    let mut last_error = None;
    for attempt in 0..RENAME_RETRIES {
        match fs::remove_file(path) {
            Ok(()) => return Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(error) => {
                last_error = Some(error);
                if attempt + 1 < RENAME_RETRIES {
                    std::thread::sleep(Duration::from_millis(RENAME_RETRY_DELAY_MS));
                }
            }
        }
    }
    Err(last_error.unwrap_or_else(|| std::io::Error::other("remove failed")))
}

fn write_temp_file(parent: &Path, contents: &str) -> Result<PathBuf, String> {
    let tmp = parent.join(format!(".macrit-{}.tmp", uuid::Uuid::new_v4()));
    {
        let mut file = fs::File::create(&tmp)
            .map_err(|e| storage_error("storageWrite", format!("{e} ({}).", tmp.display())))?;
        if let Err(error) = file
            .write_all(contents.as_bytes())
            .and_then(|_| file.sync_all())
        {
            let _ = fs::remove_file(&tmp);
            return Err(storage_error(
                "storageWrite",
                format!("{error} ({}).", tmp.display()),
            ));
        }
    }
    Ok(tmp)
}

pub fn write_contents_to_path(path: &Path, contents: &str) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| storage_error("storagePath", "caminho sem pasta"))?;
    fs::create_dir_all(parent)
        .map_err(|e| storage_error("storageCreateDir", format!("{e} (pasta de dados)")))?;
    let tmp = write_temp_file(parent, contents)?;
    if let Err(error) = rename_with_retry(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(storage_error(
            "storageRename",
            format!("{error} ({}).", path.display()),
        ));
    }
    Ok(())
}

fn write_atomic(path: &Path, contents: &str) -> Result<(), String> {
    write_contents_to_path(path, contents)
}

fn write_json_atomic<T: serde::Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let json =
        serde_json::to_string_pretty(value).map_err(|e| storage_error("storageSerialize", e))?;
    write_atomic(path, &json)
}

fn file_name_key(value: &str) -> String {
    #[cfg(windows)]
    {
        value.to_lowercase()
    }
    #[cfg(not(windows))]
    {
        value.to_string()
    }
}

fn same_path_ignoring_case(a: &Path, b: &Path) -> bool {
    #[cfg(windows)]
    {
        a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
    }
    #[cfg(not(windows))]
    {
        a == b
    }
}

fn truncate_stem(value: &str) -> String {
    value.chars().take(MAX_FILE_STEM_CHARS).collect()
}

fn is_windows_reserved(stem: &str) -> bool {
    let upper = stem.to_ascii_uppercase();
    let base = upper.split('.').next().unwrap_or("");
    if matches!(base, "CON" | "PRN" | "AUX" | "NUL") {
        return true;
    }
    let bytes = base.as_bytes();
    bytes.len() == 4
        && (base.starts_with("COM") || base.starts_with("LPT"))
        && (b'1'..=b'9').contains(&bytes[3])
}

fn avoid_reserved(stem: &str) -> String {
    if !is_windows_reserved(stem) {
        return stem.to_string();
    }
    let safe = match stem.find('.') {
        Some(position) => format!("{}_file{}", &stem[..position], &stem[position..]),
        None => format!("{stem}_file"),
    };
    truncate_stem(&safe)
}

/// Windows-safe file name stem derived only from the display name. The display
/// name inside the JSON is never modified. IDs keep identifying profiles; the
/// file name is just a human-friendly label.
pub fn sanitize_profile_file_stem(name: &str) -> String {
    let mut mapped = String::with_capacity(name.len());
    for character in name.chars() {
        if character.is_control()
            || matches!(
                character,
                '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|'
            )
        {
            mapped.push(' ');
        } else {
            mapped.push(character);
        }
    }
    let collapsed = mapped.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_matches(|c| c == ' ' || c == '.');
    let stem = truncate_stem(trimmed)
        .trim_matches(|c| c == ' ' || c == '.')
        .to_string();
    if stem.is_empty() || stem == "." || stem == ".." {
        return "Perfil".to_string();
    }
    avoid_reserved(&stem)
}

fn base_file_stem(profile: &Profile) -> String {
    sanitize_profile_file_stem(&profile.name)
}

fn stem_with_index(base: &str, index: usize) -> String {
    let base = if base.is_empty() { "Perfil" } else { base };
    if index <= 1 {
        return truncate_stem(base)
            .trim_matches(|c| c == ' ' || c == '.')
            .to_string();
    }
    let suffix = format!(" ({index})");
    let max_head = MAX_FILE_STEM_CHARS
        .saturating_sub(suffix.chars().count())
        .max(1);
    let head: String = base.chars().take(max_head).collect();
    let head = head.trim_end_matches(|c| c == ' ' || c == '.');
    format!("{head}{suffix}")
}

fn allocate_profile_file_names(
    profiles: &[Profile],
    existing: &[(PathBuf, String)],
) -> HashMap<String, String> {
    let used: HashSet<String> = existing
        .iter()
        .filter_map(|(path, _)| path.file_stem().and_then(|s| s.to_str()))
        .map(file_name_key)
        .collect();
    let mut current: HashMap<String, String> = HashMap::new();
    for (path, id) in existing {
        if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
            current
                .entry(id.clone())
                .or_insert_with(|| stem.to_string());
        }
    }

    let mut claimed = HashSet::new();
    let mut result = HashMap::new();
    for profile in profiles {
        let base = base_file_stem(profile);
        let own = current.get(&profile.id);
        if let Some(own_stem) = own {
            if own_stem.as_str() == base.as_str() && !claimed.contains(&file_name_key(own_stem)) {
                result.insert(profile.id.clone(), own_stem.clone());
                claimed.insert(file_name_key(own_stem));
                continue;
            }
        }
        let own_key = own.map(|value| file_name_key(value));
        let mut index = 1;
        loop {
            let stem = stem_with_index(&base, index);
            let key = file_name_key(&stem);
            let owned_by_other_file =
                used.contains(&key) && own_key.as_deref() != Some(key.as_str());
            if !claimed.contains(&key) && !owned_by_other_file {
                result.insert(profile.id.clone(), stem);
                claimed.insert(key);
                break;
            }
            index += 1;
        }
    }
    result
}

fn isolate_corrupted(path: &Path) {
    let bak = path.with_extension("bak");
    let _ = fs::copy(path, &bak);
    let _ = fs::remove_file(path);
}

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

struct ScannedFile {
    path: PathBuf,
    file: ProfileFile,
    modified: SystemTime,
}

fn scan_existing_profile_files(root: &Path) -> Vec<(PathBuf, String)> {
    let mut found = Vec::new();
    let Ok(entries) = fs::read_dir(profiles_dir(root)) else {
        return found;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") || !path.is_file() {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(value) = serde_json::from_str::<serde_json::Value>(&raw) else {
            continue;
        };
        let Some(id) = value.get("id").and_then(|value| value.as_str()) else {
            continue;
        };
        if is_valid_profile_id(id) {
            found.push((path, id.to_string()));
        }
    }
    found.sort_by(|a, b| a.0.cmp(&b.0));
    found
}

fn scan_profile_files(root: &Path, warnings: &mut Vec<StartupWarning>) -> Vec<ScannedFile> {
    let mut files = Vec::new();
    let Ok(entries) = fs::read_dir(profiles_dir(root)) else {
        return files;
    };
    let mut paths: Vec<PathBuf> = entries.flatten().map(|entry| entry.path()).collect();
    paths.sort();
    for path in paths {
        if path.extension().and_then(|e| e.to_str()) != Some("json") || !path.is_file() {
            continue;
        }
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        let raw = match fs::read_to_string(&path) {
            Ok(raw) => raw,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => {
                warnings.push(StartupWarning::with_name("unreadableProfile", &stem));
                continue;
            }
        };
        let mut file: ProfileFile = match serde_json::from_str(&raw) {
            Ok(file) => file,
            Err(_) => {
                isolate_corrupted(&path);
                warnings.push(StartupWarning::with_name("corruptedProfile", &stem));
                continue;
            }
        };
        if !is_valid_profile_id(&file.profile.id) {
            isolate_corrupted(&path);
            warnings.push(StartupWarning::with_name("corruptedProfile", &stem));
            continue;
        }
        let id = file.profile.id.clone();
        for mac in &mut file.macros {
            mac.profile_id = id.clone();
        }
        reorder_macros(&mut file.macros, &file.macro_order);
        for binding in &mut file.bindings {
            binding.profile_id = id.clone();
        }
        let macro_ids: HashSet<String> = file.macros.iter().map(|m| m.id.clone()).collect();
        file.bindings.retain(|binding| {
            binding
                .macro_id
                .as_ref()
                .map(|id| macro_ids.contains(id))
                .unwrap_or(true)
        });
        let modified = fs::metadata(&path)
            .and_then(|metadata| metadata.modified())
            .unwrap_or(UNIX_EPOCH);
        files.push(ScannedFile {
            path,
            file,
            modified,
        });
    }
    files
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0)
}

fn unique_backup_path(dir: &Path, name: &str) -> PathBuf {
    let mut target = dir.join(name);
    let mut counter = 2;
    while target.exists() {
        target = dir.join(format!("{name}-{counter}"));
        counter += 1;
    }
    target
}

fn backup_duplicate(root: &Path, path: &Path) -> Result<PathBuf, String> {
    let dir = backups_dir(root);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Não foi possível criar a pasta de backups: {e}"))?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("perfil.json");
    let target = unique_backup_path(&dir, &format!("duplicate-{}-{file_name}", timestamp()));
    if fs::rename(path, &target).is_err() {
        fs::copy(path, &target)
            .map_err(|e| format!("Não foi possível copiar o perfil duplicado: {e}"))?;
        let _ = remove_with_retry(path);
    }
    Ok(target)
}

fn dedupe_profiles(
    root: &Path,
    files: Vec<ScannedFile>,
    warnings: &mut Vec<StartupWarning>,
) -> Vec<ScannedFile> {
    let mut kept: Vec<ScannedFile> = Vec::new();
    let mut index_by_id: HashMap<String, usize> = HashMap::new();
    for file in files {
        let id = file.file.profile.id.clone();
        if let Some(&position) = index_by_id.get(&id) {
            if file.modified > kept[position].modified {
                let older = std::mem::replace(&mut kept[position], file);
                let _ = backup_duplicate(root, &older.path);
            } else {
                let _ = backup_duplicate(root, &file.path);
            }
            let name = kept[position].file.profile.name.clone();
            let name = if name.is_empty() { id } else { name };
            warnings.push(StartupWarning::with_name("duplicateProfile", name));
        } else {
            index_by_id.insert(id, kept.len());
            kept.push(file);
        }
    }
    kept.sort_by(|a, b| a.path.cmp(&b.path));
    kept
}

fn load_new_format(root: &Path, warnings: &mut Vec<StartupWarning>) -> Result<AppData, String> {
    let raw = fs::read_to_string(settings_file(root))
        .map_err(|e| format!("Não foi possível ler o índice de perfis: {e}"))?;
    let settings: SettingsFile = serde_json::from_str(&raw)
        .map_err(|e| format!("O índice de perfis está corrompido: {e}"))?;

    let files = scan_profile_files(root, warnings);
    let files = dedupe_profiles(root, files, warnings);
    let mut by_id: HashMap<String, ScannedFile> = files
        .into_iter()
        .map(|file| (file.file.profile.id.clone(), file))
        .collect();

    let mut order = settings.profile_order;
    if order.is_empty() {
        order = by_id.keys().cloned().collect();
        order.sort();
    }

    let mut ordered_ids = Vec::new();
    let mut listed = HashSet::new();
    for id in order {
        if !listed.insert(id.clone()) {
            continue;
        }
        if by_id.contains_key(&id) {
            ordered_ids.push(id);
        } else {
            warnings.push(StartupWarning::with_name("missingProfile", id));
        }
    }
    let mut remaining: Vec<String> = by_id
        .keys()
        .filter(|id| !listed.contains(*id))
        .cloned()
        .collect();
    remaining.sort();
    ordered_ids.extend(remaining);

    let mut profiles = Vec::new();
    let mut macros = Vec::new();
    let mut bindings = Vec::new();
    for id in ordered_ids {
        if let Some(file) = by_id.remove(&id) {
            profiles.push(file.file.profile);
            macros.extend(file.file.macros);
            bindings.extend(file.file.bindings);
        }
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
        auto_switch_profiles: settings.auto_switch_profiles,
        tray_notice_shown: settings.tray_notice_shown,
        pause_shortcut: settings
            .pause_shortcut
            .unwrap_or_else(crate::model::default_pause_shortcut),
        recording_shortcut: settings
            .recording_shortcut
            .unwrap_or_else(crate::model::default_recording_shortcut),
        sound_volume: settings.sound_volume.unwrap_or(DEFAULT_SOUND_VOLUME),
        sound_last_volume: settings
            .sound_last_volume
            .unwrap_or(DEFAULT_SOUND_VOLUME),
        macro_sound_volume: settings
            .macro_sound_volume
            .unwrap_or(DEFAULT_SOUND_VOLUME),
        macro_sound_last_volume: settings
            .macro_sound_last_volume
            .unwrap_or(DEFAULT_SOUND_VOLUME),
        profile_sound_volume: settings
            .profile_sound_volume
            .unwrap_or(DEFAULT_SOUND_VOLUME),
        profile_sound_last_volume: settings
            .profile_sound_last_volume
            .unwrap_or(DEFAULT_SOUND_VOLUME),
        recording_sound_volume: settings
            .recording_sound_volume
            .unwrap_or(DEFAULT_SOUND_VOLUME),
        recording_sound_last_volume: settings
            .recording_sound_last_volume
            .unwrap_or(DEFAULT_SOUND_VOLUME),
        manual_profile_id: settings.manual_profile_id,
    };
    if data.normalize() > 0 {
        warnings.push(StartupWarning::new("infiniteDelayNormalized"));
    }
    Ok(data)
}

fn rebuild_from_profiles(root: &Path, warnings: &mut Vec<StartupWarning>) -> AppData {
    let files = scan_profile_files(root, warnings);
    let files = dedupe_profiles(root, files, warnings);
    let mut profiles = Vec::new();
    let mut macros = Vec::new();
    let mut bindings = Vec::new();
    for file in files {
        profiles.push(file.file.profile);
        macros.extend(file.file.macros);
        bindings.extend(file.file.bindings);
    }
    let active_profile_id = profiles.first().map(|profile| profile.id.clone()).unwrap_or_default();
    let mut data = AppData {
        version: APP_DATA_VERSION,
        profiles,
        active_profile_id,
        macros,
        bindings,
        ..AppData::default()
    };
    if data.normalize() > 0 {
        warnings.push(StartupWarning::new("infiniteDelayNormalized"));
    }
    data
}

fn backup_legacy(root: &Path) -> Result<PathBuf, String> {
    let legacy = legacy_data_file(root);
    let dir = backups_dir(root);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Não foi possível criar a pasta de backups: {e}"))?;
    let target = unique_backup_path(&dir, &format!("macrit-legacy-{}.json", timestamp()));
    fs::copy(&legacy, &target)
        .map_err(|e| format!("Não foi possível criar a cópia de segurança: {e}"))?;
    Ok(target)
}

fn same_data(a: &AppData, b: &AppData) -> bool {
    serde_json::to_value(a).ok() == serde_json::to_value(b).ok()
}

/// Converts the old single `macrit.json` into the split format.
fn migrate_legacy(root: &Path, warnings: &mut Vec<StartupWarning>) -> Result<AppData, String> {
    let raw = fs::read_to_string(legacy_data_file(root))
        .map_err(|e| format!("Não foi possível ler os dados antigos: {e}"))?;
    let mut legacy: AppData = serde_json::from_str(&raw)
        .map_err(|e| format!("Os dados antigos estão corrompidos: {e}"))?;
    if legacy.normalize() > 0 {
        warnings.push(StartupWarning::new("infiniteDelayNormalized"));
    }

    // Never migrate without a safety copy.
    backup_legacy(root)?;
    save_to(root, &legacy, true)?;

    let mut validation_warnings = Vec::new();
    let check = load_new_format(root, &mut validation_warnings)?;
    if !same_data(&legacy, &check) {
        warnings.push(StartupWarning::new("legacyMigrationFailed"));
        return Err("Não foi possível validar a migração dos dados antigos.".into());
    }

    let _ = fs::remove_file(legacy_data_file(root));
    warnings.push(StartupWarning::new("legacyMigrated"));
    Ok(check)
}

fn backup_profiles_dir(root: &Path) -> Result<PathBuf, String> {
    let source = profiles_dir(root);
    let dir = backups_dir(root);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Não foi possível criar a pasta de backups: {e}"))?;
    let target = unique_backup_path(&dir, &format!("profiles-{}", timestamp()));
    fs::create_dir_all(&target)
        .map_err(|e| format!("Não foi possível criar a cópia de segurança: {e}"))?;
    let Ok(entries) = fs::read_dir(&source) else {
        return Ok(target);
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name() else {
            continue;
        };
        fs::copy(&path, target.join(name)).map_err(|e| {
            format!(
                "Não foi possível copiar o arquivo {} para a pasta de backups: {e}",
                path.display()
            )
        })?;
    }
    Ok(target)
}

fn build_profile_file(data: &AppData, profile: &Profile) -> ProfileFile {
    let profile_macros: Vec<_> = data
        .macros
        .iter()
        .filter(|m| m.profile_id == profile.id)
        .cloned()
        .collect();
    ProfileFile {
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
    }
}

/// One-time migration for installations that still name profile files by the
/// internal ID. The whole `profiles` folder is copied to `backups` first, and
/// each old file is removed only after the new file was written and read back.
fn migrate_legacy_profile_names(root: &Path, data: &AppData, warnings: &mut Vec<StartupWarning>) {
    let existing = scan_existing_profile_files(root);
    let mut legacy_ids = HashSet::new();
    for profile in &data.profiles {
        let base = base_file_stem(profile);
        if base == profile.id {
            continue;
        }
        let old_path = profiles_dir(root).join(format!("{}.json", profile.id));
        if existing
            .iter()
            .any(|(path, id)| id == &profile.id && path == &old_path)
        {
            legacy_ids.insert(profile.id.clone());
        }
    }
    if legacy_ids.is_empty() {
        return;
    }
    if backup_profiles_dir(root).is_err() {
        warnings.push(StartupWarning::new("profileNameMigrationFailed"));
        return;
    }

    let names = allocate_profile_file_names(&data.profiles, &existing);
    let mut migrated = false;
    let mut failed = false;
    for profile in &data.profiles {
        if !legacy_ids.contains(&profile.id) {
            continue;
        }
        let old_path = profiles_dir(root).join(format!("{}.json", profile.id));
        let name = names
            .get(&profile.id)
            .cloned()
            .unwrap_or_else(|| base_file_stem(profile));
        let target = profiles_dir(root).join(format!("{name}.json"));
        if old_path == target {
            migrated = true;
            continue;
        }
        let same_file = same_path_ignoring_case(&old_path, &target);
        let file = build_profile_file(data, profile);
        let json = match serde_json::to_string_pretty(&file) {
            Ok(json) => json,
            Err(_) => {
                failed = true;
                continue;
            }
        };
        if write_contents_to_path(&target, &json).is_err() {
            failed = true;
            continue;
        }
        let read_back = fs::read_to_string(&target)
            .ok()
            .and_then(|raw| serde_json::from_str::<ProfileFile>(&raw).ok());
        let valid = read_back
            .map(|read| serde_json::to_value(&read).ok() == serde_json::to_value(&file).ok())
            .unwrap_or(false);
        // On case-insensitive file systems (Windows), "default.json" and
        // "Default.json" are the same file: writing target already updated it,
        // so removing old_path would delete the profile we just migrated.
        if !valid || (!same_file && remove_with_retry(&old_path).is_err()) {
            failed = true;
            continue;
        }
        migrated = true;
    }
    if migrated {
        warnings.push(StartupWarning::new("profileNamesMigrated"));
    }
    if failed {
        warnings.push(StartupWarning::new("profileNameMigrationFailed"));
    }
}

#[derive(Debug, PartialEq, Eq)]
enum ProfileWrite {
    Written,
    KeptOldName,
    OldNotRemoved,
}

fn write_profile_safely(
    target: &Path,
    contents: &str,
    old: Option<&Path>,
) -> Result<ProfileWrite, String> {
    let parent = target
        .parent()
        .ok_or_else(|| storage_error("storagePath", "caminho sem pasta"))?;
    fs::create_dir_all(parent)
        .map_err(|e| storage_error("storageCreateDir", format!("{e} (pasta de dados)")))?;
    let tmp = write_temp_file(parent, contents)?;
    let old = old.filter(|path| path.exists());

    if let Some(old_path) = old {
        if old_path != target && same_path_ignoring_case(old_path, target) {
            // Windows does not reliably change only the casing of an existing
            // entry. Move the old file aside, then create the new name.
            let old_tmp = parent.join(format!(".macrit-{}.old", uuid::Uuid::new_v4()));
            if rename_with_retry(old_path, &old_tmp).is_err() {
                let _ = fs::remove_file(&tmp);
                return match write_contents_to_path(old_path, contents) {
                    Ok(()) => Ok(ProfileWrite::KeptOldName),
                    Err(error) => Err(error),
                };
            }
            if let Err(error) = rename_with_retry(&tmp, target) {
                let _ = rename_with_retry(&old_tmp, old_path);
                let _ = fs::remove_file(&tmp);
                return match write_contents_to_path(old_path, contents) {
                    Ok(()) => Ok(ProfileWrite::KeptOldName),
                    Err(_) => Err(storage_error(
                        "storageRename",
                        format!("{error} ({}).", target.display()),
                    )),
                };
            }
            let _ = remove_with_retry(&old_tmp);
            return Ok(ProfileWrite::Written);
        }
    }

    match rename_with_retry(&tmp, target) {
        Ok(()) => {
            if let Some(old_path) = old {
                if old_path != target && !same_path_ignoring_case(old_path, target) {
                    if remove_with_retry(old_path).is_err() {
                        return Ok(ProfileWrite::OldNotRemoved);
                    }
                }
            }
            Ok(ProfileWrite::Written)
        }
        Err(error) => {
            let _ = fs::remove_file(&tmp);
            if let Some(old_path) = old {
                if old_path != target && write_contents_to_path(old_path, contents).is_ok() {
                    return Ok(ProfileWrite::KeptOldName);
                }
            }
            Err(storage_error(
                "storageRename",
                format!("{error} ({}).", target.display()),
            ))
        }
    }
}

fn file_has_id(path: &Path, id: &str) -> bool {
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
        .and_then(|value| {
            value
                .get("id")
                .and_then(|value| value.as_str())
                .map(|value| value == id)
        })
        .unwrap_or(false)
}

fn current_path_for_id(existing: &[(PathBuf, String)], id: &str) -> Option<PathBuf> {
    existing
        .iter()
        .find(|(_, file_id)| file_id == id)
        .map(|(path, _)| path.clone())
}

fn save_to(
    root: &Path,
    data: &AppData,
    reconcile_names: bool,
) -> Result<Vec<StartupWarning>, String> {
    fs::create_dir_all(profiles_dir(root)).map_err(|e| storage_error("storageProfilesDir", e))?;

    let existing = scan_existing_profile_files(root);
    let names = allocate_profile_file_names(&data.profiles, &existing);
    let mut warnings = Vec::new();
    let mut targets: HashMap<String, PathBuf> = HashMap::new();

    for profile in &data.profiles {
        if !is_valid_profile_id(&profile.id) {
            return Err(storage_error("storageInvalidProfile", &profile.id));
        }
        let file = build_profile_file(data, profile);
        let json = serde_json::to_string_pretty(&file)
            .map_err(|e| storage_error("storageSerialize", e))?;
        let name = names.get(&profile.id).cloned().ok_or_else(|| {
            storage_error("storageInvalidProfile", format!("sem nome: {}", profile.id))
        })?;
        let desired = profiles_dir(root).join(format!("{name}.json"));
        let current = current_path_for_id(&existing, &profile.id);
        let target = if reconcile_names {
            desired
        } else {
            current.clone().unwrap_or(desired)
        };
        let old = if reconcile_names {
            current.filter(|path| path != &target)
        } else {
            None
        };
        match write_profile_safely(&target, &json, old.as_deref())? {
            ProfileWrite::Written => {}
            ProfileWrite::KeptOldName | ProfileWrite::OldNotRemoved => warnings.push(
                StartupWarning::with_name("profileFileRenameFailed", profile.name.clone()),
            ),
        }
        targets.insert(profile.id.clone(), target);
    }

    // The index is written after the profile files: a crash in between leaves
    // orphan profile files instead of an index pointing at missing files.
    let settings = SettingsFile {
        version: SETTINGS_FILE_VERSION,
        active_profile_id: data.active_profile_id.clone(),
        profile_order: data.profiles.iter().map(|p| p.id.clone()).collect(),
        language: data.language.clone(),
        close_to_tray: data.close_to_tray,
        start_with_windows: data.start_with_windows,
        auto_switch_profiles: data.auto_switch_profiles,
        tray_notice_shown: data.tray_notice_shown,
        pause_shortcut: Some(data.pause_shortcut.clone()),
        recording_shortcut: Some(data.recording_shortcut.clone()),
        sound_volume: Some(data.sound_volume),
        sound_last_volume: Some(data.sound_last_volume),
        macro_sound_volume: Some(data.macro_sound_volume),
        macro_sound_last_volume: Some(data.macro_sound_last_volume),
        profile_sound_volume: Some(data.profile_sound_volume),
        profile_sound_last_volume: Some(data.profile_sound_last_volume),
        recording_sound_volume: Some(data.recording_sound_volume),
        recording_sound_last_volume: Some(data.recording_sound_last_volume),
        manual_profile_id: data.manual_profile_id.clone(),
    };
    write_json_atomic(&settings_file(root), &settings)?;

    // Remove files of deleted profiles and, when reconciling, old file names
    // of profiles that were successfully written under the new name.
    let valid: HashSet<&str> = data.profiles.iter().map(|p| p.id.as_str()).collect();
    for (path, id) in scan_existing_profile_files(root) {
        if !valid.contains(id.as_str()) {
            remove_with_retry(&path).map_err(|e| {
                storage_error("storageRemoveProfile", format!("{e} ({}).", path.display()))
            })?;
            continue;
        }
        if !reconcile_names {
            continue;
        }
        let Some(target) = targets.get(&id) else {
            continue;
        };
        if path != *target
            && !same_path_ignoring_case(&path, target)
            && target.exists()
            && file_has_id(target, &id)
            && remove_with_retry(&path).is_err()
        {
            let name = data
                .profiles
                .iter()
                .find(|profile| profile.id == id)
                .map(|profile| profile.name.clone())
                .unwrap_or(id);
            warnings.push(StartupWarning::with_name("profileFileRenameFailed", name));
        }
    }
    Ok(warnings)
}

/// Loads the data and, when this is a brand-new installation with no data
/// files at all, returns the ID of the single initial profile created so the
/// caller can still localize its name once the UI reports its language.
pub fn load_with_fresh() -> (AppData, Vec<StartupWarning>, Option<String>) {
    load_from_detailed(&data_dir())
}

#[cfg(test)]
fn load_from(root: &Path) -> (AppData, Vec<StartupWarning>) {
    let (data, warnings, _) = load_from_detailed(root);
    (data, warnings)
}

fn load_from_detailed(
    root: &Path,
) -> (AppData, Vec<StartupWarning>, Option<String>) {
    let mut warnings = Vec::new();

    if settings_file(root).exists() {
        match load_new_format(root, &mut warnings) {
            Ok(data) => {
                migrate_legacy_profile_names(root, &data, &mut warnings);
                // Persist the cleaned index when a profile was isolated, so a
                // missing/corrupt file is not reported on every startup. This
                // write never renames profile files.
                let should_persist = warnings
                    .iter()
                    .any(|w| w.code == "corruptedProfile" || w.code == "missingProfile");
                if should_persist {
                    let _ = save_to(root, &data, false);
                }
                return (data, warnings, None);
            }
            Err(_) => {
                warnings.push(StartupWarning::new("settingsCorrupted"));
                let data = rebuild_from_profiles(root, &mut warnings);
                migrate_legacy_profile_names(root, &data, &mut warnings);
                let _ = save_to(root, &data, false);
                return (data, warnings, None);
            }
        }
    }

    if legacy_data_file(root).exists() {
        match migrate_legacy(root, &mut warnings) {
            Ok(data) => return (data, warnings, None),
            Err(_) => {
                if let Ok(raw) = fs::read_to_string(legacy_data_file(root)) {
                    if let Ok(mut data) = serde_json::from_str::<AppData>(&raw) {
                        if data.normalize() > 0 {
                            warnings.push(StartupWarning::new("infiniteDelayNormalized"));
                        }
                        return (data, warnings, None);
                    }
                }
            }
        }
    }

    let data = AppData::default();
    let fresh_profile_id = data.profiles.first().map(|profile| profile.id.clone());
    let _ = save_to(root, &data, false);
    (data, warnings, fresh_profile_id)
}

pub fn save_with_warnings(data: &AppData) -> Result<Vec<StartupWarning>, String> {
    save_to(&data_dir(), data, true)
}

/// Used when startup changes a setting; it must not rename files just because
/// the application was opened.
pub fn save_without_renaming(data: &AppData) -> Result<(), String> {
    save_to(&data_dir(), data, false).map(|_| ())
}

/// Saves one imported profile without touching the other profile files. The
/// profile file is written first and the index only after it succeeds; if the
/// index cannot be written, the new profile file is removed so a failed import
/// never leaves a partial file or an index entry behind.
fn save_imported_profile_to(root: &Path, data: &AppData, profile: &Profile) -> Result<(), String> {
    fs::create_dir_all(profiles_dir(root)).map_err(|e| storage_error("storageProfilesDir", e))?;
    let existing = scan_existing_profile_files(root);
    if existing.iter().any(|(_, id)| id == &profile.id) {
        return Err(storage_error(
            "storageInvalidProfile",
            format!("id já existe: {}", profile.id),
        ));
    }
    let names = allocate_profile_file_names(&data.profiles, &existing);
    let name = names.get(&profile.id).cloned().ok_or_else(|| {
        storage_error("storageInvalidProfile", format!("sem nome: {}", profile.id))
    })?;
    let target = profiles_dir(root).join(format!("{name}.json"));
    if target.exists() {
        return Err(storage_error(
            "storageWrite",
            format!("arquivo já existe: {}", target.display()),
        ));
    }

    let file = build_profile_file(data, profile);
    let json =
        serde_json::to_string_pretty(&file).map_err(|e| storage_error("storageSerialize", e))?;
    write_profile_safely(&target, &json, None)?;

    let settings = SettingsFile {
        version: SETTINGS_FILE_VERSION,
        active_profile_id: data.active_profile_id.clone(),
        profile_order: data.profiles.iter().map(|p| p.id.clone()).collect(),
        language: data.language.clone(),
        close_to_tray: data.close_to_tray,
        start_with_windows: data.start_with_windows,
        auto_switch_profiles: data.auto_switch_profiles,
        tray_notice_shown: data.tray_notice_shown,
        pause_shortcut: Some(data.pause_shortcut.clone()),
        recording_shortcut: Some(data.recording_shortcut.clone()),
        sound_volume: Some(data.sound_volume),
        sound_last_volume: Some(data.sound_last_volume),
        macro_sound_volume: Some(data.macro_sound_volume),
        macro_sound_last_volume: Some(data.macro_sound_last_volume),
        profile_sound_volume: Some(data.profile_sound_volume),
        profile_sound_last_volume: Some(data.profile_sound_last_volume),
        recording_sound_volume: Some(data.recording_sound_volume),
        recording_sound_last_volume: Some(data.recording_sound_last_volume),
        manual_profile_id: data.manual_profile_id.clone(),
    };
    if let Err(error) = write_json_atomic(&settings_file(root), &settings) {
        let _ = remove_with_retry(&target);
        return Err(error);
    }
    Ok(())
}

pub fn save_imported_profile(data: &AppData, profile: &Profile) -> Result<(), String> {
    save_imported_profile_to(&data_dir(), data, profile)
}

pub fn profile_exists_on_disk(profile_id: &str) -> Result<bool, String> {
    if !is_valid_profile_id(profile_id) {
        return Ok(false);
    }
    Ok(scan_existing_profile_files(&data_dir())
        .iter()
        .any(|(_, id)| id == profile_id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{
        Binding, Device, Macro, MacroType, Profile, DEFAULT_KEYBOARD_LAYOUT, DEFAULT_KEYBOARD_SIZE,
        DEFAULT_PROFILE_ID,
    };
    use crate::model::{Action, DelayUnit};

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
            is_default: false,
            keyboard_size: DEFAULT_KEYBOARD_SIZE.into(),
            keyboard_layout: DEFAULT_KEYBOARD_LAYOUT.into(),
            programs: Vec::new(),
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

    fn profile_path(root: &Path, id: &str) -> PathBuf {
        scan_existing_profile_files(root)
            .into_iter()
            .find(|(_, file_id)| file_id == id)
            .map(|(path, _)| path)
            .unwrap_or_else(|| panic!("perfil {id} não encontrado no disco"))
    }

    fn disk_file_names(root: &Path) -> Vec<String> {
        let Ok(entries) = fs::read_dir(profiles_dir(root)) else {
            return Vec::new();
        };
        let mut names: Vec<String> = entries
            .flatten()
            .filter(|entry| entry.path().extension().and_then(|e| e.to_str()) == Some("json"))
            .filter_map(|entry| entry.file_name().to_str().map(str::to_string))
            .collect();
        names.sort();
        names
    }

    #[test]
    fn writes_one_file_per_profile_plus_index() {
        let root = temp_root();
        let data = data_with_two_profiles();
        save_to(&root, &data, true).unwrap();

        assert!(settings_file(&root).exists());
        assert!(profiles_dir(&root).join("Padrão.json").exists());
        assert!(profiles_dir(&root).join("Game.json").exists());
        assert!(!legacy_data_file(&root).exists());

        let index: SettingsFile =
            serde_json::from_str(&fs::read_to_string(settings_file(&root)).unwrap()).unwrap();
        assert_eq!(index.version, SETTINGS_FILE_VERSION);
        assert_eq!(index.profile_order, vec!["default", "p1"]);

        let p1: ProfileFile =
            serde_json::from_str(&fs::read_to_string(profile_path(&root, "p1")).unwrap()).unwrap();
        assert_eq!(p1.version, PROFILE_FILE_VERSION);
        assert_eq!(p1.profile.id, "p1");
        assert_eq!(p1.profile.name, "Game");
        assert_eq!(p1.macro_order, vec!["m1"]);
        assert_eq!(p1.macros.len(), 1);
        assert_eq!(p1.bindings.len(), 1);

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn loads_split_files_without_mixing_profiles() {
        let root = temp_root();
        save_to(&root, &data_with_two_profiles(), true).unwrap();
        let (loaded, warnings) = load_from(&root);
        assert!(warnings.is_empty());
        assert_eq!(loaded.profiles.len(), 2);
        assert_eq!(loaded.macros.len(), 1);
        assert_eq!(loaded.macros[0].profile_id, "p1");
        assert_eq!(loaded.bindings.len(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn saves_and_loads_special_key_steps_in_profiles() {
        let root = temp_root();
        let mut data = AppData::default();
        data.macros.push(Macro {
            id: "especiais".into(),
            profile_id: DEFAULT_PROFILE_ID.into(),
            name: "Teclas especiais".into(),
            macro_type: MacroType::Toggle,
            actions: vec![
                Action::Key {
                    id: "F13".into(),
                    label: "F13".into(),
                    down: true,
                },
                Action::Delay {
                    ms: 50,
                    unit: DelayUnit::Ms,
                },
                Action::Key {
                    id: "F13".into(),
                    label: "F13".into(),
                    down: false,
                },
                Action::Key {
                    id: "F24".into(),
                    label: "F24".into(),
                    down: true,
                },
                Action::Delay {
                    ms: 50,
                    unit: DelayUnit::Ms,
                },
                Action::Key {
                    id: "F24".into(),
                    label: "F24".into(),
                    down: false,
                },
            ],
        });
        save_to(&root, &data, true).unwrap();
        let path = profile_path(&root, DEFAULT_PROFILE_ID);
        let raw = fs::read_to_string(&path).unwrap();
        assert!(raw.contains("\"id\": \"F13\""), "{raw}");
        assert!(raw.contains("\"id\": \"F24\""), "{raw}");
        assert!(raw.contains("\"version\": 5"), "{raw}");

        let (loaded, warnings) = load_from(&root);
        assert!(warnings.is_empty());
        let actions = &loaded.macros[0].actions;
        assert_eq!(actions.len(), 6);
        assert!(matches!(
            &actions[0],
            Action::Key { id, down: true, .. } if id == "F13"
        ));
        assert!(matches!(
            &actions[2],
            Action::Key { id, down: false, .. } if id == "F13"
        ));
        assert!(matches!(
            &actions[3],
            Action::Key { id, down: true, .. } if id == "F24"
        ));
        assert!(matches!(
            &actions[5],
            Action::Key { id, down: false, .. } if id == "F24"
        ));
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
        save_to(&root, &data, true).unwrap();

        let path = profile_path(&root, DEFAULT_PROFILE_ID);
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
        save_to(&root, &data_with_two_profiles(), true).unwrap();

        let path = profile_path(&root, "p1");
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
        save_to(&root, &data_with_two_profiles(), true).unwrap();
        let path = profile_path(&root, "p1");
        fs::write(&path, "{ not valid json").unwrap();

        let (loaded, warnings) = load_from(&root);
        assert!(warnings
            .iter()
            .any(|w| w.code == "corruptedProfile" && w.name.as_deref() == Some("Game")));
        assert!(!path.exists());
        assert!(path.with_extension("bak").exists());
        assert!(loaded.profiles.iter().any(|p| p.id == DEFAULT_PROFILE_ID));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn loading_normalizes_infinite_delay_outside_toggle_without_rewriting() {
        let root = temp_root();
        let mut data = data_with_two_profiles();
        data.macros[0].macro_type = MacroType::Once;
        data.macros[0].actions = vec![Action::DelayInfinite];
        save_to(&root, &data, true).unwrap();
        let path = profile_path(&root, "p1");
        let before = fs::read_to_string(&path).unwrap();

        let (loaded, warnings) = load_from(&root);
        assert!(warnings.iter().any(|w| w.code == "infiniteDelayNormalized"));
        assert!(matches!(
            loaded.macros[0].actions[0],
            Action::Delay {
                ms: 50,
                unit: DelayUnit::Ms
            }
        ));
        // Opening never rewrites profile files.
        assert_eq!(fs::read_to_string(&path).unwrap(), before);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn deleting_a_profile_removes_only_its_file() {
        let root = temp_root();
        let mut data = data_with_two_profiles();
        save_to(&root, &data, true).unwrap();
        let old_path = profile_path(&root, "p1");
        data.delete_profile("p1").unwrap();
        save_to(&root, &data, true).unwrap();

        assert!(!old_path.exists());
        assert!(profiles_dir(&root).join("Padrão.json").exists());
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
        assert_eq!(profile_path(&root, "p1").file_stem().unwrap(), "Game");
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
        save_to(&root, &data_with_two_profiles(), true).unwrap();
        fs::write(settings_file(&root), "{ broken").unwrap();

        let (loaded, warnings) = load_from(&root);
        assert!(warnings.iter().any(|w| w.code == "settingsCorrupted"));
        assert_eq!(loaded.profiles.len(), 2);
        assert_eq!(loaded.macros.len(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn sanitizes_forbidden_characters_and_edges() {
        assert_eq!(sanitize_profile_file_stem("Jogo: FPS?"), "Jogo FPS");
        assert_eq!(
            sanitize_profile_file_stem(r#"a\b/c:d*e?f"g<h>i|j"#),
            "a b c d e f g h i j"
        );
        assert_eq!(sanitize_profile_file_stem("  .Nome.  "), "Nome");
        assert_eq!(sanitize_profile_file_stem(""), "Perfil");
        assert_eq!(sanitize_profile_file_stem(":::"), "Perfil");
        assert_eq!(sanitize_profile_file_stem(".."), "Perfil");
        assert_eq!(sanitize_profile_file_stem("Coração"), "Coração");
    }

    #[test]
    fn avoids_windows_reserved_names() {
        assert_eq!(sanitize_profile_file_stem("CON"), "CON_file");
        assert_eq!(sanitize_profile_file_stem("con.txt"), "con_file.txt");
        assert_eq!(sanitize_profile_file_stem("LPT9"), "LPT9_file");
        assert_eq!(sanitize_profile_file_stem("COM1"), "COM1_file");
        assert!(!is_windows_reserved("COM0"));
    }

    #[test]
    fn limits_file_stem_length() {
        let long = "a".repeat(150);
        let stem = sanitize_profile_file_stem(&long);
        assert_eq!(stem.chars().count(), MAX_FILE_STEM_CHARS);
    }

    #[test]
    fn resolves_conflicts_ignoring_case() {
        let root = temp_root();
        let mut data = AppData::default();
        data.profiles.push(profile("a", "Jogos"));
        data.profiles.push(profile("b", "jogos"));
        save_to(&root, &data, true).unwrap();

        let names = disk_file_names(&root);
        assert!(names.contains(&"Jogos.json".to_string()));
        assert!(names.contains(&"jogos (2).json".to_string()));
        assert_eq!(profile_path(&root, "a").file_stem().unwrap(), "Jogos");
        assert_eq!(profile_path(&root, "b").file_stem().unwrap(), "jogos (2)");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn renames_file_without_conflict() {
        let root = temp_root();
        let mut data = data_with_two_profiles();
        save_to(&root, &data, true).unwrap();
        let old_path = profile_path(&root, "p1");
        data.profiles
            .iter_mut()
            .find(|p| p.id == "p1")
            .unwrap()
            .name = "Novo".into();
        save_to(&root, &data, true).unwrap();

        assert!(!old_path.exists());
        assert_eq!(profile_path(&root, "p1").file_stem().unwrap(), "Novo");
        let (loaded, _) = load_from(&root);
        assert!(loaded
            .profiles
            .iter()
            .any(|p| p.id == "p1" && p.name == "Novo"));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn renames_file_with_conflict() {
        let root = temp_root();
        let mut data = data_with_two_profiles();
        data.profiles.push(profile("p2", "Other"));
        save_to(&root, &data, true).unwrap();

        data.profiles
            .iter_mut()
            .find(|p| p.id == "p2")
            .unwrap()
            .name = "Game".into();
        save_to(&root, &data, true).unwrap();

        let names = disk_file_names(&root);
        assert!(names.contains(&"Game.json".to_string()));
        assert!(names.contains(&"Game (2).json".to_string()));
        assert_eq!(profile_path(&root, "p1").file_stem().unwrap(), "Game");
        assert_eq!(profile_path(&root, "p2").file_stem().unwrap(), "Game (2)");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn renames_file_when_only_case_changes() {
        let root = temp_root();
        let mut data = AppData::default();
        data.profiles.push(profile("p1", "jogos"));
        save_to(&root, &data, true).unwrap();
        assert!(disk_file_names(&root).contains(&"jogos.json".to_string()));

        data.profiles
            .iter_mut()
            .find(|p| p.id == "p1")
            .unwrap()
            .name = "Jogos".into();
        save_to(&root, &data, true).unwrap();

        let names = disk_file_names(&root);
        assert!(names.contains(&"Jogos.json".to_string()));
        assert!(!names.contains(&"jogos.json".to_string()));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn loads_profile_renamed_by_hand_and_only_fixes_it_on_save() {
        let root = temp_root();
        let data = data_with_two_profiles();
        save_to(&root, &data, true).unwrap();
        let old_path = profile_path(&root, "p1");
        let manual = profiles_dir(&root).join("manual.json");
        fs::rename(&old_path, &manual).unwrap();

        let (loaded, warnings) = load_from(&root);
        assert!(warnings.is_empty());
        assert!(manual.exists());
        assert!(!old_path.exists());
        assert!(loaded.profiles.iter().any(|p| p.id == "p1"));

        save_to(&root, &loaded, true).unwrap();
        assert!(!manual.exists());
        assert_eq!(profile_path(&root, "p1").file_stem().unwrap(), "Game");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn keeps_newest_file_when_ids_are_duplicated() {
        let root = temp_root();
        save_to(&root, &data_with_two_profiles(), true).unwrap();
        let original = profile_path(&root, "p1");
        let copy = profiles_dir(&root).join("copy.json");
        fs::copy(&original, &copy).unwrap();
        std::thread::sleep(Duration::from_millis(30));
        let contents = fs::read(&original).unwrap();
        fs::write(&copy, contents).unwrap();

        let (loaded, warnings) = load_from(&root);
        assert!(warnings.iter().any(|w| w.code == "duplicateProfile"));
        assert!(!original.exists());
        assert!(copy.exists());
        assert!(loaded.profiles.iter().any(|p| p.id == "p1"));
        let backups: Vec<_> = fs::read_dir(backups_dir(&root))
            .unwrap()
            .flatten()
            .filter(|entry| {
                entry
                    .file_name()
                    .to_str()
                    .map(|name| name.contains("Game.json"))
                    .unwrap_or(false)
            })
            .collect();
        assert_eq!(backups.len(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn failed_rename_keeps_old_file_with_new_content() {
        let root = temp_root();
        let dir = profiles_dir(&root);
        fs::create_dir_all(&dir).unwrap();
        let old_path = dir.join("Game.json");
        let target = dir.join("Novo.json");
        fs::write(&old_path, "old").unwrap();
        fs::create_dir(&target).unwrap();

        let outcome = write_profile_safely(&target, "new content", Some(&old_path)).unwrap();
        assert_eq!(outcome, ProfileWrite::KeptOldName);
        assert_eq!(fs::read_to_string(&old_path).unwrap(), "new content");
        assert!(target.is_dir());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn migrates_legacy_id_file_names_with_backup_and_is_idempotent() {
        let root = temp_root();
        let mut data = data_with_two_profiles();
        data.profiles
            .iter_mut()
            .find(|p| p.id == "p1")
            .unwrap()
            .name = "Jogo: FPS?".into();

        fs::create_dir_all(profiles_dir(&root)).unwrap();
        let default_file = build_profile_file(&data, &data.profiles[0]);
        fs::write(
            profiles_dir(&root).join("default.json"),
            serde_json::to_string_pretty(&default_file).unwrap(),
        )
        .unwrap();
        let p1_file = build_profile_file(&data, &data.profiles[1]);
        fs::write(
            profiles_dir(&root).join("p1.json"),
            serde_json::to_string_pretty(&p1_file).unwrap(),
        )
        .unwrap();
        let mut settings = SettingsFile::default();
        settings.profile_order = vec!["default".into(), "p1".into()];
        fs::write(
            settings_file(&root),
            serde_json::to_string_pretty(&settings).unwrap(),
        )
        .unwrap();

        let (loaded, warnings) = load_from(&root);
        assert!(warnings.iter().any(|w| w.code == "profileNamesMigrated"));
        assert!(profiles_dir(&root).join("Jogo FPS.json").exists());
        assert!(profiles_dir(&root).join("Padrão.json").exists());
        assert!(!profiles_dir(&root).join("default.json").exists());
        assert!(!profiles_dir(&root).join("p1.json").exists());
        assert!(loaded
            .profiles
            .iter()
            .any(|p| p.id == "p1" && p.name == "Jogo: FPS?"));

        let backups: Vec<PathBuf> = fs::read_dir(backups_dir(&root))
            .unwrap()
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| {
                path.file_name()
                    .and_then(|name| name.to_str())
                    .map(|name| name.starts_with("profiles-"))
                    .unwrap_or(false)
            })
            .collect();
        assert_eq!(backups.len(), 1);
        assert!(backups[0].join("p1.json").exists());

        let (_, warnings_again) = load_from(&root);
        assert!(!warnings_again
            .iter()
            .any(|w| w.code == "profileNamesMigrated"));
        let backups_again: Vec<_> = fs::read_dir(backups_dir(&root))
            .unwrap()
            .flatten()
            .filter(|entry| {
                entry
                    .file_name()
                    .to_str()
                    .map(|name| name.starts_with("profiles-"))
                    .unwrap_or(false)
            })
            .collect();
        assert_eq!(backups_again.len(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn imported_profile_is_appended_without_changing_the_active_profile() {
        let root = temp_root();
        let mut data = data_with_two_profiles();
        save_to(&root, &data, true).unwrap();
        let active = data.active_profile_id.clone();

        let imported = profile("imported", "Jogos");
        data.profiles.push(imported.clone());
        data.macros.push(Macro {
            id: "imported-macro".into(),
            profile_id: imported.id.clone(),
            name: "Macro importada".into(),
            macro_type: MacroType::Once,
            actions: Vec::new(),
        });
        data.bindings.push(Binding {
            profile_id: imported.id.clone(),
            device: Device::Keyboard,
            button_id: "F2".into(),
            macro_id: Some("imported-macro".into()),
            disabled: false,
        });

        save_imported_profile_to(&root, &data, &imported).unwrap();

        let index: SettingsFile =
            serde_json::from_str(&fs::read_to_string(settings_file(&root)).unwrap()).unwrap();
        assert_eq!(index.profile_order, vec!["default", "p1", "imported"]);
        assert_eq!(index.active_profile_id, active);
        let file: ProfileFile =
            serde_json::from_str(&fs::read_to_string(profile_path(&root, "imported")).unwrap())
                .unwrap();
        assert_eq!(file.profile.id, "imported");
        assert_eq!(file.macros.len(), 1);
        assert_eq!(file.bindings.len(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn imported_profile_uses_a_suffix_when_the_name_already_exists() {
        let root = temp_root();
        let mut data = data_with_two_profiles();
        save_to(&root, &data, true).unwrap();
        let imported = profile("imported", "Game");
        data.profiles.push(imported.clone());

        save_imported_profile_to(&root, &data, &imported).unwrap();

        let names = disk_file_names(&root);
        assert!(names.contains(&"Game.json".to_string()));
        assert!(names.contains(&"Game (2).json".to_string()));
        assert_eq!(
            profile_path(&root, "imported").file_stem().unwrap(),
            "Game (2)"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn failed_import_removes_the_new_profile_file_and_keeps_the_index() {
        let root = temp_root();
        let mut data = AppData::default();
        let imported = profile("imported", "Importado");
        data.profiles.push(imported.clone());
        fs::create_dir_all(&root).unwrap();
        // A directory named settings.json makes the index write fail after the
        // profile file was already written.
        fs::create_dir_all(settings_file(&root)).unwrap();

        let result = save_imported_profile_to(&root, &data, &imported);

        assert!(result.is_err());
        assert!(disk_file_names(&root).is_empty());
        assert!(!settings_file(&root).is_file());
        let leftovers: Vec<_> = fs::read_dir(profiles_dir(&root))
            .map(|entries| {
                entries
                    .flatten()
                    .filter(|entry| {
                        entry
                            .file_name()
                            .to_str()
                            .map(|name| name.starts_with(".macrit-"))
                            .unwrap_or(false)
                    })
                    .collect()
            })
            .unwrap_or_default();
        assert!(leftovers.is_empty());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn pause_shortcut_round_trips_and_missing_or_invalid_falls_back() {
        let root = temp_root();
        let mut data = AppData::default();
        let custom = crate::model::PauseShortcut {
            ctrl: false,
            alt: true,
            shift: true,
            key: "KeyP".into(),
        };
        data.pause_shortcut = custom.clone();
        save_to(&root, &data, true).unwrap();

        // The optional field is stored in settings.json, not in profiles.
        let raw = fs::read_to_string(settings_file(&root)).unwrap();
        assert!(raw.contains("pauseShortcut"));
        let (loaded, warnings) = load_from(&root);
        assert!(warnings.is_empty());
        assert_eq!(loaded.pause_shortcut, custom);

        // Missing field: default.
        fs::write(
            settings_file(&root),
            r#"{"version":1,"activeProfileId":"default"}"#,
        )
        .unwrap();
        let (loaded, _) = load_from(&root);
        assert_eq!(loaded.pause_shortcut, crate::model::default_pause_shortcut());

        // Malformed field: does not corrupt the index; falls back to default.
        fs::write(
            settings_file(&root),
            r#"{"version":1,"activeProfileId":"default","pauseShortcut":{"ctrl":"yes","key":42}}"#,
        )
        .unwrap();
        let (loaded, warnings) = load_from(&root);
        assert!(!warnings.iter().any(|w| w.code == "settingsCorrupted"));
        assert_eq!(loaded.pause_shortcut, crate::model::default_pause_shortcut());

        // Structurally valid but rule-violating value: normalized to default.
        fs::write(
            settings_file(&root),
            r#"{"version":1,"activeProfileId":"default","pauseShortcut":{"ctrl":false,"alt":false,"shift":false,"key":"F9"}}"#,
        )
        .unwrap();
        let (loaded, _) = load_from(&root);
        assert_eq!(loaded.pause_shortcut, crate::model::default_pause_shortcut());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recording_shortcut_round_trips_and_falls_back_to_default() {
        let root = temp_root();
        let mut data = AppData::default();
        let custom = crate::model::PauseShortcut {
            ctrl: true,
            alt: true,
            shift: false,
            key: "KeyR".into(),
        };
        data.recording_shortcut = custom.clone();
        save_to(&root, &data, true).unwrap();

        let raw = fs::read_to_string(settings_file(&root)).unwrap();
        assert!(raw.contains("recordingShortcut"));
        let (loaded, warnings) = load_from(&root);
        assert!(warnings.is_empty());
        assert_eq!(loaded.recording_shortcut, custom);

        // Missing field: default.
        fs::write(
            settings_file(&root),
            r#"{"version":1,"activeProfileId":"default"}"#,
        )
        .unwrap();
        let (loaded, _) = load_from(&root);
        assert_eq!(
            loaded.recording_shortcut,
            crate::model::default_recording_shortcut()
        );

        // Equal to the pause shortcut: falls back without breaking the index.
        fs::write(
            settings_file(&root),
            r#"{"version":1,"activeProfileId":"default","pauseShortcut":{"ctrl":true,"alt":false,"shift":true,"key":"KeyM"},"recordingShortcut":{"ctrl":true,"alt":false,"shift":true,"key":"KeyM"}}"#,
        )
        .unwrap();
        let (loaded, warnings) = load_from(&root);
        assert!(!warnings.iter().any(|w| w.code == "settingsCorrupted"));
        assert_eq!(
            loaded.recording_shortcut,
            crate::model::default_recording_shortcut()
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn auto_switch_profiles_round_trips_and_defaults_to_true() {
        let root = temp_root();
        let mut data = AppData::default();
        assert!(data.auto_switch_profiles);
        data.auto_switch_profiles = false;
        save_to(&root, &data, true).unwrap();

        let raw = fs::read_to_string(settings_file(&root)).unwrap();
        assert!(raw.contains("autoSwitchProfiles"));
        let (loaded, warnings) = load_from(&root);
        assert!(warnings.is_empty());
        assert!(!loaded.auto_switch_profiles);

        fs::write(
            settings_file(&root),
            r#"{"version":1,"activeProfileId":"default"}"#,
        )
        .unwrap();
        let (loaded, _) = load_from(&root);
        assert!(loaded.auto_switch_profiles);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn sound_settings_round_trip_and_invalid_falls_back() {
        let root = temp_root();
        let mut data = AppData::default();
        assert_eq!(data.sound_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(data.sound_last_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(data.macro_sound_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(data.macro_sound_last_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(data.profile_sound_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(data.profile_sound_last_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(data.recording_sound_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(data.recording_sound_last_volume, DEFAULT_SOUND_VOLUME);
        data.sound_volume = 80;
        data.sound_last_volume = 65;
        data.macro_sound_volume = 35;
        data.macro_sound_last_volume = 45;
        data.profile_sound_volume = 70;
        data.profile_sound_last_volume = 55;
        data.recording_sound_volume = 25;
        data.recording_sound_last_volume = 60;
        save_to(&root, &data, true).unwrap();

        // The optional fields live in settings.json, not in profiles.
        let raw = fs::read_to_string(settings_file(&root)).unwrap();
        assert!(raw.contains("soundVolume"));
        assert!(raw.contains("soundLastVolume"));
        assert!(raw.contains("macroSoundVolume"));
        assert!(raw.contains("macroSoundLastVolume"));
        assert!(raw.contains("profileSoundVolume"));
        assert!(raw.contains("profileSoundLastVolume"));
        assert!(raw.contains("recordingSoundVolume"));
        assert!(raw.contains("recordingSoundLastVolume"));
        assert!(!fs::read_to_string(profile_path(&root, DEFAULT_PROFILE_ID))
            .unwrap()
            .contains("soundVolume"));

        let (loaded, warnings) = load_from(&root);
        assert!(warnings.is_empty());
        assert_eq!(loaded.sound_volume, 80);
        assert_eq!(loaded.sound_last_volume, 65);
        assert_eq!(loaded.macro_sound_volume, 35);
        assert_eq!(loaded.macro_sound_last_volume, 45);
        assert_eq!(loaded.profile_sound_volume, 70);
        assert_eq!(loaded.profile_sound_last_volume, 55);
        assert_eq!(loaded.recording_sound_volume, 25);
        assert_eq!(loaded.recording_sound_last_volume, 60);

        // Missing fields: defaults without bumping the file version.
        fs::write(
            settings_file(&root),
            r#"{"version":1,"activeProfileId":"default"}"#,
        )
        .unwrap();
        let (loaded, _) = load_from(&root);
        assert_eq!(loaded.sound_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.sound_last_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.macro_sound_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.macro_sound_last_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.profile_sound_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.profile_sound_last_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.recording_sound_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.recording_sound_last_volume, DEFAULT_SOUND_VOLUME);

        // Invalid values: fall back to default without corrupting the index.
        fs::write(
            settings_file(&root),
            r#"{"version":1,"activeProfileId":"default","soundVolume":500,"soundLastVolume":-3,"macroSoundVolume":500,"macroSoundLastVolume":0,"profileSoundVolume":500,"profileSoundLastVolume":0,"recordingSoundVolume":500,"recordingSoundLastVolume":-1}"#,
        )
        .unwrap();
        let (loaded, warnings) = load_from(&root);
        assert!(!warnings.iter().any(|w| w.code == "settingsCorrupted"));
        assert_eq!(loaded.sound_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.sound_last_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.macro_sound_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.macro_sound_last_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.profile_sound_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.profile_sound_last_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.recording_sound_volume, DEFAULT_SOUND_VOLUME);
        assert_eq!(loaded.recording_sound_last_volume, DEFAULT_SOUND_VOLUME);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn fresh_load_creates_ordinary_profile_named_in_current_language() {
        let root = temp_root();
        let (loaded, warnings, fresh) = load_from_detailed(&root);
        assert!(warnings.is_empty());
        assert_eq!(fresh.as_deref(), Some("default"));
        assert_eq!(loaded.profiles.len(), 1);
        assert_eq!(loaded.profiles[0].id, "default");
        assert_eq!(loaded.profiles[0].name, "Padrão");
        assert!(!loaded.profiles[0].is_default);
        assert!(profiles_dir(&root).join("Padrão.json").exists());
        assert!(!profiles_dir(&root).join("default.json").exists());
        fs::remove_dir_all(root).unwrap();
    }

    fn write_legacy_default_install(root: &Path, language: &str, name: &str) {
        fs::create_dir_all(profiles_dir(root)).unwrap();
        let raw = serde_json::json!({
            "version": 5,
            "id": "default",
            "name": name,
            "isDefault": true,
            "keyboardSize": "100",
            "keyboardLayout": "abnt2",
            "macroOrder": ["m1"],
            "macros": [{
                "id": "m1",
                "profileId": "default",
                "name": "Minha macro",
                "macroType": "once",
                "actions": []
            }],
            "bindings": [{
                "profileId": "default",
                "device": "keyboard",
                "buttonId": "F1",
                "macroId": "m1",
                "disabled": false
            }]
        });
        fs::write(
            profiles_dir(root).join("default.json"),
            serde_json::to_string_pretty(&raw).unwrap(),
        )
        .unwrap();
        let settings = SettingsFile {
            version: SETTINGS_FILE_VERSION,
            active_profile_id: "default".into(),
            profile_order: vec!["default".into()],
            language: language.into(),
            ..SettingsFile::default()
        };
        fs::write(
            settings_file(root),
            serde_json::to_string_pretty(&settings).unwrap(),
        )
        .unwrap();
    }

    #[test]
    fn old_default_profile_is_renamed_once_and_keeps_data_and_order() {
        let root = temp_root();
        write_legacy_default_install(&root, "es", "Default");

        let (loaded, warnings) = load_from(&root);
        assert!(warnings.iter().any(|w| w.code == "profileNamesMigrated"));
        assert_eq!(loaded.profiles.len(), 1);
        assert_eq!(loaded.profiles[0].id, "default");
        assert_eq!(loaded.profiles[0].name, "Predeterminado");
        assert!(!loaded.profiles[0].is_default);
        assert_eq!(loaded.active_profile_id, "default");
        assert_eq!(loaded.macros.len(), 1);
        assert_eq!(loaded.bindings.len(), 1);
        assert!(!profiles_dir(&root).join("default.json").exists());
        assert!(profiles_dir(&root).join("Predeterminado.json").exists());

        // Changing the language later must not rename the profile again.
        let mut settings: SettingsFile =
            serde_json::from_str(&fs::read_to_string(settings_file(&root)).unwrap()).unwrap();
        settings.language = "en".into();
        fs::write(
            settings_file(&root),
            serde_json::to_string_pretty(&settings).unwrap(),
        )
        .unwrap();
        let (reloaded, warnings_again) = load_from(&root);
        assert!(!warnings_again
            .iter()
            .any(|w| w.code == "profileNamesMigrated"));
        assert_eq!(reloaded.profiles[0].name, "Predeterminado");
        assert_eq!(reloaded.profiles[0].id, "default");
        assert_eq!(reloaded.macros.len(), 1);
        assert_eq!(reloaded.bindings.len(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn migrating_default_profile_in_english_keeps_the_file() {
        let root = temp_root();
        write_legacy_default_install(&root, "en", "Default");

        let (loaded, warnings) = load_from(&root);
        assert!(warnings.iter().any(|w| w.code == "profileNamesMigrated"));
        assert_eq!(loaded.profiles.len(), 1);
        assert_eq!(loaded.profiles[0].name, "Default");
        assert!(!loaded.profiles[0].is_default);
        assert_eq!(loaded.macros.len(), 1);
        assert_eq!(loaded.bindings.len(), 1);

        let (reloaded, reload_warnings, fresh) = load_from_detailed(&root);
        assert!(fresh.is_none());
        assert!(
            !reload_warnings
                .iter()
                .any(|w| w.code == "profileNamesMigrated"),
            "the English migration must not repeat on every open: {reload_warnings:?}"
        );
        assert_eq!(reloaded.profiles.len(), 1);
        assert_eq!(reloaded.profiles[0].id, "default");
        assert!(!reloaded.profiles[0].is_default);
        assert_eq!(reloaded.macros.len(), 1);
        assert_eq!(reloaded.bindings.len(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn deleting_all_profiles_persists_empty_list_and_never_recreates() {
        let root = temp_root();
        let mut data = data_with_two_profiles();
        save_to(&root, &data, true).unwrap();
        data.delete_profile("p1").unwrap();
        data.delete_profile("default").unwrap();
        save_to(&root, &data, true).unwrap();

        let index: SettingsFile =
            serde_json::from_str(&fs::read_to_string(settings_file(&root)).unwrap()).unwrap();
        assert_eq!(index.profile_order, Vec::<String>::new());
        assert_eq!(index.active_profile_id, "");
        assert!(disk_file_names(&root).is_empty());

        let (loaded, warnings, fresh) = load_from_detailed(&root);
        assert!(warnings.is_empty());
        assert!(fresh.is_none());
        assert!(loaded.profiles.is_empty());
        assert_eq!(loaded.active_profile_id, "");
        assert!(disk_file_names(&root).is_empty());

        let (again, _, fresh_again) = load_from_detailed(&root);
        assert!(fresh_again.is_none());
        assert!(again.profiles.is_empty());
        assert!(disk_file_names(&root).is_empty());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn linked_programs_and_manual_profile_persist_and_old_files_still_open() {
        let root = temp_root();
        let mut data = AppData::fresh("pt-BR");
        data.profiles[0].programs = vec![r"C:\Games\game.exe".to_string()];
        data.manual_profile_id = data.profiles[0].id.clone();
        save_to(&root, &data, true).unwrap();

        let (loaded, _) = load_from(&root);
        assert_eq!(loaded.profiles[0].programs, vec![r"C:\Games\game.exe".to_string()]);
        assert_eq!(loaded.manual_profile_id, data.manual_profile_id);

        // settings.json without manualProfileId and profile without programs
        // (older versions) continue to load.
        let settings_raw = fs::read_to_string(settings_file(&root)).unwrap();
        let mut settings_value: serde_json::Value =
            serde_json::from_str(&settings_raw).unwrap();
        settings_value
            .as_object_mut()
            .unwrap()
            .remove("manualProfileId");
        fs::write(
            settings_file(&root),
            serde_json::to_string_pretty(&settings_value).unwrap(),
        )
        .unwrap();
        for entry in fs::read_dir(profiles_dir(&root)).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
                continue;
            }
            let raw = fs::read_to_string(&path).unwrap();
            let mut value: serde_json::Value = serde_json::from_str(&raw).unwrap();
            value.as_object_mut().unwrap().remove("programs");
            fs::write(&path, serde_json::to_string_pretty(&value).unwrap()).unwrap();
        }
        let (legacy, _) = load_from(&root);
        assert!(legacy.manual_profile_id.is_empty());
        assert!(legacy.profiles[0].programs.is_empty());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn reordered_profiles_persist_across_reopen() {
        let root = temp_root();
        let mut data = AppData::fresh("pt-BR");
        for (id, name) in [("p1", "Um"), ("p2", "Dois")] {
            data.profiles.push(Profile {
                id: id.into(),
                name: name.into(),
                is_default: false,
                keyboard_size: "100".into(),
                keyboard_layout: "abnt2".into(),
                programs: Vec::new(),
            });
        }
        data.reorder_profiles(&["p2".into(), "p1".into(), "default".into()])
            .unwrap();
        save_to(&root, &data, true).unwrap();

        let (loaded, warnings, fresh) = load_from_detailed(&root);
        assert!(warnings.is_empty());
        assert!(fresh.is_none());
        let ids: Vec<&str> = loaded.profiles.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, vec!["p2", "p1", "default"]);
        assert_eq!(loaded.active_profile_id, "default");
        fs::remove_dir_all(root).unwrap();
    }
}
