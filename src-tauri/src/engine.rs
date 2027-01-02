use crate::keys;
use crate::sound::{self, Cue, SoundSink, WindowsSound};
use crate::model::{
    validate_pause_shortcut, Action, AppData, Device, Macro, MacroType,
    PauseShortcut, PauseShortcutCaptureStatus, PauseShortcutPressed, ScrollDirection,
    SystemAction, NORMALIZED_INFINITE_DELAY_MS,
};
use crate::profile_switch;
use std::collections::{HashMap, HashSet};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};
use tauri::Emitter;

use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::Threading::{
    GetCurrentProcessId, GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
    TH32CS_SNAPPROCESS,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, MapVirtualKeyW, RegisterHotKey, SendInput, UnregisterHotKey, INPUT,
    INPUT_0, INPUT_KEYBOARD,
    INPUT_MOUSE, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP,
    KEYEVENTF_SCANCODE, MAPVK_VK_TO_VSC, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT,
    MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP,
    MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_WHEEL, MOUSEEVENTF_XDOWN,
    MOUSEEVENTF_XUP, MOUSEINPUT, MOUSE_EVENT_FLAGS, VIRTUAL_KEY, VK_CONTROL, VK_LCONTROL, VK_LMENU,
    VK_LSHIFT, VK_LWIN, VK_MENU, VK_RCONTROL, VK_RMENU, VK_RSHIFT, VK_RWIN, VK_SHIFT, VK_SNAPSHOT,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetAncestor, GetForegroundWindow, GetMessageW,
    GetWindowThreadProcessId, KillTimer, PeekMessageW, PostThreadMessageW, SetTimer,
    SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx, WindowFromPoint, GA_ROOT,
    KBDLLHOOKSTRUCT, EVENT_SYSTEM_FOREGROUND, WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS,
    LLKHF_EXTENDED, LLKHF_INJECTED,
    LLMHF_INJECTED, MSG, MSLLHOOKSTRUCT, PM_NOREMOVE, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_APP,
    WM_HOTKEY,
    WM_KEYDOWN, WM_KEYUP, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN, WM_MBUTTONUP,
    WM_MOUSEWHEEL, WM_RBUTTONDOWN, WM_RBUTTONUP, WM_SYSKEYDOWN, WM_SYSKEYUP, WM_XBUTTONDOWN,
    WM_XBUTTONUP,
};

static ENGINE: OnceLock<Arc<EngineShared>> = OnceLock::new();

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
// Identificador do atalho global de pausar/retomar (a combinação é configurável).
const PAUSE_HOTKEY_ID: i32 = 0x4D43;
// Identificador do atalho global de iniciar/parar gravação.
const RECORDING_HOTKEY_ID: i32 = 0x4D44;
// Pedido para reinstalar o hook de teclado no início de cada gravação. O hook
// do WebView2 pode ser instalado depois do nosso e consumir o key-down do
// Print Screen antes que ele chegue ao Macrit; reinstalar coloca o nosso na
// frente da cadeia e permite medir o tempo entre pressionar e soltar.
const REFRESH_KEYBOARD_HOOK_MSG: u32 = WM_APP + 0x4D;
// Avisa a thread dos hooks que o atalho configurado mudou e o RegisterHotKey
// precisa ser refeito.
const PAUSE_HOTKEY_CHANGED_MSG: u32 = WM_APP + 0x4E;
// A janela em primeiro plano mudou (evento do Windows repassado à thread dos
// hooks) ou o bloqueio da troca automática acabou.
const FOREGROUND_CHANGED_MSG: u32 = WM_APP + 0x4F;
const AUTO_SWITCH_RECHECK_MSG: u32 = WM_APP + 0x50;
// Avisa a thread dos hooks que o atalho de gravação mudou.
const RECORDING_HOTKEY_CHANGED_MSG: u32 = WM_APP + 0x51;
// Espera antes de trocar de perfil após a mudança de foco.
const AUTO_SWITCH_DELAY_MS: u32 = 1000;
const WM_TIMER: u32 = 0x0113;
// O hook global e o fallback do webview podem entregar o mesmo key-up. Sem um
// key-down entre eles, os dois viram um par pressionar/soltar sintético e o
// Print aparece duplicado. Um key-up repetido dentro dessa janela é ignorado.
const PRINT_DUPLICATE_RELEASE_MS: u64 = 80;
// O Windows pode entregar ao hook somente o key-up do Print Screen. Sem um
// "pressionar" real não há duração para medir, então o par sintético recebe
// este atraso entre pressionar e soltar. Um tempo medido de verdade é mantido
// quando for maior ou igual a este valor.
const PRINT_HOLD_DELAY_MS: u64 = 50;
// O Windows pode injetar teclas próprias ao tratar o Win (por exemplo, um Ctrl
// fantasma). O hook ignora eventos injetados, mas o webview ainda pode reportá-
// los. Um evento do webview igual a uma injeção recente é descartado.
const INJECTED_FALLBACK_WINDOW_MS: u64 = 100;

fn is_win_key(vk: u16) -> bool {
    vk == VK_LWIN.0 || vk == VK_RWIN.0
}

fn is_alt_key(vk: u16) -> bool {
    vk == VK_LMENU.0 || vk == VK_RMENU.0 || vk == VK_MENU.0
}

fn is_print_screen(vk: u16) -> bool {
    vk == VK_SNAPSHOT.0
}

/// O driver de teclado do Windows gera eventos sintéticos de Shift (com o bit
/// 0x200 no scan code: 0x22A à esquerda e 0x236 à direita) ao pressionar ou
/// soltar uma tecla numérica com Shift segurado. Eles não são teclas físicas
/// e não podem acionar macros, alterar o estado dos modificadores nem ser
/// gravados.
fn is_fake_shift_event(vk: u16, scan: u16) -> bool {
    let is_shift = vk == VK_SHIFT.0 || vk == VK_LSHIFT.0 || vk == VK_RSHIFT.0;
    is_shift && matches!(scan, 0x22A | 0x236)
}

/// Identidade da tecla para localizar o vínculo no perfil. Para o bloco
/// numérico vem do scan code + flag estendida, então o mesmo toque físico
/// inicia e para a macro mesmo quando o Windows traduz o código virtual
/// (por exemplo, 5 -> Clear ou 7 -> Home com Shift segurado, ou conforme o
/// NumLock). As demais teclas continuam usando o código virtual.
fn keyboard_button_id(vk: u16, scan: u16, extended: bool) -> String {
    match keys::id_from_numpad_scan(scan, extended) {
        Some(id) => id.to_string(),
        None => keys::id_from_vk(vk),
    }
}

/// Identidade física de uma tecla: espaço "keyboard", baseado no scan code e
/// na flag estendida. Nunca colide com a identidade de um botão do mouse.
fn keyboard_physical_id(scan: u16, extended: bool) -> String {
    format!("keyboard:{scan}:{extended}")
}

/// Identidade física de um botão do mouse: espaço "mouse", distinto do espaço
/// das teclas.
fn mouse_physical_id(button: &str) -> String {
    format!("mouse:{button}")
}

/// A single printable key while a text field of the Macrit window is focused
/// must type instead of toggling pause/resume. The hotkey is unregistered in
/// that state, and the low-level hook also lets the event pass through so an
/// already-focused field never swallows the character.
fn pause_shortcut_passes_through_text_field(
    shortcut: &PauseShortcut,
    id: &str,
    app_foreground: bool,
    text_field_focused: bool,
) -> bool {
    app_foreground
        && text_field_focused
        && !shortcut.has_modifiers()
        && !keys::is_mouse_button(&shortcut.key)
        && shortcut.key == id
        && keys::is_printable_key_id(id)
}

/// How the configured pause/resume shortcut is registered with Windows.
/// Mouse buttons are hook-only; modifier combos are global; single keyboard
/// keys are registered only while needed to get ahead of WebView2's hook.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PauseHotkeyKind {
    None,
    ModifierCombo,
    SingleKey,
}

fn pause_hotkey_kind(shortcut: &PauseShortcut) -> PauseHotkeyKind {
    if keys::is_mouse_button(&shortcut.key) || keys::vk_from_id(&shortcut.key).is_none() {
        return PauseHotkeyKind::None;
    }
    if shortcut.has_modifiers() {
        PauseHotkeyKind::ModifierCombo
    } else {
        PauseHotkeyKind::SingleKey
    }
}

/// Single-key shortcuts use `RegisterHotKey` only while the Macrit window is
/// foreground and focus is outside text fields. When Macrit loses focus the
/// event must reach the other application (the global hook still toggles);
/// in a text field it must type; during capture the new shortcut must reach
/// the page. Modifier combos stay registered globally, but are also suspended
/// during capture so the captured chord is not consumed by the old hotkey.
fn pause_hotkey_should_register(
    shortcut: &PauseShortcut,
    app_foreground: bool,
    text_field_focused: bool,
    capture_active: bool,
) -> bool {
    if capture_active {
        return false;
    }
    match pause_hotkey_kind(shortcut) {
        PauseHotkeyKind::None => false,
        PauseHotkeyKind::ModifierCombo => true,
        PauseHotkeyKind::SingleKey => app_foreground && !text_field_focused,
    }
}

struct PauseHotkeyFailure {
    shortcut: PauseShortcut,
}

/// Saída de injeção de teclado/mouse. Em produção usa `SendInput`; nos testes
/// é substituída por um gravador para verificar exatamente o que é enviado.
trait InputSink: Send + Sync {
    fn key(&self, id: &str, down: bool);
    fn mouse(&self, button: &str, down: bool);
}

struct SystemInput;

impl InputSink for SystemInput {
    fn key(&self, id: &str, down: bool) {
        send_key(id, down);
    }

    fn mouse(&self, button: &str, down: bool) {
        send_mouse(button, down);
    }
}

/// Estado próprio dos modificadores durante a gravação. As decisões não
/// consultam o Windows: o hook atualiza este estado mesmo quando o evento é
/// bloqueado, então soltar as teclas fora de ordem continua correto.
#[derive(Default)]
struct RecordingModifiers {
    win_left: bool,
    win_right: bool,
    shift_left: bool,
    shift_right: bool,
    ctrl_left: bool,
    ctrl_right: bool,
    alt_left: bool,
    alt_right: bool,
}

impl RecordingModifiers {
    fn update(&mut self, vk: u16, down: bool) {
        match vk {
            v if v == VK_LWIN.0 => self.win_left = down,
            v if v == VK_RWIN.0 => self.win_right = down,
            v if v == VK_LSHIFT.0 => self.shift_left = down,
            v if v == VK_RSHIFT.0 => self.shift_right = down,
            v if v == VK_SHIFT.0 => {
                self.shift_left = down;
                self.shift_right = down;
            }
            v if v == VK_LCONTROL.0 => self.ctrl_left = down,
            v if v == VK_RCONTROL.0 => self.ctrl_right = down,
            v if v == VK_CONTROL.0 => {
                self.ctrl_left = down;
                self.ctrl_right = down;
            }
            v if v == VK_LMENU.0 => self.alt_left = down,
            v if v == VK_RMENU.0 => self.alt_right = down,
            v if v == VK_MENU.0 => {
                self.alt_left = down;
                self.alt_right = down;
            }
            _ => {}
        }
    }

    fn win_down(&self) -> bool {
        self.win_left || self.win_right
    }

    fn ctrl_down(&self) -> bool {
        self.ctrl_left || self.ctrl_right
    }

    fn alt_down(&self) -> bool {
        self.alt_left || self.alt_right
    }

    fn shift_down(&self) -> bool {
        self.shift_left || self.shift_right
    }
}

fn is_capture_modifier_vk(vk: u16) -> bool {
    matches!(
        vk,
        v if v == VK_LCONTROL.0
            || v == VK_RCONTROL.0
            || v == VK_CONTROL.0
            || v == VK_LSHIFT.0
            || v == VK_RSHIFT.0
            || v == VK_SHIFT.0
            || v == VK_LMENU.0
            || v == VK_RMENU.0
            || v == VK_MENU.0
            || v == VK_LWIN.0
            || v == VK_RWIN.0
    )
}

#[derive(Default)]
struct ShortcutCaptureState {
    active: bool,
    modifiers: RecordingModifiers,
    main_down: HashSet<String>,
    pressed_key: Option<String>,
    candidate_snapshot: Option<(PauseShortcut, bool)>,
    candidate: Option<PauseShortcut>,
    error: Option<String>,
    ended: Option<String>,
    attempt_started: bool,
    attempt_win: bool,
    swallow_escape_release: bool,
}

impl ShortcutCaptureState {
    fn pressed(&self) -> PauseShortcutPressed {
        PauseShortcutPressed {
            ctrl: self.modifiers.ctrl_down(),
            alt: self.modifiers.alt_down(),
            shift: self.modifiers.shift_down(),
            win: self.modifiers.win_down(),
            key: self.pressed_key.clone(),
        }
    }
}

// Um "clique" de roda no Windows vale 120 unidades. Mouses de alta resolução
// e touchpads enviam frações, então a gravação acumula o resto.
const WHEEL_DELTA: i32 = 120;
// Identifica as entradas de roda injetadas pelo Macrit, além da flag
// LLMHF_INJECTED, para que o próprio hook nunca as transforme em gravação ou
// gatilho.
const MACRIT_INPUT_TAG: usize = 0x4D41_4352;
// Intervalo mínimo interno entre cliques de roda durante a execução. Limita a
// ~100 eventos/s, evitando travar o sistema quando a macro tem atraso de 1 ms.
const SCROLL_MIN_INTERVAL_MS: u64 = 10;

struct RecordingState {
    active: bool,
    actions: Vec<Action>,
    last: Option<Instant>,
    started: Instant,
    down_keys: HashSet<u16>,
    // Ordem real dos pressionares, usada para completar os "soltar" na ordem
    // inversa quando a gravação termina com teclas ainda pressionadas.
    down_order: Vec<u16>,
    // Teclas cujo pressionar foi bloqueado por causa do Win. O soltar delas
    // também precisa ser bloqueado, mesmo que o Win já tenha sido solto.
    win_combo_keys: HashSet<u16>,
    modifiers: RecordingModifiers,
    // Teclas fisicamente pressionadas, independentemente de serem gravadas
    // pelo hook ou pelo fallback do webview.
    physical_down_keys: HashSet<u16>,
    down_buttons: HashSet<String>,
    scroll_remainder: i32,
    last_print_release: Option<Instant>,
    // Instante do "pressionar" do Print Screen gravado, usado para medir a
    // duração real do toque. Fica vazio quando só o key-up chega ao hook.
    print_press_at: Option<Instant>,
}

impl RecordingState {
    fn new() -> Self {
        Self {
            active: false,
            actions: Vec::new(),
            last: None,
            started: Instant::now(),
            down_keys: HashSet::new(),
            down_order: Vec::new(),
            win_combo_keys: HashSet::new(),
            modifiers: RecordingModifiers::default(),
            physical_down_keys: HashSet::new(),
            down_buttons: HashSet::new(),
            scroll_remainder: 0,
            last_print_release: None,
            print_press_at: None,
        }
    }

    fn push(&mut self, action: Action) {
        self.push_at(action, Instant::now());
    }

    fn push_at(&mut self, action: Action, now: Instant) {
        if let Some(last) = self.last {
            let elapsed = now.saturating_duration_since(last).as_millis() as u64;
            if elapsed >= 5 {
                if let Some(Action::Delay { ms, .. }) = self.actions.last_mut() {
                    *ms += elapsed;
                } else {
                    self.actions.push(Action::Delay {
                        ms: elapsed,
                        unit: Default::default(),
                    });
                }
            }
        }
        self.last = Some(now);
        self.actions.push(action);
    }

    /// Records a key transition using the instant when the physical event was
    /// observed. Keeping the timestamp in the caller lets the tests reproduce
    /// exact gaps. The synthetic Print pair is created on the release instant
    /// with a guaranteed PRINT_HOLD_DELAY_MS between press and release.
    fn record_key_at(&mut self, vk: u16, down: bool, now: Instant) {
        self.modifiers.update(vk, down);
        let is_print = is_print_screen(vk);
        let synth_print_down = if down {
            // A new press invalidates a previous release used for deduplication.
            self.last_print_release = None;
            if !self.down_keys.insert(vk) {
                return;
            }
            self.down_order.push(vk);
            false
        } else if self.down_keys.remove(&vk) {
            self.down_order.retain(|key| *key != vk);
            false
        } else if is_print {
            if let Some(last) = self.last_print_release {
                if now.saturating_duration_since(last)
                    < Duration::from_millis(PRINT_DUPLICATE_RELEASE_MS)
                {
                    return;
                }
            }
            true
        } else {
            return;
        };
        let id = keys::id_from_vk(vk);
        let label = keys::label_for_id(&id);
        // O Print Screen pode chegar ao hook apenas como key-up: o par é
        // criado no instante do key-up e não há duração real para medir.
        // Nesse caso, e também quando o toque medido for menor que o atraso
        // mínimo, entra uma etapa de atraso comum de PRINT_HOLD_DELAY_MS
        // entre "Pressionar" e "Soltar". Um toque medido maior é preservado.
        let print_hold = if is_print && !down {
            let measured = self
                .print_press_at
                .take()
                .map(|at| now.saturating_duration_since(at).as_millis() as u64)
                .unwrap_or(0);
            if synth_print_down || measured < PRINT_HOLD_DELAY_MS {
                Some(measured.max(PRINT_HOLD_DELAY_MS))
            } else {
                None
            }
        } else {
            None
        };
        if is_print && down {
            self.print_press_at = Some(now);
        }
        if synth_print_down {
            self.push_at(
                Action::Key {
                    id: id.clone(),
                    label: label.clone(),
                    down: true,
                },
                now,
            );
        }
        if let Some(ms) = print_hold {
            self.actions.push(Action::Delay {
                ms,
                unit: Default::default(),
            });
            self.last = Some(now);
            self.actions.push(Action::Key { id, label, down });
        } else {
            self.push_at(Action::Key { id, label, down }, now);
        }
        if is_print && !down {
            self.last_print_release = Some(now);
        }
    }

    /// Atualiza o estado próprio do teclado e decide se o evento deve ser
    /// bloqueado durante a gravação. Combinações com Win são consumidas por
    /// inteiro: o pressionar e o soltar da tecla de apoio não chegam ao
    /// sistema, então nenhum atalho do Windows é executado.
    fn apply_key_policy(&mut self, vk: u16, down: bool) -> bool {
        self.modifiers.update(vk, down);
        let is_win = is_win_key(vk);
        let win_down = self.modifiers.win_down();
        let mut suppress = is_win || is_alt_key(vk) || is_print_screen(vk);

        if down {
            let was_down = !self.physical_down_keys.insert(vk);
            if win_down && !is_win {
                // Se a tecla já estava pressionada antes do Win, o pressionar
                // chegou ao sistema e o soltar também precisa chegar; marcá-la
                // aqui deixaria a tecla presa no sistema.
                if !was_down {
                    self.win_combo_keys.insert(vk);
                }
                suppress = true;
            } else if self.win_combo_keys.contains(&vk) {
                // Repetição automática de uma tecla marcada, mesmo depois de
                // o Win ter sido solto.
                suppress = true;
            }
        } else {
            self.physical_down_keys.remove(&vk);
            if self.win_combo_keys.remove(&vk) {
                suppress = true;
            }
        }

        suppress
    }

    /// Completa os "soltar" de todas as teclas ainda pressionadas, na ordem
    /// inversa dos pressionares, para que a macro nunca fique com tecla presa.
    fn append_missing_releases(&mut self, now: Instant) {
        let pressed = std::mem::take(&mut self.down_order);
        for vk in pressed.into_iter().rev() {
            self.record_key_at(vk, false, now);
        }
    }
}

/// Sinal de cancelamento de uma execução de macro. O `Condvar` permite que
/// atrasos longos acordem imediatamente quando o usuário manda parar, em vez
/// de esperar o fim de um `sleep` não interrompível.
struct CancelToken {
    cancelled: AtomicBool,
    lock: Mutex<()>,
    condvar: Condvar,
}

impl CancelToken {
    fn new() -> Self {
        Self {
            cancelled: AtomicBool::new(false),
            lock: Mutex::new(()),
            condvar: Condvar::new(),
        }
    }

    fn cancel(&self) {
        // Seta a flag antes de pegar o lock. Se o worker já estiver prestes a
        // dormir, ele verá a flag ao adquirir o lock e não dormirá.
        if self.cancelled.swap(true, Ordering::SeqCst) {
            return;
        }
        let _guard = self.lock.lock().unwrap();
        self.condvar.notify_all();
    }

    fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::SeqCst)
    }

    /// Espera até `timeout` ou até o cancelamento. Retorna `true` quando
    /// cancelado. Acorda imediatamente no `notify_all`, sem polling.
    fn wait_cancelled(&self, timeout: Duration) -> bool {
        if self.is_cancelled() {
            return true;
        }
        let guard = self.lock.lock().unwrap();
        if self.is_cancelled() {
            return true;
        }
        let (guard, _) = self.condvar.wait_timeout(guard, timeout).unwrap();
        let cancelled = self.is_cancelled();
        drop(guard);
        cancelled
    }

    /// Blocks until the execution is cancelled, without timeout or polling.
    /// Used by infinite delays; `cancel()` wakes the condvar immediately.
    fn wait_cancelled_forever(&self) {
        let mut guard = self.lock.lock().unwrap();
        while !self.is_cancelled() {
            guard = self.condvar.wait(guard).unwrap();
        }
    }
}

/// Uma execução ativa. É indexada pelo ID da macro para garantir que acionar
/// a mesma macro de novo (por outro botão, tecla repetida ou tipo "Once") não
/// crie execuções acumuladas.
struct Execution {
    macro_id: String,
    macro_type: MacroType,
    cancel: Arc<CancelToken>,
    /// Identidade física da tecla/botão que iniciou a execução. Para o teclado
    /// é `keyboard:<scan code>:<estendida>`; para o mouse, `mouse:<botão>`.
    /// É usada para corresponder o soltar ao pressionar de forma robusta, mesmo
    /// quando o código virtual do soltar difere do do pressionar (por exemplo,
    /// alguns teclados numéricos).
    physical: String,
}

pub struct EngineShared {
    data: Arc<Mutex<AppData>>,
    recording: Mutex<RecordingState>,
    running: Mutex<HashMap<String, Arc<Execution>>>,
    running_changed: Condvar,
    pressed: Mutex<HashSet<String>>,
    paused: AtomicBool,
    pause_hotkey_down: AtomicBool,
    pause_shortcut: Mutex<PauseShortcut>,
    recording_hotkey_down: AtomicBool,
    recording_shortcut: Mutex<PauseShortcut>,
    pause_capture: Mutex<ShortcutCaptureState>,
    text_field_focused: AtomicBool,
    pause_hotkey_failure: Mutex<Option<PauseHotkeyFailure>>,
    recording_hotkey_failure: Mutex<Option<PauseHotkeyFailure>>,
    last_recording_hotkey_toggle: Mutex<Option<Instant>>,
    // Contexto de gravação reportado pelo frontend (editor aberto e modal
    // aberto) e origem da gravação atual (atalho global ou botão do editor).
    recording_editor_open: AtomicBool,
    recording_modal_open: AtomicBool,
    recording_via_shortcut: AtomicBool,
    recording_in_editor: AtomicBool,
    // Troca automática de perfil: bloqueio reportado pela interface
    // (edição/diálogos), primeira avaliação na abertura e ID do timer da
    // thread de hooks (SetTimer com hWnd nulo devolve um ID novo).
    auto_switch_blocked: AtomicBool,
    initial_auto_switch: AtomicBool,
    auto_switch_timer_id: AtomicUsize,
    // Persistência usada pela troca automática; `None` nos testes para nunca
    // tocar nos dados reais do usuário.
    profile_saver: Option<Arc<dyn Fn(&AppData) -> Result<(), String> + Send + Sync>>,
    // Modificadores do atalho rastreados pelo próprio hook. Complementam
    // GetAsyncKeyState, que em alguns drivers não reflete o estado durante o
    // callback de baixo nível.
    hotkey_ctrl_left: AtomicBool,
    hotkey_ctrl_right: AtomicBool,
    hotkey_shift_left: AtomicBool,
    hotkey_shift_right: AtomicBool,
    hotkey_alt_left: AtomicBool,
    hotkey_alt_right: AtomicBool,
    hotkey_win_left: AtomicBool,
    hotkey_win_right: AtomicBool,
    last_hotkey_toggle: Mutex<Option<Instant>>,
    hotkey_modifiers_until: Mutex<Option<Instant>>,
    app_hwnd: AtomicIsize,
    hook_thread_id: AtomicU32,
    // Eventos injetados recentemente pelo sistema, usados para não gravar o
    // mesmo evento quando o webview também o reporta como fallback.
    injected_keys: Mutex<Vec<(u16, bool, Instant)>>,
    injected_mouse: Mutex<Vec<(String, bool, Instant)>>,
    // Injeção de teclado/mouse. Em produção é `SendInput`; nos testes um
    // gravador de eventos.
    input: Arc<dyn InputSink>,
    // Notificação sonora de pausa/retomada. Sempre chamada de forma assíncrona.
    sound: Arc<dyn SoundSink>,
    // O `AppHandle` só é usado para emitir o evento de pausa ao frontend. Em
    // testes pode ser `None`; a lógica do gatilho não depende dele.
    app: Option<tauri::AppHandle>,
    // Autorreferência usada para clonar o `EngineShared` na thread de execução
    // sem depender do `ENGINE` estático, permitindo testar o gatilho
    // isoladamente.
    self_shared: OnceLock<Arc<EngineShared>>,
}

#[derive(Clone)]
pub struct Engine {
    shared: Arc<EngineShared>,
}

impl Engine {
    pub fn new(data: Arc<Mutex<AppData>>, app_hwnd: isize, app: tauri::AppHandle) -> Self {
        let (initial_shortcut, initial_recording_shortcut) = {
            let data = data.lock().unwrap();
            (
                data.pause_shortcut.clone(),
                data.recording_shortcut.clone(),
            )
        };
        let shared = Arc::new(EngineShared {
            data,
            recording: Mutex::new(RecordingState::new()),
            running: Mutex::new(HashMap::new()),
            running_changed: Condvar::new(),
            pressed: Mutex::new(HashSet::new()),
            paused: AtomicBool::new(false),
            pause_hotkey_down: AtomicBool::new(false),
            pause_shortcut: Mutex::new(initial_shortcut),
            recording_hotkey_down: AtomicBool::new(false),
            recording_shortcut: Mutex::new(initial_recording_shortcut),
            pause_capture: Mutex::new(ShortcutCaptureState::default()),
            text_field_focused: AtomicBool::new(false),
            pause_hotkey_failure: Mutex::new(None),
            recording_hotkey_failure: Mutex::new(None),
            last_recording_hotkey_toggle: Mutex::new(None),
            recording_editor_open: AtomicBool::new(false),
            recording_modal_open: AtomicBool::new(false),
            recording_via_shortcut: AtomicBool::new(false),
            recording_in_editor: AtomicBool::new(false),
            auto_switch_blocked: AtomicBool::new(false),
            initial_auto_switch: AtomicBool::new(false),
            auto_switch_timer_id: AtomicUsize::new(0),
            profile_saver: Some(Arc::new(|data| {
                crate::store::save_with_warnings(data)
                    .map(|_| ())
                    .map_err(|error| error.to_string())
            })),
            hotkey_ctrl_left: AtomicBool::new(false),
            hotkey_ctrl_right: AtomicBool::new(false),
            hotkey_shift_left: AtomicBool::new(false),
            hotkey_shift_right: AtomicBool::new(false),
            hotkey_alt_left: AtomicBool::new(false),
            hotkey_alt_right: AtomicBool::new(false),
            hotkey_win_left: AtomicBool::new(false),
            hotkey_win_right: AtomicBool::new(false),
            last_hotkey_toggle: Mutex::new(None),
            hotkey_modifiers_until: Mutex::new(None),
            app_hwnd: AtomicIsize::new(app_hwnd),
            hook_thread_id: AtomicU32::new(0),
            injected_keys: Mutex::new(Vec::new()),
            injected_mouse: Mutex::new(Vec::new()),
            input: Arc::new(SystemInput),
            sound: Arc::new(WindowsSound),
            app: Some(app),
            self_shared: OnceLock::new(),
        });
        let _ = shared.self_shared.set(shared.clone());
        let _ = ENGINE.set(shared.clone());
        Self { shared }
    }

