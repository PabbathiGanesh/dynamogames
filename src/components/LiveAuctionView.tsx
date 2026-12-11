import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Flag,
  Gavel,
  LogOut,
  Pause,
  Play,
  SkipForward,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  computeMinSquadReserveLakhs,
  formatCricketStyle,
  formatINR,
  formatINRDual,
  formatStandardCategory,
  FranchiseCode,
  FranchiseRoomState,
  GuestSession,
  RoomState,
} from '../shared/types.ts';
import { useAuctioneerVoice } from '../hooks/useAuctioneerVoice.ts';
import { AuctioneerVoiceControls } from './AuctioneerVoiceControls.tsx';
import { FranchiseCrest } from './FranchiseCrest.tsx';
import { PlayerAvatar } from './PlayerAvatar.tsx';
import { ShareAuctionPanel } from './ShareAuctionPanel.tsx';
import { SocialLinks } from './SocialLinks.tsx';

interface LiveAuctionViewProps {
  room: RoomState;
  guest: GuestSession;
  wsConnected: boolean;
  clockOffsetMs: number;
  bidError: string | null;
  onPlaceBid: (amountLakhs?: number) => void;
  onSkipLot: () => void;
  onTogglePause: () => Promise<void>;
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
  onTogglePause,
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
  const [hostBusy, setHostBusy] = useState(false);
  const [navError, setNavError] = useState<string | null>(null);
  const [confirmFinish, setConfirmFinish] = useState(false);

  const isHost = room.hostGuestId === guest.guestId;
  const me = room.participants.find((p) => p.guestId === guest.guestId);
  const myFranchise: FranchiseRoomState | null = me?.franchiseCode
    ? room.franchises[me.franchiseCode]
    : null;
  const lot = room.activeLot;

