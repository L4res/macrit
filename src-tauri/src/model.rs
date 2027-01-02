use crate::keys;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub const DEFAULT_PROFILE_ID: &str = "default";
/// Internal aggregate version kept in memory. The on-disk formats have their
/// own versions (`SETTINGS_FILE_VERSION` and `PROFILE_FILE_VERSION`).
pub const APP_DATA_VERSION: u32 = 4;
pub const SETTINGS_FILE_VERSION: u32 = 1;
/// Version 2 adds the `scroll` macro step. Version 3 adds the persisted
/// `macroOrder` list. Version 4 adds the `screenshot` system action. Version 5
/// adds the optional `unit` on finite delays and the `delayInfinite` step.
/// Older files stay readable because all changes are additive and no existing
/// shape changed.
pub const PROFILE_FILE_VERSION: u32 = 5;
pub const DEFAULT_KEYBOARD_SIZE: &str = "100";
pub const DEFAULT_KEYBOARD_LAYOUT: &str = "abnt2";
/// Volume padrão da notificação sonora de pausa/retomada.
pub const DEFAULT_SOUND_VOLUME: u8 = 50;

/// Delay limits shared by the editor, the backend save commands and profile
/// import. The canonical stored value is always milliseconds (24 hours max).
pub const MIN_DELAY_MS: u64 = 1;
pub const MAX_DELAY_MS: u64 = 86_400_000;
/// Value used whenever an infinite delay is invalid for the macro type.
pub const NORMALIZED_INFINITE_DELAY_MS: u64 = 50;

pub fn is_valid_delay_ms(ms: u64) -> bool {
    (MIN_DELAY_MS..=MAX_DELAY_MS).contains(&ms)
}

/// The profile ID is stored inside the JSON and referenced by the index. It
/// no longer names the file, but it is still kept in a conservative format so
/// old files and hand-edited data remain unambiguous.
pub fn is_valid_profile_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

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

/// Display name of the single profile created on a fresh installation and name
/// used once when migrating the old built-in Default profile.
pub fn default_profile_name(language: &str) -> &'static str {
    match language {
        "es" => "Predeterminado",
        "en" => "Default",
        _ => "Padrão",
    }
}

/// Global Pause/Resume shortcut. `key` is a button id in the same space used
/// by profile bindings (keyboard physical id or `M1`..`M5`). Modifiers are
/// logical (left/right equivalent).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PauseShortcut {
    #[serde(default)]
    pub ctrl: bool,
    #[serde(default)]
    pub alt: bool,
    #[serde(default)]
    pub shift: bool,
    #[serde(default)]
    pub key: String,
}

impl PauseShortcut {
    pub fn has_modifiers(&self) -> bool {
        self.ctrl || self.alt || self.shift
    }
}

pub fn default_pause_shortcut() -> PauseShortcut {
    PauseShortcut {
        ctrl: true,
        alt: false,
        shift: true,
        key: "KeyM".to_string(),
    }
}

pub fn default_recording_shortcut() -> PauseShortcut {
    PauseShortcut {
        ctrl: true,
        alt: false,
        shift: true,
        key: "KeyG".to_string(),
    }
}

/// Alternate recording shortcut used only when a manually edited file made the
/// pause shortcut equal to the recording default. The two must never collide.
pub fn alternate_recording_shortcut() -> PauseShortcut {
    PauseShortcut {
        ctrl: true,
        alt: false,
        shift: true,
        key: "KeyR".to_string(),
    }
}

pub fn deserialize_optional_pause_shortcut<'de, D>(
    deserializer: D,
) -> Result<Option<PauseShortcut>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    // A malformed `pauseShortcut` must not invalidate the whole settings index:
    // it simply falls back to the default, like an absent field.
    let value = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(value.and_then(|value| serde_json::from_value::<PauseShortcut>(value).ok()))
}

fn default_sound_volume() -> u8 {
    DEFAULT_SOUND_VOLUME
}

fn default_auto_switch_profiles() -> bool {
    true
}

/// `soundVolume` accepted range is 0..=100; anything else falls back to the
/// default instead of corrupting the settings index.
pub fn normalize_sound_volume(value: i64) -> u8 {
    if (0..=100).contains(&value) {
        value as u8
    } else {
        DEFAULT_SOUND_VOLUME
    }
}

/// `soundLastVolume` is the value restored when unmuting: 1..=100.
pub fn normalize_sound_last_volume(value: i64) -> u8 {
    if (1..=100).contains(&value) {
        value as u8
    } else {
        DEFAULT_SOUND_VOLUME
    }
}

pub fn deserialize_optional_sound_volume<'de, D>(deserializer: D) -> Result<Option<u8>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(value
        .and_then(|value| value.as_i64())
        .map(normalize_sound_volume))
}

pub fn deserialize_optional_sound_last_volume<'de, D>(
    deserializer: D,
) -> Result<Option<u8>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(value
        .and_then(|value| value.as_i64())
        .map(normalize_sound_last_volume))
}

fn is_shortcut_modifier_key(key: &str) -> bool {
    matches!(
        key,
        "ControlLeft"
            | "ControlRight"
            | "ShiftLeft"
            | "ShiftRight"
            | "AltLeft"
            | "AltRight"
            | "MetaLeft"
            | "MetaRight"
    )
}

fn is_printable_shortcut_key(key: &str) -> bool {
    if key.starts_with("Key") || key.starts_with("Digit") || key.starts_with("Numpad") {
        return true;
    }
    matches!(
        key,
        "Space"
            | "Backquote"
            | "Minus"
            | "Equal"
            | "BracketLeft"
            | "BracketRight"
            | "Backslash"
            | "Semicolon"
            | "Quote"
            | "Comma"
            | "Period"
            | "Slash"
            | "IntlBackslash"
            | "IntlRo"
    )
}

fn is_system_warning_combo(shortcut: &PauseShortcut) -> bool {
    let key = shortcut.key.as_str();
    if shortcut.ctrl && !shortcut.alt && !shortcut.shift {
        return matches!(key, "KeyC" | "KeyV" | "KeyX" | "KeyZ" | "KeyA");
    }
    if shortcut.alt && !shortcut.ctrl && !shortcut.shift {
        return matches!(key, "F4" | "Tab" | "Escape");
    }
    if shortcut.ctrl && shortcut.shift && !shortcut.alt && key == "Escape" {
        return true;
    }
    false
}

