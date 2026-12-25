//! Maps between friendly button ids used by the UI and Windows virtual keys.

pub fn vk_from_id(id: &str) -> Option<u16> {
    if let Some(rest) = id.strip_prefix("vk") {
        return rest.parse::<u16>().ok();
    }
    if let Some(rest) = id.strip_prefix('F') {
        if let Ok(n) = rest.parse::<u16>() {
            if (1..=24).contains(&n) {
                return Some(0x6F + n);
            }
        }
        return None;
    }
    if let Some(ch) = id.strip_prefix("Key") {
        let mut chars = ch.chars();
        if let (Some(c), None) = (chars.next(), chars.next()) {
            if c.is_ascii_alphabetic() {
                return Some(c.to_ascii_uppercase() as u16);
            }
        }
        return None;
    }
    if let Some(d) = id.strip_prefix("Digit") {
        if d.len() == 1 {
            if let Some(c) = d.chars().next() {
                if c.is_ascii_digit() {
                    return Some(0x30 + (c as u16 - '0' as u16));
                }
            }
        }
        return None;
    }
    if let Some(n) = id.strip_prefix("Numpad") {
        return match n {
            "0" => Some(0x60),
            "1" => Some(0x61),
            "2" => Some(0x62),
            "3" => Some(0x63),
            "4" => Some(0x64),
            "5" => Some(0x65),
            "6" => Some(0x66),
            "7" => Some(0x67),
            "8" => Some(0x68),
            "9" => Some(0x69),
            "Add" => Some(0x6B),
            "Subtract" => Some(0x6D),
            "Multiply" => Some(0x6A),
            "Divide" => Some(0x6F),
            "Decimal" => Some(0x6E),
            "Enter" => Some(0x0D),
            _ => None,
        };
    }
    let vk = match id {
        "Escape" => 0x1B,
        "Tab" => 0x09,
        "CapsLock" => 0x14,
        "ShiftLeft" => 0xA0,
        "ShiftRight" => 0xA1,
        "ControlLeft" => 0xA2,
        "ControlRight" => 0xA3,
        "AltLeft" => 0xA4,
        "AltRight" => 0xA5,
        "Space" => 0x20,
        "Enter" => 0x0D,
        "Backspace" => 0x08,
        "Delete" => 0x2E,
        "Insert" => 0x2D,
        "Home" => 0x24,
        "End" => 0x23,
        "PageUp" => 0x21,
        "PageDown" => 0x22,
        "ArrowUp" => 0x26,
        "ArrowDown" => 0x28,
        "ArrowLeft" => 0x25,
        "ArrowRight" => 0x27,
        "Backquote" => 0xC0,
        "Minus" => 0xBD,
        "Equal" => 0xBB,
        "BracketLeft" => 0xDB,
        "BracketRight" => 0xDD,
        "Backslash" => 0xDC,
        "Semicolon" => 0xBA,
        "Quote" => 0xDE,
        "Comma" => 0xBC,
        "Period" => 0xBE,
        "Slash" => 0xBF,
        "IntlBackslash" => 0xE2,
        "IntlRo" => 0xC1,
        "PrintScreen" => 0x2C,
        "ScrollLock" => 0x91,
        "Pause" => 0x13,
        "NumLock" => 0x90,
        "MetaLeft" => 0x5B,
        "MetaRight" => 0x5C,
        "ContextMenu" => 0x5D,
        _ => return None,
    };
    Some(vk)
}

/// Identidade física das teclas do bloco numérico a partir do scan code e da
/// flag estendida. O Windows troca o código virtual dessas teclas conforme o
/// NumLock ou o Shift segurado (por exemplo, 5 vira Clear e 7 vira Home), mas
/// o scan code + estendida continuam identificando a mesma tecla física.
/// Retorna `None` para as demais teclas, que continuam usando o código virtual.
pub fn id_from_numpad_scan(scan: u16, extended: bool) -> Option<&'static str> {
    if extended {
        return match scan {
            0x35 => Some("NumpadDivide"),
            0x1C => Some("Enter"),
            _ => None,
        };
    }
    match scan {
        0x52 => Some("Numpad0"),
        0x4F => Some("Numpad1"),
        0x50 => Some("Numpad2"),
        0x51 => Some("Numpad3"),
        0x4B => Some("Numpad4"),
        0x4C => Some("Numpad5"),
        0x4D => Some("Numpad6"),
        0x47 => Some("Numpad7"),
        0x48 => Some("Numpad8"),
        0x49 => Some("Numpad9"),
        0x53 => Some("NumpadDecimal"),
        0x4E => Some("NumpadAdd"),
        0x4A => Some("NumpadSubtract"),
        0x37 => Some("NumpadMultiply"),
        _ => None,
    }
}

