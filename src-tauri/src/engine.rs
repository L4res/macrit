use crate::keys;
use crate::model::{Action, AppData, Binding, Device, Macro, MacroType, SystemAction};
use std::collections::{HashMap, HashSet};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};
use tauri::Emitter;

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    MapVirtualKeyW, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT,
    KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE,
    MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP,
    MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, MOUSEINPUT,
    MOUSE_EVENT_FLAGS, MAPVK_VK_TO_VSC, VIRTUAL_KEY, GetAsyncKeyState, RegisterHotKey,
    MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, VK_CONTROL, VK_LCONTROL, VK_LSHIFT, VK_LWIN,
    VK_MENU, VK_RCONTROL, VK_RSHIFT, VK_RWIN, VK_SHIFT,
};
use windows::Win32::System::Threading::GetCurrentProcessId;
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetAncestor, GetForegroundWindow, GetMessageW,
    GetWindowThreadProcessId, SetWindowsHookExW, TranslateMessage, WindowFromPoint, GA_ROOT,
    KBDLLHOOKSTRUCT, LLKHF_INJECTED, LLMHF_INJECTED, MSG, MSLLHOOKSTRUCT, WH_KEYBOARD_LL,
    WH_MOUSE_LL, WM_KEYDOWN, WM_KEYUP, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN,
    WM_MBUTTONUP, WM_RBUTTONDOWN, WM_RBUTTONUP, WM_SYSKEYDOWN, WM_SYSKEYUP, WM_XBUTTONDOWN,
    WM_XBUTTONUP, WM_HOTKEY,
};

#[link(name = "winmm")]
extern "system" {
    fn timeBeginPeriod(period: u32) -> u32;
}

static ENGINE: OnceLock<Arc<EngineShared>> = OnceLock::new();

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
// Identificador do atalho global Ctrl+Shift+M (pausa/retoma).
const PAUSE_HOTKEY_ID: i32 = 0x4D43;
const PAUSE_HOTKEY_VK: u32 = 0x4D; // tecla M

struct RecordingState {
    active: bool,
    actions: Vec<Action>,
    last: Option<Instant>,
    started: Instant,
    down_keys: HashSet<u16>,
    down_buttons: HashSet<String>,
}

impl RecordingState {
    fn new() -> Self {
        Self {
            active: false,
            actions: Vec::new(),
            last: None,
            started: Instant::now(),
            down_keys: HashSet::new(),
            down_buttons: HashSet::new(),
        }
    }

    fn push(&mut self, action: Action) {
        let now = Instant::now();
        if let Some(last) = self.last {
            let elapsed = now.duration_since(last).as_millis() as u64;
            if elapsed >= 5 {
                if let Some(Action::Delay { ms }) = self.actions.last_mut() {
                    *ms += elapsed;
                } else {
                    self.actions.push(Action::Delay { ms: elapsed });
                }
            }
        }
        self.last = Some(now);
        self.actions.push(action);
    }
}

struct AutoClickState {
    slot: String,
    stop: Arc<AtomicBool>,
}

#[derive(Clone)]
enum ClickTarget {
    Key(String),
    Mouse(String),
}

pub struct EngineShared {
    data: Arc<Mutex<AppData>>,
    recording: Mutex<RecordingState>,
    slots: Mutex<HashMap<String, Arc<AtomicBool>>>,
    auto_click: Mutex<Option<AutoClickState>>,
    one_shots: Mutex<Vec<Arc<AtomicBool>>>,
    pressed: Mutex<HashSet<String>>,
    paused: AtomicBool,
    pause_hotkey_down: AtomicBool,
    // Modificadores do atalho rastreados pelo próprio hook. Complementam
    // GetAsyncKeyState, que em alguns drivers não reflete o estado durante o
    // callback de baixo nível.
    hotkey_ctrl_left: AtomicBool,
    hotkey_ctrl_right: AtomicBool,
    hotkey_shift_left: AtomicBool,
    hotkey_shift_right: AtomicBool,
    last_hotkey_toggle: Mutex<Option<Instant>>,
    hotkey_modifiers_until: Mutex<Option<Instant>>,
    app_hwnd: AtomicIsize,
    app: tauri::AppHandle,
}

