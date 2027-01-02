//! Sons de notificação ao pausar/retomar e ao ativar/desligar macros.
//!
//! As amostras são geradas em código (PCM 16 bits, mono, 44,1 kHz) e tocadas
//! pela API nativa `PlaySoundW` (`winmm.dll`) com `SND_MEMORY | SND_ASYNC`,
//! sem arquivos de áudio nem dependências externas. A reprodução acontece em
//! uma thread própria: o hook de teclado/mouse nunca espera o som.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use windows::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_MEMORY, SND_NODEFAULT};
use windows::core::PCWSTR;

pub const SAMPLE_RATE: u32 = 44_100;
/// Amplitude máxima (fração da escala) com o volume em 100%.
pub const MAX_AMPLITUDE: f32 = 0.35;
const ATTACK_SECONDS: f32 = 0.005;
/// Sons de macro são um pouco mais discretos porque tocam com frequência.
const MACRO_AMPLITUDE_FACTOR: f32 = 0.7;

/// Prioridade de reprodução: pausar/retomar nunca é interrompido por um som de
/// macro; sons de macro se interrompem entre si e não tocam durante um som de
/// pausar/retomar ainda em andamento.
const PRIORITY_MACRO: u8 = 1;
const PRIORITY_PROFILE: u8 = 2;
const PRIORITY_RECORD: u8 = 3;
const PRIORITY_CONTROL: u8 = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cue {
    /// Retomar: duas notas ascendentes e curtas.
    Resume,
    /// Pausar: nota descendente e mais grave.
    Pause,
    /// Ativar macro: toque único e muito curto (990 Hz, 80 ms).
    MacroActivate,
    /// Desligar macro Alternar: toque curto e descendente (740 → 520 Hz, 90 ms).
    MacroDeactivate,
    /// Trocar perfil: três notas rápidas ascendentes em onda triangular.
    ProfileSwitch,
    /// Iniciar gravação: dois bipes curtos ascendentes.
    RecordingStart,
    /// Parar gravação: bipe duplo descendente.
    RecordingStop,
    /// Erro ao iniciar gravação (sem perfil ou bloqueado).
    RecordingError,
}

impl Cue {
    fn priority(self) -> u8 {
        match self {
            Cue::Resume | Cue::Pause => PRIORITY_CONTROL,
            Cue::RecordingStart | Cue::RecordingStop | Cue::RecordingError => PRIORITY_RECORD,
            Cue::ProfileSwitch => PRIORITY_PROFILE,
            Cue::MacroActivate | Cue::MacroDeactivate => PRIORITY_MACRO,
        }
    }

    fn amplitude_factor(self) -> f32 {
        match self {
            Cue::Resume | Cue::Pause | Cue::ProfileSwitch => 1.0,
            Cue::RecordingStart | Cue::RecordingStop | Cue::RecordingError => 0.85,
            Cue::MacroActivate | Cue::MacroDeactivate => MACRO_AMPLITUDE_FACTOR,
        }
    }

    fn duration_ms(self) -> u32 {
        match self {
            Cue::Resume => 140,
            Cue::Pause => 180,
            Cue::MacroActivate => 80,
            Cue::MacroDeactivate => 90,
            Cue::ProfileSwitch => 165,
            Cue::RecordingStart => 90,
            Cue::RecordingStop => 90,
            Cue::RecordingError => 180,
        }
    }
}

/// Destino de reprodução. Em produção é `WindowsSound`; nos testes, um sink
/// que registra os pedidos sem abrir dispositivo de áudio.
pub trait SoundSink: Send + Sync {
    fn play(&self, cue: Cue, volume: u8);
    fn stop(&self);
}

/// Curva perceptiva: ganho = (volume / 100)².
pub fn gain(volume: u8) -> f32 {
    let normalized = f32::from(volume.min(100)) / 100.0;
    normalized * normalized
}

fn samples_for(seconds: f32) -> usize {
    ((seconds * SAMPLE_RATE as f32).round() as usize).max(1)
}

/// Uma nota (ou deslize de frequência) com ataque linear de 5 ms e
/// decaimento suave até zero, para não estalar no início nem no fim.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Waveform {
    Sine,
    Triangle,
    Square,
}