pub fn id_from_vk(vk: u16) -> String {
    match vk {
        0x41..=0x5A => format!("Key{}", (b'A' + (vk - 0x41) as u8) as char),
        0x30..=0x39 => format!("Digit{}", (b'0' + (vk - 0x30) as u8) as char),
        0x60..=0x69 => format!("Numpad{}", vk - 0x60),
        0x1B => "Escape".into(),
        0x09 => "Tab".into(),
        0x14 => "CapsLock".into(),
        0xA0 => "ShiftLeft".into(),
        0xA1 => "ShiftRight".into(),
        0xA2 => "ControlLeft".into(),
        0xA3 => "ControlRight".into(),
        0x12 => "AltLeft".into(),
        0xA4 => "AltLeft".into(),
        0xA5 => "AltRight".into(),
        0x20 => "Space".into(),
        0x0D => "Enter".into(),
        0x08 => "Backspace".into(),
        0x2E => "Delete".into(),
        0x2D => "Insert".into(),
        0x24 => "Home".into(),
        0x23 => "End".into(),
        0x21 => "PageUp".into(),
        0x22 => "PageDown".into(),
        0x26 => "ArrowUp".into(),
        0x28 => "ArrowDown".into(),
        0x25 => "ArrowLeft".into(),
        0x27 => "ArrowRight".into(),
        0xC0 => "Backquote".into(),
        0xBD => "Minus".into(),
        0xBB => "Equal".into(),
        0xDB => "BracketLeft".into(),
        0xDD => "BracketRight".into(),
        0xDC => "Backslash".into(),
        0xBA => "Semicolon".into(),
        0xDE => "Quote".into(),
        0xBC => "Comma".into(),
        0xBE => "Period".into(),
        0xBF => "Slash".into(),
        0xE2 => "IntlBackslash".into(),
        0xC1 => "IntlRo".into(),
        0x2C => "PrintScreen".into(),
        0x91 => "ScrollLock".into(),
        0x13 => "Pause".into(),
        0x90 => "NumLock".into(),
        0x5B => "MetaLeft".into(),
        0x5C => "MetaRight".into(),
        0x5D => "ContextMenu".into(),
        0x6B => "NumpadAdd".into(),
        0x6D => "NumpadSubtract".into(),
        0x6A => "NumpadMultiply".into(),
        0x6F => "NumpadDivide".into(),
        0x6E => "NumpadDecimal".into(),
        0x70..=0x87 => format!("F{}", vk - 0x6F),
        _ => format!("vk{}", vk),
    }
}

pub fn label_for_id(id: &str) -> String {
    if let Some(label) = match id {
        "Escape" => Some("Esc"),
        "Tab" => Some("Tab"),
        "CapsLock" => Some("Caps"),
        "ShiftLeft" | "ShiftRight" => Some("Shift"),
        "ControlLeft" | "ControlRight" => Some("Ctrl"),
        "AltLeft" | "AltRight" => Some("Alt"),
        "Space" => Some("Espaço"),
        "Enter" => Some("Enter"),
        "Backspace" => Some("Backspace"),
        "Delete" => Some("Del"),
        "Insert" => Some("Ins"),
        "Home" => Some("Home"),
        "End" => Some("End"),
        "PageUp" => Some("PgUp"),
        "PageDown" => Some("PgDn"),
        "ArrowUp" => Some("↑"),
        "ArrowDown" => Some("↓"),
        "ArrowLeft" => Some("←"),
        "ArrowRight" => Some("→"),
        "Backquote" => Some("`"),
        "Minus" => Some("-"),
        "Equal" => Some("="),
        "BracketLeft" => Some("["),
        "BracketRight" => Some("]"),
        "Backslash" => Some("\\"),
        "Semicolon" => Some(";"),
        "Quote" => Some("'"),
        "Comma" => Some(","),
        "Period" => Some("."),
        "Slash" => Some("/"),
        "IntlBackslash" => Some("\\"),
        "IntlRo" => Some("/"),
        "PrintScreen" => Some("Print"),
        "ScrollLock" => Some("ScrLk"),
        "Pause" => Some("Pause"),
        "NumLock" => Some("Num"),
        "MetaLeft" => Some("Win"),
        "MetaRight" => Some("Win D"),
        "ContextMenu" => Some("Menu"),
        "NumpadAdd" => Some("Num +"),
        "NumpadSubtract" => Some("Num -"),
        "NumpadMultiply" => Some("Num *"),
        "NumpadDivide" => Some("Num /"),
        "NumpadDecimal" => Some("Num ."),
        _ => None,
    } {
        return label.to_string();
    }
    if let Some(rest) = id.strip_prefix("Key") {
        return rest.to_string();
    }
    if let Some(rest) = id.strip_prefix("Digit") {
        return rest.to_string();
    }
    if let Some(rest) = id.strip_prefix("Numpad") {
        return format!("Num {}", rest);
    }
    if let Some(rest) = id.strip_prefix("vk") {
        return format!("VK {}", rest);
    }
    id.to_string()
}

pub fn mouse_label(button: &str) -> String {
    match button {
        "M1" => "Clique primário".into(),
        "M2" => "Clique secundário".into(),
        "M3" => "Clique do meio".into(),
        "M4" => "Retroceder".into(),
        "M5" => "Avançar".into(),
        "ScrollUp" => "Scroll ↑".into(),
        "ScrollDown" => "Scroll ↓".into(),
        _ => button.to_string(),
    }
}

