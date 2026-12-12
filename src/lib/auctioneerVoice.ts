export type VoiceAnnouncementMode = 'ALL' | 'MY_TEAM_AND_SOLD';

export interface AuctioneerVoiceSettings {
  /** Master mute: silences both auctioneer voice and gavel/sound effects. */
  muted: boolean;
  /** Whether auctioneer speech is enabled (OFF by default until user activates). */
  voiceEnabled: boolean;
  /** Shared volume (0.0 to 1.0) for both auctioneer voice and sound effects. */
  volume: number;
  /** Speech playback rate (0.9 to 1.3). */
  rate: number;
  /** Announcement verbosity mode. */
  mode: VoiceAnnouncementMode;
}

export const VOICE_SETTINGS_STORAGE_KEY = 'cricket_arena_auctioneer_voice_v1';

export const DEFAULT_VOICE_SETTINGS: AuctioneerVoiceSettings = {
  muted: false,
  voiceEnabled: false,
  volume: 0.85,
  rate: 1.0,
  mode: 'ALL',
};

const VALID_RATES = [0.9, 1.0, 1.1, 1.2, 1.3] as const;

let cachedVoice: SpeechSynthesisVoice | null = null;
let voicesInitialized = false;
let sessionActivated = false;
let voiceListenersBound = false;

export function isSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VOICE_SETTINGS.volume;
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100));
}

export function clampRate(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VOICE_SETTINGS.rate;
  return Math.min(1.3, Math.max(0.9, Math.round(value * 100) / 100));
}

export function loadVoiceSettings(): AuctioneerVoiceSettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VOICE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AuctioneerVoiceSettings>;
    return {
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_VOICE_SETTINGS.muted,
      // Always honor explicit saved choice, but sessionActivated gates auto-playback on page load
      voiceEnabled:
        typeof parsed.voiceEnabled === 'boolean'
          ? parsed.voiceEnabled
          : DEFAULT_VOICE_SETTINGS.voiceEnabled,
      volume:
        typeof parsed.volume === 'number' ? clampVolume(parsed.volume) : DEFAULT_VOICE_SETTINGS.volume,
      rate: typeof parsed.rate === 'number' ? clampRate(parsed.rate) : DEFAULT_VOICE_SETTINGS.rate,
      mode:
        parsed.mode === 'MY_TEAM_AND_SOLD' || parsed.mode === 'ALL'
          ? parsed.mode
          : DEFAULT_VOICE_SETTINGS.mode,
    };
  } catch {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
}

