import { useMemo, useState } from 'react';
import { ArrowLeft, Radio, Users } from 'lucide-react';
import {
  AuctionRules,
  DataMode,
  formatCricketStyle,
  formatINR,
  formatStandardCategory,
  Franchise,
  FranchiseCode,
  FranchiseSquadSummary,
  getEffectiveSquadCounts,
  Player,
  RoomState,
  SquadPlayerEntry,
} from '../shared/types.ts';
import { FranchiseCrest } from './FranchiseCrest.tsx';
import { PlayerAvatar } from './PlayerAvatar.tsx';
import { PlayerProfileModal } from './PlayerProfileModal.tsx';
import { Button, EmptyState, Skeleton, Tabs } from './ui/index.ts';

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

  const counts = getEffectiveSquadCounts(rf, room.rules);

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
    totalSquadSize: counts.effectiveSquadSize,
    retainedCount,
    auctionPurchasedCount,
    indianCount,
    overseasCount: counts.effectiveOverseasCount,
    battersCount,
    bowlersCount,
    allRoundersCount,
    wicketkeepersCount,
    availableSquadSlots: counts.openSquadSlots,
    availableOverseasSlots: counts.openOverseasSlots,
    maxSquadSize: room.rules.maxSquadSize,
    maxOverseas: room.rules.maxOverseas,
    heldSlots: counts.heldSlots,
    heldSquadSlots: counts.heldSquadSlots,
    heldOverseasSlots: counts.heldOverseasSlots,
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

  // If user is in an active auction room, automatically reflect live auction purchases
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
      <div
        className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6"
        aria-busy="true"
        aria-label="Loading franchise squads"
      >
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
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
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Top Action & Mode Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Home</span>
          </Button>
          <span className="text-[#314258]" aria-hidden="true">
            /
          </span>
          <span className="text-xs font-medium text-[#A3B2C6]">Franchises &amp; squads</span>
        </div>

        <div className="flex items-center gap-3">
          {isLiveRoomSync && room ? (
            <div className="flex flex-wrap items-center gap-3 bg-[#121923] border border-[#15803D]/50 rounded-[10px] px-3.5 py-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4ADE80]">
                <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Live sync</span>
              </span>
              <span className="text-xs text-[#A3B2C6] tabular-nums">
                Room <span className="font-mono text-[#F3F6FA]">{room.code}</span> ·{' '}
                {room.soldCount} sold
              </span>
              {onReturnToRoom && (
                <button
                  type="button"
                  onClick={onReturnToRoom}
                  className="text-xs font-semibold text-[#4ADE80] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Back to auction
                </button>
              )}
            </div>
          ) : (
            <Tabs
              ariaLabel="Purse dataset mode"
              value={dataMode}
              onChange={onChangeDataMode}
              options={[
                { value: 'OFFICIAL', label: 'Official purses' },
                { value: 'CUSTOM_SIMULATOR', label: 'Custom purses' },
              ]}
            />
          )}
        </div>
      </div>

      {/* 10-Franchise Quick Switcher */}
      <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-2 overflow-x-auto">
        <div className="flex items-center gap-1.5 min-w-max" role="tablist" aria-label="Select franchise">
          {allSummaries.map((f) => {
            const isSelected = f.code === activeSummary.code;
            return (
              <button
                key={f.code}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  onSelectFranchise(f.code);
                  setTab('ALL');
                }}
                className={`min-h-[48px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-left transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                  isSelected
                    ? 'bg-[#182230] border-[#314258] text-[#F3F6FA]'
                    : 'bg-transparent border-transparent text-[#A3B2C6] hover:bg-[#0E141D] hover:text-[#F3F6FA]'
                }`}
              >
                <FranchiseCrest
                  code={f.code}
                  primaryColor={f.primaryColor}
                  secondaryColor={f.secondaryColor}
                  size="sm"
                />
                <div>
                  <div className="text-xs font-semibold leading-none text-[#F3F6FA]">{f.code}</div>
                  <div className="font-mono text-[11px] text-[#8899AE] tabular-nums mt-1">
                    {formatINR(f.remainingPurseLakhs)} · {f.totalSquadSize}/{f.maxSquadSize}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Franchise Overview Surface (single elevation, zero nested cards) */}
      <section className="bg-[#121923] border border-[#222E3E] rounded-xl overflow-hidden">
        {/* Top Banner: Identity + 3 Primary Metrics */}
        <div className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6 border-b border-[#222E3E]">
          <div className="flex items-center gap-4 min-w-0">
            <FranchiseCrest
              code={activeSummary.code}
              primaryColor={activeSummary.primaryColor}
              secondaryColor={activeSummary.secondaryColor}
              size="lg"
            />
            <div className="min-w-0">
              <div className="text-xs text-[#8899AE]">
                {activeSummary.city} ·{' '}
                {activeSummary.dataMode === 'OFFICIAL' ? 'Official IPL 2027 purse' : 'Custom purse'}
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F3F6FA] tracking-tight leading-tight mt-0.5 truncate">
                {activeSummary.name}
              </h1>
              {activeSummary.notes && (
                <p className="text-xs text-[#A3B2C6] mt-1 max-w-2xl leading-relaxed">
                  {activeSummary.notes}
                </p>
              )}
            </div>
          </div>

          {/* 3 Key Figures divided by hairlines, not nested boxes */}
          <div className="grid grid-cols-3 gap-4 sm:gap-6 lg:border-l lg:border-[#222E3E] lg:pl-6 shrink-0">
            <div className="min-w-0">
              <div className="text-[11px] text-[#8899AE]">Purse left</div>
              <div className="font-mono text-lg sm:text-2xl font-bold text-[#F3F6FA] tabular-nums mt-0.5">
                {formatINR(activeSummary.remainingPurseLakhs)}
              </div>
              <div className="w-full h-1 bg-[#222E3E] rounded-full mt-2 overflow-hidden">
                <div
                  className="h-full bg-[#15803D]"
                  style={{ width: `${purseRemainingPct}%` }}
                />
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-[#8899AE]">Squad size</div>
              <div className="font-mono text-lg sm:text-2xl font-bold text-[#F3F6FA] tabular-nums mt-0.5">
                {activeSummary.totalSquadSize}
                <span className="text-xs sm:text-sm font-normal text-[#8899AE]">
                  /{activeSummary.maxSquadSize}
                </span>
              </div>
              <div className="w-full h-1 bg-[#222E3E] rounded-full mt-2 overflow-hidden">
                <div className="h-full bg-[#A3B2C6]" style={{ width: `${squadFillPct}%` }} />
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-[#8899AE]">Overseas slots</div>
              <div className="font-mono text-lg sm:text-2xl font-bold text-[#F3F6FA] tabular-nums mt-0.5">
                {activeSummary.overseasCount}
                <span className="text-xs sm:text-sm font-normal text-[#8899AE]">
                  /{activeSummary.maxOverseas}
                </span>
              </div>
              <div className="w-full h-1 bg-[#222E3E] rounded-full mt-2 overflow-hidden">
                <div className="h-full bg-[#E0B341]" style={{ width: `${overseasFillPct}%` }} />
              </div>
            </div>
          </div>
        </div>

        {/* Held Slot Notice (PBKS Marco Jansen) */}
        {(activeSummary.heldSlots?.length ?? 0) > 0 && (
          <div className="px-5 sm:px-6 py-3 bg-[#E0B341]/8 border-b border-[#222E3E] text-xs text-[#A3B2C6] space-y-1">
            {activeSummary.heldSlots!.map((slot) => (
              <div key={slot.id}>
                <span className="font-semibold text-[#E0B341]">{slot.label}</span>
                <span> — {slot.note}</span>
              </div>
            ))}
          </div>
        )}

        {/* Two-Column Hairline Breakdown (zero nested boxes) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#222E3E]">
          <div className="p-5 sm:p-6">
            <h2 className="text-xs font-semibold text-[#8899AE] mb-3">Purse &amp; slot accounting</h2>
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4">
              <div>
                <dt className="text-[11px] text-[#8899AE]">Starting purse</dt>
                <dd className="font-mono text-sm font-semibold text-[#F3F6FA] tabular-nums mt-0.5">
                  {formatINR(activeSummary.startingPurseLakhs)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#8899AE]">Retained spend</dt>
                <dd className="font-mono text-sm text-[#A3B2C6] tabular-nums mt-0.5">
                  {activeSummary.retainedSpentLakhs !== null
                    ? formatINR(activeSummary.retainedSpentLakhs)
                    : 'Undisclosed'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#8899AE]">Auction spend</dt>
                <dd className="font-mono text-sm font-semibold text-[#E0B341] tabular-nums mt-0.5">
                  {activeSummary.auctionSpentLakhs > 0
                    ? formatINR(activeSummary.auctionSpentLakhs)
                    : '₹0 L'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#8899AE]">Open squad slots</dt>
                <dd className="font-mono text-sm font-semibold text-[#F3F6FA] tabular-nums mt-0.5">
                  {activeSummary.availableSquadSlots}{' '}
                  <span className="font-sans text-[11px] font-normal text-[#8899AE]">
                    (min {rules.minSquadSize})
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#8899AE]">Open overseas slots</dt>
                <dd className="font-mono text-sm font-semibold text-[#F3F6FA] tabular-nums mt-0.5">
                  {activeSummary.availableOverseasSlots}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#8899AE]">Total spend</dt>
                <dd className="font-mono text-sm font-semibold text-[#F3F6FA] tabular-nums mt-0.5">
                  {activeSummary.totalSpentLakhs > 0
                    ? formatINR(activeSummary.totalSpentLakhs)
                    : '₹0 L'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="p-5 sm:p-6">
            <h2 className="text-xs font-semibold text-[#8899AE] mb-3">Squad balance</h2>
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4">
              <div>
                <dt className="text-[11px] text-[#8899AE]">Retained / Auction</dt>
                <dd className="font-mono text-sm font-semibold text-[#F3F6FA] tabular-nums mt-0.5">
                  {activeSummary.retainedCount} / {activeSummary.auctionPurchasedCount}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#8899AE]">Indian / Overseas</dt>
                <dd className="font-mono text-sm font-semibold text-[#F3F6FA] tabular-nums mt-0.5">
                  {activeSummary.indianCount} / {activeSummary.overseasCount}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#8899AE]">Batters</dt>
                <dd className="font-mono text-sm font-semibold text-[#F3F6FA] tabular-nums mt-0.5">
                  {activeSummary.battersCount}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#8899AE]">Bowlers</dt>
                <dd className="font-mono text-sm font-semibold text-[#F3F6FA] tabular-nums mt-0.5">
                  {activeSummary.bowlersCount}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#8899AE]">All-rounders</dt>
                <dd className="font-mono text-sm font-semibold text-[#F3F6FA] tabular-nums mt-0.5">
                  {activeSummary.allRoundersCount}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#8899AE]">Wicketkeepers</dt>
                <dd className="font-mono text-sm font-semibold text-[#F3F6FA] tabular-nums mt-0.5">
                  {activeSummary.wicketkeepersCount}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* Squad Roster Surface */}
      <section className="bg-[#121923] border border-[#222E3E] rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-[#222E3E] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="overflow-x-auto max-w-full">
            <Tabs
              ariaLabel="Filter squad players"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'ALL', label: `All playable (${activeSummary.players.length})` },
                { value: 'RETAINED', label: `Retained (${activeSummary.retainedCount})` },
                { value: 'AUCTION', label: `Auction buys (${activeSummary.auctionPurchasedCount})` },
              ]}
            />
          </div>

          <span className="text-xs text-[#8899AE]">
            Select any player to view full cricket profile
          </span>
        </div>

        {visiblePlayers.length === 0 ? (
          <div className="p-6">
            <EmptyState
              className="border-0 bg-transparent"
              icon={<Users className="w-8 h-8 text-[#8899AE]" aria-hidden="true" />}
              title={
                tab === 'AUCTION'
                  ? `No auction buys yet for ${activeSummary.name}`
                  : 'No players in this view'
              }
              description={
                tab === 'AUCTION'
                  ? 'Start or join an auction room. Players bought by this franchise appear here automatically and deduct from the remaining purse.'
                  : 'Switch tabs above to inspect other squad members.'
              }
            />
          </div>
        ) : (
          <>
            {/* Desktop Table (md+) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#222E3E] bg-[#0E141D] text-xs font-medium text-[#8899AE]">
                    <th className="py-3 px-5">Player</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Origin</th>
                    <th className="py-3 px-4">Batting</th>
                    <th className="py-3 px-4">Bowling</th>
                    <th className="py-3 px-4">Acquired</th>
                    <th className="py-3 px-5 text-right">Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#222E3E] text-sm">
                  {visiblePlayers.map((entry) => {
                    const category = formatStandardCategory(entry.role, entry.officialSpecialism);
                    const batting = formatCricketStyle(entry.battingStyle);
                    const bowling = formatCricketStyle(entry.bowlingStyle);
                    const isAuction = entry.acquiredVia === 'AUCTION';

                    return (
                      <tr
                        key={entry.playerId}
                        onClick={() => setSelectedEntry(entry)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedEntry(entry);
                          }
                        }}
                        tabIndex={0}
                        className="hover:bg-[#182230] focus:bg-[#182230] focus:outline-none transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-5">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 border border-[#222E3E]">
                              <PlayerAvatar
                                name={entry.playerName}
                                imageUrl={entry.imageUrl}
                                role={entry.role}
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-[#F3F6FA] truncate">
                                {entry.playerName}
                              </div>
                              <div className="text-xs text-[#8899AE]">
                                {entry.cappedStatus && entry.cappedStatus !== 'Not Specified'
                                  ? entry.cappedStatus
                                  : 'Squad player'}
                                {entry.tradedPlayer ? ' · Traded' : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-[#A3B2C6] whitespace-nowrap">
                          {category}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#A3B2C6] whitespace-nowrap">
                          {entry.country} ·{' '}
                          <span className={entry.isOverseas ? 'text-[#F3F6FA]' : 'text-[#8899AE]'}>
                            {entry.isOverseas ? 'Overseas' : 'Indian'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#A3B2C6] whitespace-nowrap">
                          {batting}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#8899AE] whitespace-nowrap">
                          {bowling}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                          {isAuction ? (
                            <span className="text-[#E0B341]">Auction buy</span>
                          ) : entry.tradedPlayer ? (
                            <span className="text-[#38BDF8]">Retained · traded</span>
                          ) : (
                            <span className="text-[#38BDF8]">Retained</span>
                          )}
                        </td>
                        <td className="py-3 px-5 text-right font-mono text-xs whitespace-nowrap tabular-nums">
                          {isAuction && entry.purchasePriceLakhs ? (
                            <span className="text-[#E0B341] font-semibold">
                              {formatINR(entry.purchasePriceLakhs)}
                            </span>
                          ) : entry.purchasePriceLakhs && entry.purchasePriceLakhs > 0 ? (
                            <span className="text-[#F3F6FA] font-semibold">
                              {formatINR(entry.purchasePriceLakhs)}
                            </span>
                          ) : (
                            <span className="text-[#8899AE] font-sans">Undisclosed</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  {tab !== 'AUCTION' &&
                    (activeSummary.heldSlots ?? []).map((slot) => (
                      <tr key={slot.id} className="bg-[#0E141D]">
                        <td className="py-3 px-5" colSpan={5}>
                          <div className="text-xs font-semibold text-[#E0B341]">{slot.label}</div>
                          <div className="text-[11px] text-[#8899AE] mt-0.5 leading-relaxed">
                            {slot.note}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium whitespace-nowrap text-[#E0B341]">
                          Held slot · {slot.isOverseas ? 'Overseas' : 'Indian'}
                        </td>
                        <td className="py-3 px-5 text-right text-xs text-[#8899AE] whitespace-nowrap">
                          Non-playable
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Roster (<md, 375px safe) */}
            <div className="md:hidden divide-y divide-[#222E3E]">
              {visiblePlayers.map((entry) => {
                const category = formatStandardCategory(entry.role, entry.officialSpecialism);
                const isAuction = entry.acquiredVia === 'AUCTION';

                return (
                  <button
                    key={entry.playerId}
                    type="button"
                    onClick={() => setSelectedEntry(entry)}
                    className="w-full text-left px-4 py-3.5 hover:bg-[#182230] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-[#222E3E]">
                        <PlayerAvatar
                          name={entry.playerName}
                          imageUrl={entry.imageUrl}
                          role={entry.role}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#F3F6FA] truncate">
                          {entry.playerName}
                        </div>
                        <div className="text-xs text-[#8899AE] truncate mt-0.5">
                          {category} · {entry.country}
                          {entry.isOverseas ? ' · OS' : ''}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-xs font-semibold tabular-nums">
                        {isAuction && entry.purchasePriceLakhs ? (
                          <span className="text-[#E0B341]">
                            {formatINR(entry.purchasePriceLakhs)}
                          </span>
                        ) : entry.purchasePriceLakhs && entry.purchasePriceLakhs > 0 ? (
                          <span className="text-[#F3F6FA]">
                            {formatINR(entry.purchasePriceLakhs)}
                          </span>
                        ) : (
                          <span className="text-[#8899AE] font-sans font-normal">Undisclosed</span>
                        )}
                      </div>
                      <div
                        className={`text-[11px] mt-0.5 ${
                          isAuction ? 'text-[#E0B341]' : 'text-[#38BDF8]'
                        }`}
                      >
                        {isAuction ? 'Auction buy' : entry.tradedPlayer ? 'Traded' : 'Retained'}
                      </div>
                    </div>
                  </button>
                );
              })}

              {tab !== 'AUCTION' &&
                (activeSummary.heldSlots ?? []).map((slot) => (
                  <div key={slot.id} className="px-4 py-3.5 bg-[#0E141D] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#E0B341]">{slot.label}</span>
                      <span className="text-[11px] text-[#8899AE]">Non-playable</span>
                    </div>
                    <p className="text-[11px] text-[#8899AE] leading-relaxed">{slot.note}</p>
                  </div>
                ))}
            </div>
          </>
        )}
      </section>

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