pub fn is_known_keyboard_id(id: &str) -> bool {
    if id == "NumpadDivide" {
        return true;
    }
    vk_from_id(id).is_some()
}

/// Keys that type a character/text while a text field has focus. Used by the
/// pause shortcut exception: a single printable key in a text field of the
/// focused Macrit window must type instead of toggling pause/resume.
pub fn is_printable_key_id(id: &str) -> bool {
    if let Some(rest) = id.strip_prefix("Key") {
        let mut chars = rest.chars();
        return matches!((chars.next(), chars.next()), (Some(c), None) if c.is_ascii_uppercase());
    }
    if let Some(rest) = id.strip_prefix("Digit") {
        let mut chars = rest.chars();
        return matches!((chars.next(), chars.next()), (Some(c), None) if c.is_ascii_digit());
    }
    if let Some(rest) = id.strip_prefix("Numpad") {
        return matches!(
            rest,
            "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
                | "Add" | "Subtract" | "Multiply" | "Divide" | "Decimal"
        );
    }
    matches!(
        id,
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

pub fn is_mouse_button(id: &str) -> bool {
    matches!(id, "M1" | "M2" | "M3" | "M4" | "M5")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alt_keys_keep_their_physical_sides() {
        assert_eq!(vk_from_id("AltLeft"), Some(0xA4));
        assert_eq!(vk_from_id("AltRight"), Some(0xA5));
        assert_eq!(id_from_vk(0xA4), "AltLeft");
        assert_eq!(id_from_vk(0xA5), "AltRight");
        // Drivers that report the generic VK_MENU must still produce Alt.
        assert_eq!(id_from_vk(0x12), "AltLeft");
        assert_eq!(label_for_id("AltLeft"), "Alt");
        assert_eq!(label_for_id("AltRight"), "Alt");
    }

    #[test]
    fn print_screen_stays_recordable_and_sendable() {
        assert_eq!(vk_from_id("PrintScreen"), Some(0x2C));
        assert_eq!(id_from_vk(0x2C), "PrintScreen");
        assert_eq!(label_for_id("PrintScreen"), "Print");
    }

    #[test]
    fn right_windows_keeps_its_legacy_id_and_distinct_label() {
        assert_eq!(vk_from_id("MetaRight"), Some(0x5C));
        assert_eq!(id_from_vk(0x5C), "MetaRight");
        assert_eq!(label_for_id("MetaRight"), "Win D");
        assert_eq!(vk_from_id("Fn"), None);
        assert!(!is_known_keyboard_id("Fn"));
    }

    #[test]
    fn numpad_physical_scan_ids() {
        assert_eq!(id_from_numpad_scan(0x4C, false), Some("Numpad5"));
        assert_eq!(id_from_numpad_scan(0x47, false), Some("Numpad7"));
        assert_eq!(id_from_numpad_scan(0x4B, false), Some("Numpad4"));
        assert_eq!(id_from_numpad_scan(0x4B, true), None);
        assert_eq!(id_from_numpad_scan(0x35, true), Some("NumpadDivide"));
        assert_eq!(id_from_numpad_scan(0x35, false), None);
        assert_eq!(id_from_numpad_scan(0x1E, false), None);
    }

    #[test]
    fn printable_keys_table() {
        for id in [
            "KeyA",
            "KeyZ",
            "Digit0",
            "Digit9",
            "Space",
            "Minus",
            "Comma",
            "Period",
            "Slash",
            "Numpad5",
            "NumpadDecimal",
        ] {
            assert!(is_printable_key_id(id), "{id} should be printable");
        }
        for id in [
            "F1",
            "F12",
            "ArrowUp",
            "Tab",
            "Enter",
            "Escape",
            "Delete",
            "Home",
            "ControlLeft",
            "M2",
        ] {
            assert!(!is_printable_key_id(id), "{id} should not be printable");
        }
    }

    #[test]
    fn special_keys_map_to_vk_f13_through_vk_f24() {
        for (offset, expected_vk) in (0x7C..=0x87).enumerate() {
            let id = format!("F{}", 13 + offset);
            assert_eq!(vk_from_id(&id), Some(expected_vk), "{id}");
            assert_eq!(id_from_vk(expected_vk), id);
            assert!(is_known_keyboard_id(&id), "{id}");
            assert!(!is_printable_key_id(&id), "{id}");
        }
        assert_eq!(vk_from_id("F12"), Some(0x7B));
        assert_eq!(vk_from_id("F25"), None);
        assert_eq!(vk_from_id("F13x"), None);
    }

    #[test]
    fn abnt2_extra_keys_round_trip() {
        assert_eq!(vk_from_id("IntlBackslash"), Some(0xE2));
        assert_eq!(vk_from_id("IntlRo"), Some(0xC1));
        assert_eq!(id_from_vk(0xE2), "IntlBackslash");
        assert_eq!(id_from_vk(0xC1), "IntlRo");
        assert_eq!(label_for_id("IntlBackslash"), "\\");
        assert_eq!(label_for_id("IntlRo"), "/");
    }
}
