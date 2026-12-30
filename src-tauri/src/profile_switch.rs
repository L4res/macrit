//! Regras puras do vínculo de programas aos perfis e da troca automática de
//! perfil conforme a janela em foco. As consultas ao sistema operacional ficam
//! no motor (`engine.rs`); aqui tudo é testável sem Windows real.

use crate::model::{AppData, ManualOverride, Profile};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::Path;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportProgramConflict {
    pub program: String,
    pub profile_name: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProgramConflict {
    pub program: String,
    pub profile_id: String,
    pub profile_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FocusEvaluation {
    /// Perfil que deve ficar ativo; `None` quando não há alvo válido.
    pub target_profile_id: Option<String>,
    /// O programa do override manual não existe mais (foi fechado).
    pub clear_override: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OverrideUpdate {
    Keep,
    Clear,
    Set(ManualOverride),
}

fn normalize_full_path(path: &Path) -> String {
    let raw = path.to_string_lossy().replace('/', "\\");
    let stripped = raw.strip_prefix("\\\\?\\").unwrap_or(&raw);
    let trimmed = stripped.trim_end_matches(['\\', ' ']);
    trimmed.to_lowercase()
}

pub fn file_name_lower(program: &str) -> String {
    let trimmed = program.trim().trim_matches('"');
    Path::new(trimmed)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(trimmed)
        .to_lowercase()
}

/// Chave de comparação: o caminho completo (sem diferenciar maiúsculas) quando
/// o arquivo existe; somente o nome do arquivo quando o caminho não existe.
pub fn program_key(program: &str) -> String {
    let trimmed = program.trim().trim_matches('"');
    let path = Path::new(trimmed);
    if path.is_file() {
        let canonical = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        normalize_full_path(&canonical)
    } else {
        file_name_lower(trimmed)
    }
}

#[allow(dead_code)]
pub fn same_program(a: &str, b: &str) -> bool {
    program_key(a) == program_key(b)
}

/// Compara um programa vinculado com o programa observado em foco. Quando o
/// caminho do processo em foco não pode ser lido (por exemplo, app elevado), o
/// motor fornece só o nome do `.exe`; nesse caso o vínculo é reconhecido pelo
/// nome do arquivo. O mesmo vale para vínculos antigos gravados só com o nome.
pub fn program_matches(linked: &str, observed: &str) -> bool {
    let linked = linked.trim().trim_matches('"');
    let observed = observed.trim().trim_matches('"');
    if linked.is_empty() || observed.is_empty() {
        return false;
    }
    let linked_has_dir = linked.contains(['\\', '/']);
    let observed_has_dir = observed.contains(['\\', '/']);
    if linked_has_dir && observed_has_dir {
        return comparison_path(linked) == comparison_path(observed);
    }
    file_name_lower(linked) == file_name_lower(observed)
}

/// Caminho normalizado para comparar dois programas com pasta: usa o caminho
/// canônico quando o arquivo existe e o caminho literal normalizado quando não.
fn comparison_path(program: &str) -> String {
    let path = Path::new(program);
    if path.is_file() {
        let canonical = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        normalize_full_path(&canonical)
    } else {
        normalize_full_path(path)
    }
}

/// Remove vazios e duplicados dentro da mesma lista, preservando o caminho
/// original escolhido pelo usuário.
pub fn sanitize_programs<'a, I>(programs: I) -> Vec<String>
where
    I: IntoIterator<Item = &'a str>,
{
    let mut seen = HashSet::new();
    let mut result = Vec::new();
    for raw in programs {
        let trimmed = raw.trim().trim_matches('"').trim().to_string();
        if trimmed.is_empty() {
            continue;
        }
        if seen.insert(program_key(&trimmed)) {
            result.push(trimmed);
        }
    }
    result
}

/// Lista os programas informados que já pertencem a outro perfil. A interface
/// usa isso para confirmar a movimentação antes de salvar.
pub fn find_program_conflicts(
    profiles: &[Profile],
    programs: &[String],
    exclude_profile_id: Option<&str>,
) -> Vec<ProgramConflict> {
    let mut conflicts = Vec::new();
    let mut seen = HashSet::new();
    for program in sanitize_programs(programs.iter().map(|item| item.as_str())) {
        let key = program_key(&program);
        if !seen.insert(key.clone()) {
            continue;
        }
        if let Some(owner) = profiles.iter().find(|profile| {
            Some(profile.id.as_str()) != exclude_profile_id
                && profile
                    .programs
                    .iter()
                    .any(|item| program_key(item) == key)
        }) {
            conflicts.push(ProgramConflict {
                program,
                profile_id: owner.id.clone(),
                profile_name: owner.name.clone(),
            });
        }
    }
    conflicts
}

/// Define os programas do perfil movendo automaticamente qualquer vínculo em
/// conflito de outros perfis (a interface já confirmou a movimentação).
pub fn assign_programs(data: &mut AppData, profile_id: &str, programs: &[String]) -> Vec<String> {
    let sanitized = sanitize_programs(programs.iter().map(|program| program.as_str()));
    let keys: HashSet<String> = sanitized.iter().map(|program| program_key(program)).collect();
    for profile in data.profiles.iter_mut() {
        if profile.id != profile_id {
            profile
                .programs
                .retain(|program| !keys.contains(&program_key(program)));
        }
    }
    if let Some(profile) = data.profiles.iter_mut().find(|profile| profile.id == profile_id) {
        profile.programs = sanitized.clone();
    }
    sanitized
}

/// Filtra os programas de um perfil importado: vínculos que já pertencem a
/// outro perfil não são aplicados e voltam como conflitos para o aviso.
pub fn resolve_import_programs(
    existing_profiles: &[Profile],
    imported_programs: &[String],
) -> (Vec<String>, Vec<ImportProgramConflict>) {
    let mut owners: HashMap<String, String> = HashMap::new();
    for profile in existing_profiles {
        for program in &profile.programs {
            owners
                .entry(program_key(program))
                .or_insert_with(|| profile.name.clone());
        }
    }
    let mut kept = Vec::new();
    let mut conflicts = Vec::new();
    let mut kept_keys = HashSet::new();
    for program in sanitize_programs(imported_programs.iter().map(|item| item.as_str())) {
        let key = program_key(&program);
        if let Some(profile_name) = owners.get(&key) {
            conflicts.push(ImportProgramConflict {
                program,
                profile_name: profile_name.clone(),
            });
        } else if kept_keys.insert(key) {
            kept.push(program);
        }
    }
    (kept, conflicts)
}

#[allow(clippy::too_many_arguments)]
pub fn evaluate_focus(
    profiles: &[Profile],
    active_profile_id: &str,
    manual_profile_id: &str,
    override_state: Option<&ManualOverride>,
    foreground_program: Option<&str>,
    app_in_foreground: bool,
    blocked: bool,
    override_program_still_running: bool,
) -> FocusEvaluation {
    let clear_override = override_state.is_some() && !override_program_still_running;
    let effective_override = override_state.filter(|_| override_program_still_running);

    if app_in_foreground || blocked {
        return FocusEvaluation {
            target_profile_id: None,
            clear_override,
        };
    }

    let manual_target = if !manual_profile_id.is_empty()
        && profiles.iter().any(|profile| profile.id == manual_profile_id)
    {
        Some(manual_profile_id.to_string())
    } else {
        None
    };

    let Some(program) = foreground_program else {
        return FocusEvaluation {
            target_profile_id: manual_target,
            clear_override,
        };
    };
    if let Some(override_value) = effective_override {
        if program_matches(&override_value.program, program)
            && profiles
                .iter()
                .any(|profile| profile.id == override_value.profile_id)
        {
            return FocusEvaluation {
                target_profile_id: Some(override_value.profile_id.clone()),
                clear_override,
            };
        }
    }

    if let Some(owner) = profiles
        .iter()
        .find(|profile| profile.programs.iter().any(|item| program_matches(item, program)))
    {
        return FocusEvaluation {
            target_profile_id: Some(owner.id.clone()),
            clear_override,
        };
    }

    let _ = active_profile_id;
    FocusEvaluation {
        target_profile_id: manual_target,
        clear_override,
    }
}

/// Decide o override manual após uma escolha explícita de perfil. Se o último
/// programa em foco pertence a um perfil:
/// - escolher o mesmo perfil que o automático escolheria continua automático;
/// - escolher outro perfil cria/atualiza o override para aquele programa.
pub fn manual_override_after_selection(
    profiles: &[Profile],
    selected_profile_id: &str,
    last_foreground_program: Option<&str>,
) -> OverrideUpdate {
    let Some(program) = last_foreground_program else {
        return OverrideUpdate::Keep;
    };
    if program.trim().is_empty() {
        return OverrideUpdate::Keep;
    }
    let owner = profiles
        .iter()
        .find(|profile| profile.programs.iter().any(|item| program_matches(item, program)));
    let Some(owner) = owner else {
        return OverrideUpdate::Keep;
    };
    if owner.id == selected_profile_id {
        OverrideUpdate::Clear
    } else {
        OverrideUpdate::Set(ManualOverride {
            program: program.to_string(),
            profile_id: selected_profile_id.to_string(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{DEFAULT_KEYBOARD_LAYOUT, DEFAULT_KEYBOARD_SIZE};
    use std::fs;

    fn profile(id: &str, name: &str, programs: &[&str]) -> Profile {
        Profile {
            id: id.into(),
            name: name.into(),
            is_default: false,
            keyboard_size: DEFAULT_KEYBOARD_SIZE.into(),
            keyboard_layout: DEFAULT_KEYBOARD_LAYOUT.into(),
            programs: programs.iter().map(|item| item.to_string()).collect(),
        }
    }

    fn temp_exe(name: &str) -> String {
        let mut dir = std::env::temp_dir();
        dir.push(format!("macrit-switch-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        fs::write(&path, b"x").unwrap();
        path.to_string_lossy().to_string()
    }

    #[test]
    fn existing_paths_compare_by_full_path_and_missing_by_file_name() {
        let a = temp_exe("App.exe");
        let b = temp_exe("app.exe");
        // Existing files in different folders are different programs even with
        // the same file name.
        assert_ne!(program_key(&a), program_key(&b));
        assert!(same_program(&a, &a.to_uppercase()));

        let missing_a = r"C:\Nao\Existe\Jogo.exe";
        let missing_b = r"D:\Outra\pasta\jogo.EXE";
        assert_eq!(program_key(missing_a), program_key(missing_b));
        assert!(same_program(missing_a, missing_b));
    }

    #[test]
    fn sanitize_trims_and_removes_duplicates() {
        let result = sanitize_programs([" C:\\A\\x.exe ", "", "c:/a/X.exe", "\"C:\\B\\y.exe\""]);
        assert_eq!(result, vec![r"C:\A\x.exe".to_string(), r"C:\B\y.exe".to_string()]);
    }

    #[test]
    fn assign_programs_moves_conflicting_links_from_other_profiles() {
        let mut data = AppData::default();
        data.profiles[0].programs = vec![r"C:\A\one.exe".into(), r"C:\B\two.exe".into()];
        data.profiles.push(profile("p1", "Game", &[r"C:\X\game.exe".into()]));
        let assigned = assign_programs(&mut data, "p1", &[r"C:\A\one.exe".into(), r"C:\X\game.exe".into()]);
        assert_eq!(assigned, vec![r"C:\A\one.exe".to_string(), r"C:\X\game.exe".to_string()]);
        assert_eq!(data.profiles[0].programs, vec![r"C:\B\two.exe".to_string()]);
        assert_eq!(data.profiles[1].programs.len(), 2);
    }

    #[test]
    fn import_keeps_free_programs_and_reports_conflicts_with_owner_name() {
        let existing = vec![
            profile("p1", "Jogos", &[r"C:\Games\game.exe"]),
            profile("p2", "Trabalho", &[r"C:\Work\office.exe"]),
        ];
        let (kept, conflicts) = resolve_import_programs(
            &existing,
            &[
                r"C:\Games\game.exe".into(),
                r"C:\Work\office.exe".into(),
                r"C:\New\app.exe".into(),
                r"C:\New\app.exe".into(),
            ],
        );
        assert_eq!(kept, vec![r"C:\New\app.exe".to_string()]);
        assert_eq!(
            conflicts,
            vec![
                ImportProgramConflict {
                    program: r"C:\Games\game.exe".into(),
                    profile_name: "Jogos".into()
                },
                ImportProgramConflict {
                    program: r"C:\Work\office.exe".into(),
                    profile_name: "Trabalho".into()
                }
            ]
        );
    }

    #[test]
    fn focus_evaluation_covers_links_manual_fallback_and_override() {
        let profiles = vec![
            profile("default", "Default", &[]),
            profile("games", "Jogos", &[r"C:\Games\game.exe"]),
            profile("work", "Trabalho", &[r"C:\Work\office.exe"]),
        ];

        // Linked program switches to its profile.
        let eval = evaluate_focus(
            &profiles,
            "default",
            "default",
            None,
            Some(r"C:\Games\game.exe"),
            false,
            false,
            false,
        );
        assert_eq!(eval.target_profile_id.as_deref(), Some("games"));
        assert!(!eval.clear_override);

        // Unlinked program returns to the last manually chosen profile.
        let eval = evaluate_focus(
            &profiles,
            "games",
            "work",
            None,
            Some(r"C:\Other\app.exe"),
            false,
            false,
            false,
        );
        assert_eq!(eval.target_profile_id.as_deref(), Some("work"));

        // Macrit focused or blocked: never switches.
        for (app, blocked) in [(true, false), (false, true)] {
            let eval = evaluate_focus(
                &profiles,
                "default",
                "work",
                None,
                Some(r"C:\Games\game.exe"),
                app,
                blocked,
                false,
            );
            assert_eq!(eval.target_profile_id, None);
        }

        // Override wins for its program while the program is still open.
        let over = ManualOverride {
            program: r"C:\Games\game.exe".into(),
            profile_id: "work".into(),
        };
        let eval = evaluate_focus(
            &profiles,
            "games",
            "games",
            Some(&over),
            Some(r"C:\Games\game.exe"),
            false,
            false,
            true,
        );
        assert_eq!(eval.target_profile_id.as_deref(), Some("work"));
        assert!(!eval.clear_override);

        // Another linked program still follows its own link.
        let eval = evaluate_focus(
            &profiles,
            "work",
            "games",
            Some(&over),
            Some(r"C:\Work\office.exe"),
            false,
            false,
            true,
        );
        assert_eq!(eval.target_profile_id.as_deref(), Some("work"));

        // Closed override program: override is cleared and the link applies.
        let eval = evaluate_focus(
            &profiles,
            "work",
            "games",
            Some(&over),
            Some(r"C:\Games\game.exe"),
            false,
            false,
            false,
        );
        assert_eq!(eval.target_profile_id.as_deref(), Some("games"));
        assert!(eval.clear_override);
    }

    #[test]
    fn focus_falls_back_to_exe_name_when_the_full_path_is_unreadable() {
        let profiles = vec![
            profile("default", "Default", &[]),
            profile("games", "Jogos", &[r"C:\Games\game.exe"]),
        ];
        let eval = evaluate_focus(
            &profiles,
            "default",
            "default",
            None,
            Some("GAME.EXE"),
            false,
            false,
            false,
        );
        assert_eq!(eval.target_profile_id.as_deref(), Some("games"));
        assert!(program_matches(r"C:\Games\game.exe", "game.exe"));
        assert!(program_matches("game.exe", r"C:\Games\game.exe"));
        assert!(!program_matches(r"C:\Games\game.exe", r"C:\Other\game.exe"));
        assert!(!program_matches(r"C:\Games\game.exe", "other.exe"));
    }

    #[test]
    fn manual_selection_only_overrides_when_different_from_automatic() {
        let profiles = vec![
            profile("default", "Default", &[]),
            profile("games", "Jogos", &[r"C:\Games\game.exe"]),
            profile("work", "Trabalho", &[]),
        ];
        // Different profile: override for the linked program.
        assert_eq!(
            manual_override_after_selection(&profiles, "work", Some(r"C:\Games\game.exe")),
            OverrideUpdate::Set(ManualOverride {
                program: r"C:\Games\game.exe".into(),
                profile_id: "work".into()
            })
        );
        // Same profile the linked program would pick: remains automatic.
        assert_eq!(
            manual_override_after_selection(&profiles, "games", Some(r"C:\Games\game.exe")),
            OverrideUpdate::Clear
        );
        // Unlinked program: nothing to override.
        assert_eq!(
            manual_override_after_selection(&profiles, "work", Some(r"C:\Other\app.exe")),
            OverrideUpdate::Keep
        );
        assert_eq!(manual_override_after_selection(&profiles, "work", None), OverrideUpdate::Keep);
    }
}