pub fn validate_pause_shortcut(shortcut: &PauseShortcut) -> Result<(), &'static str> {
    let has_modifiers = shortcut.has_modifiers();
    // The Win key is always rejected, as a key or as a modifier. Check it
    // before the generic modifier-only rule so the message is precise.
    if matches!(shortcut.key.as_str(), "MetaLeft" | "MetaRight") {
        return Err("pauseShortcut.errorForbiddenWin");
    }
    if shortcut.key.is_empty() || is_shortcut_modifier_key(&shortcut.key) {
        return Err("pauseShortcut.errorModifierOnly");
    }
    match shortcut.key.as_str() {
        "Enter" | "NumpadEnter" => return Err("pauseShortcut.errorForbiddenEnter"),
        "Escape" if !has_modifiers => return Err("pauseShortcut.errorForbiddenEsc"),
        "M1" => return Err("pauseShortcut.errorForbiddenM1"),
        "F9" => return Err("pauseShortcut.errorForbiddenF9"),
        "M2" if !has_modifiers => return Err("pauseShortcut.errorM2NeedsModifier"),
        _ => {}
    }
    if keys::is_mouse_button(&shortcut.key) {
        return Ok(());
    }
    if !keys::is_known_keyboard_id(&shortcut.key) {
        return Err("pauseShortcut.errorUnknownKey");
    }
    Ok(())
}

pub fn validate_recording_shortcut(
    shortcut: &PauseShortcut,
    pause: &PauseShortcut,
) -> Result<(), &'static str> {
    validate_pause_shortcut(shortcut).map_err(|code| match code {
        "pauseShortcut.errorModifierOnly" => "recordingShortcut.errorModifierOnly",
        "pauseShortcut.errorForbiddenEnter" => "recordingShortcut.errorForbiddenEnter",
        "pauseShortcut.errorForbiddenWin" => "recordingShortcut.errorForbiddenWin",
        "pauseShortcut.errorForbiddenEsc" => "recordingShortcut.errorForbiddenEsc",
        "pauseShortcut.errorForbiddenM1" => "recordingShortcut.errorForbiddenM1",
        "pauseShortcut.errorForbiddenF9" => "recordingShortcut.errorForbiddenF9",
        "pauseShortcut.errorM2NeedsModifier" => "recordingShortcut.errorM2NeedsModifier",
        "pauseShortcut.errorUnknownKey" => "recordingShortcut.errorUnknownKey",
        other => other,
    })?;
    if shortcut == pause {
        return Err("recordingShortcut.errorSameAsPause");
    }
    Ok(())
}

pub fn validate_pause_shortcut_against_recording(
    shortcut: &PauseShortcut,
    recording: &PauseShortcut,
) -> Result<(), &'static str> {
    validate_pause_shortcut(shortcut)?;
    if shortcut == recording {
        return Err("pauseShortcut.errorSameAsRecording");
    }
    Ok(())
}

pub fn pause_shortcut_warnings(shortcut: &PauseShortcut) -> Vec<&'static str> {
    let mut warnings = Vec::new();
    if !shortcut.has_modifiers() && is_printable_shortcut_key(&shortcut.key) {
        warnings.push("pauseShortcut.warningPrintable");
    }
    if is_system_warning_combo(shortcut) {
        warnings.push("pauseShortcut.warningSystemCombo");
    }
    warnings
}

pub fn recording_shortcut_warnings(shortcut: &PauseShortcut) -> Vec<&'static str> {
    let mut warnings = Vec::new();
    if !shortcut.has_modifiers() && is_printable_shortcut_key(&shortcut.key) {
        warnings.push("recordingShortcut.warningPrintable");
    }
    if is_system_warning_combo(shortcut) {
        warnings.push("recordingShortcut.warningSystemCombo");
    }
    warnings
}

pub fn shortcut_device(key: &str) -> Device {
    if keys::is_mouse_button(key) {
        Device::Mouse
    } else {
        Device::Keyboard
    }
}

pub fn pause_shortcut_blocks_binding(
    shortcut: &PauseShortcut,
    device: &Device,
    button_id: &str,
) -> bool {
    shortcut_device(&shortcut.key) == *device && shortcut.key == button_id
}

/// O Fn é tratado pelo próprio teclado e a Win direita não recebe vínculos
/// novos; vínculos antigos de MetaRight continuam carregados e executáveis.
pub fn keyboard_binding_forbidden(button_id: &str) -> bool {
    matches!(button_id, "Fn" | "MetaRight")
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PauseShortcutConflict {
    pub profile_name: String,
    pub macro_name: String,
}

pub fn pause_shortcut_conflicts(
    data: &AppData,
    shortcut: &PauseShortcut,
) -> Vec<PauseShortcutConflict> {
    let device = shortcut_device(&shortcut.key);
    let mut conflicts = Vec::new();
    for binding in &data.bindings {
        if binding.disabled
            || binding.device != device
            || binding.button_id != shortcut.key
        {
            continue;
        }
        let Some(macro_id) = binding.macro_id.as_deref() else {
            continue;
        };
        let Some(mac) = data.macros.iter().find(|m| m.id == macro_id) else {
            continue;
        };
        let profile_name = data
            .profiles
            .iter()
            .find(|p| p.id == binding.profile_id)
            .map(|p| p.name.clone())
            .unwrap_or_else(|| binding.profile_id.clone());
        conflicts.push(PauseShortcutConflict {
            profile_name,
            macro_name: mac.name.clone(),
        });
    }
    conflicts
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
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SystemAction {
    Lock,
    Shutdown,
    Restart,
    Suspend,
    TaskManager,
    Screenshot,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ScrollDirection {
    Up,
    Down,
}

/// Display unit chosen by the user for a finite delay. The stored duration is
/// still `ms`; the unit is only presentation. Missing units in legacy files
/// default to milliseconds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DelayUnit {
    #[default]
    Ms,
    S,
    Min,
}

impl DelayUnit {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "ms" => Some(DelayUnit::Ms),
            "s" => Some(DelayUnit::S),
            "min" => Some(DelayUnit::Min),
            _ => None,
        }
    }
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
        #[serde(default)]
        unit: DelayUnit,
    },
    /// Waits until the macro is stopped. Only valid in Toggle macros; every
    /// other macro type must normalize it to a finite 50 ms delay.
    DelayInfinite,
    Launch {
        path: String,
    },
    System {
        action: SystemAction,
    },
    /// One complete mouse-wheel gesture. Unlike keys and buttons there is no
    /// down/up pair, so a single step holds the direction and click count.
    Scroll {
        direction: ScrollDirection,
        clicks: u32,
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
    /// Executable paths linked to this profile. Optional so old profile files
    /// keep opening unchanged; a program belongs to at most one profile.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub programs: Vec<String>,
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
    #[serde(default = "default_auto_switch_profiles")]
    pub auto_switch_profiles: bool,
    #[serde(default)]
    pub tray_notice_shown: bool,
    #[serde(default = "default_pause_shortcut")]
    pub pause_shortcut: PauseShortcut,
    #[serde(default = "default_recording_shortcut")]
    pub recording_shortcut: PauseShortcut,
    #[serde(default = "default_sound_volume")]
    pub sound_volume: u8,
    #[serde(default = "default_sound_volume")]
    pub sound_last_volume: u8,
    #[serde(default = "default_sound_volume")]
    pub macro_sound_volume: u8,
    #[serde(default = "default_sound_volume")]
    pub macro_sound_last_volume: u8,
    #[serde(default = "default_sound_volume")]
    pub profile_sound_volume: u8,
    #[serde(default = "default_sound_volume")]
    pub profile_sound_last_volume: u8,
    #[serde(default = "default_sound_volume")]
    pub recording_sound_volume: u8,
    #[serde(default = "default_sound_volume")]
    pub recording_sound_last_volume: u8,
    /// Last profile chosen by hand (never changed by automatic switching).
    #[serde(default)]
    pub manual_profile_id: String,
}

