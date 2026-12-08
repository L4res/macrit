use serde::{Deserialize, Serialize};

pub const DEFAULT_PROFILE_ID: &str = "default";
pub const APP_DATA_VERSION: u32 = 3;
pub const DEFAULT_KEYBOARD_SIZE: &str = "100";
pub const DEFAULT_KEYBOARD_LAYOUT: &str = "abnt2";

pub fn normalize_keyboard_size(value: &str) -> String {
    match value {
        "100" | "80" | "60" => value.to_string(),
        _ => DEFAULT_KEYBOARD_SIZE.to_string(),
    }
}

pub fn normalize_keyboard_layout(value: &str) -> String {
    match value {
        "abnt2" | "usQwerty" | "latinAmericanQwerty" => value.to_string(),
        _ => DEFAULT_KEYBOARD_LAYOUT.to_string(),
    }
}

fn default_keyboard_size() -> String {
    DEFAULT_KEYBOARD_SIZE.to_string()
}

fn default_keyboard_layout() -> String {
    DEFAULT_KEYBOARD_LAYOUT.to_string()
}

fn default_language() -> String {
    "pt-BR".to_string()
}

pub fn normalize_language(value: &str) -> String {
    match value {
        "pt-BR" | "es" | "en" => value.to_string(),
        _ => default_language(),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Device {
    Keyboard,
    Mouse,
}

impl Device {
    pub fn as_str(&self) -> &'static str {
        match self {
            Device::Keyboard => "keyboard",
            Device::Mouse => "mouse",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum MacroType {
    Once,
    WhilePressed,
    Toggle,
    AutoClick,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SystemAction {
    Lock,
    Shutdown,
    Restart,
    Suspend,
    TaskManager,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    Key {
        id: String,
        label: String,
        down: bool,
    },
    Mouse {
        button: String,
        label: String,
        down: bool,
    },
    Delay {
        ms: u64,
    },
    Launch {
        path: String,
    },
    System {
        action: SystemAction,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    #[serde(default = "default_keyboard_size")]
    pub keyboard_size: String,
    #[serde(default = "default_keyboard_layout")]
    pub keyboard_layout: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Macro {
    pub id: String,
    pub profile_id: String,
    pub name: String,
    pub macro_type: MacroType,
    pub actions: Vec<Action>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Binding {
    pub profile_id: String,
    pub device: Device,
    pub button_id: String,
    #[serde(default)]
    pub macro_id: Option<String>,
    #[serde(default)]
    pub disabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppData {
    pub version: u32,
    pub profiles: Vec<Profile>,
    pub active_profile_id: String,
    pub macros: Vec<Macro>,
    pub bindings: Vec<Binding>,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default)]
    pub close_to_tray: bool,
    #[serde(default)]
    pub start_with_windows: bool,
    #[serde(default)]
    pub tray_notice_shown: bool,
}

impl Default for AppData {
    fn default() -> Self {
        Self {
            version: APP_DATA_VERSION,
            profiles: vec![Profile {
                id: DEFAULT_PROFILE_ID.to_string(),
                name: "Default".to_string(),
                is_default: true,
                keyboard_size: default_keyboard_size(),
                keyboard_layout: default_keyboard_layout(),
            }],
            active_profile_id: DEFAULT_PROFILE_ID.to_string(),
            macros: Vec::new(),
            bindings: Vec::new(),
            language: default_language(),
            close_to_tray: false,
            start_with_windows: false,
            tray_notice_shown: false,
        }
    }
}

impl AppData {
    /// Removes a profile and everything that belongs to it. Returns whether the
    /// removed profile was the active one. The default profile is protected at
    /// this level so every caller is blocked, not only the UI.
    pub fn delete_profile(&mut self, profile_id: &str) -> Result<bool, String> {
        let Some(index) = self.profiles.iter().position(|p| p.id == profile_id) else {
            return Err("Perfil não encontrado.".into());
        };
        if self.profiles[index].is_default || self.profiles[index].id == DEFAULT_PROFILE_ID {
            return Err("O perfil padrão não pode ser apagado.".into());
        }
        let default_id = self
            .profiles
            .iter()
            .find(|p| p.is_default)
            .map(|p| p.id.clone())
            .unwrap_or_else(|| DEFAULT_PROFILE_ID.to_string());
        let was_active = self.active_profile_id == profile_id;
        self.profiles.remove(index);
        self.macros.retain(|m| m.profile_id != profile_id);
        self.bindings.retain(|b| b.profile_id != profile_id);
        if was_active {
            self.active_profile_id = default_id;
        }
        Ok(was_active)
    }

    pub fn normalize(&mut self) {
        if self.version < APP_DATA_VERSION {
            self.version = APP_DATA_VERSION;
        }
        self.language = normalize_language(&self.language);
        if !self.profiles.iter().any(|p| p.is_default) {
            self.profiles.insert(
                0,
                Profile {
                    id: DEFAULT_PROFILE_ID.to_string(),
                    name: "Default".to_string(),
                    is_default: true,
                    keyboard_size: default_keyboard_size(),
                    keyboard_layout: default_keyboard_layout(),
                },
            );
        }
        for profile in &mut self.profiles {
            profile.keyboard_size = normalize_keyboard_size(&profile.keyboard_size);
            profile.keyboard_layout = normalize_keyboard_layout(&profile.keyboard_layout);
        }
        if !self.profiles.iter().any(|p| p.id == self.active_profile_id) {
            self.active_profile_id = DEFAULT_PROFILE_ID.to_string();
        }
        let profile_ids: Vec<String> = self.profiles.iter().map(|p| p.id.clone()).collect();
        self.macros.retain(|m| profile_ids.contains(&m.profile_id));
        let macro_ids: Vec<String> = self.macros.iter().map(|m| m.id.clone()).collect();
        self.bindings.retain(|b| {
            !(b.device == Device::Mouse && b.button_id == "M1")
                && profile_ids.contains(&b.profile_id)
                && b.macro_id
                    .as_ref()
                    .map(|id| macro_ids.contains(id))
                    .unwrap_or(true)
        });
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicState {
    pub profiles: Vec<Profile>,
    pub active_profile_id: String,
    pub macros: Vec<Macro>,
    pub bindings: Vec<Binding>,
    pub engine_paused: bool,
    pub recording: bool,
    pub language: String,
    pub close_to_tray: bool,
    pub start_with_windows: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingStatus {
    pub active: bool,
    pub count: usize,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_keyboard_options() {
        assert_eq!(normalize_keyboard_size("80"), "80");
        assert_eq!(normalize_keyboard_size("invalid"), "100");
        assert_eq!(normalize_keyboard_layout("usQwerty"), "usQwerty");
        assert_eq!(normalize_keyboard_layout("invalid"), "abnt2");
    }

    fn sample_data_with_extra_profile() -> AppData {
        let mut data = AppData::default();
        data.profiles.push(Profile {
            id: "p1".into(),
            name: "Game".into(),
            is_default: false,
            keyboard_size: "80".into(),
            keyboard_layout: "usQwerty".into(),
        });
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
    fn default_profile_cannot_be_deleted() {
        let mut data = sample_data_with_extra_profile();
        assert!(data.delete_profile(DEFAULT_PROFILE_ID).is_err());
        assert!(data
            .profiles
            .iter()
            .any(|p| p.id == DEFAULT_PROFILE_ID && p.is_default));
        assert_eq!(data.active_profile_id, DEFAULT_PROFILE_ID);
    }

    #[test]
    fn deleting_inactive_profile_keeps_current_profile() {
        let mut data = sample_data_with_extra_profile();
        let was_active = data.delete_profile("p1").unwrap();
        assert!(!was_active);
        assert!(!data.profiles.iter().any(|p| p.id == "p1"));
        assert!(data.macros.is_empty());
        assert!(data.bindings.is_empty());
        assert_eq!(data.active_profile_id, DEFAULT_PROFILE_ID);
    }

    #[test]
    fn deleting_active_profile_switches_to_default() {
        let mut data = sample_data_with_extra_profile();
        data.active_profile_id = "p1".into();
        let was_active = data.delete_profile("p1").unwrap();
        assert!(was_active);
        assert_eq!(data.active_profile_id, DEFAULT_PROFILE_ID);
        assert!(data.macros.is_empty());
        assert!(data.bindings.is_empty());
    }

    #[test]
    fn deleting_unknown_profile_fails() {
        let mut data = AppData::default();
        assert!(data.delete_profile("missing").is_err());
    }

    #[test]
    fn migrates_profiles_without_keyboard_fields() {
        let raw = r#"{
            "version": 1,
            "profiles": [{"id":"default","name":"Default","isDefault":true}],
            "activeProfileId": "default",
            "macros": [],
            "bindings": []
        }"#;
        let mut data: AppData = serde_json::from_str(raw).unwrap();
        data.normalize();
        assert_eq!(data.version, APP_DATA_VERSION);
        assert_eq!(data.profiles[0].keyboard_size, "100");
        assert_eq!(data.profiles[0].keyboard_layout, "abnt2");
        assert_eq!(data.language, "pt-BR");
        assert!(!data.close_to_tray);
        assert!(!data.start_with_windows);
        assert!(!data.tray_notice_shown);
    }

    #[test]
    fn normalizes_ui_language() {
        assert_eq!(normalize_language("en"), "en");
        assert_eq!(normalize_language("es"), "es");
        assert_eq!(normalize_language("fr"), "pt-BR");
    }

    #[test]
    fn migrates_device_macros_into_a_single_list_without_losing_bindings() {
        let raw = r#"{
            "version": 2,
            "profiles": [{"id":"default","name":"Default","isDefault":true,"keyboardSize":"100","keyboardLayout":"abnt2"}],
            "activeProfileId": "default",
            "macros": [
                {"id":"k1","profileId":"default","device":"keyboard","name":"Igual","macroType":"once","actions":[]},
                {"id":"m1","profileId":"default","device":"mouse","name":"Igual","macroType":"toggle","actions":[]}
            ],
            "bindings": [
                {"profileId":"default","device":"keyboard","buttonId":"F1","macroId":"k1","disabled":false},
                {"profileId":"default","device":"mouse","buttonId":"M4","macroId":"m1","disabled":false}
            ]
        }"#;
        let mut data: AppData = serde_json::from_str(raw).unwrap();
        data.normalize();
        assert_eq!(data.version, APP_DATA_VERSION);
        assert_eq!(data.macros.len(), 2);
        assert_eq!(data.macros[0].name, "Igual");
        assert_eq!(data.macros[1].name, "Igual");
        assert_eq!(data.bindings.len(), 2);
        assert!(data
            .bindings
            .iter()
            .any(|b| b.macro_id.as_deref() == Some("k1")));
        assert!(data
            .bindings
            .iter()
            .any(|b| b.macro_id.as_deref() == Some("m1")));
    }
}
