//! Importação de perfis exportados por outra instalação do Macrit.
//!
//! O arquivo é tratado como entrada externa: nada é confiado ao Serde nem ao
//! sistema de arquivos. Toda falha vira uma lista curta de códigos traduzíveis,
//! sem `unwrap`, `expect` ou `panic`.

use crate::keys;
use crate::model::{
    is_valid_delay_ms, normalize_actions_for_type, Action, Binding, DelayUnit, Device, Macro,
    MacroType, Profile, ProfileFile, ScrollDirection, SystemAction, DEFAULT_KEYBOARD_LAYOUT,
    DEFAULT_KEYBOARD_SIZE, PROFILE_FILE_VERSION,
};
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

pub const MAX_IMPORT_BYTES: u64 = 10 * 1024 * 1024;
pub const MAX_IMPORT_MACROS: usize = 500;
pub const MAX_IMPORT_ACTIONS_PER_MACRO: usize = 10_000;
pub const MAX_PROFILE_NAME_CHARS: usize = 40;
pub const MAX_MACRO_NAME_CHARS: usize = 60;
pub const MAX_MACRO_ID_CHARS: usize = 128;
pub const MAX_LAUNCH_PATH_CHARS: usize = 4096;
pub const MAX_ACTION_LABEL_CHARS: usize = 200;
pub const MAX_SCROLL_CLICKS: u32 = 100_000;

const MAX_ISSUES: usize = 3;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportIssue {
    pub code: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

impl ImportIssue {
    pub fn new(code: &str) -> Self {
        Self {
            code: code.to_string(),
            field: None,
            name: None,
        }
    }

    pub fn field(code: &str, field: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            field: Some(field.into()),
            name: None,
        }
    }

    pub fn named(code: &str, name: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            field: None,
            name: Some(name.into()),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportLaunch {
    pub path: String,
    pub exists: bool,
    pub macro_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSystemAction {
    pub action: SystemAction,
    pub macro_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    pub token: String,
    pub name: String,
    pub macro_count: usize,
    pub binding_count: usize,
    pub keyboard_size: String,
    pub keyboard_layout: String,
    pub launches: Vec<ImportLaunch>,
    pub system_actions: Vec<ImportSystemAction>,
    pub normalized: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub program_conflicts: Vec<crate::profile_switch::ImportProgramConflict>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPickOutcome {
    pub canceled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<ImportPreview>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub issues: Vec<ImportIssue>,
}

#[derive(Debug, Clone)]
pub struct ParsedImport {
    pub profile: Profile,
    pub macros: Vec<Macro>,
    pub bindings: Vec<Binding>,
    pub macro_order: Vec<String>,
    pub normalized: Vec<String>,
}

#[derive(Debug)]
pub struct PreparedImport {
    pub profile: Profile,
    pub macros: Vec<Macro>,
    pub bindings: Vec<Binding>,
}

pub fn pick_title(language: &str) -> &'static str {
    match language {
        "es" => "Importar perfil de Macrit",
        "en" => "Import Macrit profile",
        _ => "Importar perfil do Macrit",
    }
}

pub fn filter_label(language: &str) -> &'static str {
    match language {
        "es" => "Archivos JSON",
        "en" => "JSON files",
        _ => "Arquivos JSON",
    }
}

/// Picks the first candidate that still exists and is a directory. Used by the
/// file picker so it opens in Downloads, falling back to the Desktop. The paths
/// must come from the system known-folder API, never from a hand-built string.
pub fn initial_directory(downloads: Option<PathBuf>, desktop: Option<PathBuf>) -> Option<PathBuf> {
    [downloads, desktop]
        .into_iter()
        .flatten()
        .find(|path| path.is_dir())
}

fn trim_issues(mut issues: Vec<ImportIssue>) -> Vec<ImportIssue> {
    issues.truncate(MAX_ISSUES);
    issues
}

fn invalid(code: &str, field: &str) -> ImportIssue {
    ImportIssue::field(code, field)
}

fn missing(field: &str) -> ImportIssue {
    ImportIssue::field("import.missingField", field)
}

fn expect_object<'a>(
    value: &'a Value,
    path: &str,
    issues: &mut Vec<ImportIssue>,
) -> Option<&'a Map<String, Value>> {
    match value.as_object() {
        Some(object) => Some(object),
        None => {
            issues.push(invalid("import.invalidField", path));
            None
        }
    }
}

fn expect_field<'a>(
    object: &'a Map<String, Value>,
    key: &str,
    path: &str,
    issues: &mut Vec<ImportIssue>,
) -> Option<&'a Value> {
    match object.get(key) {
        Some(value) => Some(value),
        None => {
            issues.push(missing(&format!("{path}.{key}")));
            None
        }
    }
}

fn expect_str<'a>(
    object: &'a Map<String, Value>,
    key: &str,
    path: &str,
    issues: &mut Vec<ImportIssue>,
) -> Option<&'a str> {
    let value = expect_field(object, key, path, issues)?;
    match value.as_str() {
        Some(text) => Some(text),
        None => {
            issues.push(invalid("import.invalidField", &format!("{path}.{key}")));
            None
        }
    }
}

fn optional_str<'a>(
    object: &'a Map<String, Value>,
    key: &str,
    path: &str,
    issues: &mut Vec<ImportIssue>,
) -> Option<&'a str> {
    let value = object.get(key)?;
    match value.as_str() {
        Some(text) => Some(text),
        None => {
            issues.push(invalid("import.invalidField", &format!("{path}.{key}")));
            None
        }
    }
}

fn expect_bool(
    object: &Map<String, Value>,
    key: &str,
    path: &str,
    issues: &mut Vec<ImportIssue>,
) -> Option<bool> {
    let value = expect_field(object, key, path, issues)?;
    match value.as_bool() {
        Some(flag) => Some(flag),
        None => {
            issues.push(invalid("import.invalidField", &format!("{path}.{key}")));
            None
        }
    }
}

fn expect_u64(
    object: &Map<String, Value>,
    key: &str,
    path: &str,
    issues: &mut Vec<ImportIssue>,
) -> Option<u64> {
    let value = expect_field(object, key, path, issues)?;
    match value.as_u64() {
        Some(number) => Some(number),
        None => {
            issues.push(invalid("import.invalidField", &format!("{path}.{key}")));
            None
        }
    }
}