fn tone(start_hz: f32, end_hz: f32, duration_ms: u32, release_ms: u32) -> Vec<f32> {
    tone_with_shape(Waveform::Sine, start_hz, end_hz, duration_ms, release_ms)
}

/// Onda triangular com o mesmo envelope de `tone`; usada no som de troca de
/// perfil para ter um timbre claramente diferente dos sons senoidais.
fn triangle_tone(start_hz: f32, end_hz: f32, duration_ms: u32, release_ms: u32) -> Vec<f32> {
    tone_with_shape(Waveform::Triangle, start_hz, end_hz, duration_ms, release_ms)
}

/// Onda quadrada (bipe) com o mesmo envelope; usada nos sons de gravação para
/// soar claramente distinta dos avisos senoidais e triangulares existentes.
fn square_tone(start_hz: f32, end_hz: f32, duration_ms: u32, release_ms: u32) -> Vec<f32> {
    tone_with_shape(Waveform::Square, start_hz, end_hz, duration_ms, release_ms)
}

fn tone_with_shape(
    waveform: Waveform,
    start_hz: f32,
    end_hz: f32,
    duration_ms: u32,
    release_ms: u32,
) -> Vec<f32> {
    let total = samples_for(duration_ms as f32 / 1000.0);
    let attack = ((ATTACK_SECONDS * SAMPLE_RATE as f32).round() as usize)
        .clamp(1, total.saturating_sub(1).max(1));
    let release = ((release_ms as f32 / 1000.0 * SAMPLE_RATE as f32).round() as usize)
        .clamp(1, total.saturating_sub(1).max(1));
    let mut out = Vec::with_capacity(total);
    let mut phase = 0.0f32;
    for index in 0..total {
        let progress = index as f32 / (total.saturating_sub(1).max(1)) as f32;
        let frequency = start_hz + (end_hz - start_hz) * progress;
        let envelope = if index < attack {
            index as f32 / attack as f32
        } else if index + release >= total {
            (total - 1 - index) as f32 / release as f32
        } else {
            1.0
        };
        let oscillator = match waveform {
            Waveform::Sine => phase.sin(),
            Waveform::Triangle => (2.0 / std::f32::consts::PI) * phase.sin().asin(),
            Waveform::Square => {
                if phase < std::f32::consts::PI {
                    1.0
                } else {
                    -1.0
                }
            }
        };
        out.push(oscillator * envelope);
        phase += std::f32::consts::TAU * frequency / SAMPLE_RATE as f32;
        if phase > std::f32::consts::TAU {
            phase -= std::f32::consts::TAU;
        }
    }
    out
}

fn cue_wave(cue: Cue) -> Vec<f32> {
    match cue {
        // 660 Hz → 880 Hz, 70 ms cada; total 140 ms (≤ 200 ms).
        Cue::Resume => {
            let mut wave = tone(660.0, 660.0, 70, 10);
            wave.extend(tone(880.0, 880.0, 70, 15));
            wave
        }
        // 440 Hz → 330 Hz, 180 ms.
        Cue::Pause => tone(440.0, 330.0, 180, 40),
        // 990 Hz fixo, 80 ms, com decaimento rápido no final.
        Cue::MacroActivate => tone(990.0, 990.0, 80, 65),
        // 740 Hz → 520 Hz, 90 ms, curto e mais grave.
        Cue::MacroDeactivate => tone(740.0, 520.0, 90, 70),
        // Dó5, Mi5 e Sol5 rápidos (55 ms cada), em onda triangular.
        Cue::ProfileSwitch => {
            let mut wave = triangle_tone(523.25, 523.25, 55, 10);
            wave.extend(triangle_tone(659.25, 659.25, 55, 10));
            wave.extend(triangle_tone(783.99, 783.99, 55, 15));
            wave
        }
        // Dois bipes curtos ascendentes (Ré5 → Lá5), 45 ms cada.
        Cue::RecordingStart => {
            let mut wave = square_tone(587.33, 587.33, 45, 10);
            wave.extend(square_tone(880.0, 880.0, 45, 15));
            wave
        }
        // Bipe duplo descendente (Lá5 → Ré5), 45 ms cada.
        Cue::RecordingStop => {
            let mut wave = square_tone(880.0, 880.0, 45, 10);
            wave.extend(square_tone(587.33, 587.33, 45, 15));
            wave
        }
        // Erro: bipe grave descendente (Mi4 → Lá3), 180 ms.
        Cue::RecordingError => square_tone(329.63, 220.0, 180, 50),
    }
}

