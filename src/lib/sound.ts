let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function clampScale(volumeScale: number): number {
  if (!Number.isFinite(volumeScale)) return 1;
  return Math.min(1, Math.max(0, volumeScale));
}

function playTone(
  freq: number,
  durationSec: number,
  type: OscillatorType = 'triangle',
  volume = 0.08,
  delaySec = 0
) {
  const ctx = getCtx();
  if (!ctx || volume <= 0.0005) return;
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/**
 * Synthesizes a short wooden gavel strike using filtered noise + low wood resonance.
 * 100% Web Audio API — no external audio files or network requests.
 */
function playWoodenGavelKnock(delaySec: number, volumeScale: number) {
  const ctx = getCtx();
  const scale = clampScale(volumeScale);
  if (!ctx || scale <= 0.001) return;

  const now = ctx.currentTime + delaySec;

  // 1. Short band-passed noise burst for crisp wooden impact transient
  const sampleCount = Math.floor(ctx.sampleRate * 0.045);
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    const decay = Math.exp(-i / (sampleCount * 0.22));
    channel[i] = (Math.random() * 2 - 1) * decay;
  }

  const noise = ctx.createBufferSource();
  noise.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1150, now);
  filter.Q.setValueAtTime(2.2, now);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.28 * scale, now);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);

  noise.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(ctx.destination);
  noise.start(now);

  // 2. Low wooden block body resonance (pitch drop 210Hz -> 110Hz)
  const bodyOsc = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  bodyOsc.type = 'triangle';
  bodyOsc.frequency.setValueAtTime(215, now);
  bodyOsc.frequency.exponentialRampToValueAtTime(110, now + 0.09);
  bodyGain.gain.setValueAtTime(0.24 * scale, now);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

  bodyOsc.connect(bodyGain);
  bodyGain.connect(ctx.destination);
  bodyOsc.start(now);
  bodyOsc.stop(now + 0.12);
}

export function unlockAudioContext(): void {
  const ctx = getCtx();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

export const soundFx = {
  bidPlaced(volumeScale = 1) {
    const s = clampScale(volumeScale);
    playTone(587.33, 0.11, 'triangle', 0.07 * s, 0);
    playTone(880, 0.14, 'sine', 0.06 * s, 0.06);
  },
  countdownTick(volumeScale = 1) {
    const s = clampScale(volumeScale);
    playTone(440, 0.06, 'sine', 0.04 * s, 0);
  },
  soldGavel(volumeScale = 1) {
    const s = clampScale(volumeScale);
    // Double wooden gavel knock + brief stadium confirmation chime
    playWoodenGavelKnock(0, s);
    playWoodenGavelKnock(0.14, s * 0.9);
    playTone(523.25, 0.24, 'sine', 0.07 * s, 0.18);
  },
  unsoldTone(volumeScale = 1) {
    const s = clampScale(volumeScale);
    playTone(246.94, 0.18, 'sine', 0.06 * s, 0);
    playTone(196, 0.24, 'sine', 0.05 * s, 0.12);
  },
};