fn expect_array<'a>(
    object: &'a Map<String, Value>,
    key: &str,
    path: &str,
    issues: &mut Vec<ImportIssue>,
) -> Option<&'a Vec<Value>> {
    let value = expect_field(object, key, path, issues)?;
    match value.as_array() {
        Some(array) => Some(array),
        None => {
            issues.push(invalid("import.invalidField", &format!("{path}.{key}")));
            None
        }
    }
}

fn trimmed_limited(
    value: &str,
    max: usize,
    empty_code: &str,
    too_long_code: &str,
    field: &str,
    issues: &mut Vec<ImportIssue>,
) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        issues.push(ImportIssue::field(empty_code, field));
        return None;
    }
    if trimmed.chars().count() > max {
        issues.push(ImportIssue::field(too_long_code, field));
        return None;
    }
    Some(trimmed.to_string())
}

fn validate_action(value: &Value, path: &str, issues: &mut Vec<ImportIssue>) -> Option<Action> {
    let object = expect_object(value, path, issues)?;
    let kind = expect_str(object, "kind", path, issues)?;
    match kind {
        "key" => {
            let id = expect_str(object, "id", path, issues)?.to_string();
            let label = expect_str(object, "label", path, issues)?.to_string();
            let down = expect_bool(object, "down", path, issues)?;
            if keys::vk_from_id(&id).is_none() {
                issues.push(ImportIssue::named("import.invalidKey", &id));
                return None;
            }
            if label.chars().count() > MAX_ACTION_LABEL_CHARS {
                issues.push(invalid("import.labelTooLong", &format!("{path}.label")));
                return None;
            }
            Some(Action::Key { id, label, down })
        }
        "mouse" => {
            let button = expect_str(object, "button", path, issues)?.to_string();
            let label = expect_str(object, "label", path, issues)?.to_string();
            let down = expect_bool(object, "down", path, issues)?;
            if !keys::is_mouse_button(&button) {
                issues.push(ImportIssue::named("import.invalidMouseButton", &button));
                return None;
            }
            if label.chars().count() > MAX_ACTION_LABEL_CHARS {
                issues.push(invalid("import.labelTooLong", &format!("{path}.label")));
                return None;
            }
            Some(Action::Mouse {
                button,
                label,
                down,
            })
        }
        "delay" => {
            let ms = expect_u64(object, "ms", path, issues)?;
            if !is_valid_delay_ms(ms) {
                issues.push(invalid("import.delayOutOfRange", &format!("{path}.ms")));
                return None;
            }
            let unit = match object.get("unit") {
                None | Some(Value::Null) => DelayUnit::Ms,
                Some(Value::String(value)) => match DelayUnit::parse(value) {
                    Some(unit) => unit,
                    None => {
                        issues.push(invalid("import.invalidDelayUnit", &format!("{path}.unit")));
                        return None;
                    }
                },
                Some(_) => {
                    issues.push(invalid("import.invalidDelayUnit", &format!("{path}.unit")));
                    return None;
                }
            };
            Some(Action::Delay { ms, unit })
        }
        "delayInfinite" => Some(Action::DelayInfinite),
        "launch" => {
            let path_value = expect_str(object, "path", path, issues)?;
            let path_value = trimmed_limited(
                path_value,
                MAX_LAUNCH_PATH_CHARS,
                "import.invalidLaunchPath",
                "import.launchPathTooLong",
                &format!("{path}.path"),
                issues,
            )?;
            Some(Action::Launch { path: path_value })
        }
        "system" => {
            let action = expect_str(object, "action", path, issues)?;
            let action = match action {
                "lock" => SystemAction::Lock,
                "shutdown" => SystemAction::Shutdown,
                "restart" => SystemAction::Restart,
                "suspend" => SystemAction::Suspend,
                "taskManager" => SystemAction::TaskManager,
                "screenshot" => SystemAction::Screenshot,
                _ => {
                    issues.push(invalid("import.invalidField", &format!("{path}.action")));
                    return None;
                }
            };
            Some(Action::System { action })
        }
        "scroll" => {
            let direction = expect_str(object, "direction", path, issues)?;
            let direction = match direction {
                "up" => ScrollDirection::Up,
                "down" => ScrollDirection::Down,
                _ => {
                    issues.push(invalid("import.invalidField", &format!("{path}.direction")));
                    return None;
                }
            };
            let clicks = expect_u64(object, "clicks", path, issues)?;
            if clicks == 0 || clicks > u64::from(MAX_SCROLL_CLICKS) {
                issues.push(invalid(
                    "import.scrollOutOfRange",
                    &format!("{path}.clicks"),
                ));
                return None;
            }
            Some(Action::Scroll {
                direction,
                clicks: clicks as u32,
            })
        }
        _ => {
            issues.push(invalid("import.invalidField", &format!("{path}.kind")));
            None
        }
    }
}

fn validate_macro(
    value: &Value,
    index: usize,
    issues: &mut Vec<ImportIssue>,
    adjusted_infinite: &mut usize,
) -> Option<Macro> {
    let path = format!("macros[{index}]");
    let object = expect_object(value, &path, issues)?;
    let id = expect_str(object, "id", &path, issues)?;
    if id.trim().is_empty() || id.chars().count() > MAX_MACRO_ID_CHARS {
        issues.push(invalid("import.invalidField", &format!("{path}.id")));
        return None;
    }
    let id = id.to_string();
    let profile_id = expect_str(object, "profileId", &path, issues)?.to_string();
    let name = expect_str(object, "name", &path, issues)?;
    let name = trimmed_limited(
        name,
        MAX_MACRO_NAME_CHARS,
        "import.invalidMacroName",
        "import.macroNameTooLong",
        &format!("{path}.name"),
        issues,
    )?;
    let macro_type = expect_str(object, "macroType", &path, issues)?;
    let macro_type = match macro_type {
        "once" => MacroType::Once,
        "whilePressed" => MacroType::WhilePressed,
        "toggle" => MacroType::Toggle,
        _ => {
            issues.push(invalid("import.invalidField", &format!("{path}.macroType")));
            return None;
        }
    };
    let actions_value = expect_array(object, "actions", &path, issues)?;
    if actions_value.len() > MAX_IMPORT_ACTIONS_PER_MACRO {
        issues.push(invalid("import.tooManyActions", &format!("{path}.actions")));
        return None;
    }
    let mut actions = Vec::with_capacity(actions_value.len());
    for (action_index, action_value) in actions_value.iter().enumerate() {
        if let Some(action) = validate_action(
            action_value,
            &format!("{path}.actions[{action_index}]"),
            issues,
        ) {
            actions.push(action);
        }
    }
    // Same shared normalization used when loading profiles from disk: an
    // infinite delay outside a Toggle macro becomes 50 ms and is reported in
    // the preview instead of rejecting the file.
    *adjusted_infinite += normalize_actions_for_type(&macro_type, &mut actions);
    Some(Macro {
        id,
        profile_id,
        name,
        macro_type,
        actions,
    })
}