/// Small index stored in `settings.json`. It deliberately does not duplicate
/// profile names: the display name lives only inside the profile file.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsFile {
    pub version: u32,
    pub active_profile_id: String,
    #[serde(default)]
    pub profile_order: Vec<String>,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default)]
    pub close_to_tray: bool,
    #[serde(default)]
    pub start_with_windows: bool,
    #[serde(default = "default_auto_switch_profiles")]
    pub auto_switch_profiles: bool,
    #[serde(default)]
    pub tray_notice_shown: bool,
    #[serde(
        default,
        deserialize_with = "deserialize_optional_pause_shortcut",
        skip_serializing_if = "Option::is_none"
    )]
    pub pause_shortcut: Option<PauseShortcut>,
    #[serde(
        default,
        deserialize_with = "deserialize_optional_pause_shortcut",
        skip_serializing_if = "Option::is_none"
    )]
    pub recording_shortcut: Option<PauseShortcut>,
    #[serde(
        default,
        deserialize_with = "deserialize_optional_sound_volume",
        skip_serializing_if = "Option::is_none"
    )]
    pub sound_volume: Option<u8>,
    #[serde(
        default,
        deserialize_with = "deserialize_optional_sound_last_volume",
        skip_serializing_if = "Option::is_none"
    )]
    pub sound_last_volume: Option<u8>,
    #[serde(
        default,
        deserialize_with = "deserialize_optional_sound_volume",
        skip_serializing_if = "Option::is_none"
    )]
    pub macro_sound_volume: Option<u8>,
    #[serde(
        default,
        deserialize_with = "deserialize_optional_sound_last_volume",
        skip_serializing_if = "Option::is_none"
    )]
    pub macro_sound_last_volume: Option<u8>,
    #[serde(
        default,
        deserialize_with = "deserialize_optional_sound_volume",
        skip_serializing_if = "Option::is_none"
    )]
    pub profile_sound_volume: Option<u8>,
    #[serde(
        default,
        deserialize_with = "deserialize_optional_sound_last_volume",
        skip_serializing_if = "Option::is_none"
    )]
    pub profile_sound_last_volume: Option<u8>,
    #[serde(
        default,
        deserialize_with = "deserialize_optional_sound_volume",
        skip_serializing_if = "Option::is_none"
    )]
    pub recording_sound_volume: Option<u8>,
    #[serde(
        default,
        deserialize_with = "deserialize_optional_sound_last_volume",
        skip_serializing_if = "Option::is_none"
    )]
    pub recording_sound_last_volume: Option<u8>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub manual_profile_id: String,
}

impl Default for SettingsFile {
    fn default() -> Self {
        Self {
            version: SETTINGS_FILE_VERSION,
            active_profile_id: String::new(),
            profile_order: Vec::new(),
            language: default_language(),
            close_to_tray: false,
            start_with_windows: false,
            auto_switch_profiles: true,
            tray_notice_shown: false,
            pause_shortcut: None,
            recording_shortcut: None,
            sound_volume: None,
            sound_last_volume: None,
            macro_sound_volume: None,
            macro_sound_last_volume: None,
            profile_sound_volume: None,
            profile_sound_last_volume: None,
            recording_sound_volume: None,
            recording_sound_last_volume: None,
            manual_profile_id: String::new(),
        }
    }
}

/// One file per profile, normally named after the display name. The `id` inside
/// the file identifies the profile; the file name is only a friendly label.
/// Macros and bindings are flattened with the profile fields for readability.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileFile {
    pub version: u32,
    #[serde(flatten)]
    pub profile: Profile,
    #[serde(default)]
    pub macros: Vec<Macro>,
    /// IDs in the display order. Empty/legacy files fall back to the order of
    /// the `macros` array, so old profiles open exactly as before.
    #[serde(default)]
    pub macro_order: Vec<String>,
    #[serde(default)]
    pub bindings: Vec<Binding>,
}

/// Non-fatal problem found while opening the data folder. The frontend turns
/// the code into a translated message and the optional name into context.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StartupWarning {
    pub code: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

impl StartupWarning {
    pub fn new(code: &str) -> Self {
        Self {
            code: code.to_string(),
            name: None,
        }
    }

    pub fn with_name(code: &str, name: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            name: Some(name.into()),
        }
    }
}

impl AppData {
    /// Fresh installation data: one ordinary profile, named in the current
    /// interface language, and nothing else.
    pub fn fresh(language: &str) -> Self {
        let language = normalize_language(language);
        Self {
            version: APP_DATA_VERSION,
            profiles: vec![Profile {
                id: DEFAULT_PROFILE_ID.to_string(),
                name: default_profile_name(&language).to_string(),
                is_default: false,
                keyboard_size: default_keyboard_size(),
                keyboard_layout: default_keyboard_layout(),
                programs: Vec::new(),
            }],
            active_profile_id: DEFAULT_PROFILE_ID.to_string(),
            macros: Vec::new(),
            bindings: Vec::new(),
            language,
            close_to_tray: false,
            start_with_windows: false,
            auto_switch_profiles: true,
            tray_notice_shown: false,
            pause_shortcut: default_pause_shortcut(),
            recording_shortcut: default_recording_shortcut(),
            sound_volume: DEFAULT_SOUND_VOLUME,
            sound_last_volume: DEFAULT_SOUND_VOLUME,
            macro_sound_volume: DEFAULT_SOUND_VOLUME,
            macro_sound_last_volume: DEFAULT_SOUND_VOLUME,
            profile_sound_volume: DEFAULT_SOUND_VOLUME,
            profile_sound_last_volume: DEFAULT_SOUND_VOLUME,
            recording_sound_volume: DEFAULT_SOUND_VOLUME,
            recording_sound_last_volume: DEFAULT_SOUND_VOLUME,
            manual_profile_id: String::new(),
        }
    }
}

impl Default for AppData {
    fn default() -> Self {
        Self::fresh("pt-BR")
    }
}

/// Data invariant: an infinite delay only exists in Toggle macros. Every path
/// that loads, imports, edits or saves a macro must go through this function
/// (directly or through `AppData::normalize`). Converts invalid infinite delays
/// to a regular 50 ms delay and returns how many were converted.
pub fn normalize_actions_for_type(macro_type: &MacroType, actions: &mut [Action]) -> usize {
    if *macro_type == MacroType::Toggle {
        return 0;
    }
    let mut converted = 0;
    for action in actions {
        if matches!(action, Action::DelayInfinite) {
            *action = Action::Delay {
                ms: NORMALIZED_INFINITE_DELAY_MS,
                unit: DelayUnit::Ms,
            };
            converted += 1;
        }
    }
    converted
}