#[derive(Clone)]
pub struct Engine {
    shared: Arc<EngineShared>,
}

impl Engine {
    pub fn new(data: Arc<Mutex<AppData>>, app_hwnd: isize, app: tauri::AppHandle) -> Self {
        let shared = Arc::new(EngineShared {
            data,
            recording: Mutex::new(RecordingState::new()),
            slots: Mutex::new(HashMap::new()),
            auto_click: Mutex::new(None),
            one_shots: Mutex::new(Vec::new()),
            pressed: Mutex::new(HashSet::new()),
            paused: AtomicBool::new(false),
            pause_hotkey_down: AtomicBool::new(false),
            hotkey_ctrl_left: AtomicBool::new(false),
            hotkey_ctrl_right: AtomicBool::new(false),
            hotkey_shift_left: AtomicBool::new(false),
            hotkey_shift_right: AtomicBool::new(false),
            last_hotkey_toggle: Mutex::new(None),
            hotkey_modifiers_until: Mutex::new(None),
            app_hwnd: AtomicIsize::new(app_hwnd),
            app,
        });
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

    pub fn start_recording(&self) {
        let mut rec = self.shared.recording.lock().unwrap();
        *rec = RecordingState::new();
        rec.active = true;
    }

    pub fn stop_recording(&self, drop_stop_click: bool) -> Vec<Action> {
        let mut actions = self.shared.finish_recording();
        if drop_stop_click {
            remove_trailing_primary_click(&mut actions);
        }
        actions
    }

    pub fn recording_status(&self) -> (bool, usize) {
        let rec = self.shared.recording.lock().unwrap();
        (rec.active, rec.actions.len())
    }

    /// Records a key reported by the webview. The global low-level hook also
    /// reports the same physical key; `record_key` deduplicates equal
    /// down/up transitions, so this is a safe fallback for when another
    /// low-level hook (e.g. the WebView2 one) consumes the event before ours
    /// while the Macrit window is focused.
    pub fn record_ui_key(&self, id: &str, down: bool) {
        if let Some(vk) = keys::vk_from_id(id) {
            self.shared.record_key(vk, down);
        }
    }

    /// Fallback used by the webview to report mouse buttons while the Macrit
    /// window is focused. The global mouse hook normally captures them too;
    /// `record_mouse` deduplicates equal down/up transitions.
    pub fn record_ui_mouse(&self, button: &str, down: bool) {
        if keys::is_mouse_button(button) {
            self.shared.record_mouse(button, down);
        }
    }

    pub fn stop_all(&self) {
        self.shared.stop_all();
    }
}

fn is_this_process_window(hwnd: HWND) -> bool {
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
    fn stop_all(&self) {
        {
            let mut slots = self.slots.lock().unwrap();
            for (_, stop) in slots.drain() {
                stop.store(true, Ordering::Relaxed);
            }
        }
        if let Some(auto) = self.auto_click.lock().unwrap().take() {
            auto.stop.store(true, Ordering::Relaxed);
        }
        for stop in self.one_shots.lock().unwrap().drain(..) {
            stop.store(true, Ordering::Relaxed);
        }
        self.pressed.lock().unwrap().clear();
    }

    fn set_paused(&self, paused: bool) {
        self.paused.store(paused, Ordering::Relaxed);
        if paused {
            self.stop_all();
        }
        let _ = self.app.emit("engine-paused", paused);
    }

    fn toggle_paused(&self) {
        let paused = !self.paused.load(Ordering::Relaxed);
        self.set_paused(paused);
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
        self.mark_hotkey_modifiers();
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
        let mut rec = self.recording.lock().unwrap();
        rec.active = false;
        rec.last = None;
        rec.down_keys.clear();
        rec.down_buttons.clear();
    }

    fn finish_recording(&self) -> Vec<Action> {
        self.halt_recording();
        let mut rec = self.recording.lock().unwrap();
        std::mem::take(&mut rec.actions)
    }

    fn switch_modifier_down() -> bool {
        // Alt combos (Alt+Tab, etc.) are ignored while recording. Win combos
        // must be recorded normally, so Win is not treated as a switch
        // modifier anymore (the Win key itself is also blocked by the hook,
        // preventing the Start menu from opening).
        unsafe { GetAsyncKeyState(VK_MENU.0 as i32) < 0 }
    }

    fn record_key(&self, vk: u16, down: bool) {
        let mut rec = self.recording.lock().unwrap();
        if !rec.active {
            return;
        }
        // The webview fallback may deliver the chord modifiers after the hook
        // already recognised Ctrl+Shift+M. Never let them into the macro.
        if Self::is_hotkey_modifier_key(vk)
            && (self.pause_hotkey_down.load(Ordering::Relaxed)
                || self.hotkey_modifiers_suppressed())
        {
            if !down {
                rec.down_keys.remove(&vk);
            }
            return;
        }
        if rec.started.elapsed() < Duration::from_millis(200) || Self::switch_modifier_down() {
            return;
        }
        if down {
            if !rec.down_keys.insert(vk) {
                return;
            }
        } else if !rec.down_keys.remove(&vk) {
            return;
        }
        let id = keys::id_from_vk(vk);
        let label = keys::label_for_id(&id);
        rec.push(Action::Key {
            id,
            label,
            down,
        });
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

    fn handle_keyboard(&self, vk: u16, down: bool) -> bool {
        // O estado dos modificadores é atualizado antes de qualquer decisão.
        // Isso cobre Ctrl/Shift da esquerda e da direita, mesmo que
        // GetAsyncKeyState esteja atrasado dentro do hook.
        self.track_hotkey_modifier(vk, down);

        // Read the flag before touching the recorder again: holding the mutex
        // guard across `halt_recording`/`record_key` would deadlock.
        let recording = self.recording.lock().unwrap().active;

        // Ctrl+Shift+M toggles the pause globally, including while a macro is
        // being recorded. The chord is reserved: it must never become a macro
        // step and M must not reach the foreground application.
        if vk == PAUSE_HOTKEY_VK as u16 {
            if down {
                if self.pause_hotkey_modifiers_down() {
                    if !self.pause_hotkey_down.swap(true, Ordering::Relaxed) {
                        if recording {
                            self.drop_hotkey_modifier_actions();
                        }
                        self.request_pause_toggle();
                    }
                    return true;
                }
            } else if self.pause_hotkey_down.swap(false, Ordering::Relaxed) {
                return true;
            }
        }

        // Keep the chord modifiers out of the recording while M is held.
        // They are still allowed through so applications do not get stuck
        // thinking Ctrl/Shift are pressed forever.
        if recording
            && Self::is_hotkey_modifier_key(vk)
            && (self.pause_hotkey_down.load(Ordering::Relaxed)
                || self.hotkey_modifiers_suppressed())
        {
            self.recording.lock().unwrap().down_keys.remove(&vk);
            return false;
        }

        // F9 must stop the recording even when the Macrit window itself is
        // focused. It only halts the capture; the collected actions are
        // returned by the next `stop_recording` call from the frontend.
        if vk == 0x78 && down && recording {
            self.halt_recording();
            return true;
        }

        if recording {
            // The Win key is consumed so the Start menu does not open; the
            // low-level hook records it (and the following keys) as normal
            // macro steps, including the key-up.
            if Self::is_win_key(vk) {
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
        let id = keys::id_from_vk(vk);
        let slot = format!("{}:{}", Device::Keyboard.as_str(), id);
        if down {
            if self.stop_auto_click_for_slot(&slot) {
                return true;
            }
        } else {
            // Garante a limpeza do estado mesmo com o Macrit em primeiro plano.
            self.pressed.lock().unwrap().remove(&slot);
        }
        if self.app_is_foreground() {
            return false;
        }
        self.trigger(Device::Keyboard, &id, down)
    }

    fn is_win_key(vk: u16) -> bool {
        vk == VK_LWIN.0 || vk == VK_RWIN.0
    }

    fn track_hotkey_modifier(&self, vk: u16, down: bool) {
        let slot = match vk {
            v if v == VK_LCONTROL.0 => &self.hotkey_ctrl_left,
            v if v == VK_RCONTROL.0 => &self.hotkey_ctrl_right,
            v if v == VK_LSHIFT.0 => &self.hotkey_shift_left,
            v if v == VK_RSHIFT.0 => &self.hotkey_shift_right,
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
            _ => return,
        };
        slot.store(down, Ordering::Relaxed);
    }

    fn pause_hotkey_modifiers_down(&self) -> bool {
        // Usa o estado rastreado pelo hook (confiável mesmo quando
        // GetAsyncKeyState não foi atualizado) e confirma com as teclas
        // genéricas e as variantes esquerda/direita.
        let ctrl_tracked = self.hotkey_ctrl_left.load(Ordering::Relaxed)
            || self.hotkey_ctrl_right.load(Ordering::Relaxed);
        let shift_tracked = self.hotkey_shift_left.load(Ordering::Relaxed)
            || self.hotkey_shift_right.load(Ordering::Relaxed);
        unsafe {
            let ctrl = ctrl_tracked
                || GetAsyncKeyState(VK_CONTROL.0 as i32) < 0
                || GetAsyncKeyState(VK_LCONTROL.0 as i32) < 0
                || GetAsyncKeyState(VK_RCONTROL.0 as i32) < 0;
            let shift = shift_tracked
                || GetAsyncKeyState(VK_SHIFT.0 as i32) < 0
                || GetAsyncKeyState(VK_LSHIFT.0 as i32) < 0
                || GetAsyncKeyState(VK_RSHIFT.0 as i32) < 0;
            ctrl && shift
        }
    }

    fn is_hotkey_modifier_key(vk: u16) -> bool {
        vk == VK_CONTROL.0
            || vk == VK_SHIFT.0
            || vk == VK_LCONTROL.0
            || vk == VK_RCONTROL.0
            || vk == VK_LSHIFT.0
            || vk == VK_RSHIFT.0
    }

    fn is_hotkey_modifier_id(id: &str) -> bool {
        matches!(
            id,
            "ControlLeft" | "ControlRight" | "ShiftLeft" | "ShiftRight"
        )
    }

    /// Removes the Ctrl/Shift steps that were recorded just before the pause
    /// chord was recognised, together with the delays inserted between them.
    fn drop_hotkey_modifier_actions(&self) {
        let mut rec = self.recording.lock().unwrap();
        if !rec.active {
            return;
        }
        for vk in [
            VK_CONTROL.0,
            VK_SHIFT.0,
            VK_LCONTROL.0,
            VK_RCONTROL.0,
            VK_LSHIFT.0,
            VK_RSHIFT.0,
        ] {
            rec.down_keys.remove(&vk);
        }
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

    /// Interrompe o Auto-Click quando o mesmo gatilho que o iniciou é
    /// pressionado novamente. A checagem é feita antes dos filtros de janela
    /// em primeiro plano para que o botão sempre consiga desligar a repetição,
    /// mesmo que o cursor esteja sobre o Macrit ou que um key-up tenha sido
    /// perdido.
    fn stop_auto_click_for_slot(&self, slot: &str) -> bool {
        let mut active = self.auto_click.lock().unwrap();
        if let Some(current) = active.as_ref() {
            if current.slot == slot {
                current.stop.store(true, Ordering::Relaxed);
                *active = None;
                // Mantém o gatilho marcado como pressionado até o key-up para
                // que a repetição automática do teclado não reinicie o
                // Auto-Click logo após desligá-lo.
                self.pressed.lock().unwrap().insert(slot.to_string());
                return true;
            }
        }
        false
    }

    fn handle_mouse(&self, button: &str, down: bool, over_app: bool) -> bool {
        let recording = self.recording.lock().unwrap().active;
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
        // O mesmo botão que iniciou o Auto-Click precisa conseguir desligá-lo
        // mesmo sobre a janela do Macrit.
        let slot = format!("{}:{}", Device::Mouse.as_str(), button);
        if down {
            if self.stop_auto_click_for_slot(&slot) {
                return true;
            }
        } else {
            self.pressed.lock().unwrap().remove(&slot);
        }
        // Outside recording, clicks on the Macrit window itself are UI
        // interactions (editing the macro, opening menus, etc.), so they are
        // never treated as macro triggers.
        if over_app || self.app_is_foreground() {
            return false;
        }
        self.trigger(Device::Mouse, button, down)
    }

    fn trigger(&self, device: Device, button_id: &str, down: bool) -> bool {
        if self.paused.load(Ordering::Relaxed) {
            return false;
        }

        let macro_opt = {
            let data = self.data.lock().unwrap();
            let binding: Option<Binding> = data
                .bindings
                .iter()
                .find(|b| {
                    b.profile_id == data.active_profile_id
                        && b.device == device
                        && b.button_id == button_id
                })
                .cloned();
            let Some(binding) = binding else {
                return false;
            };
            if binding.disabled {
                return true;
            }
            let Some(macro_id) = binding.macro_id else {
                return false;
            };
            data.macros
                .iter()
                .find(|m| m.id == macro_id && m.device == device)
                .cloned()
        };

        let Some(mac) = macro_opt else {
            return false;
        };
        let slot = format!("{}:{}", device.as_str(), button_id);

        // Only the first key-down should act. Windows keeps sending repeated
        // key-down messages while a key is held, which would otherwise fire
        // "Once" macros again and rapidly flip "Toggle" macros on and off.
        let fresh = if down {
            self.pressed.lock().unwrap().insert(slot.clone())
        } else {
            self.pressed.lock().unwrap().remove(&slot);
            true
        };
        if !fresh {
            return true;
        }

        match mac.macro_type {
            MacroType::Once => {
                if down {
                    let stop = Arc::new(AtomicBool::new(false));
                    self.one_shots.lock().unwrap().push(stop.clone());
                    let shared = self.clone_shared_for_thread();
                    thread::spawn(move || {
                        execute_macro(shared.clone(), mac, stop.clone(), false);
                        shared.finish_one_shot(&stop);
                    });
                }
                true
            }
            MacroType::WhilePressed => {
                if down {
                    let mut slots = self.slots.lock().unwrap();
                    if !slots.contains_key(&slot) {
                        let stop = Arc::new(AtomicBool::new(false));
                        slots.insert(slot.clone(), stop.clone());
                        drop(slots);
                        let shared = self.clone_shared_for_thread();
                        let thread_slot = slot.clone();
                        thread::spawn(move || {
                            execute_macro(shared.clone(), mac, stop.clone(), true);
                            shared.finish_slot(&thread_slot, &stop);
                        });
                    }
                } else {
                    if let Some(stop) = self.slots.lock().unwrap().remove(&slot) {
                        stop.store(true, Ordering::Relaxed);
                    }
                }
                true
            }
            MacroType::Toggle => {
                if down {
                    let existing = self.slots.lock().unwrap().remove(&slot);
                    if let Some(stop) = existing {
                        stop.store(true, Ordering::Relaxed);
                    } else {
                        let stop = Arc::new(AtomicBool::new(false));
                        self.slots.lock().unwrap().insert(slot.clone(), stop.clone());
                        let shared = self.clone_shared_for_thread();
                        let thread_slot = slot.clone();
                        thread::spawn(move || {
                            execute_macro(shared.clone(), mac, stop.clone(), true);
                            shared.finish_slot(&thread_slot, &stop);
                        });
                    }
                }
                true
            }
            MacroType::AutoClick => {
                if down {
                    let target = auto_click_target(&mac.actions);
                    self.toggle_auto_click(slot, target);
                }
                true
            }
        }
    }

    fn toggle_auto_click(&self, slot: String, target: Option<ClickTarget>) {
        let mut active = self.auto_click.lock().unwrap();
        if let Some(current) = active.as_ref() {
            if current.slot == slot {
                current.stop.store(true, Ordering::Relaxed);
                *active = None;
                return;
            }
        }
        let Some(target) = target else {
            return;
        };
        if let Some(previous) = active.take() {
            previous.stop.store(true, Ordering::Relaxed);
        }
        let stop = Arc::new(AtomicBool::new(false));
        *active = Some(AutoClickState {
            slot: slot.clone(),
            stop: stop.clone(),
        });
        drop(active);
        thread::spawn(move || {
            // Repeat the button/key recorded in the macro once per millisecond
            // until the same trigger is pressed again or the engine is paused.
            while !stop.load(Ordering::Relaxed) {
                match &target {
                    ClickTarget::Mouse(button) => {
                        send_mouse(button, true);
                        send_mouse(button, false);
                    }
                    ClickTarget::Key(id) => {
                        send_key(id, true);
                        send_key(id, false);
                    }
                }
                thread::sleep(Duration::from_millis(1));
            }
        });
    }

    fn clone_shared_for_thread(&self) -> Arc<EngineShared> {
        ENGINE.get().expect("engine initialized").clone()
    }

    fn finish_slot(&self, slot: &str, stop: &Arc<AtomicBool>) {
        let mut slots = self.slots.lock().unwrap();
        if let Some(existing) = slots.get(slot) {
            if Arc::ptr_eq(existing, stop) {
                slots.remove(slot);
            }
        }
    }

    fn finish_one_shot(&self, stop: &Arc<AtomicBool>) {
        self.one_shots
            .lock()
            .unwrap()
            .retain(|existing| !Arc::ptr_eq(existing, stop));
    }
}

fn is_primary_click(action: &Action, down: bool) -> bool {
    matches!(
        action,
        Action::Mouse { button, down: action_down, .. }
            if button == "M1" && *action_down == down
    )
}

fn auto_click_target(actions: &[Action]) -> Option<ClickTarget> {
    actions.iter().find_map(|action| match action {
        Action::Key { id, .. } => Some(ClickTarget::Key(id.clone())),
        Action::Mouse { button, .. } => Some(ClickTarget::Mouse(button.clone())),
        _ => None,
    })
}

fn is_delay(action: &Action) -> bool {
    matches!(action, Action::Delay { .. })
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
            Some(index)
                if !actions[index + 1..last_index].iter().any(|a| !is_delay(a)) =>
            {
                index
            }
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

fn execute_macro(shared: Arc<EngineShared>, mac: Macro, stop: Arc<AtomicBool>, looping: bool) {
    loop {
        if shared.paused.load(Ordering::Relaxed) {
            break;
        }
        let mut held_keys: Vec<String> = Vec::new();
        let mut held_mouse: Vec<String> = Vec::new();

        for action in &mac.actions {
            if stop.load(Ordering::Relaxed) || shared.paused.load(Ordering::Relaxed) {
                break;
            }
            match action {
                Action::Key { id, down, .. } => {
                    send_key(id, *down);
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
                        send_mouse(button, *down);
                        if *down {
                            if !held_mouse.contains(button) {
                                held_mouse.push(button.clone());
                            }
                        } else {
                            held_mouse.retain(|b| b != button);
                        }
                    }
                }
                Action::Delay { ms } => {
                    interruptible_sleep(*ms, &stop);
                }
                Action::Launch { path } => {
                    launch_app(path);
                }
                Action::System { action } => {
                    run_system_action(action);
                }
            }
        }

        for id in held_keys.iter().rev() {
            send_key(id, false);
        }
        for button in held_mouse.iter().rev() {
            send_mouse(button, false);
        }

        if !looping || stop.load(Ordering::Relaxed) || shared.paused.load(Ordering::Relaxed) {
            break;
        }
        interruptible_sleep(2, &stop);
    }
}

fn interruptible_sleep(ms: u64, stop: &AtomicBool) {
    let mut remaining = ms;
    while remaining > 0 {
        if stop.load(Ordering::Relaxed) {
            return;
        }
        let chunk = remaining.min(10);
        thread::sleep(Duration::from_millis(chunk));
        remaining -= chunk;
    }
}

fn is_extended_key(vk: u16) -> bool {
    matches!(
        vk,
        0x21 | 0x22 | 0x23 | 0x24 | 0x25 | 0x26 | 0x27 | 0x28 | 0x2D | 0x2E | 0x2C | 0x90
            | 0x6F | 0xA3 | 0xA5 | 0x5B | 0x5C | 0x5D
    )
}

fn send_key(id: &str, down: bool) {
    let Some(vk) = keys::vk_from_id(id) else {
        return;
    };
    let scan = unsafe { MapVirtualKeyW(vk as u32, MAPVK_VK_TO_VSC) } as u16;
    let mut flags = KEYEVENTF_SCANCODE;
    if !down {
        flags |= KEYEVENTF_KEYUP;
    }
    if is_extended_key(vk) {
        flags |= KEYEVENTF_EXTENDEDKEY;
    }
    let input = INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(0),
                wScan: scan,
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
    }
}

fn log_hotkey_failure(message: &str) {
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

fn run_hooks(shared: Arc<EngineShared>) {
    unsafe {
        let _ = timeBeginPeriod(1);
        // Registra o atalho global de pausa na mesma thread da fila de
        // mensagens. O hook de baixo nível continua sendo o caminho principal,
        // mas o RegisterHotKey garante o funcionamento mesmo quando outro hook
        // (por exemplo, o do WebView2) consome Ctrl+Shift+M antes do nosso.
        let hotkey = RegisterHotKey(
            None,
            PAUSE_HOTKEY_ID,
            MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT,
            PAUSE_HOTKEY_VK,
        );
        if let Err(err) = &hotkey {
            let message = format!("[macrit] não foi possível registrar o atalho Ctrl+Shift+M: {err}");
            eprintln!("{message}");
            log_hotkey_failure(&message);
        }
        let keyboard = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_proc), None, 0);
        let mouse = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), None, 0);
        match (&keyboard, &mouse) {
            (Ok(_), Ok(_)) => eprintln!("[macrit] hooks de teclado e mouse ativos"),
            _ => {
                let message = "[macrit] falha ao instalar hooks do sistema";
                eprintln!("{message}");
                log_hotkey_failure(message);
            }
        }
        let _keep = (keyboard, mouse);
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
            if msg.message == WM_HOTKEY && msg.wParam.0 as i32 == PAUSE_HOTKEY_ID {
                // Evita alternar duas vezes quando o hook já tratou a tecla.
                // O atalho também funciona durante a gravação; nesse caso os
                // modificadores já gravados são descartados.
                if !shared.pause_hotkey_down.load(Ordering::Relaxed) {
                    let recording = shared.recording.lock().unwrap().active;
                    if recording {
                        shared.drop_hotkey_modifier_actions();
                    }
                    shared.request_pause_toggle();
                }
                continue;
            }
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

unsafe extern "system" fn keyboard_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 {
        let info = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
        if !info.flags.contains(LLKHF_INJECTED) {
            let message = wparam.0 as u32;
            let down = message == WM_KEYDOWN || message == WM_SYSKEYDOWN;
            let up = message == WM_KEYUP || message == WM_SYSKEYUP;
            if down || up {
                if let Some(engine) = ENGINE.get() {
                    if engine.handle_keyboard(info.vkCode as u16, down) {
                        return LRESULT(1);
                    }
                }
            }
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}

unsafe extern "system" fn mouse_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 {
        let info = &*(lparam.0 as *const MSLLHOOKSTRUCT);
        if info.flags & LLMHF_INJECTED == 0 {
            // For WM_XBUTTONDOWN/WM_XBUTTONUP the high word of wParam holds
            // the X button identifier, so compare only the message id in the
            // low word. Without this mask M4/M5 never match and are dropped.
            let message = (wparam.0 as u32) & 0xFFFF;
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
                let over_app = is_this_process_window(WindowFromPoint(info.pt));
                if let Some(engine) = ENGINE.get() {
                    if engine.handle_mouse(button, down, over_app) {
                        return LRESULT(1);
                    }
                }
            }
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}
