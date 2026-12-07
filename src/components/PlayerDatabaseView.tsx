import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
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
  PlayerDataSource,
  PlayerRole,
  RoomState,
} from '../shared/types.ts';
import { PlayerAvatar } from './PlayerAvatar.tsx';
import { PlayerProfileModal } from './PlayerProfileModal.tsx';

interface PlayerDatabaseViewProps {
  players: Player[];
  franchises: Franchise[];
  room: RoomState | null;
}

function formatDataSourceLabel(source: PlayerDataSource): string {
  switch (source) {
    case 'OFFICIAL_PDF':
      return 'Official PDF';
    case 'OFFICIAL_RETENTION_CSV':
      return 'Retention CSV';
    case 'CUSTOM_WITHDRAWN':
      return 'Withdrawn';
    case 'CSV_IMPORT':
      return 'CSV Imported';
    case 'ADMIN_CUSTOM':
      return 'Admin Edited';
    default:
      return 'Simulator Sample';
  }
}

export function PlayerDatabaseView({
  players,
  franchises,
  room,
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
    const map = new Map<string, { setNumber: number; setCode: string; categoryName: string; count: number }>();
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

  // Preserve exact backend order (official PDF serial order 1..282, then retained/withdrawn). Never sort alphabetically.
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

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-10">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#1F2B38]">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
            IPL 2027 Player Database
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8] mt-2">
            <span className="tabular-nums">{players.length} total records</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#22C55E] tabular-nums">{counts.available} auction pool</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#D4AF37] tabular-nums">{counts.retained} retained</span>
            {counts.sold > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#38BDF8] tabular-nums">{counts.sold} sold live</span>
              </>
            )}
            {counts.unsold > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#CBD5E1] tabular-nums">{counts.unsold} unsold</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="text-[#F87171] tabular-nums">{counts.withdrawn} withdrawn</span>
          </div>
          <p className="text-xs text-[#CBD5E1] mt-2.5 bg-[#111922] border border-[#263445] rounded-lg px-3.5 py-2.5 max-w-3xl leading-relaxed">
            <strong className="text-[#D4AF37] font-semibold">Official IPL 2027 Sequence:</strong>{' '}
            Auction lots are preserved in exact TATA IPL 2027 Auction List PDF order (Sets 1–39,
            BA1–UAL9, Serial #1–#282). All {counts.retained} retained players include verified
            roles, countries, batting hands, bowling styles, and capped/uncapped profiles (Marco
            Jansen removed from PBKS and marked WITHDRAWN). Retention prices absent from the source
            file are displayed as Not Disclosed.
          </p>
        </div>

        <a
          href="/api/players/export.csv"
          download="ipl-2027-players.csv"
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#17222E] hover:bg-[#1F2E3D] border border-[#2B3B4E] rounded-lg transition-colors whitespace-nowrap shrink-0 self-start md:self-auto"
        >
          <Download className="w-4 h-4 text-[#D4AF37]" />
          <span>Export CSV</span>
        </a>
      </div>

      {/* Filters Toolbar */}
      <div className="py-5 space-y-4 border-b border-[#1F2B38]">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-3 relative">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search #serial, set, player, team..."
              className="w-full bg-[#111922] border border-[#1F2B38] rounded-lg pl-10 pr-4 py-2.5 text-sm text-white placeholder-[#64748B] focus:border-[#16A34A] focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter by franchise"
              value={franchiseFilter}
              onChange={(e) => setFranchiseFilter(e.target.value as 'ALL' | FranchiseCode)}
              className="w-full bg-[#111922] border border-[#1F2B38] rounded-lg px-3 py-2.5 text-sm text-white focus:border-[#16A34A] focus:outline-none"
            >
              <option value="ALL">All Franchises</option>
              {franchises.map((f) => (
                <option key={f.code} value={f.code}>
                  {f.code} — {f.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | PlayerAuctionStatus)}
              className="w-full bg-[#111922] border border-[#1F2B38] rounded-lg px-3 py-2.5 text-sm text-white focus:border-[#16A34A] focus:outline-none"
            >
              <option value="ALL">All Statuses</option>
              <option value="AVAILABLE">Auction Pool</option>
              <option value="RETAINED">Retained</option>
              <option value="SOLD">Sold{room ? ' (Live Room)' : ''}</option>
              <option value="UNSOLD">Unsold{room ? ' (Live Room)' : ''}</option>
              <option value="WITHDRAWN">Withdrawn</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter by official set"
              value={setFilter}
              onChange={(e) => setSetFilter(e.target.value)}
              className="w-full bg-[#111922] border border-[#1F2B38] rounded-lg px-3 py-2.5 text-sm text-white focus:border-[#16A34A] focus:outline-none"
            >
              <option value="ALL">All Sets ({officialSets.length})</option>
              {officialSets.map((s) => (
                <option key={s.setCode} value={s.setCode}>
                  S{s.setNumber} · {s.setCode} — {s.categoryName} ({s.count})
                </option>
              ))}
              <option value="RETAINED_ONLY">Retained Squads ({counts.retained})</option>
              <option value="WITHDRAWN_ONLY">Withdrawn ({counts.withdrawn})</option>
            </select>
          </div>

          <div className="md:col-span-1">
            <select
              aria-label="Filter by capped status"
              value={cappedFilter}
              onChange={(e) => setCappedFilter(e.target.value as 'ALL' | CappedStatus)}
              className="w-full bg-[#111922] border border-[#1F2B38] rounded-lg px-2.5 py-2.5 text-sm text-white focus:border-[#16A34A] focus:outline-none"
            >
              <option value="ALL">C/U/A</option>
              <option value="Capped">Capped</option>
              <option value="Uncapped">Uncapped</option>
              <option value="Associate">Associate</option>
            </select>
          </div>

          <div className="md:col-span-2 flex items-center gap-2 bg-[#111922] border border-[#1F2B38] rounded-lg px-3 py-2">
            <label htmlFor="price-cap" className="text-[11px] text-[#94A3B8] whitespace-nowrap">
              Max:
            </label>
            <input
              id="price-cap"
              type="range"
              min={30}
              max={3000}
              step={10}
              value={maxPriceLakhs}
              onChange={(e) => setMaxPriceLakhs(Number(e.target.value))}
              className="flex-1 accent-[#16A34A] min-w-0"
            />
            <span className="font-mono text-[11px] text-[#D4AF37] tabular-nums whitespace-nowrap">
              {formatINR(maxPriceLakhs)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Role Segmented Filter */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#111922] border border-[#1F2B38] rounded-lg">
            {(
              [
                { id: 'ALL', label: 'All Roles' },
                { id: 'Batter', label: 'BATTER' },
                { id: 'Bowler', label: 'BOWLER' },
                { id: 'All-rounder', label: 'ALL-ROUNDER' },
                { id: 'Wicketkeeper-batter', label: 'WICKETKEEPER' },
              ] as const
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRoleFilter(r.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  roleFilter === r.id
                    ? 'bg-[#16A34A] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          {/* Nationality Segmented Filter */}
          <div className="flex items-center gap-1 p-1 bg-[#111922] border border-[#1F2B38] rounded-lg">
            {(
              [
                { id: 'ALL', label: 'All Players' },
                { id: 'INDIAN', label: 'Indian' },
                { id: 'OVERSEAS', label: 'Overseas' },
              ] as const
            ).map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => setNationalityFilter(n.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  nationalityFilter === n.id
                    ? 'bg-[#D4AF37] text-[#0A0F14] font-semibold'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {n.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Data Table */}
      <div className="mt-6 overflow-x-auto bg-[#111922] border border-[#1F2B38] rounded-xl">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-white font-medium">No players match your filters</p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setRoleFilter('ALL');
                setNationalityFilter('ALL');
                setStatusFilter('ALL');
                setFranchiseFilter('ALL');
                setCappedFilter('ALL');
                setSetFilter('ALL');
                setMaxPriceLakhs(3000);
              }}
              className="mt-3 text-xs font-medium text-[#D4AF37] hover:underline cursor-pointer"
            >
              Reset all filters
            </button>
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1F2B38] text-xs font-medium text-[#94A3B8]">
                <th className="py-3 px-4 whitespace-nowrap">Sr. # / Set</th>
                <th className="py-3 px-4">Player</th>
                <th className="py-3 px-4">Category & Styles</th>
                <th className="py-3 px-4">Origin</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Franchise</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Price</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F2B38] text-sm">
              {filtered.map((p) => {
                const effectiveStatus = getEffectiveStatus(p);
                const liveSold = liveSoldMap.get(p.id);
                const battingDisplay = formatCricketStyle(p.battingStyle);
                const bowlingDisplay = formatCricketStyle(p.bowlingStyle);

                return (
                  <tr
                    key={p.id}
                    onClick={() => setSelectedPlayer(p)}
                    className="hover:bg-[#17222E] transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 font-mono text-xs whitespace-nowrap tabular-nums">
                      {p.serialNumber ? (
                        <div>
                          <span className="text-white font-semibold">#{p.serialNumber}</span>
                          {p.setCode && (
                            <span className="text-[#D4AF37] ml-1.5">
                              S{p.setNumber} · {p.setCode}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[#64748B]">
                          {p.status === 'RETAINED'
                            ? 'Retained'
                            : p.status === 'WITHDRAWN'
                              ? 'Withdrawn'
                              : 'Custom'}
                        </span>
                      )}
                      {p.categoryName && (
                        <div className="text-[11px] text-[#64748B] font-sans truncate max-w-[140px]">
                          {p.categoryName}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 border border-[#263445]">
                          <PlayerAvatar name={p.name} imageUrl={p.imageUrl} role={p.role} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{p.name}</div>
                          <div className="text-xs text-[#94A3B8]">
                            {p.cappedStatus} ·{' '}
                            <span
                              className={
                                p.dataSource === 'OFFICIAL_PDF'
                                  ? 'text-[#22C55E]'
                                  : p.dataSource === 'OFFICIAL_RETENTION_CSV'
                                    ? 'text-[#D4AF37]'
                                    : p.dataSource === 'CUSTOM_WITHDRAWN'
                                      ? 'text-[#F87171]'
                                      : 'text-[#94A3B8]'
                              }
                            >
                              {formatDataSourceLabel(p.dataSource)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-white text-xs font-semibold">
                        {formatStandardCategory(p.role, p.officialSpecialism)}
                      </div>
                      <div className="text-xs text-[#94A3B8] truncate max-w-[230px]">
                        {battingDisplay}
                        {bowlingDisplay !== 'Not Available in Source'
                          ? ` · ${bowlingDisplay}`
                          : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#CBD5E1]">
                      <div>{p.country}</div>
                      <div className="text-[#94A3B8]">
                        {p.isOverseas ? 'Overseas' : 'Indian'}
                        {p.stateAssociation ? ` · ${p.stateAssociation}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                      <span
                        className={
                          effectiveStatus === 'SOLD'
                            ? 'text-[#38BDF8]'
                            : effectiveStatus === 'AVAILABLE'
                              ? 'text-[#22C55E]'
                              : effectiveStatus === 'RETAINED'
                                ? 'text-[#D4AF37]'
                                : effectiveStatus === 'WITHDRAWN'
                                  ? 'text-[#F87171]'
                                  : 'text-[#94A3B8]'
                        }
                      >
                        {effectiveStatus === 'AVAILABLE'
                          ? 'Auction Pool'
                          : effectiveStatus === 'RETAINED'
                            ? 'Retained'
                            : effectiveStatus === 'SOLD'
                              ? 'Sold'
                              : effectiveStatus === 'UNSOLD'
                                ? 'Unsold'
                                : 'Withdrawn'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-[#CBD5E1] whitespace-nowrap">
                      {liveSold ? (
                        <span className="text-[#38BDF8] font-semibold">
                          {liveSold.franchiseCode}
                        </span>
                      ) : p.retainedFranchise ? (
                        <span>
                          {p.retainedFranchise}
                          {p.tradedPlayer && (
                            <span className="font-sans text-[11px] text-[#D4AF37] ml-1.5">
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
                        <span className="text-[#22C55E]">
                          {formatINRDual(liveSold.soldPriceLakhs)}
                        </span>
                      ) : p.status === 'RETAINED' ? (
                        p.retainedPriceLakhs && p.retainedPriceLakhs > 0 ? (
                          <span className="text-white">
                            {formatINRDual(p.retainedPriceLakhs)}
                          </span>
                        ) : (
                          <span className="text-[#94A3B8] font-sans font-normal">
                            Not Disclosed
                          </span>
                        )
                      ) : (
                        <span className="text-white">{formatINRDual(p.basePriceLakhs)}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
