import { useMemo, useState } from 'react';
import { Download, RotateCcw, Search, Users } from 'lucide-react';
import {
  CappedStatus,
  formatCricketStyle,
  formatINR,
  formatINRDual,
  formatStandardCategory,
  Franchise,
  FranchiseCode,
  Player,
  PlayerAuctionStatus,
  PlayerRole,
  RoomState,
} from '../shared/types.ts';
import { PlayerAvatar } from './PlayerAvatar.tsx';
import { PlayerProfileModal } from './PlayerProfileModal.tsx';
import { Button, EmptyState, Select, Skeleton, Tabs } from './ui/index.ts';

interface PlayerDatabaseViewProps {
  players: Player[];
  franchises: Franchise[];
  room: RoomState | null;
  loading?: boolean;
}

export function PlayerDatabaseView({
  players,
  franchises,
  room,
  loading = false,
}: PlayerDatabaseViewProps) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | PlayerRole>('ALL');
  const [nationalityFilter, setNationalityFilter] = useState<'ALL' | 'INDIAN' | 'OVERSEAS'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PlayerAuctionStatus>('ALL');
  const [franchiseFilter, setFranchiseFilter] = useState<'ALL' | FranchiseCode>('ALL');
  const [cappedFilter, setCappedFilter] = useState<'ALL' | CappedStatus>('ALL');
  const [setFilter, setSetFilter] = useState<string>('ALL');
  const [maxPriceLakhs, setMaxPriceLakhs] = useState<number>(3000);
  const [selectedPlayer, setSelectedPlayer] = useState<Player | null>(null);

  const hasActiveFilters =
    search.trim().length > 0 ||
    roleFilter !== 'ALL' ||
    nationalityFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    franchiseFilter !== 'ALL' ||
    cappedFilter !== 'ALL' ||
    setFilter !== 'ALL' ||
    maxPriceLakhs < 3000;

  const resetFilters = () => {
    setSearch('');
    setRoleFilter('ALL');
    setNationalityFilter('ALL');
    setStatusFilter('ALL');
    setFranchiseFilter('ALL');
    setCappedFilter('ALL');
    setSetFilter('ALL');
    setMaxPriceLakhs(3000);
  };

  // Sync live auction room SOLD / UNSOLD status when a room is active
  const { liveSoldMap, liveUnsoldIds } = useMemo(() => {
    const sold = new Map<string, { franchiseCode: FranchiseCode; soldPriceLakhs: number }>();
    const unsold = new Set<string>();
    if (room) {
      for (const f of Object.values(room.franchises)) {
        for (const entry of f.squad) {
          if (entry.acquiredVia === 'AUCTION') {
            sold.set(entry.playerId, {
              franchiseCode: f.code,
              soldPriceLakhs: entry.purchasePriceLakhs ?? 0,
            });
          }
        }
      }
      for (const u of room.unsoldPlayers) {
        if (!sold.has(u.id)) {
          unsold.add(u.id);
        }
      }
    }
    return { liveSoldMap: sold, liveUnsoldIds: unsold };
  }, [room]);

  const getEffectiveStatus = (p: Player): PlayerAuctionStatus => {
    if (liveSoldMap.has(p.id)) return 'SOLD';
    if (liveUnsoldIds.has(p.id)) return 'UNSOLD';
    return p.status;
  };

  const officialSets = useMemo(() => {
    const map = new Map<
      string,
      { setNumber: number; setCode: string; categoryName: string; count: number }
    >();
    for (const p of players) {
      if (p.setNumber !== null && p.setNumber !== undefined && p.setCode) {
        const key = `${p.setNumber}:${p.setCode}`;
        const existing = map.get(key);
        if (existing) {
          existing.count++;
        } else {
          map.set(key, {
            setNumber: p.setNumber,
            setCode: p.setCode,
            categoryName: p.categoryName || p.auctionSet,
            count: 1,
          });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => a.setNumber - b.setNumber);
  }, [players]);

  // Preserve exact backend order (official serial order 1..282, then retained/withdrawn). Never sort alphabetically.
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players.filter((p) => {
      const effectiveStatus = getEffectiveStatus(p);
      const liveSold = liveSoldMap.get(p.id);
      const effectiveFranchise =
        liveSold?.franchiseCode ?? p.retainedFranchise ?? p.previousFranchise;

      if (roleFilter !== 'ALL' && p.role !== roleFilter) return false;
      if (nationalityFilter === 'INDIAN' && p.isOverseas) return false;
      if (nationalityFilter === 'OVERSEAS' && !p.isOverseas) return false;
      if (statusFilter !== 'ALL' && effectiveStatus !== statusFilter) return false;
      if (franchiseFilter !== 'ALL') {
        const matches =
          liveSold?.franchiseCode === franchiseFilter ||
          p.retainedFranchise === franchiseFilter ||
          p.previousFranchise === franchiseFilter;
        if (!matches) return false;
      }
      if (cappedFilter !== 'ALL' && p.cappedStatus !== cappedFilter) return false;
      if (setFilter !== 'ALL') {
        if (setFilter === 'RETAINED_ONLY') {
          if (p.status !== 'RETAINED') return false;
        } else if (setFilter === 'WITHDRAWN_ONLY') {
          if (p.status !== 'WITHDRAWN') return false;
        } else if ((p.setCode || '') !== setFilter) {
          return false;
        }
      }
      if (p.basePriceLakhs > maxPriceLakhs) return false;
      if (q) {
        const hay = `${p.serialNumber ?? ''} ${p.setCode ?? ''} ${p.categoryName ?? ''} ${p.name} ${p.country} ${p.role} ${formatStandardCategory(p.role, p.officialSpecialism)} ${p.battingStyle} ${p.bowlingStyle} ${p.cappedStatus} ${p.previousFranchise || ''} ${p.retainedFranchise || ''} ${effectiveFranchise || ''} ${p.stateAssociation || ''} ${p.auctionSet}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    players,
    search,
    roleFilter,
    nationalityFilter,
    statusFilter,
    franchiseFilter,
    cappedFilter,
    setFilter,
    maxPriceLakhs,
    liveSoldMap,
    liveUnsoldIds,
  ]);

  const counts = useMemo(() => {
    let available = 0;
    let retained = 0;
    let sold = 0;
    let unsold = 0;
    let withdrawn = 0;
    for (const p of players) {
      const st = getEffectiveStatus(p);
      if (st === 'AVAILABLE') available++;
      else if (st === 'RETAINED') retained++;
      else if (st === 'SOLD') sold++;
      else if (st === 'UNSOLD') unsold++;
      else if (st === 'WITHDRAWN') withdrawn++;
    }
    return { available, retained, sold, unsold, withdrawn };
  }, [players, liveSoldMap, liveUnsoldIds]);

  const selectedLiveStatus = useMemo(() => {
    if (!selectedPlayer) return null;
    const sold = liveSoldMap.get(selectedPlayer.id);
    if (sold) {
      return {
        status: 'SOLD' as const,
        franchiseCode: sold.franchiseCode,
        soldPriceLakhs: sold.soldPriceLakhs,
      };
    }
    if (liveUnsoldIds.has(selectedPlayer.id)) {
      return { status: 'UNSOLD' as const };
    }
    return null;
  }, [selectedPlayer, liveSoldMap, liveUnsoldIds]);

  const statusMeta = (status: PlayerAuctionStatus) => {
    switch (status) {
      case 'SOLD':
        return { label: 'Sold', cls: 'text-[#E0B341]' };
      case 'AVAILABLE':
        return { label: 'Auction pool', cls: 'text-[#4ADE80]' };
      case 'RETAINED':
        return { label: 'Retained', cls: 'text-[#38BDF8]' };
      case 'WITHDRAWN':
        return { label: 'Withdrawn', cls: 'text-[#F87171]' };
      default:
        return { label: 'Unsold', cls: 'text-[#8899AE]' };
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8 sm:py-10">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#222E3E]">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F3F6FA] tracking-tight">
            Players
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#A3B2C6] mt-1.5 tabular-nums">
            <span>{players.length} players</span>
            <span aria-hidden="true">·</span>
            <span>{counts.available} auction lots</span>
            <span aria-hidden="true">·</span>
            <span>{counts.retained} retained</span>
            {counts.sold > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#E0B341]">{counts.sold} sold live</span>
              </>
            )}
            {counts.unsold > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{counts.unsold} unsold</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="text-[#8899AE]">{counts.withdrawn} withdrawn</span>
          </div>
        </div>

        <a
          href="/api/players/export.csv"
          download="ipl-2027-players.csv"
          className="min-h-[44px] px-4 py-2 inline-flex items-center gap-2 text-xs font-semibold text-[#F3F6FA] bg-[#182230] hover:bg-[#223044] border border-[#314258] rounded-[10px] transition-colors whitespace-nowrap shrink-0 self-start md:self-auto"
        >
          <Download className="w-4 h-4 text-[#A3B2C6]" aria-hidden="true" />
          <span>Export CSV</span>
        </a>
      </div>

      {/* Filters Toolbar */}
      <div className="py-5 space-y-3.5 border-b border-[#222E3E]">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="sm:col-span-2 lg:col-span-3 relative">
            <Search
              className="w-4 h-4 text-[#8899AE] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search players"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, lot #, set, team…"
              className="w-full min-h-[44px] bg-[#0B1017] border border-[#222E3E] hover:border-[#314258] focus:border-[#E0B341] rounded-[10px] pl-10 pr-4 py-2 text-sm text-[#F3F6FA] placeholder-[#8899AE] focus:outline-none transition-colors"
            />
          </div>

          <div className="lg:col-span-2">
            <Select
              aria-label="Filter by franchise"
              value={franchiseFilter}
              onChange={(e) => setFranchiseFilter(e.target.value as 'ALL' | FranchiseCode)}
            >
              <option value="ALL">All franchises</option>
              {franchises.map((f) => (
                <option key={f.code} value={f.code}>
                  {f.code} — {f.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="lg:col-span-2">
            <Select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | PlayerAuctionStatus)}
            >
              <option value="ALL">All statuses</option>
              <option value="AVAILABLE">Auction pool</option>
              <option value="RETAINED">Retained</option>
              <option value="SOLD">Sold{room ? ' (live)' : ''}</option>
              <option value="UNSOLD">Unsold{room ? ' (live)' : ''}</option>
              <option value="WITHDRAWN">Withdrawn</option>
            </Select>
          </div>

          <div className="lg:col-span-2">
            <Select
              aria-label="Filter by auction set"
              value={setFilter}
              onChange={(e) => setSetFilter(e.target.value)}
            >
              <option value="ALL">All sets ({officialSets.length})</option>
              {officialSets.map((s) => (
                <option key={s.setCode} value={s.setCode}>
                  S{s.setNumber} · {s.setCode} — {s.categoryName} ({s.count})
                </option>
              ))}
              <option value="RETAINED_ONLY">Retained squads ({counts.retained})</option>
              <option value="WITHDRAWN_ONLY">Withdrawn ({counts.withdrawn})</option>
            </Select>
          </div>

          <div className="lg:col-span-1">
            <Select
              aria-label="Filter by capped status"
              value={cappedFilter}
              onChange={(e) => setCappedFilter(e.target.value as 'ALL' | CappedStatus)}
            >
              <option value="ALL">C/U/A</option>
              <option value="Capped">Capped</option>
              <option value="Uncapped">Uncapped</option>
              <option value="Associate">Associate</option>
            </Select>
          </div>

          <div className="lg:col-span-2 min-h-[44px] flex items-center gap-2 bg-[#0B1017] border border-[#222E3E] rounded-[10px] px-3">
            <label htmlFor="price-cap" className="text-xs text-[#8899AE] whitespace-nowrap">
              Base ≤
            </label>
            <input
              id="price-cap"
              type="range"
              min={30}
              max={3000}
              step={10}
              value={maxPriceLakhs}
              onChange={(e) => setMaxPriceLakhs(Number(e.target.value))}
              className="flex-1 accent-[#15803D] min-w-0 cursor-pointer"
            />
            <span className="font-mono text-xs text-[#F3F6FA] tabular-nums whitespace-nowrap">
              {formatINR(maxPriceLakhs)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="overflow-x-auto max-w-full">
            <Tabs
              ariaLabel="Filter by playing role"
              value={roleFilter}
              onChange={setRoleFilter}
              options={[
                { value: 'ALL', label: 'All roles' },
                { value: 'Batter', label: 'Batter' },
                { value: 'Bowler', label: 'Bowler' },
                { value: 'All-rounder', label: 'All-rounder' },
                { value: 'Wicketkeeper-batter', label: 'Wicketkeeper' },
              ]}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Tabs
              ariaLabel="Filter by nationality"
              value={nationalityFilter}
              onChange={setNationalityFilter}
              options={[
                { value: 'ALL', label: 'All' },
                { value: 'INDIAN', label: 'Indian' },
                { value: 'OVERSEAS', label: 'Overseas' },
              ]}
            />

            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset ({filtered.length})</span>
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Results Surface */}
      <div className="mt-6">
        {loading ? (
          <div
            className="bg-[#121923] border border-[#222E3E] rounded-xl p-5 space-y-3"
            aria-busy="true"
            aria-label="Loading players"
          >
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Users className="w-8 h-8 text-[#8899AE]" aria-hidden="true" />}
            title="No matching players"
            description="Try clearing a filter or broadening your search term."
            action={
              <Button variant="secondary" size="sm" onClick={resetFilters}>
                Reset filters
              </Button>
            }
          />
        ) : (
          <div className="bg-[#121923] border border-[#222E3E] rounded-xl overflow-hidden">
            {/* Desktop Table (md+) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#222E3E] text-xs font-medium text-[#8899AE] bg-[#0E141D]">
                    <th className="py-3 px-4 whitespace-nowrap">Lot / Set</th>
                    <th className="py-3 px-4">Player</th>
                    <th className="py-3 px-4">Role & style</th>
                    <th className="py-3 px-4">Origin</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Team</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#222E3E] text-sm">
                  {filtered.map((p) => {
                    const effectiveStatus = getEffectiveStatus(p);
                    const liveSold = liveSoldMap.get(p.id);
                    const st = statusMeta(effectiveStatus);
                    const battingDisplay = formatCricketStyle(p.battingStyle);
                    const bowlingDisplay = formatCricketStyle(p.bowlingStyle);

                    return (
                      <tr
                        key={p.id}
                        onClick={() => setSelectedPlayer(p)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedPlayer(p);
                          }
                        }}
                        tabIndex={0}
                        className="hover:bg-[#182230] focus:bg-[#182230] focus:outline-none transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-4 font-mono text-xs whitespace-nowrap tabular-nums">
                          {p.serialNumber ? (
                            <div>
                              <span className="text-[#F3F6FA] font-semibold">
                                #{p.serialNumber}
                              </span>
                              {p.setCode && (
                                <span className="text-[#A3B2C6] ml-1.5">
                                  S{p.setNumber} · {p.setCode}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[#8899AE]">
                              {p.status === 'RETAINED'
                                ? 'Retained'
                                : p.status === 'WITHDRAWN'
                                  ? 'Withdrawn'
                                  : 'Custom'}
                            </span>
                          )}
                          {p.categoryName && (
                            <div className="text-[11px] text-[#8899AE] font-sans truncate max-w-[140px]">
                              {p.categoryName}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 border border-[#222E3E]">
                              <PlayerAvatar name={p.name} imageUrl={p.imageUrl} role={p.role} />
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-[#F3F6FA] truncate">{p.name}</div>
                              <div className="text-xs text-[#8899AE]">{p.cappedStatus}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-[#F3F6FA] text-xs font-medium">
                            {formatStandardCategory(p.role, p.officialSpecialism)}
                          </div>
                          <div className="text-xs text-[#8899AE] truncate max-w-[220px]">
                            {battingDisplay}
                            {bowlingDisplay !== 'Not Available in Source'
                              ? ` · ${bowlingDisplay}`
                              : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#A3B2C6]">
                          <div>{p.country}</div>
                          <div className="text-[#8899AE]">
                            {p.isOverseas ? 'Overseas' : 'Indian'}
                            {p.stateAssociation ? ` · ${p.stateAssociation}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                          <span className={st.cls}>{st.label}</span>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-[#A3B2C6] whitespace-nowrap">
                          {liveSold ? (
                            <span className="text-[#E0B341] font-semibold">
                              {liveSold.franchiseCode}
                            </span>
                          ) : p.retainedFranchise ? (
                            <span>
                              {p.retainedFranchise}
                              {p.tradedPlayer && (
                                <span className="font-sans text-[11px] text-[#8899AE] ml-1.5">
                                  Traded
                                </span>
                              )}
                            </span>
                          ) : (
                            p.previousFranchise || '—'
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                          {liveSold ? (
                            <span className="text-[#E0B341]">
                              {formatINRDual(liveSold.soldPriceLakhs)}
                            </span>
                          ) : p.status === 'RETAINED' ? (
                            p.retainedPriceLakhs && p.retainedPriceLakhs > 0 ? (
                              <span className="text-[#F3F6FA]">
                                {formatINRDual(p.retainedPriceLakhs)}
                              </span>
                            ) : (
                              <span className="text-[#8899AE] font-sans font-normal">
                                Undisclosed
                              </span>
                            )
                          ) : (
                            <span className="text-[#F3F6FA]">{formatINRDual(p.basePriceLakhs)}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked List (<md, 375px safe, zero nested cards) */}
            <div className="md:hidden divide-y divide-[#222E3E]">
              {filtered.map((p) => {
                const effectiveStatus = getEffectiveStatus(p);
                const liveSold = liveSoldMap.get(p.id);
                const st = statusMeta(effectiveStatus);
                const teamCode = liveSold?.franchiseCode ?? p.retainedFranchise ?? p.previousFranchise;

                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPlayer(p)}
                    className="w-full text-left px-4 py-3.5 hover:bg-[#182230] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-[#222E3E]">
                        <PlayerAvatar name={p.name} imageUrl={p.imageUrl} role={p.role} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#F3F6FA] truncate">
                          {p.name}
                        </div>
                        <div className="text-xs text-[#8899AE] truncate mt-0.5">
                          {formatStandardCategory(p.role, p.officialSpecialism)} · {p.country}
                          {p.serialNumber ? ` · #${p.serialNumber}` : ''}
                        </div>
                        <div className="text-[11px] mt-0.5 flex items-center gap-1.5">
                          <span className={`font-medium ${st.cls}`}>{st.label}</span>
                          {teamCode && (
                            <>
                              <span className="text-[#8899AE]" aria-hidden="true">
                                ·
                              </span>
                              <span className="font-mono text-[#A3B2C6]">{teamCode}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 font-mono text-xs font-semibold tabular-nums">
                      {liveSold ? (
                        <span className="text-[#E0B341]">{formatINR(liveSold.soldPriceLakhs)}</span>
                      ) : p.status === 'RETAINED' ? (
                        p.retainedPriceLakhs && p.retainedPriceLakhs > 0 ? (
                          <span className="text-[#F3F6FA]">{formatINR(p.retainedPriceLakhs)}</span>
                        ) : (
                          <span className="text-[#8899AE] font-sans font-normal">Undisclosed</span>
                        )
                      ) : (
                        <span className="text-[#F3F6FA]">{formatINR(p.basePriceLakhs)}</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Unified Player Profile Modal */}
      {selectedPlayer && (
        <PlayerProfileModal
          player={selectedPlayer}
          liveStatus={selectedLiveStatus}
          onClose={() => setSelectedPlayer(null)}
        />
      )}
    </div>
  );
}