export function saveVoiceSettings(settings: AuctioneerVoiceSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function isVoiceActivatedInSession(): boolean {
  return sessionActivated;
}

export function pickPreferredEnglishVoice(
  voices: SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;

  const normalize = (lang: string) => lang.toLowerCase().replace('_', '-');

  // 1. Exact Indian English (en-IN), preferring non-local/natural or Google/Microsoft voices first
  const enInVoices = voices.filter((v) => normalize(v.lang) === 'en-in');
  if (enInVoices.length > 0) {
    const preferredEnIn =
      enInVoices.find((v) => /google|natural|ravi|heera|neerja|prabhat/i.test(v.name)) ||
      enInVoices[0];
    return preferredEnIn;
  }

  // 2. Any voice mentioning India + English
  const indiaNamed = voices.find(
    (v) => normalize(v.lang).startsWith('en') && /india/i.test(v.name)
  );
  if (indiaNamed) return indiaNamed;

  // 3. Fallback to any clear English voice (en-GB / en-AU / en-US / en)
  const enGb = voices.find((v) => normalize(v.lang) === 'en-gb');
  if (enGb) return enGb;

  const anyEn = voices.find((v) => normalize(v.lang).startsWith('en'));
  if (anyEn) return anyEn;

  return voices[0] || null;
}

function refreshCachedVoice(): SpeechSynthesisVoice | null {
  if (!isSpeechSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (voices.length > 0) {
    cachedVoice = pickPreferredEnglishVoice(voices);
    voicesInitialized = true;
  }
  return cachedVoice;
}

export function initAuctioneerVoices(): SpeechSynthesisVoice | null {
  if (!isSpeechSupported()) return null;
  if (!voiceListenersBound) {
    voiceListenersBound = true;
    window.speechSynthesis.addEventListener?.('voiceschanged', () => {
      refreshCachedVoice();
    });
  }
  return refreshCachedVoice();
}

export function getSelectedVoiceLabel(): string {
  if (!isSpeechSupported()) return 'Unavailable';
  const voice = cachedVoice || initAuctioneerVoices();
  if (!voice) return 'Browser default';
  return `${voice.name} (${voice.lang})`;
}

/**
 * Call inside a direct user click/tap handler (Start Auction, Join Room, Voice toggle)
 * to unlock mobile/iOS SpeechSynthesis and Web Audio without emitting audible noise.
 */
export function unlockAuctioneerAudio(options?: { activateVoice?: boolean }): void {
  if (options?.activateVoice) {
    sessionActivated = true;
    const current = loadVoiceSettings();
    // If user hasn't explicitly muted, enable voice when they tap Start Auction
    if (!current.muted && !current.voiceEnabled) {
      saveVoiceSettings({ ...current, voiceEnabled: true });
    }
  }

  if (!isSpeechSupported()) return;

  try {
    initAuctioneerVoices();
    const synth = window.speechSynthesis;
    if (synth.paused) {
      synth.resume();
    }
    // Silent zero-volume prime utterance unlocks iOS Safari speech queue inside gesture
    const primer = new SpeechSynthesisUtterance('');
    primer.volume = 0;
    primer.rate = 1;
    synth.speak(primer);
    synth.cancel();
  } catch {
    // Never throw from browser speech unlock
  }
}

export function markVoiceSessionActivated(active: boolean): void {
  sessionActivated = active;
}

export function cancelAuctioneerSpeech(): void {
  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore browser speech cancel errors
  }
}

/**
 * Speech-only pronunciation dictionary applied just before Web Speech synthesis.
 * On-screen UI text is never modified by this list.
 *
 * To fix any team or player name the browser voice mispronounces, add one entry:
 *   ['Written Text', 'Spoken Pronunciation'],
 * Matching is whole-word and case-insensitive; longer phrases match first automatically.
 */
export const SPEECH_PRONUNCIATION_MAP: ReadonlyArray<readonly [string, string]> = [
  // Franchise names
  ['Sunrisers Hyderabad', 'Sun Risers Hyderabad'],
  ['Sunrisers', 'Sun Risers'],

  // Franchise short codes (read letter-by-letter when spoken alone)
  ['SRH', 'S. R. H.'],
  ['CSK', 'C. S. K.'],
  ['RCB', 'R. C. B.'],
  ['KKR', 'K. K. R.'],
  ['PBKS', 'P. B. K. S.'],
  ['LSG', 'L. S. G.'],
  ['MI', 'M. I.'],
  ['DC', 'D. C.'],
  ['GT', 'G. T.'],
  ['RR', 'R. R.'],

  // Player name fixes can be added below as needed:
  // ['Player Name', 'Spoken Player Name'],
];

export const ALL_IPL_TEAM_NAMES: readonly string[] = [
  'Chennai Super Kings',
  'Mumbai Indians',
  'Royal Challengers Bengaluru',
  'Kolkata Knight Riders',
  'Sunrisers Hyderabad',
  'Rajasthan Royals',
  'Delhi Capitals',
  'Punjab Kings',
  'Gujarat Titans',
  'Lucknow Super Giants',
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const PRONUNCIATION_LOOKUP = new Map<string, string>(
  SPEECH_PRONUNCIATION_MAP.map(([from, to]) => [from.toLowerCase(), to])
);

const PRONUNCIATION_REGEX: RegExp | null = (() => {
  if (SPEECH_PRONUNCIATION_MAP.length === 0) return null;
  const patterns = [...SPEECH_PRONUNCIATION_MAP]
    .sort((a, b) => b[0].length - a[0].length)
    .map(([from]) => {
      const escaped = escapeRegExp(from);
      const prefix = /^\w/.test(from) ? '\\b' : '';
      const suffix = /\w$/.test(from) ? '\\b' : '';
      return `${prefix}${escaped}${suffix}`;
    });
  return new RegExp(`(?:${patterns.join('|')})`, 'gi');
})();

/**
 * Applies the speech-only pronunciation map (whole-word, case-insensitive).
 * Never used for visible UI labels — only passed to SpeechSynthesisUtterance.
 */
export function applyPronunciationMap(text: string): string {
  if (!text || !PRONUNCIATION_REGEX) return text;
  return text.replace(PRONUNCIATION_REGEX, (match) => {
    return PRONUNCIATION_LOOKUP.get(match.toLowerCase()) ?? match;
  });
}

export interface SpeakOptions {
  volume: number;
  rate: number;
  /** Cancel any current/queued utterance immediately before speaking (default: true). */
  interrupt?: boolean;
}

function createConfiguredUtterance(
  text: string,
  options: { volume: number; rate: number }
): SpeechSynthesisUtterance {
  const spokenText = applyPronunciationMap(text);
  const utterance = new SpeechSynthesisUtterance(spokenText);
  const voice = voicesInitialized ? cachedVoice : initAuctioneerVoices();
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang || 'en-IN';
  } else {
    utterance.lang = 'en-IN';
  }
  utterance.volume = clampVolume(options.volume);
  utterance.rate = clampRate(options.rate);
  utterance.pitch = 1.0;
  return utterance;
}

export function speakAuctioneer(text: string, options: SpeakOptions): boolean {
  if (!isSpeechSupported()) return false;
  const trimmed = text.trim();
  if (!trimmed) return false;

  try {
    const synth = window.speechSynthesis;
    if (options.interrupt !== false) {
      synth.cancel();
    }
    if (synth.paused) {
      synth.resume();
    }

    const utterance = createConfiguredUtterance(trimmed, options);
    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export interface SpeakAllTeamsOptions {
  volume: number;
  rate: number;
  onProgress?: (index: number, teamName: string, total: number) => void;
  onEnd?: () => void;
}

/**
 * Speaks all 10 full IPL franchise names sequentially using the pronunciation map.
 * Returns a stop() function to cancel playback early.
 */
export function speakAllTeamNames(options: SpeakAllTeamsOptions): () => void {
  if (!isSpeechSupported()) {
    options.onEnd?.();
    return () => {};
  }

  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAuctioneerSpeech();
    options.onEnd?.();
  };

  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    if (synth.paused) {
      synth.resume();
    }

    const total = ALL_IPL_TEAM_NAMES.length;
    ALL_IPL_TEAM_NAMES.forEach((teamName, index) => {
      const utterance = createConfiguredUtterance(teamName, options);
      utterance.onstart = () => {
        if (!stopped) {
          options.onProgress?.(index, teamName, total);
        }
      };
      if (index === total - 1) {
        utterance.onend = () => {
          if (!stopped) {
            stopped = true;
            options.onEnd?.();
          }
        };
        utterance.onerror = () => {
          if (!stopped) {
            stopped = true;
            options.onEnd?.();
          }
        };
      }
      synth.speak(utterance);
    });
  } catch {
    stopped = true;
    options.onEnd?.();
  }

  return stop;
}

/**
 * Formats an auction amount in lakhs into natural spoken Indian currency.
 * Examples:
 * - 30   -> "30 lakh"
 * - 75   -> "75 lakh"
 * - 100  -> "1 crore"
 * - 125  -> "1 crore 25 lakh"
 * - 250  -> "2 crore 50 lakh"
 * - 1860 -> "18 crore 60 lakh"
 */
export function formatAmountForSpeech(amountLakhs: number): string {
  if (!Number.isFinite(amountLakhs) || amountLakhs <= 0) {
    return 'base price';
  }
  const rounded = Math.round(amountLakhs);
  if (rounded < 100) {
    return `${rounded} lakh`;
  }
  const crores = Math.floor(rounded / 100);
  const remLakhs = rounded % 100;
  if (remLakhs === 0) {
    return `${crores} crore`;
  }
  return `${crores} crore ${remLakhs} lakh`;
}

export function buildNewPlayerAnnouncement(
  playerName: string,
  role: string,
  basePriceLakhs: number
): string {
  const cleanRole = role && role !== 'Not Available in Source' ? `, ${role},` : ',';
  return `Up next, ${playerName}${cleanRole} base price ${formatAmountForSpeech(basePriceLakhs)}.`;
}

export function buildBidAnnouncement(teamShortName: string, amountLakhs: number): string {
  return `${teamShortName}, ${formatAmountForSpeech(amountLakhs)}!`;
}

export function buildGoingOnceAnnouncement(): string {
  return 'Going once...';
}

export function buildGoingTwiceAnnouncement(): string {
  return 'Going twice...';
}

export function buildSoldAnnouncement(fullTeamName: string, amountLakhs: number): string {
  return `SOLD! To ${fullTeamName} for ${formatAmountForSpeech(amountLakhs)}!`;
}

export function buildUnsoldAnnouncement(playerName: string): string {
  return `${playerName} goes unsold.`;
}

export function buildAuctionPausedAnnouncement(): string {
  return 'Auction paused.';
}

export function buildAuctionResumedAnnouncement(): string {
  return 'Auction resumed.';
}

export function buildAuctionCompleteAnnouncement(soldCount: number, unsoldCount: number): string {
  return `Auction complete. ${soldCount} players sold, ${unsoldCount} unsold.`;
}

export const VOICE_SPEED_OPTIONS = VALID_RATES;