  // Smooth 100ms local render tick anchored strictly to server countdownEndsAt
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 100);
    return () => clearInterval(id);
  }, []);

  const estimatedServerNow = nowMs - clockOffsetMs;
  const remainingMs =
    lot && lot.phase === 'BIDDING' && room.status === 'LIVE'
      ? Math.max(0, lot.countdownEndsAt - estimatedServerNow)
      : 0;
  const remainingSec = remainingMs / 1000;
  const progressPct = lot
    ? Math.min(100, Math.max(0, (remainingSec / room.rules.countdownSeconds) * 100))
    : 0;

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

  // Compute human bid eligibility (mirrors authoritative server minimum-squad reserve)
  const myReserveInfo = myFranchise
    ? computeMinSquadReserveLakhs(myFranchise.squad.length, room.rules.minSquadSize)
    : { remainingMinSlotsAfterBuy: 0, reserveLakhs: 0 };
  const myMaxSpendableLakhs = myFranchise
    ? Math.max(0, myFranchise.remainingPurseLakhs - myReserveInfo.reserveLakhs)
    : 0;

  let bidDisabledReason: string | null = null;
  if (!myFranchise) {
    bidDisabledReason = 'Spectator mode — no franchise assigned';
  } else if (room.status === 'PAUSED') {
    bidDisabledReason = 'Auction is paused by the host';
  } else if (lot?.phase === 'AI_RESOLVING') {
    bidDisabledReason = 'All players skipped — AI deciding...';
  } else if (!lot || lot.phase !== 'BIDDING') {
    bidDisabledReason = 'Waiting for next player lot';
  } else if (hasSkippedLot) {
    bidDisabledReason = 'You skipped this player';
  } else if (lot.highestBidderCode === myFranchise.code) {
    bidDisabledReason = 'You currently hold the highest bid';
  } else if (myFranchise.squad.length >= room.rules.maxSquadSize) {
    bidDisabledReason = `Squad full (${room.rules.maxSquadSize}/${room.rules.maxSquadSize})`;
  } else if (
    lot.player.isOverseas &&
    myFranchise.overseasCount >= room.rules.maxOverseas
  ) {
    bidDisabledReason = `Overseas cap reached (${room.rules.maxOverseas}/${room.rules.maxOverseas})`;
  } else if (lot.nextValidBidLakhs > myFranchise.remainingPurseLakhs) {
    bidDisabledReason = `Insufficient purse (${formatINR(myFranchise.remainingPurseLakhs)} left)`;
  } else if (lot.nextValidBidLakhs > myMaxSpendableLakhs) {
    bidDisabledReason = `Minimum squad reserve: keep ${formatINR(myReserveInfo.reserveLakhs)} for ${myReserveInfo.remainingMinSlotsAfterBuy} mandatory slot${myReserveInfo.remainingMinSlotsAfterBuy === 1 ? '' : 's'} (max bid ${formatINR(myMaxSpendableLakhs)})`;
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

  // Desktop keyboard shortcut "S" for Skip (ignored while typing or when a modal is open)
  useEffect(() => {
    if (!canSkip || inspectFranchise !== null) return;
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
  }, [canSkip, inspectFranchise, onSkipLot]);

  // Escape-to-close for the Franchise Squad Inspector modal
  useEffect(() => {
    if (!inspectFranchise) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInspectFranchise(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [inspectFranchise]);
  const franchises = Object.values(room.franchises);
  const inspected = inspectFranchise ? room.franchises[inspectFranchise] : null;

  const handlePause = async () => {
    setNavError(null);
    setHostBusy(true);
    try {
      await onTogglePause();
    } catch (err) {
      setNavError(err instanceof Error ? err.message : 'Unable to pause/resume.');
    } finally {
      setHostBusy(false);
    }
  };

  const handlePrev = async () => {
    setNavError(null);
    setHostBusy(true);
    try {
      await onPrevPlayer();
    } catch (err) {
      setNavError(err instanceof Error ? err.message : 'Unable to move to previous player.');
    } finally {
      setHostBusy(false);
    }
  };

  const handleNext = async () => {
    setNavError(null);
    setHostBusy(true);
    try {
      await onNextPlayer();
    } catch (err) {
      setNavError(err instanceof Error ? err.message : 'Unable to advance to next player.');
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
    } catch (err) {
      setNavError(err instanceof Error ? err.message : 'Unable to finish auction.');
    } finally {
      setHostBusy(false);
    }
  };

  if (room.status === 'COMPLETED') {
    const shareFranchise =
      myFranchise ||
      Object.values(room.franchises).find((f) => f.managedBy === 'HUMAN') ||
      Object.values(room.franchises)[0] ||
      null;

    return (
      <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-14 sm:py-16 text-center">
        <CheckCircle2 className="w-12 h-12 text-[#22C55E] mx-auto mb-4" />
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
          Auction Complete — Results Saved
        </h1>
        <p className="text-sm text-[#94A3B8] mt-3 max-w-lg mx-auto">
          {room.soldCount} players were sold and {room.unsoldCount} went unsold in {room.name}.
          Every franchise squad has been archived and is ready for CSV export.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3 sm:gap-4">
          {shareFranchise && (
            <ShareAuctionPanel
              franchise={shareFranchise}
              buttonLabel="Share my auction"
              buttonVariant="primary"
            />
          )}
          {room.completedAuctionId && (
            <button
              type="button"
              onClick={() => onOpenCompletedResults(room.completedAuctionId!)}
              className="px-6 py-3 text-sm font-semibold text-[#0A0F14] bg-[#D4AF37] hover:bg-[#EAB308] rounded-lg transition-colors cursor-pointer"
            >
              Open Full Results Dashboard
            </button>
          )}
          <button
            type="button"
            onClick={onLeaveRoom}
            className="px-6 py-3 text-sm font-semibold text-white bg-[#17222E] hover:bg-[#1F2E3D] border border-[#2B3B4E] rounded-lg transition-colors cursor-pointer"
          >
            Return to Homepage
          </button>
        </div>

        <SocialLinks
          variant="results"
          className="mt-8 pt-6 border-t border-[#1F2B38] flex flex-col items-center"
        />
      </div>
    );
  }

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Live Console Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#1F2B38]">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
            <span className="font-mono text-[#D4AF37]">Room {room.code}</span>
            <span aria-hidden="true">·</span>
            <span>{room.name}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#CBD5E1]">
              {room.dataMode === 'OFFICIAL' ? 'Official IPL 2027 Sequence' : 'Custom Simulator'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Lot {lot?.lotNumber ?? 0} of {lot?.totalLots ?? room.totalPoolCount}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums text-[#22C55E]">{room.soldCount} Sold</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{room.unsoldCount} Unsold</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{room.remainingPoolCount} Remaining</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              {wsConnected ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-[#22C55E]" />
                  <span className="text-[#22C55E]">Connected</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-[#F59E0B]" />
                  <span className="text-[#F59E0B]">Syncing</span>
                </>
              )}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AuctioneerVoiceControls voice={auctioneerVoice} />

          {isHost && (
            <>
              <button
                type="button"
                disabled={hostBusy || !room.canGoPrev}
                onClick={handlePrev}
                title="Step back to previous player (already-sold lots are locked)"
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-white bg-[#111922] hover:bg-[#17222E] disabled:opacity-40 border border-[#1F2B38] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-3.5 h-3.5 text-[#CBD5E1]" />
                <span>Prev</span>
              </button>

              <button
                type="button"
                disabled={hostBusy || !room.canGoNext}
                onClick={handleNext}
                title="Advance to next player in official sequence"
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-white bg-[#111922] hover:bg-[#17222E] disabled:opacity-40 border border-[#1F2B38] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5 text-[#CBD5E1]" />
              </button>

              <button
                type="button"
                disabled={hostBusy}
                onClick={handlePause}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#111922] hover:bg-[#17222E] border border-[#1F2B38] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {room.status === 'PAUSED' ? (
                  <>
                    <Play className="w-3.5 h-3.5 text-[#22C55E]" />
                    <span>Resume</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>Pause</span>
                  </>
                )}
              </button>

              {!confirmFinish ? (
                <button
                  type="button"
                  onClick={() => setConfirmFinish(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#D4AF37] bg-[#111922] hover:bg-[#17222E] border border-[#263445] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>End & Save</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-1.5 bg-[#DC2626]/15 border border-[#DC2626]/40 rounded-lg px-2.5 py-1.5">
                  <span className="text-xs text-white">Save & finish?</span>
                  <button
                    type="button"
                    disabled={hostBusy}
                    onClick={handleFinish}
                    className="px-2 py-1 text-xs font-semibold bg-[#DC2626] text-white rounded cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmFinish(false)}
                    className="px-2 py-1 text-xs text-[#CBD5E1] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </>
          )}

          <button
            type="button"
            onClick={onLeaveRoom}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#CBD5E1] bg-[#111922] hover:bg-[#17222E] border border-[#1F2B38] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Leave</span>
          </button>
        </div>
      </div>

      {navError && (
        <div className="text-xs text-[#F87171] bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-4 py-2.5">
          {navError}
        </div>
      )}

      {/* Main Live Auction Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Focal Anchor: Active Player Stage + Bid Console (8 cols) */}
        <div className="lg:col-span-8 bg-[#111922] border border-[#1F2B38] rounded-xl overflow-hidden flex flex-col justify-between">
          {lot ? (
            <>
              {/* Top Countdown Bar */}
              <div className="h-1.5 w-full bg-[#0A0F14] overflow-hidden">
                <div
                  className={`h-full transition-all duration-100 ${
                    lot.phase === 'SOLD_REVEAL'
                      ? 'bg-[#D4AF37]'
                      : lot.phase === 'UNSOLD_REVEAL'
                        ? 'bg-[#64748B]'
                        : remainingSec <= 3
                          ? 'bg-[#DC2626]'
                          : remainingSec <= 5
                            ? 'bg-[#D4AF37]'
                            : 'bg-[#16A34A]'
                  }`}
                  style={{
                    width:
                      lot.phase === 'BIDDING'
                        ? `${progressPct}%`
                        : '100%',
                  }}
                />
              </div>

              {/* Official Set & Sequence Banner */}
              <div className="px-6 py-3 bg-[#0D141C] border-b border-[#1F2B38] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-[#D4AF37] tabular-nums">
                    {lot.currentSetNumber !== null
                      ? `SET ${lot.currentSetNumber} · ${lot.currentSetCode}`
                      : lot.currentSetCode}
                  </span>
                  <span aria-hidden="true" className="text-[#475569]">·</span>
                  <span className="font-semibold text-white">{lot.currentCategoryName}</span>
                  <span aria-hidden="true" className="text-[#475569]">·</span>
                  <span className="text-[#94A3B8] tabular-nums">
                    Player {lot.currentSetIndex} of {lot.currentSetTotal} in {lot.currentSetCode}
                  </span>
                </div>
                <div className="flex items-center gap-2 font-mono text-[11px] text-[#94A3B8] tabular-nums">
                  <span>
                    Lot {lot.lotNumber}/{lot.totalLots}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#22C55E]">
                    {room.completedSets.length}/{room.allSetsSummary.length} sets done
                  </span>
                </div>
              </div>

              <div className="p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                {/* Player Broadcast Portrait */}
                <div className="md:col-span-4">
                  <div className="relative aspect-[3/4] rounded-xl overflow-hidden border border-[#263445] bg-[#0A0F14]">
                    <PlayerAvatar
                      key={lot.player.id}
                      name={lot.player.name}
                      imageUrl={lot.player.imageUrl}
                      role={lot.player.role}
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0A0F14] via-[#0A0F14]/85 to-transparent p-3.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#D4AF37] tabular-nums">
                        <span>
                          Sr. #{lot.player.serialNumber ?? lot.lotNumber}
                        </span>
                        <span>{lot.currentSetCode}</span>
                      </div>
                      <div className="font-mono text-xs text-white mt-0.5 tabular-nums">
                        Base: {formatINRDual(lot.player.basePriceLakhs)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Player Metadata & Live Bidding Readout */}
                <div className="md:col-span-8 flex flex-col justify-between space-y-5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
                      <span className="font-mono text-white tabular-nums">
                        #{lot.player.serialNumber ?? lot.lotNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#D4AF37] font-semibold">
                        {formatStandardCategory(lot.player.role, lot.player.officialSpecialism)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{lot.player.country}</span>
                      <span aria-hidden="true">·</span>
                      <span>{lot.player.isOverseas ? 'Overseas' : 'Indian'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#CBD5E1]">{lot.player.cappedStatus}</span>
                      {lot.player.previousFranchise && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>2026 Team: {lot.player.previousFranchise}</span>
                        </>
                      )}
                    </div>

                    <h1 className="font-display text-3xl sm:text-4xl font-bold text-white mt-1.5">
                      {lot.player.name}
                    </h1>

                    <div className="text-xs text-[#CBD5E1] mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>{formatCricketStyle(lot.player.battingStyle)}</span>
                      {formatCricketStyle(lot.player.bowlingStyle) !== 'Not Available in Source' && (
                        <>
                          <span aria-hidden="true" className="text-[#475569]">·</span>
                          <span>{formatCricketStyle(lot.player.bowlingStyle)}</span>
                        </>
                      )}
                      {lot.player.stateAssociation && (
                        <>
                          <span aria-hidden="true" className="text-[#475569]">·</span>
                          <span className="text-[#94A3B8]">{lot.player.stateAssociation}</span>
                        </>
                      )}
                      {lot.player.age && (
                        <>
                          <span aria-hidden="true" className="text-[#475569]">·</span>
                          <span className="text-[#94A3B8] tabular-nums">Age {lot.player.age}</span>
                        </>
                      )}
                    </div>

                    {/* Ratings strip */}
                    <div className="mt-4 flex items-center gap-6 text-xs">
                      <div>
                        <span className="text-[#94A3B8]">BAT </span>
                        <span className="font-mono font-bold text-white tabular-nums">
                          {lot.player.battingRating}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#94A3B8]">BOWL </span>
                        <span className="font-mono font-bold text-white tabular-nums">
                          {lot.player.bowlingRating}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#94A3B8]">FLD </span>
                        <span className="font-mono font-bold text-white tabular-nums">
                          {lot.player.fieldingRating}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#94A3B8]">OVR </span>
                        <span className="font-mono font-bold text-[#D4AF37] tabular-nums">
                          {lot.player.overallRating}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Current Bid + Authoritative Timer */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-5 border-t border-[#1F2B38]">
                    <div>
                      <div className="text-xs text-[#94A3B8]">
                        {lot.highestBidderCode ? 'Current Highest Bid' : 'Opening Reserve Price'}
                      </div>
                      <div className="font-mono text-3xl sm:text-4xl font-bold text-[#D4AF37] tabular-nums mt-1">
                        {formatINR(
                          lot.highestBidderCode
                            ? lot.currentBidLakhs
                            : lot.player.basePriceLakhs
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-[#94A3B8] tabular-nums mt-0.5">
                        Base: {formatINRDual(lot.player.basePriceLakhs)}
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
                            <span className="text-sm font-semibold text-white">
                              {lot.highestBidderName}
                            </span>
                          </>
                        ) : (
                          <span className="text-xs text-[#94A3B8]">
                            No bids placed yet — open at base price
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="sm:text-right flex flex-col sm:items-end justify-center">
                      {lot.phase === 'SOLD_REVEAL' ? (
                        <div>
                          <div className="font-display text-3xl font-bold text-[#22C55E] tracking-wide">
                            SOLD
                          </div>
                          <div className="text-xs text-[#CBD5E1] mt-1">
                            Awarded to {lot.highestBidderCode}
                          </div>
                        </div>
                      ) : lot.phase === 'UNSOLD_REVEAL' ? (
                        <div>
                          <div className="font-display text-3xl font-bold text-[#94A3B8] tracking-wide">
                            UNSOLD
                          </div>
                          <div className="text-xs text-[#94A3B8] mt-1">
                            Advancing in official sequence
                          </div>
                        </div>
                      ) : lot.phase === 'AI_RESOLVING' ? (
                        <div>
                          <div className="font-display text-2xl font-bold text-[#D4AF37] tracking-wide">
                            AI DECIDING
                          </div>
                          <div className="text-xs text-[#CBD5E1] mt-1">
                            All players skipped — AI deciding...
                          </div>
                        </div>
                      ) : room.status === 'PAUSED' ? (
                        <div>
                          <div className="font-display text-3xl font-bold text-[#D4AF37] tracking-wide">
                            PAUSED
                          </div>
                          <div className="text-xs text-[#94A3B8] mt-1">Clock frozen by host</div>
                        </div>
                      ) : (
                        <div>
                          <div className="text-xs text-[#94A3B8]">Gavel Countdown</div>
                          <div
                            className={`font-mono text-4xl font-bold tabular-nums mt-0.5 ${
                              remainingSec <= 3
                                ? 'text-[#EF4444]'
                                : remainingSec <= 5
                                  ? 'text-[#D4AF37]'
                                  : 'text-white'
                            }`}
                          >
                            {remainingSec.toFixed(1)}s
                          </div>
                          <div className="text-[11px] text-[#94A3B8] mt-0.5">
                            Resets to {room.rules.countdownSeconds}s on valid bid
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Next Player in Same Official Set Strip */}
              <div className="px-6 py-2.5 bg-[#0A0F14]/70 border-t border-[#1F2B38] flex flex-wrap items-center justify-between gap-2 text-xs">
                {lot.nextPlayerInSet ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2 text-[#CBD5E1]">
                      <span className="text-[#94A3B8]">
                        Next in {lot.currentSetCode}:
                      </span>
                      <span className="font-mono text-[#D4AF37] tabular-nums">
                        #{lot.nextPlayerInSet.serialNumber ?? '—'}
                      </span>
                      <span className="font-semibold text-white">
                        {lot.nextPlayerInSet.name}
                      </span>
                      <span aria-hidden="true" className="text-[#475569]">·</span>
                      <span className="text-[#94A3B8]">
                        {lot.nextPlayerInSet.country} ({lot.nextPlayerInSet.isOverseas ? 'OS' : 'IND'})
                      </span>
                    </div>
                    <span className="font-mono text-[#94A3B8] tabular-nums">
                      {formatINRDual(lot.nextPlayerInSet.basePriceLakhs)}
                    </span>
                  </>
                ) : (
                  <div className="text-[#94A3B8]">
                    Final player in{' '}
                    <span className="font-mono text-[#D4AF37]">{lot.currentSetCode}</span> —
                    auto-advances to the next official auction set
                  </div>
                )}
              </div>

              {/* Human Manager Bid Controls Footer */}
              <div className="px-6 py-4 bg-[#0D141C] border-t border-[#1F2B38]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    {myFranchise ? (
                      <div className="flex items-center gap-3">
                        <FranchiseCrest
                          code={myFranchise.code}
                          primaryColor={myFranchise.primaryColor}
                          secondaryColor={myFranchise.secondaryColor}
                          size="sm"
                        />
                        <div>
                          <div className="text-sm font-semibold text-white">
                            {myFranchise.name} ({myFranchise.code})
                          </div>
                          <div className="text-xs text-[#94A3B8] font-mono tabular-nums">
                            Purse: <span className="text-[#22C55E]">{formatINR(myFranchise.remainingPurseLakhs)}</span> · Squad {myFranchise.squad.length}/{room.rules.maxSquadSize} · OS {myFranchise.overseasCount}/{room.rules.maxOverseas}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-[#94A3B8]">Observing auction as spectator</div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={!canBid}
                      onClick={() => onPlaceBid(lot.nextValidBidLakhs)}
                      className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] disabled:bg-[#1F2B38] disabled:text-[#64748B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Gavel className="w-4 h-4" />
                      <span>
                        {lot.highestBidderCode
                          ? `Bid ${formatINR(lot.nextValidBidLakhs)}`
                          : `Open Bid ${formatINR(lot.player.basePriceLakhs)}`}
                      </span>
                    </button>

                    {canBid &&
                      myFranchise &&
                      lot.nextValidBidLakhs + 50 <= myMaxSpendableLakhs && (
                        <button
                          type="button"
                          onClick={() => onPlaceBid(lot.nextValidBidLakhs + 50)}
                          className="px-3.5 py-3 text-xs font-mono font-semibold text-[#D4AF37] bg-[#17222E] hover:bg-[#1F2E3D] border border-[#263445] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Jump {formatINR(lot.nextValidBidLakhs + 50)}
                        </button>
                      )}

                    {room.allowSkip && myFranchise && (
                      <button
                        type="button"
                        disabled={!canSkip}
                        onClick={onSkipLot}
                        title={
                          hasSkippedLot
                            ? 'You already skipped this player'
                            : lot.highestBidderCode === myFranchise.code
                              ? 'You currently hold the highest bid'
                              : 'Skip this player (Shortcut: S)'
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-3 text-xs font-semibold text-[#CBD5E1] bg-[#111922] hover:bg-[#17222E] hover:border-[#64748B] disabled:opacity-45 border border-[#263445] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <SkipForward className="w-4 h-4" />
                        <span>{hasSkippedLot ? 'Skipped' : 'Skip'}</span>
                        {!hasSkippedLot && (
                          <span className="hidden sm:inline font-mono text-[10px] text-[#64748B] ml-0.5">
                            (S)
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* Skip status indicator for multiplayer / solo rooms */}
                {room.allowSkip &&
                  (effectiveSkippedCodes.length > 0 || lot.phase === 'AI_RESOLVING') && (
                    <div className="mt-3 pt-2.5 border-t border-[#1F2B38] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[#94A3B8] tabular-nums">
                        {lot.phase === 'AI_RESOLVING'
                          ? 'All players skipped — AI deciding...'
                          : `${effectiveSkippedCodes.length} of ${humanManagers.length} player${humanManagers.length === 1 ? '' : 's'} skipped`}
                      </span>
                      {effectiveSkippedCodes.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {effectiveSkippedCodes.map((code) => (
                            <span
                              key={code}
                              className="inline-flex items-center gap-1 text-[11px] font-mono text-[#CBD5E1]"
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
                    className={`mt-2.5 text-xs ${
                      bidError
                        ? 'text-[#F87171]'
                        : hasSkippedLot
                          ? 'text-[#F59E0B] font-medium'
                          : 'text-[#94A3B8]'
                    }`}
                  >
                    {bidError || bidDisabledReason}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="p-12 text-center text-sm text-[#94A3B8]">
              Preparing next player lot...
            </div>
          )}
        </div>

        {/* Right Rail: Bid History, Up Next & Official Sets Progress (4 cols) */}
        <div className="lg:col-span-4 flex flex-col gap-5">
          {/* Live Lot Bid Feed */}
          <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-lg font-semibold text-white">Bid Activity</h2>
              <span className="text-xs text-[#94A3B8] tabular-nums">
                {room.bidHistory.filter((b) => b.entryType !== 'SKIP').length} total bids
              </span>
            </div>

            {room.lastEventMessage && (
              <div className="text-xs text-[#CBD5E1] pb-3 mb-3 border-b border-[#1F2B38]">
                {room.lastEventMessage}
              </div>
            )}

            <div className="overflow-y-auto max-h-[190px] divide-y divide-[#1F2B38]">
              {room.bidHistory.length === 0 ? (
                <p className="text-xs text-[#64748B] py-5 text-center">
                  Bids placed on players will appear here in real time.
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
                          <span className="font-mono font-bold text-[#94A3B8]">
                            {b.franchiseCode} skipped
                          </span>
                          <span className="text-[#64748B]"> · {b.playerName}</span>
                          <div className="text-[11px] text-[#64748B]">{b.placedBy}</div>
                        </div>
                        <span className="font-mono text-[11px] text-[#64748B] shrink-0">
                          Skipped
                        </span>
                      </>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-white">{b.franchiseCode}</span>
                          <span className="text-[#94A3B8]"> · {b.playerName}</span>
                          <div className="text-[11px] text-[#64748B]">
                            {b.placedBy} {b.isAi ? '(AI)' : '(Human)'}
                          </div>
                        </div>
                        <span className="font-mono font-semibold text-[#22C55E] tabular-nums shrink-0">
                          {formatINR(b.amountLakhs)}
                        </span>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Upcoming Pool Preview */}
          <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-lg font-semibold text-white">Up Next in Order</h2>
              <span className="text-xs text-[#94A3B8] tabular-nums">
                {room.remainingPoolCount} remaining
              </span>
            </div>
            <div className="divide-y divide-[#1F2B38]">
              {room.upcomingPlayers.slice(0, 4).map((p) => (
                <div key={p.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="text-white font-medium truncate">
                      {p.serialNumber ? (
                        <span className="font-mono text-[#D4AF37] mr-1.5 tabular-nums">
                          #{p.serialNumber}
                        </span>
                      ) : null}
                      {p.name}
                    </div>
                    <div className="text-[11px] text-[#94A3B8]">
                      {p.setCode ? `${p.setCode} · ` : ''}
                      {p.role} · {p.isOverseas ? 'OS' : 'IND'}
                    </div>
                  </div>
                  <span className="font-mono text-[#CBD5E1] tabular-nums shrink-0 text-[11px]">
                    {formatINR(p.basePriceLakhs)}
                  </span>
                </div>
              ))}
              {room.upcomingPlayers.length === 0 && (
                <p className="text-xs text-[#64748B] py-2">Final player in auction sequence</p>
              )}
            </div>
          </div>

          {/* Official Sets Progress */}
          <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-lg font-semibold text-white">Official Sets</h2>
              <span className="text-xs text-[#94A3B8] tabular-nums">
                {room.completedSets.length}/{room.allSetsSummary.length} completed
              </span>
            </div>
            <div className="overflow-y-auto max-h-[180px] divide-y divide-[#1F2B38] pr-1">
              {room.allSetsSummary.map((s) => (
                <div
                  key={`${s.setNumber}-${s.setCode}`}
                  className={`py-2 flex items-center justify-between gap-2 text-xs ${
                    s.status === 'ACTIVE' ? 'text-white' : 'text-[#94A3B8]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 truncate">
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          s.status === 'ACTIVE'
                            ? 'text-[#D4AF37]'
                            : s.status === 'COMPLETED'
                              ? 'text-[#22C55E]'
                              : 'text-[#CBD5E1]'
                        }`}
                      >
                        S{s.setNumber} · {s.setCode}
                      </span>
                      <span className="truncate">{s.categoryName}</span>
                    </div>
                    <div className="text-[11px] text-[#64748B] font-mono tabular-nums">
                      #{s.startSerial}–#{s.endSerial} · {s.totalPlayers} players
                      {s.soldCount + s.unsoldCount > 0
                        ? ` · ${s.soldCount}S/${s.unsoldCount}U`
                        : ''}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-medium shrink-0 ${
                      s.status === 'ACTIVE'
                        ? 'text-[#D4AF37]'
                        : s.status === 'COMPLETED'
                          ? 'text-[#22C55E]'
                          : 'text-[#64748B]'
                    }`}
                  >
                    {s.status === 'ACTIVE'
                      ? 'Active'
                      : s.status === 'COMPLETED'
                        ? 'Done'
                        : 'Upcoming'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* All 10 Franchise Purses & Squad Progress Board */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-2xl font-semibold text-white">
            Franchise Purses & Squads
          </h2>
          <span className="text-xs text-[#94A3B8]">Click any franchise to inspect full squad</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {franchises.map((f) => {
            const isLeading = lot?.highestBidderCode === f.code;
            const isMine = f.managerGuestId === guest.guestId;
            return (
              <button
                key={f.code}
                type="button"
                onClick={() => {
                  setInspectFranchise(f.code);
                  setInspectTab('ALL');
                }}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  isLeading
                    ? 'bg-[#D4AF37]/12 border-[#D4AF37]'
                    : isMine
                      ? 'bg-[#16A34A]/10 border-[#16A34A]/70'
                      : 'bg-[#111922] border-[#1F2B38] hover:border-[#334155]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FranchiseCrest
                      code={f.code}
                      primaryColor={f.primaryColor}
                      secondaryColor={f.secondaryColor}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-white truncate">{f.code}</div>
                      <div className="text-[11px] text-[#94A3B8] truncate">
                        {f.managedBy === 'HUMAN' ? f.managerName : 'AI Desk'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-sm font-bold text-[#22C55E] tabular-nums">
                      {formatINR(f.remainingPurseLakhs)}
                    </div>
                    {isLeading && (
                      <div className="text-[10px] font-semibold text-[#D4AF37]">Leading Bid</div>
                    )}
                  </div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-[#1F2B38] space-y-1 text-[11px] font-mono tabular-nums">
                  <div className="flex items-center justify-between text-[#94A3B8]">
                    <span>
                      Squad {f.squad.length}/{room.rules.maxSquadSize}
                    </span>
                    <span>
                      OS {f.overseasCount}/{room.rules.maxOverseas}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[#CBD5E1]">
                    <span>{Math.max(0, room.rules.maxSquadSize - f.squad.length)} slots left</span>
                    <span className="text-[#D4AF37]">
                      {Math.max(0, room.rules.maxOverseas - f.overseasCount)} OS left
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Franchise Squad Inspector Modal */}
      {inspected && (() => {
        const retainedList = inspected.squad.filter((s) => s.acquiredVia === 'RETAINED');
        const auctionList = inspected.squad.filter((s) => s.acquiredVia === 'AUCTION');
        const visibleSquad =
          inspectTab === 'RETAINED'
            ? retainedList
            : inspectTab === 'AUCTION'
              ? auctionList
              : inspected.squad;
        const batters = inspected.squad.filter((s) => s.role === 'Batter').length;
        const bowlers = inspected.squad.filter((s) => s.role === 'Bowler').length;
        const allRounders = inspected.squad.filter((s) => s.role === 'All-rounder').length;
        const wicketkeepers = inspected.squad.filter((s) => s.role === 'Wicketkeeper-batter').length;
        const indianCount = inspected.squad.length - inspected.overseasCount;
        const slotsLeft = Math.max(0, room.rules.maxSquadSize - inspected.squad.length);
        const overseasSlotsLeft = Math.max(0, room.rules.maxOverseas - inspected.overseasCount);

        return (
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setInspectFranchise(null)}
          >
            <div
              className="bg-[#111922] border border-[#263445] rounded-xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-5 border-b border-[#1F2B38] flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <FranchiseCrest
                    code={inspected.code}
                    primaryColor={inspected.primaryColor}
                    secondaryColor={inspected.secondaryColor}
                    size="md"
                  />
                  <div>
                    <h3 className="font-display text-2xl font-bold text-white">
                      {inspected.name}
                    </h3>
                    <div className="text-xs text-[#94A3B8] font-mono tabular-nums mt-0.5">
                      Purse Left:{' '}
                      <span className="text-[#22C55E]">
                        {formatINR(inspected.remainingPurseLakhs)}
                      </span>{' '}
                      · Auction Spend: {formatINR(inspected.totalSpentLakhs)} · Squad:{' '}
                      {inspected.squad.length}/{room.rules.maxSquadSize} ({slotsLeft} open) · OS:{' '}
                      {inspected.overseasCount}/{room.rules.maxOverseas} ({overseasSlotsLeft} open)
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const code = inspected.code;
                      setInspectFranchise(null);
                      onOpenFranchiseDashboard(code);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0A0F14] bg-[#D4AF37] hover:bg-[#EAB308] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Full Squad Dashboard</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectFranchise(null)}
                    aria-label="Close squad inspector"
                    className="p-1.5 text-[#94A3B8] hover:text-white cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Role & Slot Composition Strip + Tabs */}
              <div className="px-5 py-3 bg-[#0D141C] border-b border-[#1F2B38] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-[#CBD5E1]">
                  <span>IND {indianCount}</span>
                  <span>OS {inspected.overseasCount}</span>
                  <span className="text-[#475569]">|</span>
                  <span>BAT {batters}</span>
                  <span>BOWL {bowlers}</span>
                  <span>AR {allRounders}</span>
                  <span>WK {wicketkeepers}</span>
                  <span className="text-[#475569]">|</span>
                  <span className="text-[#D4AF37]">{slotsLeft} slots left</span>
                </div>

                <div className="flex items-center gap-1 p-0.5 bg-[#111922] border border-[#1F2B38] rounded-lg">
                  {(
                    [
                      { id: 'ALL', label: `All (${inspected.squad.length})` },
                      { id: 'RETAINED', label: `Retained (${retainedList.length})` },
                      { id: 'AUCTION', label: `Auction Buys (${auctionList.length})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setInspectTab(t.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        inspectTab === t.id
                          ? 'bg-[#16A34A] text-white'
                          : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-y-auto p-5">
                {visibleSquad.length === 0 ? (
                  <p className="text-sm text-[#94A3B8] text-center py-8">
                    {inspectTab === 'AUCTION'
                      ? 'No auction purchases yet for this franchise.'
                      : 'No players in this view.'}
                  </p>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#1F2B38] text-[#94A3B8]">
                        <th className="py-2 pr-3">Player</th>
                        <th className="py-2 px-3">Category & Style</th>
                        <th className="py-2 px-3">Origin</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 pl-3 text-right">Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F2B38]">
                      {visibleSquad.map((s) => (
                        <tr key={s.playerId}>
                          <td className="py-2.5 pr-3 font-medium text-white">{s.playerName}</td>
                          <td className="py-2.5 px-3">
                            <div className="text-[#CBD5E1] font-medium">
                              {formatStandardCategory(s.role, s.officialSpecialism)}
                            </div>
                            <div className="text-[11px] text-[#94A3B8]">
                              {formatCricketStyle(s.battingStyle)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-[#94A3B8]">
                            {s.country} {s.isOverseas ? '(OS)' : '(IND)'}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={
                                s.acquiredVia === 'RETAINED'
                                  ? 'text-[#D4AF37]'
                                  : 'text-[#22C55E] font-medium'
                              }
                            >
                              {s.acquiredVia === 'RETAINED' ? 'Retained' : 'Auction Buy'}
                            </span>
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                            {s.purchasePriceLakhs !== null && s.purchasePriceLakhs > 0 ? (
                              <span className="text-[#22C55E]">
                                {formatINR(s.purchasePriceLakhs)}
                              </span>
                            ) : (
                              <span className="text-[#94A3B8] font-sans font-normal">
                                Not Disclosed
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