    pub fn start(&self) {
        let shared = self.shared.clone();
        thread::spawn(move || {
            run_hooks(shared);
        });
    }

    pub fn set_paused(&self, paused: bool) {
        self.shared.set_paused(paused);
    }

    pub fn is_paused(&self) -> bool {
        self.shared.paused.load(Ordering::Relaxed)
    }

    /// Toca um som de teste (botão "Testar") no volume da linha correspondente.
    pub fn play_test_sound(&self, cue: Cue) {
        let volume = {
            let data = self.shared.data.lock().unwrap();
            match cue {
                Cue::Resume | Cue::Pause => data.sound_volume,
                Cue::MacroActivate | Cue::MacroDeactivate => data.macro_sound_volume,
                Cue::ProfileSwitch => data.profile_sound_volume,
                Cue::RecordingStart | Cue::RecordingStop | Cue::RecordingError => {
                    data.recording_sound_volume
                }
            }
        };
        sound::play_async(cue, volume);
    }

    /// Interrompe qualquer som de notificação em reprodução.
    pub fn stop_sound(&self) {
        self.shared.sound.stop();
    }

    /// Interrompe apenas sons de macro; Pausar/Retomar tem prioridade.
    pub fn stop_macro_sound(&self) {
        sound::stop_macro_async();
    }

    /// Interrompe apenas o som de troca de perfil em reprodução.
    pub fn stop_profile_sound(&self) {
        sound::stop_profile_async();
    }

    /// Interrompe apenas o som de gravação em reprodução.
    pub fn stop_recording_sound(&self) {
        sound::stop_recording_async();
    }

    /// Toca o som de troca de perfil quando o ID ativo realmente mudou. O
    /// chamador já deve ter parado as macros e atualizado o estado.
    pub fn notify_profile_changed(&self, changed: bool) {
        if changed {
            self.shared.play_profile_sound(true);
        }
    }

    /// Ativação forçada por criar/editar perfil com programa recém-vinculado:
    /// não cria override manual, para as macros e toca o som da troca.
    pub fn force_activate_profile(&self, previous_id: &str) {
        self.shared.activate_profile_after_link(previous_id);
    }

    pub fn start_recording(&self) {
        self.shared.start_recording();
        // Garante que o hook do Macrit esteja à frente do hook do WebView2
        // nesta gravação, para receber o key-down do Print Screen.
        self.refresh_keyboard_hook();
    }

    fn refresh_keyboard_hook(&self) {
        self.post_hook_message(REFRESH_KEYBOARD_HOOK_MSG);
    }

    fn post_hook_message(&self, message: u32) {
        let thread_id = self.shared.hook_thread_id.load(Ordering::Relaxed);
        if thread_id == 0 {
            return;
        }
        unsafe {
            let _ = PostThreadMessageW(thread_id, message, WPARAM(0), LPARAM(0));
        }
    }

    pub fn set_auto_switch_blocked(&self, blocked: bool) {
        self.shared.set_auto_switch_blocked(blocked);
    }

    pub fn stop_recording(&self, drop_stop_click: bool) -> Vec<Action> {
        let actions = self.shared.finish_recording(drop_stop_click);
        self.shared
            .recording_via_shortcut
            .store(false, Ordering::SeqCst);
        self.shared.recording_in_editor.store(false, Ordering::SeqCst);
        self.shared.post_hook_message(AUTO_SWITCH_RECHECK_MSG);
        actions
    }

    pub fn recording_status(&self) -> (bool, usize, Vec<Action>) {
        self.shared.recording_status()
    }

    /// Records a key reported by the webview. The global low-level hook also
    /// reports the same physical key; `record_key` and the shortcut capture
    /// deduplicate equal down/up transitions, so this is a safe fallback for
    /// when another low-level hook (e.g. the WebView2 one) consumes the event
    /// before ours while the Macrit window is focused. The same path is used
    /// by macro recording and by pause-shortcut capture.
    pub fn record_ui_key(&self, id: &str, down: bool) {
        self.shared.record_ui_key(id, down);
    }

    /// Fallback used by the webview to report mouse buttons while the Macrit
    /// window is focused. The global mouse hook normally captures them too;
    /// `record_mouse` deduplicates equal down/up transitions.
    pub fn record_ui_mouse(&self, button: &str, down: bool) {
        self.shared.record_ui_mouse(button, down);
    }

    pub fn stop_all(&self) {
        self.shared.stop_all();
    }

    /// Cancela tudo e espera (com limite) as threads soltarem as teclas/botões
    /// que ainda estejam pressionados. Usado ao fechar/sair do programa, quando
    /// o processo pode terminar logo depois.
    pub fn stop_all_and_wait(&self) {
        self.shared.stop_all();
        self.shared.wait_until_idle(Duration::from_millis(150));
    }

    pub fn set_pause_shortcut(&self, shortcut: PauseShortcut) {
        self.shared.set_pause_shortcut(shortcut);
    }

    pub fn set_recording_shortcut(&self, shortcut: PauseShortcut) {
        self.shared.set_recording_shortcut(shortcut);
    }

    pub fn set_pause_shortcut_focus(&self, text_field_focused: bool) {
        self.shared.set_text_field_focused(text_field_focused);
    }

    pub fn refresh_pause_hotkey(&self) {
        self.shared.request_pause_hotkey_sync();
    }

    pub fn refresh_recording_hotkey(&self) {
        self.shared.request_recording_hotkey_sync();
    }

    pub fn pause_hotkey_status(&self) -> crate::model::PauseHotkeyStatus {
        self.shared.pause_hotkey_status()
    }

    pub fn recording_hotkey_status(&self) -> crate::model::PauseHotkeyStatus {
        self.shared.recording_hotkey_status()
    }

    pub fn is_recording(&self) -> bool {
        self.shared.recording.lock().unwrap().active
    }

    pub fn set_recording_context(&self, editor_open: bool, modal_open: bool) {
        self.shared
            .recording_editor_open
            .store(editor_open, Ordering::SeqCst);
        self.shared
            .recording_modal_open
            .store(modal_open, Ordering::SeqCst);
    }

    pub fn start_pause_shortcut_capture(&self) -> PauseShortcutCaptureStatus {
        let status = self.shared.start_pause_shortcut_capture();
        // Coloca nosso hook à frente do hook do WebView2 durante a captura,
        // como já é feito no início da gravação de macros.
        self.refresh_keyboard_hook();
        status
    }

    pub fn cancel_pause_shortcut_capture(&self) -> PauseShortcutCaptureStatus {
        let status = self.shared.cancel_pause_shortcut_capture();
        self.shared.post_hook_message(AUTO_SWITCH_RECHECK_MSG);
        status
    }

    pub fn clear_pause_shortcut_capture(&self) {
        self.shared.clear_pause_shortcut_capture();
        self.shared.post_hook_message(AUTO_SWITCH_RECHECK_MSG);
    }

    pub fn clear_recording_shortcut_capture(&self) {
        self.clear_pause_shortcut_capture();
    }

    pub fn pause_shortcut_capture_status(&self) -> PauseShortcutCaptureStatus {
        self.shared.pause_shortcut_capture_status()
    }
}

pub(crate) fn is_this_process_window(hwnd: HWND) -> bool {
    if hwnd.0.is_null() {
        return false;
    }
    unsafe {
        // O conteúdo do WebView2 pertence a um processo separado
        // (msedgewebview2.exe). Subir até a janela raiz garante que a
        // comparação use a janela do próprio Macrit.
        let root = GetAncestor(hwnd, GA_ROOT);
        let target = if root.0.is_null() { hwnd } else { root };
        let mut pid = 0u32;
        GetWindowThreadProcessId(target, Some(&mut pid));
        pid != 0 && pid == GetCurrentProcessId()
    }
}

impl EngineShared {
    fn post_hook_message(&self, message: u32) {
        let thread_id = self.hook_thread_id.load(Ordering::Relaxed);
        if thread_id == 0 {
            return;
        }
        unsafe {
            let _ = PostThreadMessageW(thread_id, message, WPARAM(0), LPARAM(0));
        }
    }

    fn set_auto_switch_blocked(&self, blocked: bool) {
        self.auto_switch_blocked.store(blocked, Ordering::SeqCst);
        self.post_hook_message(AUTO_SWITCH_RECHECK_MSG);
    }

    fn auto_switch_blocked_now(&self) -> bool {
        self.auto_switch_blocked.load(Ordering::SeqCst)
            || self.recording.lock().unwrap().active
            || self.capture_active()
    }

    fn play_profile_sound(&self, play: bool) {
        if !play {
            return;
        }
        let volume = self.data.lock().unwrap().profile_sound_volume;
        if volume > 0 {
            self.sound.play(Cue::ProfileSwitch, volume);
        }
    }

    fn play_recording_sound(&self, cue: Cue) {
        let volume = self.data.lock().unwrap().recording_sound_volume;
        if volume > 0 {
            self.sound.play(cue, volume);
        }
    }

    fn emit_recording_event(&self, event: &str, payload: serde_json::Value) {
        let Some(app) = &self.app else {
            return;
        };
        let _ = app.emit(event, payload);
    }

    fn toggle_recording_from_shortcut(&self) {
        if self.recording.lock().unwrap().active {
            self.stop_recording_from_shortcut();
        } else {
            self.start_recording_from_shortcut();
        }
    }

    fn start_recording_from_shortcut(&self) {
        let has_profile = {
            let data = self.data.lock().unwrap();
            data.profiles
                .iter()
                .any(|profile| profile.id == data.active_profile_id)
        };
        if !has_profile {
            self.play_recording_sound(Cue::RecordingError);
            self.emit_recording_event(
                "recording-shortcut-error",
                serde_json::json!({ "reason": "noProfile" }),
            );
            return;
        }
        if self.capture_active() || self.recording_modal_open.load(Ordering::SeqCst) {
            self.play_recording_sound(Cue::RecordingError);
            self.emit_recording_event(
                "recording-shortcut-error",
                serde_json::json!({ "reason": "blocked" }),
            );
            return;
        }
        let editor = self.recording_editor_open.load(Ordering::SeqCst);
        self.start_recording();
        self.recording_via_shortcut.store(true, Ordering::SeqCst);
        self.recording_in_editor.store(editor, Ordering::SeqCst);
        self.play_recording_sound(Cue::RecordingStart);
        self.emit_recording_event(
            "recording-shortcut-started",
            serde_json::json!({ "editor": editor }),
        );
    }

    fn stop_recording_from_shortcut(&self) {
        let editor = self.recording_in_editor.load(Ordering::SeqCst);
        self.recording_via_shortcut.store(false, Ordering::SeqCst);
        self.halt_recording_inner(false);
        self.play_recording_sound(Cue::RecordingStop);
        self.emit_recording_event(
            "recording-shortcut-stopped",
            serde_json::json!({ "editor": editor }),
        );
    }

    pub(crate) fn activate_profile_after_link(&self, previous_id: &str) {
        self.stop_all();
        let current = self.data.lock().unwrap().active_profile_id.clone();
        self.play_profile_sound(previous_id != current);
    }

    fn emit_profile_state(&self, profile_id: &str, switched: bool) {
        let Some(app) = &self.app else {
            return;
        };
        let name = self
            .data
            .lock()
            .unwrap()
            .profiles
            .iter()
            .find(|profile| profile.id == profile_id)
            .map(|profile| profile.name.clone())
            .unwrap_or_default();
        let _ = app.emit(
            "profile-switched",
            serde_json::json!({
                "profileId": profile_id,
                "profileName": name,
                "switched": switched,
            }),
        );
    }

    /// Avalia e aplica a troca automática usando apenas o estado atual. Os
    /// parâmetros permitem testar a regra sem depender da janela real.
    #[cfg(test)]
    pub(crate) fn apply_auto_switch(
        &self,
        foreground_program: Option<&str>,
        app_in_foreground: bool,
    ) -> bool {
        self.apply_auto_switch_with_sound(foreground_program, app_in_foreground, true)
    }

    pub(crate) fn apply_auto_switch_with_sound(
        &self,
        foreground_program: Option<&str>,
        app_in_foreground: bool,
        play_sound: bool,
    ) -> bool {
        let (profiles, active, manual, enabled) = {
            let data = self.data.lock().unwrap();
            (
                data.profiles.clone(),
                data.active_profile_id.clone(),
                data.manual_profile_id.clone(),
                data.auto_switch_profiles,
            )
        };
        if !enabled {
            return false;
        }
        let blocked = self.auto_switch_blocked_now();
        let Some(target) = profile_switch::evaluate_focus(
            &profiles,
            &manual,
            foreground_program,
            app_in_foreground,
            blocked,
        ) else {
            return false;
        };
        if app_in_foreground || blocked || target == active {
            return false;
        }
        if !profiles.iter().any(|profile| profile.id == target) {
            return false;
        }

        let mut data = self.data.lock().unwrap();
        // Revalida depois de obter o lock: o usuário pode ter trocado de
        // perfil manualmente enquanto o timer disparava.
        if self.auto_switch_blocked_now()
            || !data.auto_switch_profiles
            || data.active_profile_id == target
            || data.active_profile_id != active
            || !data.profiles.iter().any(|profile| profile.id == target)
        {
            return false;
        }
        data.active_profile_id = target.clone();
        if let Some(saver) = &self.profile_saver {
            if let Err(error) = saver(&data) {
                data.active_profile_id = active;
                eprintln!("[macrit] nao foi possivel salvar a troca automatica de perfil: {error}");
                return false;
            }
        }
        drop(data);
        // Mesmo caminho da troca manual: para macros e solta teclas; o estado
        // de pausa do motor não é alterado.
        self.stop_all();
        self.play_profile_sound(play_sound);
        self.emit_profile_state(&target, true);
        true
    }

    fn start_recording(&self) {
        let mut rec = self.recording.lock().unwrap();
        *rec = RecordingState::new();
        rec.active = true;
        drop(rec);
        self.recording_via_shortcut.store(false, Ordering::SeqCst);
        self.recording_in_editor
            .store(self.recording_editor_open.load(Ordering::SeqCst), Ordering::SeqCst);
    }

    fn recording_status(&self) -> (bool, usize, Vec<Action>) {
        // Clona sob o lock (operação curta) e só depois aplica a remoção do
        // clique final, para não prender o hook enquanto monta a prévia.
        let (active, mut actions) = {
            let rec = self.recording.lock().unwrap();
            (rec.active, rec.actions.clone())
        };
        if active {
            // Enquanto grava, a prévia usa a mesma regra do botão "Parar":
            // o clique final em M1 (e os atrasos em volta dele) não aparece.
            // Se o F9 encerrar a captura (active=false), o stop_recording não
            // descarta clique nenhum e a prévia passa a mostrar o estado real.
            remove_trailing_primary_click(&mut actions);
        }
        let count = actions.len();
        (active, count, actions)
    }

    fn stop_all(&self) {
        self.pressed.lock().unwrap().clear();
        // Clona os Arcs antes de cancelar para não segurar o lock enquanto os
        // workers acordam e tentam remover suas entradas.
        let executions: Vec<Arc<Execution>> =
            self.running.lock().unwrap().values().cloned().collect();
        for execution in executions {
            execution.cancel.cancel();
        }
    }

    /// Remove uma execução do registro somente se ainda for a mesma instância.
    /// Uma nova execução da mesma macro pode ter começado antes de a antiga
    /// terminar, e ela não pode ser removida por engano.
    fn remove_execution(&self, execution: &Arc<Execution>) {
        let mut running = self.running.lock().unwrap();
        if let Some(existing) = running.get(&execution.macro_id) {
            if Arc::ptr_eq(existing, execution) {
                running.remove(&execution.macro_id);
            }
        }
        if running.is_empty() {
            self.running_changed.notify_all();
        }
    }

    fn finish_execution(&self, execution: &Arc<Execution>) {
        self.remove_execution(execution);
    }

    fn wait_until_idle(&self, timeout: Duration) {
        let deadline = Instant::now() + timeout;
        let mut running = self.running.lock().unwrap();
        while !running.is_empty() {
            let now = Instant::now();
            if now >= deadline {
                break;
            }
            let (guard, _) = self
                .running_changed
                .wait_timeout(running, deadline - now)
                .unwrap();
            running = guard;
        }
    }

    /// Ponto único de mudança do estado pausado/ativo (atalho global, botão
    /// Pausar e menu da bandeja). Só toca a notificação quando o estado
    /// realmente muda e o volume não é zero.
    fn set_paused(&self, paused: bool) {
        let was_paused = self.paused.swap(paused, Ordering::SeqCst);
        if was_paused == paused {
            return;
        }
        if paused {
            self.stop_all();
        }
        let volume = self.data.lock().unwrap().sound_volume;
        if volume == 0 {
            self.sound.stop();
        } else {
            let cue = if paused { Cue::Pause } else { Cue::Resume };
            self.sound.play(cue, volume);
        }
        if let Some(app) = &self.app {
            let _ = app.emit("engine-paused", paused);
        }
    }

    fn toggle_paused(&self) {
        let paused = !self.paused.load(Ordering::Relaxed);
        self.set_paused(paused);
    }

    fn pause_shortcut_value(&self) -> PauseShortcut {
        self.pause_shortcut.lock().unwrap().clone()
    }

    fn recording_shortcut_value(&self) -> PauseShortcut {
        self.recording_shortcut.lock().unwrap().clone()
    }

    fn pause_hotkey_status(&self) -> crate::model::PauseHotkeyStatus {
        Self::hotkey_status_from(&self.pause_hotkey_failure, "pauseShortcut.errorRegisterFailed")
    }

    fn recording_hotkey_status(&self) -> crate::model::PauseHotkeyStatus {
        Self::hotkey_status_from(
            &self.recording_hotkey_failure,
            "recordingShortcut.errorRegisterFailed",
        )
    }

    fn hotkey_status_from(
        failure: &Mutex<Option<PauseHotkeyFailure>>,
        error_key: &str,
    ) -> crate::model::PauseHotkeyStatus {
        let failure = failure.lock().unwrap();
        match failure.as_ref() {
            Some(failure) => crate::model::PauseHotkeyStatus {
                failed: true,
                shortcut: Some(failure.shortcut.clone()),
                error: Some(error_key.to_string()),
            },
            None => crate::model::PauseHotkeyStatus {
                failed: false,
                shortcut: None,
                error: None,
            },
        }
    }

    fn request_pause_hotkey_sync(&self) {
        self.post_hook_message(PAUSE_HOTKEY_CHANGED_MSG);
    }

    fn request_recording_hotkey_sync(&self) {
        self.post_hook_message(RECORDING_HOTKEY_CHANGED_MSG);
    }

    fn set_text_field_focused(&self, focused: bool) {
        self.text_field_focused.store(focused, Ordering::Relaxed);
        // Window focus/blur also calls this with the same text-field value:
        // the actual foreground state is read when the hook thread syncs.
        self.request_pause_hotkey_sync();
        self.request_recording_hotkey_sync();
    }

    fn set_pause_shortcut(&self, shortcut: PauseShortcut) {
        {
            let mut current = self.pause_shortcut.lock().unwrap();
            if *current == shortcut {
                return;
            }
            *current = shortcut;
        }
        self.pause_hotkey_failure.lock().unwrap().take();
        self.pause_hotkey_down.store(false, Ordering::Relaxed);
        self.request_pause_hotkey_sync();
    }

    fn set_recording_shortcut(&self, shortcut: PauseShortcut) {
        {
            let mut current = self.recording_shortcut.lock().unwrap();
            if *current == shortcut {
                return;
            }
            *current = shortcut;
        }
        self.recording_hotkey_failure.lock().unwrap().take();
        self.recording_hotkey_down.store(false, Ordering::Relaxed);
        self.request_recording_hotkey_sync();
    }

    fn capture_active(&self) -> bool {
        self.pause_capture.lock().unwrap().active
    }

    /// A single printable key while a text field of the Macrit window is
    /// focused must type instead of toggling pause/resume. The hotkey is
    /// unregistered in that state, and the low-level hook also lets the event
    /// pass through so the field receives the character. When another hook
    /// (e.g. WebView2) consumes the key first, `RegisterHotKey` delivers
    /// `WM_HOTKEY` instead; a focused text field is unregistered precisely so
    /// that does not happen there.
    fn handle_pause_shortcut_key(
        &self,
        vk: u16,
        id: &str,
        down: bool,
        recording: bool,
        from_hook: bool,
    ) -> Option<bool> {
        let shortcut = self.pause_shortcut_value();
        if keys::is_mouse_button(&shortcut.key) || id != shortcut.key {
            return None;
        }
        if from_hook
            && pause_shortcut_passes_through_text_field(
                &shortcut,
                id,
                self.app_is_foreground(),
                self.text_field_focused.load(Ordering::Relaxed),
            )
        {
            if !down {
                self.pause_hotkey_down.store(false, Ordering::Relaxed);
            }
            return Some(false);
        }
        let mut hit = false;
        if down {
            if self.pause_shortcut_modifiers_match(&shortcut) {
                hit = true;
                if !self.pause_hotkey_down.swap(true, Ordering::Relaxed) {
                    if recording {
                        self.drop_hotkey_modifier_actions();
                    }
                    self.request_pause_toggle();
                }
            }
        } else if self.pause_hotkey_down.swap(false, Ordering::Relaxed) {
            hit = true;
        }
        if !hit {
            return None;
        }
        if shortcut.has_modifiers() {
            return Some(true);
        }
        if recording {
            let _ = self.handle_recording_key(vk, down);
        }
        Some(false)
    }

    fn handle_pause_shortcut_mouse(
        &self,
        button: &str,
        down: bool,
        recording: bool,
    ) -> Option<bool> {
        let shortcut = self.pause_shortcut_value();
        if !keys::is_mouse_button(&shortcut.key) || shortcut.key != button {
            return None;
        }
        let mut hit = false;
        if down {
            if self.pause_shortcut_modifiers_match(&shortcut) {
                hit = true;
                if !self.pause_hotkey_down.swap(true, Ordering::Relaxed) {
                    if recording {
                        self.drop_hotkey_modifier_actions();
                    }
                    self.request_pause_toggle();
                }
            }
        } else if self.pause_hotkey_down.swap(false, Ordering::Relaxed) {
            hit = true;
        }
        if !hit {
            return None;
        }
        if shortcut.has_modifiers() {
            return Some(true);
        }
        Some(false)
    }

    fn handle_recording_shortcut_key(
        &self,
        _vk: u16,
        id: &str,
        down: bool,
        recording: bool,
        from_hook: bool,
    ) -> Option<bool> {
        let shortcut = self.recording_shortcut_value();
        if keys::is_mouse_button(&shortcut.key) || id != shortcut.key {
            return None;
        }
        if from_hook
            && pause_shortcut_passes_through_text_field(
                &shortcut,
                id,
                self.app_is_foreground(),
                self.text_field_focused.load(Ordering::Relaxed),
            )
        {
            if !down {
                self.recording_hotkey_down.store(false, Ordering::Relaxed);
            }
            return Some(false);
        }
        let mut hit = false;
        if down {
            if self.pause_shortcut_modifiers_match(&shortcut) {
                hit = true;
                if !self.recording_hotkey_down.swap(true, Ordering::Relaxed) {
                    if recording {
                        self.drop_hotkey_modifier_actions();
                    }
                    self.request_recording_toggle();
                }
            }
        } else if self.recording_hotkey_down.swap(false, Ordering::Relaxed) {
            hit = true;
        }
        if !hit {
            return None;
        }
        if shortcut.has_modifiers() {
            return Some(true);
        }
        Some(false)
    }

    fn handle_recording_shortcut_mouse(
        &self,
        button: &str,
        down: bool,
        recording: bool,
    ) -> Option<bool> {
        let shortcut = self.recording_shortcut_value();
        if !keys::is_mouse_button(&shortcut.key) || shortcut.key != button {
            return None;
        }
        let mut hit = false;
        if down {
            if self.pause_shortcut_modifiers_match(&shortcut) {
                hit = true;
                if !self.recording_hotkey_down.swap(true, Ordering::Relaxed) {
                    if recording {
                        self.drop_hotkey_modifier_actions();
                    }
                    self.request_recording_toggle();
                }
            }
        } else if self.recording_hotkey_down.swap(false, Ordering::Relaxed) {
            hit = true;
        }
        if !hit {
            return None;
        }
        if shortcut.has_modifiers() {
            return Some(true);
        }
        Some(false)
    }

    fn request_recording_toggle(&self) {
        if self.recording_shortcut_value().has_modifiers() {
            self.mark_hotkey_modifiers();
        }
        let now = Instant::now();
        {
            let mut last = self.last_recording_hotkey_toggle.lock().unwrap();
            if let Some(previous) = *last {
                if now.duration_since(previous) < Duration::from_millis(700) {
                    return;
                }
            }
            *last = Some(now);
        }
        self.toggle_recording_from_shortcut();
    }

    fn record_ui_key(&self, id: &str, down: bool) {
        let Some(vk) = keys::vk_from_id(id) else {
            return;
        };
        self.track_hotkey_modifier(vk, down);
        if self.capture_active() {
            // O mesmo evento pode chegar pelo hook global e pelo fallback do
            // webview; `handle_capture_keyboard` deduplica pelo id pressionado.
            if self.take_recent_injected_key(vk, down) {
                return;
            }
            self.handle_capture_keyboard(vk, id, down);
            return;
        }
        // Ainda consome o soltar do Esc que cancelou a captura pelo hook.
        if self.handle_capture_keyboard(vk, id, down) {
            return;
        }
        // Mesmo evento que o hook acabou de ver como injetado (por exemplo, o
        // Ctrl fantasma do Windows): não é uma tecla física.
        if self.take_recent_injected_key(vk, down) {
            return;
        }
        let recording = self.recording.lock().unwrap().active;
        if self
            .handle_pause_shortcut_key(vk, id, down, recording, false)
            .is_some()
        {
            return;
        }
        if self
            .handle_recording_shortcut_key(vk, id, down, recording, false)
            .is_some()
        {
            return;
        }
        self.record_key(vk, down);
    }

