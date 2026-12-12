import { useCallback, useEffect, useRef, useState } from 'react';
import type { FranchiseCode, RoomState } from '../shared/types.ts';
import {
  AuctioneerVoiceSettings,
  buildAuctionCompleteAnnouncement,
  buildAuctionPausedAnnouncement,
  buildAuctionResumedAnnouncement,
  buildBidAnnouncement,
  buildGoingOnceAnnouncement,
  buildGoingTwiceAnnouncement,
  buildNewPlayerAnnouncement,
  buildSoldAnnouncement,
  buildUnsoldAnnouncement,
  cancelAuctioneerSpeech,
  clampRate,
  clampVolume,
  getSelectedVoiceLabel,
  initAuctioneerVoices,
  isSpeechSupported,
  isVoiceActivatedInSession,
  loadVoiceSettings,
  markVoiceSessionActivated,
  saveVoiceSettings,
  speakAuctioneer,
  unlockAuctioneerAudio,
  VoiceAnnouncementMode,
} from '../lib/auctioneerVoice.ts';
import { soundFx, unlockAudioContext } from '../lib/sound.ts';

interface UseAuctioneerVoiceParams {
  room: RoomState;
  myFranchiseCode: FranchiseCode | null;
  remainingSec: number;
}

export interface UseAuctioneerVoiceResult {
  speechSupported: boolean;
  settings: AuctioneerVoiceSettings;
  /** True only when speech is supported, unmuted, enabled, AND activated by a user gesture. */
  voiceActive: boolean;
  selectedVoiceLabel: string;
  toggleMute: () => void;
  toggleVoice: () => void;
  setVolume: (volume: number) => void;
  setRate: (rate: number) => void;
  setMode: (mode: VoiceAnnouncementMode) => void;
  testVoice: () => void;
}

