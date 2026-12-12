import { useEffect, useState } from 'react';
import { Download, Trophy } from 'lucide-react';
import {
  CompletedAuctionDetail,
  CompletedAuctionSummary,
  formatINR,
  formatStandardCategory,
  FranchiseCode,
  getEffectiveSquadCounts,
  getHeldSlotShortNote,
  GuestSession,
} from '../shared/types.ts';
import { api } from '../lib/api.ts';
import { FranchiseCrest } from './FranchiseCrest.tsx';
import { ShareAuctionPanel } from './ShareAuctionPanel.tsx';
import { SocialLinks } from './SocialLinks.tsx';
import { EmptyState, ErrorState, Select, Skeleton, Tabs } from './ui/index.ts';

interface ResultsViewProps {
  summaries: CompletedAuctionSummary[];
  initialAuctionId?: string | null;
  guest?: GuestSession | null;
  onRefreshList: () => Promise<void>;
}

export function ResultsView({
  summaries,
  initialAuctionId,
  guest,
}: ResultsViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    initialAuctionId || summaries[0]?.id || null
  );
  const [detail, setDetail] = useState<CompletedAuctionDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [tab, setTab] = useState<'squads' | 'unsold' | 'bids'>('squads');
  const [activeFranchise, setActiveFranchise] = useState<FranchiseCode>('PBKS');

  useEffect(() => {
    if (initialAuctionId) {
      setSelectedId(initialAuctionId);
    } else if (!selectedId && summaries[0]?.id) {
      setSelectedId(summaries[0].id);
    }
  }, [initialAuctionId, summaries, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api
      .getCompletedAuction(selectedId)
      .then((res) => {
        if (!cancelled) {
          setDetail(res.auction);
          const list = Object.values(res.auction.franchises);
          const myTeam =
            (guest?.guestId
              ? list.find((f) => f.managerGuestId === guest.guestId)
              : undefined) ||
            (res.auction.mode === 'SOLO'
              ? list.find((f) => f.managedBy === 'HUMAN')
              : undefined);
          if (myTeam) {
            setActiveFranchise(myTeam.code);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDetail(null);
          setLoadError(
            err instanceof Error ? err.message : 'Could not load this auction report.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, guest?.guestId, retryTick]);

  if (summaries.length === 0) {
    return (
      <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <EmptyState
          icon={<Trophy className="w-10 h-10 text-[#E0B341]" aria-hidden="true" />}
          title="No completed auctions yet"
          description="Finish a solo or multiplayer auction to save final squads, purse reports, shareable squad cards, and CSV exports here."
        />
      </div>
    );
  }

  const franchises = detail ? Object.values(detail.franchises) : [];
  const selectedFranchiseObj = detail ? detail.franchises[activeFranchise] || franchises[0] : null;
  const userOwnFranchise = detail
    ? (guest?.guestId
        ? franchises.find((f) => f.managerGuestId === guest.guestId)
        : undefined) ||
      (detail.mode === 'SOLO'
        ? franchises.find((f) => f.managedBy === 'HUMAN')
        : undefined) ||
      selectedFranchiseObj
    : null;

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8 sm:py-10">
      {/* Header & Auction Selector */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-[#222E3E]">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F3F6FA] tracking-tight">
            Auction results
          </h1>
          <p className="text-sm text-[#A3B2C6] mt-1">
            Review final squads, remaining purses, unsold lots, and the complete bid log.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-full sm:w-auto sm:min-w-[260px]">
            <Select
              aria-label="Select completed auction"
              value={selectedId || ''}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {summaries.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.roomName} ({s.roomCode}) — {new Date(s.completedAt).toLocaleDateString()}
                </option>
              ))}
            </Select>
          </div>

          {detail && userOwnFranchise && (
            <ShareAuctionPanel
              franchise={userOwnFranchise}
              buttonLabel="Share my auction"
              buttonVariant="secondary"
            />
          )}

          {detail && (
            <a
              href={`/api/auctions/completed/${encodeURIComponent(detail.id)}/export.csv`}
              download={`cricket-arena-${detail.roomCode.toLowerCase()}-results.csv`}
              className="min-h-[44px] px-4 py-2 inline-flex items-center gap-2 text-sm font-semibold text-[#0B1017] bg-[#E0B341] hover:bg-[#ECC35A] rounded-[10px] transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Export CSV</span>
            </a>
          )}
        </div>
      </div>

      {detail && <SocialLinks variant="results" className="mt-4" />}

      {loading && (
        <div className="mt-6 space-y-6" aria-busy="true" aria-label="Loading auction report">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="bg-[#121923] border border-[#222E3E] rounded-xl p-4 space-y-2.5"
              >
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-7 w-28" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 space-y-2">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-16 w-full rounded-xl" />
              ))}
            </div>
            <div className="lg:col-span-8 bg-[#121923] border border-[#222E3E] rounded-xl p-6 space-y-3">
              <Skeleton className="h-8 w-56" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </div>
        </div>
      )}

      {!loading && loadError && (
        <ErrorState
          className="mt-6"
          title="Unable to load auction report"
          message={loadError}
          onRetry={() => setRetryTick((n) => n + 1)}
          retryLabel="Retry"
        />
      )}

      {!loading && !loadError && detail && (
        <div className="mt-6 space-y-6">
          {/* Summary KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-4">
              <div className="text-xs text-[#8899AE]">Lots sold</div>
              <div className="font-mono text-2xl font-bold text-[#F3F6FA] tabular-nums mt-1">
                {detail.totalPlayersSold}
              </div>
            </div>
            <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-4">
              <div className="text-xs text-[#8899AE]">Unsold lots</div>
              <div className="font-mono text-2xl font-bold text-[#F3F6FA] tabular-nums mt-1">
                {detail.totalPlayersUnsold}
              </div>
            </div>
            <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-4">
              <div className="text-xs text-[#8899AE]">Total auction spend</div>
              <div className="font-mono text-2xl font-bold text-[#E0B341] tabular-nums mt-1">
                {formatINR(detail.totalSpendLakhs)}
              </div>
            </div>
            <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-4">
              <div className="text-xs text-[#8899AE]">Top buy</div>
              <div className="text-sm font-semibold text-[#F3F6FA] truncate mt-1">
                {detail.topBuyPlayerName
                  ? `${detail.topBuyPlayerName} (${detail.topBuyFranchise})`
                  : 'No auction buys'}
              </div>
              {detail.topBuyPriceLakhs > 0 && (
                <div className="font-mono text-xs font-semibold text-[#E0B341] tabular-nums mt-0.5">
                  {formatINR(detail.topBuyPriceLakhs)}
                </div>
              )}
            </div>
          </div>

          {/* Section Tabs */}
          <div className="overflow-x-auto pb-1">
            <Tabs
              ariaLabel="Auction report sections"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'squads', label: 'Squads (10)' },
                { value: 'unsold', label: `Unsold (${detail.unsoldPlayers.length})` },
                { value: 'bids', label: `Bid log (${detail.bidHistory.length})` },
              ]}
            />
          </div>

          {/* Tab 1: Final Squads */}
          {tab === 'squads' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* 10 Franchises Selector */}
              <div className="lg:col-span-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                {franchises.map((f) => {
                  const counts = getEffectiveSquadCounts(f, detail.rules);
                  const isActive = selectedFranchiseObj?.code === f.code;
                  return (
                    <button
                      key={f.code}
                      type="button"
                      onClick={() => setActiveFranchise(f.code)}
                      aria-pressed={isActive}
                      className={`w-full min-h-[60px] text-left p-3.5 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                        isActive
                          ? 'bg-[#182230] border-[#314258]'
                          : 'bg-[#121923] border-[#222E3E] hover:border-[#314258]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <FranchiseCrest
                          code={f.code}
                          primaryColor={f.primaryColor}
                          secondaryColor={f.secondaryColor}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#F3F6FA] truncate">
                            {f.name}
                          </div>
                          <div className="text-[11px] text-[#8899AE] font-mono tabular-nums mt-0.5">
                            {counts.playableSquadSize} players · {counts.effectiveSquadSize}/
                            {detail.rules.maxSquadSize} · {counts.effectiveOverseasCount}/
                            {detail.rules.maxOverseas} OS
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-xs font-semibold text-[#F3F6FA] tabular-nums">
                          {formatINR(f.remainingPurseLakhs)}
                        </div>
                        <div className="text-[10px] text-[#8899AE]">Purse left</div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected Franchise Full Squad Table */}
              <div className="lg:col-span-8 bg-[#121923] border border-[#222E3E] rounded-xl p-5 sm:p-6">
                {selectedFranchiseObj && (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#222E3E]">
                      <div className="flex items-center gap-3 min-w-0">
                        <FranchiseCrest
                          code={selectedFranchiseObj.code}
                          primaryColor={selectedFranchiseObj.primaryColor}
                          secondaryColor={selectedFranchiseObj.secondaryColor}
                          size="md"
                        />
                        <div className="min-w-0">
                          <h2 className="font-display text-2xl font-bold text-[#F3F6FA] truncate">
                            {selectedFranchiseObj.name}
                          </h2>
                          <div className="text-xs text-[#8899AE]">
                            Managed by {selectedFranchiseObj.managerName}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-4 sm:text-right font-mono tabular-nums">
                        <div>
                          <div className="text-[11px] text-[#8899AE] font-sans">Spend</div>
                          <div className="text-sm sm:text-base font-semibold text-[#E0B341]">
                            {formatINR(selectedFranchiseObj.totalSpentLakhs)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[#8899AE] font-sans">Purse left</div>
                          <div className="text-sm sm:text-base font-semibold text-[#F3F6FA]">
                            {formatINR(selectedFranchiseObj.remainingPurseLakhs)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[#8899AE] font-sans">Squad / OS</div>
                          {(() => {
                            const counts = getEffectiveSquadCounts(
                              selectedFranchiseObj,
                              detail.rules
                            );
                            return (
                              <div className="text-sm sm:text-base font-semibold text-[#F3F6FA]">
                                {counts.effectiveSquadSize}/{detail.rules.maxSquadSize} ·{' '}
                                {counts.effectiveOverseasCount}/{detail.rules.maxOverseas}
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    </div>

                    {(() => {
                      const note = getHeldSlotShortNote(
                        selectedFranchiseObj.heldSlots,
                        selectedFranchiseObj.heldSquadSlots
                      );
                      if (!note) return null;
                      return (
                        <div className="mt-4 text-xs text-[#E0B341] bg-[#E0B341]/10 border border-[#E0B341]/30 rounded-lg px-3.5 py-2.5">
                          <strong className="font-semibold">
                            {selectedFranchiseObj.squad.length} playable players
                          </strong>{' '}
                          {note}
                        </div>
                      );
                    })()}

                    {/* Desktop Table */}
                    <div className="hidden sm:block mt-4 overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-[#222E3E] text-xs font-medium text-[#8899AE]">
                            <th className="py-2.5 pr-4">Player</th>
                            <th className="py-2.5 px-3">Role</th>
                            <th className="py-2.5 px-3">Origin</th>
                            <th className="py-2.5 px-3">Acquired</th>
                            <th className="py-2.5 pl-3 text-right">Price</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#222E3E] text-xs">
                          {selectedFranchiseObj.squad.map((p) => (
                            <tr key={p.playerId}>
                              <td className="py-3 pr-4 font-semibold text-[#F3F6FA]">
                                {p.playerName}
                              </td>
                              <td className="py-3 px-3 text-[#A3B2C6]">
                                {formatStandardCategory(p.role, p.officialSpecialism)}
                              </td>
                              <td className="py-3 px-3 text-[#8899AE]">
                                {p.country} · {p.isOverseas ? 'Overseas' : 'Indian'}
                              </td>
                              <td className="py-3 px-3">
                                <span
                                  className={
                                    p.acquiredVia === 'AUCTION'
                                      ? 'text-[#E0B341] font-medium'
                                      : 'text-[#A3B2C6]'
                                  }
                                >
                                  {p.acquiredVia === 'AUCTION' ? 'Auction buy' : 'Retained'}
                                </span>
                              </td>
                              <td className="py-3 pl-3 text-right font-mono font-semibold text-[#F3F6FA] tabular-nums">
                                {p.purchasePriceLakhs !== null && p.purchasePriceLakhs > 0
                                  ? formatINR(p.purchasePriceLakhs)
                                  : 'Undisclosed'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Stacked List (<sm) */}
                    <div className="sm:hidden mt-4 divide-y divide-[#222E3E]">
                      {selectedFranchiseObj.squad.map((p) => (
                        <div
                          key={p.playerId}
                          className="py-3 flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#F3F6FA] truncate">
                              {p.playerName}
                            </div>
                            <div className="text-xs text-[#8899AE] mt-0.5">
                              {formatStandardCategory(p.role, p.officialSpecialism)} · {p.country}
                              {p.isOverseas ? ' · OS' : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono text-xs font-semibold text-[#F3F6FA] tabular-nums">
                              {p.purchasePriceLakhs !== null && p.purchasePriceLakhs > 0
                                ? formatINR(p.purchasePriceLakhs)
                                : 'Undisclosed'}
                            </div>
                            <div
                              className={`text-[11px] mt-0.5 ${
                                p.acquiredVia === 'AUCTION' ? 'text-[#E0B341]' : 'text-[#8899AE]'
                              }`}
                            >
                              {p.acquiredVia === 'AUCTION' ? 'Auction buy' : 'Retained'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Tab 2: Unsold Players */}
          {tab === 'unsold' &&
            (detail.unsoldPlayers.length === 0 ? (
              <EmptyState
                title="No unsold players"
                description="Every lot presented in this auction found a franchise."
              />
            ) : (
              <div className="bg-[#121923] border border-[#222E3E] rounded-xl overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#222E3E] text-[#8899AE]">
                      <th className="py-3 px-4 font-medium">Player</th>
                      <th className="py-3 px-4 font-medium">Role</th>
                      <th className="py-3 px-4 font-medium">Origin</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium text-right">Base price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#222E3E]">
                    {detail.unsoldPlayers.map((u) => (
                      <tr key={u.id}>
                        <td className="py-3 px-4 font-semibold text-[#F3F6FA]">{u.name}</td>
                        <td className="py-3 px-4 text-[#A3B2C6]">{u.role}</td>
                        <td className="py-3 px-4 text-[#8899AE]">
                          {u.country} · {u.isOverseas ? 'Overseas' : 'Indian'}
                        </td>
                        <td className="py-3 px-4 text-[#8899AE]">{u.cappedStatus}</td>
                        <td className="py-3 px-4 text-right font-mono text-[#F3F6FA] tabular-nums">
                          {formatINR(u.basePriceLakhs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {/* Tab 3: Complete Bid History */}
          {tab === 'bids' &&
            (detail.bidHistory.length === 0 ? (
              <EmptyState
                title="No bids recorded"
                description="No bids were placed during this auction session."
              />
            ) : (
              <div className="bg-[#121923] border border-[#222E3E] rounded-xl overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#222E3E] text-[#8899AE]">
                      <th className="py-3 px-4 font-medium">Time</th>
                      <th className="py-3 px-4 font-medium">Player</th>
                      <th className="py-3 px-4 font-medium">Franchise</th>
                      <th className="py-3 px-4 font-medium">Placed by</th>
                      <th className="py-3 px-4 font-medium text-right">Bid amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#222E3E]">
                    {detail.bidHistory.map((b) => (
                      <tr key={b.id}>
                        <td className="py-2.5 px-4 font-mono text-[#8899AE] tabular-nums whitespace-nowrap">
                          {new Date(b.timestamp).toLocaleTimeString()}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-[#F3F6FA]">
                          {b.playerName}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-[#E0B341]">
                          {b.franchiseCode}
                        </td>
                        <td className="py-2.5 px-4 text-[#A3B2C6]">
                          {b.placedBy} {b.isAi ? '(AI)' : ''}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold text-[#F3F6FA] tabular-nums whitespace-nowrap">
                          {formatINR(b.amountLakhs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