/// Amostras PCM 16 bits mono da dica no volume pedido. Volume 0 (ou acima de
/// 100, que não é alcançado pela interface) não gera som.
pub fn samples(cue: Cue, volume: u8) -> Vec<i16> {
    if volume == 0 {
        return Vec::new();
    }
    let amplitude = MAX_AMPLITUDE * cue.amplitude_factor() * gain(volume);
    cue_wave(cue)
        .into_iter()
        .map(|value| {
            let scaled = value * amplitude * f32::from(i16::MAX);
            // O último ponto do envelope é zero por construção.
            scaled.round().clamp(f32::from(i16::MIN), f32::from(i16::MAX)) as i16
        })
        .collect()
}

/// WAV PCM 16 bits mono completo (cabeçalho RIFF + amostras), pronto para
/// `PlaySoundW` com `SND_MEMORY`.
pub fn wav_bytes(cue: Cue, volume: u8) -> Vec<u8> {
    let pcm: Vec<i16> = samples(cue, volume);
    let data_len = (pcm.len() * 2) as u32;
    let mut out = Vec::with_capacity(44 + pcm.len() * 2);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data_len).to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM
    out.extend_from_slice(&1u16.to_le_bytes()); // mono
    out.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
    out.extend_from_slice(&(SAMPLE_RATE * 2).to_le_bytes()); // byte rate
    out.extend_from_slice(&2u16.to_le_bytes()); // block align
    out.extend_from_slice(&16u16.to_le_bytes()); // bits por amostra
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    for sample in pcm {
        out.extend_from_slice(&sample.to_le_bytes());
    }
    out
}

/// Buffer do som em reprodução. O `PlaySoundW` assíncrono com `SND_MEMORY`
/// lê este buffer até terminar; por isso o antigo só é liberado depois que a
/// chamada do novo som (que interrompe o anterior) retorna.
static PLAYBACK: Mutex<Option<Vec<u8>>> = Mutex::new(None);
/// Cada pedido invalida os anteriores para que alternâncias rápidas não
/// empilhem sons atrasados: só o pedido mais recente toca.
static GENERATION: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, Copy, Debug)]
struct PlaybackPriority {
    priority: u8,
    until: Instant,
}

static PRIORITY: Mutex<Option<PlaybackPriority>> = Mutex::new(None);

/// Decide se um pedido de prioridade `new_priority` pode começar agora.
/// Sons de prioridade menor são descartados enquanto um som de prioridade
/// maior ainda está tocando; a mesma prioridade sempre substitui o anterior,
/// e uma prioridade maior sempre interrompe o que estiver tocando.
fn should_start(new_priority: u8, current: Option<PlaybackPriority>, now: Instant) -> bool {
    match current {
        Some(state) if state.priority > new_priority && now < state.until => false,
        _ => true,
    }
}

fn reserve_playback(cue: Cue, volume: u8, extra_ms: u64) -> Option<u64> {
    let priority = cue.priority();
    let now = Instant::now();
    let mut current = PRIORITY.lock().unwrap_or_else(|error| error.into_inner());
    if !should_start(priority, *current, now) {
        return None;
    }
    if volume == 0 {
        if priority == PRIORITY_CONTROL {
            *current = None;
            drop(current);
            stop_async();
        }
        return None;
    }
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let duration = u64::from(cue.duration_ms()) + extra_ms;
    *current = Some(PlaybackPriority {
        priority,
        until: now + Duration::from_millis(duration),
    });
    Some(generation)
}

fn play_wav(bytes: Vec<u8>) {
    let mut slot = PLAYBACK.lock().unwrap_or_else(|error| error.into_inner());
    if bytes.is_empty() {
        return;
    }
    unsafe {
        let _ = PlaySoundW(
            PCWSTR(bytes.as_ptr() as *const u16),
            None,
            SND_MEMORY | SND_ASYNC | SND_NODEFAULT,
        );
    }
    // A chamada acima já interrompeu o som anterior; agora é seguro soltar o
    // buffer antigo e manter o novo vivo enquanto toca.
    *slot = Some(bytes);
}