/// Shared validation for saving macros. Returns an i18n key understood by the
/// frontend so the message follows the selected language.
pub fn validate_actions_for_type(
    macro_type: &MacroType,
    actions: &[Action],
) -> Result<(), &'static str> {
    for action in actions {
        match action {
            Action::Delay { ms, .. } => {
                if !is_valid_delay_ms(*ms) {
                    return Err("editor.delayOutOfRange");
                }
            }
            Action::DelayInfinite => {
                if *macro_type != MacroType::Toggle {
                    return Err("editor.infiniteOnlyToggle");
                }
            }
            _ => {}
        }
    }
    Ok(())
}

impl AppData {
    /// Removes a profile and everything that belongs to it. Returns whether the
    /// removed profile was the active one. Any profile can be deleted; when the
    /// active one goes away another existing profile becomes active, or no
    /// profile stays active when the list becomes empty.
    pub fn delete_profile(&mut self, profile_id: &str) -> Result<bool, String> {
        let Some(index) = self.profiles.iter().position(|p| p.id == profile_id) else {
            return Err("Perfil não encontrado.".into());
        };
        let was_active = self.active_profile_id == profile_id;
        self.profiles.remove(index);
        if self.manual_profile_id == profile_id {
            self.manual_profile_id.clear();
        }
        self.macros.retain(|m| m.profile_id != profile_id);
        self.bindings.retain(|b| b.profile_id != profile_id);
        if was_active {
            self.active_profile_id = self
                .profiles
                .get(index)
                .or_else(|| self.profiles.first())
                .map(|p| p.id.clone())
                .unwrap_or_default();
        }
        Ok(was_active)
    }

    /// Reorders the profile list. The received list must contain every
    /// existing profile ID exactly once; nothing else is changed.
    pub fn reorder_profiles(&mut self, ordered_ids: &[String]) -> Result<(), String> {
        if ordered_ids.len() != self.profiles.len() {
            return Err("A nova ordem não corresponde aos perfis.".into());
        }
        let mut rank = std::collections::HashMap::new();
        for (index, id) in ordered_ids.iter().enumerate() {
            if rank.contains_key(id) || !self.profiles.iter().any(|profile| &profile.id == id) {
                return Err("A nova ordem não corresponde aos perfis.".into());
            }
            rank.insert(id.clone(), index);
        }
        self.profiles.sort_by_key(|profile| rank[&profile.id]);
        Ok(())
    }