fn validate_binding(value: &Value, index: usize, issues: &mut Vec<ImportIssue>) -> Option<Binding> {
    let path = format!("bindings[{index}]");
    let object = expect_object(value, &path, issues)?;
    let profile_id = expect_str(object, "profileId", &path, issues)?.to_string();
    let device = expect_str(object, "device", &path, issues)?;
    let device = match device {
        "keyboard" => Device::Keyboard,
        "mouse" => Device::Mouse,
        _ => {
            issues.push(invalid("import.invalidField", &format!("{path}.device")));
            return None;
        }
    };
    let button_id = expect_str(object, "buttonId", &path, issues)?.to_string();
    let button_valid = match device {
        Device::Keyboard => keys::vk_from_id(&button_id).is_some(),
        Device::Mouse => keys::is_mouse_button(&button_id),
    };
    if !button_valid {
        issues.push(ImportIssue::named(
            "import.invalidBindingButton",
            &button_id,
        ));
        return None;
    }
    let macro_id = match object.get("macroId") {
        None | Some(Value::Null) => None,
        Some(Value::String(value)) => Some(value.clone()),
        Some(_) => {
            issues.push(invalid("import.invalidField", &format!("{path}.macroId")));
            return None;
        }
    };
    let disabled = match object.get("disabled") {
        None => false,
        Some(value) => match value.as_bool() {
            Some(flag) => flag,
            None => {
                issues.push(invalid("import.invalidField", &format!("{path}.disabled")));
                return None;
            }
        },
    };
    Some(Binding {
        profile_id,
        device,
        button_id,
        macro_id,
        disabled,
    })
}

fn reorder(macros: &mut Vec<Macro>, order: &[String]) {
    if order.is_empty() {
        return;
    }
    let mut remaining: Vec<Macro> = macros.drain(..).collect();
    let mut ordered = Vec::with_capacity(remaining.len());
    for id in order {
        if let Some(position) = remaining.iter().position(|m| &m.id == id) {
            ordered.push(remaining.remove(position));
        }
    }
    ordered.extend(remaining);
    *macros = ordered;
}

pub fn read_profile_file(path: &Path) -> Result<String, Vec<ImportIssue>> {
    let extension = path.extension().and_then(|value| value.to_str());
    if !extension
        .map(|value| value.eq_ignore_ascii_case("json"))
        .unwrap_or(false)
    {
        return Err(vec![ImportIssue::new("import.notJson")]);
    }
    let metadata =
        std::fs::metadata(path).map_err(|_| vec![ImportIssue::new("import.readFailed")])?;
    if metadata.len() > MAX_IMPORT_BYTES {
        return Err(vec![ImportIssue::new("import.tooLarge")]);
    }
    let bytes = std::fs::read(path).map_err(|_| vec![ImportIssue::new("import.readFailed")])?;
    if bytes.len() as u64 > MAX_IMPORT_BYTES {
        return Err(vec![ImportIssue::new("import.tooLarge")]);
    }
    let bytes = bytes
        .strip_prefix(&[0xEF, 0xBB, 0xBF])
        .unwrap_or(bytes.as_slice());
    String::from_utf8(bytes.to_vec()).map_err(|_| vec![ImportIssue::new("import.invalidUtf8")])
}