export function useAuctioneerVoice({
  room,
  myFranchiseCode,
  remainingSec,
}: UseAuctioneerVoiceParams): UseAuctioneerVoiceResult {
  const speechSupported = isSpeechSupported();

  const [settings, setSettings] = useState<AuctioneerVoiceSettings>(() => loadVoiceSettings());
  const [activated, setActivated] = useState<boolean>(() => isVoiceActivatedInSession());
  const [selectedVoiceLabel, setSelectedVoiceLabel] = useState<string>(() =>
    getSelectedVoiceLabel()
  );

  // Voice stays OFF on fresh page load until user clicks Voice toggle or Start Auction
  const voiceActive = speechSupported && !settings.muted && settings.voiceEnabled && activated;

  const initializedRoomRef = useRef<string | null>(null);
  const lastLotKeyRef = useRef<string | null>(null);
  const lastBidIdRef = useRef<string | null>(null);
  const lastCountdownEndsAtRef = useRef<number>(0);
  const lastPhaseRef = useRef<string | null>(null);
  const lastRoomStatusRef = useRef<string | null>(null);
  const lastTickSecRef = useRef<number | null>(null);
  const goingOnceKeyRef = useRef<string | null>(null);
  const goingTwiceKeyRef = useRef<string | null>(null);
  const soldSpeechTimerRef = useRef<number | null>(null);

  const clearPendingSoldTimer = useCallback(() => {
    if (soldSpeechTimerRef.current !== null) {
      window.clearTimeout(soldSpeechTimerRef.current);
      soldSpeechTimerRef.current = null;
    }
  }, []);

  // Load voices & refresh label once browser populates voice list
  useEffect(() => {
    if (!speechSupported) return;
    initAuctioneerVoices();
    setSelectedVoiceLabel(getSelectedVoiceLabel());

    const handleVoicesChanged = () => {
      initAuctioneerVoices();
      setSelectedVoiceLabel(getSelectedVoiceLabel());
    };
    window.speechSynthesis.addEventListener?.('voiceschanged', handleVoicesChanged);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', handleVoicesChanged);
    };
  }, [speechSupported]);

  // Persist settings to localStorage
  useEffect(() => {
    saveVoiceSettings(settings);
  }, [settings]);

  // Immediately stop speech whenever muted or voice turned off
  useEffect(() => {
    if (settings.muted || !voiceActive) {
      clearPendingSoldTimer();
      cancelAuctioneerSpeech();
    }
  }, [settings.muted, voiceActive, clearPendingSoldTimer]);

  // Cleanup on unmount (e.g. leaving auction room)
  useEffect(() => {
    return () => {
      clearPendingSoldTimer();
      cancelAuctioneerSpeech();
    };
  }, [clearPendingSoldTimer]);

  // Authoritative server RoomState observer: new lot, new bid, SOLD_REVEAL, UNSOLD_REVEAL, COMPLETED
  useEffect(() => {
    const lot = room.activeLot;
    const lotKey = lot ? `${lot.lotNumber}:${lot.player.id}` : null;
    const topBid = lot?.bidsOnLot[0] ?? null;
    const topBidId = topBid?.id ?? null;

    // First render for this room: snapshot existing server state so mid-lot join/refresh never replays stale bids
    if (initializedRoomRef.current !== room.code) {
      initializedRoomRef.current = room.code;
      lastLotKeyRef.current = lotKey;
      lastBidIdRef.current = topBidId;
      lastCountdownEndsAtRef.current = lot?.countdownEndsAt ?? 0;
      lastPhaseRef.current = lot?.phase ?? null;
      lastRoomStatusRef.current = room.status;

      // If user just tapped "Start Auction" (activated in session) and Lot 1 just opened with no bids yet, announce it
      if (
        voiceActive &&
        room.status === 'LIVE' &&
        lot &&
        lot.phase === 'BIDDING' &&
        lot.bidsOnLot.length === 0 &&
        settings.mode === 'ALL'
      ) {
        speakAuctioneer(
          buildNewPlayerAnnouncement(
            lot.player.name,
            lot.player.role,
            lot.player.basePriceLakhs
          ),
          { volume: settings.volume, rate: settings.rate, interrupt: true }
        );
      }
      return;
    }

    // Auction completion announcement (server-authoritative)
    const prevStatus = lastRoomStatusRef.current;
    if (room.status === 'COMPLETED' && prevStatus !== 'COMPLETED') {
      lastRoomStatusRef.current = room.status;
      clearPendingSoldTimer();
      if (voiceActive) {
        speakAuctioneer(buildAuctionCompleteAnnouncement(room.soldCount, room.unsoldCount), {
          volume: settings.volume,
          rate: settings.rate,
          interrupt: true,
        });
      }
      return;
    }

    // Auction paused / resumed announcements (server-authoritative)
    if (prevStatus === 'LIVE' && room.status === 'PAUSED') {
      lastRoomStatusRef.current = room.status;
      clearPendingSoldTimer();
      cancelAuctioneerSpeech();
      if (voiceActive) {
        speakAuctioneer(buildAuctionPausedAnnouncement(), {
          volume: settings.volume,
          rate: settings.rate,
          interrupt: true,
        });
      }
      return;
    }
    if (prevStatus === 'PAUSED' && room.status === 'LIVE') {
      lastRoomStatusRef.current = room.status;
      if (voiceActive) {
        speakAuctioneer(buildAuctionResumedAnnouncement(), {
          volume: settings.volume,
          rate: settings.rate,
          interrupt: true,
        });
      }
    } else {
      lastRoomStatusRef.current = room.status;
    }

    if (!lot) return;

    // 1. New player lot opened on server
    if (lotKey && lotKey !== lastLotKeyRef.current) {
      lastLotKeyRef.current = lotKey;
      lastBidIdRef.current = topBidId;
      lastCountdownEndsAtRef.current = lot.countdownEndsAt;
      lastPhaseRef.current = lot.phase;
      lastTickSecRef.current = null;
      goingOnceKeyRef.current = null;
      goingTwiceKeyRef.current = null;
      clearPendingSoldTimer();

      if (lot.phase === 'BIDDING' && room.status === 'LIVE') {
        cancelAuctioneerSpeech();
        if (voiceActive && settings.mode === 'ALL') {
          speakAuctioneer(
            buildNewPlayerAnnouncement(
              lot.player.name,
              lot.player.role,
              lot.player.basePriceLakhs
            ),
            { volume: settings.volume, rate: settings.rate, interrupt: true }
          );
        }
      }
      return;
    }

    // 2. New authoritative bid received from server
    // When fastResolved / AI_RESOLVING / SOLD_REVEAL arrives after all humans skipped,
    // skip individual fast AI bid speech so the auctioneer announces ONLY the final SOLD / UNSOLD result.
    if (topBid && topBidId !== lastBidIdRef.current) {
      lastBidIdRef.current = topBidId;
      lastCountdownEndsAtRef.current = lot.countdownEndsAt;
      lastTickSecRef.current = null;
      goingOnceKeyRef.current = null;
      goingTwiceKeyRef.current = null;
      clearPendingSoldTimer();

      // Immediately cut off "Going once..." / "Going twice..." or any stale AI bid speech
      cancelAuctioneerSpeech();

      const isLiveNormalBid =
        lot.phase === 'BIDDING' && room.status === 'LIVE' && !lot.fastResolved;

      if (isLiveNormalBid && !settings.muted) {
        soundFx.bidPlaced(settings.volume);
      }

      if (voiceActive && isLiveNormalBid) {
        const shouldSpeakBid =
          settings.mode === 'ALL' ||
          (myFranchiseCode !== null && topBid.franchiseCode === myFranchiseCode);

        if (shouldSpeakBid) {
          const teamShort =
            room.franchises[topBid.franchiseCode]?.shortName || topBid.franchiseCode;
          speakAuctioneer(buildBidAnnouncement(teamShort, topBid.amountLakhs), {
            volume: settings.volume,
            rate: settings.rate,
            interrupt: true,
          });
        }
      }
    } else if (lot.countdownEndsAt > lastCountdownEndsAtRef.current) {
      // Defensive: if server extended countdown, cancel any countdown speech immediately
      lastCountdownEndsAtRef.current = lot.countdownEndsAt;
      goingOnceKeyRef.current = null;
      goingTwiceKeyRef.current = null;
      cancelAuctioneerSpeech();
    }

    // 3. Authoritative phase transition (AI_RESOLVING / SOLD_REVEAL / UNSOLD_REVEAL)
    // Never announce SOLD until server confirms lot.phase === 'SOLD_REVEAL' with highestBidderCode + currentBidLakhs
    if (lot.phase !== lastPhaseRef.current) {
      lastPhaseRef.current = lot.phase;
      goingOnceKeyRef.current = null;
      goingTwiceKeyRef.current = null;
      clearPendingSoldTimer();

      if (lot.phase === 'AI_RESOLVING') {
        cancelAuctioneerSpeech();
      } else if (
        lot.phase === 'SOLD_REVEAL' &&
        lot.highestBidderCode !== null &&
        lot.currentBidLakhs > 0
      ) {
        cancelAuctioneerSpeech();
        if (!settings.muted) {
          soundFx.soldGavel(settings.volume);
        }
        if (voiceActive) {
          const fullTeamName =
            room.franchises[lot.highestBidderCode]?.name || lot.highestBidderCode;
          const soldText = buildSoldAnnouncement(fullTeamName, lot.currentBidLakhs);
          const vol = settings.volume;
          const rate = settings.rate;
          // Brief 240ms lead-in so the double wooden gavel knock lands crisply before "SOLD!"
          soldSpeechTimerRef.current = window.setTimeout(() => {
            soldSpeechTimerRef.current = null;
            speakAuctioneer(soldText, { volume: vol, rate, interrupt: true });
          }, 240);
        }
      } else if (lot.phase === 'UNSOLD_REVEAL') {
        cancelAuctioneerSpeech();
        if (!settings.muted) {
          soundFx.unsoldTone(settings.volume);
        }
        if (voiceActive) {
          speakAuctioneer(buildUnsoldAnnouncement(lot.player.name), {
            volume: settings.volume,
            rate: settings.rate,
            interrupt: true,
          });
        }
      }
    }
  }, [
    room,
    myFranchiseCode,
    settings.muted,
    settings.volume,
    settings.rate,
    settings.mode,
    voiceActive,
    clearPendingSoldTimer,
  ]);

  // Last 3 seconds countdown: ticks + "Going once..." / "Going twice..." (never says SOLD)
  useEffect(() => {
    const lot = room.activeLot;
    if (!lot || lot.phase !== 'BIDDING' || room.status !== 'LIVE') {
      lastTickSecRef.current = null;
      return;
    }

    const secCeil = Math.ceil(remainingSec);

    if (!settings.muted) {
      if (secCeil >= 1 && secCeil <= 3 && secCeil !== lastTickSecRef.current) {
        lastTickSecRef.current = secCeil;
        soundFx.countdownTick(settings.volume);
      } else if (secCeil > 3) {
        lastTickSecRef.current = null;
      }
    }

    // Only call "Going once..." / "Going twice..." when there is an active server-confirmed bid
    if (!voiceActive || !lot.highestBidderCode) return;

    const topBidId = lot.bidsOnLot[0]?.id ?? 'none';
    const countdownKey = `${lot.lotNumber}:${lot.player.id}:${topBidId}:${lot.countdownEndsAt}`;

    const shouldSpeakCountdown =
      settings.mode === 'ALL' ||
      (myFranchiseCode !== null && lot.highestBidderCode === myFranchiseCode);

    if (!shouldSpeakCountdown) return;

    if (remainingSec <= 3.0 && remainingSec > 1.7 && goingOnceKeyRef.current !== countdownKey) {
      goingOnceKeyRef.current = countdownKey;
      speakAuctioneer(buildGoingOnceAnnouncement(), {
        volume: settings.volume,
        rate: settings.rate,
        interrupt: true,
      });
    } else if (
      remainingSec <= 1.6 &&
      remainingSec > 0.25 &&
      goingTwiceKeyRef.current !== countdownKey
    ) {
      goingTwiceKeyRef.current = countdownKey;
      speakAuctioneer(buildGoingTwiceAnnouncement(), {
        volume: settings.volume,
        rate: settings.rate,
        interrupt: true,
      });
    }
  }, [
    remainingSec,
    room.activeLot,
    room.status,
    myFranchiseCode,
    settings.muted,
    settings.volume,
    settings.rate,
    settings.mode,
    voiceActive,
  ]);

  const toggleMute = useCallback(() => {
    unlockAudioContext();
    setSettings((prev) => {
      const nextMuted = !prev.muted;
      if (nextMuted) {
        clearPendingSoldTimer();
        cancelAuctioneerSpeech();
      }
      return { ...prev, muted: nextMuted };
    });
  }, [clearPendingSoldTimer]);

  const toggleVoice = useCallback(() => {
    if (!speechSupported) return;
    unlockAudioContext();
    unlockAuctioneerAudio();

    if (voiceActive) {
      clearPendingSoldTimer();
      cancelAuctioneerSpeech();
      setSettings((prev) => ({ ...prev, voiceEnabled: false }));
    } else {
      markVoiceSessionActivated(true);
      setActivated(true);
      setSelectedVoiceLabel(getSelectedVoiceLabel());
      setSettings((prev) => ({
        ...prev,
        muted: false,
        voiceEnabled: true,
      }));
    }
  }, [speechSupported, voiceActive, clearPendingSoldTimer]);

  const setVolume = useCallback((volume: number) => {
    const next = clampVolume(volume);
    setSettings((prev) => ({ ...prev, volume: next }));
  }, []);

  const setRate = useCallback((rate: number) => {
    const next = clampRate(rate);
    setSettings((prev) => ({ ...prev, rate: next }));
  }, []);

  const setMode = useCallback((mode: VoiceAnnouncementMode) => {
    setSettings((prev) => ({ ...prev, mode }));
  }, []);

  const testVoice = useCallback(() => {
    if (!speechSupported) return;
    unlockAudioContext();
    unlockAuctioneerAudio();
    markVoiceSessionActivated(true);
    setActivated(true);
    setSelectedVoiceLabel(getSelectedVoiceLabel());
    setSettings((prev) => ({ ...prev, muted: false, voiceEnabled: true }));

    soundFx.soldGavel(settings.volume);
    clearPendingSoldTimer();
    soldSpeechTimerRef.current = window.setTimeout(() => {
      soldSpeechTimerRef.current = null;
      speakAuctioneer(buildSoldAnnouncement('Punjab Kings', 450), {
        volume: settings.volume,
        rate: settings.rate,
        interrupt: true,
      });
    }, 240);
  }, [speechSupported, settings.volume, settings.rate, clearPendingSoldTimer]);

  return {
    speechSupported,
    settings,
    voiceActive,
    selectedVoiceLabel,
    toggleMute,
    toggleVoice,
    setVolume,
    setRate,
    setMode,
    testVoice,
  };
}
