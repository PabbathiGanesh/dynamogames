let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  freq: number,
  durationSec: number,
  type: OscillatorType = 'triangle',
  volume = 0.08,
  delaySec = 0
) {
  const ctx = getCtx();
  if (!ctx) return;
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

export const soundFx = {
  bidPlaced() {
    playTone(587.33, 0.11, 'triangle', 0.07, 0);
    playTone(880, 0.14, 'sine', 0.06, 0.06);
  },
  countdownTick() {
    playTone(440, 0.06, 'sine', 0.04, 0);
  },
  soldGavel() {
    playTone(196, 0.14, 'triangle', 0.12, 0);
    playTone(261.63, 0.14, 'triangle', 0.12, 0.14);
    playTone(523.25, 0.28, 'sine', 0.09, 0.22);
  },
  unsoldTone() {
    playTone(246.94, 0.18, 'sine', 0.06, 0);
    playTone(196, 0.24, 'sine', 0.05, 0.12);
  },
};