pub fn parse_profile_json(raw: &str) -> Result<ParsedImport, Vec<ImportIssue>> {
    let value: Value = match serde_json::from_str(raw) {
        Ok(value) => value,
        Err(_) => return Err(vec![ImportIssue::new("import.invalidJson")]),
    };
    let Some(root) = value.as_object() else {
        return Err(vec![ImportIssue::new("import.invalidJson")]);
    };

    // The old single-file format contains several profiles. It is not a
    // profile file and must never be imported as if it were one.
    if root.get("profiles").map(Value::is_array).unwrap_or(false) && !root.contains_key("id") {
        return Err(vec![ImportIssue::new("import.legacyFile")]);
    }

    let mut issues = Vec::new();
    let version = match root.get("version") {
        Some(value) => match value.as_u64() {
            Some(version) => version,
            None => {
                issues.push(invalid("import.invalidField", "version"));
                0
            }
        },
        None => {
            issues.push(missing("version"));
            0
        }
    };
    if version > u64::from(PROFILE_FILE_VERSION) {
        return Err(vec![ImportIssue::new("import.newerVersion")]);
    }

    let id = expect_str(root, "id", "perfil", &mut issues);
    if let Some(id) = id {
        if id.chars().count() > MAX_MACRO_ID_CHARS {
            issues.push(invalid("import.textTooLong", "perfil.id"));
        }
    }
    let name = expect_str(root, "name", "perfil", &mut issues);
    // `isDefault` is still type-checked for compatibility, but old files that
    // carry `true` are accepted: imported profiles always get a new ID and
    // become ordinary profiles.
    let _is_default = expect_bool(root, "isDefault", "perfil", &mut issues);
    let keyboard_size = if root.contains_key("keyboardSize") {
        match optional_str(root, "keyboardSize", "perfil", &mut issues) {
            Some(value) if matches!(value, "100" | "80" | "60") => value.to_string(),
            Some(_) => {
                issues.push(invalid("import.invalidKeyboardSize", "perfil.keyboardSize"));
                DEFAULT_KEYBOARD_SIZE.to_string()
            }
            None => DEFAULT_KEYBOARD_SIZE.to_string(),
        }
    } else {
        DEFAULT_KEYBOARD_SIZE.to_string()
    };
    let keyboard_layout = if root.contains_key("keyboardLayout") {
        match optional_str(root, "keyboardLayout", "perfil", &mut issues) {
            Some(value) if matches!(value, "abnt2" | "usQwerty" | "latinAmericanQwerty") => {
                value.to_string()
            }
            Some(_) => {
                issues.push(invalid(
                    "import.invalidKeyboardLayout",
                    "perfil.keyboardLayout",
                ));
                DEFAULT_KEYBOARD_LAYOUT.to_string()
            }
            None => DEFAULT_KEYBOARD_LAYOUT.to_string(),
        }
    } else {
        DEFAULT_KEYBOARD_LAYOUT.to_string()
    };

    let mut programs: Vec<String> = Vec::new();
    if let Some(programs_value) = root.get("programs") {
        match programs_value.as_array() {
            Some(values) => {
                for value in values {
                    match value.as_str() {
                        Some(text) => {
                            let trimmed = text.trim();
                            if trimmed.is_empty() {
                                continue;
                            }
                            if trimmed.chars().count() > MAX_LAUNCH_PATH_CHARS {
                                issues.push(invalid("import.textTooLong", "perfil.programs"));
                            } else {
                                programs.push(trimmed.to_string());
                            }
                        }
                        None => issues.push(invalid("import.invalidField", "programs")),
                    }
                }
            }
            None => issues.push(invalid("import.invalidField", "programs")),
        }
    }
    programs = crate::profile_switch::sanitize_programs(
        programs.iter().map(|program| program.as_str()),
    );

    let mut profile_name = None;
    if let Some(name) = name {
        profile_name = trimmed_limited(
            name,
            MAX_PROFILE_NAME_CHARS,
            "import.invalidProfileName",
            "import.profileNameTooLong",
            "perfil.name",
            &mut issues,
        );
    }

    let macros_value = root.get("macros");
    let macros_array = match macros_value {
        None => None,
        Some(value) => match value.as_array() {
            Some(array) => Some(array),
            None => {
                issues.push(invalid("import.invalidField", "macros"));
                None
            }
        },
    };
    if let Some(array) = macros_array {
        if array.len() > MAX_IMPORT_MACROS {
            issues.push(invalid("import.tooManyMacros", "macros"));
        }
    }

    let mut macros = Vec::new();
    let mut adjusted_infinite = 0usize;
    if let Some(array) = macros_array {
        for (index, item) in array.iter().enumerate() {
            if let Some(mac) = validate_macro(item, index, &mut issues, &mut adjusted_infinite) {
                macros.push(mac);
            }
        }
    }
    let mut seen_macros = HashSet::new();
    let mut duplicate_reported = false;
    for mac in &macros {
        if !seen_macros.insert(mac.id.clone()) && !duplicate_reported {
            duplicate_reported = true;
            issues.push(ImportIssue::new("import.duplicateMacroId"));
        }
    }

    let bindings_value = root.get("bindings");
    let bindings_array = match bindings_value {
        None => None,
        Some(value) => match value.as_array() {
            Some(array) => Some(array),
            None => {
                issues.push(invalid("import.invalidField", "bindings"));
                None
            }
        },
    };
    let mut bindings = Vec::new();
    if let Some(array) = bindings_array {
        for (index, item) in array.iter().enumerate() {
            if let Some(binding) = validate_binding(item, index, &mut issues) {
                bindings.push(binding);
            }
        }
    }

    let mut seen_buttons = HashSet::new();
    let mut duplicate_binding_reported = false;
    for binding in &bindings {
        if binding.device == Device::Mouse && binding.button_id == "M1" {
            issues.push(ImportIssue::new("import.mouseM1"));
        }
        let key = format!("{}:{}", binding.device.as_str(), binding.button_id);
        if !seen_buttons.insert(key) && !duplicate_binding_reported {
            duplicate_binding_reported = true;
            issues.push(ImportIssue::new("import.duplicateBinding"));
        }
    }

    let macro_ids: HashSet<String> = macros.iter().map(|m| m.id.clone()).collect();
    let mut missing_macro_reported = false;
    for binding in &bindings {
        if let Some(macro_id) = &binding.macro_id {
            if !macro_ids.contains(macro_id) && !missing_macro_reported {
                missing_macro_reported = true;
                issues.push(ImportIssue::new("import.missingMacro"));
            }
        }
    }

    let mut raw_order = Vec::new();
    if let Some(order_value) = root.get("macroOrder") {
        match order_value.as_array() {
            Some(values) => {
                for value in values {
                    match value.as_str() {
                        Some(id) => raw_order.push(id.to_string()),
                        None => issues.push(invalid("import.invalidField", "macroOrder")),
                    }
                }
            }
            None => issues.push(invalid("import.invalidField", "macroOrder")),
        }
    }

    if !issues.is_empty() {
        return Err(trim_issues(issues));
    }

    // Re-deserialize only after the shape was validated. This keeps the typed
    // model as the single source of truth for the saved file.
    let mut file: ProfileFile = match serde_json::from_value(value) {
        Ok(file) => file,
        Err(_) => return Err(vec![ImportIssue::new("import.invalidJson")]),
    };
    file.profile.name = profile_name.unwrap_or_else(|| "Perfil".to_string());
    file.profile.keyboard_size = keyboard_size;
    file.profile.keyboard_layout = keyboard_layout;
    file.profile.programs = programs;

    let mut normalized = Vec::new();
    if adjusted_infinite > 0 {
        normalized.push(format!("infiniteDelaysAdjusted:{adjusted_infinite}"));
    }
    let mut order = Vec::new();
    let mut seen_order = HashSet::new();
    for id in raw_order.iter() {
        if macro_ids.contains(id) && seen_order.insert(id.clone()) {
            order.push(id.clone());
        }
    }
    if !raw_order.is_empty() {
        for mac in &macros {
            if seen_order.insert(mac.id.clone()) {
                order.push(mac.id.clone());
            }
        }
        if order != raw_order {
            normalized.push("macroOrderAdjusted".to_string());
        }
    } else {
        order = macros.iter().map(|m| m.id.clone()).collect();
    }

    reorder(&mut macros, &order);
    Ok(ParsedImport {
        profile: file.profile,
        macros,
        bindings,
        macro_order: order,
        normalized,
    })
}

