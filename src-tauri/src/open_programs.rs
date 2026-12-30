//! Programas com janela visível, usados pelo seletor "Programas abertos" do
//! diálogo de perfil. A enumeração do Windows fica aqui; a filtragem e a
//! deduplicação por programa são funções puras testáveis.

use crate::engine::{is_this_process_window, process_path};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use windows::core::BOOL;
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::GetCurrentProcessId;
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowLongW, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
    IsWindowVisible, GWL_EXSTYLE, WS_EX_TOOLWINDOW,
};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OpenProgram {
    pub name: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// Código curto traduzido pelo frontend quando o caminho não pôde ser lido.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// Processos do sistema operacional e do shell que não devem aparecer na lista.
const SYSTEM_PROCESSES: &[&str] = &[
    "system",
    "system idle process",
    "registry",
    "memory compression",
    "secure system",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "services.exe",
    "lsass.exe",
    "winlogon.exe",
    "svchost.exe",
    "dwm.exe",
    "fontdrvhost.exe",
    "sihost.exe",
    "taskhostw.exe",
    "explorer.exe",
    "ctfmon.exe",
    "searchhost.exe",
    "shellexperiencehost.exe",
    "startmenuexperiencehost.exe",
    "textinputhost.exe",
    "applicationframehost.exe",
    "lockapp.exe",
    "consent.exe",
    "spoolsv.exe",
    "audiodg.exe",
    "runtimebroker.exe",
    "backgroundtaskhost.exe",
    "dllhost.exe",
    "wmiprvse.exe",
];

pub fn is_system_process(name: &str) -> bool {
    let lower = name.trim().to_lowercase();
    SYSTEM_PROCESSES.iter().any(|item| *item == lower)
}

fn path_key(path: &str) -> String {
    let raw = path.trim().replace('/', "\\");
    let stripped = raw.strip_prefix("\\\\?\\").unwrap_or(&raw);
    stripped.trim_end_matches(['\\', ' ']).to_lowercase()
}

fn program_key(path: Option<&str>, name: &str) -> String {
    match path {
        Some(path) if !path.trim().is_empty() => format!("path:{}", path_key(path)),
        _ => format!("name:{}", name.trim().to_lowercase()),
    }
}

fn insert_program(
    list: &mut Vec<OpenProgram>,
    seen: &mut HashSet<String>,
    path: Option<String>,
    name: String,
    title: String,
) -> bool {
    let name = name.trim().to_string();
    let title = title.trim().to_string();
    if name.is_empty() || title.is_empty() || is_system_process(&name) {
        return false;
    }
    let key = program_key(path.as_deref(), &name);
    if !seen.insert(key) {
        return false;
    }
    let (path, reason) = match path {
        Some(path) if !path.trim().is_empty() => (Some(path), None),
        _ => (None, Some("unreadable".to_string())),
    };
    list.push(OpenProgram {
        name,
        title,
        path,
        reason,
    });
    true
}

unsafe extern "system" fn collect_window(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let handles = &mut *(lparam.0 as *mut Vec<HWND>);
    handles.push(hwnd);
    BOOL(1)
}

fn process_names() -> HashMap<u32, String> {
    let mut names = HashMap::new();
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return names;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        while more {
            let end = entry
                .szExeFile
                .iter()
                .position(|character| *character == 0)
                .unwrap_or(entry.szExeFile.len());
            let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
            if !name.is_empty() {
                names.insert(entry.th32ProcessID, name);
            }
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }
    names
}

fn window_title(hwnd: HWND) -> Option<String> {
    unsafe {
        let length = GetWindowTextLengthW(hwnd);
        if length <= 0 {
            return None;
        }
        let mut buffer = vec![0u16; length as usize + 1];
        let copied = GetWindowTextW(hwnd, &mut buffer);
        if copied <= 0 {
            return None;
        }
        let title = String::from_utf16_lossy(&buffer[..copied as usize])
            .trim()
            .to_string();
        (!title.is_empty()).then_some(title)
    }
}

fn is_cloaked(hwnd: HWND) -> bool {
    unsafe {
        let mut cloaked = 0u32;
        let result = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut core::ffi::c_void,
            std::mem::size_of::<u32>() as u32,
        );
        result.is_ok() && cloaked != 0
    }
}