    fn record_ui_mouse(&self, button: &str, down: bool) {
        if !keys::is_mouse_button(button) {
            return;
        }
        if self.capture_active() {
            self.handle_capture_mouse(button, down, false);
            return;
        }
        if self.take_recent_injected_mouse(button, down) {
            return;
        }
        let recording = self.recording.lock().unwrap().active;
        if self
            .handle_pause_shortcut_mouse(button, down, recording)
            .is_some()
        {
            return;
        }
        if self
            .handle_recording_shortcut_mouse(button, down, recording)
            .is_some()
        {
            return;
        }
        self.record_mouse(button, down);
    }

    fn seed_capture_modifiers() -> RecordingModifiers {
        let mut modifiers = RecordingModifiers::default();
        // Modifiers may already be held when capture starts (for example,
        // holding Ctrl while activating "Alterar"). Seed each physical side
        // from the current state so releasing it later clears the right slot
        // instead of leaving a phantom modifier in the candidate.
        for vk in [
            VK_LCONTROL.0,
            VK_RCONTROL.0,
            VK_LSHIFT.0,
            VK_RSHIFT.0,
            VK_LMENU.0,
            VK_RMENU.0,
            VK_LWIN.0,
            VK_RWIN.0,
        ] {
            if unsafe { GetAsyncKeyState(vk as i32) < 0 } {
                modifiers.update(vk, true);
            }
        }
        modifiers
    }

    fn start_pause_shortcut_capture(&self) -> PauseShortcutCaptureStatus {
        let mut cap = self.pause_capture.lock().unwrap();
        *cap = ShortcutCaptureState {
            active: true,
            modifiers: Self::seed_capture_modifiers(),
            ..ShortcutCaptureState::default()
        };
        self.pause_hotkey_down.store(false, Ordering::Relaxed);
        let status = self.capture_status_locked(&cap);
        drop(cap);
        self.request_pause_hotkey_sync();
        self.request_recording_hotkey_sync();
        status
    }

    fn cancel_pause_shortcut_capture(&self) -> PauseShortcutCaptureStatus {
        let mut cap = self.pause_capture.lock().unwrap();
        if cap.active {
            cap.active = false;
            cap.main_down.clear();
            cap.pressed_key = None;
            cap.candidate_snapshot = None;
            cap.candidate = None;
            cap.error = None;
            cap.ended = Some("cancelled".into());
            cap.attempt_started = false;
            cap.attempt_win = false;
            cap.modifiers = RecordingModifiers::default();
            cap.swallow_escape_release = false;
        }
        let status = self.capture_status_locked(&cap);
        drop(cap);
        self.request_pause_hotkey_sync();
        self.request_recording_hotkey_sync();
        status
    }

    fn clear_pause_shortcut_capture(&self) {
        *self.pause_capture.lock().unwrap() = ShortcutCaptureState::default();
        self.request_pause_hotkey_sync();
        self.request_recording_hotkey_sync();
    }

    fn pause_shortcut_capture_status(&self) -> PauseShortcutCaptureStatus {
        let cap = self.pause_capture.lock().unwrap();
        self.capture_status_locked(&cap)
    }

    fn capture_status_locked(&self, cap: &ShortcutCaptureState) -> PauseShortcutCaptureStatus {
        PauseShortcutCaptureStatus {
            active: cap.active,
            pressed: if cap.active {
                Some(cap.pressed())
            } else {
                None
            },
            error: cap.error.clone(),
            candidate: cap.candidate.clone(),
            ended: cap.ended.clone(),
        }
    }

    fn finalize_capture_attempt(&self, cap: &mut ShortcutCaptureState) {
        if !cap.attempt_started {
            return;
        }
        cap.attempt_started = false;
        let win = cap.attempt_win;
        cap.attempt_win = false;
        let Some((shortcut, snapshot_win)) = cap.candidate_snapshot.take() else {
            cap.main_down.clear();
            cap.pressed_key = None;
            cap.candidate = None;
            cap.error = Some(
                if win {
                    "pauseShortcut.errorForbiddenWin"
                } else {
                    "pauseShortcut.errorModifierOnly"
                }
                .into(),
            );
            return;
        };
        cap.main_down.clear();
        cap.pressed_key = None;
        if win || snapshot_win {
            cap.error = Some("pauseShortcut.errorForbiddenWin".into());
            return;
        }
        match validate_pause_shortcut(&shortcut) {
            Ok(()) => {
                cap.active = false;
                cap.candidate = Some(shortcut);
                cap.error = None;
                cap.ended = Some("captured".into());
                self.request_pause_hotkey_sync();
            }
            Err(code) => {
                cap.candidate = None;
                cap.error = Some(code.to_string());
            }
        }
    }

    fn capture_all_released(cap: &ShortcutCaptureState) -> bool {
        !cap.modifiers.ctrl_down()
            && !cap.modifiers.alt_down()
            && !cap.modifiers.shift_down()
            && !cap.modifiers.win_down()
            && cap.main_down.is_empty()
    }

    fn handle_capture_keyboard(&self, vk: u16, id: &str, down: bool) -> bool {
        let mut cap = self.pause_capture.lock().unwrap();
        if !cap.active {
            if vk == 0x1B && !down && cap.swallow_escape_release {
                cap.swallow_escape_release = false;
                return true;
            }
            return false;
        }
        if is_capture_modifier_vk(vk) {
            if down {
                cap.error = None;
                cap.ended = None;
                cap.attempt_started = true;
                if is_win_key(vk) {
                    cap.attempt_win = true;
                }
            }
            cap.modifiers.update(vk, down);
        } else if vk == 0x1B
            && down
            && !cap.modifiers.ctrl_down()
            && !cap.modifiers.alt_down()
            && !cap.modifiers.shift_down()
            && !cap.modifiers.win_down()
        {
            cap.active = false;
            cap.main_down.clear();
            cap.pressed_key = None;
            cap.candidate_snapshot = None;
            cap.candidate = None;
            cap.error = None;
            cap.ended = Some("cancelled".into());
            cap.attempt_started = false;
            cap.attempt_win = false;
            cap.swallow_escape_release = true;
            self.request_pause_hotkey_sync();
            return true;
        } else if down {
            cap.error = None;
            cap.ended = None;
            cap.candidate = None;
            cap.attempt_started = true;
            if cap.modifiers.win_down() {
                cap.attempt_win = true;
            }
            if !cap.main_down.contains(id) {
                cap.main_down.insert(id.to_string());
                if cap.pressed_key.is_none() {
                    cap.pressed_key = Some(id.to_string());
                }
                if cap.candidate_snapshot.is_none() {
                    let shortcut = PauseShortcut {
                        ctrl: cap.modifiers.ctrl_down(),
                        alt: cap.modifiers.alt_down(),
                        shift: cap.modifiers.shift_down(),
                        key: id.to_string(),
                    };
                    cap.candidate_snapshot = Some((shortcut, cap.modifiers.win_down()));
                }
            }
        } else {
            cap.main_down.remove(id);
            if cap.pressed_key.as_deref() == Some(id) {
                cap.pressed_key = cap.main_down.iter().next().cloned();
            }
        }
        if Self::capture_all_released(&cap) {
            self.finalize_capture_attempt(&mut cap);
        }
        true
    }

    fn handle_capture_mouse(&self, button: &str, down: bool, over_app: bool) -> Option<bool> {
        let mut cap = self.pause_capture.lock().unwrap();
        if !cap.active {
            return None;
        }
        // Durante a captura, o clique primário sobre a janela do Macrit é
        // deixado para o webview para que o botão "Cancelar" funcione. O
        // frontend bloqueia o resto da interface e devolve o evento por
        // `record_ui_mouse`, preservando a regra que proíbe M1 como atalho.
        if over_app && button == "M1" {
            return Some(false);
        }
        if down {
            cap.error = None;
            cap.ended = None;
            cap.candidate = None;
            cap.attempt_started = true;
            if !cap.main_down.contains(button) {
                cap.main_down.insert(button.to_string());
                if cap.pressed_key.is_none() {
                    cap.pressed_key = Some(button.to_string());
                }
                if cap.candidate_snapshot.is_none() {
                    let shortcut = PauseShortcut {
                        ctrl: cap.modifiers.ctrl_down(),
                        alt: cap.modifiers.alt_down(),
                        shift: cap.modifiers.shift_down(),
                        key: button.to_string(),
                    };
                    cap.candidate_snapshot = Some((shortcut, cap.modifiers.win_down()));
                }
            }
        } else {
            cap.main_down.remove(button);
            if cap.pressed_key.as_deref() == Some(button) {
                cap.pressed_key = cap.main_down.iter().next().cloned();
            }
        }
        if Self::capture_all_released(&cap) {
            self.finalize_capture_attempt(&mut cap);
        }
        Some(true)
    }

    /// Both the low-level hook and `WM_HOTKEY` can observe the same physical
    /// key press. Only the first observation within the guard window toggles;
    /// the other is ignored so Ctrl+Shift+M never pauses and immediately
    /// resumes.
    fn mark_hotkey_modifiers(&self) {
        let until = Instant::now() + Duration::from_millis(1000);
        *self.hotkey_modifiers_until.lock().unwrap() = Some(until);
    }

    fn request_pause_toggle(&self) {
        // Mark the chord before doing any work so the recorder never stores
        // its modifiers, even when the event arrives through `WM_HOTKEY`.
        if self.pause_shortcut_value().has_modifiers() {
            self.mark_hotkey_modifiers();
        }
        let now = Instant::now();
        {
            let mut last = self.last_hotkey_toggle.lock().unwrap();
            if let Some(previous) = *last {
                if now.duration_since(previous) < Duration::from_millis(700) {
                    return;
                }
            }
            *last = Some(now);
        }
        // Stopping macros and emitting the frontend event must not run inside
        // the low-level hook callback: a slow callback makes Windows silently
        // remove the hook. The worker keeps the callback immediate.
        let shared = self.clone_shared_for_thread();
        thread::spawn(move || shared.toggle_paused());
    }

    fn hotkey_modifiers_suppressed(&self) -> bool {
        let now = Instant::now();
        self.hotkey_modifiers_until
            .lock()
            .unwrap()
            .map(|until| now < until)
            .unwrap_or(false)
    }

    fn app_is_foreground(&self) -> bool {
        unsafe {
            let foreground = GetForegroundWindow();
            if foreground.0.is_null() {
                return false;
            }
            let expected = self.app_hwnd.load(Ordering::Relaxed);
            if expected != 0 && foreground.0 as isize == expected {
                return true;
            }
            // O WebView2 pode expor a janela em foco como filha da janela
            // principal. Comparar o processo dono da janela em primeiro plano
            // evita que o Macrit se considere "em segundo plano" nesse caso.
            is_this_process_window(foreground)
        }
    }

    /// Stops capturing new input but keeps the actions collected so far.
    /// Used by the F9 hotkey, which only signals the frontend that recording
    /// ended. The actions are handed over by the subsequent `stop_recording`
    /// call (the frontend polls `recording_status`).
    fn halt_recording(&self) {
        self.halt_recording_inner(false);
    }

    fn halt_recording_inner(&self, drop_stop_click: bool) {
        let mut rec = self.recording.lock().unwrap();
        rec.active = false;
        // O clique em "Parar" precisa continuar sendo o último evento para ser
        // removido; os "soltar" automáticos entram depois dele.
        if drop_stop_click {
            remove_trailing_primary_click(&mut rec.actions);
        }
        // Antes de liberar o estado, completa os "soltar" das teclas que ainda
        // estavam pressionadas quando o usuário parou (F9 ou botão Parar).
        rec.append_missing_releases(Instant::now());
        rec.last = None;
        rec.down_keys.clear();
        rec.down_order.clear();
        rec.win_combo_keys.clear();
        rec.modifiers = RecordingModifiers::default();
        rec.physical_down_keys.clear();
        rec.down_buttons.clear();
        rec.scroll_remainder = 0;
        rec.print_press_at = None;
    }

    fn finish_recording(&self, drop_stop_click: bool) -> Vec<Action> {
        self.halt_recording_inner(drop_stop_click);
        let mut rec = self.recording.lock().unwrap();
        std::mem::take(&mut rec.actions)
    }

    /// Guarda um evento injetado para que o fallback do webview não o grave.
    /// O hook ignora injeções (inclusive as do próprio Macrit), mas o webview
    /// pode recebê-las e reportá-las como se fossem teclas físicas.
    fn note_injected_key(&self, vk: u16, down: bool) {
        let now = Instant::now();
        let mut events = self.injected_keys.lock().unwrap();
        events.retain(|(_, _, at)| {
            now.saturating_duration_since(*at) < Duration::from_millis(INJECTED_FALLBACK_WINDOW_MS)
        });
        events.push((vk, down, now));
    }

    fn take_recent_injected_key(&self, vk: u16, down: bool) -> bool {
        let now = Instant::now();
        let mut events = self.injected_keys.lock().unwrap();
        events.retain(|(_, _, at)| {
            now.saturating_duration_since(*at) < Duration::from_millis(INJECTED_FALLBACK_WINDOW_MS)
        });
        if let Some(index) = events
            .iter()
            .rposition(|(key, is_down, _)| *key == vk && *is_down == down)
        {
            events.remove(index);
            true
        } else {
            false
        }
    }

    fn note_injected_mouse(&self, button: &str, down: bool) {
        let now = Instant::now();
        let mut events = self.injected_mouse.lock().unwrap();
        events.retain(|(_, _, at)| {
            now.saturating_duration_since(*at) < Duration::from_millis(INJECTED_FALLBACK_WINDOW_MS)
        });
        events.push((button.to_string(), down, now));
    }

    fn take_recent_injected_mouse(&self, button: &str, down: bool) -> bool {
        let now = Instant::now();
        let mut events = self.injected_mouse.lock().unwrap();
        events.retain(|(_, _, at)| {
            now.saturating_duration_since(*at) < Duration::from_millis(INJECTED_FALLBACK_WINDOW_MS)
        });
        if let Some(index) = events
            .iter()
            .rposition(|(b, is_down, _)| b == button && *is_down == down)
        {
            events.remove(index);
            true
        } else {
            false
        }
    }

    fn handle_recording_key(&self, vk: u16, down: bool) -> bool {
        let mut rec = self.recording.lock().unwrap();
        if !rec.active {
            return false;
        }
        rec.apply_key_policy(vk, down)
    }

    fn record_key(&self, vk: u16, down: bool) {
        let mut rec = self.recording.lock().unwrap();
        if !rec.active {
            return;
        }
        rec.modifiers.update(vk, down);
        // The webview fallback may deliver the chord modifiers after the hook
        // already recognised Ctrl+Shift+M. Never let them into the macro.
        if Self::is_hotkey_modifier_key(vk)
            && (self.pause_hotkey_down.load(Ordering::Relaxed)
                || self.recording_hotkey_down.load(Ordering::Relaxed)
                || self.hotkey_modifiers_suppressed())
        {
            if !down {
                rec.down_keys.remove(&vk);
            }
            return;
        }
        if rec.started.elapsed() < Duration::from_millis(200) {
            return;
        }
        rec.record_key_at(vk, down, Instant::now());
    }

    fn record_mouse(&self, button: &str, down: bool) {
        let mut rec = self.recording.lock().unwrap();
        if !rec.active {
            return;
        }
        if rec.started.elapsed() < Duration::from_millis(200) {
            return;
        }
        if down {
            if !rec.down_buttons.insert(button.to_string()) {
                return;
            }
        } else if !rec.down_buttons.remove(button) {
            return;
        }
        rec.push(Action::Mouse {
            button: button.to_string(),
            label: keys::mouse_label(button),
            down,
        });
    }

    /// Records a wheel event. High-resolution devices may report less than a
    /// full 120-unit click; the remainder is kept so nothing is lost. Clicks
    /// in the same direction are merged into a single step, while a direction
    /// change starts a new one.
    fn record_scroll(&self, delta: i32) {
        let mut rec = self.recording.lock().unwrap();
        if !rec.active {
            return;
        }
        if rec.started.elapsed() < Duration::from_millis(200) {
            return;
        }
        rec.scroll_remainder += delta;
        let clicks = rec.scroll_remainder / WHEEL_DELTA;
        if clicks == 0 {
            return;
        }
        rec.scroll_remainder -= clicks * WHEEL_DELTA;
        let direction = if clicks > 0 {
            ScrollDirection::Up
        } else {
            ScrollDirection::Down
        };
        let amount = clicks.unsigned_abs();

        if let Some(Action::Scroll {
            direction: last_direction,
            clicks: last_clicks,
        }) = rec.actions.last_mut()
        {
            if *last_direction == direction {
                *last_clicks = last_clicks.saturating_add(amount);
                rec.last = Some(Instant::now());
                return;
            }
        }
        rec.push(Action::Scroll {
            direction,
            clicks: amount,
        });
    }

    /// Returns `true` while recording or capturing the pause shortcut, so the
    /// hook consumes the wheel event and neither Macrit nor the foreground
    /// window scrolls.
    fn handle_wheel(&self, delta: i32) -> bool {
        if delta == 0 && !self.capture_active() {
            return false;
        }
        if self.capture_active() {
            return true;
        }
        let recording = self.recording.lock().unwrap().active;
        if recording {
            self.record_scroll(delta);
        }
        recording
    }

    fn handle_keyboard(&self, vk: u16, scan: u16, extended: bool, down: bool) -> bool {
        if is_fake_shift_event(vk, scan) {
            return self.capture_active();
        }
        // O estado dos modificadores é atualizado antes de qualquer decisão.
        // Isso cobre Ctrl/Alt/Shift/Win da esquerda e da direita, mesmo que
        // GetAsyncKeyState esteja atrasado dentro do hook.
        self.track_hotkey_modifier(vk, down);
        let id = keyboard_button_id(vk, scan, extended);

        if self.handle_capture_keyboard(vk, &id, down) {
            return true;
        }

        // Read the flag before touching the recorder again: holding the mutex
        // guard across `halt_recording`/`record_key` would deadlock.
        let recording = self.recording.lock().unwrap().active;

        // The configured pause/resume shortcut toggles globally, including
        // while a macro is being recorded. Modifier combos are reserved and
        // consumed; single-key shortcuts still reach the system.
        if let Some(swallow) = self.handle_pause_shortcut_key(vk, &id, down, recording, true) {
            return swallow;
        }
        if let Some(swallow) = self.handle_recording_shortcut_key(vk, &id, down, recording, true) {
            return swallow;
        }

        // Keep the chord modifiers out of the recording while the main key is
        // held. They are still allowed through so applications do not get stuck
        // thinking Ctrl/Alt/Shift are pressed forever.
        if recording
            && Self::is_hotkey_modifier_key(vk)
            && (self.pause_hotkey_down.load(Ordering::Relaxed)
                || self.recording_hotkey_down.load(Ordering::Relaxed)
                || self.hotkey_modifiers_suppressed())
        {
            let mut rec = self.recording.lock().unwrap();
            rec.down_keys.remove(&vk);
            rec.down_order.retain(|key| *key != vk);
            return false;
        }

        // F9 must stop the recording even when the Macrit window itself is
        // focused. It only halts the capture; the collected actions are
        // returned by the next `stop_recording` call from the frontend.
        if vk == 0x78 && down && recording {
            let via_shortcut = self.recording_via_shortcut.swap(false, Ordering::SeqCst);
            let in_editor = self.recording_in_editor.load(Ordering::SeqCst);
            self.halt_recording();
            if via_shortcut {
                self.play_recording_sound(Cue::RecordingStop);
                self.emit_recording_event(
                    "recording-shortcut-stopped",
                    serde_json::json!({ "editor": in_editor }),
                );
            }
            return true;
        }

        if recording {
            // A política da gravação mantém o estado próprio de Win/Shift/
            // Ctrl/Alt e decide o que o sistema pode ver. Win, Alt e Print
            // Screen continuam sempre bloqueados; qualquer tecla pressionada
            // enquanto o Win está em baixo também é bloqueada, junto com o
            // soltar correspondente, para nenhum atalho do Windows executar.
            let suppress = self.handle_recording_key(vk, down);
            if suppress {
                self.record_key(vk, down);
                return true;
            }
            if self.app_is_foreground() {
                // Quando o Macrit está em primeiro plano, quem registra a
                // tecla é o próprio webview (comando `record_ui_key`). O hook
                // global pode ser precedido/consumido por outro hook de
                // baixo nível do WebView2, o que fazia as teclas "sumirem"
                // justamente com o Macrit em primeiro plano. Deixamos o
                // evento passar para o webview em vez de gravá-lo aqui, para
                // não duplicar ações.
                return false;
            }
            self.record_key(vk, down);
            return false;
        }
        // A identidade física do teclado é baseada no scan code + flag
        // estendida, não no código virtual. O scan code é garantidamente o
        // mesmo no pressionar e no soltar de uma mesma tecla física, então o
        // estado "pressionada" nunca fica preso mesmo quando o código virtual
        // do soltar difere do do pressionar (por exemplo, alguns teclados
        // numéricos).
        let physical = keyboard_physical_id(scan, extended);
        if self.app_is_foreground() && down {
            return false;
        }
        self.trigger(Device::Keyboard, &id, down, physical)
    }

    fn track_hotkey_modifier(&self, vk: u16, down: bool) {
        let slot = match vk {
            v if v == VK_LCONTROL.0 => &self.hotkey_ctrl_left,
            v if v == VK_RCONTROL.0 => &self.hotkey_ctrl_right,
            v if v == VK_LSHIFT.0 => &self.hotkey_shift_left,
            v if v == VK_RSHIFT.0 => &self.hotkey_shift_right,
            v if v == VK_LMENU.0 => &self.hotkey_alt_left,
            v if v == VK_RMENU.0 => &self.hotkey_alt_right,
            v if v == VK_LWIN.0 => &self.hotkey_win_left,
            v if v == VK_RWIN.0 => &self.hotkey_win_right,
            // Alguns drivers entregam os VKs genéricos em vez das variantes
            // esquerda/direita; nesse caso os dois lados são atualizados.
            v if v == VK_CONTROL.0 => {
                self.hotkey_ctrl_left.store(down, Ordering::Relaxed);
                self.hotkey_ctrl_right.store(down, Ordering::Relaxed);
                return;
            }
            v if v == VK_SHIFT.0 => {
                self.hotkey_shift_left.store(down, Ordering::Relaxed);
                self.hotkey_shift_right.store(down, Ordering::Relaxed);
                return;
            }
            v if v == VK_MENU.0 => {
                self.hotkey_alt_left.store(down, Ordering::Relaxed);
                self.hotkey_alt_right.store(down, Ordering::Relaxed);
                return;
            }
            _ => return,
        };
        slot.store(down, Ordering::Relaxed);
    }

    fn hotkey_modifier_states(&self) -> (bool, bool, bool, bool) {
        // Usa o estado rastreado pelo hook (confiável mesmo quando
        // GetAsyncKeyState não foi atualizado) e confirma com as teclas
        // genéricas e as variantes esquerda/direita.
        let ctrl_tracked = self.hotkey_ctrl_left.load(Ordering::Relaxed)
            || self.hotkey_ctrl_right.load(Ordering::Relaxed);
        let alt_tracked =
            self.hotkey_alt_left.load(Ordering::Relaxed) || self.hotkey_alt_right.load(Ordering::Relaxed);
        let shift_tracked = self.hotkey_shift_left.load(Ordering::Relaxed)
            || self.hotkey_shift_right.load(Ordering::Relaxed);
        let win_tracked =
            self.hotkey_win_left.load(Ordering::Relaxed) || self.hotkey_win_right.load(Ordering::Relaxed);
        unsafe {
            let ctrl = ctrl_tracked
                || GetAsyncKeyState(VK_CONTROL.0 as i32) < 0
                || GetAsyncKeyState(VK_LCONTROL.0 as i32) < 0
                || GetAsyncKeyState(VK_RCONTROL.0 as i32) < 0;
            let alt = alt_tracked
                || GetAsyncKeyState(VK_MENU.0 as i32) < 0
                || GetAsyncKeyState(VK_LMENU.0 as i32) < 0
                || GetAsyncKeyState(VK_RMENU.0 as i32) < 0;
            let shift = shift_tracked
                || GetAsyncKeyState(VK_SHIFT.0 as i32) < 0
                || GetAsyncKeyState(VK_LSHIFT.0 as i32) < 0
                || GetAsyncKeyState(VK_RSHIFT.0 as i32) < 0;
            let win = win_tracked
                || GetAsyncKeyState(VK_LWIN.0 as i32) < 0
                || GetAsyncKeyState(VK_RWIN.0 as i32) < 0;
            (ctrl, alt, shift, win)
        }
    }

    fn pause_shortcut_modifiers_match(&self, shortcut: &PauseShortcut) -> bool {
        let (ctrl, alt, shift, win) = self.hotkey_modifier_states();
        !win && ctrl == shortcut.ctrl && alt == shortcut.alt && shift == shortcut.shift
    }

    fn is_hotkey_modifier_key(vk: u16) -> bool {
        vk == VK_CONTROL.0
            || vk == VK_SHIFT.0
            || vk == VK_LCONTROL.0
            || vk == VK_RCONTROL.0
            || vk == VK_LSHIFT.0
            || vk == VK_RSHIFT.0
            || vk == VK_MENU.0
            || vk == VK_LMENU.0
            || vk == VK_RMENU.0
    }

    fn is_hotkey_modifier_id(id: &str) -> bool {
        matches!(
            id,
            "ControlLeft"
                | "ControlRight"
                | "ShiftLeft"
                | "ShiftRight"
                | "AltLeft"
                | "AltRight"
        )
    }

    /// Removes the modifier steps that were recorded just before the pause
    /// chord was recognised, together with the delays inserted between them.
    fn drop_hotkey_modifier_actions(&self) {
        let mut rec = self.recording.lock().unwrap();
        if !rec.active {
            return;
        }
        for vk in [
            VK_CONTROL.0,
            VK_SHIFT.0,
            VK_MENU.0,
            VK_LCONTROL.0,
            VK_RCONTROL.0,
            VK_LSHIFT.0,
            VK_RSHIFT.0,
            VK_LMENU.0,
            VK_RMENU.0,
        ] {
            rec.down_keys.remove(&vk);
        }
        rec.down_order
            .retain(|vk| !Self::is_hotkey_modifier_key(*vk));
        loop {
            match rec.actions.last() {
                Some(Action::Delay { .. }) => {
                    rec.actions.pop();
                }
                Some(Action::Key { id, .. }) if Self::is_hotkey_modifier_id(id) => {
                    rec.actions.pop();
                }
                _ => break,
            }
        }
    }

    fn handle_mouse(&self, button: &str, down: bool, over_app: bool) -> bool {
        if let Some(handled) = self.handle_capture_mouse(button, down, over_app) {
            return handled;
        }
        let recording = self.recording.lock().unwrap().active;
        if let Some(swallow) = self.handle_pause_shortcut_mouse(button, down, recording) {
            return swallow;
        }
        if let Some(swallow) = self.handle_recording_shortcut_mouse(button, down, recording) {
            return swallow;
        }
        if recording {
            // During recording every physical mouse button is captured,
            // including clicks over the Macrit window. The primary click on
            // the "Parar" button is removed from the final actions by
            // `stop_recording`, so the click used to stop does not end up in
            // the macro.
            self.record_mouse(button, down);
            // M4 is the Windows "back" button. It must be recorded but not
            // execute the navigation action during recording.
            return button == "M4";
        }
        let physical = mouse_physical_id(button);
        // Outside recording, clicks on the Macrit window itself are UI
        // interactions (editing the macro, opening menus, etc.), so they are
        // never treated as macro triggers. O soltar segue sempre para o trigger,
        // para limpar estado e encerrar macros Repetir mesmo sobre a janela.
        if (over_app || self.app_is_foreground()) && down {
            return false;
        }
        self.trigger(Device::Mouse, button, down, physical)
    }