pub fn prepare_for_save(
    parsed: &ParsedImport,
    name: &str,
) -> Result<PreparedImport, Vec<ImportIssue>> {
    let mut issues = Vec::new();
    let name = trimmed_limited(
        name,
        MAX_PROFILE_NAME_CHARS,
        "import.invalidProfileName",
        "import.profileNameTooLong",
        "perfil.name",
        &mut issues,
    );
    if !issues.is_empty() {
        return Err(trim_issues(issues));
    }
    let name = name.unwrap_or_default();
    let profile = Profile {
        id: uuid::Uuid::new_v4().to_string(),
        name,
        is_default: false,
        keyboard_size: parsed.profile.keyboard_size.clone(),
        keyboard_layout: parsed.profile.keyboard_layout.clone(),
        programs: parsed.profile.programs.clone(),
    };
    let profile_id = profile.id.clone();
    // Macro IDs are regenerated too. The engine looks macros up by ID, so
    // keeping the source IDs could collide with another profile after the same
    // file is imported twice. Bindings are remapped to the new IDs.
    let mut macro_ids = HashMap::new();
    let macros = parsed
        .macros
        .iter()
        .cloned()
        .map(|mut mac| {
            let new_id = uuid::Uuid::new_v4().to_string();
            macro_ids.insert(mac.id.clone(), new_id.clone());
            mac.id = new_id;
            mac.profile_id = profile_id.clone();
            mac
        })
        .collect();
    let bindings = parsed
        .bindings
        .iter()
        .cloned()
        .map(|mut binding| {
            binding.profile_id = profile_id.clone();
            if let Some(macro_id) = binding.macro_id.take() {
                binding.macro_id = macro_ids.get(&macro_id).cloned();
            }
            binding
        })
        .collect();
    Ok(PreparedImport {
        profile,
        macros,
        bindings,
    })
}

