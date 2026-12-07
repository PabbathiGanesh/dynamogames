import { useMemo, useState } from 'react';
import { ArrowLeft, Radio, ShieldCheck, Users } from 'lucide-react';
import {
  AuctionRules,
  DataMode,
  formatCricketStyle,
  formatINR,
  formatStandardCategory,
  Franchise,
  FranchiseCode,
  FranchiseSquadSummary,
  Player,
  RoomState,
  SquadPlayerEntry,
} from '../shared/types.ts';
import { FranchiseCrest } from './FranchiseCrest.tsx';
import { PlayerProfileModal } from './PlayerProfileModal.tsx';

interface FranchiseSquadViewProps {
  selectedCode: FranchiseCode;
  squads: FranchiseSquadSummary[];
  franchises: Franchise[];
  players: Player[];
  rules: AuctionRules;
  room: RoomState | null;
  dataMode: DataMode;
  onChangeDataMode: (mode: DataMode) => void;
  onSelectFranchise: (code: FranchiseCode) => void;
  onBack: () => void;
  onReturnToRoom?: () => void;
}

type SquadTab = 'ALL' | 'RETAINED' | 'AUCTION';

function buildLiveSummaryFromRoom(
  code: FranchiseCode,
  room: RoomState,
  dbFranchise: Franchise | undefined
): FranchiseSquadSummary | null {
  const rf = room.franchises[code];
  if (!rf) return null;

  let battersCount = 0;
  let bowlersCount = 0;
  let allRoundersCount = 0;
  let wicketkeepersCount = 0;
  let indianCount = 0;
  let overseasCount = 0;
  let retainedCount = 0;
  let auctionPurchasedCount = 0;
  let disclosedRetentionSum = 0;
  let hasDisclosedRetention = false;
  let auctionSpentLakhs = 0;

  for (const s of rf.squad) {
    if (s.isOverseas) overseasCount += 1;
    else indianCount += 1;

    const cat = formatStandardCategory(s.role, s.officialSpecialism);
    if (cat === 'BATTER') battersCount += 1;
    else if (cat === 'BOWLER') bowlersCount += 1;
    else if (cat === 'ALL-ROUNDER') allRoundersCount += 1;
    else if (cat === 'WICKETKEEPER') wicketkeepersCount += 1;

    if (s.acquiredVia === 'RETAINED') {
      retainedCount += 1;
      if (s.purchasePriceLakhs !== null && s.purchasePriceLakhs > 0) {
        hasDisclosedRetention = true;
        disclosedRetentionSum += s.purchasePriceLakhs;
      }
    } else {
      auctionPurchasedCount += 1;
      auctionSpentLakhs += s.purchasePriceLakhs ?? 0;
    }
  }

  return {
    code: rf.code,
    name: rf.name,
    shortName: rf.shortName,
    city: dbFranchise?.city || '',
    primaryColor: rf.primaryColor,
    secondaryColor: rf.secondaryColor,
    notes: dbFranchise?.notes || '',
    dataMode: room.dataMode,
    startingPurseLakhs: rf.initialPurseLakhs,
    officialPurseLakhs: dbFranchise?.officialPurseLakhs ?? rf.initialPurseLakhs,
    customPurseLakhs: dbFranchise?.initialPurseLakhs ?? rf.initialPurseLakhs,
    retainedSpentLakhs: hasDisclosedRetention ? disclosedRetentionSum : null,
    auctionSpentLakhs,
    totalSpentLakhs: rf.totalSpentLakhs,
    remainingPurseLakhs: rf.remainingPurseLakhs,
    totalSquadSize: rf.squad.length,
    retainedCount,
    auctionPurchasedCount,
    indianCount,
    overseasCount,
    battersCount,
    bowlersCount,
    allRoundersCount,
    wicketkeepersCount,
    availableSquadSlots: Math.max(0, room.rules.maxSquadSize - rf.squad.length),
    availableOverseasSlots: Math.max(0, room.rules.maxOverseas - overseasCount),
    maxSquadSize: room.rules.maxSquadSize,
    maxOverseas: room.rules.maxOverseas,
    players: rf.squad,
  };
}