    fn trigger(&self, device: Device, button_id: &str, down: bool, physical: String) -> bool {
        if self.paused.load(Ordering::Relaxed) {
            return false;
        }

        if !down {
            // Soltar: libera o estado "pressionada" da tecla/botão físico. A
            // identidade física (scan code + estendida para o teclado) é a
            // mesma do pressionar, então o estado nunca fica preso mesmo quando
            // o código virtual do soltar difere do do pressionar (por exemplo,
            // alguns teclados numéricos). Isso acontece antes de conferir o
            // vínculo, para que alterar ou desativar a macro enquanto a tecla
            // está pressionada não deixe o estado preso.
            let was_pressed = self.pressed.lock().unwrap().remove(&physical);

            // Repetir / Enquanto Pressionado para quando a mesma tecla física
            // que iniciou a macro é solta. A comparação usa a identidade física,
            // não o código virtual.
            let target = self
                .running
                .lock()
                .unwrap()
                .values()
                .find(|e| e.physical == physical && e.macro_type == MacroType::WhilePressed)
                .cloned();
            let cancelled_held = if let Some(execution) = target {
                execution.cancel.cancel();
                self.remove_execution(&execution);
                true
            } else {
                false
            };

            // Só consome o soltar se o Macrit tratou o pressionar
            // correspondente (a identidade física está em `pressed` porque o
            // pressionar foi consumido, inclusive vínculo desativado) ou se
            // havia uma macro Repetir ativa nessa identidade. Sem isso, o
            // soltar precisa seguir para o sistema; consumi-lo deixaria M1 ou
            // qualquer tecla presos no Windows.
            return was_pressed || cancelled_held;
        }

        // Resolve o vínculo no perfil ativo. O clone da macro (que pode ter
        // centenas de etapas) fica para a thread de execução, nunca para o
        // callback do hook.
        let binding = {
            let data = self.data.lock().unwrap();
            data.bindings
                .iter()
                .find(|b| {
                    b.profile_id == data.active_profile_id
                        && b.device == device
                        && b.button_id == button_id
                })
                .cloned()
        };
        let Some(binding) = binding else {
            return false;
        };
        if binding.disabled {
            // Marca que o pressionar foi consumido para que o soltar
            // correspondente também seja consumido.
            self.pressed.lock().unwrap().insert(physical);
            return true;
        }
        let Some(macro_id) = binding.macro_id else {
            return false;
        };

        // Pressionar: se a tecla física já está marcada como pressionada, é
        // autorrepeat (ou um soltar perdido) e o evento é ignorado. Somente o
        // primeiro pressionar de cada tecla física segue adiante, para todos os
        // tipos de macro. Isso evita que o autorrepeat seja contado como um
        // novo toque no Alternar e que o Repetir seja reiniciado enquanto a
        // tecla continua pressionada.
        if !self.pressed.lock().unwrap().insert(physical.clone()) {
            return true;
        }

        // Uma única execução por macro: qualquer acionamento da mesma macro
        // (mesmo vindo de outro botão) encontra a execução ativa aqui.
        let existing = self.running.lock().unwrap().get(&macro_id).cloned();
        let existing = existing.filter(|execution| {
            if execution.cancel.is_cancelled() {
                // Execução já cancelada, mas cuja thread ainda não terminou a
                // limpeza. Não deve impedir um novo acionamento.
                self.remove_execution(execution);
                false
            } else {
                true
            }
        });
        if let Some(execution) = existing {
            match execution.macro_type {
                MacroType::Once => {}
                MacroType::WhilePressed => {} // mesma macro já em execução; não reinicia
                MacroType::Toggle => {
                    // Alternar só reage ao primeiro pressionar físico de cada
                    // toque; o autorrepeat já foi filtrado acima.
                    execution.cancel.cancel();
                    self.remove_execution(&execution);
                    // Desligamento só existe no segundo aperto do Alternar;
                    // pausar, trocar de perfil ou fechar não passa por aqui.
                    let volume = self.data.lock().unwrap().macro_sound_volume;
                    if volume > 0 {
                        self.sound.play(Cue::MacroDeactivate, volume);
                    }
                }
            }
            return true;
        }

        let macro_type = {
            let data = self.data.lock().unwrap();
            data.macros
                .iter()
                .find(|m| m.id == macro_id)
                .map(|m| m.macro_type.clone())
        };
        let Some(macro_type) = macro_type else {
            self.pressed.lock().unwrap().remove(&physical);
            return false;
        };

        let cancel = Arc::new(CancelToken::new());
        let execution = Arc::new(Execution {
            macro_id: macro_id.clone(),
            macro_type: macro_type.clone(),
            cancel: cancel.clone(),
            physical: physical.clone(),
        });
        {
            let mut running = self.running.lock().unwrap();
            // Reconfere sob o lock para não iniciar duas execuções quando o
            // mesmo hook entrega dois eventos quase simultâneos.
            if running.contains_key(&macro_id) {
                drop(running);
                self.pressed.lock().unwrap().remove(&physical);
                return true;
            }
            running.insert(macro_id.clone(), execution.clone());
        }

        // Ativação real: só depois de resolver a macro e registrar a execução,
        // uma vez por disparo (nunca por volta do Repetir/Alternar nem no
        // autorrepeat, que é filtrado antes de chegar aqui). Volume 0 não toca.
        if !self.paused.load(Ordering::Relaxed) {
            let volume = self.data.lock().unwrap().macro_sound_volume;
            if volume > 0 {
                self.sound.play(Cue::MacroActivate, volume);
            }
        }

        let looping = matches!(macro_type, MacroType::WhilePressed | MacroType::Toggle);
        let shared = self.clone_shared_for_thread();
        thread::spawn(move || {
            let mac = {
                let data = shared.data.lock().unwrap();
                data.macros
                    .iter()
                    .find(|m| m.id == execution.macro_id)
                    .cloned()
            };
            if let Some(mac) = mac {
                execute_macro(shared.clone(), mac, execution.cancel.clone(), looping);
            }
            shared.finish_execution(&execution);
        });
        true
    }

    fn clone_shared_for_thread(&self) -> Arc<EngineShared> {
        self.self_shared
            .get()
            .expect("autorreferência do engine inicializada")
            .clone()
    }
}

fn is_primary_click(action: &Action, down: bool) -> bool {
    matches!(
        action,
        Action::Mouse { button, down: action_down, .. }
            if button == "M1" && *action_down == down
    )
}

fn is_delay(action: &Action) -> bool {
    matches!(action, Action::Delay { .. } | Action::DelayInfinite)
}

/// Removes the primary click used to press the "Parar" button from the end
/// of a recording. The click may be surrounded by automatically inserted
/// delays, so those are removed together with it.
fn remove_trailing_primary_click(actions: &mut Vec<Action>) {
    let Some(last_index) = actions.iter().rposition(|a| !is_delay(a)) else {
        return;
    };
    // Usually the click produces a down/up pair. If the webview fallback
    // reaches the backend late, only the down action may be present; it is
    // still the click that pressed "Parar".
    let down_index = if is_primary_click(&actions[last_index], false) {
        match actions[..last_index]
            .iter()
            .rposition(|a| is_primary_click(a, true))
        {
            Some(index) if !actions[index + 1..last_index].iter().any(|a| !is_delay(a)) => index,
            _ => return,
        }
    } else if is_primary_click(&actions[last_index], true) {
        last_index
    } else {
        return;
    };
    actions.drain(down_index..);
    if actions.last().map(is_delay).unwrap_or(false) {
        actions.pop();
    }
}

fn execute_macro(shared: Arc<EngineShared>, mac: Macro, cancel: Arc<CancelToken>, looping: bool) {
    loop {
        if cancel.is_cancelled() || shared.paused.load(Ordering::Relaxed) {
            break;
        }
        let mut held_keys: Vec<String> = Vec::new();
        let mut held_mouse: Vec<String> = Vec::new();

        for action in &mac.actions {
            // Verificado antes de cada etapa: tecla, clique, scroll, atraso,
            // aplicativo ou comando de sistema. Nada é pré-enfileirado.
            if cancel.is_cancelled() || shared.paused.load(Ordering::Relaxed) {
                break;
            }
            match action {
                Action::Key { id, down, .. } => {
                    shared.input.key(id, *down);
                    if *down {
                        if !held_keys.contains(id) {
                            held_keys.push(id.clone());
                        }
                    } else {
                        held_keys.retain(|k| k != id);
                    }
                }
                Action::Mouse { button, down, .. } => {
                    if keys::is_mouse_button(button) {
                        shared.input.mouse(button, *down);
                        if *down {
                            if !held_mouse.contains(button) {
                                held_mouse.push(button.clone());
                            }
                        } else {
                            held_mouse.retain(|b| b != button);
                        }
                    }
                }
                Action::Delay { ms, .. } => {
                    // Atraso interrompível: acorda no notify_all do token,
                    // sem polling e sem sleep não cancelável.
                    if wait_cancelable(*ms, &cancel, &shared.paused) {
                        break;
                    }
                }
                Action::DelayInfinite => {
                    // Defesa em profundidade: o motor nunca espera para sempre
                    // em macro que não seja Alternar, mesmo que um perfil
                    // editado à mão ou um bug do editor contorne a validação.
                    if mac.macro_type != MacroType::Toggle {
                        log_message(
                            "[macrit] atraso infinito em macro que não é Alternar tratado como 50 ms",
                        );
                        if wait_cancelable(NORMALIZED_INFINITE_DELAY_MS, &cancel, &shared.paused) {
                            break;
                        }
                    } else if wait_cancelable_forever(&cancel, &shared.paused) {
                        break;
                    }
                }
                Action::Scroll { direction, clicks } => {
                    // One injected wheel event per recorded click, with an
                    // internal minimum interval so a tight loop cannot flood
                    // the system. The wait is cancelable, so Ctrl+Shift+M and
                    // releasing the button still stop immediately.
                    let total = (*clicks).max(1);
                    let mut stopped = false;
                    for _ in 0..total {
                        if cancel.is_cancelled() || shared.paused.load(Ordering::Relaxed) {
                            stopped = true;
                            break;
                        }
                        send_scroll(*direction);
                        if wait_cancelable(SCROLL_MIN_INTERVAL_MS, &cancel, &shared.paused) {
                            stopped = true;
                            break;
                        }
                    }
                    if stopped {
                        break;
                    }
                }
                Action::Launch { path } => {
                    launch_app(path);
                }
                Action::System { action } => {
                    if matches!(action, SystemAction::Screenshot) {
                        // A captura de tela é uma sequência de teclas
                        // cancelável: entra no controle de teclas presas para
                        // que uma parada no meio solte S, Shift e Win.
                        if run_screenshot(
                            &cancel,
                            &shared.paused,
                            &mut held_keys,
                            shared.input.as_ref(),
                        ) {
                            break;
                        }
                    } else {
                        run_system_action(action);
                    }
                }
            }
        }

        // Solta tudo o que a macro deixou pressionado, inclusive quando a
        // parada aconteceu no meio de uma combinação de teclas.
        for id in held_keys.iter().rev() {
            shared.input.key(id, false);
        }
        for button in held_mouse.iter().rev() {
            shared.input.mouse(button, false);
        }

        if !looping || cancel.is_cancelled() || shared.paused.load(Ordering::Relaxed) {
            break;
        }
        if wait_cancelable(2, &cancel, &shared.paused) {
            break;
        }
    }
}

/// Espera `ms` ou até o cancelamento/pausa. Retorna `true` quando deve parar.
/// O `Condvar` garante que um atraso de qualquer tamanho acorde no instante do
/// `cancel()`, e atrasos de 1 ms continuam sendo respeitados (sem espera ativa).
fn wait_cancelable(ms: u64, cancel: &CancelToken, paused: &AtomicBool) -> bool {
    if ms == 0 {
        return cancel.is_cancelled() || paused.load(Ordering::Relaxed);
    }
    let deadline = Instant::now() + Duration::from_millis(ms);
    loop {
        if cancel.is_cancelled() || paused.load(Ordering::Relaxed) {
            return true;
        }
        let now = Instant::now();
        if now >= deadline {
            return false;
        }
        if cancel.wait_cancelled(deadline - now) {
            return true;
        }
    }
}

/// Espera sem prazo (atraso infinito) ou até cancelamento/pausa. O `Condvar`
/// bloqueia de verdade, sem consumir CPU e sem polling, e acorda no `cancel()`.
fn wait_cancelable_forever(cancel: &CancelToken, paused: &AtomicBool) -> bool {
    if cancel.is_cancelled() || paused.load(Ordering::Relaxed) {
        return true;
    }
    cancel.wait_cancelled_forever();
    true
}

fn is_extended_key(vk: u16) -> bool {
    matches!(
        vk,
        0x21 | 0x22
            | 0x23
            | 0x24
            | 0x25
            | 0x26
            | 0x27
            | 0x28
            | 0x2D
            | 0x2E
            | 0x2C
            | 0x90
            | 0x6F
            | 0xA3
            | 0xA5
            | 0x5B
            | 0x5C
            | 0x5D
    )
}

/// Teclas cujo caminho confiável no Windows é enviar o código virtual (VK)
/// diretamente, sem scan code: Print Screen e as teclas especiais F13–F24.
fn is_direct_vk_key(vk: u16) -> bool {
    vk == VK_SNAPSHOT.0 || (0x7C..=0x87).contains(&vk)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct KeyEventSpec {
    vk: u16,
    scan: u16,
    flags: u32,
}

fn key_event_spec(vk: u16, down: bool) -> KeyEventSpec {
    let direct = is_direct_vk_key(vk);
    let scan = if direct {
        0
    } else {
        (unsafe { MapVirtualKeyW(vk as u32, MAPVK_VK_TO_VSC) }) as u16
    };
    let mut flags: u32 = if direct { 0 } else { KEYEVENTF_SCANCODE.0 };
    if !down {
        flags |= KEYEVENTF_KEYUP.0;
    }
    if !direct && is_extended_key(vk) {
        flags |= KEYEVENTF_EXTENDEDKEY.0;
    }
    KeyEventSpec {
        vk: if direct { vk } else { 0 },
        scan,
        flags,
    }
}

fn send_key(id: &str, down: bool) {
    let Some(vk) = keys::vk_from_id(id) else {
        return;
    };
    let spec = key_event_spec(vk, down);
    let input = INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(spec.vk),
                wScan: spec.scan,
                dwFlags: KEYBD_EVENT_FLAGS(spec.flags),
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    unsafe {
        SendInput(&[input], std::mem::size_of::<INPUT>() as i32);
    }
}

fn send_mouse(button: &str, down: bool) {
    let (flags, data): (MOUSE_EVENT_FLAGS, u32) = match (button, down) {
        ("M1", true) => (MOUSEEVENTF_LEFTDOWN, 0),
        ("M1", false) => (MOUSEEVENTF_LEFTUP, 0),
        ("M2", true) => (MOUSEEVENTF_RIGHTDOWN, 0),
        ("M2", false) => (MOUSEEVENTF_RIGHTUP, 0),
        ("M3", true) => (MOUSEEVENTF_MIDDLEDOWN, 0),
        ("M3", false) => (MOUSEEVENTF_MIDDLEUP, 0),
        ("M4", true) => (MOUSEEVENTF_XDOWN, 1),
        ("M4", false) => (MOUSEEVENTF_XUP, 1),
        ("M5", true) => (MOUSEEVENTF_XDOWN, 2),
        ("M5", false) => (MOUSEEVENTF_XUP, 2),
        _ => return,
    };
    let input = INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx: 0,
                dy: 0,
                mouseData: data,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    unsafe {
        SendInput(&[input], std::mem::size_of::<INPUT>() as i32);
    }
}

fn send_scroll(direction: ScrollDirection) {
    // Positive rotates away from the user (up); negative rotates toward it.
    let data = match direction {
        ScrollDirection::Up => WHEEL_DELTA as u32,
        ScrollDirection::Down => (-WHEEL_DELTA) as u32,
    };
    let input = INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx: 0,
                dy: 0,
                mouseData: data,
                dwFlags: MOUSEEVENTF_WHEEL,
                time: 0,
                dwExtraInfo: MACRIT_INPUT_TAG,
            },
        },
    };
    unsafe {
        SendInput(&[input], std::mem::size_of::<INPUT>() as i32);
    }
}

fn launch_app(path: &str) {
    let path = path.trim();
    if path.is_empty() {
        return;
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new(path).creation_flags(CREATE_NO_WINDOW).spawn();
    }
    #[cfg(not(windows))]
    {
        let _ = Command::new(path).spawn();
    }
}

fn run_hidden(program: &str, args: &[&str]) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new(program)
            .args(args)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
    #[cfg(not(windows))]
    {
        let _ = Command::new(program).args(args).spawn();
    }
}

fn run_system_action(action: &SystemAction) {
    match action {
        SystemAction::Lock => run_hidden("rundll32.exe", &["user32.dll,LockWorkStation"]),
        SystemAction::Shutdown => run_hidden("shutdown.exe", &["/s", "/t", "0"]),
        SystemAction::Restart => run_hidden("shutdown.exe", &["/r", "/t", "0"]),
        SystemAction::Suspend => {
            run_hidden("rundll32.exe", &["powrprof.dll,SetSuspendState", "0,1,0"])
        }
        SystemAction::TaskManager => run_hidden("taskmgr.exe", &[]),
        // A captura de tela é executada em `execute_macro`, que controla o
        // cancelamento e as teclas presas durante a sequência Win + Shift + S.
        SystemAction::Screenshot => {}
    }
}

/// Intervalo entre os eventos da captura de tela. Curto o bastante para o
/// Windows reconhecer a combinação, mas cancelável entre cada tecla.
const SCREENSHOT_KEY_INTERVAL_MS: u64 = 15;

/// Sequência exata enviada pela ação "Captura de tela". Fica separada para
/// que os testes verifiquem a ordem sem injetar eventos no sistema.
const SCREENSHOT_SEQUENCE: [(&str, bool); 6] = [
    ("MetaLeft", true),
    ("ShiftLeft", true),
    ("KeyS", true),
    ("KeyS", false),
    ("ShiftLeft", false),
    ("MetaLeft", false),
];

/// Injeta Win + Shift + S usando a mesma rotina de teclas do motor. Retorna
/// `true` quando o cancelamento ou a pausa interrompeu a sequência; nesse
/// caso `execute_macro` solta as teclas que continuarem em `held_keys`.
fn run_screenshot(
    cancel: &CancelToken,
    paused: &AtomicBool,
    held_keys: &mut Vec<String>,
    input: &dyn InputSink,
) -> bool {
    for (id, down) in SCREENSHOT_SEQUENCE {
        if cancel.is_cancelled() || paused.load(Ordering::Relaxed) {
            return true;
        }
        input.key(id, down);
        if down {
            if !held_keys.iter().any(|held| held == id) {
                held_keys.push(id.to_string());
            }
        } else {
            held_keys.retain(|held| held != id);
        }
        if wait_cancelable(SCREENSHOT_KEY_INTERVAL_MS, cancel, paused) {
            return true;
        }
    }
    false
}

fn log_message(message: &str) {
    use std::io::Write;
    let dir = crate::store::data_dir();
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join("macrit.log");
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
    {
        let _ = writeln!(file, "{message}");
    }
}


fn log_hotkey_failure(message: &str) {
    log_message(message);
}

fn shortcut_debug_label(shortcut: &PauseShortcut) -> String {
    let mut parts = Vec::new();
    if shortcut.ctrl {
        parts.push("Ctrl".to_string());
    }
    if shortcut.alt {
        parts.push("Alt".to_string());
    }
    if shortcut.shift {
        parts.push("Shift".to_string());
    }
    parts.push(keys::label_for_id(&shortcut.key));
    parts.join(" + ")
}

/// Updates the system hotkey registration to match the configured shortcut
/// and current focus/capture state. Called only on the hook thread, where the
/// message queue receives `WM_HOTKEY`.
unsafe fn sync_pause_hotkey(shared: &EngineShared, shortcut: &PauseShortcut) {
    let _ = UnregisterHotKey(None, PAUSE_HOTKEY_ID);
    let app_foreground = shared.app_is_foreground();
    let text_field_focused = shared.text_field_focused.load(Ordering::Relaxed);
    let capture_active = shared.capture_active();
    if !pause_hotkey_should_register(
        shortcut,
        app_foreground,
        text_field_focused,
        capture_active,
    ) {
        return;
    }
    let Some(vk) = keys::vk_from_id(&shortcut.key) else {
        return;
    };
    let mut modifiers = MOD_NOREPEAT;
    if shortcut.ctrl {
        modifiers |= MOD_CONTROL;
    }
    if shortcut.alt {
        modifiers |= MOD_ALT;
    }
    if shortcut.shift {
        modifiers |= MOD_SHIFT;
    }
    match RegisterHotKey(None, PAUSE_HOTKEY_ID, modifiers, vk as u32) {
        Ok(()) => {
            shared.pause_hotkey_failure.lock().unwrap().take();
        }
        Err(err) => {
            let message = format!(
                "[macrit] nao foi possivel registrar o atalho {}: {err}",
                shortcut_debug_label(shortcut)
            );
            eprintln!("{message}");
            log_hotkey_failure(&message);
            *shared.pause_hotkey_failure.lock().unwrap() = Some(PauseHotkeyFailure {
                shortcut: shortcut.clone(),
            });
        }
    }
}

/// Updates the system hotkey registration for the recording shortcut, using
/// the same foreground/capture/text-field rules as the pause shortcut.
unsafe fn sync_recording_hotkey(shared: &EngineShared, shortcut: &PauseShortcut) {
    let _ = UnregisterHotKey(None, RECORDING_HOTKEY_ID);
    let app_foreground = shared.app_is_foreground();
    let text_field_focused = shared.text_field_focused.load(Ordering::Relaxed);
    let capture_active = shared.capture_active();
    if !pause_hotkey_should_register(
        shortcut,
        app_foreground,
        text_field_focused,
        capture_active,
    ) {
        return;
    }
    let Some(vk) = keys::vk_from_id(&shortcut.key) else {
        return;
    };
    let mut modifiers = MOD_NOREPEAT;
    if shortcut.ctrl {
        modifiers |= MOD_CONTROL;
    }
    if shortcut.alt {
        modifiers |= MOD_ALT;
    }
    if shortcut.shift {
        modifiers |= MOD_SHIFT;
    }
    match RegisterHotKey(None, RECORDING_HOTKEY_ID, modifiers, vk as u32) {
        Ok(()) => {
            shared.recording_hotkey_failure.lock().unwrap().take();
        }
        Err(err) => {
            let message = format!(
                "[macrit] nao foi possivel registrar o atalho de gravacao {}: {err}",
                shortcut_debug_label(shortcut)
            );
            eprintln!("{message}");
            log_hotkey_failure(&message);
            *shared.recording_hotkey_failure.lock().unwrap() = Some(PauseHotkeyFailure {
                shortcut: shortcut.clone(),
            });
        }
    }
}

/// Caminho do executável do processo, quando acessível.
pub(crate) fn process_path(pid: u32) -> Option<String> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buffer = vec![0u16; 32768];
        let mut length = buffer.len() as u32;
        let result = QueryFullProcessImageNameW(
            handle,
            windows::Win32::System::Threading::PROCESS_NAME_WIN32,
            windows::core::PWSTR(buffer.as_mut_ptr()),
            &mut length,
        );
        let _ = CloseHandle(handle);
        result.ok()?;
        Some(String::from_utf16_lossy(&buffer[..length as usize]))
    }
}

/// Nome do `.exe` de um processo, obtido pela lista de processos do sistema.
/// Funciona mesmo quando `process_path` é negado (programa aberto como
/// administrador), servindo de fallback para a troca automática de perfil.
fn process_name(pid: u32) -> Option<String> {
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut found = None;
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        while more {
            if entry.th32ProcessID == pid {
                let end = entry
                    .szExeFile
                    .iter()
                    .position(|character| *character == 0)
                    .unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
                if !name.is_empty() {
                    found = Some(name);
                }
                break;
            }
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
        found
    }
}