    /// Normalizes the aggregate in memory and returns how many invalid
    /// infinite delays were converted to 50 ms. The caller decides whether the
    /// conversion should be reported to the user.
    pub fn normalize(&mut self) -> usize {
        if self.version < APP_DATA_VERSION {
            self.version = APP_DATA_VERSION;
        }
        self.language = normalize_language(&self.language);
        if validate_pause_shortcut(&self.pause_shortcut).is_err() {
            self.pause_shortcut = default_pause_shortcut();
        }
        if validate_pause_shortcut(&self.recording_shortcut).is_err()
            || self.recording_shortcut == self.pause_shortcut
        {
            let fallback = default_recording_shortcut();
            self.recording_shortcut = if fallback != self.pause_shortcut {
                fallback
            } else {
                alternate_recording_shortcut()
            };
        }

        // IDs are referenced by the index and by profile files, so remap
        // anything unsafe (for example data created by an older build or
        // edited by hand) while keeping macros and bindings attached to the
        // same profile.
        let mut remapped: std::collections::HashMap<String, String> =
            std::collections::HashMap::new();
        for profile in &mut self.profiles {
            if !is_valid_profile_id(&profile.id) {
                let new_id = uuid::Uuid::new_v4().to_string();
                remapped.insert(profile.id.clone(), new_id.clone());
                profile.id = new_id;
            }
        }
        if !remapped.is_empty() {
            for mac in &mut self.macros {
                if let Some(new_id) = remapped.get(&mac.profile_id) {
                    mac.profile_id = new_id.clone();
                }
            }
            for binding in &mut self.bindings {
                if let Some(new_id) = remapped.get(&binding.profile_id) {
                    binding.profile_id = new_id.clone();
                }
            }
        }

        // Duplicate IDs would make two profiles indistinguishable in the index.
        let mut seen_ids = HashSet::new();
        self.profiles.retain(|p| seen_ids.insert(p.id.clone()));

        let language = self.language.clone();
        for profile in &mut self.profiles {
            // Translate the old built-in "Default" name once, using the saved
            // language. The legacy flag is cleared so later language changes
            // never rename the profile again.
            if profile.is_default && profile.name == "Default" {
                profile.name = default_profile_name(&language).to_string();
            }
            profile.is_default = false;
            profile.keyboard_size = normalize_keyboard_size(&profile.keyboard_size);
            profile.keyboard_layout = normalize_keyboard_layout(&profile.keyboard_layout);
            let mut seen_programs = HashSet::new();
            profile.programs.retain_mut(|program| {
                let trimmed = program.trim().to_string();
                if trimmed.is_empty() || !seen_programs.insert(trimmed.to_lowercase()) {
                    return false;
                }
                *program = trimmed;
                true
            });
        }
        if self.profiles.is_empty() {
            self.active_profile_id.clear();
            self.manual_profile_id.clear();
        } else {
            if !self.profiles.iter().any(|p| p.id == self.active_profile_id) {
                self.active_profile_id = self.profiles[0].id.clone();
            }
            if !self.profiles.iter().any(|p| p.id == self.manual_profile_id) {
                self.manual_profile_id.clear();
            }
        }

        let profile_ids: HashSet<String> = self.profiles.iter().map(|p| p.id.clone()).collect();
        self.macros.retain(|m| profile_ids.contains(&m.profile_id));

        // A scroll step always represents at least one wheel click. Files
        // edited by hand must not create an empty scroll step. Infinite delays
        // outside Toggle macros are normalized to a regular 50 ms delay.
        let mut normalized_infinite = 0;
        for mac in &mut self.macros {
            for action in &mut mac.actions {
                if let Action::Scroll { clicks, .. } = action {
                    *clicks = (*clicks).max(1);
                }
            }
            normalized_infinite += normalize_actions_for_type(&mac.macro_type, &mut mac.actions);
        }

        // A binding may only point at a macro that belongs to the same profile.
        let macro_owners: std::collections::HashMap<String, String> = self
            .macros
            .iter()
            .map(|m| (m.id.clone(), m.profile_id.clone()))
            .collect();
        self.bindings.retain(|b| {
            !(b.device == Device::Mouse && b.button_id == "M1")
                && profile_ids.contains(&b.profile_id)
                && b.macro_id
                    .as_ref()
                    .map(|id| macro_owners.get(id) == Some(&b.profile_id))
                    .unwrap_or(true)
        });
        normalized_infinite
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
    pub auto_switch_profiles: bool,
    pub pause_shortcut: PauseShortcut,
    pub recording_shortcut: PauseShortcut,
    pub sound_volume: u8,
    pub sound_last_volume: u8,
    pub macro_sound_volume: u8,
    pub macro_sound_last_volume: u8,
    pub profile_sound_volume: u8,
    pub profile_sound_last_volume: u8,
    pub recording_sound_volume: u8,
    pub recording_sound_last_volume: u8,
    pub manual_profile_id: String,
    #[serde(default)]
    pub warnings: Vec<StartupWarning>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PauseShortcutPressed {
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub win: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PauseShortcutCaptureStatus {
    pub active: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pressed: Option<PauseShortcutPressed>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub candidate: Option<PauseShortcut>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PauseShortcutApplyResult {
    pub saved: bool,
    pub shortcut: PauseShortcut,
    pub warnings: Vec<String>,
    pub conflicts: Vec<PauseShortcutConflict>,
}

/// Result of the last `RegisterHotKey` attempt for the pause/resume shortcut.
/// `error` is an i18n key and `shortcut` is the shortcut that failed, so the
/// frontend can show a translated warning and ask the user to choose another.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PauseHotkeyStatus {
    pub failed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shortcut: Option<PauseShortcut>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingStatus {
    pub active: bool,
    pub count: usize,
    #[serde(default)]
    pub actions: Vec<Action>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delay_serialization_is_backward_compatible() {
        // Legacy files have no `unit`: it defaults to milliseconds.
        let old: Action = serde_json::from_str(r#"{"kind":"delay","ms":1500}"#).unwrap();
        assert!(matches!(
            old,
            Action::Delay {
                ms: 1500,
                unit: DelayUnit::Ms
            }
        ));
        let new: Action =
            serde_json::from_str(r#"{"kind":"delay","ms":1500,"unit":"s"}"#).unwrap();
        match &new {
            Action::Delay { ms, unit } => {
                assert_eq!(*ms, 1500);
                assert_eq!(*unit, DelayUnit::S);
            }
            _ => panic!("expected delay"),
        }
        let serialized = serde_json::to_string(&new).unwrap();
        assert!(serialized.contains(r#""unit":"s""#));

        let infinite: Action = serde_json::from_str(r#"{"kind":"delayInfinite"}"#).unwrap();
        assert!(matches!(infinite, Action::DelayInfinite));
        assert_eq!(
            serde_json::to_string(&infinite).unwrap(),
            r#"{"kind":"delayInfinite"}"#
        );
        assert!(DelayUnit::parse("min") == Some(DelayUnit::Min));
        assert!(DelayUnit::parse("hours").is_none());
    }

    #[test]
    fn normalizes_infinite_delays_only_in_toggle_macros() {
        let mut toggle_actions = vec![Action::DelayInfinite];
        assert_eq!(normalize_actions_for_type(&MacroType::Toggle, &mut toggle_actions), 0);
        assert!(matches!(toggle_actions[0], Action::DelayInfinite));

        for macro_type in [MacroType::Once, MacroType::WhilePressed] {
            let mut actions = vec![
                Action::Delay {
                    ms: 1000,
                    unit: DelayUnit::S,
                },
                Action::DelayInfinite,
                Action::DelayInfinite,
            ];
            assert_eq!(normalize_actions_for_type(&macro_type, &mut actions), 2);
            assert!(matches!(
                actions[1],
                Action::Delay {
                    ms: NORMALIZED_INFINITE_DELAY_MS,
                    unit: DelayUnit::Ms
                }
            ));
            assert!(matches!(
                actions[2],
                Action::Delay {
                    ms: 50,
                    unit: DelayUnit::Ms
                }
            ));
            // Existing finite delays keep their value and unit.
            assert!(matches!(
                actions[0],
                Action::Delay {
                    ms: 1000,
                    unit: DelayUnit::S
                }
            ));
        }
    }

    #[test]
    fn save_validation_rejects_infinite_outside_toggle_and_out_of_range() {
        assert!(validate_actions_for_type(&MacroType::Toggle, &[Action::DelayInfinite]).is_ok());
        assert_eq!(
            validate_actions_for_type(&MacroType::Once, &[Action::DelayInfinite]),
            Err("editor.infiniteOnlyToggle")
        );
        assert_eq!(
            validate_actions_for_type(&MacroType::WhilePressed, &[Action::DelayInfinite]),
            Err("editor.infiniteOnlyToggle")
        );
        assert!(validate_actions_for_type(
            &MacroType::Once,
            &[Action::Delay {
                ms: MAX_DELAY_MS,
                unit: DelayUnit::Min
            }]
        )
        .is_ok());
        assert_eq!(
            validate_actions_for_type(
                &MacroType::Once,
                &[Action::Delay {
                    ms: MAX_DELAY_MS + 1,
                    unit: DelayUnit::Ms
                }]
            ),
            Err("editor.delayOutOfRange")
        );
        assert_eq!(
            validate_actions_for_type(
                &MacroType::Once,
                &[Action::Delay {
                    ms: 0,
                    unit: DelayUnit::Ms
                }]
            ),
            Err("editor.delayOutOfRange")
        );
    }

    #[test]
    fn app_data_normalize_converts_invalid_infinite_and_reports_count() {
        let mut data = sample_data_with_extra_profile();
        data.macros[0].macro_type = MacroType::Once;
        data.macros[0].actions = vec![Action::DelayInfinite, Action::DelayInfinite];
        assert_eq!(data.normalize(), 2);
        assert!(matches!(
            data.macros[0].actions[0],
            Action::Delay {
                ms: 50,
                unit: DelayUnit::Ms
            }
        ));
        // Already normalized: a second pass reports nothing.
        assert_eq!(data.normalize(), 0);
    }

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
            programs: Vec::new(),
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
    fn fresh_profile_is_named_in_each_language() {
        assert_eq!(AppData::fresh("pt-BR").profiles[0].name, "Padrão");
        assert_eq!(AppData::fresh("es").profiles[0].name, "Predeterminado");
        assert_eq!(AppData::fresh("en").profiles[0].name, "Default");
        let data = AppData::fresh("en");
        assert_eq!(data.profiles.len(), 1);
        assert_eq!(data.profiles[0].id, DEFAULT_PROFILE_ID);
        assert!(!data.profiles[0].is_default);
        assert_eq!(data.active_profile_id, DEFAULT_PROFILE_ID);
    }

    #[test]
    fn default_profile_is_ordinary_and_can_be_deleted() {
        let mut data = sample_data_with_extra_profile();
        let was_active = data.delete_profile(DEFAULT_PROFILE_ID).unwrap();
        assert!(was_active);
        assert!(!data.profiles.iter().any(|p| p.id == DEFAULT_PROFILE_ID));
        assert_eq!(data.active_profile_id, "p1");
        assert_eq!(data.macros.len(), 1);
        assert_eq!(data.bindings.len(), 1);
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
    fn deleting_active_profile_switches_to_next_or_clears_when_empty() {
        let mut data = sample_data_with_extra_profile();
        data.active_profile_id = "p1".into();
        let was_active = data.delete_profile("p1").unwrap();
        assert!(was_active);
        assert_eq!(data.active_profile_id, DEFAULT_PROFILE_ID);
        assert!(data.macros.is_empty());
        assert!(data.bindings.is_empty());

        let was_active = data.delete_profile(DEFAULT_PROFILE_ID).unwrap();
        assert!(was_active);
        assert!(data.profiles.is_empty());
        assert_eq!(data.active_profile_id, "");
        assert!(!data.delete_profile(DEFAULT_PROFILE_ID).is_ok());
    }

    #[test]
    fn normalize_translates_old_default_name_once_and_supports_empty_profiles() {
        let mut data = AppData::fresh("es");
        data.profiles[0].name = "Default".into();
        data.profiles[0].is_default = true;
        data.language = "es".into();
        data.normalize();
        assert_eq!(data.profiles[0].name, "Predeterminado");
        assert!(!data.profiles[0].is_default);

        // Later language changes do not rename the profile.
        data.language = "en".into();
        data.normalize();
        assert_eq!(data.profiles[0].name, "Predeterminado");

        // An empty profile list stays empty; nothing is recreated.
        data.profiles.clear();
        data.active_profile_id = DEFAULT_PROFILE_ID.into();
        data.macros.push(Macro {
            id: "orphan".into(),
            profile_id: DEFAULT_PROFILE_ID.into(),
            name: "Orphan".into(),
            macro_type: MacroType::Once,
            actions: Vec::new(),
        });
        data.normalize();
        assert!(data.profiles.is_empty());
        assert_eq!(data.active_profile_id, "");
        assert!(data.macros.is_empty());
    }

    #[test]
    fn deleting_unknown_profile_fails() {
        let mut data = AppData::default();
        assert!(data.delete_profile("missing").is_err());
    }

    #[test]
    fn reorder_profiles_changes_only_profile_order() {
        let mut data = sample_data_with_extra_profile();
        data.profiles.push(Profile {
            id: "p2".into(),
            name: "Work".into(),
            is_default: false,
            keyboard_size: "100".into(),
            keyboard_layout: "abnt2".into(),
            programs: Vec::new(),
        });
        let active = data.active_profile_id.clone();
        let macros = serde_json::to_value(&data.macros).unwrap();
        let bindings = serde_json::to_value(&data.bindings).unwrap();
        data.reorder_profiles(&[
            "p2".to_string(),
            DEFAULT_PROFILE_ID.to_string(),
            "p1".to_string(),
        ])
        .unwrap();
        let ids: Vec<&str> = data.profiles.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, vec!["p2", DEFAULT_PROFILE_ID, "p1"]);
        assert_eq!(data.active_profile_id, active);
        assert_eq!(serde_json::to_value(&data.macros).unwrap(), macros);
        assert_eq!(serde_json::to_value(&data.bindings).unwrap(), bindings);
    }

    #[test]
    fn reorder_profiles_rejects_incomplete_duplicate_or_unknown_ids() {
        let mut data = sample_data_with_extra_profile();
        let before: Vec<String> = data.profiles.iter().map(|p| p.id.clone()).collect();
        assert!(data
            .reorder_profiles(&[DEFAULT_PROFILE_ID.to_string()])
            .is_err());
        assert!(data
            .reorder_profiles(&[
                DEFAULT_PROFILE_ID.to_string(),
                DEFAULT_PROFILE_ID.to_string(),
            ])
            .is_err());
        assert!(data
            .reorder_profiles(&["p1".to_string(), "missing".to_string()])
            .is_err());
        assert!(data
            .reorder_profiles(&[
                DEFAULT_PROFILE_ID.to_string(),
                "p1".to_string(),
                "extra".to_string(),
            ])
            .is_err());
        let after: Vec<String> = data.profiles.iter().map(|p| p.id.clone()).collect();
        assert_eq!(after, before);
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
    fn scroll_action_uses_kind_direction_and_clicks() {
        let action = Action::Scroll {
            direction: ScrollDirection::Down,
            clicks: 3,
        };
        let value = serde_json::to_value(&action).unwrap();
        assert_eq!(
            value,
            serde_json::json!({"kind": "scroll", "direction": "down", "clicks": 3})
        );
        let parsed: Action = serde_json::from_value(value).unwrap();
        assert!(matches!(
            parsed,
            Action::Scroll {
                direction: ScrollDirection::Down,
                clicks: 3
            }
        ));
    }

    #[test]
    fn normalize_raises_scroll_clicks_to_at_least_one() {
        let raw = r#"{
            "version": 1,
            "profiles": [{"id":"default","name":"Default","isDefault":true}],
            "activeProfileId": "default",
            "macros": [{
                "id":"m1","profileId":"default","name":"Scroll","macroType":"once",
                "actions":[{"kind":"scroll","direction":"up","clicks":0}]
            }],
            "bindings": []
        }"#;
        let mut data: AppData = serde_json::from_str(raw).unwrap();
        data.normalize();
        assert!(matches!(
            data.macros[0].actions[0],
            Action::Scroll { clicks: 1, .. }
        ));
    }

    #[test]
    fn legacy_actions_without_scroll_still_deserialize() {
        let raw = r#"[
            {"kind":"key","id":"KeyA","label":"A","down":true},
            {"kind":"delay","ms":50},
            {"kind":"mouse","button":"M1","label":"Clique primário","down":false}
        ]"#;
        let actions: Vec<Action> = serde_json::from_str(raw).unwrap();
        assert_eq!(actions.len(), 3);
        assert!(actions.iter().all(|a| !matches!(a, Action::Scroll { .. })));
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

    #[test]
    fn screenshot_system_action_round_trips() {
        let action = Action::System {
            action: SystemAction::Screenshot,
        };
        let value = serde_json::to_value(&action).unwrap();
        assert_eq!(
            value,
            serde_json::json!({"kind": "system", "action": "screenshot"})
        );
        let parsed: Action = serde_json::from_value(value).unwrap();
        assert!(matches!(
            parsed,
            Action::System {
                action: SystemAction::Screenshot
            }
        ));
    }

    #[test]
    fn version_3_profile_without_screenshot_still_deserializes() {
        let raw = r#"{
            "version": 3,
            "id": "default",
            "name": "Default",
            "isDefault": true,
            "keyboardSize": "100",
            "keyboardLayout": "abnt2",
            "macroOrder": ["m1"],
            "macros": [{
                "id": "m1",
                "profileId": "default",
                "name": "Sistema",
                "macroType": "once",
                "actions": [{"kind": "system", "action": "taskManager"}]
            }],
            "bindings": []
        }"#;
        let file: ProfileFile = serde_json::from_str(raw).unwrap();
        assert_eq!(file.version, 3);
        assert_eq!(file.macros.len(), 1);
        assert!(matches!(
            file.macros[0].actions[0],
            Action::System {
                action: SystemAction::TaskManager
            }
        ));
    }

    fn shortcut(ctrl: bool, alt: bool, shift: bool, key: &str) -> PauseShortcut {
        PauseShortcut {
            ctrl,
            alt,
            shift,
            key: key.to_string(),
        }
    }

    #[test]
    fn pause_shortcut_default_is_ctrl_shift_m() {
        let default = default_pause_shortcut();
        assert_eq!(default, shortcut(true, false, true, "KeyM"));
        assert!(validate_pause_shortcut(&default).is_ok());
        assert!(pause_shortcut_warnings(&default).is_empty());
    }

    #[test]
    fn recording_shortcut_default_validation_and_conflict_with_pause() {
        let default = default_recording_shortcut();
        assert_eq!(default, shortcut(true, false, true, "KeyG"));
        assert!(validate_recording_shortcut(&default, &default_pause_shortcut()).is_ok());
        assert!(recording_shortcut_warnings(&default).is_empty());

        // Same rules as pause, with the recording-specific error codes.
        assert_eq!(
            validate_recording_shortcut(&shortcut(false, false, false, "F9"), &default),
            Err("recordingShortcut.errorForbiddenF9")
        );
        assert_eq!(
            validate_recording_shortcut(&shortcut(false, false, false, "M2"), &default),
            Err("recordingShortcut.errorM2NeedsModifier")
        );
        assert_eq!(
            validate_recording_shortcut(
                &shortcut(true, false, true, "KeyM"),
                &shortcut(true, false, true, "KeyM")
            ),
            Err("recordingShortcut.errorSameAsPause")
        );
        assert_eq!(
            validate_pause_shortcut_against_recording(
                &shortcut(true, false, false, "KeyM"),
                &shortcut(true, false, false, "KeyM")
            ),
            Err("pauseShortcut.errorSameAsRecording")
        );
        assert_eq!(
            recording_shortcut_warnings(&shortcut(false, false, false, "KeyA")),
            vec!["recordingShortcut.warningPrintable"]
        );
        assert_eq!(
            recording_shortcut_warnings(&shortcut(true, false, false, "KeyC")),
            vec!["recordingShortcut.warningSystemCombo"]
        );

        // Fallback: a missing or equal-to-pause value normalizes to the default
        // (or the alternate when pause itself uses it).
        let mut data = AppData::default();
        data.recording_shortcut = shortcut(false, false, false, "M1");
        data.normalize();
        assert_eq!(data.recording_shortcut, default_recording_shortcut());

        let mut data = AppData::default();
        data.pause_shortcut = default_recording_shortcut();
        data.recording_shortcut = default_recording_shortcut();
        data.normalize();
        assert_eq!(data.pause_shortcut, default_recording_shortcut());
        assert_eq!(data.recording_shortcut, alternate_recording_shortcut());
        assert_ne!(data.recording_shortcut, data.pause_shortcut);
    }

    #[test]
    fn pause_shortcut_validation_rules_table() {
        // Forbidden keys, with or without modifiers where the rule says so.
        for (value, code) in [
            (shortcut(false, false, false, "Enter"), "pauseShortcut.errorForbiddenEnter"),
            (shortcut(true, false, false, "Enter"), "pauseShortcut.errorForbiddenEnter"),
            (
                shortcut(false, false, false, "NumpadEnter"),
                "pauseShortcut.errorForbiddenEnter",
            ),
            (
                shortcut(true, false, false, "NumpadEnter"),
                "pauseShortcut.errorForbiddenEnter",
            ),
            (shortcut(false, false, false, "MetaLeft"), "pauseShortcut.errorForbiddenWin"),
            (shortcut(true, false, false, "MetaRight"), "pauseShortcut.errorForbiddenWin"),
            (shortcut(false, false, false, "Escape"), "pauseShortcut.errorForbiddenEsc"),
            (shortcut(false, false, false, "M1"), "pauseShortcut.errorForbiddenM1"),
            (shortcut(true, false, false, "M1"), "pauseShortcut.errorForbiddenM1"),
            (shortcut(false, false, false, "F9"), "pauseShortcut.errorForbiddenF9"),
            (shortcut(true, false, false, "F9"), "pauseShortcut.errorForbiddenF9"),
            (shortcut(false, false, false, "M2"), "pauseShortcut.errorM2NeedsModifier"),
            (shortcut(false, false, false, "ControlLeft"), "pauseShortcut.errorModifierOnly"),
            (shortcut(false, false, false, "ShiftRight"), "pauseShortcut.errorModifierOnly"),
            (shortcut(false, false, false, "AltLeft"), "pauseShortcut.errorModifierOnly"),
            (shortcut(false, false, false, ""), "pauseShortcut.errorModifierOnly"),
            (shortcut(false, false, false, "NotAKey"), "pauseShortcut.errorUnknownKey"),
        ] {
            assert_eq!(validate_pause_shortcut(&value), Err(code), "{value:?}");
        }

        // Modifiers-only values are rejected even when a flag claims a modifier.
        let modifier_with_flag = shortcut(true, false, false, "ControlLeft");
        assert_eq!(
            validate_pause_shortcut(&modifier_with_flag),
            Err("pauseShortcut.errorModifierOnly")
        );

        // Accepted shortcuts: combos, mouse buttons with modifiers, single
        // non-forbidden keys, and Escape when combined with modifiers.
        for value in [
            shortcut(false, false, false, "KeyM"),
            shortcut(false, false, false, "M3"),
            shortcut(false, false, false, "M4"),
            shortcut(false, false, false, "M5"),
            shortcut(true, false, false, "M2"),
            shortcut(false, true, false, "M2"),
            shortcut(true, true, true, "KeyA"),
            shortcut(false, false, true, "Escape"),
            shortcut(true, false, true, "Escape"),
            shortcut(false, true, false, "Tab"),
        ] {
            assert!(
                validate_pause_shortcut(&value).is_ok(),
                "{value:?}: {:?}",
                validate_pause_shortcut(&value)
            );
        }
    }

    #[test]
    fn pause_shortcut_warnings_table() {
        for value in [
            shortcut(true, false, false, "KeyC"),
            shortcut(true, false, false, "KeyV"),
            shortcut(true, false, false, "KeyX"),
            shortcut(true, false, false, "KeyZ"),
            shortcut(true, false, false, "KeyA"),
            shortcut(false, true, false, "F4"),
            shortcut(false, true, false, "Tab"),
            shortcut(false, true, false, "Escape"),
            shortcut(true, false, true, "Escape"),
        ] {
            assert_eq!(
                pause_shortcut_warnings(&value),
                vec!["pauseShortcut.warningSystemCombo"],
                "{value:?}"
            );
        }
        for key in [
            "KeyA", "Digit0", "Numpad5", "NumpadAdd", "NumpadDecimal", "Space", "Slash",
            "Backquote", "IntlRo",
        ] {
            let warning = pause_shortcut_warnings(&shortcut(false, false, false, key));
            assert_eq!(warning, vec!["pauseShortcut.warningPrintable"], "{key}");
        }
        // Ctrl+A warns as a system combo, not as a printable single key.
        assert_eq!(
            pause_shortcut_warnings(&shortcut(true, false, false, "KeyA")),
            vec!["pauseShortcut.warningSystemCombo"]
        );
        // Non-printable single keys and modified keys do not warn.
        assert!(pause_shortcut_warnings(&shortcut(false, false, false, "ArrowUp")).is_empty());
        assert!(pause_shortcut_warnings(&shortcut(true, false, false, "KeyM")).is_empty());
        assert!(pause_shortcut_warnings(&shortcut(false, false, true, "M2")).is_empty());
    }

    #[test]
    fn pause_shortcut_conflicts_cover_all_profiles_and_disabled_bindings() {
        let mut data = AppData::default();
        data.profiles.push(Profile {
            id: "p2".into(),
            name: "Trabalho".into(),
            is_default: false,
            keyboard_size: "100".into(),
            keyboard_layout: "abnt2".into(),
            programs: Vec::new(),
        });
        data.macros.push(Macro {
            id: "m-default".into(),
            profile_id: "default".into(),
            name: "Macro padrão".into(),
            macro_type: MacroType::Once,
            actions: vec![],
        });
        data.macros.push(Macro {
            id: "m-work".into(),
            profile_id: "p2".into(),
            name: "Macro trabalho".into(),
            macro_type: MacroType::Toggle,
            actions: vec![],
        });
        data.bindings.push(Binding {
            profile_id: "default".into(),
            device: Device::Keyboard,
            button_id: "KeyM".into(),
            macro_id: Some("m-default".into()),
            disabled: false,
        });
        data.bindings.push(Binding {
            profile_id: "p2".into(),
            device: Device::Keyboard,
            button_id: "KeyM".into(),
            macro_id: Some("m-work".into()),
            disabled: false,
        });
        data.bindings.push(Binding {
            profile_id: "p2".into(),
            device: Device::Keyboard,
            button_id: "KeyN".into(),
            macro_id: Some("m-work".into()),
            disabled: true,
        });

        let conflicts = pause_shortcut_conflicts(&data, &default_pause_shortcut());
        assert_eq!(
            conflicts,
            vec![
                PauseShortcutConflict {
                    profile_name: "Padrão".into(),
                    macro_name: "Macro padrão".into(),
                },
                PauseShortcutConflict {
                    profile_name: "Trabalho".into(),
                    macro_name: "Macro trabalho".into(),
                },
            ]
        );

        // A different key has no conflict.
        assert!(pause_shortcut_conflicts(&data, &shortcut(true, false, false, "KeyP")).is_empty());
        // Mouse conflicts are matched by device and button.
        assert!(pause_shortcut_conflicts(&data, &shortcut(false, false, false, "M3")).is_empty());

        // Binding is blocked for the same physical button and device only.
        assert!(pause_shortcut_blocks_binding(
            &default_pause_shortcut(),
            &Device::Keyboard,
            "KeyM"
        ));
        assert!(!pause_shortcut_blocks_binding(
            &default_pause_shortcut(),
            &Device::Mouse,
            "KeyM"
        ));
        assert!(!pause_shortcut_blocks_binding(
            &default_pause_shortcut(),
            &Device::Keyboard,
            "KeyN"
        ));
        assert!(pause_shortcut_blocks_binding(
            &shortcut(false, false, false, "M3"),
            &Device::Mouse,
            "M3"
        ));
    }

    #[test]
    fn malformed_pause_shortcut_in_settings_falls_back_to_default() {
        let parsed: SettingsFile =
            serde_json::from_str(r#"{"version":1,"activeProfileId":"default","pauseShortcut":"oops"}"#)
                .unwrap();
        assert!(parsed.pause_shortcut.is_none());

        let parsed: SettingsFile = serde_json::from_str(
            r#"{"version":1,"activeProfileId":"default","pauseShortcut":{"ctrl":true,"key":"KeyP"}}"#,
        )
        .unwrap();
        assert_eq!(
            parsed.pause_shortcut,
            Some(shortcut(true, false, false, "KeyP"))
        );

        let mut data = AppData::default();
        data.pause_shortcut = shortcut(false, false, false, "M1");
        data.normalize();
        assert_eq!(data.pause_shortcut, default_pause_shortcut());
    }

    #[test]
    fn fn_and_new_right_windows_bindings_are_forbidden_but_legacy_meta_right_stays_valid() {
        assert!(keyboard_binding_forbidden("Fn"));
        assert!(keyboard_binding_forbidden("MetaRight"));
        assert!(!keyboard_binding_forbidden("MetaLeft"));
        assert!(!keyboard_binding_forbidden("KeyA"));

        // Um arquivo antigo com vínculo em MetaRight continua desserializando
        // e o ID permanece reconhecido pelo mapeamento de teclas.
        let binding: Binding = serde_json::from_str(
            r#"{"profileId":"default","device":"keyboard","buttonId":"MetaRight","macroId":"m1","disabled":false}"#,
        )
        .unwrap();
        assert_eq!(binding.button_id, "MetaRight");
        assert!(keys::is_known_keyboard_id(&binding.button_id));
        assert_eq!(keys::vk_from_id("MetaRight"), Some(0x5C));
        assert_eq!(keys::id_from_vk(0x5C), "MetaRight");
    }

    #[test]
    fn profile_programs_are_optional_normalized_and_removed_with_the_profile() {
        // Old profile file without the optional field still opens.
        let old: Profile = serde_json::from_str(
            r#"{"id":"p1","name":"Old","isDefault":false,"keyboardSize":"100","keyboardLayout":"abnt2"}"#,
        )
        .unwrap();
        assert!(old.programs.is_empty());

        let mut data = AppData::default();
        data.manual_profile_id = "missing".into();
        data.normalize();
        assert!(data.manual_profile_id.is_empty());

        data.profiles.push(Profile {
            id: "p1".into(),
            name: "Games".into(),
            is_default: false,
            keyboard_size: "100".into(),
            keyboard_layout: "abnt2".into(),
            programs: vec![" C:\\Games\\game.exe ".into(), "".into(), "c:\\games\\GAME.EXE".into()],
        });
        data.manual_profile_id = "p1".into();
        data.normalize();
        assert_eq!(data.manual_profile_id, "p1");
        assert_eq!(data.profiles[1].programs, vec![r"C:\Games\game.exe".to_string()]);

        data.delete_profile("p1").unwrap();
        assert!(data.manual_profile_id.is_empty());
        assert!(data.profiles.iter().all(|profile| profile.id != "p1"));
        assert!(data
            .profiles
            .iter()
            .all(|profile| profile.programs.is_empty()));
    }
}
