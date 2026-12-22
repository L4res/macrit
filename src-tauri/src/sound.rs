//! Sons de notificação ao pausar e retomar as macros.
//!
//! As amostras são geradas em código (PCM 16 bits, mono, 44,1 kHz) e tocadas
//! pela API nativa `PlaySoundW` (`winmm.dll`) com `SND_MEMORY | SND_ASYNC`,
//! sem arquivos de áudio nem dependências externas. A reprodução acontece em
//! uma thread própria: o hook de teclado/mouse nunca espera o som.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use windows::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_MEMORY, SND_NODEFAULT};
use windows::core::PCWSTR;

pub const SAMPLE_RATE: u32 = 44_100;
/// Amplitude máxima (fração da escala) com o volume em 100%.
pub const MAX_AMPLITUDE: f32 = 0.35;
const ATTACK_SECONDS: f32 = 0.005;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cue {
    /// Retomar: duas notas ascendentes e curtas.
    Resume,
    /// Pausar: nota descendente e mais grave.
    Pause,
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
fn tone(start_hz: f32, end_hz: f32, duration_ms: u32, release_ms: u32) -> Vec<f32> {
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
        out.push(phase.sin() * envelope);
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
    }
}

/// Amostras PCM 16 bits mono da dica no volume pedido. Volume 0 (ou acima de
/// 100, que não é alcançado pela interface) não gera som.
pub fn samples(cue: Cue, volume: u8) -> Vec<i16> {
    if volume == 0 {
        return Vec::new();
    }
    let amplitude = MAX_AMPLITUDE * gain(volume);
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

/// Toca a dica em uma thread própria. Volume 0 apenas interrompe o som atual.
pub fn play_async(cue: Cue, volume: u8) {
    if volume == 0 {
        stop_async();
        return;
    }
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    thread::spawn(move || {
        if GENERATION.load(Ordering::SeqCst) != generation {
            return;
        }
        play_wav(wav_bytes(cue, volume));
    });
}

/// Interrompe qualquer dica em reprodução (sem tocar nada).
pub fn stop_async() {
    GENERATION.fetch_add(1, Ordering::SeqCst);
    thread::spawn(stop_now);
}

/// Toca Retomar e, logo depois, Pausar no volume pedido (botão "Testar").
pub fn play_test_sequence_async(volume: u8) {
    if volume == 0 {
        return;
    }
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    thread::spawn(move || {
        if GENERATION.load(Ordering::SeqCst) != generation {
            return;
        }
        play_wav(wav_bytes(Cue::Resume, volume));
        thread::sleep(Duration::from_millis(220));
        if GENERATION.load(Ordering::SeqCst) != generation {
            return;
        }
        play_wav(wav_bytes(Cue::Pause, volume));
    });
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
        for cue in [Cue::Resume, Cue::Pause] {
            assert!(samples(cue, 0).is_empty());
            assert!(wav_bytes(cue, 0).len() == 44);
        }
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