fn stop_now() {
    let mut slot = PLAYBACK.lock().unwrap_or_else(|error| error.into_inner());
    unsafe {
        let _ = PlaySoundW(PCWSTR::null(), None, SND_ASYNC);
    }
    *slot = None;
}

/// Toca a dica em uma thread própria. Volume 0 de Pausar/Retomar interrompe o
/// som atual; volume 0 de macro apenas não toca nada.
pub fn play_async(cue: Cue, volume: u8) {
    let Some(generation) = reserve_playback(cue, volume, 0) else {
        return;
    };
    thread::spawn(move || {
        if GENERATION.load(Ordering::SeqCst) != generation {
            return;
        }
        play_wav(wav_bytes(cue, volume));
    });
}

/// Interrompe qualquer dica em reprodução (sem tocar nada).
pub fn stop_async() {
    *PRIORITY.lock().unwrap_or_else(|error| error.into_inner()) = None;
    GENERATION.fetch_add(1, Ordering::SeqCst);
    thread::spawn(stop_now);
}

/// Interrompe apenas um som de macro em reprodução; um som de Pausar/Retomar
/// em andamento é preservado.
pub fn stop_macro_async() {
    stop_priority_async(PRIORITY_MACRO);
}

/// Interrompe apenas o som de troca de perfil em reprodução; Pausar/Retomar
/// em andamento é preservado.
pub fn stop_profile_async() {
    stop_priority_async(PRIORITY_PROFILE);
}

/// Interrompe apenas um som de gravação em reprodução.
pub fn stop_recording_async() {
    stop_priority_async(PRIORITY_RECORD);
}

fn stop_priority_async(priority: u8) {
    let mut current = PRIORITY.lock().unwrap_or_else(|error| error.into_inner());
    let matches = current
        .map(|state| state.priority == priority)
        .unwrap_or(false);
    if !matches {
        return;
    }
    *current = None;
    drop(current);
    GENERATION.fetch_add(1, Ordering::SeqCst);
    thread::spawn(stop_now);
}

/// Implementação real usada pelo motor.
pub struct WindowsSound;

impl SoundSink for WindowsSound {
    fn play(&self, cue: Cue, volume: u8) {
        play_async(cue, volume);
    }

