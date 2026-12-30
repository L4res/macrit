//! Exportação de perfis: grava o perfil selecionado em um arquivo `.json`
//! escolhido pelo usuário por meio de um diálogo nativo ("Salvar como").
//!
//! O caminho escolhido pelo usuário nunca é exposto ao frontend: o diálogo e
//! a gravação acontecem inteiramente neste comando Rust. O frontend recebe
//! apenas o nome do arquivo (para o toast de sucesso) e nunca ganha
//! permissão de escrita no sistema de arquivos.

use crate::model::{AppData, Binding, Macro, Profile, ProfileFile, PROFILE_FILE_VERSION};
use crate::store::{data_dir, sanitize_profile_file_stem, write_contents_to_path};
use tauri::Manager;
use serde::Serialize;
use std::path::{Path, PathBuf};

/// Resultado da exportação. `canceled` é true quando o usuário fechou o
/// diálogo sem escolher um destino.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportProfileOutcome {
    pub canceled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
}

pub fn filter_label(language: &str) -> &'static str {
    match language {
        "es" => "Archivo JSON (*.json)",
        "en" => "JSON file (*.json)",
        _ => "Arquivo JSON (*.json)",
    }
}

pub fn dialog_title(language: &str) -> &'static str {
    match language {
        "es" => "Exportar perfil",
        "en" => "Export profile",
        _ => "Exportar perfil",
    }
}

/// Pasta inicial do diálogo: Área de Trabalho primeiro, depois Downloads,
/// depois nenhuma (deixa o sistema decidir). Os caminhos vêm da API de
/// pastas conhecidas do sistema (`desktop_dir`/`download_dir`), nunca
/// montados à mão como `C:\Users\...`.
pub fn initial_directory_save(desktop: Option<PathBuf>, downloads: Option<PathBuf>) -> Option<PathBuf> {
    [desktop, downloads]
        .into_iter()
        .flatten()
        .find(|path| path.is_dir())
}

/// Garante a extensão `.json` (sem diferenciar maiúsculas). Nunca grava com
/// outra extensão: ausente ou diferente de `.json` vira `.json`.
pub fn with_json_extension(path: PathBuf) -> PathBuf {
    match path.extension().and_then(|ext| ext.to_str()) {
        Some(ext) if ext.eq_ignore_ascii_case("json") => path,
        _ => path.with_extension("json"),
    }
}

/// Nome sugerido para o arquivo do diálogo: o nome do perfil limpo pela
/// mesma função de sanitização dos arquivos de perfil, mais `.json`.
pub fn suggested_file_name(profile_name: &str) -> String {
    let stem = sanitize_profile_file_stem(profile_name);
    format!("{stem}.json")
}

/// Verifica se `path` fica dentro da pasta de dados do Macrit
/// (`%APPDATA%\Macrit`, inclusive subpastas como `profiles` e `backups`),
/// comparando caminhos canônicos (resolve `..` e links simbólicos) sem
/// diferenciar maiúsculas.
pub fn is_inside_data_folder(path: &Path) -> Result<bool, String> {
    let data_dir = data_dir();
    let data_canonical = data_dir.canonicalize().unwrap_or_else(|_| data_dir.clone());
    let parent = path.parent().unwrap_or(path);
    let parent_canonical = parent.canonicalize().unwrap_or_else(|_| parent.to_path_buf());
    Ok(path_within(&parent_canonical, &data_canonical))
}

#[cfg(windows)]
fn path_within(path: &Path, ancestor: &Path) -> bool {
    let p = path.to_string_lossy().to_lowercase();
    let a = ancestor.to_string_lossy().to_lowercase();
    p == a || p.starts_with(&format!("{}\\", a))
}

#[cfg(not(windows))]
fn path_within(path: &Path, ancestor: &Path) -> bool {
    path == ancestor || path.starts_with(ancestor)
}

