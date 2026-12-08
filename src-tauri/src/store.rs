use crate::model::{AppData, APP_DATA_VERSION};
use std::fs;
use std::path::{Path, PathBuf};

pub fn data_dir() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        return PathBuf::from(appdata).join("Macrit");
    }
    PathBuf::from(".").join("MacritData")
}

pub fn data_file() -> PathBuf {
    data_dir().join("macrit.json")
}

pub fn load() -> AppData {
    let path = data_file();
    let mut data = fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<AppData>(&raw).ok())
        .unwrap_or_default();
    let previous_version = data.version;
    data.normalize();
    if previous_version < APP_DATA_VERSION {
        // Persiste a migração assim que o arquivo antigo é lido. O campo
        // `device` das macros antigas é ignorado, e as macros passam a viver
        // na lista única do perfil sem perder vínculos.
        let _ = save(&data);
    }
    data
}

pub fn save(data: &AppData) -> Result<(), String> {
    let path = data_file();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Não foi possível criar a pasta de dados: {e}"))?;
    }
    let json = serde_json::to_string_pretty(data).map_err(|e| format!("Erro ao serializar dados: {e}"))?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| format!("Erro ao salvar dados: {e}"))?;
    if Path::new(&path).exists() {
        let _ = fs::remove_file(&path);
    }
    fs::rename(&tmp, &path).map_err(|e| format!("Erro ao salvar dados: {e}"))
}

/// Reads back the persisted file and tells whether a profile is still stored.
/// Used to confirm that a deletion really reached the disk.
pub fn profile_exists_on_disk(profile_id: &str) -> Result<bool, String> {
    let raw = fs::read_to_string(data_file())
        .map_err(|e| format!("Não foi possível conferir os dados salvos: {e}"))?;
    let saved: AppData = serde_json::from_str(&raw)
        .map_err(|e| format!("Não foi possível conferir os dados salvos: {e}"))?;
    Ok(saved.profiles.iter().any(|p| p.id == profile_id))
}
