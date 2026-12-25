//! Posição, tamanho e estado maximizado da janela principal.
//!
//! O `tauri-plugin-window-state` cuida de acompanhar as mudanças e gravar o
//! arquivo de estado; a restauração é feita aqui para validar o estado salvo
//! contra os monitores atuais e aplicar a posição antes de mostrar a janela.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, Monitor, PhysicalPosition, PhysicalSize};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

/// Tamanho interno padrão em pixels lógicos.
pub const DEFAULT_WIDTH_LOGICAL: f64 = 1440.0;
pub const DEFAULT_HEIGHT_LOGICAL: f64 = 820.0;

/// Limites normais (posição externa e tamanho interno) guardados à parte do
/// arquivo do plugin. O plugin não atualiza `prev_x`/`prev_y` ao gravar o
/// estado, então o lado normal é preservado aqui para que, ao sair do
/// maximizado, a janela volte exatamente à última posição/tamanho normais.
const NORMAL_STATE_FILENAME: &str = ".window-state-normal.json";

/// Nunca acompanhar visibilidade: a janela pode estar oculta na bandeja ou
/// minimizada, e isso não pode virar estado restaurado.
pub const STATE_FLAGS: StateFlags = StateFlags::POSITION
    .union(StateFlags::SIZE)
    .union(StateFlags::MAXIMIZED);

// Quanto da janela precisa aparecer na área de trabalho de algum monitor para
// a posição salva ser considerada acessível (em pixels lógicos).
const MIN_VISIBLE_WIDTH_LOGICAL: f64 = 80.0;
const MIN_VISIBLE_HEIGHT_LOGICAL: f64 = 40.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: i64,
    pub y: i64,
    pub width: i64,
    pub height: i64,
}

impl Rect {
    fn right(self) -> i64 {
        self.x + self.width
    }

    fn bottom(self) -> i64 {
        self.y + self.height
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MonitorGeometry {
    pub work_area: Rect,
    pub scale_factor: f64,
}

/// Estado como o plugin grava em `.window-state.json`.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct SavedWindowState {
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub prev_x: i32,
    pub prev_y: i32,
    pub maximized: bool,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq, Serialize)]
