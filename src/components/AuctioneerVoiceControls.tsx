import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mic, MicOff, SlidersHorizontal, Square, Volume2, VolumeX, X } from 'lucide-react';
import type { UseAuctioneerVoiceResult } from '../hooks/useAuctioneerVoice.ts';
import {
  ALL_IPL_TEAM_NAMES,
  speakAllTeamNames,
  unlockAuctioneerAudio,
  VOICE_SPEED_OPTIONS,
} from '../lib/auctioneerVoice.ts';

interface AuctioneerVoiceControlsProps {
  voice: UseAuctioneerVoiceResult;
}

interface PopoverCoords {
  top: number;
  left: number;
  maxHeight: number;
}

const VIEWPORT_MARGIN = 12;
const DESKTOP_POPOVER_WIDTH = 304;
const MOBILE_BREAKPOINT = 640;

export function AuctioneerVoiceControls({ voice }: AuctioneerVoiceControlsProps) {
  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < MOBILE_BREAKPOINT : false
  );
  const [coords, setCoords] = useState<PopoverCoords>({
    top: 64,
    left: VIEWPORT_MARGIN,
    maxHeight: 420,
  });

  const [testingTeam, setTestingTeam] = useState<{
    index: number;
    name: string;
    total: number;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const stopTeamsTestRef = useRef<(() => void) | null>(null);

  const updatePosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mobile = vw < MOBILE_BREAKPOINT;
    setIsMobile(mobile);

    if (mobile || !triggerRef.current) return;

    const btnRect = triggerRef.current.getBoundingClientRect();
    const measuredWidth = panelRef.current?.offsetWidth || DESKTOP_POPOVER_WIDTH;
    const measuredHeight = panelRef.current?.offsetHeight || 340;
    const effectiveWidth = Math.min(measuredWidth, vw - VIEWPORT_MARGIN * 2);

    // Prefer right-aligned to the trigger button, then clamp strictly within [12px, vw - effectiveWidth - 12px]
    let left = btnRect.right - effectiveWidth;
    if (left < VIEWPORT_MARGIN) {
      left = btnRect.left;
    }
    left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - effectiveWidth - VIEWPORT_MARGIN));

    const spaceBelow = vh - btnRect.bottom - VIEWPORT_MARGIN - 8;
    const spaceAbove = btnRect.top - VIEWPORT_MARGIN - 8;

    let top = btnRect.bottom + 8;
    let maxHeight = Math.max(180, spaceBelow);

    // Flip above the button if not enough space below and more space above
    if (spaceBelow < measuredHeight && spaceAbove > spaceBelow) {
      maxHeight = Math.max(180, spaceAbove);
      const renderedHeight = Math.min(measuredHeight, maxHeight);
      top = Math.max(VIEWPORT_MARGIN, btnRect.top - renderedHeight - 8);
    } else {
      top = Math.min(top, Math.max(VIEWPORT_MARGIN, vh - Math.min(measuredHeight, maxHeight) - VIEWPORT_MARGIN));
    }

    setCoords({
      top: Math.round(top),
      left: Math.round(left),
      maxHeight: Math.round(Math.min(maxHeight, vh - VIEWPORT_MARGIN * 2)),
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    // Re-run on next animation frame once portal has real offsetHeight
    const raf = window.requestAnimationFrame(updatePosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };

    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    return () => {
      stopTeamsTestRef.current?.();
      stopTeamsTestRef.current = null;
    };
  }, []);

  const { settings, speechSupported, voiceActive, selectedVoiceLabel } = voice;

  useEffect(() => {
    if (settings.muted && stopTeamsTestRef.current) {
      stopTeamsTestRef.current();
      stopTeamsTestRef.current = null;
      setTestingTeam(null);
    }
  }, [settings.muted]);

  const handleTestAllTeams = useCallback(() => {
    if (stopTeamsTestRef.current) {
      stopTeamsTestRef.current();
      stopTeamsTestRef.current = null;
      setTestingTeam(null);
      return;
    }

    unlockAuctioneerAudio();
    setTestingTeam({ index: 0, name: ALL_IPL_TEAM_NAMES[0], total: ALL_IPL_TEAM_NAMES.length });
    stopTeamsTestRef.current = speakAllTeamNames({
      volume: settings.volume,
      rate: settings.rate,
      onProgress: (index, name, total) => {
        setTestingTeam({ index, name, total });
      },
      onEnd: () => {
        stopTeamsTestRef.current = null;
        setTestingTeam(null);
      },
    });
  }, [settings.volume, settings.rate]);

  const handleTestVoice = useCallback(() => {
    if (stopTeamsTestRef.current) {
      stopTeamsTestRef.current();
      stopTeamsTestRef.current = null;
      setTestingTeam(null);
    }
    voice.testVoice();
  }, [voice]);

  const settingsContent = (
    <>
      <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#222E3E]">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[#F3F6FA]">Auctioneer voice</div>
          <div
            className="text-[11px] text-[#8899AE] truncate max-w-[200px]"
            title={selectedVoiceLabel}
          >
            {selectedVoiceLabel}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleTestVoice}
            className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#0B1017] bg-[#E0B341] hover:bg-[#ECC35A] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Test voice
          </button>
          {isMobile && (
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close voice settings"
              className="w-10 h-10 inline-flex items-center justify-center text-[#A3B2C6] hover:text-[#F3F6FA] bg-[#182230] rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Volume Slider */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="auctioneer-volume" className="text-[#A3B2C6] font-medium">
            Volume (voice &amp; gavel)
          </label>
          <span className="font-mono text-[#E0B341] tabular-nums">
            {Math.round(settings.volume * 100)}%
          </span>
        </div>
        <input
          id="auctioneer-volume"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={settings.volume}
          onChange={(e) => voice.setVolume(Number(e.target.value))}
          className="w-full accent-[#E0B341] cursor-pointer"
        />
      </div>

      {/* Speed Selector (0.9x - 1.3x) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-[#A3B2C6] font-medium">Speech speed</span>
          <span className="font-mono text-[#E0B341] tabular-nums">
            {settings.rate.toFixed(1)}x
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1 p-1 bg-[#0B1017] border border-[#222E3E] rounded-[10px]">
          {VOICE_SPEED_OPTIONS.map((rate) => {
            const selected = Math.abs(settings.rate - rate) < 0.03;
            return (
              <button
                key={rate}
                type="button"
                onClick={() => voice.setRate(rate)}
                className={`min-h-[36px] py-1.5 text-[11px] font-mono rounded-lg transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[#E0B341] text-[#0B1017] font-semibold'
                    : 'text-[#A3B2C6] hover:text-[#F3F6FA]'
                }`}
              >
                {rate.toFixed(1)}x
              </button>
            );
          })}
        </div>
      </div>

      {/* Announcement Mode Toggle */}
      <div className="space-y-1.5">
        <span className="block text-xs text-[#A3B2C6] font-medium">Announcements</span>
        <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B1017] border border-[#222E3E] rounded-[10px]">
          <button
            type="button"
            onClick={() => voice.setMode('MY_TEAM_AND_SOLD')}
            className={`min-h-[36px] px-2 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              settings.mode === 'MY_TEAM_AND_SOLD'
                ? 'bg-[#182230] text-[#F3F6FA] border border-[#314258]'
                : 'text-[#8899AE] hover:text-[#F3F6FA] border border-transparent'
            }`}
          >
            My team + sold
          </button>
          <button
            type="button"
            onClick={() => voice.setMode('ALL')}
            className={`min-h-[36px] px-2 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              settings.mode === 'ALL'
                ? 'bg-[#182230] text-[#F3F6FA] border border-[#314258]'
                : 'text-[#8899AE] hover:text-[#F3F6FA] border border-transparent'
            }`}
          >
            Everything
          </button>
        </div>
        <p className="text-[11px] text-[#8899AE] leading-relaxed">
          {settings.mode === 'MY_TEAM_AND_SOLD'
            ? 'Announces your team’s bids, final calls, and every SOLD / UNSOLD gavel.'
            : 'Announces new lots, every bid, final countdown calls, and every SOLD / UNSOLD gavel.'}
        </p>
      </div>

      {/* Pronunciation Check — Speak all 10 full IPL team names */}
      <div className="pt-3 border-t border-[#222E3E] space-y-1.5">
        <button
          type="button"
          onClick={handleTestAllTeams}
          className={`w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-[10px] border transition-colors cursor-pointer ${
            testingTeam
              ? 'text-[#FCA5A5] bg-[#B91C1C]/15 border-[#B91C1C]/45 hover:bg-[#B91C1C]/25'
              : 'text-[#F3F6FA] bg-[#0B1017] hover:bg-[#182230] border-[#222E3E] hover:border-[#314258]'
          }`}
        >
          {testingTeam ? (
            <>
              <Square className="w-3 h-3 fill-current shrink-0" aria-hidden="true" />
              <span>
                Stop ({testingTeam.index + 1}/{testingTeam.total})
              </span>
            </>
          ) : (
            <>
              <Volume2 className="w-3.5 h-3.5 text-[#E0B341] shrink-0" aria-hidden="true" />
              <span>Test all teams</span>
            </>
          )}
        </button>
        {testingTeam && (
          <div className="text-[11px] text-[#E0B341] text-center truncate" title={testingTeam.name}>
            {testingTeam.name}
          </div>
        )}
      </div>
    </>
  );

  return (
    <div className="relative inline-flex items-center gap-1.5">
      {/* Master Mute button — silences both auctioneer voice and gavel/sound effects */}
      <button
        type="button"
        onClick={voice.toggleMute}
        aria-label={settings.muted ? 'Unmute audio and gavel' : 'Mute audio and gavel'}
        title={
          settings.muted
            ? 'Unmute audio (voice & gavel)'
            : 'Mute all audio (silences voice & gavel)'
        }
        className={`w-10 h-10 inline-flex items-center justify-center border rounded-[10px] transition-colors cursor-pointer ${
          settings.muted
            ? 'text-[#F87171] bg-[#B91C1C]/15 border-[#B91C1C]/45 hover:bg-[#B91C1C]/25'
            : 'text-[#A3B2C6] bg-[#121923] hover:bg-[#182230] hover:text-[#F3F6FA] border-[#222E3E]'
        }`}
      >
        {settings.muted ? (
          <VolumeX className="w-4 h-4" aria-hidden="true" />
        ) : (
          <Volume2 className="w-4 h-4" aria-hidden="true" />
        )}
      </button>

      {/* Auctioneer Voice toggle + settings popover — quietly hidden if browser lacks speechSynthesis */}
      {speechSupported && (
        <>
          <button
            type="button"
            onClick={voice.toggleVoice}
            aria-pressed={voiceActive}
            title={
              voiceActive
                ? 'Turn off Auctioneer Voice'
                : 'Turn on Auctioneer Voice (Indian English)'
            }
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border rounded-[10px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              voiceActive
                ? 'text-[#0B1017] bg-[#E0B341] hover:bg-[#ECC35A] border-[#E0B341]'
                : 'text-[#A3B2C6] bg-[#121923] hover:bg-[#182230] hover:text-[#F3F6FA] border-[#222E3E]'
            }`}
          >
            {voiceActive ? (
              <Mic className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{voiceActive ? 'Voice on' : 'Voice off'}</span>
          </button>

          <button
            ref={triggerRef}
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-haspopup="dialog"
            aria-label="Auctioneer voice settings"
            title="Auctioneer voice settings (volume, speed, mode)"
            className={`w-10 h-10 inline-flex items-center justify-center border rounded-[10px] transition-colors cursor-pointer ${
              open
                ? 'text-[#E0B341] bg-[#182230] border-[#E0B341]/60'
                : 'text-[#A3B2C6] bg-[#121923] hover:bg-[#182230] hover:text-[#F3F6FA] border-[#222E3E]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
          </button>

          {open &&
            typeof document !== 'undefined' &&
            createPortal(
              isMobile ? (
                <div
                  className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-end justify-center"
                  onClick={() => setOpen(false)}
                >
                  <div
                    ref={panelRef}
                    role="dialog"
                    aria-modal="true"
                    aria-label="Auctioneer Voice Settings"
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-[calc(100vw-24px)] mb-3 max-h-[85vh] overflow-y-auto bg-[#121923] border border-[#314258] rounded-2xl p-4 shadow-[var(--shadow-modal)] space-y-4"
                  >
                    {settingsContent}
                  </div>
                </div>
              ) : (
                <div
                  ref={panelRef}
                  role="dialog"
                  aria-label="Auctioneer Voice Settings"
                  style={{
                    top: `${coords.top}px`,
                    left: `${coords.left}px`,
                    maxHeight: `${coords.maxHeight}px`,
                  }}
                  className="fixed z-50 w-[304px] max-w-[calc(100vw-24px)] overflow-y-auto bg-[#121923] border border-[#314258] rounded-xl p-4 shadow-[var(--shadow-modal)] space-y-4"
                >
                  {settingsContent}
                </div>
              ),
              document.body
            )}
        </>
      )}
    </div>
  );
}
