//! Programas com janela visível, usados pelo seletor "Programas abertos" do
//! diálogo de perfil. A enumeração do Windows fica aqui; a filtragem e a
//! deduplicação por programa são funções puras testáveis.

use crate::engine::{is_this_process_window, process_path};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};
use windows::core::{BOOL, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::Graphics::Gdi::{
    DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER,
    DIB_RGB_COLORS, HBITMAP, HGDIOBJ,
};
use windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES;
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::GetCurrentProcessId;
use windows::Win32::UI::Shell::{
    SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON,
};
use windows::Win32::UI::WindowsAndMessaging::{
    DestroyIcon, EnumWindows, GetIconInfo, GetWindowLongW, GetWindowTextLengthW, GetWindowTextW,
    GetWindowThreadProcessId, HICON, ICONINFO, IsWindowVisible, GWL_EXSTYLE, WS_EX_TOOLWINDOW,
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
    /// Ícone real do `.exe` como data URL PNG; ausente usa o ícone padrão.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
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
        icon: None,
    });
    true
}

static ICON_CACHE: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();

fn icon_cache() -> &'static Mutex<HashMap<String, Option<String>>> {
    ICON_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Ícone real do executável como data URL PNG, com cache em memória. Retorna
/// `None` quando o arquivo não existe ou o Windows não fornece um ícone.
pub fn program_icon_data_url(path: &str) -> Option<String> {
    let trimmed = path.trim().trim_matches('"');
    if trimmed.is_empty() {
        return None;
    }
    let key = path_key(trimmed);
    if let Some(cached) = icon_cache().lock().unwrap().get(&key) {
        return cached.clone();
    }
    if !std::path::Path::new(trimmed).is_file() {
        return None;
    }
    let icon = extract_program_icon(trimmed);
    icon_cache()
        .lock()
        .unwrap()
        .insert(key, icon.clone());
    icon
}

pub fn program_icons(paths: &[String]) -> HashMap<String, String> {
    let mut result = HashMap::new();
    for path in paths {
        if let Some(icon) = program_icon_data_url(path) {
            result.insert(path.clone(), icon);
        }
    }
    result
}

