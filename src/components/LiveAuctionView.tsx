import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crown,
  ExternalLink,
  Flag,
  Gavel,
  LogOut,
  MoreHorizontal,
  Pause,
  Play,
  SkipForward,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  computeMinSquadReserveLakhs,
  formatCricketStyle,
  formatINR,
  formatINRDual,
  formatStandardCategory,
  FranchiseCode,
  FranchiseRoomState,
  getEffectiveSquadCounts,
  GuestSession,
  RoomState,
} from '../shared/types.ts';
import { useAuctioneerVoice } from '../hooks/useAuctioneerVoice.ts';
import { AuctioneerVoiceControls } from './AuctioneerVoiceControls.tsx';
import { FranchiseCrest } from './FranchiseCrest.tsx';
import { PlayerAvatar } from './PlayerAvatar.tsx';
import { ShareAuctionPanel } from './ShareAuctionPanel.tsx';
import { SocialLinks } from './SocialLinks.tsx';
import { Badge, Button, Modal, Tabs } from './ui/index.ts';

function formatAwayDuration(awaySince: number | null, nowMs: number): string {
  if (!awaySince) return 'Away';
  const elapsedSec = Math.max(0, Math.floor((nowMs - awaySince) / 1000));
  if (elapsedSec < 60) return `Away ${elapsedSec}s`;
  const mins = Math.floor(elapsedSec / 60);
  return `Away ${mins}m`;
}

interface LiveAuctionViewProps {
  room: RoomState;
  guest: GuestSession;
  wsConnected: boolean;
  clockOffsetMs: number;
  bidError: string | null;
  onPlaceBid: (amountLakhs?: number) => void;
  onSkipLot: () => void;
  onSelectFranchise: (code: FranchiseCode) => Promise<void>;
  onTogglePause: () => Promise<void>;
  onTransferHost: (targetGuestId: string) => Promise<void>;
  onNextPlayer: () => Promise<void>;
  onPrevPlayer: () => Promise<void>;
  onFinishAuction: () => Promise<void>;
  onLeaveRoom: () => Promise<void>;
  onOpenCompletedResults: (auctionId: string) => void;
  onOpenFranchiseDashboard: (code: FranchiseCode) => void;
}