/// Programa da janela em primeiro plano. `(true, None)` quando o próprio
/// Macrit está em foco; `(false, None)` para janelas sem processo legível
/// (por exemplo a área de trabalho). Quando o caminho completo é negado, cai
/// no nome do `.exe` para que o vínculo ainda possa ser reconhecido.
fn query_foreground() -> (bool, Option<String>) {
    unsafe {
        let foreground = GetForegroundWindow();
        if foreground.0.is_null() {
            return (false, None);
        }
        if is_this_process_window(foreground) {
            return (true, None);
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(foreground, Some(&mut pid));
        if pid == 0 {
            return (false, None);
        }
        match process_path(pid) {
            Some(path) => (false, Some(path)),
            None => (false, process_name(pid)),
        }
    }
}

unsafe extern "system" fn foreground_event_proc(
    _hook: HWINEVENTHOOK,
    _event: u32,
    _hwnd: HWND,
    _id_object: i32,
    _id_child: i32,
    _thread: u32,
    _time: u32,
) {
    let Some(shared) = ENGINE.get() else {
        return;
    };
    let thread_id = shared.hook_thread_id.load(Ordering::Relaxed);
    if thread_id != 0 {
        let _ = PostThreadMessageW(thread_id, FOREGROUND_CHANGED_MSG, WPARAM(0), LPARAM(0));
    }
}

/// Cancela o timer de thread atual. Com `hWnd` nulo o Windows ignora o ID
/// pedido e devolve um novo em `SetTimer`; por isso guardamos o ID devolvido.
fn cancel_auto_switch_timer(shared: &EngineShared) {
    let id = shared.auto_switch_timer_id.swap(0, Ordering::SeqCst);
    if id != 0 {
        unsafe {
            let _ = KillTimer(None, id);
        }
    }
}

fn schedule_auto_switch_timer(shared: &EngineShared) {
    cancel_auto_switch_timer(shared);
    let id = unsafe { SetTimer(None, 0, AUTO_SWITCH_DELAY_MS, None) };
    if id != 0 {
        shared.auto_switch_timer_id.store(id, Ordering::SeqCst);
    }
}

/// Reage à mudança de foco: agenda a verificação após ~1 s. Enquanto o Macrit
/// estiver em foco ou a troca estiver bloqueada, nenhum timer fica ativo.
fn handle_foreground_change(shared: &EngineShared) {
    cancel_auto_switch_timer(shared);
    let (app_in_foreground, _program) = query_foreground();
    if app_in_foreground {
        return;
    }
    if shared.auto_switch_blocked_now() {
        return;
    }
    schedule_auto_switch_timer(shared);
}

/// Chamado quando um bloqueio termina (edição, gravação, captura): se houver
/// outro programa em foco, reagenda a troca para ~1 s depois.
fn request_auto_switch_recheck(shared: &EngineShared) {
    cancel_auto_switch_timer(shared);
    let (app_in_foreground, _program) = query_foreground();
    if app_in_foreground {
        return;
    }
    if shared.auto_switch_blocked_now() {
        return;
    }
    schedule_auto_switch_timer(shared);
}

fn run_auto_switch_tick(shared: &EngineShared) {
    let play_sound = !shared.initial_auto_switch.swap(false, Ordering::SeqCst);
    let (app_in_foreground, program) = query_foreground();
    if app_in_foreground {
        return;
    }
    if shared.auto_switch_blocked_now() {
        return;
    }
    shared.apply_auto_switch_with_sound(program.as_deref(), false, play_sound);
}

fn run_hooks(shared: Arc<EngineShared>) {
    unsafe {
        // Forces creation of this thread's message queue before other threads
        // can post shortcut registration sync requests to it.
        let mut queue_msg = MSG::default();
        let _ = PeekMessageW(&mut queue_msg, None, 0, 0, PM_NOREMOVE);
        // Registers the configured pause/resume shortcut on the same thread
        // as the message queue. The low-level hook remains the main path;
        // RegisterHotKey helps when another hook (e.g. WebView2) consumes a
        // focused single key or modifier chord before ours.
        shared
            .hook_thread_id
            .store(GetCurrentThreadId(), Ordering::Relaxed);
        sync_pause_hotkey(&shared, &shared.pause_shortcut_value());
        sync_recording_hotkey(&shared, &shared.recording_shortcut_value());
        // Evento de mudança de foco do Windows, entregue de forma passiva na
        // fila desta thread (sem polling).
        let foreground_hook = SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_FOREGROUND,
            None,
            Some(foreground_event_proc),
            0,
            0,
            WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
        );
        let has_foreground_hook = !foreground_hook.0.is_null();
        if !has_foreground_hook {
            eprintln!(
                "[macrit] falha ao instalar o hook de foco; usando verificacao periodica da troca automatica"
            );
        }
        // A primeira avaliação (ainda na abertura do app) pode trocar o
        // perfil para acompanhar o foco, mas nunca toca o som de troca. Sem o
        // hook, o timer periódico assume a verificação.
        shared.initial_auto_switch.store(true, Ordering::SeqCst);
        handle_foreground_change(&shared);
        if !has_foreground_hook {
            schedule_auto_switch_timer(&shared);
        }
        let mut keyboard = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_proc), None, 0);
        let mouse = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), None, 0);
        match (&keyboard, &mouse) {
            (Ok(_), Ok(_)) => eprintln!("[macrit] hooks de teclado e mouse ativos"),
            _ => {
                let message = "[macrit] falha ao instalar hooks do sistema";
                eprintln!("{message}");
                log_hotkey_failure(message);
            }
        }
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
            if msg.message == REFRESH_KEYBOARD_HOOK_MSG {
                // Reinstala o hook de teclado para ficar à frente de hooks
                // instalados depois do Macrit (principalmente o do WebView2).
                if let Ok(old) = &keyboard {
                    let _ = UnhookWindowsHookEx(*old);
                }
                keyboard = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_proc), None, 0);
                if let Err(err) = &keyboard {
                    let message = format!("[macrit] falha ao reinstalar o hook de teclado: {err}");
                    eprintln!("{message}");
                    log_hotkey_failure(&message);
                }
                continue;
            }
            if msg.message == PAUSE_HOTKEY_CHANGED_MSG {
                sync_pause_hotkey(&shared, &shared.pause_shortcut_value());
                continue;
            }
            if msg.message == RECORDING_HOTKEY_CHANGED_MSG {
                sync_recording_hotkey(&shared, &shared.recording_shortcut_value());
                continue;
            }
            if msg.message == FOREGROUND_CHANGED_MSG {
                // Uma mudança de foco depois da abertura já é uma troca real.
                shared.initial_auto_switch.store(false, Ordering::SeqCst);
                handle_foreground_change(&shared);
                continue;
            }
            if msg.message == AUTO_SWITCH_RECHECK_MSG {
                request_auto_switch_recheck(&shared);
                continue;
            }
            if msg.message == WM_TIMER && msg.wParam.0 == shared.auto_switch_timer_id.load(Ordering::SeqCst) {
                cancel_auto_switch_timer(&shared);
                let shared_tick = shared.clone();
                thread::spawn(move || {
                    run_auto_switch_tick(&shared_tick);
                });
                if !has_foreground_hook {
                    schedule_auto_switch_timer(&shared);
                }
                continue;
            }
            if msg.message == WM_HOTKEY && msg.wParam.0 as i32 == PAUSE_HOTKEY_ID {
                // Evita alternar duas vezes quando o hook já tratou a tecla.
                // O atalho também funciona durante a gravação; nesse caso os
                // modificadores já gravados são descartados. Durante a captura
                // de um novo atalho o atalho atual fica suspenso.
                let shortcut = shared.pause_shortcut_value();
                if !shared.capture_active()
                    && !shared.pause_hotkey_down.load(Ordering::Relaxed)
                    && shared.pause_shortcut_modifiers_match(&shortcut)
                {
                    let recording = shared.recording.lock().unwrap().active;
                    if recording {
                        shared.drop_hotkey_modifier_actions();
                    }
                    shared.request_pause_toggle();
                }
                continue;
            }
            if msg.message == WM_HOTKEY && msg.wParam.0 as i32 == RECORDING_HOTKEY_ID {
                let shortcut = shared.recording_shortcut_value();
                if !shared.capture_active()
                    && !shared.recording_hotkey_down.load(Ordering::Relaxed)
                    && shared.pause_shortcut_modifiers_match(&shortcut)
                {
                    let recording = shared.recording.lock().unwrap().active;
                    if recording {
                        shared.drop_hotkey_modifier_actions();
                    }
                    shared.request_recording_toggle();
                }
                continue;
            }
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        if has_foreground_hook {
            let _ = UnhookWinEvent(foreground_hook);
        }
    }
}