pub fn list_open_programs() -> Vec<OpenProgram> {
    let mut handles: Vec<HWND> = Vec::new();
    unsafe {
        let _ = EnumWindows(
            Some(collect_window),
            LPARAM((&mut handles as *mut Vec<HWND>) as isize),
        );
    }
    let current_pid = unsafe { GetCurrentProcessId() };
    let current_name = std::env::current_exe()
        .ok()
        .and_then(|path| path.file_name().map(|name| name.to_string_lossy().to_lowercase()))
        .unwrap_or_else(|| "macrit.exe".to_string());
    let names = process_names();
    let mut seen = HashSet::new();
    let mut programs = Vec::new();

    for hwnd in handles {
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() || is_cloaked(hwnd) {
                continue;
            }
            let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            if ex_style & WS_EX_TOOLWINDOW.0 != 0 {
                continue;
            }
        }
        let Some(title) = window_title(hwnd) else {
            continue;
        };
        let mut pid = 0u32;
        unsafe {
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
        }
        if pid == 0 || pid == current_pid || pid <= 4 || is_this_process_window(hwnd) {
            continue;
        }
        let snapshot_name = names.get(&pid).cloned().unwrap_or_default().to_lowercase();
        if snapshot_name == current_name || is_system_process(&snapshot_name) {
            continue;
        }
        let path = process_path(pid);
        let name = match path.as_deref() {
            Some(path) => std::path::Path::new(path)
                .file_name()
                .map(|name| name.to_string_lossy().to_string())
                .unwrap_or_else(|| snapshot_name.clone()),
            None => snapshot_name.clone(),
        };
        if name.is_empty() || is_system_process(&name) || name.to_lowercase() == current_name {
            continue;
        }
        insert_program(&mut programs, &mut seen, path, name, title);
    }
    programs.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
    });
    programs
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_and_shell_processes_are_filtered() {
        assert!(is_system_process("explorer.exe"));
        assert!(is_system_process("System"));
        assert!(is_system_process("SERVICES.EXE"));
        assert!(!is_system_process("notepad.exe"));
        assert!(!is_system_process("game.exe"));
    }

    #[test]
    fn one_entry_per_program_keeps_the_first_visible_window() {
        let mut list = Vec::new();
        let mut seen = HashSet::new();
        assert!(insert_program(
            &mut list,
            &mut seen,
            Some(r"C:\Apps\Game.exe".into()),
            "Game.exe".into(),
            "Game - Main".into(),
        ));
        assert!(!insert_program(
            &mut list,
            &mut seen,
            Some(r"c:/apps/game.exe".into()),
            "Game.exe".into(),
            "Game - Settings".into(),
        ));
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].title, "Game - Main");
        assert_eq!(list[0].path.as_deref(), Some(r"C:\Apps\Game.exe"));
        assert_eq!(list[0].reason, None);
    }

    #[test]
    fn unreadable_path_stays_in_the_list_with_a_reason() {
        let mut list = Vec::new();
        let mut seen = HashSet::new();
        assert!(insert_program(
            &mut list,
            &mut seen,
            None,
            "AdminTool.exe".into(),
            "Admin Tool".into(),
        ));
        assert!(!insert_program(
            &mut list,
            &mut seen,
            None,
            "admintool.exe".into(),
            "Another window".into(),
        ));
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "AdminTool.exe");
        assert_eq!(list[0].path, None);
        assert_eq!(list[0].reason.as_deref(), Some("unreadable"));
        assert!(!insert_program(
            &mut list,
            &mut seen,
            None,
            "System".into(),
            "System".into(),
        ));
    }
}