pub fn preview(token: String, parsed: &ParsedImport) -> ImportPreview {
    let mut launches = Vec::new();
    let mut system_actions = Vec::new();
    for mac in &parsed.macros {
        for action in &mac.actions {
            match action {
                Action::Launch { path } => launches.push(ImportLaunch {
                    path: path.clone(),
                    exists: Path::new(path).is_file(),
                    macro_name: mac.name.clone(),
                }),
                Action::System { action } => system_actions.push(ImportSystemAction {
                    action: action.clone(),
                    macro_name: mac.name.clone(),
                }),
                _ => {}
            }
        }
    }
    ImportPreview {
        token,
        name: parsed.profile.name.clone(),
        macro_count: parsed.macros.len(),
        binding_count: parsed.bindings.len(),
        keyboard_size: parsed.profile.keyboard_size.clone(),
        keyboard_layout: parsed.profile.keyboard_layout.clone(),
        launches,
        system_actions,
        normalized: parsed.normalized.clone(),
        program_conflicts: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn action_key(id: &str) -> String {
        format!(r#"{{"kind":"key","id":"{id}","label":"{id}","down":true}}"#)
    }

    fn valid_file() -> String {
        format!(
            r#"{{
                "version": 4,
                "id": "perfil-antigo",
                "name": "Jogos",
                "isDefault": false,
                "keyboardSize": "80",
                "keyboardLayout": "usQwerty",
                "macroOrder": ["m1", "m2"],
                "macros": [
                    {{
                        "id": "m1",
                        "profileId": "perfil-antigo",
                        "name": "Abrir jogo",
                        "macroType": "toggle",
                        "actions": [
                            {},
                            {{"kind":"delay","ms":100}},
                            {{"kind":"scroll","direction":"down","clicks":3}},
                            {{"kind":"launch","path":"C:\\Jogos\\jogo.exe"}},
                            {{"kind":"system","action":"screenshot"}},
                            {{"kind":"mouse","button":"M4","label":"Retroceder","down":true}}
                        ]
                    }},
                    {{
                        "id": "m2",
                        "profileId": "perfil-antigo",
                        "name": "Sistema",
                        "macroType": "once",
                        "actions": [{{"kind":"system","action":"shutdown"}}]
                    }}
                ],
                "bindings": [
                    {{"profileId":"perfil-antigo","device":"keyboard","buttonId":"F1","macroId":"m1","disabled":false}},
                    {{"profileId":"perfil-antigo","device":"mouse","buttonId":"M4","macroId":"m2","disabled":false}}
                ]
            }}"#,
            action_key("KeyA")
        )
    }

    fn temp_dir(label: &str) -> PathBuf {
        let mut path = std::env::temp_dir();
        path.push(format!("macrit-import-{}-{}", label, uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    fn temp_file(label: &str) -> PathBuf {
        let mut path = std::env::temp_dir();
        path.push(format!(
            "macrit-import-{}-{}.json",
            label,
            uuid::Uuid::new_v4()
        ));
        std::fs::write(&path, b"x").unwrap();
        path
    }

    #[test]
    fn picks_the_existing_downloads_folder_first() {
        let downloads = temp_dir("downloads");
        let desktop = temp_dir("desktop");
        let result = initial_directory(Some(downloads.clone()), Some(desktop.clone()));
        assert_eq!(result, Some(downloads.clone()));
        std::fs::remove_dir_all(downloads).unwrap();
        std::fs::remove_dir_all(desktop).unwrap();
    }

    #[test]
    fn falls_back_to_desktop_when_downloads_is_missing() {
        let downloads = temp_dir("missing-downloads");
        std::fs::remove_dir_all(&downloads).unwrap();
        let desktop = temp_dir("desktop");
        let result = initial_directory(Some(downloads), Some(desktop.clone()));
        assert_eq!(result, Some(desktop.clone()));
        std::fs::remove_dir_all(desktop).unwrap();
    }

    #[test]
    fn returns_none_when_neither_folder_exists() {
        let downloads = temp_dir("missing-downloads");
        let desktop = temp_dir("missing-desktop");
        std::fs::remove_dir_all(&downloads).unwrap();
        std::fs::remove_dir_all(&desktop).unwrap();
        assert_eq!(initial_directory(Some(downloads), Some(desktop)), None);
    }

    #[test]
    fn ignores_a_candidate_that_is_a_file() {
        let file = temp_file("downloads");
        let desktop = temp_dir("desktop");
        assert_eq!(
            initial_directory(Some(file.clone()), Some(desktop.clone())),
            Some(desktop.clone())
        );
        std::fs::remove_dir_all(desktop).unwrap();
        std::fs::remove_file(file).unwrap();
    }

    #[test]
    fn ignores_files_in_every_candidate() {
        let downloads = temp_file("downloads");
        let desktop = temp_file("desktop");
        assert_eq!(
            initial_directory(Some(downloads.clone()), Some(desktop.clone())),
            None
        );
        std::fs::remove_file(downloads).unwrap();
        std::fs::remove_file(desktop).unwrap();
    }

    #[test]
    fn imports_a_valid_profile_and_normalizes_references() {
        let parsed = parse_profile_json(&valid_file()).unwrap();
        let prepared = prepare_for_save(&parsed, "Jogos importados").unwrap();
        assert_eq!(prepared.profile.name, "Jogos importados");
        assert!(!prepared.profile.is_default);
        assert_ne!(prepared.profile.id, "perfil-antigo");
        assert_eq!(prepared.macros.len(), 2);
        assert_eq!(prepared.bindings.len(), 2);
        assert!(prepared
            .macros
            .iter()
            .all(|mac| mac.profile_id == prepared.profile.id));
        assert!(prepared
            .bindings
            .iter()
            .all(|binding| binding.profile_id == prepared.profile.id));
        assert!(prepared
            .macros
            .iter()
            .all(|mac| mac.id != "m1" && mac.id != "m2"));
        let macro_ids: HashSet<_> = prepared.macros.iter().map(|mac| &mac.id).collect();
        assert!(prepared
            .bindings
            .iter()
            .filter_map(|binding| binding.macro_id.as_ref())
            .all(|macro_id| macro_ids.contains(macro_id)));
    }

    #[test]
    fn reimporting_same_content_generates_two_distinct_ids() {
        let parsed = parse_profile_json(&valid_file()).unwrap();
        let first = prepare_for_save(&parsed, "Jogos").unwrap();
        let second = prepare_for_save(&parsed, "Jogos").unwrap();
        assert_ne!(first.profile.id, second.profile.id);
        let first_macros: HashSet<_> = first.macros.iter().map(|mac| mac.id.clone()).collect();
        let second_macros: HashSet<_> = second.macros.iter().map(|mac| mac.id.clone()).collect();
        assert!(first_macros.is_disjoint(&second_macros));
    }

    #[test]
    fn rejects_a_file_without_json_extension() {
        let mut path = std::env::temp_dir();
        path.push(format!("macrit-import-{}.txt", uuid::Uuid::new_v4()));
        std::fs::write(&path, valid_file()).unwrap();
        let result = read_profile_file(&path);
        let _ = std::fs::remove_file(&path);
        assert_eq!(result.unwrap_err()[0].code, "import.notJson");
    }

    #[test]
    fn accepts_an_uppercase_extension_and_strips_the_bom() {
        let mut path = std::env::temp_dir();
        path.push(format!("macrit-import-{}.JSON", uuid::Uuid::new_v4()));
        let mut bytes = vec![0xEF, 0xBB, 0xBF];
        bytes.extend_from_slice(valid_file().as_bytes());
        std::fs::write(&path, bytes).unwrap();
        let result = read_profile_file(&path).and_then(|raw| parse_profile_json(&raw));
        let _ = std::fs::remove_file(&path);
        assert_eq!(result.unwrap().profile.name, "Jogos");
    }

    #[test]
    fn rejects_invalid_utf8() {
        let mut path = std::env::temp_dir();
        path.push(format!("macrit-import-{}.json", uuid::Uuid::new_v4()));
        std::fs::write(&path, [0xFF, 0xFE, 0x00]).unwrap();
        let result = read_profile_file(&path);
        let _ = std::fs::remove_file(&path);
        assert_eq!(result.unwrap_err()[0].code, "import.invalidUtf8");
    }

    #[test]
    fn rejects_invalid_json_and_empty_files() {
        assert_eq!(
            parse_profile_json("{ not json").unwrap_err()[0].code,
            "import.invalidJson"
        );
        assert_eq!(
            parse_profile_json("").unwrap_err()[0].code,
            "import.invalidJson"
        );
    }

    #[test]
    fn rejects_missing_required_fields() {
        let raw = r#"{"version":4,"id":"p","isDefault":false}"#;
        assert_eq!(
            parse_profile_json(raw).unwrap_err()[0].code,
            "import.missingField"
        );
    }

    #[test]
    fn rejects_files_above_the_size_limit() {
        let mut path = std::env::temp_dir();
        path.push(format!("macrit-import-{}.json", uuid::Uuid::new_v4()));
        let bytes = vec![b' '; MAX_IMPORT_BYTES as usize + 1];
        std::fs::write(&path, bytes).unwrap();
        let result = read_profile_file(&path);
        let _ = std::fs::remove_file(&path);
        assert_eq!(result.unwrap_err()[0].code, "import.tooLarge");
    }

    #[test]
    fn rejects_a_newer_profile_version() {
        let raw = r#"{"version":6,"id":"p","name":"P","isDefault":false}"#;
        assert_eq!(
            parse_profile_json(raw).unwrap_err()[0].code,
            "import.newerVersion"
        );
    }

    #[test]
    fn accepts_older_profile_versions_with_defaults() {
        let raw = r#"{
            "version": 1,
            "id": "p",
            "name": "Antigo",
            "isDefault": false,
            "macros": [],
            "bindings": []
        }"#;
        let parsed = parse_profile_json(raw).unwrap();
        assert_eq!(parsed.profile.keyboard_size, "100");
        assert_eq!(parsed.profile.keyboard_layout, "abnt2");
    }

    #[test]
    fn rejects_the_legacy_multi_profile_file() {
        let raw = r#"{
            "version": 4,
            "profiles": [{"id":"default","name":"Default","isDefault":true}],
            "activeProfileId": "default",
            "macros": [],
            "bindings": []
        }"#;
        assert_eq!(
            parse_profile_json(raw).unwrap_err()[0].code,
            "import.legacyFile"
        );
    }

    #[test]
    fn reports_missing_and_wrong_typed_fields() {
        let raw = r#"{"version":4,"id":"p","name":42,"isDefault":"no"}"#;
        let issues = parse_profile_json(raw).unwrap_err();
        assert!(issues
            .iter()
            .any(|issue| issue.code == "import.invalidField"));
    }

    #[test]
    fn rejects_unknown_macro_and_step_types() {
        let raw = r#"{
            "version":4,"id":"p","name":"P","isDefault":false,
            "macros":[{"id":"m","profileId":"p","name":"M","macroType":"unknown","actions":[]}],
            "bindings":[]
        }"#;
        assert_eq!(
            parse_profile_json(raw).unwrap_err()[0].code,
            "import.invalidField"
        );

        let raw = r#"{
            "version":4,"id":"p","name":"P","isDefault":false,
            "macros":[{"id":"m","profileId":"p","name":"M","macroType":"once","actions":[{"kind":"unknown"}]}],
            "bindings":[]
        }"#;
        assert_eq!(
            parse_profile_json(raw).unwrap_err()[0].code,
            "import.invalidField"
        );
    }

    #[test]
    fn rejects_unknown_keys_and_out_of_range_values() {
        let raw = r#"{
            "version":4,"id":"p","name":"P","isDefault":false,
            "macros":[{"id":"m","profileId":"p","name":"M","macroType":"once",
                "actions":[{"kind":"key","id":"NotAKey","label":"x","down":true}]}],
            "bindings":[]
        }"#;
        assert_eq!(
            parse_profile_json(raw).unwrap_err()[0].code,
            "import.invalidKey"
        );

        let raw = r#"{
            "version":4,"id":"p","name":"P","isDefault":false,
            "macros":[{"id":"m","profileId":"p","name":"M","macroType":"once",
                "actions":[{"kind":"delay","ms":86400001}]}],
            "bindings":[]
        }"#;
        assert_eq!(
            parse_profile_json(raw).unwrap_err()[0].code,
            "import.delayOutOfRange"
        );

        let raw = r#"{
            "version":5,"id":"p","name":"P","isDefault":false,
            "macros":[{"id":"m","profileId":"p","name":"M","macroType":"once",
                "actions":[{"kind":"delay","ms":1000,"unit":"hours"}]}],
            "bindings":[]
        }"#;
        assert_eq!(
            parse_profile_json(raw).unwrap_err()[0].code,
            "import.invalidDelayUnit"
        );
    }

    #[test]
    fn imports_delay_units_and_accepts_infinite_in_toggle() {
        let raw = r#"{
            "version":5,"id":"p","name":"P","isDefault":false,
            "macros":[{"id":"m","profileId":"p","name":"M","macroType":"toggle",
                "actions":[
                    {"kind":"delay","ms":90000,"unit":"min"},
                    {"kind":"delay","ms":1500,"unit":"s"},
                    {"kind":"delayInfinite"}
                ]}],
            "bindings":[]
        }"#;
        let parsed = parse_profile_json(raw).unwrap();
        assert!(parsed.normalized.is_empty());
        match &parsed.macros[0].actions[0] {
            Action::Delay { ms, unit } => {
                assert_eq!(*ms, 90000);
                assert_eq!(*unit, DelayUnit::Min);
            }
            _ => panic!("expected delay"),
        }
        assert!(matches!(
            parsed.macros[0].actions[2],
            Action::DelayInfinite
        ));
    }

    #[test]
    fn imports_special_key_actions_for_f13_through_f24() {
        let actions: Vec<String> = (13..=24)
            .flat_map(|n| {
                [
                    format!(
                        r#"{{"kind":"key","id":"F{n}","label":"F{n}","down":true}}"#
                    ),
                    r#"{"kind":"delay","ms":50,"unit":"ms"}"#.to_string(),
                    format!(
                        r#"{{"kind":"key","id":"F{n}","label":"F{n}","down":false}}"#
                    ),
                ]
            })
            .collect();
        let raw = format!(
            r#"{{
                "version":5,"id":"p","name":"P","isDefault":false,
                "macros":[{{"id":"m","profileId":"p","name":"Especiais","macroType":"toggle",
                    "actions":[{}]}}],
                "bindings":[]
            }}"#,
            actions.join(",")
        );
        let parsed = parse_profile_json(&raw).unwrap();
        assert!(parsed.normalized.is_empty());
        assert_eq!(parsed.macros[0].actions.len(), 12 * 3);
        for (index, n) in (13..=24).enumerate() {
            let base = index * 3;
            match (&parsed.macros[0].actions[base], &parsed.macros[0].actions[base + 2]) {
                (
                    Action::Key {
                        id: down_id,
                        label: down_label,
                        down: true,
                    },
                    Action::Key {
                        id: up_id,
                        label: up_label,
                        down: false,
                    },
                ) => {
                    let expected = format!("F{n}");
                    assert_eq!(down_id, &expected);
                    assert_eq!(down_label, &expected);
                    assert_eq!(up_id, &expected);
                    assert_eq!(up_label, &expected);
                }
                _ => panic!("F{n} deveria ter pressionar e soltar"),
            }
            assert!(matches!(
                parsed.macros[0].actions[base + 1],
                Action::Delay {
                    ms: 50,
                    unit: DelayUnit::Ms
                }
            ));
        }
        assert_eq!(
            keys::vk_from_id("F13"),
            Some(0x7C),
            "código virtual de F13"
        );
        assert_eq!(
            keys::vk_from_id("F24"),
            Some(0x87),
            "código virtual de F24"
        );
    }

    #[test]
    fn rejects_special_key_outside_the_f13_f24_range() {
        let raw = r#"{
            "version":5,"id":"p","name":"P","isDefault":false,
            "macros":[{"id":"m","profileId":"p","name":"M","macroType":"once",
                "actions":[{"kind":"key","id":"F25","label":"F25","down":true}]}],
            "bindings":[]
        }"#;
        assert_eq!(
            parse_profile_json(raw).unwrap_err()[0].code,
            "import.invalidKey"
        );
    }

    #[test]
    fn import_normalizes_infinite_outside_toggle_and_reports_count() {
        let raw = r#"{
            "version":5,"id":"p","name":"P","isDefault":false,
            "macros":[{"id":"m","profileId":"p","name":"M","macroType":"once",
                "actions":[
                    {"kind":"delayInfinite"},
                    {"kind":"delay","ms":200,"unit":"ms"},
                    {"kind":"delayInfinite"}
                ]}],
            "bindings":[]
        }"#;
        let parsed = parse_profile_json(raw).unwrap();
        assert_eq!(parsed.normalized, vec!["infiniteDelaysAdjusted:2"]);
        assert!(matches!(
            parsed.macros[0].actions[0],
            Action::Delay {
                ms: 50,
                unit: DelayUnit::Ms
            }
        ));
        assert!(matches!(
            parsed.macros[0].actions[1],
            Action::Delay {
                ms: 200,
                unit: DelayUnit::Ms
            }
        ));
        assert!(matches!(
            parsed.macros[0].actions[2],
            Action::Delay {
                ms: 50,
                unit: DelayUnit::Ms
            }
        ));
        let preview = preview("t".into(), &parsed);
        assert_eq!(preview.normalized, vec!["infiniteDelaysAdjusted:2"]);
    }

    #[test]
    fn rejects_duplicate_macro_ids_without_normalizing() {
        let raw = r#"{
            "version":4,"id":"p","name":"P","isDefault":false,
            "macros":[
                {"id":"m","profileId":"p","name":"M","macroType":"once","actions":[]},
                {"id":"m","profileId":"p","name":"M2","macroType":"once","actions":[]}
            ],
            "bindings":[]
        }"#;
        assert_eq!(
            parse_profile_json(raw).unwrap_err()[0].code,
            "import.duplicateMacroId"
        );
    }

    #[test]
    fn rejects_binding_to_missing_macro() {
        let raw = r#"{
            "version":4,"id":"p","name":"P","isDefault":false,
            "macros":[],
            "bindings":[{"profileId":"p","device":"keyboard","buttonId":"F1","macroId":"missing","disabled":false}]
        }"#;
        assert_eq!(
            parse_profile_json(raw).unwrap_err()[0].code,
            "import.missingMacro"
        );
    }

    #[test]
    fn rejects_duplicate_bindings_and_m1() {
        let raw = r#"{
            "version":4,"id":"p","name":"P","isDefault":false,
            "macros":[],
            "bindings":[
                {"profileId":"p","device":"keyboard","buttonId":"F1","macroId":null,"disabled":true},
                {"profileId":"p","device":"keyboard","buttonId":"F1","macroId":null,"disabled":true}
            ]
        }"#;
        assert_eq!(
            parse_profile_json(raw).unwrap_err()[0].code,
            "import.duplicateBinding"
        );

        let raw = r#"{
            "version":4,"id":"p","name":"P","isDefault":false,
            "macros":[],
            "bindings":[{"profileId":"p","device":"mouse","buttonId":"M1","macroId":null,"disabled":true}]
        }"#;
        assert_eq!(
            parse_profile_json(raw).unwrap_err()[0].code,
            "import.mouseM1"
        );
    }

    #[test]
    fn accepts_legacy_default_flags_and_ids_and_generates_new_identity() {
        let raw = r#"{"version":4,"id":"p","name":"P","isDefault":true}"#;
        let parsed = parse_profile_json(raw).unwrap();
        let prepared = prepare_for_save(&parsed, "P").unwrap();
        assert!(!prepared.profile.is_default);
        assert_ne!(prepared.profile.id, "p");

        let raw = r#"{"version":4,"id":"default","name":"P","isDefault":false}"#;
        let parsed = parse_profile_json(raw).unwrap();
        let prepared = prepare_for_save(&parsed, "P").unwrap();
        assert!(!prepared.profile.is_default);
        assert_ne!(prepared.profile.id, "default");
    }

    #[test]
    fn normalizes_out_of_sync_macro_order_and_reports_it() {
        let raw = r#"{
            "version":4,"id":"p","name":"P","isDefault":false,
            "macroOrder":["m2","missing","m2"],
            "macros":[
                {"id":"m1","profileId":"p","name":"M1","macroType":"once","actions":[]},
                {"id":"m2","profileId":"p","name":"M2","macroType":"once","actions":[]}
            ],
            "bindings":[]
        }"#;
        let parsed = parse_profile_json(raw).unwrap();
        assert_eq!(parsed.macro_order, vec!["m2", "m1"]);
        assert_eq!(parsed.normalized, vec!["macroOrderAdjusted"]);
        assert_eq!(parsed.macros[0].id, "m2");
    }

    #[test]
    fn exposes_sensitive_actions_in_the_preview() {
        let parsed = parse_profile_json(&valid_file()).unwrap();
        let preview = preview("token".into(), &parsed);
        assert_eq!(preview.macro_count, 2);
        assert_eq!(preview.binding_count, 2);
        assert_eq!(preview.launches.len(), 1);
        assert_eq!(preview.launches[0].macro_name, "Abrir jogo");
        assert!(!preview.launches[0].exists);
        assert!(preview
            .system_actions
            .iter()
            .any(|item| item.action == SystemAction::Screenshot));
        assert!(preview
            .system_actions
            .iter()
            .any(|item| item.action == SystemAction::Shutdown));
    }

    #[test]
    fn limits_reported_issues_to_three() {
        let raw = r#"{
            "version":4,"id":"p","name":"P","isDefault":false,
            "macros":[
                {"id":"m","profileId":"p","name":"M","macroType":"once","actions":[{"kind":"key","id":"NotAKey","label":"x","down":true},{"kind":"key","id":"Other","label":"x","down":true},{"kind":"key","id":"Third","label":"x","down":true},{"kind":"key","id":"Fourth","label":"x","down":true}]}
            ],
            "bindings":[]
        }"#;
        let issues = parse_profile_json(raw).unwrap_err();
        assert_eq!(issues.len(), 3);
    }

    #[test]
    fn profile_name_must_fit_the_existing_limit() {
        let parsed = parse_profile_json(&valid_file()).unwrap();
        let long_name = "a".repeat(MAX_PROFILE_NAME_CHARS + 1);
        assert_eq!(
            prepare_for_save(&parsed, &long_name).unwrap_err()[0].code,
            "import.profileNameTooLong"
        );
    }

    #[test]
    fn accepts_name_equal_to_an_existing_profile() {
        // Duplicate display names are allowed by the application and warned
        // about by the frontend before confirmation.
        let parsed = parse_profile_json(&valid_file()).unwrap();
        let prepared = prepare_for_save(&parsed, "Jogos").unwrap();
        assert_eq!(prepared.profile.name, "Jogos");
    }

    #[test]
    fn source_id_equal_to_an_existing_profile_still_gets_a_new_id() {
        let raw = valid_file().replace("\"perfil-antigo\"", "\"p1\"");
        let parsed = parse_profile_json(&raw).unwrap();
        let prepared = prepare_for_save(&parsed, "Jogos").unwrap();
        assert_ne!(prepared.profile.id, "p1");
        assert_ne!(prepared.profile.id, "default");
    }

    #[test]
    fn imported_programs_are_validated_and_kept_in_prepared_profile() {
        let raw = valid_file().replace(
            "\"macroOrder\"",
            "\"programs\": [\"C:\\\\Games\\\\game.exe\", \"\", \"C:\\\\Other\\\\x.exe\"],\n                \"macroOrder\"",
        );
        let parsed = parse_profile_json(&raw).unwrap();
        assert_eq!(
            parsed.profile.programs,
            vec![r"C:\Games\game.exe".to_string(), r"C:\Other\x.exe".to_string()]
        );
        let prepared = prepare_for_save(&parsed, "Jogos").unwrap();
        assert_eq!(prepared.profile.programs, parsed.profile.programs);

        let bad_type = valid_file().replace(
            "\"macroOrder\"",
            "\"programs\": \"C:\\\\Games\\\\game.exe\",\n                \"macroOrder\"",
        );
        assert!(parse_profile_json(&bad_type).is_err());
        let bad_item = valid_file().replace(
            "\"macroOrder\"",
            "\"programs\": [42],\n                \"macroOrder\"",
        );
        assert!(parse_profile_json(&bad_item).is_err());
    }
}