export function FranchiseSquadView({
  selectedCode,
  squads,
  franchises,
  players,
  rules,
  room,
  dataMode,
  onChangeDataMode,
  onSelectFranchise,
  onBack,
  onReturnToRoom,
}: FranchiseSquadViewProps) {
  const [tab, setTab] = useState<SquadTab>('ALL');
  const [selectedEntry, setSelectedEntry] = useState<SquadPlayerEntry | null>(null);

  const playerById = useMemo(() => {
    const map = new Map<string, Player>();
    for (const p of players) map.set(p.id, p);
    return map;
  }, [players]);

  const franchiseByCode = useMemo(() => {
    const map = new Map<FranchiseCode, Franchise>();
    for (const f of franchises) map.set(f.code, f);
    return map;
  }, [franchises]);

  // If user is in an active auction room, automatically reflect live auction purchases!
  const isLiveRoomSync = Boolean(room && room.status !== 'LOBBY');

  const allSummaries = useMemo(() => {
    if (isLiveRoomSync && room) {
      return franchises
        .map((f) => buildLiveSummaryFromRoom(f.code, room, f))
        .filter((s): s is FranchiseSquadSummary => s !== null);
    }
    return squads;
  }, [isLiveRoomSync, room, franchises, squads]);

  const activeSummary = useMemo(() => {
    const found = allSummaries.find((s) => s.code === selectedCode);
    if (found) return found;
    return allSummaries[0] || null;
  }, [allSummaries, selectedCode]);

  const visiblePlayers = useMemo(() => {
    if (!activeSummary) return [];
    if (tab === 'RETAINED') {
      return activeSummary.players.filter((p) => p.acquiredVia === 'RETAINED');
    }
    if (tab === 'AUCTION') {
      return activeSummary.players.filter((p) => p.acquiredVia === 'AUCTION');
    }
    return activeSummary.players;
  }, [activeSummary, tab]);

  if (!activeSummary) {
    return (
      <div className="max-w-[1280px] mx-auto px-6 py-16 text-center text-[#94A3B8]">
        Loading franchise squads...
      </div>
    );
  }

  const squadFillPct = Math.min(
    100,
    Math.round((activeSummary.totalSquadSize / activeSummary.maxSquadSize) * 100)
  );
  const overseasFillPct = Math.min(
    100,
    Math.round((activeSummary.overseasCount / activeSummary.maxOverseas) * 100)
  );
  const purseRemainingPct =
    activeSummary.startingPurseLakhs > 0
      ? Math.min(
          100,
          Math.round((activeSummary.remainingPurseLakhs / activeSummary.startingPurseLakhs) * 100)
        )
      : 0;

  const modalBasePlayer = selectedEntry ? playerById.get(selectedEntry.playerId) || null : null;

  return (
    <div className="max-w-[1320px] mx-auto px-6 py-8 space-y-6">
      {/* Top Action & Mode Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#94A3B8] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </button>
          <span className="text-[#263445]" aria-hidden="true">|</span>
          <span className="text-xs text-[#94A3B8]">
            IPL 2027 Franchise Squad &amp; Purse Dashboard
          </span>
        </div>

        <div className="flex items-center gap-3">
          {isLiveRoomSync && room ? (
            <div className="flex items-center gap-3 bg-[#111922] border border-[#16A34A]/50 rounded-lg px-3.5 py-2">
              <Radio className="w-4 h-4 text-[#22C55E] shrink-0" />
              <span className="text-xs text-white font-medium">
                Live Sync: Room <span className="font-mono text-[#D4AF37]">{room.code}</span> (
                {room.soldCount} sold)
              </span>
              {onReturnToRoom && (
                <button
                  type="button"
                  onClick={onReturnToRoom}
                  className="text-xs font-semibold text-[#22C55E] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  Return to Auction →
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1 p-1 bg-[#111922] border border-[#1F2B38] rounded-lg">
              <button
                type="button"
                onClick={() => onChangeDataMode('OFFICIAL')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  dataMode === 'OFFICIAL'
                    ? 'bg-[#D4AF37] text-[#0A0F14] font-semibold'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                Official Data Purses
              </button>
              <button
                type="button"
                onClick={() => onChangeDataMode('CUSTOM_SIMULATOR')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  dataMode === 'CUSTOM_SIMULATOR'
                    ? 'bg-[#16A34A] text-white font-semibold'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                Custom Simulator Purses
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 10-Franchise Quick Switcher */}
      <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-2 overflow-x-auto">
        <div className="flex items-center gap-1.5 min-w-max">
          {allSummaries.map((f) => {
            const isSelected = f.code === activeSummary.code;
            return (
              <button
                key={f.code}
                type="button"
                onClick={() => {
                  onSelectFranchise(f.code);
                  setTab('ALL');
                }}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-left transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                  isSelected
                    ? 'bg-[#17222E] border-[#D4AF37] text-white'
                    : 'bg-transparent border-transparent text-[#94A3B8] hover:bg-[#0A0F14] hover:text-white'
                }`}
              >
                <FranchiseCrest
                  code={f.code}
                  primaryColor={f.primaryColor}
                  secondaryColor={f.secondaryColor}
                  size="sm"
                />
                <div>
                  <div className="text-xs font-semibold leading-none">{f.code}</div>
                  <div className="font-mono text-[11px] text-[#22C55E] tabular-nums mt-1">
                    {formatINR(f.remainingPurseLakhs)} · {f.totalSquadSize}/{f.maxSquadSize}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Franchise Hero Header + 15-Metric Dashboard */}
      <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-6 border-b border-[#1F2B38]">
          <div className="flex items-center gap-4">
            <FranchiseCrest
              code={activeSummary.code}
              primaryColor={activeSummary.primaryColor}
              secondaryColor={activeSummary.secondaryColor}
              size="lg"
            />
            <div>
              <div className="text-xs font-medium text-[#D4AF37]">
                {activeSummary.city} ·{' '}
                {activeSummary.dataMode === 'OFFICIAL'
                  ? 'Official IPL 2027 Purse Mode'
                  : 'Custom Simulator Purse Mode'}
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight mt-0.5">
                {activeSummary.name}
              </h1>
              {activeSummary.notes && (
                <p className="text-xs text-[#94A3B8] mt-1 max-w-2xl">{activeSummary.notes}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 shrink-0">
            <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg px-4 py-3">
              <div className="text-[11px] text-[#94A3B8]">Remaining Purse</div>
              <div className="font-mono text-2xl font-bold text-[#22C55E] tabular-nums mt-0.5">
                {formatINR(activeSummary.remainingPurseLakhs)}
              </div>
              <div className="w-full h-1.5 bg-[#1F2B38] rounded-full mt-2 overflow-hidden">
                <div
                  className="h-full bg-[#22C55E]"
                  style={{ width: `${purseRemainingPct}%` }}
                />
              </div>
            </div>

            <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg px-4 py-3">
              <div className="text-[11px] text-[#94A3B8]">Total Squad Size</div>
              <div className="font-mono text-2xl font-bold text-white tabular-nums mt-0.5">
                {activeSummary.totalSquadSize}{' '}
                <span className="text-sm font-normal text-[#64748B]">
                  / {activeSummary.maxSquadSize}
                </span>
              </div>
              <div className="w-full h-1.5 bg-[#1F2B38] rounded-full mt-2 overflow-hidden">
                <div className="h-full bg-[#38BDF8]" style={{ width: `${squadFillPct}%` }} />
              </div>
            </div>

            <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg px-4 py-3 col-span-2 sm:col-span-1">
              <div className="text-[11px] text-[#94A3B8]">Overseas Slots Used</div>
              <div className="font-mono text-2xl font-bold text-[#D4AF37] tabular-nums mt-0.5">
                {activeSummary.overseasCount}{' '}
                <span className="text-sm font-normal text-[#64748B]">
                  / {activeSummary.maxOverseas}
                </span>
              </div>
              <div className="w-full h-1.5 bg-[#1F2B38] rounded-full mt-2 overflow-hidden">
                <div
                  className="h-full bg-[#D4AF37]"
                  style={{ width: `${overseasFillPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Complete 15-Metric Breakdown Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Purse & Slot Accounting */}
          <div className="lg:col-span-7 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Purse &amp; Slot Breakdown
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg p-3">
                <div className="text-[11px] text-[#64748B]">Starting Purse</div>
                <div className="font-mono text-base font-bold text-white tabular-nums mt-1">
                  {formatINR(activeSummary.startingPurseLakhs)}
                </div>
              </div>
              <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg p-3">
                <div className="text-[11px] text-[#64748B]">Retained Spending</div>
                <div className="font-mono text-sm font-semibold text-[#94A3B8] tabular-nums mt-1">
                  {activeSummary.retainedSpentLakhs !== null
                    ? formatINR(activeSummary.retainedSpentLakhs)
                    : 'Not Disclosed'}
                </div>
              </div>
              <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg p-3">
                <div className="text-[11px] text-[#64748B]">Auction Spending</div>
                <div className="font-mono text-base font-bold text-[#D4AF37] tabular-nums mt-1">
                  {activeSummary.auctionSpentLakhs > 0
                    ? formatINR(activeSummary.auctionSpentLakhs)
                    : '₹0 L'}
                </div>
              </div>
              <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg p-3">
                <div className="text-[11px] text-[#64748B]">Total Auction Spend</div>
                <div className="font-mono text-base font-bold text-white tabular-nums mt-1">
                  {activeSummary.totalSpentLakhs > 0
                    ? formatINR(activeSummary.totalSpentLakhs)
                    : '₹0 L'}
                </div>
              </div>
              <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg p-3">
                <div className="text-[11px] text-[#64748B]">Available Squad Slots</div>
                <div className="font-mono text-base font-bold text-[#38BDF8] tabular-nums mt-1">
                  {activeSummary.availableSquadSlots}{' '}
                  <span className="text-xs font-normal text-[#64748B]">
                    (min {rules.minSquadSize})
                  </span>
                </div>
              </div>
              <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg p-3">
                <div className="text-[11px] text-[#64748B]">Available Overseas Slots</div>
                <div className="font-mono text-base font-bold text-[#D4AF37] tabular-nums mt-1">
                  {activeSummary.availableOverseasSlots}
                </div>
              </div>
            </div>
          </div>

          {/* Squad Composition & Role Counts */}
          <div className="lg:col-span-5 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Squad Composition
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-3">
              <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg p-3 flex items-center justify-between">
                <span className="text-xs text-[#94A3B8]">Retained / Auction</span>
                <span className="font-mono text-sm font-bold text-white tabular-nums">
                  {activeSummary.retainedCount} / {activeSummary.auctionPurchasedCount}
                </span>
              </div>
              <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg p-3 flex items-center justify-between">
                <span className="text-xs text-[#94A3B8]">Indian / Overseas</span>
                <span className="font-mono text-sm font-bold text-white tabular-nums">
                  {activeSummary.indianCount} /{' '}
                  <span className="text-[#D4AF37]">{activeSummary.overseasCount}</span>
                </span>
              </div>
              <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg p-3 flex items-center justify-between">
                <span className="text-xs text-[#94A3B8]">Batters</span>
                <span className="font-mono text-sm font-bold text-white tabular-nums">
                  {activeSummary.battersCount}
                </span>
              </div>
              <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg p-3 flex items-center justify-between">
                <span className="text-xs text-[#94A3B8]">Bowlers</span>
                <span className="font-mono text-sm font-bold text-white tabular-nums">
                  {activeSummary.bowlersCount}
                </span>
              </div>
              <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg p-3 flex items-center justify-between">
                <span className="text-xs text-[#94A3B8]">All-Rounders</span>
                <span className="font-mono text-sm font-bold text-white tabular-nums">
                  {activeSummary.allRoundersCount}
                </span>
              </div>
              <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg p-3 flex items-center justify-between">
                <span className="text-xs text-[#94A3B8]">Wicketkeepers</span>
                <span className="font-mono text-sm font-bold text-white tabular-nums">
                  {activeSummary.wicketkeepersCount}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Squad Roster Tabs & Table */}
      <div className="bg-[#111922] border border-[#1F2B38] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1F2B38] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-[#0A0F14] border border-[#1F2B38] rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setTab('ALL')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'ALL'
                  ? 'bg-[#16A34A] text-white font-semibold'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              All Players ({activeSummary.totalSquadSize})
            </button>
            <button
              type="button"
              onClick={() => setTab('RETAINED')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'RETAINED'
                  ? 'bg-[#16A34A] text-white font-semibold'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              Retained Players ({activeSummary.retainedCount})
            </button>
            <button
              type="button"
              onClick={() => setTab('AUCTION')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'AUCTION'
                  ? 'bg-[#16A34A] text-white font-semibold'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              Auction Purchases ({activeSummary.auctionPurchasedCount})
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
            <ShieldCheck className="w-4 h-4 text-[#22C55E] shrink-0" />
            <span>Click any player row to inspect their complete cricket profile</span>
          </div>
        </div>

        {visiblePlayers.length === 0 ? (
          <div className="p-12 text-center">
            <Users className="w-8 h-8 text-[#64748B] mx-auto mb-3" />
            <p className="text-sm font-medium text-white">
              {tab === 'AUCTION'
                ? `No auction purchases yet for ${activeSummary.name}`
                : 'No players in this tab'}
            </p>
            <p className="text-xs text-[#94A3B8] mt-1.5 max-w-md mx-auto">
              {tab === 'AUCTION'
                ? 'Start or join a live auction room. Players won by this franchise during bidding appear here automatically and deduct from the remaining purse.'
                : 'Try switching tabs above to view other squad members.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1F2B38] bg-[#0E151D] text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  <th className="py-3 px-4">Player</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Nationality</th>
                  <th className="py-3 px-4">Batting Hand</th>
                  <th className="py-3 px-4">Bowling Style</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Price</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2B38] text-sm">
                {visiblePlayers.map((entry) => {
                  const category = formatStandardCategory(entry.role, entry.officialSpecialism);
                  const batting = formatCricketStyle(entry.battingStyle);
                  const bowling = formatCricketStyle(entry.bowlingStyle);
                  const isAuction = entry.acquiredVia === 'AUCTION';

                  return (
                    <tr
                      key={entry.playerId}
                      onClick={() => setSelectedEntry(entry)}
                      className="hover:bg-[#17222E] transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={entry.imageUrl}
                            alt={entry.playerName}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 rounded-lg object-cover bg-[#0A0F14] border border-[#1F2B38] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-white truncate">
                              {entry.playerName}
                            </div>
                            <div className="text-xs text-[#64748B]">
                              {entry.cappedStatus && entry.cappedStatus !== 'Not Specified'
                                ? entry.cappedStatus
                                : 'Profile Verified'}
                              {entry.tradedPlayer ? ' · Traded In' : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-xs font-semibold text-[#D4AF37] whitespace-nowrap">
                          {category}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#CBD5E1] whitespace-nowrap">
                        {entry.country}{' '}
                        <span className={entry.isOverseas ? 'text-[#D4AF37]' : 'text-[#64748B]'}>
                          · {entry.isOverseas ? 'Overseas' : 'Indian'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#CBD5E1] whitespace-nowrap">
                        {batting}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#94A3B8] whitespace-nowrap">
                        {bowling}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                        {isAuction ? (
                          <span className="text-[#22C55E]">AUCTION BUY</span>
                        ) : entry.tradedPlayer ? (
                          <span className="text-[#38BDF8]">RETAINED · TRADED</span>
                        ) : (
                          <span className="text-[#38BDF8]">RETAINED</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs whitespace-nowrap tabular-nums">
                        {isAuction && entry.purchasePriceLakhs ? (
                          <span className="text-[#22C55E] font-bold">
                            {formatINR(entry.purchasePriceLakhs)}
                          </span>
                        ) : entry.purchasePriceLakhs && entry.purchasePriceLakhs > 0 ? (
                          <span className="text-white font-semibold">
                            {formatINR(entry.purchasePriceLakhs)}
                          </span>
                        ) : (
                          <span className="text-[#64748B]">Not Disclosed</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Player Profile Modal */}
      {selectedEntry && (
        <PlayerProfileModal
          player={modalBasePlayer}
          squadEntry={selectedEntry}
          franchiseCode={activeSummary.code}
          liveStatus={
            selectedEntry.acquiredVia === 'AUCTION'
              ? {
                  status: 'SOLD',
                  franchiseCode: activeSummary.code,
                  soldPriceLakhs: selectedEntry.purchasePriceLakhs ?? undefined,
                }
              : null
          }
          onClose={() => setSelectedEntry(null)}
        />
      )}
    </div>
  );
}
