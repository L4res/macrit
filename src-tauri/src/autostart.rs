//! Registro de inicialização automática do Macrit.
//!
//! O estado real vive no registro do usuário (HKCU), o que dispensa
//! privilégios de administrador. O Gerenciador de Tarefas pode desativar a
//! entrada sem apagá-la, então também consultamos `StartupApproved`.

use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use windows::core::PCWSTR;
use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
use windows::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegDeleteKeyValueW, RegOpenKeyExW, RegQueryValueExW,
    RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE, REG_BINARY,
    REG_OPTION_NON_VOLATILE, REG_SAM_FLAGS, REG_SZ, REG_VALUE_TYPE,
};

const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const APPROVED_KEY: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const VALUE_NAME: &str = "Macrit";

fn wide(value: &str) -> Vec<u16> {
    OsStr::new(value)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

fn current_exe_command() -> String {
    std::env::current_exe()
        .map(|path| format!("\"{}\" --autostart", path.display()))
        .unwrap_or_else(|_| "\"macrit.exe\" --autostart".to_string())
}

fn has_autostart_argument(command: &str) -> bool {
    command.split_whitespace().any(|arg| arg == "--autostart")
}

fn wide_bytes_to_string(data: &[u8]) -> String {
    let units: Vec<u16> = data
        .chunks_exact(2)
        .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
        .take_while(|unit| *unit != 0)
        .collect();
    String::from_utf16_lossy(&units)
}

/// Lê o comando gravado hoje em `Run`, sem alterar o registro.
fn run_command() -> Option<String> {
    unsafe {
        let key = open_key(RUN_KEY, KEY_READ)?;
        let value = read_value(key, &wide(VALUE_NAME));
        let _ = RegCloseKey(key);
        let (kind, data) = value?;
        if kind != REG_SZ.0 {
            return None;
        }
        Some(wide_bytes_to_string(&data))
    }
}

fn write_run_command(command: &str) -> Result<(), String> {
    unsafe {
        let key = wide(RUN_KEY);
        let mut hkey = HKEY::default();
        let status = RegCreateKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(key.as_ptr()),
            None,
            PCWSTR::null(),
            REG_OPTION_NON_VOLATILE,
            KEY_SET_VALUE,
            None,
            &mut hkey,
            None,
        );
        if status != ERROR_SUCCESS {
            return Err("Não foi possível abrir o registro de inicialização.".into());
        }

        let value = wide(command);
        let bytes = std::slice::from_raw_parts(value.as_ptr() as *const u8, value.len() * 2);
        let name = wide(VALUE_NAME);
        let status = RegSetValueExW(hkey, PCWSTR(name.as_ptr()), None, REG_SZ, Some(bytes));
        let _ = RegCloseKey(hkey);
        if status != ERROR_SUCCESS {
            return Err("Não foi possível registrar o Macrit na inicialização.".into());
        }
        Ok(())
    }
}

/// Migra a entrada antiga (sem `--autostart`) e corrige o caminho do executável
/// depois de atualizações ou reinstalações. Só age quando o estado real do
/// registro indica que a inicialização está habilitada.
pub fn ensure_autostart_argument() -> Result<(), String> {
    if !is_enabled() {
        return Ok(());
    }
    let expected = current_exe_command();
    match run_command() {
        Some(command) if command == expected && has_autostart_argument(&command) => Ok(()),
        _ => write_run_command(&expected),
    }
}

unsafe fn read_value(hkey: HKEY, name: &[u16]) -> Option<(u32, Vec<u8>)> {
    let mut kind = REG_VALUE_TYPE(0);
    let mut size = 0u32;
    let status = RegQueryValueExW(
        hkey,
        PCWSTR(name.as_ptr()),
        None,
        Some(&mut kind),
        None,
        Some(&mut size),
    );
    if status != ERROR_SUCCESS {
        return None;
    }
    let mut data = vec![0u8; size as usize];
    let status = RegQueryValueExW(
        hkey,
        PCWSTR(name.as_ptr()),
        None,
        Some(&mut kind),
        Some(data.as_mut_ptr()),
        Some(&mut size),
    );
    if status != ERROR_SUCCESS {
        return None;
    }
    data.truncate(size as usize);
    Some((kind.0, data))
}

unsafe fn open_key(path: &str, access: REG_SAM_FLAGS) -> Option<HKEY> {
    let path = wide(path);
    let mut hkey = HKEY::default();
    if RegOpenKeyExW(
        HKEY_CURRENT_USER,
        PCWSTR(path.as_ptr()),
        None,
        access,
        &mut hkey,
    ) == ERROR_SUCCESS
    {
        Some(hkey)
    } else {
        None
    }
}

/// Indica se o Macrit está de fato habilitado no registro do usuário.
/// Uma entrada presente mas desativada no Gerenciador de Tarefas conta como
/// desativada.
pub fn is_enabled() -> bool {
    unsafe {
        let Some(run_key) = open_key(RUN_KEY, KEY_READ) else {
            return false;
        };
        let run_value = read_value(run_key, &wide(VALUE_NAME));
        let _ = RegCloseKey(run_key);
        if run_value.is_none() {
            return false;
        }

        if let Some(approved_key) = open_key(APPROVED_KEY, KEY_READ) {
            let approved = read_value(approved_key, &wide(VALUE_NAME));
            let _ = RegCloseKey(approved_key);
            if let Some((kind, data)) = approved {
                if kind == REG_BINARY.0 && data.first() == Some(&0x03) {
                    return false;
                }
            }
        }
        true
    }
}

/// Cria ou remove a entrada de inicialização no registro do usuário.
pub fn set_enabled(enabled: bool) -> Result<(), String> {
    unsafe {
        if enabled {
            write_run_command(&current_exe_command())?;

            // Remove uma eventual desativação anterior feita pelo Gerenciador
            // de Tarefas para que a próxima sessão realmente inicie o Macrit.
            let approved = wide(APPROVED_KEY);
            let name = wide(VALUE_NAME);
            let _ = RegDeleteKeyValueW(
                HKEY_CURRENT_USER,
                PCWSTR(approved.as_ptr()),
                PCWSTR(name.as_ptr()),
            );
            Ok(())
        } else {
            let key = wide(RUN_KEY);
            let name = wide(VALUE_NAME);
            let status = RegDeleteKeyValueW(
                HKEY_CURRENT_USER,
                PCWSTR(key.as_ptr()),
                PCWSTR(name.as_ptr()),
            );
            if status == ERROR_SUCCESS || status == ERROR_FILE_NOT_FOUND {
                Ok(())
            } else {
                Err("Não foi possível remover o Macrit da inicialização.".into())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::has_autostart_argument;

    #[test]
    fn recognizes_the_autostart_argument() {
        assert!(has_autostart_argument(
            r#""C:\Program Files\Macrit\macrit.exe" --autostart"#
        ));
        assert!(!has_autostart_argument(
            r#""C:\Program Files\Macrit\macrit.exe""#
        ));
        assert!(has_autostart_argument(&super::current_exe_command()));
    }
}