export function LiveAuctionView({
  room,
  guest,
  wsConnected,
  clockOffsetMs,
  bidError,
  onPlaceBid,
  onSkipLot,
  onSelectFranchise,
  onTogglePause,
  onTransferHost,
  onNextPlayer,
  onPrevPlayer,
  onFinishAuction,
  onLeaveRoom,
  onOpenCompletedResults,
  onOpenFranchiseDashboard,
}: LiveAuctionViewProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [inspectFranchise, setInspectFranchise] = useState<FranchiseCode | null>(null);
  const [inspectTab, setInspectTab] = useState<'ALL' | 'RETAINED' | 'AUCTION'>('ALL');
  const [railTab, setRailTab] = useState<'UP_NEXT' | 'SETS'>('UP_NEXT');
  const [hostBusy, setHostBusy] = useState(false);
  const [claimBusy, setClaimBusy] = useState(false);
  const [navError, setNavError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const isHost = room.hostGuestId === guest.guestId;
  const me = room.participants.find((p) => p.guestId === guest.guestId);
  const myFranchise: FranchiseRoomState | null = me?.franchiseCode
    ? room.franchises[me.franchiseCode]
    : null;
  const isConductOnlyHost = isHost && !myFranchise;
  const canLateClaimTeam =
    !isHost &&
    !myFranchise &&
    room.mode === 'MULTIPLAYER' &&
    room.allowLateJoin &&
    (room.status === 'LIVE' || room.status === 'PAUSED');
  const openAiFranchises = Object.values(room.franchises).filter(
    (f) => f.managedBy === 'AI' && !f.managerGuestId
  );
  const lot = room.activeLot;

  // Smooth 100ms local render tick anchored strictly to server countdownEndsAt
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 100);
    return () => clearInterval(id);
  }, []);

  const estimatedServerNow = nowMs - clockOffsetMs;
  const remainingMs =
    lot && lot.phase === 'BIDDING'
      ? room.status === 'PAUSED'
        ? Math.max(0, room.pausedRemainingMs ?? 0)
        : room.status === 'LIVE'
          ? Math.max(0, lot.countdownEndsAt - estimatedServerNow)
          : 0
      : 0;
  const remainingSec = remainingMs / 1000;
  const progressPct = lot
    ? Math.min(100, Math.max(0, (remainingSec / room.rules.countdownSeconds) * 100))
    : 0;
  const isUrgent =
    lot?.phase === 'BIDDING' && room.status === 'LIVE' && remainingSec > 0 && remainingSec <= 3;

  // Display-only Auctioneer Voice & Web Audio gavel/SFX synchronized to authoritative server RoomState
  const auctioneerVoice = useAuctioneerVoice({
    room,
    myFranchiseCode: myFranchise?.code ?? null,
    remainingSec,
  });

  const skippedCodes = lot?.skippedFranchiseCodes ?? [];
  const hasSkippedLot = Boolean(myFranchise && skippedCodes.includes(myFranchise.code));

  // Human participants managing a franchise in this room (for skip status display)
  const humanManagers = room.participants.filter((p) => p.franchiseCode !== null);
  const disconnectedSkippedCodes = humanManagers
    .filter((p) => !p.connected && p.franchiseCode && !skippedCodes.includes(p.franchiseCode))
    .map((p) => p.franchiseCode as FranchiseCode);
  const effectiveSkippedCodes: FranchiseCode[] = [...skippedCodes, ...disconnectedSkippedCodes];

  // Compute human bid eligibility (mirrors authoritative server minimum-squad reserve & held slots)
  const mySlotCounts = myFranchise
    ? getEffectiveSquadCounts(myFranchise, room.rules)
    : null;
  const myReserveInfo = mySlotCounts
    ? computeMinSquadReserveLakhs(mySlotCounts.effectiveSquadSize, room.rules.minSquadSize)
    : { remainingMinSlotsAfterBuy: 0, reserveLakhs: 0 };
  const myMaxSpendableLakhs = myFranchise
    ? Math.max(0, myFranchise.remainingPurseLakhs - myReserveInfo.reserveLakhs)
    : 0;

  let bidDisabledReason: string | null = null;
  if (isConductOnlyHost) {
    bidDisabledReason = null;
  } else if (!myFranchise || !mySlotCounts) {
    bidDisabledReason = canLateClaimTeam
      ? 'Select an available AI franchise below to start bidding'
      : 'Spectator mode — no franchise assigned';
  } else if (room.status === 'PAUSED') {
    bidDisabledReason =
      room.pausedBy === 'ALL_AWAY'
        ? 'Auction paused — waiting for host to resume'
        : 'Auction is paused by the host';
  } else if (lot?.phase === 'AI_RESOLVING') {
    bidDisabledReason = 'All managers skipped — AI resolving lot';
  } else if (!lot || lot.phase !== 'BIDDING') {
    bidDisabledReason = 'Waiting for next lot';
  } else if (hasSkippedLot) {
    bidDisabledReason = 'You skipped this player';
  } else if (lot.highestBidderCode === myFranchise.code) {
    bidDisabledReason = 'You hold the highest bid';
  } else if (mySlotCounts.effectiveSquadSize >= room.rules.maxSquadSize) {
    bidDisabledReason = `Squad full (${room.rules.maxSquadSize}/${room.rules.maxSquadSize})`;
  } else if (
    lot.player.isOverseas &&
    mySlotCounts.effectiveOverseasCount >= room.rules.maxOverseas
  ) {
    bidDisabledReason = `Overseas cap reached (${room.rules.maxOverseas}/${room.rules.maxOverseas})`;
  } else if (lot.nextValidBidLakhs > myFranchise.remainingPurseLakhs) {
    bidDisabledReason = `Insufficient purse (${formatINR(myFranchise.remainingPurseLakhs)} left)`;
  } else if (lot.nextValidBidLakhs > myMaxSpendableLakhs) {
    bidDisabledReason = `Minimum squad reserve: keep ${formatINR(myReserveInfo.reserveLakhs)} for ${myReserveInfo.remainingMinSlotsAfterBuy} required slot${myReserveInfo.remainingMinSlotsAfterBuy === 1 ? '' : 's'} (max bid ${formatINR(myMaxSpendableLakhs)})`;
  }

  const canBid = bidDisabledReason === null && lot !== null;
  const canSkip =
    room.allowSkip &&
    room.status === 'LIVE' &&
    lot !== null &&
    lot.phase === 'BIDDING' &&
    myFranchise !== null &&
    !hasSkippedLot &&
    lot.highestBidderCode !== myFranchise.code;

  // Desktop keyboard shortcut "S" for Skip (ignored while typing or when a modal/menu is open)
  useEffect(() => {
    if (!canSkip || inspectFranchise !== null || confirmFinish || confirmLeave) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        onSkipLot();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canSkip, inspectFranchise, confirmFinish, confirmLeave, onSkipLot]);

  // Close overflow menu on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const franchises = Object.values(room.franchises);
  const inspected = inspectFranchise ? room.franchises[inspectFranchise] : null;

  const handlePause = async () => {
    setNavError(null);
    setMenuOpen(false);
    setHostBusy(true);
    try {
      await onTogglePause();
    } catch (err) {
      setNavError(err instanceof Error ? err.message : 'Unable to pause or resume.');
    } finally {
      setHostBusy(false);
    }
  };

  const handlePrev = async () => {
    setNavError(null);
    setMenuOpen(false);
    setHostBusy(true);
    try {
      await onPrevPlayer();
    } catch (err) {
      setNavError(err instanceof Error ? err.message : 'Unable to move to previous lot.');
    } finally {
      setHostBusy(false);
    }
  };

  const handleNext = async () => {
    setNavError(null);
    setMenuOpen(false);
    setHostBusy(true);
    try {
      await onNextPlayer();
    } catch (err) {
      setNavError(err instanceof Error ? err.message : 'Unable to move to next lot.');
    } finally {
      setHostBusy(false);
    }
  };

  const handleFinish = async () => {
    setNavError(null);
    setHostBusy(true);
    try {
      await onFinishAuction();
      setConfirmFinish(false);
      setMenuOpen(false);
    } catch (err) {
      setNavError(err instanceof Error ? err.message : 'Unable to finish auction.');
    } finally {
      setHostBusy(false);
    }
  };

  const handleTransferHost = async (targetGuestId: string) => {
    setNavError(null);
    setHostBusy(true);
    try {
      await onTransferHost(targetGuestId);
    } catch (err) {
      setNavError(err instanceof Error ? err.message : 'Unable to transfer host controls.');
    } finally {
      setHostBusy(false);
    }
  };

  const handleClaimLateTeam = async (code: FranchiseCode) => {
    setNavError(null);
    setClaimBusy(true);
    try {
      await onSelectFranchise(code);
    } catch (err) {
      setNavError(err instanceof Error ? err.message : 'Unable to claim franchise.');
    } finally {
      setClaimBusy(false);
    }
  };

  if (room.status === 'COMPLETED') {
    const shareFranchise =
      myFranchise ||
      Object.values(room.franchises).find((f) => f.managedBy === 'HUMAN') ||
      Object.values(room.franchises)[0] ||
      null;

    return (
      <div className="max-w-[780px] mx-auto px-4 sm:px-6 py-12 sm:py-16 text-center">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#15803D]/15 border border-[#15803D]/35 mb-5">
          <CheckCircle2 className="w-7 h-7 text-[#4ADE80]" />
        </div>
        <h1 className="font-display text-4xl sm:text-5xl font-bold text-[#F3F6FA]">
          Auction complete
        </h1>
        <p className="text-sm sm:text-base text-[#A3B2C6] mt-3 max-w-lg mx-auto leading-relaxed">
          {room.soldCount} players sold and {room.unsoldCount} unsold in {room.name}. All 10 squads
          are saved and ready to inspect or export as CSV.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          {shareFranchise && (
            <ShareAuctionPanel
              franchise={shareFranchise}
              buttonLabel="Share my auction"
              buttonVariant="primary"
            />
          )}
          {room.completedAuctionId && (
            <Button
              variant="accent"
              size="lg"
              onClick={() => onOpenCompletedResults(room.completedAuctionId!)}
            >
              Open full results
            </Button>
          )}
          <Button variant="secondary" size="lg" onClick={onLeaveRoom}>
            Back to home
          </Button>
        </div>

        <SocialLinks
          variant="results"
          className="mt-10 pt-6 border-t border-[#222E3E] flex flex-col items-center"
        />
      </div>
    );
  }

  const bidFlashKey = lot
    ? `${lot.player.id}-${lot.currentBidLakhs}-${lot.highestBidderCode ?? 'open'}`
    : 'none';
  const totalRealBids = room.bidHistory.filter((b) => b.entryType !== 'SKIP').length;

  return (
    <div className="max-w-[1360px] mx-auto px-3 sm:px-6 py-3 sm:py-5 space-y-4 sm:space-y-6">
      {/* Simplified Broadcast Top Bar: room code, lot, connection, voice, overflow menu */}
      <div className="flex items-center justify-between gap-2 sm:gap-4 pb-3 border-b border-[#222E3E]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs min-w-0">
          <span className="font-mono font-semibold text-[#E0B341] whitespace-nowrap">
            Room {room.code}
          </span>
          <span aria-hidden="true" className="text-[#314258]">
            ·
          </span>
          <span className="font-mono text-[#F3F6FA] tabular-nums whitespace-nowrap">
            Lot {lot?.lotNumber ?? 0}/{lot?.totalLots ?? room.totalPoolCount}
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-[#314258]">
            ·
          </span>
          <span className="hidden sm:inline text-[#A3B2C6] tabular-nums whitespace-nowrap">
            {room.soldCount} sold / {room.unsoldCount} unsold
          </span>
          <span aria-hidden="true" className="text-[#314258]">
            ·
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            {wsConnected ? (
              <>
                <Wifi className="w-3.5 h-3.5 text-[#4ADE80]" aria-hidden="true" />
                <span className="text-[#4ADE80] font-medium">Live</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-[#FBBF24]" aria-hidden="true" />
                <span className="text-[#FBBF24] font-medium">Syncing</span>
              </>
            )}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <AuctioneerVoiceControls voice={auctioneerVoice} />

          {/* Overflow Menu for Prev / Next / Pause / End & Save / Leave */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              aria-label="Room controls"
              className="min-w-[44px] min-h-[44px] px-2.5 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[#F3F6FA] bg-[#121923] hover:bg-[#182230] border border-[#222E3E] rounded-[10px] transition-colors cursor-pointer"
            >
              <MoreHorizontal className="w-4 h-4 text-[#A3B2C6]" />
              <span className="hidden sm:inline">Controls</span>
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Room controls"
                className="absolute right-0 mt-2 w-56 max-w-[calc(100vw-24px)] bg-[#121923] border border-[#314258] rounded-xl shadow-[var(--shadow-popover)] py-1.5 z-50 animate-ca-fade"
              >
                {isHost && (
                  <>
                    <div className="px-3.5 py-1.5 text-[11px] font-medium text-[#8899AE]">
                      Host controls
                    </div>
                    {room.mode === 'SOLO' && (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={hostBusy || !room.canGoPrev}
                          onClick={handlePrev}
                          className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-xs font-medium text-[#F3F6FA] hover:bg-[#182230] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        >
                          <ChevronLeft className="w-4 h-4 text-[#A3B2C6]" />
                          <span>Previous lot</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={hostBusy || !room.canGoNext}
                          onClick={handleNext}
                          className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-xs font-medium text-[#F3F6FA] hover:bg-[#182230] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4 text-[#A3B2C6]" />
                          <span>Next lot</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      disabled={hostBusy}
                      onClick={handlePause}
                      className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-xs font-medium text-[#F3F6FA] hover:bg-[#182230] disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      {room.status === 'PAUSED' ? (
                        <>
                          <Play className="w-4 h-4 text-[#4ADE80]" />
                          <span>Resume auction</span>
                        </>
                      ) : (
                        <>
                          <Pause className="w-4 h-4 text-[#E0B341]" />
                          <span>Pause auction</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={hostBusy}
                      onClick={() => {
                        setMenuOpen(false);
                        setConfirmFinish(true);
                      }}
                      className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-xs font-medium text-[#E0B341] hover:bg-[#182230] transition-colors cursor-pointer"
                    >
                      <Flag className="w-4 h-4" />
                      <span>End and save auction</span>
                    </button>
                    <div className="my-1.5 border-t border-[#222E3E]" />
                  </>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirmLeave(true);
                  }}
                  className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-xs font-medium text-[#F87171] hover:bg-[#182230] transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Leave room</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Authoritative Paused Banner (visible to all participants) */}
      {room.status === 'PAUSED' && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-[#E0B341]/12 border border-[#E0B341]/45 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Pause className="w-4 h-4 text-[#E0B341] shrink-0" aria-hidden="true" />
            <div className="text-xs sm:text-sm text-[#F3F6FA]">
              <strong className="font-semibold text-[#E0B341]">
                {room.pausedBy === 'ALL_AWAY'
                  ? 'Auction paused — all players were away'
                  : 'Auction paused by host'}
              </strong>
              <span className="text-[#A3B2C6] ml-2 tabular-nums">
                Clock frozen at {remainingSec.toFixed(1)}s · bidding and skips are locked
              </span>
            </div>
          </div>
          {isHost && (
            <Button
              variant="primary"
              size="sm"
              loading={hostBusy}
              onClick={handlePause}
              className="shrink-0"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Resume auction</span>
            </Button>
          )}
        </div>
      )}

      {/* Mid-Auction Late Joiner AI Franchise Picker */}
      {canLateClaimTeam && (
        <div className="px-4 py-3.5 rounded-xl bg-[#121923] border border-[#314258] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold text-[#F3F6FA]">
                Claim an available AI franchise
              </div>
              <p className="text-xs text-[#A3B2C6] mt-0.5">
                Choose any unowned AI team to start bidding. Human-owned and Away-reserved teams
                stay locked to their managers.
              </p>
            </div>
            <Badge tone="neutral">{openAiFranchises.length} AI teams open</Badge>
          </div>
          {openAiFranchises.length === 0 ? (
            <p className="text-xs text-[#8899AE]">
              No AI teams remain open — you are watching as a spectator.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {openAiFranchises.map((f) => (
                <button
                  key={f.code}
                  type="button"
                  disabled={claimBusy}
                  onClick={() => handleClaimLateTeam(f.code)}
                  className="min-h-[44px] px-3 py-2 rounded-lg bg-[#0B1017] hover:bg-[#182230] border border-[#222E3E] hover:border-[#15803D] inline-flex items-center gap-2 text-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  <FranchiseCrest
                    code={f.code}
                    primaryColor={f.primaryColor}
                    secondaryColor={f.secondaryColor}
                    size="sm"
                  />
                  <span className="font-semibold text-[#F3F6FA]">{f.code}</span>
                  <span className="font-mono text-[#A3B2C6] tabular-nums">
                    {formatINR(f.remainingPurseLakhs)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {navError && (
        <div
          role="alert"
          className="text-xs text-[#F87171] bg-[#B91C1C]/12 border border-[#B91C1C]/40 rounded-lg px-4 py-2.5"
        >
          {navError}
        </div>
      )}

      {/* Main Broadcast Stage (8 cols) + Activity & Queue Rail (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Focal Anchor: Active Player Stage + Bid Console */}
        <section
          aria-label="Live auction stage"
          className="lg:col-span-8 bg-[#121923] border border-[#222E3E] rounded-2xl overflow-hidden flex flex-col justify-between"
        >
          {lot ? (
            <>
              {/* Authoritative Countdown Progress Line */}
              <div className="h-1.5 w-full bg-[#0B1017] overflow-hidden">
                <div
                  className={`h-full transition-all duration-100 ${
                    lot.phase === 'SOLD_REVEAL'
                      ? 'bg-[#E0B341]'
                      : lot.phase === 'UNSOLD_REVEAL'
                        ? 'bg-[#8899AE]'
                        : isUrgent
                          ? 'bg-[#F87171]'
                          : remainingSec <= 5
                            ? 'bg-[#E0B341]'
                            : 'bg-[#15803D]'
                  }`}
                  style={{
                    width: lot.phase === 'BIDDING' ? `${progressPct}%` : '100%',
                  }}
                />
              </div>

              {/* Compact Official Set Strip */}
              <div className="px-4 sm:px-6 py-2.5 bg-[#0E141D] border-b border-[#222E3E] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                  <span className="font-mono font-semibold text-[#E0B341] tabular-nums">
                    {lot.currentSetNumber !== null
                      ? `Set ${lot.currentSetNumber} · ${lot.currentSetCode}`
                      : lot.currentSetCode}
                  </span>
                  <span aria-hidden="true" className="text-[#314258]">
                    ·
                  </span>
                  <span className="font-medium text-[#F3F6FA] truncate">
                    {lot.currentCategoryName}
                  </span>
                  <span aria-hidden="true" className="hidden sm:inline text-[#314258]">
                    ·
                  </span>
                  <span className="hidden sm:inline text-[#8899AE] tabular-nums">
                    Player {lot.currentSetIndex} of {lot.currentSetTotal}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-[#8899AE] tabular-nums shrink-0">
                  {room.completedSets.length}/{room.allSetsSummary.length} sets done
                </span>
              </div>

              {/* Broadcast Focal Body — optimized so mobile 375px shows player, price, timer, Bid & Skip without scrolling */}
              <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-6 items-center">
                {/* Desktop Portrait (md+) */}
                <div className="hidden md:block md:col-span-4">
                  <div className="relative aspect-[3/4] rounded-xl overflow-hidden border border-[#222E3E] bg-[#0B1017]">
                    <PlayerAvatar
                      key={lot.player.id}
                      name={lot.player.name}
                      imageUrl={lot.player.imageUrl}
                      role={lot.player.role}
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0B1017] via-[#0B1017]/85 to-transparent p-3.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#E0B341] tabular-nums">
                        <span>Sr. #{lot.player.serialNumber ?? lot.lotNumber}</span>
                        <span>{lot.currentSetCode}</span>
                      </div>
                      <div className="font-mono text-xs text-[#F3F6FA] mt-0.5 tabular-nums">
                        Base {formatINRDual(lot.player.basePriceLakhs)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Player Identity + Giant Bid Price + Countdown */}
                <div className="md:col-span-8 flex flex-col justify-between space-y-4 sm:space-y-5">
                  {/* Player Header (Compact thumbnail on mobile <md) */}
                  <div className="flex items-start gap-3 md:block">
                    <div className="md:hidden w-14 h-[72px] rounded-lg overflow-hidden border border-[#222E3E] bg-[#0B1017] shrink-0">
                      <PlayerAvatar
                        key={`${lot.player.id}-mobile`}
                        name={lot.player.name}
                        imageUrl={lot.player.imageUrl}
                        role={lot.player.role}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#A3B2C6]">
                        <span className="font-mono text-[#F3F6FA] tabular-nums">
                          #{lot.player.serialNumber ?? lot.lotNumber}
                        </span>
                        <span aria-hidden="true" className="text-[#314258]">
                          ·
                        </span>
                        <span className="text-[#E0B341] font-semibold">
                          {formatStandardCategory(lot.player.role, lot.player.officialSpecialism)}
                        </span>
                        <span aria-hidden="true" className="text-[#314258]">
                          ·
                        </span>
                        <span>{lot.player.country}</span>
                        <span aria-hidden="true" className="text-[#314258]">
                          ·
                        </span>
                        <span>{lot.player.isOverseas ? 'Overseas' : 'Indian'}</span>
                        <span aria-hidden="true" className="hidden sm:inline text-[#314258]">
                          ·
                        </span>
                        <span className="hidden sm:inline">{lot.player.cappedStatus}</span>
                        {lot.player.previousFranchise && (
                          <>
                            <span aria-hidden="true" className="hidden sm:inline text-[#314258]">
                              ·
                            </span>
                            <span className="hidden sm:inline">
                              2026: {lot.player.previousFranchise}
                            </span>
                          </>
                        )}
                      </div>

                      <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold text-[#F3F6FA] leading-[1.05] mt-1 truncate">
                        {lot.player.name}
                      </h1>

                      <div className="text-xs text-[#A3B2C6] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{formatCricketStyle(lot.player.battingStyle)}</span>
                        {formatCricketStyle(lot.player.bowlingStyle) !== 'Not Available in Source' && (
                          <>
                            <span aria-hidden="true" className="text-[#314258]">
                              ·
                            </span>
                            <span className="hidden sm:inline">
                              {formatCricketStyle(lot.player.bowlingStyle)}
                            </span>
                          </>
                        )}
                        {lot.player.age && (
                          <>
                            <span aria-hidden="true" className="text-[#314258]">
                              ·
                            </span>
                            <span className="text-[#8899AE] tabular-nums">Age {lot.player.age}</span>
                          </>
                        )}
                      </div>

                      {/* Ratings Strip */}
                      <div className="mt-2 sm:mt-3.5 flex flex-wrap items-center gap-x-4 sm:gap-x-5 gap-y-1 text-xs">
                        <div>
                          <span className="text-[#8899AE]">BAT </span>
                          <span className="font-mono font-semibold text-[#F3F6FA] tabular-nums">
                            {lot.player.battingRating}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#8899AE]">BOWL </span>
                          <span className="font-mono font-semibold text-[#F3F6FA] tabular-nums">
                            {lot.player.bowlingRating}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#8899AE]">FLD </span>
                          <span className="font-mono font-semibold text-[#F3F6FA] tabular-nums">
                            {lot.player.fieldingRating}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#8899AE]">OVR </span>
                          <span className="font-mono font-semibold text-[#E0B341] tabular-nums">
                            {lot.player.overallRating}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Focal Bid Amount + Leading Team + Authoritative Countdown */}
                  <div className="grid grid-cols-12 gap-3 sm:gap-4 pt-3.5 sm:pt-5 border-t border-[#222E3E] items-center">
                    <div
                      key={bidFlashKey}
                      className={`col-span-7 sm:col-span-7 rounded-xl px-2.5 py-2 -mx-2.5 ${
                        lot.highestBidderCode ? 'animate-ca-bid-flash' : ''
                      }`}
                    >
                      <div className="text-xs font-medium text-[#8899AE]">
                        {lot.highestBidderCode ? 'Current bid' : 'Base price'}
                      </div>
                      <div className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold text-[#E0B341] tabular-nums leading-none mt-1">
                        {formatINR(
                          lot.highestBidderCode
                            ? lot.currentBidLakhs
                            : lot.player.basePriceLakhs
                        )}
                      </div>
                      <div className="mt-2 flex items-center gap-2 min-h-[28px]">
                        {lot.highestBidderCode ? (
                          <>
                            <FranchiseCrest
                              code={lot.highestBidderCode}
                              primaryColor={room.franchises[lot.highestBidderCode].primaryColor}
                              secondaryColor={room.franchises[lot.highestBidderCode].secondaryColor}
                              size="sm"
                            />
                            <span className="text-xs sm:text-sm font-semibold text-[#F3F6FA] truncate">
                              {lot.highestBidderName}
                            </span>
                          </>
                        ) : (
                          <span className="text-xs text-[#8899AE]">
                            Open at base price ({formatINRDual(lot.player.basePriceLakhs)})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="col-span-5 sm:col-span-5 flex flex-col items-end justify-center text-right">
                      {lot.phase === 'SOLD_REVEAL' ? (
                        <div className="px-3 py-2 rounded-xl bg-[#E0B341]/12 border border-[#E0B341]/40">
                          <div className="font-display text-3xl sm:text-4xl font-bold text-[#E0B341] leading-none">
                            SOLD
                          </div>
                          <div className="text-xs text-[#F3F6FA] mt-1 font-medium">
                            to {lot.highestBidderCode}
                          </div>
                        </div>
                      ) : lot.phase === 'UNSOLD_REVEAL' ? (
                        <div className="px-3 py-2 rounded-xl bg-[#182230] border border-[#314258]">
                          <div className="font-display text-3xl sm:text-4xl font-bold text-[#A3B2C6] leading-none">
                            UNSOLD
                          </div>
                          <div className="text-[11px] text-[#8899AE] mt-1">Next lot next</div>
                        </div>
                      ) : lot.phase === 'AI_RESOLVING' ? (
                        <div className="px-3 py-2 rounded-xl bg-[#E0B341]/10 border border-[#E0B341]/35">
                          <div className="font-display text-2xl sm:text-3xl font-bold text-[#E0B341] leading-none">
                            AI resolving
                          </div>
                          <div className="text-[11px] text-[#A3B2C6] mt-1">All managers skipped</div>
                        </div>
                      ) : room.status === 'PAUSED' ? (
                        <div className="px-3 py-2 rounded-xl bg-[#182230] border border-[#E0B341]/45">
                          <div className="font-display text-2xl sm:text-3xl font-bold text-[#E0B341] leading-none">
                            Paused
                          </div>
                          <div className="font-mono text-xs text-[#F3F6FA] tabular-nums mt-1">
                            {remainingSec.toFixed(1)}s left
                          </div>
                        </div>
                      ) : (
                        <div
                          className={`rounded-xl px-3 py-2 border transition-colors ${
                            isUrgent
                              ? 'bg-[#B91C1C]/15 border-[#F87171]/50'
                              : 'bg-[#0E141D] border-[#222E3E]'
                          }`}
                        >
                          <div className="text-[11px] font-medium text-[#8899AE]">
                            {isUrgent ? 'Going now' : 'Countdown'}
                          </div>
                          <div
                            className={`font-mono text-3xl sm:text-5xl font-bold tabular-nums leading-none mt-0.5 ${
                              isUrgent
                                ? 'text-[#F87171]'
                                : remainingSec <= 5
                                  ? 'text-[#E0B341]'
                                  : 'text-[#F3F6FA]'
                            }`}
                          >
                            {remainingSec.toFixed(1)}s
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Human Manager Bid Controls Footer (hidden Bid/Skip for Conduct-only host) */}
              <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-[#0E141D] border-t border-[#222E3E]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  {/* Manager Franchise Summary or Conduct-only Host Status */}
                  {myFranchise ? (
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FranchiseCrest
                        code={myFranchise.code}
                        primaryColor={myFranchise.primaryColor}
                        secondaryColor={myFranchise.secondaryColor}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-[#F3F6FA] truncate">
                          {myFranchise.name} ({myFranchise.code})
                        </div>
                        <div className="text-[11px] sm:text-xs text-[#A3B2C6] font-mono tabular-nums">
                          Purse{' '}
                          <span className="text-[#4ADE80] font-semibold">
                            {formatINR(myFranchise.remainingPurseLakhs)}
                          </span>{' '}
                          · Squad {mySlotCounts?.effectiveSquadSize ?? myFranchise.squad.length}/
                          {room.rules.maxSquadSize} · OS{' '}
                          {mySlotCounts?.effectiveOverseasCount ?? myFranchise.overseasCount}/
                          {room.rules.maxOverseas}
                        </div>
                      </div>
                    </div>
                  ) : isConductOnlyHost ? (
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[#E0B341]/12 border border-[#E0B341]/35 flex items-center justify-center shrink-0">
                        <Crown className="w-4 h-4 text-[#E0B341]" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-[#F3F6FA]">
                          Auctioneer mode (Conduct only)
                        </div>
                        <div className="text-[11px] text-[#8899AE]">
                          No franchise assigned — manage pause/resume and monitor live bids
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-[#8899AE]">
                      {canLateClaimTeam
                        ? 'Select an AI team above to start bidding'
                        : 'Watching as spectator'}
                    </div>
                  )}

                  {/* Actions: Bid/Skip for team owners; Pause/Resume for Conduct-only host */}
                  {isConductOnlyHost ? (
                    <div className="flex items-center gap-2">
                      <Button
                        variant={room.status === 'PAUSED' ? 'primary' : 'secondary'}
                        size="md"
                        loading={hostBusy}
                        onClick={handlePause}
                      >
                        {room.status === 'PAUSED' ? (
                          <>
                            <Play className="w-4 h-4" aria-hidden="true" />
                            <span>Resume auction</span>
                          </>
                        ) : (
                          <>
                            <Pause className="w-4 h-4 text-[#E0B341]" aria-hidden="true" />
                            <span>Pause auction</span>
                          </>
                        )}
                      </Button>
                    </div>
                  ) : myFranchise ? (
                    <div className="flex items-center gap-2 sm:gap-2.5">
                      <Button
                        variant="primary"
                        size="lg"
                        disabled={!canBid}
                        onClick={() => onPlaceBid(lot.nextValidBidLakhs)}
                        className="flex-1 sm:flex-initial min-h-[48px] px-5 sm:px-7 text-sm sm:text-base font-bold"
                      >
                        <Gavel className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          {lot.highestBidderCode
                            ? `Bid ${formatINR(lot.nextValidBidLakhs)}`
                            : `Bid ${formatINR(lot.player.basePriceLakhs)}`}
                        </span>
                      </Button>

                      {canBid &&
                        lot.nextValidBidLakhs + 50 <= myMaxSpendableLakhs && (
                          <Button
                            variant="secondary"
                            size="lg"
                            onClick={() => onPlaceBid(lot.nextValidBidLakhs + 50)}
                            className="hidden sm:inline-flex min-h-[48px] px-3.5 font-mono text-xs text-[#E0B341]"
                          >
                            +{formatINR(lot.nextValidBidLakhs + 50)}
                          </Button>
                        )}

                      {room.allowSkip && (
                        <Button
                          variant="secondary"
                          size="lg"
                          disabled={!canSkip}
                          onClick={onSkipLot}
                          title={
                            hasSkippedLot
                              ? 'You already skipped this lot'
                              : lot.highestBidderCode === myFranchise.code
                                ? 'You hold the highest bid'
                                : 'Skip this lot (Shortcut: S)'
                          }
                          className="min-h-[48px] px-4 shrink-0"
                        >
                          <SkipForward className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>{hasSkippedLot ? 'Skipped' : 'Skip'}</span>
                          {!hasSkippedLot && (
                            <span className="hidden sm:inline font-mono text-[10px] text-[#8899AE]">
                              (S)
                            </span>
                          )}
                        </Button>
                      )}
                    </div>
                  ) : null}
                </div>

                {/* Skip status strip */}
                {room.allowSkip &&
                  (effectiveSkippedCodes.length > 0 || lot.phase === 'AI_RESOLVING') && (
                    <div className="mt-3 pt-2.5 border-t border-[#222E3E] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[#A3B2C6] tabular-nums">
                        {lot.phase === 'AI_RESOLVING'
                          ? 'All managers skipped — AI resolving lot'
                          : `${effectiveSkippedCodes.length} of ${humanManagers.length} manager${humanManagers.length === 1 ? '' : 's'} skipped`}
                      </span>
                      {effectiveSkippedCodes.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2">
                          {effectiveSkippedCodes.map((code) => (
                            <span
                              key={code}
                              className="inline-flex items-center gap-1 text-[11px] font-mono text-[#A3B2C6]"
                            >
                              <FranchiseCrest
                                code={code}
                                primaryColor={room.franchises[code].primaryColor}
                                secondaryColor={room.franchises[code].secondaryColor}
                                size="sm"
                              />
                              <span>{code}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                {(bidDisabledReason || bidError) && (
                  <div
                    role={bidError ? 'alert' : undefined}
                    className={`mt-2 text-xs ${
                      bidError
                        ? 'text-[#F87171]'
                        : hasSkippedLot
                          ? 'text-[#FBBF24] font-medium'
                          : 'text-[#8899AE]'
                    }`}
                  >
                    {bidError || bidDisabledReason}
                  </div>
                )}
              </div>

              {/* Next in Set Strip */}
              <div className="px-4 sm:px-6 py-2.5 bg-[#0B1017]/75 border-t border-[#222E3E] flex flex-wrap items-center justify-between gap-2 text-xs">
                {lot.nextPlayerInSet ? (
                  <>
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[#A3B2C6] min-w-0">
                      <span className="text-[#8899AE]">Next in {lot.currentSetCode}:</span>
                      <span className="font-mono text-[#E0B341] tabular-nums">
                        #{lot.nextPlayerInSet.serialNumber ?? '—'}
                      </span>
                      <span className="font-medium text-[#F3F6FA] truncate">
                        {lot.nextPlayerInSet.name}
                      </span>
                      <span aria-hidden="true" className="text-[#314258]">
                        ·
                      </span>
                      <span className="text-[#8899AE]">
                        {lot.nextPlayerInSet.country} ({lot.nextPlayerInSet.isOverseas ? 'OS' : 'IND'})
                      </span>
                    </div>
                    <span className="font-mono text-[#A3B2C6] tabular-nums shrink-0">
                      {formatINR(lot.nextPlayerInSet.basePriceLakhs)}
                    </span>
                  </>
                ) : (
                  <div className="text-[#8899AE]">
                    Final lot in <span className="font-mono text-[#E0B341]">{lot.currentSetCode}</span>{' '}
                    — advances to the next set automatically
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="p-12 text-center text-sm text-[#A3B2C6]">
              Preparing next lot...
            </div>
          )}
        </section>

        {/* Right Rail: Bid Activity + Up Next / Sets (single-level panels, no nested cards) */}
        <aside
          aria-label="Bid activity and upcoming lots"
          className="lg:col-span-4 flex flex-col gap-4"
        >
          {/* Bid Activity */}
          <div className="bg-[#121923] border border-[#222E3E] rounded-2xl p-4 sm:p-5 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-xl font-bold text-[#F3F6FA]">Bid activity</h2>
              <span className="text-xs text-[#8899AE] tabular-nums">
                {totalRealBids} bid{totalRealBids === 1 ? '' : 's'}
              </span>
            </div>

            {room.lastEventMessage && (
              <div className="text-xs text-[#A3B2C6] pb-3 mb-2 border-b border-[#222E3E] leading-relaxed">
                {room.lastEventMessage}
              </div>
            )}

            <div className="overflow-y-auto max-h-[210px] divide-y divide-[#222E3E]">
              {room.bidHistory.length === 0 ? (
                <p className="text-xs text-[#8899AE] py-6 text-center">
                  Bids placed on this room will appear here live.
                </p>
              ) : (
                room.bidHistory.slice(0, 18).map((b) => (
                  <div
                    key={b.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    {b.entryType === 'SKIP' ? (
                      <>
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-[#A3B2C6]">
                            {b.franchiseCode} skipped
                          </span>
                          <span className="text-[#8899AE]"> · {b.playerName}</span>
                          <div className="text-[11px] text-[#8899AE] truncate">{b.placedBy}</div>
                        </div>
                        <span className="text-[11px] text-[#8899AE] shrink-0">Skipped</span>
                      </>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-[#F3F6FA]">
                            {b.franchiseCode}
                          </span>
                          <span className="text-[#A3B2C6]"> · {b.playerName}</span>
                          <div className="text-[11px] text-[#8899AE] truncate">
                            {b.placedBy} {b.isAi ? '· AI' : ''}
                          </div>
                        </div>
                        <span className="font-mono font-semibold text-[#E0B341] tabular-nums shrink-0">
                          {formatINR(b.amountLakhs)}
                        </span>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Up Next & Official Sets */}
          <div className="bg-[#121923] border border-[#222E3E] rounded-2xl p-4 sm:p-5 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-3">
              <Tabs
                ariaLabel="Auction queue view"
                value={railTab}
                onChange={setRailTab}
                options={[
                  { value: 'UP_NEXT', label: `Up next (${room.remainingPoolCount})` },
                  {
                    value: 'SETS',
                    label: `Sets (${room.completedSets.length}/${room.allSetsSummary.length})`,
                  },
                ]}
              />
            </div>

            {railTab === 'UP_NEXT' ? (
              <div className="divide-y divide-[#222E3E]">
                {room.upcomingPlayers.slice(0, 5).map((p) => (
                  <div
                    key={p.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="text-[#F3F6FA] font-medium truncate">
                        {p.serialNumber ? (
                          <span className="font-mono text-[#E0B341] mr-1.5 tabular-nums">
                            #{p.serialNumber}
                          </span>
                        ) : null}
                        {p.name}
                      </div>
                      <div className="text-[11px] text-[#8899AE]">
                        {p.setCode ? `${p.setCode} · ` : ''}
                        {p.role} · {p.isOverseas ? 'Overseas' : 'Indian'}
                      </div>
                    </div>
                    <span className="font-mono text-[#A3B2C6] tabular-nums shrink-0 text-[11px]">
                      {formatINR(p.basePriceLakhs)}
                    </span>
                  </div>
                ))}
                {room.upcomingPlayers.length === 0 && (
                  <p className="text-xs text-[#8899AE] py-4 text-center">
                    Final lot in the auction sequence.
                  </p>
                )}
              </div>
            ) : (
              <div className="overflow-y-auto max-h-[210px] divide-y divide-[#222E3E] pr-1">
                {room.allSetsSummary.map((s) => (
                  <div
                    key={`${s.setNumber}-${s.setCode}`}
                    className={`py-2 flex items-center justify-between gap-2 text-xs ${
                      s.status === 'ACTIVE' ? 'text-[#F3F6FA]' : 'text-[#A3B2C6]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 truncate">
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            s.status === 'ACTIVE'
                              ? 'text-[#E0B341]'
                              : s.status === 'COMPLETED'
                                ? 'text-[#4ADE80]'
                                : 'text-[#A3B2C6]'
                          }`}
                        >
                          S{s.setNumber} · {s.setCode}
                        </span>
                        <span className="truncate">{s.categoryName}</span>
                      </div>
                      <div className="text-[11px] text-[#8899AE] font-mono tabular-nums">
                        #{s.startSerial}–#{s.endSerial} · {s.totalPlayers} lots
                        {s.soldCount + s.unsoldCount > 0
                          ? ` · ${s.soldCount}S / ${s.unsoldCount}U`
                          : ''}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-medium shrink-0 ${
                        s.status === 'ACTIVE'
                          ? 'text-[#E0B341]'
                          : s.status === 'COMPLETED'
                            ? 'text-[#4ADE80]'
                            : 'text-[#8899AE]'
                      }`}
                    >
                      {s.status === 'ACTIVE'
                        ? 'Live'
                        : s.status === 'COMPLETED'
                          ? 'Done'
                          : 'Queued'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Compact 10-Team Purse & Squad Strip */}
      <section aria-label="Franchise purses and squads">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <h2 className="font-display text-2xl font-bold text-[#F3F6FA]">
            Franchise purses
          </h2>
          <span className="text-xs text-[#8899AE]">Select any team to inspect its squad</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
          {franchises.map((f) => {
            const isLeading = lot?.highestBidderCode === f.code;
            const isMine = f.managerGuestId === guest.guestId;
            const owner = f.managerGuestId
              ? room.participants.find((p) => p.guestId === f.managerGuestId) ?? null
              : null;
            const isOwnerAway = Boolean(owner && (!owner.connected || owner.status === 'AWAY'));
            const counts = getEffectiveSquadCounts(f, room.rules);
            return (
              <button
                key={f.code}
                type="button"
                onClick={() => {
                  setInspectFranchise(f.code);
                  setInspectTab('ALL');
                }}
                className={`text-left p-3 sm:p-3.5 rounded-xl border transition-colors cursor-pointer ${
                  isLeading
                    ? 'bg-[#E0B341]/10 border-[#E0B341]'
                    : isMine
                      ? 'bg-[#15803D]/10 border-[#15803D]/70'
                      : isOwnerAway
                        ? 'bg-[#121923] border-[#E0B341]/40 hover:border-[#E0B341]/70'
                        : 'bg-[#121923] border-[#222E3E] hover:border-[#314258]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FranchiseCrest
                      code={f.code}
                      primaryColor={f.primaryColor}
                      secondaryColor={f.secondaryColor}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#F3F6FA] truncate">{f.code}</div>
                      <div className="text-[11px] text-[#8899AE] truncate">
                        {f.managedBy === 'HUMAN' ? f.managerName : 'AI'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xs sm:text-sm font-bold text-[#F3F6FA] tabular-nums">
                      {formatINR(f.remainingPurseLakhs)}
                    </div>
                    {isLeading ? (
                      <div className="text-[10px] font-semibold text-[#E0B341]">Top bid</div>
                    ) : isOwnerAway && owner ? (
                      <div className="inline-flex items-center gap-1 text-[10px] font-medium text-[#E0B341] tabular-nums">
                        <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        <span>{formatAwayDuration(owner.awaySince, estimatedServerNow)}</span>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="mt-2.5 pt-2 border-t border-[#222E3E] flex items-center justify-between text-[11px] font-mono tabular-nums text-[#A3B2C6]">
                  <span>
                    Squad {counts.effectiveSquadSize}/{room.rules.maxSquadSize}
                  </span>
                  <span>
                    OS {counts.effectiveOverseasCount}/{room.rules.maxOverseas}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Host Multiplayer Active / Away Players Panel */}
      {isHost && room.mode === 'MULTIPLAYER' && (
        <section
          aria-label="Room managers status"
          className="bg-[#121923] border border-[#222E3E] rounded-2xl p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#222E3E]">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#A3B2C6]" aria-hidden="true" />
              <h2 className="font-display text-xl font-bold text-[#F3F6FA]">
                Room players — Active / Away
              </h2>
            </div>
            <div className="flex items-center gap-3 text-xs tabular-nums">
              <span className="text-[#4ADE80] font-medium">
                {room.participants.filter((p) => p.connected && p.status === 'ACTIVE').length}{' '}
                active
              </span>
              <span className="text-[#E0B341] font-medium">
                {room.participants.filter((p) => !p.connected || p.status === 'AWAY').length} away
              </span>
            </div>
          </div>

          <div className="divide-y divide-[#222E3E]">
            {room.participants.map((p) => {
              const isAway = !p.connected || p.status === 'AWAY';
              const isOriginalHost = p.guestId === room.originalHostGuestId;
              const isSelf = p.guestId === guest.guestId;
              return (
                <div
                  key={p.guestId}
                  className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isAway ? 'bg-[#E0B341]' : 'bg-[#4ADE80]'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-medium text-[#F3F6FA]">
                        <span className="truncate">{p.username}</span>
                        {p.isHost && (
                          <Crown
                            className="w-3.5 h-3.5 text-[#E0B341] shrink-0"
                            aria-label="Current host"
                          />
                        )}
                        {isOriginalHost && !p.isHost && (
                          <Badge tone="neutral">Original host</Badge>
                        )}
                      </div>
                      <div className="text-[11px] text-[#8899AE] mt-0.5">
                        {p.franchiseCode
                          ? `${p.franchiseCode}${isAway ? ' (team reserved)' : ''}`
                          : p.isHost && room.hostRole === 'CONDUCTOR'
                            ? 'Conduct-only host'
                            : 'Spectator'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {isAway ? (
                      <Badge tone="accent">
                        {formatAwayDuration(p.awaySince, estimatedServerNow)}
                      </Badge>
                    ) : (
                      <Badge tone="success">Active</Badge>
                    )}

                    {!isSelf && !isAway && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={hostBusy}
                        onClick={() => handleTransferHost(p.guestId)}
                      >
                        {isOriginalHost ? 'Hand back host' : 'Make host'}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Leave Room Confirmation Modal (reserves team during live/paused auction) */}
      <Modal
        open={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        title="Step away from this auction?"
        subtitle={`Room code ${room.code}`}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-[#A3B2C6] leading-relaxed">
            {myFranchise ? (
              <>
                Your franchise{' '}
                <strong className="text-[#F3F6FA]">
                  {myFranchise.name} ({myFranchise.code})
                </strong>{' '}
                stays reserved for you while you are away (your purse, squad, and bids are kept
                safe). You can rejoin anytime using room code{' '}
                <span className="font-mono font-semibold text-[#E0B341]">{room.code}</span>.
              </>
            ) : (
              <>
                You can rejoin this auction anytime using room code{' '}
                <span className="font-mono font-semibold text-[#E0B341]">{room.code}</span>.
              </>
            )}
          </p>
          {isHost && room.mode === 'MULTIPLAYER' && (
            <p className="text-xs text-[#E0B341] bg-[#E0B341]/10 border border-[#E0B341]/30 rounded-lg px-3 py-2">
              If you stay away for more than 60 seconds, host controls will transfer to the next
              active player.
            </p>
          )}
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button variant="secondary" onClick={() => setConfirmLeave(false)}>
              Stay in room
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                setConfirmLeave(false);
                await onLeaveRoom();
              }}
            >
              Leave for now
            </Button>
          </div>
        </div>
      </Modal>

      {/* End & Save Confirmation Modal (accessible, Escape to close) */}
      <Modal
        open={confirmFinish}
        onClose={() => setConfirmFinish(false)}
        title="End and save auction?"
        subtitle="Remaining unsold lots will be marked unsold and all 10 squads will be archived in Results."
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-[#A3B2C6] leading-relaxed">
            This action finishes room <span className="font-mono text-[#F3F6FA]">{room.code}</span>{' '}
            for all managers in the room.
          </p>
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button variant="secondary" onClick={() => setConfirmFinish(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={hostBusy} onClick={handleFinish}>
              End and save
            </Button>
          </div>
        </div>
      </Modal>

      {/* Franchise Squad Inspector Modal (Escape + backdrop + mobile bottom sheet) */}
      {inspected && (() => {
        const retainedList = inspected.squad.filter((s) => s.acquiredVia === 'RETAINED');
        const auctionList = inspected.squad.filter((s) => s.acquiredVia === 'AUCTION');
        const visibleSquad =
          inspectTab === 'RETAINED'
            ? retainedList
            : inspectTab === 'AUCTION'
              ? auctionList
              : inspected.squad;
        const counts = getEffectiveSquadCounts(inspected, room.rules);
        const batters = inspected.squad.filter((s) => s.role === 'Batter').length;
        const bowlers = inspected.squad.filter((s) => s.role === 'Bowler').length;
        const allRounders = inspected.squad.filter((s) => s.role === 'All-rounder').length;
        const wicketkeepers = inspected.squad.filter((s) => s.role === 'Wicketkeeper-batter').length;

        return (
          <Modal
            open={true}
            onClose={() => setInspectFranchise(null)}
            title={inspected.name}
            subtitle={`Purse ${formatINR(inspected.remainingPurseLakhs)} · Spent ${formatINR(inspected.totalSpentLakhs)} · Squad ${counts.effectiveSquadSize}/${room.rules.maxSquadSize} (${counts.openSquadSlots} open) · OS ${counts.effectiveOverseasCount}/${room.rules.maxOverseas} (${counts.openOverseasSlots} open)`}
            maxWidthClass="max-w-3xl"
          >
            <div className="space-y-4">
              {/* Role Breakdown + Filter Tabs + Full Dashboard Link */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#222E3E]">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-[#A3B2C6]">
                  <span>IND {counts.playableIndianCount}</span>
                  <span>OS {counts.effectiveOverseasCount}</span>
                  <span aria-hidden="true" className="text-[#314258]">
                    ·
                  </span>
                  <span>BAT {batters}</span>
                  <span>BOWL {bowlers}</span>
                  <span>AR {allRounders}</span>
                  <span>WK {wicketkeepers}</span>
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const code = inspected.code;
                    setInspectFranchise(null);
                    onOpenFranchiseDashboard(code);
                  }}
                >
                  <span>Full squad view</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </Button>
              </div>

              <Tabs
                ariaLabel="Filter squad players"
                value={inspectTab}
                onChange={setInspectTab}
                options={[
                  { value: 'ALL', label: `All (${inspected.squad.length})` },
                  { value: 'RETAINED', label: `Retained (${retainedList.length})` },
                  { value: 'AUCTION', label: `Auction buys (${auctionList.length})` },
                ]}
              />

              {visibleSquad.length === 0 ? (
                <p className="text-sm text-[#8899AE] text-center py-8">
                  {inspectTab === 'AUCTION'
                    ? 'No auction buys yet for this franchise.'
                    : 'No players in this view.'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#222E3E] text-[#8899AE]">
                        <th className="py-2 pr-3 font-medium">Player</th>
                        <th className="py-2 px-3 font-medium">Role</th>
                        <th className="py-2 px-3 font-medium">Origin</th>
                        <th className="py-2 px-3 font-medium">Source</th>
                        <th className="py-2 pl-3 text-right font-medium">Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#222E3E]">
                      {visibleSquad.map((s) => (
                        <tr key={s.playerId}>
                          <td className="py-2.5 pr-3 font-medium text-[#F3F6FA]">
                            {s.playerName}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="text-[#F3F6FA]">
                              {formatStandardCategory(s.role, s.officialSpecialism)}
                            </div>
                            <div className="text-[11px] text-[#8899AE]">
                              {formatCricketStyle(s.battingStyle)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-[#A3B2C6]">
                            {s.country} ({s.isOverseas ? 'OS' : 'IND'})
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={
                                s.acquiredVia === 'RETAINED'
                                  ? 'text-[#E0B341]'
                                  : 'text-[#4ADE80] font-medium'
                              }
                            >
                              {s.acquiredVia === 'RETAINED' ? 'Retained' : 'Auction'}
                            </span>
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                            {s.purchasePriceLakhs !== null && s.purchasePriceLakhs > 0 ? (
                              <span className="text-[#F3F6FA]">
                                {formatINR(s.purchasePriceLakhs)}
                              </span>
                            ) : (
                              <span className="text-[#8899AE] font-sans font-normal">
                                Undisclosed
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {inspectTab !== 'AUCTION' &&
                        counts.heldSlots.map((slot) => (
                          <tr key={slot.id} className="bg-[#0E141D]">
                            <td className="py-2.5 pr-3 font-medium text-[#E0B341]" colSpan={3}>
                              {slot.label}
                              <div className="text-[11px] font-normal text-[#A3B2C6] mt-0.5">
                                {slot.shortNote}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-[#E0B341] font-medium">
                              Held slot ({slot.isOverseas ? 'OS' : 'IND'})
                            </td>
                            <td className="py-2.5 pl-3 text-right text-[#8899AE]">
                              Non-playable
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}