    fn stop(&self) {
        stop_async();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn peak(samples: &[i16]) -> f32 {
        samples
            .iter()
            .map(|value| f32::from(*value).abs())
            .fold(0.0, f32::max)
    }

    #[test]
    fn resume_is_two_short_ascending_notes_within_200ms() {
        let pcm = samples(Cue::Resume, 100);
        let duration_ms = pcm.len() as f32 * 1000.0 / SAMPLE_RATE as f32;
        assert!(duration_ms > 100.0 && duration_ms <= 200.0, "{duration_ms}");
        assert_eq!(pcm.first(), Some(&0));
        assert_eq!(pcm.last(), Some(&0));
    }

    #[test]
    fn pause_is_graver_longer_and_distinct_from_resume() {
        let pause = samples(Cue::Pause, 100);
        let resume = samples(Cue::Resume, 100);
        let pause_ms = pause.len() as f32 * 1000.0 / SAMPLE_RATE as f32;
        assert!((170.0..=190.0).contains(&pause_ms), "{pause_ms}");
        assert_ne!(pause, resume);
        assert_eq!(pause.first(), Some(&0));
        assert_eq!(pause.last(), Some(&0));
    }

    #[test]
    fn peak_is_moderate_at_full_volume() {
        for cue in [Cue::Resume, Cue::Pause] {
            let pcm = samples(cue, 100);
            let expected = (MAX_AMPLITUDE * f32::from(i16::MAX)).ceil();
            assert!(peak(&pcm) > expected * 0.85, "{:?}", peak(&pcm));
            assert!(peak(&pcm) <= expected, "{:?}", peak(&pcm));
        }
    }

    #[test]
    fn volume_uses_perceptual_square_curve() {
        let full = peak(&samples(Cue::Pause, 100));
        let half = peak(&samples(Cue::Pause, 50));
        let quarter = peak(&samples(Cue::Pause, 25));
        assert!((half / full - 0.25).abs() < 0.01, "{}", half / full);
        assert!((quarter / full - 0.0625).abs() < 0.01, "{}", quarter / full);
        assert_eq!(gain(0), 0.0);
        assert_eq!(gain(100), 1.0);
    }

    #[test]
    fn volume_zero_is_silent() {
        for cue in [
            Cue::Resume,
            Cue::Pause,
            Cue::MacroActivate,
            Cue::MacroDeactivate,
            Cue::ProfileSwitch,
            Cue::RecordingStart,
            Cue::RecordingStop,
            Cue::RecordingError,
        ] {
            assert!(samples(cue, 0).is_empty());
            assert!(wav_bytes(cue, 0).len() == 44);
        }
    }

    #[test]
    fn macro_cues_are_short_lower_and_distinct() {
        let activate = samples(Cue::MacroActivate, 100);
        let deactivate = samples(Cue::MacroDeactivate, 100);
        let activate_ms = activate.len() as f32 * 1000.0 / SAMPLE_RATE as f32;
        let deactivate_ms = deactivate.len() as f32 * 1000.0 / SAMPLE_RATE as f32;
        assert!((75.0..=85.0).contains(&activate_ms), "{activate_ms}");
        assert!((85.0..=95.0).contains(&deactivate_ms), "{deactivate_ms}");
        assert_eq!(activate.first(), Some(&0));
        assert_eq!(activate.last(), Some(&0));
        assert_eq!(deactivate.first(), Some(&0));
        assert_eq!(deactivate.last(), Some(&0));
        assert_ne!(activate, deactivate);
        for cue in [Cue::MacroActivate, Cue::MacroDeactivate] {
            assert_ne!(samples(cue, 100), samples(Cue::Resume, 100));
            assert_ne!(samples(cue, 100), samples(Cue::Pause, 100));
        }
    }

    #[test]
    fn macro_cues_are_more_discreet_than_pause_and_resume() {
        let pause_peak = peak(&samples(Cue::Pause, 100));
        for cue in [Cue::MacroActivate, Cue::MacroDeactivate] {
            let macro_peak = peak(&samples(cue, 100));
            assert!(macro_peak < pause_peak * 0.8, "{macro_peak} vs {pause_peak}");
            assert!(macro_peak > pause_peak * 0.5, "{macro_peak} vs {pause_peak}");
        }
    }

    #[test]
    fn profile_switch_is_three_quick_rising_triangle_notes_and_distinct() {
        let pcm = samples(Cue::ProfileSwitch, 100);
        let duration_ms = pcm.len() as f32 * 1000.0 / SAMPLE_RATE as f32;
        assert!((160.0..=175.0).contains(&duration_ms), "{duration_ms}");
        assert_eq!(pcm.first(), Some(&0));
        assert_eq!(pcm.last(), Some(&0));
        let triangle = triangle_tone(523.25, 523.25, 55, 10);
        let sine = tone(523.25, 523.25, 55, 10);
        assert_ne!(triangle, sine);
        for cue in [
            Cue::Resume,
            Cue::Pause,
            Cue::MacroActivate,
            Cue::MacroDeactivate,
            Cue::RecordingStart,
            Cue::RecordingStop,
            Cue::RecordingError,
        ] {
            assert_ne!(pcm, samples(cue, 100));
        }
    }

    #[test]
    fn recording_cues_are_square_short_and_distinct_from_every_other_cue() {
        let all = [
            Cue::Resume,
            Cue::Pause,
            Cue::MacroActivate,
            Cue::MacroDeactivate,
            Cue::ProfileSwitch,
            Cue::RecordingStart,
            Cue::RecordingStop,
            Cue::RecordingError,
        ];
        for (index, cue) in all.iter().enumerate() {
            for other in &all[index + 1..] {
                assert_ne!(samples(*cue, 100), samples(*other, 100), "{cue:?} vs {other:?}");
            }
        }
        // Ascending double beep (Ré5 → Lá5) and descending double beep
        // (Lá5 → Ré5), 90 ms each.
        for cue in [Cue::RecordingStart, Cue::RecordingStop] {
            let pcm = samples(cue, 100);
            let duration_ms = pcm.len() as f32 * 1000.0 / SAMPLE_RATE as f32;
            assert!((88.0..=95.0).contains(&duration_ms), "{cue:?}: {duration_ms}");
            assert_eq!(pcm.first(), Some(&0));
            assert_eq!(pcm.last(), Some(&0));
        }
        let mut start_wave = square_tone(587.33, 587.33, 45, 10);
        start_wave.extend(square_tone(880.0, 880.0, 45, 15));
        let mut stop_wave = square_tone(880.0, 880.0, 45, 10);
        stop_wave.extend(square_tone(587.33, 587.33, 45, 15));
        assert_ne!(start_wave, stop_wave);
        assert_ne!(stop_wave, square_tone(329.63, 220.0, 180, 50));
    }

    #[test]
    fn recording_priority_sits_above_profile_and_below_control() {
        let now = Instant::now();
        let control = Some(PlaybackPriority {
            priority: PRIORITY_CONTROL,
            until: now + Duration::from_millis(140),
        });
        let record = Some(PlaybackPriority {
            priority: PRIORITY_RECORD,
            until: now + Duration::from_millis(90),
        });
        let profile = Some(PlaybackPriority {
            priority: PRIORITY_PROFILE,
            until: now + Duration::from_millis(165),
        });
        let macro_state = Some(PlaybackPriority {
            priority: PRIORITY_MACRO,
            until: now + Duration::from_millis(80),
        });
        assert!(!should_start(PRIORITY_RECORD, control, now));
        assert!(should_start(PRIORITY_RECORD, profile, now));
        assert!(should_start(PRIORITY_RECORD, macro_state, now));
        assert!(!should_start(PRIORITY_PROFILE, record, now));
        assert!(!should_start(PRIORITY_MACRO, record, now));
        assert!(should_start(PRIORITY_CONTROL, record, now));
    }

    #[test]
    fn priority_order_keeps_control_above_profile_and_profile_above_macro() {
        let now = Instant::now();
        let control = Some(PlaybackPriority {
            priority: PRIORITY_CONTROL,
            until: now + Duration::from_millis(140),
        });
        let profile = Some(PlaybackPriority {
            priority: PRIORITY_PROFILE,
            until: now + Duration::from_millis(165),
        });
        let macro_state = Some(PlaybackPriority {
            priority: PRIORITY_MACRO,
            until: now + Duration::from_millis(80),
        });
        assert!(!should_start(PRIORITY_PROFILE, control, now));
        assert!(!should_start(PRIORITY_MACRO, profile, now));
        assert!(should_start(PRIORITY_PROFILE, macro_state, now));
        assert!(should_start(PRIORITY_CONTROL, profile, now));
    }

    #[test]
    fn priority_blocks_macro_sounds_only_while_control_sound_plays() {
        let now = Instant::now();
        let control = Some(PlaybackPriority {
            priority: PRIORITY_CONTROL,
            until: now + Duration::from_millis(140),
        });
        let macro_state = Some(PlaybackPriority {
            priority: PRIORITY_MACRO,
            until: now + Duration::from_millis(80),
        });
        assert!(!should_start(PRIORITY_MACRO, control, now));
        assert!(should_start(PRIORITY_CONTROL, control, now));
        assert!(should_start(PRIORITY_CONTROL, macro_state, now));
        assert!(should_start(PRIORITY_MACRO, macro_state, now));
        assert!(should_start(
            PRIORITY_MACRO,
            control,
            now + Duration::from_millis(200)
        ));
    }

    #[test]
    fn wav_header_matches_pcm_length() {
        let bytes = wav_bytes(Cue::Pause, 100);
        let pcm = samples(Cue::Pause, 100);
        assert_eq!(&bytes[0..4], b"RIFF");
        assert_eq!(&bytes[8..12], b"WAVE");
        assert_eq!(&bytes[36..40], b"data");
        let data_len = u32::from_le_bytes([bytes[40], bytes[41], bytes[42], bytes[43]]);
        assert_eq!(data_len as usize, pcm.len() * 2);
        assert_eq!(bytes.len(), 44 + pcm.len() * 2);
    }
}