unsafe extern "system" fn keyboard_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 {
        let info = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
        let message = wparam.0 as u32;
        let down = message == WM_KEYDOWN || message == WM_SYSKEYDOWN;
        let up = message == WM_KEYUP || message == WM_SYSKEYUP;
        if down || up {
            if let Some(engine) = ENGINE.get() {
                if info.flags.contains(LLKHF_INJECTED) {
                    // Injeções nunca são gravadas nem acionam macros. Guardar
                    // o evento permite descartar a cópia que o webview pode
                    // reportar como fallback (por exemplo, o Ctrl fantasma).
                    engine.note_injected_key(info.vkCode as u16, down);
                } else if engine.handle_keyboard(
                    info.vkCode as u16,
                    info.scanCode as u16,
                    info.flags.contains(LLKHF_EXTENDED),
                    down,
                ) {
                    return LRESULT(1);
                }
            }
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}

unsafe extern "system" fn mouse_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 {
        let info = &*(lparam.0 as *const MSLLHOOKSTRUCT);
        let injected = info.flags & LLMHF_INJECTED != 0 || info.dwExtraInfo == MACRIT_INPUT_TAG;
        // For WM_XBUTTONDOWN/WM_XBUTTONUP the high word of wParam holds
        // the X button identifier, so compare only the message id in the
        // low word. Without this mask M4/M5 never match and are dropped.
        let message = (wparam.0 as u32) & 0xFFFF;
        if message == WM_MOUSEWHEEL {
            if !injected {
                // The high word of mouseData is a signed wheel delta.
                let delta = ((info.mouseData >> 16) & 0xFFFF) as u16 as i16 as i32;
                if let Some(engine) = ENGINE.get() {
                    if engine.handle_wheel(delta) {
                        return LRESULT(1);
                    }
                }
            }
            return CallNextHookEx(None, code, wparam, lparam);
        }
        let button = match message {
            WM_LBUTTONDOWN | WM_LBUTTONUP => Some("M1"),
            WM_RBUTTONDOWN | WM_RBUTTONUP => Some("M2"),
            WM_MBUTTONDOWN | WM_MBUTTONUP => Some("M3"),
            WM_XBUTTONDOWN | WM_XBUTTONUP => {
                // The X button identifier is normally in the high word;
                // some mice/drivers only fill the low word, so accept
                // both layouts instead of silently dropping the button.
                let high = ((info.mouseData >> 16) & 0xFFFF) as u16;
                let x = if high != 0 {
                    high
                } else {
                    (info.mouseData & 0xFFFF) as u16
                };
                match x {
                    1 => Some("M4"),
                    2 => Some("M5"),
                    _ => None,
                }
            }
            _ => None,
        };
        if let Some(button) = button {
            let down = matches!(
                message,
                WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN | WM_XBUTTONDOWN
            );
            if let Some(engine) = ENGINE.get() {
                if injected {
                    // Guarda o clique injetado (por exemplo, por uma macro)
                    // para o fallback do webview não acionar o atalho.
                    engine.note_injected_mouse(button, down);
                } else {
                    let over_app = is_this_process_window(WindowFromPoint(info.pt));
                    if engine.handle_mouse(button, down, over_app) {
                        return LRESULT(1);
                    }
                }
            }
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{default_pause_shortcut, Binding};

    #[test]
    fn cancel_wakes_a_long_delay_immediately() {
        let cancel = Arc::new(CancelToken::new());
        let paused = AtomicBool::new(false);
        let worker_cancel = cancel.clone();
        let worker = thread::spawn(move || wait_cancelable(5000, &worker_cancel, &paused));

        thread::sleep(Duration::from_millis(20));
        let sent = Instant::now();
        cancel.cancel();
        let stopped = worker.join().unwrap();
        let latency = sent.elapsed();
        eprintln!("parada de atraso de 5 s: {latency:?}");

        assert!(stopped);
        assert!(
            latency < Duration::from_millis(50),
            "parada demorou {latency:?}"
        );
    }

    #[test]
    fn cancel_wakes_a_10s_delay_and_an_infinite_delay_in_under_50ms() {
        for infinite in [false, true] {
            let cancel = Arc::new(CancelToken::new());
            let paused = AtomicBool::new(false);
            let worker_cancel = cancel.clone();
            let worker = thread::spawn(move || {
                if infinite {
                    wait_cancelable_forever(&worker_cancel, &paused)
                } else {
                    wait_cancelable(10_000, &worker_cancel, &paused)
                }
            });

            thread::sleep(Duration::from_millis(20));
            let sent = Instant::now();
            cancel.cancel();
            let stopped = worker.join().unwrap();
            let latency = sent.elapsed();
            eprintln!(
                "parada de {}: {latency:?}",
                if infinite {
                    "atraso infinito"
                } else {
                    "atraso de 10 s"
                }
            );

            assert!(stopped);
            assert!(
                latency < Duration::from_millis(50),
                "parada demorou {latency:?}"
            );
        }
    }

    #[test]
    fn cancel_interrupts_a_large_sequence_of_1ms_delays() {
        let cancel = Arc::new(CancelToken::new());
        let paused = AtomicBool::new(false);
        let worker_cancel = cancel.clone();
        let worker = thread::spawn(move || {
            // Simula uma macro com centenas de etapas de 1 ms.
            for _ in 0..1000 {
                if wait_cancelable(1, &worker_cancel, &paused) {
                    return true;
                }
            }
            false
        });

        thread::sleep(Duration::from_millis(20));
        let sent = Instant::now();
        cancel.cancel();
        let stopped = worker.join().unwrap();
        let latency = sent.elapsed();
        eprintln!("parada de 1000 etapas com atraso de 1 ms: {latency:?}");

        assert!(stopped);
        assert!(
            latency < Duration::from_millis(50),
            "parada demorou {latency:?}"
        );
    }

    #[test]
    fn right_alt_is_sent_as_an_extended_key() {
        // Right Alt is the extended variant of the 0x38 scan code.
        assert!(is_extended_key(0xA5));
        assert!(!is_extended_key(0xA4));
    }

    #[test]
    fn print_key_up_without_press_keeps_surrounding_delays() {
        let mut rec = RecordingState::new();
        rec.active = true;
        let base = Instant::now();

        rec.record_key_at(0x41, true, base);
        rec.record_key_at(0x41, false, base + Duration::from_millis(100));
        // Só o key-up do Print chega ao hook, 1 s depois da tecla A.
        rec.record_key_at(VK_SNAPSHOT.0, false, base + Duration::from_millis(1100));
        rec.record_key_at(0x42, true, base + Duration::from_millis(2100));

        assert!(matches!(
            &rec.actions[0],
            Action::Key { id, down: true, .. } if id == "KeyA"
        ));
        assert!(matches!(&rec.actions[1], Action::Delay { ms: 100, .. }));
        assert!(matches!(
            &rec.actions[2],
            Action::Key { id, down: false, .. } if id == "KeyA"
        ));
        assert!(matches!(&rec.actions[3], Action::Delay { ms: 1000, .. }));
        assert!(matches!(
            &rec.actions[4],
            Action::Key { id, down: true, .. } if id == "PrintScreen"
        ));
        // Sem um pressionar real, o par sintético recebe o atraso mínimo.
        assert!(matches!(&rec.actions[5], Action::Delay { ms: 50, .. }));
        assert!(matches!(
            &rec.actions[6],
            Action::Key { id, down: false, .. } if id == "PrintScreen"
        ));
        assert!(matches!(&rec.actions[7], Action::Delay { ms: 1000, .. }));
        assert!(matches!(
            &rec.actions[8],
            Action::Key { id, down: true, .. } if id == "KeyB"
        ));
        assert_eq!(rec.actions.len(), 9);
    }

    #[test]
    fn print_key_up_only_records_press_delay_and_release() {
        let mut rec = RecordingState::new();
        rec.active = true;
        let base = Instant::now();

        // Apenas o key-up chega ao hook, no mesmo instante em que o par é
        // criado: o atraso de 50 ms substitui a medição impossível.
        rec.record_key_at(VK_SNAPSHOT.0, false, base);

        assert_eq!(rec.actions.len(), 3);
        assert!(matches!(
            &rec.actions[0],
            Action::Key { id, down: true, .. } if id == "PrintScreen"
        ));
        assert!(matches!(
            &rec.actions[1],
            Action::Delay {
                ms: 50,
                unit: crate::model::DelayUnit::Ms
            }
        ));
        assert!(matches!(
            &rec.actions[2],
            Action::Key { id, down: false, .. } if id == "PrintScreen"
        ));
    }

    #[test]
    fn print_hold_measured_above_minimum_is_kept() {
        let mut rec = RecordingState::new();
        rec.active = true;
        let base = Instant::now();

        rec.record_key_at(VK_SNAPSHOT.0, true, base);
        rec.record_key_at(VK_SNAPSHOT.0, false, base + Duration::from_millis(120));

        assert_eq!(rec.actions.len(), 3);
        assert!(matches!(&rec.actions[1], Action::Delay { ms: 120, .. }));
    }

    #[test]
    fn print_hold_measured_below_minimum_uses_fixed_delay() {
        let mut rec = RecordingState::new();
        rec.active = true;
        let base = Instant::now();

        rec.record_key_at(VK_SNAPSHOT.0, true, base);
        rec.record_key_at(VK_SNAPSHOT.0, false, base + Duration::from_millis(20));

        assert_eq!(rec.actions.len(), 3);
        assert!(matches!(&rec.actions[1], Action::Delay { ms: 50, .. }));
    }

    #[test]
    fn print_combinations_with_modifiers_keep_the_minimum_hold_delay() {
        // (modificadores pressionados em ordem, nome do caso)
        let cases: &[(&[u16], &str)] = &[
            (&[0xA2], "Ctrl+Print"),
            (&[0xA0], "Shift+Print"),
            (&[0x5B], "Win+Print"),
            (&[0x5B, 0xA0], "Win+Shift+Print"),
        ];
        for (modifiers, name) in cases {
            let mut rec = RecordingState::new();
            rec.active = true;
            let base = Instant::now();

            let mut at = 0u64;
            for modifier in *modifiers {
                rec.record_key_at(*modifier, true, base + Duration::from_millis(at));
                at += 50;
            }
            // O Print chega só como key-up, como acontece no hook real.
            rec.record_key_at(VK_SNAPSHOT.0, false, base + Duration::from_millis(at));
            at += 50;
            for modifier in modifiers.iter().rev() {
                rec.record_key_at(*modifier, false, base + Duration::from_millis(at));
                at += 50;
            }

            let print_press = rec
                .actions
                .iter()
                .position(|action| {
                    matches!(action, Action::Key { id, down: true, .. } if id == "PrintScreen")
                })
                .unwrap_or_else(|| panic!("pressionar do Print em {name}"));
            assert!(
                matches!(&rec.actions[print_press + 1], Action::Delay { ms: 50, .. }),
                "atraso de 50 ms em {name}"
            );
            assert!(matches!(
                &rec.actions[print_press + 2],
                Action::Key { id, down: false, .. } if id == "PrintScreen"
            ));
            // O atraso antes do Print continua sendo o intervalo medido.
            assert!(
                matches!(&rec.actions[print_press - 1], Action::Delay { ms: 50, .. }),
                "atraso antes do Print em {name}"
            );
        }
    }

    #[test]
    fn other_keys_do_not_get_the_print_delay() {
        let mut rec = RecordingState::new();
        rec.active = true;
        let base = Instant::now();

        rec.record_key_at(0x41, true, base);
        rec.record_key_at(0x41, false, base + Duration::from_millis(20));

        assert_eq!(rec.actions.len(), 3);
        assert!(matches!(
            &rec.actions[0],
            Action::Key { id, down: true, .. } if id == "KeyA"
        ));
        // O atraso continua sendo o medido (20 ms), sem o mínimo do Print.
        assert!(matches!(&rec.actions[1], Action::Delay { ms: 20, .. }));
        assert!(matches!(
            &rec.actions[2],
            Action::Key { id, down: false, .. } if id == "KeyA"
        ));
    }

    #[test]
    fn repeated_print_presses_each_get_the_hold_delay() {
        let mut rec = RecordingState::new();
        rec.active = true;
        let base = Instant::now();

        rec.record_key_at(VK_SNAPSHOT.0, false, base);
        rec.record_key_at(VK_SNAPSHOT.0, false, base + Duration::from_millis(300));
        rec.record_key_at(VK_SNAPSHOT.0, false, base + Duration::from_millis(600));

        let delays: Vec<u64> = rec
            .actions
            .iter()
            .filter_map(|action| match action {
                Action::Delay { ms, .. } => Some(*ms),
                _ => None,
            })
            .collect();
        assert_eq!(delays, [50, 300, 50, 300, 50]);
        assert_eq!(rec.actions.len(), 11);
    }

    #[test]
    fn print_key_up_while_recording_stops_gets_the_hold_delay() {
        let mut rec = RecordingState::new();
        rec.active = true;
        let base = Instant::now();

        rec.record_key_at(VK_SNAPSHOT.0, true, base);
        rec.append_missing_releases(base + Duration::from_millis(10));

        assert_eq!(rec.actions.len(), 3);
        assert!(matches!(&rec.actions[1], Action::Delay { ms: 50, .. }));
        assert!(matches!(
            &rec.actions[2],
            Action::Key { id, down: false, .. } if id == "PrintScreen"
        ));
    }

    #[test]
    fn print_key_down_and_up_keep_the_measured_hold_delay() {
        let mut rec = RecordingState::new();
        rec.active = true;
        let base = Instant::now();

        rec.record_key_at(VK_SNAPSHOT.0, true, base);
        rec.record_key_at(VK_SNAPSHOT.0, false, base + Duration::from_millis(1000));

        assert!(matches!(
            &rec.actions[0],
            Action::Key { id, down: true, .. } if id == "PrintScreen"
        ));
        assert!(matches!(&rec.actions[1], Action::Delay { ms: 1000, .. }));
        assert!(matches!(
            &rec.actions[2],
            Action::Key { id, down: false, .. } if id == "PrintScreen"
        ));
        assert_eq!(rec.actions.len(), 3);
    }

    #[test]
    fn win_shift_s_keeps_the_same_delay_recording() {
        let mut rec = RecordingState::new();
        rec.active = true;
        let base = Instant::now();

        rec.record_key_at(0x5B, true, base);
        rec.record_key_at(0xA0, true, base + Duration::from_millis(100));
        rec.record_key_at(0x53, true, base + Duration::from_millis(200));
        rec.record_key_at(0x53, false, base + Duration::from_millis(300));
        rec.record_key_at(0xA0, false, base + Duration::from_millis(400));
        rec.record_key_at(0x5B, false, base + Duration::from_millis(500));

        assert!(matches!(
            &rec.actions[0],
            Action::Key { id, down: true, .. } if id == "MetaLeft"
        ));
        assert!(matches!(&rec.actions[1], Action::Delay { ms: 100, .. }));
        assert!(matches!(
            &rec.actions[2],
            Action::Key { id, down: true, .. } if id == "ShiftLeft"
        ));
        assert!(matches!(&rec.actions[3], Action::Delay { ms: 100, .. }));
        assert!(matches!(
            &rec.actions[4],
            Action::Key { id, down: true, .. } if id == "KeyS"
        ));
        assert!(matches!(&rec.actions[5], Action::Delay { ms: 100, .. }));
        assert!(matches!(
            &rec.actions[6],
            Action::Key { id, down: false, .. } if id == "KeyS"
        ));
        assert!(matches!(&rec.actions[7], Action::Delay { ms: 100, .. }));
        assert!(matches!(
            &rec.actions[8],
            Action::Key { id, down: false, .. } if id == "ShiftLeft"
        ));
        assert!(matches!(&rec.actions[9], Action::Delay { ms: 100, .. }));
        assert!(matches!(
            &rec.actions[10],
            Action::Key { id, down: false, .. } if id == "MetaLeft"
        ));
        assert_eq!(rec.actions.len(), 11);
    }

    #[test]
    fn win_combination_is_blocked_even_after_win_is_released() {
        let mut rec = RecordingState::new();
        rec.active = true;

        // Win, Shift e S são bloqueados enquanto o Win está em baixo.
        assert!(rec.apply_key_policy(0x5B, true));
        assert!(rec.apply_key_policy(0xA0, true));
        assert!(rec.apply_key_policy(0x53, true));

        // O usuário solta o Win primeiro: o soltar de S e Shift continua
        // bloqueado para o sistema não receber uma combinação incompleta.
        assert!(rec.apply_key_policy(0x5B, false));
        assert!(rec.apply_key_policy(0x53, false));
        assert!(rec.apply_key_policy(0xA0, false));

        assert!(!rec.modifiers.win_down());
        assert!(rec.win_combo_keys.is_empty());
        assert!(rec.physical_down_keys.is_empty());
    }

    #[test]
    fn key_held_before_win_still_releases_to_the_system() {
        let mut rec = RecordingState::new();
        rec.active = true;

        // A foi pressionada antes do Win, então o pressionar chegou ao
        // sistema. O soltar precisa continuar chegando para A não ficar presa.
        assert!(!rec.apply_key_policy(0x41, true));
        assert!(rec.apply_key_policy(0x5B, true));
        assert!(!rec.apply_key_policy(0x41, false));
    }

    #[test]
    fn win_shift_s_records_the_real_release_order() {
        let mut rec = RecordingState::new();
        rec.active = true;
        let base = Instant::now();

        rec.record_key_at(0x5B, true, base);
        rec.record_key_at(0xA0, true, base + Duration::from_millis(100));
        rec.record_key_at(0x53, true, base + Duration::from_millis(200));
        // Solta o Win primeiro, depois S e Shift.
        rec.record_key_at(0x5B, false, base + Duration::from_millis(300));
        rec.record_key_at(0x53, false, base + Duration::from_millis(400));
        rec.record_key_at(0xA0, false, base + Duration::from_millis(500));

        let expected = [
            ("MetaLeft", true),
            ("ShiftLeft", true),
            ("KeyS", true),
            ("MetaLeft", false),
            ("KeyS", false),
            ("ShiftLeft", false),
        ];
        let keys: Vec<(&str, bool)> = rec
            .actions
            .iter()
            .filter_map(|action| match action {
                Action::Key { id, down, .. } => Some((id.as_str(), *down)),
                _ => None,
            })
            .collect();
        assert_eq!(keys, expected);
        assert_eq!(rec.actions.len(), 11);
        assert!(matches!(&rec.actions[1], Action::Delay { ms: 100, .. }));
        assert!(matches!(&rec.actions[3], Action::Delay { ms: 100, .. }));
        assert!(matches!(&rec.actions[5], Action::Delay { ms: 100, .. }));
        assert!(matches!(&rec.actions[7], Action::Delay { ms: 100, .. }));
        assert!(matches!(&rec.actions[9], Action::Delay { ms: 100, .. }));
    }

    #[test]
    fn stopping_with_keys_down_completes_the_releases() {
        let mut rec = RecordingState::new();
        rec.active = true;
        let base = Instant::now();

        rec.record_key_at(0x5B, true, base);
        rec.record_key_at(0xA0, true, base + Duration::from_millis(100));
        rec.record_key_at(0x53, true, base + Duration::from_millis(200));
        rec.append_missing_releases(base + Duration::from_millis(300));

        let keys: Vec<(&str, bool)> = rec
            .actions
            .iter()
            .filter_map(|action| match action {
                Action::Key { id, down, .. } => Some((id.as_str(), *down)),
                _ => None,
            })
            .collect();
        assert_eq!(
            keys,
            [
                ("MetaLeft", true),
                ("ShiftLeft", true),
                ("KeyS", true),
                ("KeyS", false),
                ("ShiftLeft", false),
                ("MetaLeft", false),
            ]
        );
        // Um novo pedido não pode duplicar os "soltar".
        rec.append_missing_releases(base + Duration::from_millis(400));
        assert_eq!(
            rec.actions
                .iter()
                .filter(|action| matches!(action, Action::Key { .. }))
                .count(),
            6
        );
        assert!(rec.down_keys.is_empty());
        assert!(rec.down_order.is_empty());
    }

    #[test]
    fn live_status_matches_the_final_actions_without_the_stop_click() {
        let (shared, _data) = test_shared();
        shared.start_recording();
        {
            let mut rec = shared.recording.lock().unwrap();
            rec.actions = vec![
                Action::Key {
                    id: "KeyA".into(),
                    label: "A".into(),
                    down: true,
                },
                Action::Delay {
                    ms: 100,
                    unit: Default::default(),
                },
                Action::Mouse {
                    button: "M1".into(),
                    label: "Clique primário".into(),
                    down: true,
                },
                Action::Mouse {
                    button: "M1".into(),
                    label: "Clique primário".into(),
                    down: false,
                },
            ];
        }
        let (active, count, preview) = shared.recording_status();
        assert!(active);
        assert_eq!(count, 1);
        assert_eq!(preview.len(), 1);
        assert!(matches!(&preview[0], Action::Key { id, down: true, .. } if id == "KeyA"));

        // F9 halts the capture without dropping clicks: the status then shows
        // the raw actions that the subsequent stop_recording(false) returns.
        shared.recording.lock().unwrap().active = false;
        let (active, count, preview) = shared.recording_status();
        assert!(!active);
        assert_eq!(count, 4);
        assert_eq!(preview.len(), 4);
    }

    #[test]
    fn stopping_with_the_button_still_removes_that_click() {
        let mut rec = RecordingState::new();
        rec.active = true;
        let base = Instant::now();

        rec.record_key_at(0x41, true, base);
        rec.push_at(
            Action::Mouse {
                button: "M1".into(),
                label: "Clique primário".into(),
                down: true,
            },
            base + Duration::from_millis(100),
        );
        rec.push_at(
            Action::Mouse {
                button: "M1".into(),
                label: "Clique primário".into(),
                down: false,
            },
            base + Duration::from_millis(120),
        );

        remove_trailing_primary_click(&mut rec.actions);
        rec.append_missing_releases(base + Duration::from_millis(200));

        let keys: Vec<(&str, bool)> = rec
            .actions
            .iter()
            .filter_map(|action| match action {
                Action::Key { id, down, .. } => Some((id.as_str(), *down)),
                _ => None,
            })
            .collect();
        assert_eq!(keys, [("KeyA", true), ("KeyA", false)]);
        assert!(!rec
            .actions
            .iter()
            .any(|action| matches!(action, Action::Mouse { .. })));
    }

    #[test]
    fn duplicate_print_key_up_from_webview_is_ignored() {
        let mut rec = RecordingState::new();
        rec.active = true;
        let base = Instant::now();

        rec.record_key_at(VK_SNAPSHOT.0, true, base);
        rec.record_key_at(VK_SNAPSHOT.0, false, base + Duration::from_millis(1000));
        // O fallback do webview repete o key-up logo depois do hook.
        rec.record_key_at(VK_SNAPSHOT.0, false, base + Duration::from_millis(1020));
        rec.record_key_at(0x41, true, base + Duration::from_millis(1500));

        assert!(matches!(
            &rec.actions[0],
            Action::Key { id, down: true, .. } if id == "PrintScreen"
        ));
        assert!(matches!(&rec.actions[1], Action::Delay { ms: 1000, .. }));
        assert!(matches!(
            &rec.actions[2],
            Action::Key { id, down: false, .. } if id == "PrintScreen"
        ));
        assert!(matches!(&rec.actions[3], Action::Delay { ms: 500, .. }));
        assert!(matches!(
            &rec.actions[4],
            Action::Key { id, down: true, .. } if id == "KeyA"
        ));
        assert_eq!(rec.actions.len(), 5);
    }

    #[test]
    fn screenshot_sends_win_shift_s_in_the_expected_order() {
        assert_eq!(
            SCREENSHOT_SEQUENCE,
            [
                ("MetaLeft", true),
                ("ShiftLeft", true),
                ("KeyS", true),
                ("KeyS", false),
                ("ShiftLeft", false),
                ("MetaLeft", false),
            ]
        );
    }

    #[derive(Debug, Clone, PartialEq, Eq)]
    enum InputEvent {
        Key(String, bool),
        Mouse(String, bool),
    }

    #[derive(Default)]
    struct RecordingInput {
        events: Mutex<Vec<InputEvent>>,
    }

    impl RecordingInput {
        fn events(&self) -> Vec<InputEvent> {
            self.events.lock().unwrap().clone()
        }
    }

    impl InputSink for RecordingInput {
        fn key(&self, id: &str, down: bool) {
            self.events
                .lock()
                .unwrap()
                .push(InputEvent::Key(id.to_string(), down));
        }

        fn mouse(&self, button: &str, down: bool) {
            self.events
                .lock()
                .unwrap()
                .push(InputEvent::Mouse(button.to_string(), down));
        }
    }

    #[derive(Clone, Debug, PartialEq)]
    enum SoundEvent {
        Play(Cue, u8),
        Stop,
    }

    #[derive(Default)]
    struct RecordingSound {
        events: Mutex<Vec<SoundEvent>>,
    }

    impl RecordingSound {
        fn events(&self) -> Vec<SoundEvent> {
            self.events.lock().unwrap().clone()
        }

        fn clear(&self) {
            self.events.lock().unwrap().clear();
        }
    }

    impl SoundSink for RecordingSound {
        fn play(&self, cue: Cue, volume: u8) {
            self.events
                .lock()
                .unwrap()
                .push(SoundEvent::Play(cue, volume));
        }

        fn stop(&self) {
            self.events.lock().unwrap().push(SoundEvent::Stop);
        }
    }

    /// Motor isolado para testar o gatilho sem inicializar o runtime do Tauri.
    fn test_shared() -> (Arc<EngineShared>, Arc<Mutex<AppData>>) {
        let (shared, data, _) = test_shared_with_input();
        (shared, data)
    }

    fn test_shared_with_input() -> (Arc<EngineShared>, Arc<Mutex<AppData>>, Arc<RecordingInput>) {
        let (shared, data, input, _) = test_shared_with_sound();
        (shared, data, input)
    }

    fn test_shared_with_sound(
    ) -> (
        Arc<EngineShared>,
        Arc<Mutex<AppData>>,
        Arc<RecordingInput>,
        Arc<RecordingSound>,
    ) {
        let data = Arc::new(Mutex::new(AppData::default()));
        let input = Arc::new(RecordingInput::default());
        let sound = Arc::new(RecordingSound::default());
        let (initial_pause, initial_recording) = {
            let guard = data.lock().unwrap();
            (
                guard.pause_shortcut.clone(),
                guard.recording_shortcut.clone(),
            )
        };
        let shared = Arc::new(EngineShared {
            data: data.clone(),
            recording: Mutex::new(RecordingState::new()),
            running: Mutex::new(HashMap::new()),
            running_changed: Condvar::new(),
            pressed: Mutex::new(HashSet::new()),
            paused: AtomicBool::new(false),
            pause_hotkey_down: AtomicBool::new(false),
            pause_shortcut: Mutex::new(initial_pause),
            recording_hotkey_down: AtomicBool::new(false),
            recording_shortcut: Mutex::new(initial_recording),
            pause_capture: Mutex::new(ShortcutCaptureState::default()),
            text_field_focused: AtomicBool::new(false),
            pause_hotkey_failure: Mutex::new(None),
            recording_hotkey_failure: Mutex::new(None),
            last_recording_hotkey_toggle: Mutex::new(None),
            recording_editor_open: AtomicBool::new(false),
            recording_modal_open: AtomicBool::new(false),
            recording_via_shortcut: AtomicBool::new(false),
            recording_in_editor: AtomicBool::new(false),
            auto_switch_blocked: AtomicBool::new(false),
            initial_auto_switch: AtomicBool::new(false),
            auto_switch_timer_id: AtomicUsize::new(0),
            profile_saver: None,
            hotkey_ctrl_left: AtomicBool::new(false),
            hotkey_ctrl_right: AtomicBool::new(false),
            hotkey_shift_left: AtomicBool::new(false),
            hotkey_shift_right: AtomicBool::new(false),
            hotkey_alt_left: AtomicBool::new(false),
            hotkey_alt_right: AtomicBool::new(false),
            hotkey_win_left: AtomicBool::new(false),
            hotkey_win_right: AtomicBool::new(false),
            last_hotkey_toggle: Mutex::new(None),
            hotkey_modifiers_until: Mutex::new(None),
            app_hwnd: AtomicIsize::new(0),
            hook_thread_id: AtomicU32::new(0),
            injected_keys: Mutex::new(Vec::new()),
            injected_mouse: Mutex::new(Vec::new()),
            input: input.clone(),
            sound: sound.clone(),
            app: None,
            self_shared: OnceLock::new(),
        });
        let _ = shared.self_shared.set(shared.clone());
        (shared, data, input, sound)
    }

    fn bind_key(data: &Arc<Mutex<AppData>>, button_id: &str, macro_type: MacroType) -> String {
        bind_key_actions(data, button_id, macro_type, vec![])
    }

    fn bind_key_actions(
        data: &Arc<Mutex<AppData>>,
        button_id: &str,
        macro_type: MacroType,
        actions: Vec<Action>,
    ) -> String {
        let macro_id = format!("macro-{button_id}");
        let mac = Macro {
            id: macro_id.clone(),
            profile_id: "default".to_string(),
            name: "m".into(),
            macro_type,
            actions,
        };
        data.lock().unwrap().macros.push(mac);
        data.lock().unwrap().bindings.push(Binding {
            profile_id: "default".to_string(),
            device: Device::Keyboard,
            button_id: button_id.to_string(),
            macro_id: Some(macro_id.clone()),
            disabled: false,
        });
        macro_id
    }

    fn bind_mouse_actions(
        data: &Arc<Mutex<AppData>>,
        button_id: &str,
        macro_type: MacroType,
        actions: Vec<Action>,
    ) -> String {
        let macro_id = format!("macro-mouse-{button_id}");
        let mac = Macro {
            id: macro_id.clone(),
            profile_id: "default".to_string(),
            name: "m".into(),
            macro_type,
            actions,
        };
        data.lock().unwrap().macros.push(mac);
        data.lock().unwrap().bindings.push(Binding {
            profile_id: "default".to_string(),
            device: Device::Mouse,
            button_id: button_id.to_string(),
            macro_id: Some(macro_id.clone()),
            disabled: false,
        });
        macro_id
    }

    fn press(shared: &Arc<EngineShared>, vk: u16, scan: u16, extended: bool) {
        shared.handle_keyboard(vk, scan, extended, true);
    }

    fn release(shared: &Arc<EngineShared>, vk: u16, scan: u16, extended: bool) {
        shared.handle_keyboard(vk, scan, extended, false);
    }

    fn phys(scan: u16, extended: bool) -> String {
        format!("keyboard:{scan}:{extended}")
    }

    #[test]
    fn numpad_keys_nao_ficam_presos_em_nenhum_tipo_de_macro() {
        // (código virtual, scan code, estendida, id do botão). Pressionar e
        // soltar usam a mesma identidade física, independentemente do NumLock.
        let numlock_on: &[(u16, u16, bool, &str)] = &[
            (0x60, 0x52, false, "Numpad0"),
            (0x61, 0x4F, false, "Numpad1"),
            (0x62, 0x50, false, "Numpad2"),
            (0x63, 0x51, false, "Numpad3"),
            (0x64, 0x4B, false, "Numpad4"),
            (0x65, 0x4C, false, "Numpad5"),
            (0x66, 0x4D, false, "Numpad6"),
            (0x67, 0x47, false, "Numpad7"),
            (0x68, 0x48, false, "Numpad8"),
            (0x69, 0x49, false, "Numpad9"),
        ];
        // NumLock desligado: as mesmas teclas físicas reportam outro código
        // virtual, mas o scan code e a flag estendida continuam iguais entre
        // pressionar e soltar.
        let numlock_off: &[(u16, u16, bool, &str)] = &[
            (0x2D, 0x52, true, "Insert"),
            (0x23, 0x4F, true, "End"),
            (0x28, 0x50, true, "ArrowDown"),
            (0x22, 0x51, true, "PageDown"),
            (0x25, 0x4B, true, "ArrowLeft"),
            (0x0C, 0x4C, true, "vk12"),
            (0x27, 0x4D, true, "ArrowRight"),
            (0x24, 0x47, true, "Home"),
            (0x26, 0x48, true, "ArrowUp"),
            (0x21, 0x49, true, "PageUp"),
        ];
        // Teclas do numpad que já funcionam (referência) e uma tecla comum.
        let reference: &[(u16, u16, bool, &str)] = &[
            (0x6B, 0x4E, false, "NumpadAdd"),
            (0x6E, 0x53, false, "NumpadDecimal"),
            (0x41, 0x1E, false, "KeyA"),
        ];

        for macro_type in [MacroType::Once, MacroType::WhilePressed, MacroType::Toggle] {
            for (vk, scan, extended, id) in numlock_on
                .iter()
                .chain(numlock_off.iter())
                .chain(reference.iter())
            {
                let (shared, data) = test_shared();
                let macro_id = bind_key(&data, id, macro_type.clone());
                let esperado = phys(*scan, *extended);

                // Primeiro pressionar físico inicia a macro e marca a tecla.
                press(&shared, *vk, *scan, *extended);
                assert!(
                    shared.pressed.lock().unwrap().contains(&esperado),
                    "pressione {id} ({macro_type:?}) deve marcar a tecla"
                );

                // Autorrepeat não altera nada.
                press(&shared, *vk, *scan, *extended);
                assert!(
                    shared.pressed.lock().unwrap().contains(&esperado),
                    "autorepeat {id} ({macro_type:?}) não deve soltar a tecla"
                );

                if matches!(macro_type, MacroType::WhilePressed | MacroType::Toggle) {
                    assert!(
                        shared.running.lock().unwrap().contains_key(&macro_id),
                        "{id} ({macro_type:?}) deve estar rodando após pressionar"
                    );
                }

                // Soltar libera o estado "pressionada".
                release(&shared, *vk, *scan, *extended);
                assert!(
                    !shared.pressed.lock().unwrap().contains(&esperado),
                    "soltar {id} ({macro_type:?}) deve limpar a tecla"
                );

                match macro_type {
                    MacroType::WhilePressed => {
                        assert!(
                            !shared.running.lock().unwrap().contains_key(&macro_id),
                            "repetir {id} deve parar ao soltar"
                        );
                    }
                    MacroType::Toggle => {
                        // Alternar fica ligado após soltar e desliga no toque
                        // físico seguinte, nunca no autorrepeat.
                        assert!(
                            shared.running.lock().unwrap().contains_key(&macro_id),
                            "alternar {id} não deve parar apenas por soltar"
                        );
                        press(&shared, *vk, *scan, *extended);
                        assert!(
                            !shared.running.lock().unwrap().contains_key(&macro_id),
                            "alternar {id} deve parar no segundo toque físico"
                        );
                        release(&shared, *vk, *scan, *extended);
                        assert!(
                            !shared.pressed.lock().unwrap().contains(&esperado),
                            "soltar {id} após desligar deve limpar a tecla"
                        );
                    }
                    MacroType::Once => {}
                }
            }
        }
    }

    #[test]
    fn soltar_limpa_a_tecla_mesmo_com_codigo_virtual_diferente_do_pressionar() {
        // Simula o cenário do bug: o código virtual do soltar difere do
        // pressionar, mas o scan code + flag estendida são os mesmos.
        for (vk_press, vk_release, scan, extended, id) in [
            (0x60, 0x2D, 0x52, false, "Numpad0"),
            (0x2D, 0x60, 0x52, true, "Insert"),
            (0x69, 0x21, 0x49, false, "Numpad9"),
            (0x21, 0x69, 0x49, true, "PageUp"),
        ] {
            for macro_type in [MacroType::WhilePressed, MacroType::Toggle] {
                let (shared, data) = test_shared();
                let macro_id = bind_key(&data, id, macro_type.clone());
                let esperado = phys(scan, extended);

                press(&shared, vk_press, scan, extended);
                assert!(shared.pressed.lock().unwrap().contains(&esperado));
                assert!(shared.running.lock().unwrap().contains_key(&macro_id));

                release(&shared, vk_release, scan, extended);
                assert!(
                    !shared.pressed.lock().unwrap().contains(&esperado),
                    "soltar com outro vk deve limpar {id} ({macro_type:?})"
                );
                if macro_type == MacroType::WhilePressed {
                    assert!(
                        !shared.running.lock().unwrap().contains_key(&macro_id),
                        "repetir {id} deve parar ao soltar com outro vk"
                    );
                } else {
                    assert!(shared.running.lock().unwrap().contains_key(&macro_id));
                    press(&shared, vk_press, scan, extended);
                    assert!(
                        !shared.running.lock().unwrap().contains_key(&macro_id),
                        "alternar {id} deve desligar no toque seguinte"
                    );
                    release(&shared, vk_release, scan, extended);
                }
            }
        }
    }

    #[test]
    fn pressed_esta_limpo_ao_pausar_com_ctrl_shift_m() {
        let (shared, data) = test_shared();
        let macro_id = bind_key(&data, "Numpad0", MacroType::WhilePressed);
        press(&shared, 0x60, 0x52, false);
        assert!(shared.pressed.lock().unwrap().contains(&phys(0x52, false)));

        shared.set_paused(true);
        assert!(shared.pressed.lock().unwrap().is_empty());
        // A thread de execução é cancelada de forma assíncrona e só então
        // remove sua entrada do registro.
        shared.wait_until_idle(Duration::from_millis(500));
        assert!(!shared.running.lock().unwrap().contains_key(&macro_id));
    }

    #[test]
    fn pressed_esta_limpo_ao_parar_todas_as_macros() {
        let (shared, data) = test_shared();
        bind_key(&data, "Numpad0", MacroType::Toggle);
        press(&shared, 0x60, 0x52, false);
        assert!(shared.pressed.lock().unwrap().contains(&phys(0x52, false)));

        shared.stop_all();
        assert!(shared.pressed.lock().unwrap().is_empty());
    }

    #[test]
    fn soltar_sem_vinculo_nao_e_consumido_pelo_hook() {
        // Regressão do M1 preso: sem vínculo, pressionar e soltar precisam
        // chegar ao sistema. Consumir o soltar deixa o botão/tecla preso.
        let (shared, _, input) = test_shared_with_input();
        assert!(!shared.handle_mouse("M1", true, false));
        assert!(!shared.handle_mouse("M1", false, false));
        assert!(shared.pressed.lock().unwrap().is_empty());
        assert!(shared.running.lock().unwrap().is_empty());

        assert!(!shared.handle_keyboard(0x41, 0x1E, false, true));
        assert!(!shared.handle_keyboard(0x41, 0x1E, false, false));
        assert!(shared.pressed.lock().unwrap().is_empty());
        assert!(input.events().is_empty());

        // Com vínculo (mesmo desativado), o Macrit continua consumindo o par.
        let (shared, data) = test_shared();
        bind_key(&data, "KeyA", MacroType::Toggle);
        data.lock().unwrap().bindings[0].disabled = true;
        assert!(shared.handle_keyboard(0x41, 0x1E, false, true));
        assert!(shared.handle_keyboard(0x41, 0x1E, false, false));
        assert!(shared.pressed.lock().unwrap().is_empty());

        // Clique na janela do Macrit: o pressionar não é tratado como macro,
        // então o soltar correspondente também não pode ser consumido.
        let (shared, data) = test_shared();
        bind_mouse_actions(&data, "M1", MacroType::Toggle, vec![]);
        assert!(!shared.handle_mouse("M1", true, true));
        assert!(!shared.handle_mouse("M1", false, true));
        assert!(shared.pressed.lock().unwrap().is_empty());
    }

    #[test]
    fn identidade_do_numpad_nunca_colide_com_botoes_do_mouse() {
        let mouse_ids: HashSet<String> = ["M1", "M2", "M3", "M4", "M5"]
            .into_iter()
            .map(mouse_physical_id)
            .collect();
        let mut key_ids = HashSet::new();
        for scan in [
            0u16, 1, 0x47, 0x48, 0x49, 0x4B, 0x4C, 0x4D, 0x4F, 0x50, 0x51, 0x52,
        ] {
            for extended in [false, true] {
                let id = keyboard_physical_id(scan, extended);
                assert!(id.starts_with("keyboard:"));
                assert!(!mouse_ids.contains(&id), "colisão com mouse: {id}");
                assert!(key_ids.insert(id));
            }
        }
        for id in &mouse_ids {
            assert!(id.starts_with("mouse:"));
            assert!(!key_ids.contains(id));
        }
        // Valores baixos de scan code (0 e 1, que lembram VK_LBUTTON) ficam no
        // espaço de teclado, separados dos botões do mouse.
        assert_ne!(keyboard_physical_id(0, false), mouse_physical_id("M1"));
        assert_ne!(keyboard_physical_id(1, false), mouse_physical_id("M1"));
    }

    #[test]
    fn inicializacao_e_numlock_nao_geram_eventos_de_mouse() {
        for with_macros in [false, true] {
            let (shared, data, input) = test_shared_with_input();
            if with_macros {
                // Mesmo com uma macro vinculada ao M1, iniciar/parar sem
                // acionamento nenhum não pode injetar nada no mouse.
                bind_mouse_actions(
                    &data,
                    "M1",
                    MacroType::Toggle,
                    vec![
                        Action::Mouse {
                            button: "M1".into(),
                            label: "Clique primário".into(),
                            down: true,
                        },
                        Action::DelayInfinite,
                    ],
                );
                bind_key(&data, "Numpad0", MacroType::Toggle);
            }
            // Alterna o NumLock (pressionar/soltar), sem tocar nos dígitos.
            for down in [true, false, true, false] {
                shared.handle_keyboard(0x90, 0x45, false, down);
            }
            shared.stop_all();
            shared.set_paused(true);
            shared.set_paused(false);
            shared.wait_until_idle(Duration::from_millis(200));

            assert!(
                input.events().is_empty(),
                "inicialização com macros={with_macros} não deve injetar eventos: {:?}",
                input.events()
            );
            assert!(shared.running.lock().unwrap().is_empty());
            assert!(shared.pressed.lock().unwrap().is_empty());
        }
    }

    #[test]
    fn parar_macro_solta_somente_o_que_o_macrit_pressionou() {
        // Macro que pressiona M1 e espera: ao parar, solta M1 uma única vez.
        let (shared, data, input) = test_shared_with_input();
        bind_mouse_actions(
            &data,
            "M1",
            MacroType::Toggle,
            vec![
                Action::Mouse {
                    button: "M1".into(),
                    label: "Clique primário".into(),
                    down: true,
                },
                Action::DelayInfinite,
            ],
        );
        assert!(shared.handle_mouse("M1", true, false));
        for _ in 0..200 {
            if input
                .events()
                .contains(&InputEvent::Mouse("M1".into(), true))
            {
                break;
            }
            thread::sleep(Duration::from_millis(5));
        }
        shared.stop_all();
        shared.wait_until_idle(Duration::from_millis(500));
        assert_eq!(
            input.events(),
            vec![
                InputEvent::Mouse("M1".into(), true),
                InputEvent::Mouse("M1".into(), false),
            ]
        );

        // Macro que nunca pressionou M1: parar não envia nada ao M1.
        let (shared, data, input) = test_shared_with_input();
        bind_mouse_actions(
            &data,
            "M2",
            MacroType::Toggle,
            vec![
                Action::Key {
                    id: "KeyA".into(),
                    label: "A".into(),
                    down: true,
                },
                Action::DelayInfinite,
            ],
        );
        assert!(shared.handle_mouse("M2", true, false));
        for _ in 0..200 {
            if input
                .events()
                .contains(&InputEvent::Key("KeyA".into(), true))
            {
                break;
            }
            thread::sleep(Duration::from_millis(5));
        }
        shared.stop_all();
        shared.wait_until_idle(Duration::from_millis(500));
        assert!(!input
            .events()
            .iter()
            .any(|event| matches!(event, InputEvent::Mouse(button, _) if button == "M1")));
        assert_eq!(
            input.events(),
            vec![
                InputEvent::Key("KeyA".into(), true),
                InputEvent::Key("KeyA".into(), false),
            ]
        );

        // Nada em execução: parar não solta M1 nem qualquer outra entrada.
        let (shared, _data, input) = test_shared_with_input();
        shared.stop_all();
        shared.set_paused(true);
        assert!(input.events().is_empty());
    }

    #[test]
    fn alternar_com_shift_segurado_para_em_cada_tecla_do_numpad_com_codigo_traduzido() {
        // (VK com NumLock ligado, scan code físico, id do botão, VK traduzido
        // para navegação quando o Shift está segurado ou o NumLock desligado).
        let digits: &[(u16, u16, &str, u16)] = &[
            (0x60, 0x52, "Numpad0", 0x2D), // Insert
            (0x61, 0x4F, "Numpad1", 0x23), // End
            (0x62, 0x50, "Numpad2", 0x28), // ArrowDown
            (0x63, 0x51, "Numpad3", 0x22), // PageDown
            (0x64, 0x4B, "Numpad4", 0x25), // ArrowLeft
            (0x65, 0x4C, "Numpad5", 0x0C), // Clear
            (0x66, 0x4D, "Numpad6", 0x27), // ArrowRight
            (0x67, 0x47, "Numpad7", 0x24), // Home
            (0x68, 0x48, "Numpad8", 0x26), // ArrowUp
            (0x69, 0x49, "Numpad9", 0x21), // PageUp
        ];
        // Eventos de Shift falso gerados pelo Windows (scan 0x22A/0x236).
        let fake_shifts = [
            (VK_LSHIFT.0, 0x22A, false, false),
            (VK_LSHIFT.0, 0x22A, false, true),
            (VK_RSHIFT.0, 0x236, false, false),
            (VK_RSHIFT.0, 0x236, false, true),
            (VK_SHIFT.0, 0x22A, false, true),
        ];

        for (vk_numpad, scan, id, vk_nav) in digits {
            for (mode, vk_first, vk_second) in [
                ("NumLock ligado", *vk_numpad, *vk_nav),
                ("NumLock desligado", *vk_nav, *vk_nav),
            ] {
                let (shared, data, input) = test_shared_with_input();
                let macro_id = bind_key_actions(
                    &data,
                    id,
                    MacroType::Toggle,
                    vec![
                        Action::Key {
                            id: "KeyW".into(),
                            label: "W".into(),
                            down: true,
                        },
                        Action::Key {
                            id: "ShiftLeft".into(),
                            label: "Shift".into(),
                            down: true,
                        },
                        Action::DelayInfinite,
                    ],
                );

                // Primeiro toque físico: inicia a macro Alternar que segura Shift.
                assert!(
                    shared.handle_keyboard(vk_first, *scan, false, true),
                    "{id} ({mode}): primeiro pressionar deve ser consumido"
                );
                shared.handle_keyboard(vk_first, *scan, false, false);
                assert!(
                    shared.running.lock().unwrap().contains_key(&macro_id),
                    "{id} ({mode}): Alternar deve iniciar no primeiro toque"
                );

                let start_deadline = Instant::now() + Duration::from_millis(500);
                loop {
                    let events = input.events();
                    if events.contains(&InputEvent::Key("KeyW".into(), true))
                        && events.contains(&InputEvent::Key("ShiftLeft".into(), true))
                    {
                        break;
                    }
                    assert!(
                        Instant::now() < start_deadline,
                        "{id} ({mode}): macro não pressionou W e Shift: {events:?}"
                    );
                    thread::sleep(Duration::from_millis(1));
                }

                // Segundo toque com o Shift segurado: o Windows traduz o código
                // virtual e injeta eventos de Shift falso.
                for (fake_vk, fake_scan, fake_ext, fake_down) in fake_shifts {
                    assert!(
                        !shared.handle_keyboard(fake_vk, fake_scan, fake_ext, fake_down),
                        "{id} ({mode}): Shift falso não pode ser tratado como tecla"
                    );
                }
                let sent = Instant::now();
                assert!(
                    shared.handle_keyboard(vk_second, *scan, false, true),
                    "{id} ({mode}): segundo toque traduzido deve parar o Alternar"
                );
                shared.handle_keyboard(vk_second, *scan, false, false);

                let stop_deadline = Instant::now() + Duration::from_millis(500);
                loop {
                    let events = input.events();
                    let w_up = events.contains(&InputEvent::Key("KeyW".into(), false));
                    let shift_up = events.contains(&InputEvent::Key("ShiftLeft".into(), false));
                    if w_up && shift_up && !shared.running.lock().unwrap().contains_key(&macro_id) {
                        break;
                    }
                    assert!(
                        Instant::now() < stop_deadline,
                        "{id} ({mode}): segundo toque não parou/soltou: {events:?}"
                    );
                    thread::sleep(Duration::from_millis(1));
                }
                let latency = sent.elapsed();
                assert!(
                    latency < Duration::from_millis(50),
                    "{id} ({mode}): parada demorou {latency:?}"
                );

                let events = input.events();
                assert!(
                    events.ends_with(&[
                        InputEvent::Key("ShiftLeft".into(), false),
                        InputEvent::Key("KeyW".into(), false),
                    ]),
                    "{id} ({mode}): soltar na ordem inversa, sem sobras: {events:?}"
                );
                assert_eq!(
                    events
                        .iter()
                        .filter(
                            |event| matches!(event, InputEvent::Key(id, true) if id == "ShiftLeft")
                        )
                        .count(),
                    1,
                    "{id} ({mode}): Shift falso não pode injetar nada"
                );
                assert!(
                    shared.pressed.lock().unwrap().is_empty(),
                    "{id} ({mode}): estado pressionada deve ficar limpo"
                );
            }
        }
    }

    #[test]
    fn shift_falso_nao_aciona_macro_nem_altera_modificadores() {
        let (shared, data, _input) = test_shared_with_input();
        bind_key(&data, "ShiftLeft", MacroType::Toggle);
        bind_key(&data, "ShiftRight", MacroType::Toggle);
        for (vk, scan, down) in [
            (VK_LSHIFT.0, 0x22A, false),
            (VK_LSHIFT.0, 0x22A, true),
            (VK_RSHIFT.0, 0x236, false),
            (VK_RSHIFT.0, 0x236, true),
            (VK_SHIFT.0, 0x22A, true),
            (VK_SHIFT.0, 0x236, false),
        ] {
            assert!(!shared.handle_keyboard(vk, scan, false, down));
        }
        assert!(shared.running.lock().unwrap().is_empty());
        assert!(!shared.hotkey_shift_left.load(Ordering::Relaxed));
        assert!(!shared.hotkey_shift_right.load(Ordering::Relaxed));
        assert!(shared.pressed.lock().unwrap().is_empty());
    }

    #[test]
    fn setas_fisicas_nao_sao_confundidas_com_o_numpad() {
        // ArrowLeft é scan 0x4B estendido; Numpad4 é o mesmo scan sem a flag
        // estendida. O vínculo de ArrowLeft continua funcionando.
        let (shared, data) = test_shared();
        let macro_id = bind_key_actions(
            &data,
            "ArrowLeft",
            MacroType::Toggle,
            vec![Action::DelayInfinite],
        );
        assert!(shared.handle_keyboard(0x25, 0x4B, true, true));
        assert!(shared.running.lock().unwrap().contains_key(&macro_id));
        shared.handle_keyboard(0x25, 0x4B, true, false);
        shared.stop_all();
        shared.wait_until_idle(Duration::from_millis(500));

        // Com vínculo só em Numpad4, a seta física estendida não o aciona.
        let (shared, data) = test_shared();
        bind_key_actions(
            &data,
            "Numpad4",
            MacroType::Toggle,
            vec![Action::DelayInfinite],
        );
        assert!(!shared.handle_keyboard(0x25, 0x4B, true, true));
        assert!(shared.running.lock().unwrap().is_empty());
    }

    fn reset_hotkey_clock(shared: &Arc<EngineShared>) {
        *shared.last_hotkey_toggle.lock().unwrap() = None;
    }

    fn wait_paused(shared: &Arc<EngineShared>, expected: bool) {
        let deadline = Instant::now() + Duration::from_millis(500);
        while Instant::now() < deadline {
            if shared.paused.load(Ordering::Relaxed) == expected {
                return;
            }
            thread::sleep(Duration::from_millis(1));
        }
        panic!(
            "estado de pausa não mudou para {expected}: {}",
            shared.paused.load(Ordering::Relaxed)
        );
    }

    fn pause(shared: &Arc<EngineShared>) -> bool {
        shared.paused.load(Ordering::Relaxed)
    }

    #[test]
    fn atalho_padrao_reconhece_ctrl_e_shift_dos_dois_lados() {
        for (ctrl_vk, ctrl_scan, ctrl_extended) in [
            (VK_LCONTROL.0, 0x1D, false),
            (VK_RCONTROL.0, 0x1D, true),
        ] {
            for (shift_vk, shift_scan, shift_extended) in [
                (VK_LSHIFT.0, 0x2A, false),
                (VK_RSHIFT.0, 0x36, false),
            ] {
                let (shared, data) = test_shared();
                data.lock().unwrap().pause_shortcut = default_pause_shortcut();
                shared.set_pause_shortcut(default_pause_shortcut());
                reset_hotkey_clock(&shared);

                assert!(!shared.handle_keyboard(ctrl_vk, ctrl_scan, ctrl_extended, true));
                assert!(!shared.handle_keyboard(shift_vk, shift_scan, shift_extended, true));
                assert!(
                    shared.handle_keyboard(0x4D, 0x32, false, true),
                    "o atalho deve ser consumido"
                );
                assert!(shared.handle_keyboard(0x4D, 0x32, false, false));
                shared.handle_keyboard(shift_vk, shift_scan, shift_extended, false);
                shared.handle_keyboard(ctrl_vk, ctrl_scan, ctrl_extended, false);
                wait_paused(&shared, true);

                reset_hotkey_clock(&shared);
                shared.handle_keyboard(ctrl_vk, ctrl_scan, ctrl_extended, true);
                shared.handle_keyboard(shift_vk, shift_scan, shift_extended, true);
                assert!(shared.handle_keyboard(0x4D, 0x32, false, true));
                assert!(shared.handle_keyboard(0x4D, 0x32, false, false));
                shared.handle_keyboard(shift_vk, shift_scan, shift_extended, false);
                shared.handle_keyboard(ctrl_vk, ctrl_scan, ctrl_extended, false);
                wait_paused(&shared, false);
            }
        }
    }

    #[test]
    fn atalho_exige_os_modificadores_exatos() {
        let (shared, data) = test_shared();
        data.lock().unwrap().pause_shortcut = default_pause_shortcut();
        shared.set_pause_shortcut(default_pause_shortcut());
        reset_hotkey_clock(&shared);

        // Ctrl+Shift+Alt+M must not trigger the Ctrl+Shift+M shortcut.
        shared.handle_keyboard(VK_LCONTROL.0, 0x1D, false, true);
        shared.handle_keyboard(VK_LSHIFT.0, 0x2A, false, true);
        shared.handle_keyboard(VK_LMENU.0, 0x38, false, true);
        assert!(!shared.handle_keyboard(0x4D, 0x32, false, true));
        shared.handle_keyboard(0x4D, 0x32, false, false);
        shared.handle_keyboard(VK_LMENU.0, 0x38, false, false);
        shared.handle_keyboard(VK_LSHIFT.0, 0x2A, false, false);
        shared.handle_keyboard(VK_LCONTROL.0, 0x1D, false, false);
        thread::sleep(Duration::from_millis(30));
        assert!(!pause(&shared), "Alt extra não pode acionar o atalho");

        // Ctrl+Shift+Win+M must not trigger either.
        shared.handle_keyboard(VK_LCONTROL.0, 0x1D, false, true);
        shared.handle_keyboard(VK_LSHIFT.0, 0x2A, false, true);
        shared.handle_keyboard(VK_LWIN.0, 0x5B, true, true);
        assert!(!shared.handle_keyboard(0x4D, 0x32, false, true));
        shared.handle_keyboard(0x4D, 0x32, false, false);
        shared.handle_keyboard(VK_LWIN.0, 0x5B, true, false);
        shared.handle_keyboard(VK_LSHIFT.0, 0x2A, false, false);
        shared.handle_keyboard(VK_LCONTROL.0, 0x1D, false, false);
        thread::sleep(Duration::from_millis(30));
        assert!(!pause(&shared), "Win extra não pode acionar o atalho");
    }

    #[test]
    fn atalho_de_uma_tecla_nao_bloqueia_o_evento_e_troca_o_atalho_em_execucao() {
        let single = PauseShortcut {
            ctrl: false,
            alt: false,
            shift: false,
            key: "KeyJ".to_string(),
        };
        let (shared, data) = test_shared();
        data.lock().unwrap().pause_shortcut = single.clone();
        shared.set_pause_shortcut(single);
        reset_hotkey_clock(&shared);

        // The single key toggles the engine but is not swallowed, so it still
        // reaches the foreground application.
        assert!(!shared.handle_keyboard(0x4A, 0x24, false, true));
        assert!(!shared.handle_keyboard(0x4A, 0x24, false, false));
        wait_paused(&shared, true);

        // With the engine paused, the same single key resumes it.
        reset_hotkey_clock(&shared);
        assert!(!shared.handle_keyboard(0x4A, 0x24, false, true));
        assert!(!shared.handle_keyboard(0x4A, 0x24, false, false));
        wait_paused(&shared, false);

        // Changing the shortcut at runtime activates the new one and disables
        // the old combination immediately.
        shared.set_pause_shortcut(default_pause_shortcut());
        reset_hotkey_clock(&shared);
        assert!(!shared.handle_keyboard(0x4A, 0x24, false, true));
        assert!(!pause(&shared), "a tecla antiga não deve mais alternar");
        shared.handle_keyboard(0x4A, 0x24, false, false);

        reset_hotkey_clock(&shared);
        shared.handle_keyboard(VK_LCONTROL.0, 0x1D, false, true);
        shared.handle_keyboard(VK_LSHIFT.0, 0x2A, false, true);
        assert!(shared.handle_keyboard(0x4D, 0x32, false, true));
        assert!(shared.handle_keyboard(0x4D, 0x32, false, false));
        shared.handle_keyboard(VK_LSHIFT.0, 0x2A, false, false);
        shared.handle_keyboard(VK_LCONTROL.0, 0x1D, false, false);
        wait_paused(&shared, true);
    }

    #[test]
    fn politica_de_registro_do_atalho_depende_de_foco_campo_e_captura() {
        let single = PauseShortcut {
            ctrl: false,
            alt: false,
            shift: false,
            key: "KeyJ".to_string(),
        };
        let function_key = PauseShortcut {
            ctrl: false,
            alt: false,
            shift: false,
            key: "F2".to_string(),
        };
        let combo = default_pause_shortcut();
        let mouse = PauseShortcut {
            ctrl: false,
            alt: false,
            shift: false,
            key: "M3".to_string(),
        };
        // (shortcut, app foreground, text field focused, capture active, register)
        let table = [
            (&single, true, false, false, true),
            (&single, true, true, false, false),
            (&single, false, false, false, false),
            (&single, true, false, true, false),
            (&single, false, true, true, false),
            (&function_key, true, false, false, true),
            (&function_key, true, true, false, false),
            (&combo, true, false, false, true),
            (&combo, false, false, false, true),
            (&combo, false, true, false, true),
            (&combo, true, false, true, false),
            (&combo, false, false, true, false),
            (&mouse, true, false, false, false),
            (&mouse, false, false, false, false),
            (&mouse, true, true, false, false),
        ];
        for (shortcut, foreground, text_field, capture, expected) in table {
            assert_eq!(
                pause_hotkey_should_register(shortcut, foreground, text_field, capture),
                expected,
                "{shortcut:?} foreground={foreground} text_field={text_field} capture={capture}"
            );
        }
        assert_eq!(pause_hotkey_kind(&single), PauseHotkeyKind::SingleKey);
        assert_eq!(pause_hotkey_kind(&combo), PauseHotkeyKind::ModifierCombo);
        assert_eq!(pause_hotkey_kind(&mouse), PauseHotkeyKind::None);

        // A focused text field inside the foreground Macrit lets a printable
        // single key type instead of toggling; everything else still toggles.
        let pass = [
            (&single, "KeyJ", true, true, true),
            (&single, "KeyJ", false, true, false),
            (&single, "KeyJ", true, false, false),
            (&single, "KeyK", true, true, false),
            (&function_key, "F2", true, true, false),
            (&combo, "KeyM", true, true, false),
            (&mouse, "M3", true, true, false),
        ];
        for (shortcut, id, foreground, text_field, expected) in pass {
            assert_eq!(
                pause_shortcut_passes_through_text_field(shortcut, id, foreground, text_field),
                expected,
                "{shortcut:?} {id} foreground={foreground} text_field={text_field}"
            );
        }
    }

    #[test]
    fn status_do_atalho_mostra_falha_de_registro_e_limpa_ao_trocar() {
        let (shared, data) = test_shared();
        let failed = PauseShortcut {
            ctrl: false,
            alt: false,
            shift: false,
            key: "F12".to_string(),
        };
        *shared.pause_hotkey_failure.lock().unwrap() = Some(PauseHotkeyFailure {
            shortcut: failed.clone(),
        });
        let status = shared.pause_hotkey_status();
        assert!(status.failed);
        assert_eq!(status.shortcut, Some(failed));
        assert_eq!(
            status.error.as_deref(),
            Some("pauseShortcut.errorRegisterFailed")
        );

        // Changing the shortcut clears the previous failure; the hook thread
        // will attempt the new registration and report a fresh failure if
        // needed.
        let next = PauseShortcut {
            ctrl: true,
            alt: true,
            shift: false,
            key: "KeyJ".to_string(),
        };
        data.lock().unwrap().pause_shortcut = next.clone();
        shared.set_pause_shortcut(next);
        let status = shared.pause_hotkey_status();
        assert!(!status.failed);
        assert!(status.shortcut.is_none());
        assert!(status.error.is_none());
    }

    #[test]
    fn fallback_do_webview_aciona_tecla_unica_e_deduplica_com_o_hook() {
        let single = PauseShortcut {
            ctrl: false,
            alt: false,
            shift: false,
            key: "KeyJ".to_string(),
        };
        let (shared, data) = test_shared();
        data.lock().unwrap().pause_shortcut = single.clone();
        shared.set_pause_shortcut(single);
        reset_hotkey_clock(&shared);

        // Hook handles the key first; the webview fallback (and autorepeat)
        // must not toggle again even if the time guard is cleared.
        assert!(!shared.handle_keyboard(0x4A, 0x24, false, true));
        wait_paused(&shared, true);
        reset_hotkey_clock(&shared);
        shared.record_ui_key("KeyJ", true);
        shared.record_ui_key("KeyJ", true);
        thread::sleep(Duration::from_millis(20));
        assert!(pause(&shared), "fallback não pode alternar de novo");
        shared.handle_keyboard(0x4A, 0x24, false, false);
        shared.record_ui_key("KeyJ", false);

        // Webview fallback handles the key first; the hook must not toggle.
        reset_hotkey_clock(&shared);
        shared.record_ui_key("KeyJ", true);
        wait_paused(&shared, false);
        reset_hotkey_clock(&shared);
        shared.handle_keyboard(0x4A, 0x24, false, true);
        thread::sleep(Duration::from_millis(20));
        assert!(!pause(&shared), "hook não pode alternar de novo");
        shared.handle_keyboard(0x4A, 0x24, false, false);
        shared.record_ui_key("KeyJ", false);
    }

    #[test]
    fn fallback_do_webview_aciona_combinacao_e_mouse_e_captura_suspende() {
        let (shared, data) = test_shared();
        data.lock().unwrap().pause_shortcut = default_pause_shortcut();
        shared.set_pause_shortcut(default_pause_shortcut());
        reset_hotkey_clock(&shared);

        shared.record_ui_key("ControlLeft", true);
        shared.record_ui_key("ShiftLeft", true);
        shared.record_ui_key("KeyM", true);
        wait_paused(&shared, true);
        shared.record_ui_key("KeyM", false);
        shared.record_ui_key("ShiftLeft", false);
        shared.record_ui_key("ControlLeft", false);

        let mouse = PauseShortcut {
            ctrl: false,
            alt: false,
            shift: false,
            key: "M3".to_string(),
        };
        data.lock().unwrap().pause_shortcut = mouse.clone();
        shared.set_pause_shortcut(mouse);
        reset_hotkey_clock(&shared);
        assert!(!shared.handle_mouse("M3", true, false));
        wait_paused(&shared, false);
        reset_hotkey_clock(&shared);
        shared.record_ui_mouse("M3", true);
        thread::sleep(Duration::from_millis(20));
        assert!(!pause(&shared), "mouse do fallback não pode alternar de novo");
        shared.handle_mouse("M3", false, false);
        shared.record_ui_mouse("M3", false);

        // During shortcut capture the current shortcut stays suspended.
        let single = PauseShortcut {
            ctrl: false,
            alt: false,
            shift: false,
            key: "KeyJ".to_string(),
        };
        data.lock().unwrap().pause_shortcut = single.clone();
        shared.set_pause_shortcut(single);
        reset_hotkey_clock(&shared);
        shared.start_pause_shortcut_capture();
        shared.record_ui_key("KeyJ", true);
        shared.record_ui_key("KeyJ", false);
        thread::sleep(Duration::from_millis(20));
        assert!(!pause(&shared), "captura não pode alternar a pausa");
        let status = shared.pause_shortcut_capture_status();
        assert_eq!(status.ended.as_deref(), Some("captured"));
        assert_eq!(status.candidate.as_ref().map(|s| s.key.as_str()), Some("KeyJ"));
        shared.clear_pause_shortcut_capture();

        // Injected keys/clicks reported by the webview are ignored too.
        shared.record_ui_key("KeyJ", true);
        wait_paused(&shared, true);
        shared.record_ui_key("KeyJ", false);
        shared.note_injected_key(0x4A, true);
        reset_hotkey_clock(&shared);
        shared.record_ui_key("KeyJ", true);
        thread::sleep(Duration::from_millis(20));
        assert!(pause(&shared), "tecla injetada não pode acionar o atalho");
    }

    #[test]
    fn captura_recusa_teclas_proibidas_e_continuar_no_modo_captura() {
        let (shared, _data) = test_shared();
        shared.start_pause_shortcut_capture();

        // Modifier-only attempt: keeps capture active and reports the reason.
        assert!(shared.handle_keyboard(VK_LCONTROL.0, 0x1D, false, true));
        assert!(shared.handle_keyboard(VK_LCONTROL.0, 0x1D, false, false));
        let status = shared.pause_shortcut_capture_status();
        assert!(status.active);
        assert_eq!(status.error.as_deref(), Some("pauseShortcut.errorModifierOnly"));
        assert!(status.candidate.is_none());

        // Win alone is a forbidden modifier.
        assert!(shared.handle_keyboard(VK_LWIN.0, 0x5B, true, true));
        assert!(shared.handle_keyboard(VK_LWIN.0, 0x5B, true, false));
        let status = shared.pause_shortcut_capture_status();
        assert!(status.active);
        assert_eq!(status.error.as_deref(), Some("pauseShortcut.errorForbiddenWin"));

        // M1 is a forbidden mouse button.
        assert!(shared.handle_mouse("M1", true, false));
        assert!(shared.handle_mouse("M1", false, false));
        let status = shared.pause_shortcut_capture_status();
        assert!(status.active);
        assert_eq!(status.error.as_deref(), Some("pauseShortcut.errorForbiddenM1"));
        assert!(status.candidate.is_none());

        // The next valid attempt clears the error and ends the capture.
        assert!(shared.handle_keyboard(VK_LCONTROL.0, 0x1D, false, true));
        assert!(shared.handle_keyboard(VK_LSHIFT.0, 0x2A, false, true));
        assert!(shared.handle_keyboard(0x4D, 0x32, false, true));
        assert!(shared.handle_keyboard(0x4D, 0x32, false, false));
        assert!(shared.handle_keyboard(VK_LSHIFT.0, 0x2A, false, false));
        assert!(shared.handle_keyboard(VK_LCONTROL.0, 0x1D, false, false));
        let status = shared.pause_shortcut_capture_status();
        assert!(!status.active);
        assert_eq!(status.ended.as_deref(), Some("captured"));
        assert_eq!(status.candidate, Some(default_pause_shortcut()));
        assert!(status.error.is_none());
        assert!(!pause(&shared), "capturar não pode alternar a pausa");
        shared.clear_pause_shortcut_capture();
    }

    #[test]
    fn esc_cancela_a_captura_sem_chegar_ao_sistema() {
        let (shared, _data) = test_shared();
        shared.start_pause_shortcut_capture();
        assert!(shared.handle_keyboard(0x1B, 0x01, false, true));
        let status = shared.pause_shortcut_capture_status();
        assert!(!status.active);
        assert_eq!(status.ended.as_deref(), Some("cancelled"));
        // The matching release is also swallowed.
        assert!(shared.handle_keyboard(0x1B, 0x01, false, false));
        assert!(shared.pause_shortcut_capture_status().pressed.is_none());
    }

    #[test]
    fn captura_nao_grava_nem_aciona_macros() {
        let (shared, data, _input) = test_shared_with_input();
        bind_key(&data, "KeyA", MacroType::Toggle);
        shared.start_recording();
        shared.start_pause_shortcut_capture();
        for down in [true, false] {
            assert!(shared.handle_keyboard(0x41, 0x1E, false, down));
        }
        let actions = shared.finish_recording(false);
        assert!(actions.is_empty(), "atalho durante captura não pode virar macro");
        assert!(shared.running.lock().unwrap().is_empty());
        shared.clear_pause_shortcut_capture();
    }

    #[test]
    fn captura_pelo_fallback_do_webview_registra_teclas_e_combinacoes() {
        let (shared, _data) = test_shared();

        // Tab capturado como tecla principal (não aciona botões nem foco).
        shared.start_pause_shortcut_capture();
        shared.record_ui_key("Tab", true);
        shared.record_ui_key("Tab", false);
        let status = shared.pause_shortcut_capture_status();
        assert!(!status.active);
        assert_eq!(status.ended.as_deref(), Some("captured"));
        assert_eq!(status.candidate.as_ref().map(|s| s.key.as_str()), Some("Tab"));
        assert!(!pause(&shared));

        // Espaço também é capturado como tecla.
        shared.start_pause_shortcut_capture();
        shared.record_ui_key("Space", true);
        let pressed = shared
            .pause_shortcut_capture_status()
            .pressed
            .expect("tecla pressionada");
        assert_eq!(pressed.key.as_deref(), Some("Space"));
        shared.record_ui_key("Space", false);
        let status = shared.pause_shortcut_capture_status();
        assert_eq!(status.candidate.as_ref().map(|s| s.key.as_str()), Some("Space"));

        // Combinação Ctrl + Shift + P, com o estado pressionado em tempo real.
        shared.start_pause_shortcut_capture();
        shared.record_ui_key("ControlLeft", true);
        shared.record_ui_key("ShiftLeft", true);
        shared.record_ui_key("KeyP", true);
        let pressed = shared
            .pause_shortcut_capture_status()
            .pressed
            .expect("combinação pressionada");
        assert!(pressed.ctrl && pressed.shift && !pressed.alt && !pressed.win);
        assert_eq!(pressed.key.as_deref(), Some("KeyP"));
        shared.record_ui_key("KeyP", false);
        shared.record_ui_key("ShiftLeft", false);
        shared.record_ui_key("ControlLeft", false);
        let status = shared.pause_shortcut_capture_status();
        assert!(!status.active);
        assert_eq!(status.ended.as_deref(), Some("captured"));
        assert_eq!(
            status.candidate,
            Some(PauseShortcut {
                ctrl: true,
                alt: false,
                shift: true,
                key: "KeyP".into(),
            })
        );
        assert!(!pause(&shared));
        shared.clear_pause_shortcut_capture();
    }

    #[test]
    fn captura_pelo_fallback_do_webview_cobre_mouse_esc_e_proibidas() {
        let (shared, _data) = test_shared();
        shared.start_pause_shortcut_capture();

        // Enter, F9 e Win são recusados e mantêm a captura ativa.
        for (id, expected) in [
            ("Enter", "pauseShortcut.errorForbiddenEnter"),
            ("NumpadEnter", "pauseShortcut.errorForbiddenEnter"),
            ("F9", "pauseShortcut.errorForbiddenF9"),
            ("MetaLeft", "pauseShortcut.errorForbiddenWin"),
        ] {
            shared.record_ui_key(id, true);
            shared.record_ui_key(id, false);
            let status = shared.pause_shortcut_capture_status();
            assert!(status.active, "{id}");
            assert_eq!(status.error.as_deref(), Some(expected), "{id}");
        }

        // M1 é proibido; M2 sozinho exige modificador.
        shared.record_ui_mouse("M1", true);
        shared.record_ui_mouse("M1", false);
        let status = shared.pause_shortcut_capture_status();
        assert!(status.active);
        assert_eq!(status.error.as_deref(), Some("pauseShortcut.errorForbiddenM1"));
        shared.record_ui_mouse("M2", true);
        shared.record_ui_mouse("M2", false);
        let status = shared.pause_shortcut_capture_status();
        assert!(status.active);
        assert_eq!(
            status.error.as_deref(),
            Some("pauseShortcut.errorM2NeedsModifier")
        );

        // Ctrl + M2 é aceito e encerra a captura.
        shared.record_ui_key("ControlLeft", true);
        shared.record_ui_mouse("M2", true);
        shared.record_ui_mouse("M2", false);
        shared.record_ui_key("ControlLeft", false);
        let status = shared.pause_shortcut_capture_status();
        assert!(!status.active);
        assert_eq!(status.ended.as_deref(), Some("captured"));
        assert_eq!(
            status.candidate,
            Some(PauseShortcut {
                ctrl: true,
                alt: false,
                shift: false,
                key: "M2".into(),
            })
        );
        assert!(!pause(&shared));

        // Esc sozinho cancela, solta o estado e não deixa modificador preso.
        shared.start_pause_shortcut_capture();
        shared.record_ui_key("KeyK", true);
        shared.record_ui_key("Escape", true);
        shared.record_ui_key("Escape", false);
        shared.record_ui_key("KeyK", false);
        let status = shared.pause_shortcut_capture_status();
        assert!(!status.active);
        assert_eq!(status.ended.as_deref(), Some("cancelled"));
        assert!(status.pressed.is_none());
        assert!(!pause(&shared));

        // A captura volta a funcionar limpa depois do cancelamento.
        shared.start_pause_shortcut_capture();
        shared.record_ui_key("AltLeft", true);
        shared.record_ui_key("KeyJ", true);
        shared.record_ui_key("KeyJ", false);
        shared.record_ui_key("AltLeft", false);
        let status = shared.pause_shortcut_capture_status();
        assert_eq!(
            status.candidate,
            Some(PauseShortcut {
                ctrl: false,
                alt: true,
                shift: false,
                key: "KeyJ".into(),
            })
        );
        shared.clear_pause_shortcut_capture();
    }

    #[test]
    fn captura_aceita_o_mesmo_evento_do_hook_e_do_webview_sem_duplicar() {
        let (shared, _data) = test_shared();
        shared.start_pause_shortcut_capture();
        assert!(shared.handle_keyboard(0x4B, 0x25, false, true));
        shared.record_ui_key("KeyK", true);
        shared.record_ui_key("KeyK", false);
        shared.handle_keyboard(0x4B, 0x25, false, false);
        let status = shared.pause_shortcut_capture_status();
        assert!(!status.active);
        assert_eq!(status.ended.as_deref(), Some("captured"));
        assert_eq!(status.candidate.as_ref().map(|s| s.key.as_str()), Some("KeyK"));
        shared.clear_pause_shortcut_capture();
    }

    #[test]
    fn cancelar_captura_limpa_estado_e_m1_sobre_a_janela_vai_para_interface() {
        let (shared, _data) = test_shared();
        shared.start_pause_shortcut_capture();
        shared.record_ui_key("ControlLeft", true);
        shared.record_ui_key("KeyK", true);
        let status = shared.cancel_pause_shortcut_capture();
        assert!(!status.active);
        assert!(status.pressed.is_none());
        assert_eq!(status.ended.as_deref(), Some("cancelled"));
        {
            let cap = shared.pause_capture.lock().unwrap();
            assert!(cap.main_down.is_empty());
            assert!(!cap.modifiers.ctrl_down());
            assert!(!cap.modifiers.alt_down());
            assert!(!cap.modifiers.shift_down());
            assert!(!cap.modifiers.win_down());
            assert!(!cap.swallow_escape_release);
        }

        // Com a captura ativa, M1 sobre a janela do Macrit passa para o
        // webview (botão Cancelar); fora dela continua sendo capturado/proibido.
        shared.start_pause_shortcut_capture();
        assert!(!shared.handle_mouse("M1", true, true));
        assert!(!shared.handle_mouse("M1", false, true));
        assert!(shared.handle_mouse("M1", true, false));
        assert!(shared.handle_mouse("M1", false, false));
        let status = shared.pause_shortcut_capture_status();
        assert!(status.active);
        assert_eq!(status.error.as_deref(), Some("pauseShortcut.errorForbiddenM1"));
        shared.clear_pause_shortcut_capture();
    }

    #[test]
    fn atalho_de_mouse_funciona_com_modificador_e_nao_bloqueia_sem_ele() {
        let ctrl_m2 = PauseShortcut {
            ctrl: true,
            alt: false,
            shift: false,
            key: "M2".to_string(),
        };
        let (shared, data) = test_shared();
        data.lock().unwrap().pause_shortcut = ctrl_m2.clone();
        shared.set_pause_shortcut(ctrl_m2);
        reset_hotkey_clock(&shared);

        // M2 alone is not the shortcut and keeps its default behavior.
        assert!(!shared.handle_mouse("M2", true, false));
        assert!(!shared.handle_mouse("M2", false, false));
        assert!(!pause(&shared));

        reset_hotkey_clock(&shared);
        shared.handle_keyboard(VK_RCONTROL.0, 0x1D, true, true);
        assert!(shared.handle_mouse("M2", true, false));
        assert!(shared.handle_mouse("M2", false, false));
        shared.handle_keyboard(VK_RCONTROL.0, 0x1D, true, false);
        wait_paused(&shared, true);
    }

    fn reset_recording_clock(shared: &Arc<EngineShared>) {
        *shared.last_recording_hotkey_toggle.lock().unwrap() = None;
    }

    fn press_recording_shortcut(shared: &Arc<EngineShared>) {
        reset_recording_clock(shared);
        shared.handle_keyboard(VK_LCONTROL.0, 0x1D, false, true);
        shared.handle_keyboard(VK_LSHIFT.0, 0x2A, false, true);
        assert!(shared.handle_keyboard(0x47, 0x22, false, true));
        assert!(shared.handle_keyboard(0x47, 0x22, false, false));
        shared.handle_keyboard(VK_LSHIFT.0, 0x2A, false, false);
        shared.handle_keyboard(VK_LCONTROL.0, 0x1D, false, false);
    }

    fn recorded_key_ids(shared: &Arc<EngineShared>) -> Vec<String> {
        shared
            .recording
            .lock()
            .unwrap()
            .actions
            .iter()
            .filter_map(|action| match action {
                Action::Key { id, .. } => Some(id.clone()),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn atalho_de_gravacao_inicia_para_e_nao_grava_as_teclas_do_atalho() {
        let (shared, data, _input, sound) = test_shared_with_sound();
        data.lock().unwrap().recording_sound_volume = 70;
        reset_recording_clock(&shared);

        press_recording_shortcut(&shared);
        assert!(shared.recording.lock().unwrap().active);
        assert!(shared.recording_via_shortcut.load(Ordering::SeqCst));
        assert!(!shared.recording_in_editor.load(Ordering::SeqCst));
        assert_eq!(sound.events(), vec![SoundEvent::Play(Cue::RecordingStart, 70)]);

        // A regular key after the initial 200 ms guard is captured.
        thread::sleep(Duration::from_millis(230));
        shared.handle_keyboard(0x41, 0x1E, false, true);
        shared.handle_keyboard(0x41, 0x1E, false, false);

        // The second press stops and does not leave the hotkey in the actions.
        press_recording_shortcut(&shared);
        assert!(!shared.recording.lock().unwrap().active);
        assert!(!shared.recording_via_shortcut.load(Ordering::SeqCst));
        assert!(sound
            .events()
            .contains(&SoundEvent::Play(Cue::RecordingStop, 70)));
        let ids = recorded_key_ids(&shared);
        assert!(ids.iter().any(|id| id == "KeyA"), "{ids:?}");
        for forbidden in ["KeyG", "ControlLeft", "ShiftLeft"] {
            assert!(!ids.iter().any(|id| id == forbidden), "{ids:?}");
        }
    }

    #[test]
    fn atalho_de_gravacao_bloqueia_sem_perfil_ou_com_modal_ou_captura() {
        // No active profile: error sound, no recording.
        let (shared, data, _input, sound) = test_shared_with_sound();
        data.lock().unwrap().profiles.clear();
        data.lock().unwrap().active_profile_id.clear();
        press_recording_shortcut(&shared);
        assert!(!shared.recording.lock().unwrap().active);
        assert_eq!(sound.events(), vec![SoundEvent::Play(Cue::RecordingError, 50)]);

        // Modal/dialog open: blocked.
        let (shared, _data, _input, sound) = test_shared_with_sound();
        shared.recording_modal_open.store(true, Ordering::SeqCst);
        press_recording_shortcut(&shared);
        assert!(!shared.recording.lock().unwrap().active);
        assert_eq!(sound.events(), vec![SoundEvent::Play(Cue::RecordingError, 50)]);

        // Shortcut capture active: blocked.
        let (shared, _data, _input, sound) = test_shared_with_sound();
        shared.start_pause_shortcut_capture();
        shared.toggle_recording_from_shortcut();
        assert!(!shared.recording.lock().unwrap().active);
        assert_eq!(sound.events(), vec![SoundEvent::Play(Cue::RecordingError, 50)]);

        // Editor open is not a blocking modal and records into the edited macro.
        let (shared, _data, _input, sound) = test_shared_with_sound();
        shared.recording_editor_open.store(true, Ordering::SeqCst);
        press_recording_shortcut(&shared);
        assert!(shared.recording.lock().unwrap().active);
        assert!(shared.recording_in_editor.load(Ordering::SeqCst));
        assert_eq!(sound.events(), vec![SoundEvent::Play(Cue::RecordingStart, 50)]);
    }

    #[test]
    fn f9_encerra_gravacao_iniciada_por_atalho_sem_salvar_automaticamente() {
        let (shared, _data, _input, sound) = test_shared_with_sound();
        press_recording_shortcut(&shared);
        assert!(shared.recording.lock().unwrap().active);
        sound.clear();
        reset_recording_clock(&shared);

        assert!(shared.handle_keyboard(0x78, 0x43, false, true));
        assert!(!shared.recording.lock().unwrap().active);
        assert!(!shared.recording_via_shortcut.load(Ordering::SeqCst));
        assert_eq!(sound.events(), vec![SoundEvent::Play(Cue::RecordingStop, 50)]);
    }

    #[test]
    fn som_toca_so_em_mudanca_real_de_estado_de_todas_as_origens() {
        let (shared, data, _input, sound) = test_shared_with_sound();
        // Inicialização: nenhum som.
        assert!(sound.events().is_empty());
        shared.set_paused(false);
        assert!(sound.events().is_empty());

        // Botão Pausar (comando explícito).
        shared.set_paused(true);
        assert_eq!(sound.events(), vec![SoundEvent::Play(Cue::Pause, 50)]);
        // Repetir o mesmo estado não toca de novo.
        shared.set_paused(true);
        assert_eq!(sound.events().len(), 1);

        // Menu da bandeja e atalho global (toggle_paused).
        shared.toggle_paused();
        assert_eq!(
            sound.events(),
            vec![
                SoundEvent::Play(Cue::Pause, 50),
                SoundEvent::Play(Cue::Resume, 50),
            ]
        );

        // Alternância rápida: cada mudança real toca; a última prevalece.
        shared.toggle_paused();
        shared.toggle_paused();
        assert_eq!(
            sound.events(),
            vec![
                SoundEvent::Play(Cue::Pause, 50),
                SoundEvent::Play(Cue::Resume, 50),
                SoundEvent::Play(Cue::Pause, 50),
                SoundEvent::Play(Cue::Resume, 50),
            ]
        );

        // O volume atual é lido na hora do toque.
        data.lock().unwrap().sound_volume = 80;
        shared.set_paused(true);
        assert_eq!(
            sound.events().last(),
            Some(&SoundEvent::Play(Cue::Pause, 80))
        );
    }

    #[test]
    fn som_silencia_com_volume_zero_sem_tocar() {
        let (shared, data, _input, sound) = test_shared_with_sound();
        data.lock().unwrap().sound_volume = 0;

        shared.set_paused(true);
        assert_eq!(sound.events(), vec![SoundEvent::Stop]);
        // Mesmo estado: nada muda.
        shared.set_paused(true);
        assert_eq!(sound.events().len(), 1);

        shared.toggle_paused();
        assert_eq!(sound.events(), vec![SoundEvent::Stop, SoundEvent::Stop]);
        assert!(!sound
            .events()
            .iter()
            .any(|event| matches!(event, SoundEvent::Play(..))));
    }

    fn macro_sound_plays(sound: &RecordingSound) -> Vec<SoundEvent> {
        sound
            .events()
            .into_iter()
            .filter(|event| {
                matches!(
                    event,
                    SoundEvent::Play(Cue::MacroActivate, _)
                        | SoundEvent::Play(Cue::MacroDeactivate, _)
                )
            })
            .collect()
    }

    #[test]
    fn som_de_ativacao_toca_uma_vez_por_disparo_em_cada_tipo() {
        let (shared, data, _input, sound) = test_shared_with_sound();

        // Uma única vez: cada aperto físico novo toca uma vez.
        bind_key(&data, "KeyA", MacroType::Once);
        press(&shared, 0x41, 0x1E, false);
        assert_eq!(
            macro_sound_plays(&sound),
            vec![SoundEvent::Play(Cue::MacroActivate, 50)]
        );
        // Autorrepeat (pressionar de novo sem soltar) não toca de novo.
        press(&shared, 0x41, 0x1E, false);
        assert_eq!(macro_sound_plays(&sound).len(), 1);
        release(&shared, 0x41, 0x1E, false);
        shared.wait_until_idle(Duration::from_millis(500));
        assert!(shared.running.lock().unwrap().is_empty());
        press(&shared, 0x41, 0x1E, false);
        assert_eq!(macro_sound_plays(&sound).len(), 2);
        release(&shared, 0x41, 0x1E, false);
        shared.wait_until_idle(Duration::from_millis(500));

        // Repetir: só ao começar; as voltas e o autorrepeat não tocam.
        bind_key(&data, "KeyB", MacroType::WhilePressed);
        let before = macro_sound_plays(&sound).len();
        press(&shared, 0x42, 0x30, false);
        press(&shared, 0x42, 0x30, false);
        thread::sleep(Duration::from_millis(30));
        assert_eq!(
            macro_sound_plays(&sound)[before..],
            [SoundEvent::Play(Cue::MacroActivate, 50)]
        );
        release(&shared, 0x42, 0x30, false);
        assert_eq!(macro_sound_plays(&sound).len(), before + 1);

        // Alternar: ligar toca Ativar; soltar não toca; apertar de novo toca
        // Desligar; o autorrepeat não desliga nem toca.
        bind_key(&data, "KeyC", MacroType::Toggle);
        let before = macro_sound_plays(&sound).len();
        press(&shared, 0x43, 0x2E, false);
        press(&shared, 0x43, 0x2E, false);
        assert_eq!(
            macro_sound_plays(&sound)[before..],
            [SoundEvent::Play(Cue::MacroActivate, 50)]
        );
        release(&shared, 0x43, 0x2E, false);
        assert_eq!(macro_sound_plays(&sound).len(), before + 1);
        press(&shared, 0x43, 0x2E, false);
        assert_eq!(
            macro_sound_plays(&sound)[before..],
            [
                SoundEvent::Play(Cue::MacroActivate, 50),
                SoundEvent::Play(Cue::MacroDeactivate, 50),
            ]
        );
        release(&shared, 0x43, 0x2E, false);

        // Mouse também toca Ativar ao acionar uma macro.
        bind_mouse_actions(&data, "M2", MacroType::Once, vec![]);
        let before = macro_sound_plays(&sound).len();
        assert!(shared.handle_mouse("M2", true, false));
        assert!(shared.handle_mouse("M2", false, false));
        assert_eq!(
            macro_sound_plays(&sound)[before..],
            [SoundEvent::Play(Cue::MacroActivate, 50)]
        );
    }

    #[test]
    fn som_de_macro_nao_toca_quando_pausado_desativado_ou_sem_execucao() {
        let (shared, data, _input, sound) = test_shared_with_sound();
        bind_key(&data, "KeyA", MacroType::Toggle);
        data.lock().unwrap().bindings[0].disabled = true;
        press(&shared, 0x41, 0x1E, false);
        release(&shared, 0x41, 0x1E, false);
        assert!(macro_sound_plays(&sound).is_empty());

        data.lock().unwrap().bindings[0].disabled = false;
        shared.set_paused(true);
        // O som de Pausar toca; o de ativar não.
        press(&shared, 0x41, 0x1E, false);
        release(&shared, 0x41, 0x1E, false);
        assert_eq!(
            sound.events(),
            vec![SoundEvent::Play(Cue::Pause, 50)]
        );

        // Retomar e pausar uma macro Alternar em execução: só Pausar/Retomar.
        shared.set_paused(false);
        press(&shared, 0x41, 0x1E, false);
        release(&shared, 0x41, 0x1E, false);
        let before = sound.events().len();
        shared.set_paused(true);
        assert_eq!(
            sound.events()[before..],
            [SoundEvent::Play(Cue::Pause, 50)]
        );
        assert!(!sound.events()[before..]
            .iter()
            .any(|event| matches!(event, SoundEvent::Play(Cue::MacroDeactivate, _))));

        // Vínculo apontando para macro inexistente não toca nada.
        let (shared, data, _input, sound) = test_shared_with_sound();
        bind_key(&data, "KeyA", MacroType::Once);
        data.lock().unwrap().macros.clear();
        press(&shared, 0x41, 0x1E, false);
        release(&shared, 0x41, 0x1E, false);
        assert!(sound.events().is_empty());
    }

    #[test]
    fn volumes_das_duas_linhas_sao_independentes_e_zero_nao_toca() {
        let (shared, data, _input, sound) = test_shared_with_sound();
        data.lock().unwrap().sound_volume = 20;
        data.lock().unwrap().macro_sound_volume = 80;
        bind_key(&data, "KeyC", MacroType::Toggle);
        press(&shared, 0x43, 0x2E, false);
        release(&shared, 0x43, 0x2E, false);
        press(&shared, 0x43, 0x2E, false);
        release(&shared, 0x43, 0x2E, false);
        assert_eq!(
            sound.events(),
            vec![
                SoundEvent::Play(Cue::MacroActivate, 80),
                SoundEvent::Play(Cue::MacroDeactivate, 80),
            ]
        );

        shared.set_paused(true);
        shared.set_paused(false);
        assert_eq!(
            sound.events()[2..],
            vec![
                SoundEvent::Play(Cue::Pause, 20),
                SoundEvent::Play(Cue::Resume, 20),
            ]
        );

        // Volume 0 da linha de macros: nenhum som de macro.
        data.lock().unwrap().macro_sound_volume = 0;
        let before = sound.events().len();
        press(&shared, 0x43, 0x2E, false);
        release(&shared, 0x43, 0x2E, false);
        assert_eq!(sound.events().len(), before);

        // Volume 0 de Pausar/Retomar continua interrompendo (Stop), sem tocar
        // sons de macro.
        data.lock().unwrap().sound_volume = 0;
        shared.set_paused(true);
        assert_eq!(sound.events().last(), Some(&SoundEvent::Stop));
    }

    #[test]
    fn f13_a_f24_sao_enviadas_como_vk_f13_a_vk_f24() {
        for (offset, id) in (13..=24).map(|n| format!("F{n}")).enumerate() {
            let vk = keys::vk_from_id(&id).expect("tecla especial conhecida");
            assert_eq!(vk, 0x7C + offset as u16, "{id}");
            assert!(is_direct_vk_key(vk), "{id}");
            assert_eq!(
                key_event_spec(vk, true),
                KeyEventSpec {
                    vk,
                    scan: 0,
                    flags: 0,
                },
                "{id} pressionar"
            );
            assert_eq!(
                key_event_spec(vk, false),
                KeyEventSpec {
                    vk,
                    scan: 0,
                    flags: KEYEVENTF_KEYUP.0,
                },
                "{id} soltar"
            );
        }
        // Print Screen continua usando o VK direto.
        assert_eq!(
            key_event_spec(VK_SNAPSHOT.0, true),
            KeyEventSpec {
                vk: VK_SNAPSHOT.0,
                scan: 0,
                flags: 0,
            }
        );
    }

    #[test]
    fn teclas_especiais_executam_nos_tres_tipos_de_macro() {
        for macro_type in [
            MacroType::Once,
            MacroType::WhilePressed,
            MacroType::Toggle,
        ] {
            for key in ["F13", "F24"] {
                let (shared, data, input) = test_shared_with_input();
                bind_key_actions(
                    &data,
                    "KeyA",
                    macro_type.clone(),
                    vec![
                        Action::Key {
                            id: key.into(),
                            label: key.into(),
                            down: true,
                        },
                        Action::Delay {
                            ms: 50,
                            unit: crate::model::DelayUnit::Ms,
                        },
                        Action::Key {
                            id: key.into(),
                            label: key.into(),
                            down: false,
                        },
                        Action::Delay {
                            ms: 10_000,
                            unit: crate::model::DelayUnit::Ms,
                        },
                    ],
                );
                press(&shared, 0x41, 0x1E, false);
                let esperado = vec![
                    InputEvent::Key(key.into(), true),
                    InputEvent::Key(key.into(), false),
                ];
                let deadline = Instant::now() + Duration::from_millis(800);
                loop {
                    if input.events() == esperado {
                        break;
                    }
                    assert!(
                        Instant::now() < deadline,
                        "{key} ({macro_type:?}) não enviou as duas etapas: {:?}",
                        input.events()
                    );
                    thread::sleep(Duration::from_millis(2));
                }
                shared.stop_all();
                shared.wait_until_idle(Duration::from_millis(500));
                assert_eq!(input.events(), esperado, "{key} ({macro_type:?})");
                assert!(shared.pressed.lock().unwrap().is_empty());
            }
        }
    }

    #[test]
    fn parar_com_tecla_especial_pressionada_solta_a_tecla() {
        let (shared, data, input) = test_shared_with_input();
        bind_key_actions(
            &data,
            "KeyA",
            MacroType::Toggle,
            vec![
                Action::Key {
                    id: "F20".into(),
                    label: "F20".into(),
                    down: true,
                },
                Action::Delay {
                    ms: 10_000,
                    unit: crate::model::DelayUnit::Ms,
                },
                Action::Key {
                    id: "F20".into(),
                    label: "F20".into(),
                    down: false,
                },
            ],
        );
        press(&shared, 0x41, 0x1E, false);
        let deadline = Instant::now() + Duration::from_millis(500);
        loop {
            if input
                .events()
                .contains(&InputEvent::Key("F20".into(), true))
            {
                break;
            }
            assert!(
                Instant::now() < deadline,
                "F20 não foi pressionada: {:?}",
                input.events()
            );
            thread::sleep(Duration::from_millis(2));
        }
        shared.stop_all();
        shared.wait_until_idle(Duration::from_millis(500));
        assert_eq!(
            input.events(),
            vec![
                InputEvent::Key("F20".into(), true),
                InputEvent::Key("F20".into(), false),
            ]
        );
        assert!(shared.pressed.lock().unwrap().is_empty());
    }

    #[test]
    fn profile_switch_sound_plays_only_on_real_changes_and_is_silent_at_startup() {
        let (shared, data, _input, sound) = test_shared_with_sound();
        {
            let mut guard = data.lock().unwrap();
            guard.profiles = vec![
                linked_profile("default", "Default", &[]),
                linked_profile("games", "Jogos", &[r"C:\Games\game.exe"]),
            ];
            guard.active_profile_id = "default".into();
            guard.manual_profile_id = "default".into();
            guard.profile_sound_volume = 80;
        }

        // Primeira avaliação da abertura: pode trocar, mas não toca.
        assert!(shared.apply_auto_switch_with_sound(
            Some(r"C:\Games\game.exe"),
            false,
            false
        ));
        assert!(sound.events().is_empty());
        assert_eq!(data.lock().unwrap().active_profile_id, "games");

        // Troca automática real depois da abertura toca no volume da linha.
        assert!(shared.apply_auto_switch(Some(r"C:\Other\app.exe"), false));
        assert_eq!(
            sound.events(),
            vec![SoundEvent::Play(Cue::ProfileSwitch, 80)]
        );
        assert_eq!(data.lock().unwrap().active_profile_id, "default");

        // Repetir o mesmo perfil não toca de novo.
        assert!(!shared.apply_auto_switch(Some(r"C:\Other\app.exe"), false));
        assert_eq!(sound.events().len(), 1);

        // Volume zero silencia a troca.
        data.lock().unwrap().profile_sound_volume = 0;
        assert!(shared.apply_auto_switch(Some(r"C:\Games\game.exe"), false));
        assert_eq!(sound.events().len(), 1);

        // Troca automática desligada: nada muda e nenhum som toca.
        data.lock().unwrap().auto_switch_profiles = false;
        data.lock().unwrap().profile_sound_volume = 80;
        assert!(!shared.apply_auto_switch(Some(r"C:\Other\app.exe"), false));
        assert_eq!(data.lock().unwrap().active_profile_id, "games");
        assert_eq!(sound.events().len(), 1);
    }

    #[test]
    fn forced_activation_plays_only_if_profile_changed() {
        let (shared, data, _input, sound) = test_shared_with_sound();
        {
            let mut guard = data.lock().unwrap();
            guard.profiles = vec![
                linked_profile("default", "Default", &[]),
                linked_profile("games", "Jogos", &[r"C:\Games\game.exe"]),
            ];
            guard.active_profile_id = "games".into();
            guard.manual_profile_id = "default".into();
            guard.profile_sound_volume = 50;
        }
        shared.activate_profile_after_link("games");
        assert!(sound.events().is_empty());

        shared.activate_profile_after_link("default");
        assert_eq!(
            sound.events(),
            vec![SoundEvent::Play(Cue::ProfileSwitch, 50)]
        );
    }

    fn linked_profile(id: &str, name: &str, programs: &[&str]) -> crate::model::Profile {
        crate::model::Profile {
            id: id.into(),
            name: name.into(),
            is_default: false,
            keyboard_size: crate::model::DEFAULT_KEYBOARD_SIZE.into(),
            keyboard_layout: crate::model::DEFAULT_KEYBOARD_LAYOUT.into(),
            programs: programs.iter().map(|item| item.to_string()).collect(),
        }
    }

    fn data_with_linked_profiles() -> (Arc<Mutex<AppData>>, Arc<EngineShared>) {
        let (shared, data) = test_shared();
        let mut guard = data.lock().unwrap();
        guard.profiles = vec![
            linked_profile("default", "Default", &[]),
            linked_profile("games", "Jogos", &[r"C:\Games\game.exe"]),
            linked_profile("work", "Trabalho", &[r"C:\Work\office.exe"]),
        ];
        guard.active_profile_id = "default".into();
        guard.manual_profile_id = "work".into();
        drop(guard);
        (data, shared)
    }

    #[test]
    fn auto_switch_stops_running_macros_and_preserves_pause() {
        let (data, shared) = data_with_linked_profiles();
        shared.paused.store(true, Ordering::SeqCst);
        let cancel = Arc::new(CancelToken::new());
        shared.running.lock().unwrap().insert(
            "m1".into(),
            Arc::new(Execution {
                macro_id: "m1".into(),
                macro_type: MacroType::Once,
                cancel: cancel.clone(),
                physical: "keyboard:30:false".into(),
            }),
        );
        let switched = shared.apply_auto_switch(Some(r"C:\Games\game.exe"), false);
        assert!(switched);
        assert_eq!(data.lock().unwrap().active_profile_id, "games");
        assert!(cancel.is_cancelled());
        assert!(shared.paused.load(Ordering::SeqCst));
        // Automatic switching never changes the last hand-picked profile.
        assert_eq!(data.lock().unwrap().manual_profile_id, "work");
    }

    #[test]
    fn auto_switch_does_not_switch_when_app_or_blocked_or_recording() {
        let (data, shared) = data_with_linked_profiles();

        assert!(!shared.apply_auto_switch(Some(r"C:\Games\game.exe"), true));
        assert_eq!(data.lock().unwrap().active_profile_id, "default");

        shared.set_auto_switch_blocked(true);
        assert!(!shared.apply_auto_switch(Some(r"C:\Games\game.exe"), false));
        assert_eq!(data.lock().unwrap().active_profile_id, "default");
        shared.set_auto_switch_blocked(false);

        shared.recording.lock().unwrap().active = true;
        assert!(!shared.apply_auto_switch(Some(r"C:\Games\game.exe"), false));
        assert_eq!(data.lock().unwrap().active_profile_id, "default");
        shared.recording.lock().unwrap().active = false;

        // Once unblocked, the linked program switches after the timer tick.
        assert!(shared.apply_auto_switch(Some(r"C:\Games\game.exe"), false));
        assert_eq!(data.lock().unwrap().active_profile_id, "games");
    }

    #[test]
    fn unlinked_program_returns_to_last_manual_profile() {
        let (data, shared) = data_with_linked_profiles();
        data.lock().unwrap().active_profile_id = "games".into();
        assert!(shared.apply_auto_switch(Some(r"C:\Other\app.exe"), false));
        assert_eq!(data.lock().unwrap().active_profile_id, "work");
        // Desktop/no process also counts as no linked program.
        data.lock().unwrap().active_profile_id = "default".into();
        assert!(shared.apply_auto_switch(None, false));
        assert_eq!(data.lock().unwrap().active_profile_id, "work");
    }

    #[test]
    fn deleted_profile_is_cleaned_from_links() {
        let (data, _shared) = data_with_linked_profiles();
        let mut guard = data.lock().unwrap();
        assert!(!guard.delete_profile("games").unwrap());
        guard.normalize();
        assert!(guard.profiles.iter().all(|p| p.id != "games"));
        assert!(guard
            .profiles
            .iter()
            .all(|p| p.programs.iter().all(|program| !program.contains("game.exe"))));
    }
}