#[serde(default)]
pub struct NormalPlacement {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// Último tamanho/posição normais vistos enquanto a janela está visível e nem
/// minimizada nem maximizada.
#[derive(Default)]
pub struct PlacementTracker(Mutex<Option<NormalPlacement>>);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RestorePlan {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

fn valid_scale(scale_factor: f64) -> f64 {
    if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    }
}

/// Indica se a janela padrão cabe na área de trabalho do monitor.
pub fn default_fits(work_area: Rect, scale_factor: f64) -> bool {
    let scale = valid_scale(scale_factor);
    DEFAULT_WIDTH_LOGICAL * scale <= work_area.width as f64 + 0.5
        && DEFAULT_HEIGHT_LOGICAL * scale <= work_area.height as f64 + 0.5
}

/// Posição superior esquerda para centralizar uma janela externa na área de
/// trabalho (a moldura faz parte do tamanho externo).
pub fn centered_position(work_area: Rect, outer_width: i64, outer_height: i64) -> (i64, i64) {
    (
        work_area.x + (work_area.width - outer_width).div_euclid(2),
        work_area.y + (work_area.height - outer_height).div_euclid(2),
    )
}

fn visible_enough(window: Rect, work_area: Rect, scale_factor: f64) -> bool {
    let width = window.right().min(work_area.right()) - window.x.max(work_area.x);
    let height = window.bottom().min(work_area.bottom()) - window.y.max(work_area.y);
    if width <= 0 || height <= 0 {
        return false;
    }
    let scale = valid_scale(scale_factor);
    let min_width = ((MIN_VISIBLE_WIDTH_LOGICAL * scale).ceil() as i64).min(window.width);
    let min_height = ((MIN_VISIBLE_HEIGHT_LOGICAL * scale).ceil() as i64).min(window.height);
    width >= min_width && height >= min_height
}

/// Valida a posição salva contra os monitores atuais. Retorna `None` quando
/// não há estado salvo, o tamanho é inválido ou a janela ficaria fora da tela
/// (por exemplo, o monitor salvo foi desconectado).
pub fn saved_placement(
    saved: &SavedWindowState,
    normal: Option<&NormalPlacement>,
    monitors: &[MonitorGeometry],
) -> Option<RestorePlan> {
    if monitors.is_empty() {
        return None;
    }
    let candidate = if saved.maximized {
        match normal.filter(|value| value.width > 0 && value.height > 0) {
            Some(value) => *value,
            None => NormalPlacement {
                x: saved.prev_x,
                y: saved.prev_y,
                width: saved.width,
                height: saved.height,
            },
        }
    } else {
        NormalPlacement {
            x: saved.x,
            y: saved.y,
            width: saved.width,
            height: saved.height,
        }
    };
    if candidate.width == 0 || candidate.height == 0 {
        return None;
    }
    let window = Rect {
        x: candidate.x as i64,
        y: candidate.y as i64,
        width: candidate.width as i64,
        height: candidate.height as i64,
    };
    if !monitors
        .iter()
        .any(|monitor| visible_enough(window, monitor.work_area, monitor.scale_factor))
    {
        return None;
    }
    Some(RestorePlan {
        x: candidate.x,
        y: candidate.y,
        width: candidate.width,
        height: candidate.height,
        maximized: saved.maximized,
    })
}

/// Lê o mapa `{ "main": { ... } }` gravado pelo plugin.
pub fn parse_saved_state(json: &str) -> Option<SavedWindowState> {
    let states: HashMap<String, SavedWindowState> = serde_json::from_str(json).ok()?;
    states.get("main").cloned()
}

fn read_saved_state(app: &AppHandle) -> Option<SavedWindowState> {
    let dir = app.path().app_config_dir().ok()?;
    let path = dir.join(tauri_plugin_window_state::DEFAULT_FILENAME);
    let json = std::fs::read_to_string(path).ok()?;
    parse_saved_state(&json)
}

fn parse_normal_state(json: &str) -> Option<NormalPlacement> {
    let placement: NormalPlacement = serde_json::from_str(json).ok()?;
    (placement.width > 0 && placement.height > 0).then_some(placement)
}

fn read_normal_state(app: &AppHandle) -> Option<NormalPlacement> {
    let dir = app.path().app_config_dir().ok()?;
    let json = std::fs::read_to_string(dir.join(NORMAL_STATE_FILENAME)).ok()?;
    parse_normal_state(&json)
}

fn write_normal_state(app: &AppHandle, placement: NormalPlacement) {
    if placement.width == 0 || placement.height == 0 {
        return;
    }
    let Ok(dir) = app.path().app_config_dir() else {
        return;
    };
    let _ = std::fs::create_dir_all(&dir);
    if let Ok(bytes) = serde_json::to_vec(&placement) {
        let _ = std::fs::write(dir.join(NORMAL_STATE_FILENAME), bytes);
    }
}

fn set_tracked(app: &AppHandle, placement: NormalPlacement) {
    if let Some(tracker) = app.try_state::<PlacementTracker>() {
        *tracker.0.lock().unwrap() = Some(placement);
    }
}

/// Atualiza os limites normais enquanto o usuário move ou redimensiona a
/// janela (nunca usa posição/tamanho minimizados ou maximizados).
pub fn track(app: &AppHandle, x: i32, y: i32, width: u32, height: u32) {
    if width == 0 || height == 0 {
        return;
    }
    set_tracked(
        app,
        NormalPlacement {
            x,
            y,
            width,
            height,
        },
    );
}

fn current_placement(window: &tauri::WebviewWindow) -> Option<NormalPlacement> {
    let position = window.outer_position().ok()?;
    let size = window.inner_size().ok()?;
    (size.width > 0 && size.height > 0).then_some(NormalPlacement {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    })
}

fn monitor_geometry(monitor: &Monitor) -> MonitorGeometry {
    let work_area = monitor.work_area();
    MonitorGeometry {
        work_area: Rect {
            x: work_area.position.x as i64,
            y: work_area.position.y as i64,
            width: work_area.size.width as i64,
            height: work_area.size.height as i64,
        },
        scale_factor: monitor.scale_factor(),
    }
}

/// Grava o estado atual pelo plugin e o lado normal no arquivo auxiliar.
/// Usado ao fechar para a bandeja, ao sair pela bandeja, em `RunEvent::Exit` e
/// antes de saídas que não passam pelo evento de saída normal do Tauri, como o
/// instalador de atualização.
pub fn save(app: &AppHandle) {
    if let Some(tracker) = app.try_state::<PlacementTracker>() {
        if let Some(placement) = *tracker.0.lock().unwrap() {
            write_normal_state(app, placement);
        }
    }
    let _ = app.save_window_state(STATE_FLAGS);
}

fn apply_plan(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
    plan: RestorePlan,
) -> tauri::Result<()> {
    window.set_size(PhysicalSize::new(plan.width, plan.height))?;
    window.set_position(PhysicalPosition::new(plan.x, plan.y))?;
    let normal = current_placement(window).unwrap_or(NormalPlacement {
        x: plan.x,
        y: plan.y,
        width: plan.width,
        height: plan.height,
    });
    set_tracked(app, normal);
    // Atualiza o cache do plugin e o lado normal antes de maximizar, para que
    // o estado restaurado seja também o tamanho de repouso.
    save(app);
    if plan.maximized {
        window.maximize()?;
    }
    Ok(())
}

fn apply_default(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
    primary: &Monitor,
) -> tauri::Result<()> {
    let geometry = monitor_geometry(primary);
    let scale = valid_scale(geometry.scale_factor);
    let default_size = PhysicalSize::new(
        (DEFAULT_WIDTH_LOGICAL * scale).round().max(1.0) as u32,
        (DEFAULT_HEIGHT_LOGICAL * scale).round().max(1.0) as u32,
    );
    window.set_size(default_size)?;
    let outer = match window.outer_size() {
        Ok(size) if size.width > 0 && size.height > 0 => size,
        _ => default_size,
    };
    let (x, y) = centered_position(
        geometry.work_area,
        outer.width as i64,
        outer.height as i64,
    );
    window.set_position(PhysicalPosition::new(x as i32, y as i32))?;
    let normal = current_placement(window).unwrap_or(NormalPlacement {
        x: x as i32,
        y: y as i32,
        width: default_size.width,
        height: default_size.height,
    });
    set_tracked(app, normal);
    // Guarda o tamanho padrão (e a posição centralizada) antes de maximizar,
    // inclusive para o próximo início já conhecer o estado.
    save(app);
    if !default_fits(geometry.work_area, geometry.scale_factor) {
        window.maximize()?;
    }
    Ok(())
}

/// Aplica o estado salvo ou o padrão da primeira abertura, sem mostrar a
/// janela. Deve rodar antes de qualquer `show()`.
pub fn apply_startup_placement(app: &AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let monitors: Vec<MonitorGeometry> = window
        .available_monitors()?
        .iter()
        .map(monitor_geometry)
        .collect();
    let normal = read_normal_state(app);
    let saved = read_saved_state(app);
    if let Some(plan) = saved
        .as_ref()
        .and_then(|state| saved_placement(state, normal.as_ref(), &monitors))
    {
        return apply_plan(app, &window, plan);
    }
    let Some(primary) = window.primary_monitor()? else {
        return Ok(());
    };
    apply_default(app, &window, &primary)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn monitor(x: i64, y: i64, width: i64, height: i64, scale: f64) -> MonitorGeometry {
        MonitorGeometry {
            work_area: Rect {
                x,
                y,
                width,
                height,
            },
            scale_factor: scale,
        }
    }

    fn saved(x: i32, y: i32, width: u32, height: u32) -> SavedWindowState {
        SavedWindowState {
            x,
            y,
            width,
            height,
            prev_x: x,
            prev_y: y,
            maximized: false,
        }
    }

    #[test]
    fn default_size_fits_or_needs_maximize_per_monitor_and_scale() {
        // 1920x1080 a 100%: cabe com folga.
        assert!(default_fits(Rect { x: 0, y: 0, width: 1920, height: 1040 }, 1.0));
        // 1366x768 a 100%: largura e altura não cabem.
        assert!(!default_fits(Rect { x: 0, y: 0, width: 1366, height: 728 }, 1.0));
        // 2560x1440 a 150% (~1707x933 lógicos): cabe.
        assert!(default_fits(Rect { x: 0, y: 0, width: 2560, height: 1400 }, 1.5));
        // 1920x1080 a 150% (~1280x693 lógicos): não cabe e maximiza.
        assert!(!default_fits(Rect { x: 0, y: 0, width: 1920, height: 1040 }, 1.5));
        // 1440x820 exatos: cabe.
        assert!(default_fits(Rect { x: 0, y: 0, width: 1440, height: 820 }, 1.0));
        // Um pixel a menos em qualquer eixo: maximiza.
        assert!(!default_fits(Rect { x: 0, y: 0, width: 1439, height: 820 }, 1.0));
        assert!(!default_fits(Rect { x: 0, y: 0, width: 1440, height: 819 }, 1.0));
    }

    #[test]
    fn centered_position_uses_work_area_and_outer_size() {
        // 1920x1040 externo 1456x859: sobra 464x181, metade inteira 232x90.
        assert_eq!(
            centered_position(Rect { x: 0, y: 0, width: 1920, height: 1040 }, 1456, 859),
            (232, 90)
        );
        // Monitor à esquerda do principal (coordenada negativa) e barra de
        // tarefas no topo.
        assert_eq!(
            centered_position(Rect { x: -1920, y: 40, width: 1920, height: 1040 }, 1456, 859),
            (-1688, 130)
        );
        // Janela maior que a área de trabalho: ainda centraliza (e depois maximiza).
        assert_eq!(
            centered_position(Rect { x: 0, y: 0, width: 1280, height: 660 }, 1456, 859),
            (-88, -100)
        );
    }

    #[test]
    fn valid_saved_state_restores_position_size_and_maximized() {
        let monitors = [
            monitor(0, 0, 1920, 1040, 1.0),
            monitor(1920, 0, 2560, 1400, 1.0),
        ];
        let state = saved(2100, 120, 1600, 900);
        assert_eq!(
            saved_placement(&state, None, &monitors),
            Some(RestorePlan {
                x: 2100,
                y: 120,
                width: 1600,
                height: 900,
                maximized: false,
            })
        );
    }

    #[test]
    fn maximized_saved_state_restores_previous_normal_position() {
        let monitors = [monitor(0, 0, 1920, 1040, 1.0)];
        let state = SavedWindowState {
            x: 0,
            y: 0,
            width: 1500,
            height: 920,
            prev_x: 140,
            prev_y: 90,
            maximized: true,
        };
        assert_eq!(
            saved_placement(&state, None, &monitors),
            Some(RestorePlan {
                x: 140,
                y: 90,
                width: 1500,
                height: 920,
                maximized: true,
            })
        );
        // Se a posição anterior não existe mais na tela, volta ao padrão.
        let mut offscreen = state;
        offscreen.prev_x = 9000;
        offscreen.prev_y = 500;
        offscreen.x = 0;
        offscreen.y = 0;
        assert_eq!(saved_placement(&offscreen, None, &monitors), None);
    }

    #[test]
    fn maximized_state_uses_saved_normal_placement() {
        let monitors = [monitor(0, 0, 1920, 1040, 1.0)];
        // Plugin gravado após maximizar sem evento de movimento: prev zerado,
        // mas o lado normal guarda a posição centralizada real.
        let state = SavedWindowState {
            x: 0,
            y: 0,
            width: 1440,
            height: 820,
            prev_x: 0,
            prev_y: 0,
            maximized: true,
        };
        let normal = NormalPlacement {
            x: 232,
            y: 90,
            width: 1440,
            height: 820,
        };
        assert_eq!(
            saved_placement(&state, Some(&normal), &monitors),
            Some(RestorePlan {
                x: 232,
                y: 90,
                width: 1440,
                height: 820,
                maximized: true,
            })
        );
        // Se o lado normal está em um monitor desconectado, cai no padrão e
        // não reaproveita o prev antigo do plugin.
        let mut old = state;
        old.prev_x = 232;
        old.prev_y = 90;
        let gone = NormalPlacement {
            x: 2400,
            y: 90,
            width: 1440,
            height: 820,
        };
        assert_eq!(saved_placement(&old, Some(&gone), &monitors), None);
    }

    #[test]
    fn saved_state_on_missing_monitor_falls_back_to_primary_default() {
        let monitors = [monitor(0, 0, 1920, 1040, 1.0)];
        // Monitor secundário desconectado.
        assert_eq!(
            saved_placement(&saved(2100, 100, 1400, 860), None, &monitors),
            None
        );
        // Antigo monitor à esquerda também desconectado.
        assert_eq!(
            saved_placement(&saved(-2500, 100, 1400, 860), None, &monitors),
            None
        );
        // Sem monitores listados, não há como validar.
        assert_eq!(
            saved_placement(&saved(100, 100, 1400, 860), None, &[]),
            None
        );
    }

    #[test]
    fn saved_state_that_would_be_off_screen_falls_back() {
        let monitors = [monitor(0, 0, 1920, 1040, 1.0)];
        // Só 20 px da largura apareceriam na tela (mínimo 80).
        assert_eq!(
            saved_placement(&saved(1900, 100, 1400, 860), None, &monitors),
            None
        );
        // Só 20 px da altura apareceriam na tela (mínimo 40).
        assert_eq!(
            saved_placement(&saved(100, 1020, 1400, 860), None, &monitors),
            None
        );
        // Acima da tela, sem parte visível.
        assert_eq!(
            saved_placement(&saved(100, -900, 1400, 860), None, &monitors),
            None
        );
        // Parcialmente visível, mas com área suficiente para arrastar: mantém.
        assert_eq!(
            saved_placement(&saved(1800, 100, 1400, 860), None, &monitors)
                .map(|plan| (plan.x, plan.y)),
            Some((1800, 100))
        );
    }

    #[test]
    fn minimum_visibility_scales_with_the_monitor() {
        // A 150%, os mínimos lógicos de 80x40 viram 120x60 físicos.
        let monitors = [monitor(0, 0, 2880, 1560, 1.5)];
        assert_eq!(
            saved_placement(&saved(2770, 100, 2100, 1290), None, &monitors),
            None
        );
        // 120 px visíveis: exatamente o mínimo, mantém.
        assert_eq!(
            saved_placement(&saved(2760, 100, 2100, 1290), None, &monitors).map(|plan| plan.x),
            Some(2760)
        );
    }

    #[test]
    fn invalid_saved_size_is_ignored() {
        let monitors = [monitor(0, 0, 1920, 1040, 1.0)];
        assert_eq!(saved_placement(&saved(100, 100, 0, 860), None, &monitors), None);
        assert_eq!(saved_placement(&saved(100, 100, 1400, 0), None, &monitors), None);
    }

    #[test]
    fn parses_plugin_state_file_for_the_main_window() {
        let json = r#"{
            "main": {
                "width": 1500, "height": 920, "x": 120, "y": 80,
                "prev_x": 100, "prev_y": 60, "maximized": true,
                "visible": false, "decorated": true, "fullscreen": false
            },
            "other": { "width": 800, "height": 600, "x": 0, "y": 0 }
        }"#;
        assert_eq!(
            parse_saved_state(json),
            Some(SavedWindowState {
                width: 1500,
                height: 920,
                x: 120,
                y: 80,
                prev_x: 100,
                prev_y: 60,
                maximized: true,
            })
        );
        // Campos ausentes usam o padrão (tamanho zero é rejeitado depois).
        let minimal = r#"{ "main": { "x": 10, "y": 20 } }"#;
        assert_eq!(
            parse_saved_state(minimal),
            Some(SavedWindowState {
                x: 10,
                y: 20,
                ..SavedWindowState::default()
            })
        );
        assert_eq!(parse_saved_state("not json"), None);
        assert_eq!(parse_saved_state(r#"{ "other": {} }"#), None);
    }

    #[test]
    fn parses_normal_placement_sidecar_and_rejects_empty_size() {
        let json = r#"{ "x": -120, "y": 40, "width": 1600, "height": 900 }"#;
        assert_eq!(
            parse_normal_state(json),
            Some(NormalPlacement {
                x: -120,
                y: 40,
                width: 1600,
                height: 900,
            })
        );
        assert_eq!(
            parse_normal_state(r#"{ "x": 10, "y": 20 }"#),
            None
        );
        assert_eq!(parse_normal_state("not json"), None);
    }
}
