import { useEffect, useState } from 'react';
import { Download, Trophy } from 'lucide-react';
import {
  CompletedAuctionDetail,
  CompletedAuctionSummary,
  formatINR,
  formatStandardCategory,
  FranchiseCode,
  GuestSession,
} from '../shared/types.ts';
import { api } from '../lib/api.ts';
import { FranchiseCrest } from './FranchiseCrest.tsx';
import { ShareAuctionPanel } from './ShareAuctionPanel.tsx';
import { SocialLinks } from './SocialLinks.tsx';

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
      return;
    }
    let cancelled = false;
    setLoading(true);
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
      .catch(() => {
        if (!cancelled) setDetail(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, guest?.guestId]);

  if (summaries.length === 0) {
    return (
      <div className="max-w-[1000px] mx-auto px-6 py-16 text-center">
        <Trophy className="w-12 h-12 text-[#D4AF37] mx-auto mb-4 opacity-80" />
        <h1 className="font-display text-3xl font-bold text-white">Auction Results Archive</h1>
        <p className="text-sm text-[#94A3B8] mt-2 max-w-md mx-auto">
          No completed auctions have been saved yet. Launch a Solo or Multiplayer auction from the
          Homepage and finish it to view final franchise squads, spending reports, and CSV downloads.
        </p>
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
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-10">
      {/* Header & Auction Selector */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#1F2B38]">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
            Auction Results Dashboard
          </h1>
          <p className="text-xs text-[#94A3B8] mt-1.5">
            Inspect final squads, player prices, overseas counts, unsold pools, and complete bid logs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <select
            aria-label="Select completed auction"
            value={selectedId || ''}
            onChange={(e) => setSelectedId(e.target.value)}
            className="max-w-full bg-[#111922] border border-[#263445] rounded-lg px-3.5 py-2.5 text-sm text-white focus:border-[#D4AF37] focus:outline-none"
          >
            {summaries.map((s) => (
              <option key={s.id} value={s.id}>
                {s.roomName} ({s.roomCode}) — {new Date(s.completedAt).toLocaleDateString()}
              </option>
            ))}
          </select>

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
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0A0F14] bg-[#D4AF37] hover:bg-[#EAB308] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>Download Results CSV</span>
            </a>
          )}
        </div>
      </div>

      {detail && (
        <SocialLinks variant="results" className="mt-4" />
      )}

      {loading && (
        <div className="py-16 text-center text-sm text-[#94A3B8]">Loading auction summary...</div>
      )}

      {!loading && detail && (
        <div className="mt-6 space-y-8">
          {/* Summary KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-4">
              <div className="text-xs text-[#94A3B8]">Players Sold</div>
              <div className="font-mono text-2xl font-bold text-[#22C55E] tabular-nums mt-1">
                {detail.totalPlayersSold}
              </div>
            </div>
            <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-4">
              <div className="text-xs text-[#94A3B8]">Unsold Pool</div>
              <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
                {detail.totalPlayersUnsold}
              </div>
            </div>
            <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-4">
              <div className="text-xs text-[#94A3B8]">Total Auction Spend</div>
              <div className="font-mono text-2xl font-bold text-[#D4AF37] tabular-nums mt-1">
                {formatINR(detail.totalSpendLakhs)}
              </div>
            </div>
            <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-4">
              <div className="text-xs text-[#94A3B8]">Most Expensive Buy</div>
              <div className="text-sm font-semibold text-white truncate mt-1">
                {detail.topBuyPlayerName
                  ? `${detail.topBuyPlayerName} (${detail.topBuyFranchise})`
                  : 'No auction buys'}
              </div>
              {detail.topBuyPriceLakhs > 0 && (
                <div className="font-mono text-xs text-[#22C55E] tabular-nums mt-0.5">
                  {formatINR(detail.topBuyPriceLakhs)}
                </div>
              )}
            </div>
          </div>

          {/* Section Tabs */}
          <div className="flex items-center gap-1 p-1 bg-[#111922] border border-[#1F2B38] rounded-lg w-fit max-w-full overflow-x-auto">
            {(
              [
                { id: 'squads', label: 'Franchise Squads (10)' },
                { id: 'unsold', label: `Unsold Players (${detail.unsoldPlayers.length})` },
                { id: 'bids', label: `Bid History (${detail.bidHistory.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === t.id
                    ? 'bg-[#16A34A] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Tab 1: Final Squads */}
          {tab === 'squads' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* 10 Franchises Selector */}
              <div className="lg:col-span-4 space-y-2">
                {franchises.map((f) => (
                  <button
                    key={f.code}
                    type="button"
                    onClick={() => setActiveFranchise(f.code)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                      selectedFranchiseObj?.code === f.code
                        ? 'bg-[#17222E] border-[#D4AF37]'
                        : 'bg-[#111922] border-[#1F2B38] hover:border-[#334155]'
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
                        <div className="text-sm font-semibold text-white truncate">{f.name}</div>
                        <div className="text-[11px] text-[#94A3B8] font-mono tabular-nums">
                          {f.squad.length} players · {f.overseasCount} OS
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-xs font-semibold text-[#22C55E] tabular-nums">
                        {formatINR(f.remainingPurseLakhs)}
                      </div>
                      <div className="text-[10px] text-[#94A3B8]">Remaining</div>
                    </div>
                  </button>
                ))}
              </div>

              {/* Selected Franchise Full Squad Table */}
              <div className="lg:col-span-8 bg-[#111922] border border-[#1F2B38] rounded-xl p-6">
                {selectedFranchiseObj && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#1F2B38]">
                      <div className="flex items-center gap-3">
                        <FranchiseCrest
                          code={selectedFranchiseObj.code}
                          primaryColor={selectedFranchiseObj.primaryColor}
                          secondaryColor={selectedFranchiseObj.secondaryColor}
                          size="md"
                        />
                        <div>
                          <h2 className="font-display text-2xl font-bold text-white">
                            {selectedFranchiseObj.name}
                          </h2>
                          <div className="text-xs text-[#94A3B8]">
                            Managed by {selectedFranchiseObj.managerName}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-6 text-right font-mono tabular-nums">
                        <div>
                          <div className="text-xs text-[#94A3B8] font-sans">Auction Spend</div>
                          <div className="text-base font-bold text-[#D4AF37]">
                            {formatINR(selectedFranchiseObj.totalSpentLakhs)}
                          </div>
                        </div>
                        <div>
                          <div className="text-xs text-[#94A3B8] font-sans">Remaining Purse</div>
                          <div className="text-base font-bold text-[#22C55E]">
                            {formatINR(selectedFranchiseObj.remainingPurseLakhs)}
                          </div>
                        </div>
                        <div>
                          <div className="text-xs text-[#94A3B8] font-sans">Squad / OS</div>
                          <div className="text-base font-bold text-white">
                            {selectedFranchiseObj.squad.length} / {selectedFranchiseObj.overseasCount}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-[#1F2B38] text-xs text-[#94A3B8]">
                            <th className="py-2.5 pr-4">Player</th>
                            <th className="py-2.5 px-3">Role</th>
                            <th className="py-2.5 px-3">Origin</th>
                            <th className="py-2.5 px-3">Acquired</th>
                            <th className="py-2.5 pl-3 text-right">Price</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1F2B38] text-xs">
                          {selectedFranchiseObj.squad.map((p) => (
                            <tr key={p.playerId}>
                              <td className="py-3 pr-4 font-semibold text-white">{p.playerName}</td>
                              <td className="py-3 px-3 text-[#D4AF37] font-semibold">
                                {formatStandardCategory(p.role, p.officialSpecialism)}
                              </td>
                              <td className="py-3 px-3 text-[#94A3B8]">
                                {p.country} {p.isOverseas ? '(Overseas)' : '(Indian)'}
                              </td>
                              <td className="py-3 px-3">
                                <span
                                  className={
                                    p.acquiredVia === 'AUCTION'
                                      ? 'text-[#22C55E]'
                                      : 'text-[#38BDF8]'
                                  }
                                >
                                  {p.acquiredVia === 'AUCTION' ? 'Auction Buy' : 'Retained'}
                                </span>
                              </td>
                              <td className="py-3 pl-3 text-right font-mono font-semibold text-white tabular-nums">
                                {p.purchasePriceLakhs !== null && p.purchasePriceLakhs > 0
                                  ? formatINR(p.purchasePriceLakhs)
                                  : 'Not Disclosed'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Tab 2: Unsold Players */}
          {tab === 'unsold' && (
            <div className="bg-[#111922] border border-[#1F2B38] rounded-xl overflow-x-auto">
              {detail.unsoldPlayers.length === 0 ? (
                <p className="p-8 text-center text-sm text-[#94A3B8]">
                  Every player in the pool was sold!
                </p>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#1F2B38] text-[#94A3B8]">
                      <th className="py-3 px-4">Player</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Country</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Base Price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F2B38]">
                    {detail.unsoldPlayers.map((u) => (
                      <tr key={u.id}>
                        <td className="py-3 px-4 font-medium text-white">{u.name}</td>
                        <td className="py-3 px-4 text-[#CBD5E1]">{u.role}</td>
                        <td className="py-3 px-4 text-[#94A3B8]">
                          {u.country} ({u.isOverseas ? 'OS' : 'IND'})
                        </td>
                        <td className="py-3 px-4 text-[#94A3B8]">{u.cappedStatus}</td>
                        <td className="py-3 px-4 text-right font-mono text-white tabular-nums">
                          {formatINR(u.basePriceLakhs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Tab 3: Complete Bid History */}
          {tab === 'bids' && (
            <div className="bg-[#111922] border border-[#1F2B38] rounded-xl overflow-x-auto">
              {detail.bidHistory.length === 0 ? (
                <p className="p-8 text-center text-sm text-[#94A3B8]">No bids recorded.</p>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#1F2B38] text-[#94A3B8]">
                      <th className="py-3 px-4">Time</th>
                      <th className="py-3 px-4">Player</th>
                      <th className="py-3 px-4">Franchise</th>
                      <th className="py-3 px-4">Placed By</th>
                      <th className="py-3 px-4 text-right">Bid Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F2B38]">
                    {detail.bidHistory.map((b) => (
                      <tr key={b.id}>
                        <td className="py-2.5 px-4 font-mono text-[#94A3B8] tabular-nums">
                          {new Date(b.timestamp).toLocaleTimeString()}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-white">{b.playerName}</td>
                        <td className="py-2.5 px-4 font-mono text-[#D4AF37]">
                          {b.franchiseCode}
                        </td>
                        <td className="py-2.5 px-4 text-[#CBD5E1]">
                          {b.placedBy} {b.isAi ? '(AI)' : '(Human)'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold text-[#22C55E] tabular-nums">
                          {formatINR(b.amountLakhs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