fn extract_program_icon(path: &str) -> Option<String> {
    unsafe {
        let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
        let mut info = SHFILEINFOW::default();
        let ok = SHGetFileInfoW(
            PCWSTR(wide.as_ptr()),
            FILE_FLAGS_AND_ATTRIBUTES(0x80),
            Some(&mut info),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        if ok == 0 || info.hIcon.0.is_null() {
            return None;
        }
        let result = icon_to_png_data_url(info.hIcon);
        let _ = DestroyIcon(info.hIcon);
        result
    }
}

unsafe fn icon_to_png_data_url(icon: HICON) -> Option<String> {
    let mut info = ICONINFO::default();
    GetIconInfo(icon, &mut info).ok()?;
    let result = icon_bitmap_to_png(&info);
    if !info.hbmColor.0.is_null() {
        let _ = DeleteObject(HGDIOBJ(info.hbmColor.0));
    }
    if !info.hbmMask.0.is_null() {
        let _ = DeleteObject(HGDIOBJ(info.hbmMask.0));
    }
    result
}

unsafe fn icon_bitmap_to_png(info: &ICONINFO) -> Option<String> {
    if info.hbmColor.0.is_null() {
        return None;
    }
    let mut bitmap = BITMAP::default();
    if GetObjectW(
        HGDIOBJ(info.hbmColor.0),
        std::mem::size_of::<BITMAP>() as i32,
        Some(&mut bitmap as *mut BITMAP as *mut core::ffi::c_void),
    ) == 0
    {
        return None;
    }
    let width = bitmap.bmWidth;
    let height = bitmap.bmHeight;
    if !(1..=512).contains(&width) || !(1..=512).contains(&height) {
        return None;
    }
    let hdc = GetDC(None);
    let result = (|| {
        let mut bmi = BITMAPINFO::default();
        bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        bmi.bmiHeader.biWidth = width;
        bmi.bmiHeader.biHeight = -height;
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        bmi.bmiHeader.biCompression = 0;
        let mut pixels = vec![0u32; (width * height) as usize];
        let lines = GetDIBits(
            hdc,
            info.hbmColor,
            0,
            height as u32,
            Some(pixels.as_mut_ptr() as *mut core::ffi::c_void),
            &mut bmi,
            DIB_RGB_COLORS,
        );
        if lines != height {
            return None;
        }
        let has_alpha = pixels.iter().any(|pixel| (pixel >> 24) != 0);
        if !has_alpha && !info.hbmMask.0.is_null() {
            apply_mask_alpha(hdc, info.hbmMask, width, height, &mut pixels);
        }
        if !pixels.iter().any(|pixel| (pixel >> 24) != 0) {
            for pixel in &mut pixels {
                *pixel |= 0xFF00_0000;
            }
        }
        let mut rgba = Vec::with_capacity(pixels.len() * 4);
        for pixel in pixels {
            rgba.push((pixel >> 16) as u8);
            rgba.push((pixel >> 8) as u8);
            rgba.push(pixel as u8);
            rgba.push((pixel >> 24) as u8);
        }
        Some(encode_png_rgba(width as u32, height as u32, &rgba))
    })();
    ReleaseDC(None, hdc);
    result
}

unsafe fn apply_mask_alpha(
    hdc: windows::Win32::Graphics::Gdi::HDC,
    mask: HBITMAP,
    width: i32,
    height: i32,
    pixels: &mut [u32],
) {
    let mut bmi = BITMAPINFO::default();
    bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
    bmi.bmiHeader.biWidth = width;
    bmi.bmiHeader.biHeight = -height;
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 1;
    bmi.bmiHeader.biCompression = 0;
    let stride = (((width + 31) / 32) * 4) as usize;
    let mut mask_bits = vec![0u8; stride * height as usize];
    let lines = GetDIBits(
        hdc,
        mask,
        0,
        height as u32,
        Some(mask_bits.as_mut_ptr() as *mut core::ffi::c_void),
        &mut bmi,
        DIB_RGB_COLORS,
    );
    if lines != height {
        return;
    }
    for y in 0..height as usize {
        for x in 0..width as usize {
            let transparent = (mask_bits[y * stride + x / 8] >> (7 - (x % 8))) & 1 != 0;
            let index = y * width as usize + x;
            let rgb = pixels[index] & 0x00FF_FFFF;
            pixels[index] = if transparent { 0 } else { rgb | 0xFF00_0000 };
        }
    }
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &byte in data {
        crc ^= byte as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn adler32(data: &[u8]) -> u32 {
    let mut a = 1u32;
    let mut b = 0u32;
    for &byte in data {
        a = (a + byte as u32) % 65521;
        b = (b + a) % 65521;
    }
    (b << 16) | a
}

fn png_chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let start = out.len();
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    let crc = crc32(&out[start..]);
    out.extend_from_slice(&crc.to_be_bytes());
}

fn base64_encode(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0];
        let b1 = chunk.get(1).copied().unwrap_or(0);
        let b2 = chunk.get(2).copied().unwrap_or(0);
        out.push(TABLE[(b0 >> 2) as usize] as char);
        out.push(TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[(((b1 & 0x0F) << 2) | (b2 >> 6)) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(b2 & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn encode_png_rgba(width: u32, height: u32, rgba: &[u8]) -> String {
    let row_bytes = width as usize * 4;
    let mut raw = Vec::with_capacity((row_bytes + 1) * height as usize);
    for row in 0..height as usize {
        raw.push(0);
        raw.extend_from_slice(&rgba[row * row_bytes..(row + 1) * row_bytes]);
    }
    let mut zlib = Vec::with_capacity(raw.len() + 16);
    zlib.push(0x78);
    zlib.push(0x01);
    let chunks: Vec<&[u8]> = raw.chunks(65535).collect();
    for (index, chunk) in chunks.iter().enumerate() {
        let last = index + 1 == chunks.len();
        zlib.push(if last { 1 } else { 0 });
        let len = chunk.len() as u16;
        zlib.extend_from_slice(&len.to_le_bytes());
        zlib.extend_from_slice(&(!len).to_le_bytes());
        zlib.extend_from_slice(chunk);
    }
    zlib.extend_from_slice(&adler32(&raw).to_be_bytes());
    let mut png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
    png_chunk(&mut png, b"IHDR", &ihdr);
    png_chunk(&mut png, b"IDAT", &zlib);
    png_chunk(&mut png, b"IEND", &[]);
    format!("data:image/png;base64,{}", base64_encode(&png))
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
    for program in &mut programs {
        if let Some(path) = program.path.as_deref() {
            program.icon = program_icon_data_url(path);
        }
    }
    programs
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn png_encoder_produces_a_valid_base64_data_url() {
        let url = encode_png_rgba(1, 1, &[255, 0, 0, 255]);
        let encoded = url.strip_prefix("data:image/png;base64,").unwrap();
        assert_eq!(base64_encode(b"abc"), "YWJj");
        assert_eq!(base64_encode(b"a"), "YQ==");
        assert_eq!(base64_encode(b"ab"), "YWI=");
        assert!(encoded.starts_with("iVBORw0KGgo"));
        // 1x1 RGBA image: signature + IHDR + IDAT + IEND.
        let mut decoded = Vec::new();
        let table = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let bytes: Vec<u8> = encoded.bytes().collect();
        for chunk in bytes.chunks(4) {
            let values: Vec<u8> = chunk
                .iter()
                .map(|b| {
                    if *b == b'=' {
                        0
                    } else {
                        table.iter().position(|item| item == b).unwrap() as u8
                    }
                })
                .collect();
            decoded.push((values[0] << 2) | (values[1] >> 4));
            if chunk[2] != b'=' {
                decoded.push((values[1] << 4) | (values[2] >> 2));
            }
            if chunk[3] != b'=' {
                decoded.push((values[2] << 6) | values[3]);
            }
        }
        assert_eq!(&decoded[..8], &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]);
        let mut offset = 8;
        let mut chunks = Vec::new();
        while offset + 8 <= decoded.len() {
            let len = u32::from_be_bytes(decoded[offset..offset + 4].try_into().unwrap()) as usize;
            let kind = &decoded[offset + 4..offset + 8];
            chunks.push(String::from_utf8_lossy(kind).to_string());
            offset += 12 + len;
        }
        assert_eq!(chunks, vec!["IHDR", "IDAT", "IEND"]);
    }

    #[test]
    fn missing_program_has_no_icon() {
        assert_eq!(
            program_icon_data_url(r"C:\nao-existe-macrit\sem-icone.exe"),
            None
        );
    }

    #[test]
    fn existing_program_returns_a_cached_png_data_url() {
        let explorer = r"C:\Windows\explorer.exe";
        if !std::path::Path::new(explorer).is_file() {
            return;
        }
        let icon = program_icon_data_url(explorer).expect("explorer icon");
        assert!(icon.starts_with("data:image/png;base64,"));
        assert_eq!(program_icon_data_url(explorer).as_deref(), Some(icon.as_str()));
    }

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