/// Constrói o conteúdo do arquivo de exportação a partir do estado já salvo
/// em memória (mesmo serializador e versão dos arquivos de perfil):
/// ID novo, `isDefault` falso, nome fornecido, macros e vínculos do perfil.
fn build_export_file(
    _data: &AppData,
    profile: &Profile,
    name: String,
    macros: Vec<Macro>,
    bindings: Vec<Binding>,
) -> ProfileFile {
    let macro_order: Vec<String> = macros.iter().map(|m| m.id.clone()).collect();
    ProfileFile {
        version: PROFILE_FILE_VERSION,
        profile: Profile {
            id: uuid::Uuid::new_v4().to_string(),
            name,
            is_default: false,
            keyboard_size: profile.keyboard_size.clone(),
            keyboard_layout: profile.keyboard_layout.clone(),
            programs: profile.programs.clone(),
        },
        macro_order,
        macros,
        bindings,
    }
}

#[tauri::command]
pub fn export_profile(
    app: tauri::AppHandle,
    state: tauri::State<'_, crate::AppState>,
    profile_id: String,
    exported_name: Option<String>,
) -> Result<ExportProfileOutcome, String> {
    let language = {
        let data = state.data.lock().unwrap();
        data.language.clone()
    };

    let (profile, name, macros, bindings) = {
        let data = state.data.lock().unwrap();
        let Some(profile) = data.profiles.iter().find(|p| p.id == profile_id).cloned() else {
            return Err("Perfil não encontrado.".into());
        };
        let name = match exported_name {
            Some(exported_name) => {
                let name = exported_name.trim().to_string();
                if name.is_empty() {
                    return Err("Informe um nome para o perfil exportado.".into());
                }
                if name.chars().count() > 40 {
                    return Err("O nome do perfil deve ter no máximo 40 caracteres.".into());
                }
                name
            }
            None => profile.name.clone(),
        };
        let macros: Vec<Macro> = data
            .macros
            .iter()
            .filter(|m| m.profile_id == profile.id)
            .cloned()
            .collect();
        let bindings: Vec<Binding> = data
            .bindings
            .iter()
            .filter(|b| b.profile_id == profile.id)
            .cloned()
            .collect();
        (profile, name, macros, bindings)
    };

    let initial_dir = initial_directory_save(app.path().desktop_dir().ok(), app.path().download_dir().ok());

    let mut dialog = rfd::FileDialog::new()
        .add_filter(filter_label(&language), &["json"])
        .set_title(dialog_title(&language))
        .set_file_name(&suggested_file_name(&name));
    if let Some(directory) = &initial_dir {
        dialog = dialog.set_directory(directory);
    }

    let Some(picked) = dialog.save_file() else {
        return Ok(ExportProfileOutcome {
            canceled: true,
            file_name: None,
        });
    };

    // Normaliza a extensão: se não terminar em .json (sem diferenciar
    // maiúsculas), acrescenta .json. Nunca grava com outra extensão.
    let mut path = with_json_extension(picked);

    // Nome só com extensão (ou vazio): usa o nome sugerido na pasta inicial.
    if path.file_stem().map(|stem| stem.is_empty()).unwrap_or(false) {
        if let Some(directory) = &initial_dir {
            path = directory.join(suggested_file_name(&name));
        }
    }

    // O destino nunca pode ficar dentro da pasta de dados do Macrit: evitaria
    // um perfil duplicado (ou arquivo estranho) ao ser copiado à mão.
    if is_inside_data_folder(&path)? {
        return Err("i18n:export.dataFolder".into());
    }

    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.to_string());

    let export_file = build_export_file(&state.data.lock().unwrap(), &profile, name, macros, bindings);
    let json = serde_json::to_string_pretty(&export_file)
        .map_err(|e| format!("Não foi possível preparar o arquivo de exportação: {e}"))?;

    // Gravação atômica: temporário na mesma pasta de destino, sync_all e
    // rename. Falha não deixa arquivo parcial nem temporário.
    write_contents_to_path(&path, &json)?;

    Ok(ExportProfileOutcome {
        canceled: false,
        file_name,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{
        Action, Device, DelayUnit, MacroType, ScrollDirection, SystemAction,
        DEFAULT_KEYBOARD_LAYOUT, DEFAULT_KEYBOARD_SIZE, DEFAULT_PROFILE_ID,
    };
    use std::fs;

    fn temp_root() -> PathBuf {
        let mut root = std::env::temp_dir();
        root.push(format!("macrit-export-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        root
    }

    fn default_data() -> AppData {
        AppData::default()
    }

    fn add_macro(data: &mut AppData, id: &str, name: &str, launch: Option<&str>) {
        let mut actions = Vec::new();
        if let Some(path) = launch {
            actions.push(Action::Launch {
                path: path.to_string(),
            });
        }
        data.macros.push(Macro {
            id: id.to_string(),
            profile_id: DEFAULT_PROFILE_ID.to_string(),
            name: name.to_string(),
            macro_type: MacroType::Once,
            actions,
        });
    }

    #[test]
    fn chooses_desktop_first_then_downloads() {
        let root = temp_root();
        let desktop = root.join("Desktop");
        let downloads = root.join("Downloads");
        fs::create_dir_all(&desktop).unwrap();
        fs::create_dir_all(&downloads).unwrap();
        assert_eq!(
            initial_directory_save(Some(desktop.clone()), Some(downloads.clone())),
            Some(desktop)
        );
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn falls_back_to_downloads_when_desktop_is_missing() {
        let root = temp_root();
        let downloads = root.join("Downloads");
        fs::create_dir_all(&downloads).unwrap();
        let missing = root.join("MissingDesktop");
        assert_eq!(
            initial_directory_save(Some(missing), Some(downloads.clone())),
            Some(downloads)
        );
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn returns_none_when_neither_folder_exists() {
        let root = temp_root();
        assert_eq!(
            initial_directory_save(
                Some(root.join("MissingDesktop")),
                Some(root.join("MissingDownloads"))
            ),
            None
        );
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn ignores_candidate_that_is_a_file() {
        let root = temp_root();
        let desktop_file = root.join("Desktop");
        fs::write(&desktop_file, b"not a dir").unwrap();
        let downloads = root.join("Downloads");
        fs::create_dir_all(&downloads).unwrap();
        assert_eq!(
            initial_directory_save(Some(desktop_file), Some(downloads.clone())),
            Some(downloads)
        );
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn normalizes_extension() {
        assert_eq!(
            with_json_extension(PathBuf::from("Perfil")).to_string_lossy(),
            "Perfil.json"
        );
        assert_eq!(
            with_json_extension(PathBuf::from("Perfil.JSON")).to_string_lossy(),
            "Perfil.JSON"
        );
        assert_eq!(
            with_json_extension(PathBuf::from("Perfil.json")).to_string_lossy(),
            "Perfil.json"
        );
        assert_eq!(
            with_json_extension(PathBuf::from("Perfil.txt")).to_string_lossy(),
            "Perfil.json"
        );
        assert_eq!(
            with_json_extension(PathBuf::from("pasta/Perfil")).to_string_lossy(),
            "pasta/Perfil.json"
        );
    }

    #[test]
    fn suggested_name_is_sanitized_with_json_extension() {
        assert_eq!(suggested_file_name("Soulframe"), "Soulframe.json");
        assert_eq!(suggested_file_name("Jogo: FPS?"), "Jogo FPS.json");
        assert_eq!(suggested_file_name("CON"), "CON_file.json");
        assert_eq!(suggested_file_name(""), "Perfil.json");
    }

    #[test]
    fn detects_data_folder_case_insensitive_and_dotdot() {
        let root = temp_root();
        // Redireciona o APPDATA para a pasta temporária do teste.
        std::env::set_var("APPDATA", &root);
        let data_dir = root.join("Macrit");
        fs::create_dir_all(data_dir.join("profiles")).unwrap();
        fs::create_dir_all(data_dir.join("backups")).unwrap();
        // Pastas com maiúsculas para testar a comparação sem diferenciá-las.
        fs::create_dir_all(data_dir.join("PROFILES")).unwrap();

        assert!(is_inside_data_folder(&data_dir.join("profiles").join("x.json")).unwrap());
        assert!(is_inside_data_folder(&data_dir.join("backups").join("x.json")).unwrap());
        assert!(is_inside_data_folder(&data_dir.join("x.json")).unwrap());
        // Caminho com ".." que volta para dentro da pasta de dados.
        assert!(
            is_inside_data_folder(&data_dir.join("profiles").join("..").join("x.json")).unwrap()
        );
        // Diferença de maiúsculas no Windows.
        assert!(
            is_inside_data_folder(&data_dir.join("PROFILES").join("X.JSON")).unwrap()
        );
        // Fora da pasta de dados.
        assert!(!is_inside_data_folder(&root.join("Desktop").join("x.json")).unwrap());
        assert!(!is_inside_data_folder(
            &root.join("OutraPasta").join("Macrit.json")
        )
        .unwrap());

        std::env::remove_var("APPDATA");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn export_file_has_new_id_not_default_and_version_five() {
        let mut data = default_data();
        add_macro(&mut data, "m1", "Abrir jogo", Some("C:\\Jogos\\jogo.exe"));
        add_macro(&mut data, "m2", "Sistema", None);
        data.profiles[0].programs = vec![
            "C:\\Jogos\\jogo.exe".to_string(),
            "C:\\Tools\\tool.exe".to_string(),
        ];
        data.bindings.push(Binding {
            profile_id: DEFAULT_PROFILE_ID.to_string(),
            device: Device::Keyboard,
            button_id: "F1".to_string(),
            macro_id: Some("m1".to_string()),
            disabled: false,
        });

        let profile = data.profiles[0].clone();
        let macros = data.macros.clone();
        let bindings = data.bindings.clone();
        let file = build_export_file(&data, &profile, "Cópia do Default".to_string(), macros, bindings);

        assert_eq!(file.version, PROFILE_FILE_VERSION);
        assert_eq!(file.profile.name, "Cópia do Default");
        assert!(!file.profile.is_default);
        assert_ne!(file.profile.id, DEFAULT_PROFILE_ID);
        assert_ne!(file.profile.id, profile.id);
        assert_eq!(file.profile.keyboard_size, DEFAULT_KEYBOARD_SIZE);
        assert_eq!(file.profile.keyboard_layout, DEFAULT_KEYBOARD_LAYOUT);
        assert_eq!(file.macro_order, vec!["m1", "m2"]);
        assert_eq!(file.macros.len(), 2);
        assert_eq!(file.bindings.len(), 1);
        assert_eq!(
            file.profile.programs,
            vec![
                "C:\\Jogos\\jogo.exe".to_string(),
                "C:\\Tools\\tool.exe".to_string()
            ]
        );
        // O perfil de origem não é alterado.
        assert_eq!(data.profiles[0].id, DEFAULT_PROFILE_ID);
        assert!(!data.profiles[0].is_default);
        assert_eq!(data.profiles[0].name, "Padrão");
    }

    #[test]
    fn export_file_round_trips_through_import_validation() {
        let mut data = default_data();
        add_macro(&mut data, "m1", "Ações", Some("C:\\Program Files\\App\\app.exe"));
        data.macros.push(Macro {
            id: "m2".to_string(),
            profile_id: DEFAULT_PROFILE_ID.to_string(),
            name: "Scroll e sistema".to_string(),
            macro_type: MacroType::Toggle,
            actions: vec![
                Action::Key {
                    id: "F13".to_string(),
                    label: "F13".to_string(),
                    down: true,
                },
                Action::Delay { ms: 50, unit: DelayUnit::Ms },
                Action::Key {
                    id: "F13".to_string(),
                    label: "F13".to_string(),
                    down: false,
                },
                Action::Delay { ms: 90000, unit: DelayUnit::Min },
                Action::DelayInfinite,
                Action::System {
                    action: SystemAction::Screenshot,
                },
                Action::Scroll {
                    direction: ScrollDirection::Down,
                    clicks: 3,
                },
            ],
        });
        data.bindings.push(Binding {
            profile_id: DEFAULT_PROFILE_ID.to_string(),
            device: Device::Mouse,
            button_id: "M4".to_string(),
            macro_id: Some("m1".to_string()),
            disabled: false,
        });

        let profile = data.profiles[0].clone();
        let macros = data.macros.clone();
        let bindings = data.bindings.clone();
        let file = build_export_file(&data, &profile, "Perfil exportado".to_string(), macros, bindings);

        let json = serde_json::to_string_pretty(&file).unwrap();
        // UTF-8 sem BOM, identação de 2 espaços.
        assert!(!json.starts_with('\u{feff}'));
        assert!(json.contains("\"version\": 5"));
        assert!(json.contains("\"isDefault\": false"));

        let parsed: serde_json::Value = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed["version"], 5);
        assert_eq!(parsed["isDefault"], false);
        assert_eq!(parsed["name"], "Perfil exportado");
        assert_ne!(parsed["id"], "default");
        assert_eq!(parsed["macros"].as_array().unwrap().len(), 2);
        assert_eq!(parsed["bindings"].as_array().unwrap().len(), 1);
        // A macro com atraso infinito só existe no Alternar.
        let toggle = &parsed["macros"][1];
        assert_eq!(toggle["macroType"], "toggle");
        let infinite = toggle["actions"][4].clone();
        assert_eq!(infinite["kind"], "delayInfinite");
        assert_eq!(toggle["actions"][3]["unit"], "min");
        assert_eq!(toggle["actions"][0]["kind"], "key");
        assert_eq!(toggle["actions"][0]["id"], "F13");
        assert_eq!(toggle["actions"][0]["down"], true);
        assert_eq!(toggle["actions"][2]["id"], "F13");
        assert_eq!(toggle["actions"][2]["down"], false);

        let reimported = crate::import::parse_profile_json(&json).unwrap();
        let actions = &reimported.macros[1].actions;
        assert!(matches!(
            &actions[0],
            Action::Key { id, down: true, .. } if id == "F13"
        ));
        assert!(matches!(
            &actions[2],
            Action::Key { id, down: false, .. } if id == "F13"
        ));
        assert!(matches!(actions[4], Action::DelayInfinite));
    }

    #[test]
    fn new_id_on_every_export() {
        let data = default_data();
        let profile = data.profiles[0].clone();
        let macros = data.macros.clone();
        let bindings = data.bindings.clone();
        let first = build_export_file(&data, &profile, "Cópia".to_string(), macros.clone(), bindings.clone());
        let second = build_export_file(&data, &profile, "Cópia".to_string(), macros, bindings);
        assert_ne!(first.profile.id, second.profile.id);
    }

    #[test]
    fn failed_write_leaves_no_partial_or_temp_file() {
        let root = temp_root();
        // O pai do destino é um arquivo, então não dá para criar o
        // temporário nem gravar ali: a gravação deve falhar sem resíduos.
        let blocker = root.join("bloqueador.txt");
        fs::write(&blocker, "x").unwrap();
        let path = blocker.join("export.json");

        let data = default_data();
        let profile = data.profiles[0].clone();
        let file = build_export_file(&data, &profile, "Perfil".to_string(), data.macros.clone(), data.bindings.clone());
        let json = serde_json::to_string(&file).unwrap();

        let result = write_contents_to_path(&path, &json);
        assert!(result.is_err());
        // Nenhum arquivo temporário (.macrit-*.tmp) nem destino parcial.
        let entries: Vec<_> = fs::read_dir(&root)
            .unwrap()
            .filter_map(|e| e.ok())
            .collect();
        assert_eq!(entries.len(), 1); // apenas o bloqueador
        fs::remove_dir_all(&root).unwrap();
    }
}
