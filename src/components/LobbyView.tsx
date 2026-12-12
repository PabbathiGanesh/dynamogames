import { useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  LogOut,
  Play,
  Share2,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  FranchiseCode,
  formatINR,
  getEffectiveSquadCounts,
  GuestSession,
  HostRole,
  RoomState,
} from '../shared/types.ts';
import { unlockAuctioneerAudio } from '../lib/auctioneerVoice.ts';
import { unlockAudioContext } from '../lib/sound.ts';
import { getSiteUrl } from '../config/social.ts';
import { FranchiseCrest } from './FranchiseCrest.tsx';
import { Badge, Button, Tabs } from './ui/index.ts';

interface LobbyViewProps {
  room: RoomState;
  guest: GuestSession;
  wsConnected: boolean;
  onSelectFranchise: (code: FranchiseCode) => Promise<void>;
  onToggleReady: (isReady: boolean) => Promise<void>;
  onUpdateRoomSettings: (payload: {
    allowSkip?: boolean;
    allowLateJoin?: boolean;
    hostRole?: HostRole;
  }) => Promise<void>;
  onStartAuction: () => Promise<void>;
  onLeaveRoom: () => Promise<void>;
}

export function LobbyView({
  room,
  guest,
  wsConnected,
  onSelectFranchise,
  onToggleReady,
  onUpdateRoomSettings,
  onStartAuction,
  onLeaveRoom,
}: LobbyViewProps) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const me = room.participants.find((p) => p.guestId === guest.guestId);
  const isHost = room.hostGuestId === guest.guestId;
  const isConductorHost = isHost && room.hostRole === 'CONDUCTOR';
  const isMultiplayer = room.mode === 'MULTIPLAYER';

  const franchises = Object.values(room.franchises);
  const humanTeamCount = franchises.filter((f) => f.managedBy === 'HUMAN').length;
  const aiCount = 10 - humanTeamCount;
  const humanCount = room.participants.length;
  const nonHostTeamManagers = room.participants.filter(
    (p) => p.guestId !== room.hostGuestId && p.connected && p.franchiseCode !== null
  );
  const canStartAuction = isConductorHost
    ? nonHostTeamManagers.length >= 1
    : Boolean(me?.franchiseCode);

  const inviteUrl = `${getSiteUrl()}/?room=${encodeURIComponent(room.code)}`;
  const whatsappInviteHref = `https://wa.me/?text=${encodeURIComponent(
    `Join my Cricket Arena – IPL Auction 2027 room "${room.name}"!\nRoom code: ${room.code}\nJoin link: ${inviteUrl}`
  )}`;

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSelect = async (code: FranchiseCode) => {
    if (isConductorHost) return;
    setError(null);
    setBusy(true);
    try {
      await onSelectFranchise(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to select franchise.');
    } finally {
      setBusy(false);
    }
  };

  const handleReady = async () => {
    if (!me) return;
    setError(null);
    setBusy(true);
    try {
      await onToggleReady(!me.isReady);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update ready status.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateSetting = async (payload: {
    allowSkip?: boolean;
    allowLateJoin?: boolean;
    hostRole?: HostRole;
  }) => {
    if (!isHost) return;
    setError(null);
    setBusy(true);
    try {
      await onUpdateRoomSettings(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update room setting.');
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async () => {
    // Unlock iOS/mobile speech & Web Audio inside direct user tap and activate voice unless muted
    unlockAudioContext();
    unlockAuctioneerAudio({ activateVoice: true });
    setError(null);
    setBusy(true);
    try {
      await onStartAuction();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start auction.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
      {/* Top Room Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-[#222E3E]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#A3B2C6]">
            <span>{room.mode === 'SOLO' ? 'Solo lobby' : 'Multiplayer room'}</span>
            <span aria-hidden="true">·</span>
            <span>
              {room.dataMode === 'OFFICIAL' ? 'Official IPL 2027 sequence' : 'Custom mode'}
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={`inline-flex items-center gap-1 font-medium ${
                wsConnected ? 'text-[#4ADE80]' : 'text-[#E0B341]'
              }`}
            >
              {wsConnected ? (
                <>
                  <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Live</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Syncing</span>
                </>
              )}
            </span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F3F6FA] tracking-tight mt-1.5 truncate">
            {room.name}
          </h1>
        </div>

        {/* Invite & Leave Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center bg-[#121923] border border-[#314258] rounded-[10px] overflow-hidden min-h-[44px]">
            <div className="px-3.5 py-2 flex items-center gap-2 border-r border-[#222E3E]">
              <span className="text-xs text-[#8899AE]">Code</span>
              <span className="font-mono text-base font-bold text-[#E0B341] tracking-widest tabular-nums">
                {room.code}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyCode}
              className="min-h-[44px] px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#F3F6FA] hover:bg-[#182230] transition-colors cursor-pointer"
              aria-label="Copy room code"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-[#4ADE80]" aria-hidden="true" />
                  <span className="text-[#4ADE80]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-[#A3B2C6]" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>

          <a
            href={whatsappInviteHref}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-2 text-xs font-semibold text-[#F3F6FA] bg-[#182230] hover:bg-[#223044] border border-[#314258] rounded-[10px] transition-colors whitespace-nowrap"
          >
            <Share2 className="w-4 h-4 text-[#A3B2C6]" aria-hidden="true" />
            <span>WhatsApp invite</span>
          </a>

          <Button variant="ghost" size="md" onClick={onLeaveRoom}>
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Leave room</span>
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-5 text-sm text-[#F87171] bg-[#B91C1C]/12 border border-[#B91C1C]/40 rounded-xl px-4 py-3"
        >
          {error}
        </div>
      )}

      {room.lastEventMessage && (
        <div className="mt-4 text-xs text-[#A3B2C6] bg-[#121923] border border-[#222E3E] rounded-xl px-4 py-2.5">
          {room.lastEventMessage}
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
        {/* Franchise Selection Grid (8 cols) */}
        <section className="lg:col-span-8" aria-labelledby="lobby-pick-team">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
            <div>
              <h2
                id="lobby-pick-team"
                className="font-display text-2xl font-bold text-[#F3F6FA] tracking-tight"
              >
                {isConductorHost ? 'Franchise assignments' : 'Choose your franchise'}
              </h2>
              <p className="text-xs text-[#A3B2C6] mt-0.5">
                {isConductorHost
                  ? `You are conducting this auction without a team. ${aiCount} unclaimed franchise${aiCount === 1 ? '' : 's'} will be run by AI desks.`
                  : `Pick one team to manage. The remaining ${aiCount} franchise${aiCount === 1 ? '' : 's'} will be run by AI desks.`}
              </p>
            </div>
          </div>

          {isConductorHost && (
            <div className="mb-4 px-4 py-3 rounded-xl bg-[#E0B341]/10 border border-[#E0B341]/35 text-xs text-[#F3F6FA] leading-relaxed">
              <strong className="text-[#E0B341]">Conduct-only mode active:</strong> you will run the
              auction (Pause/Resume and End &amp; Save) without a team or bid controls. At least 1
              other human player must claim a team and mark Ready before you can start.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {franchises.map((f) => {
              const isMine = f.managerGuestId === guest.guestId;
              const isTakenByOther = f.managedBy === 'HUMAN' && !isMine;
              const counts = getEffectiveSquadCounts(f, room.rules);

              return (
                <button
                  key={f.code}
                  type="button"
                  disabled={busy || isTakenByOther || isConductorHost}
                  onClick={() => handleSelect(f.code)}
                  aria-pressed={isMine}
                  className={`text-left p-4 min-h-[76px] rounded-xl border transition-colors cursor-pointer disabled:cursor-not-allowed ${
                    isMine
                      ? 'bg-[#15803D]/14 border-[#15803D]'
                      : isTakenByOther
                        ? 'bg-[#0E141D] border-[#222E3E] opacity-55'
                        : isConductorHost
                          ? 'bg-[#121923] border-[#222E3E] opacity-80'
                          : 'bg-[#121923] border-[#222E3E] hover:border-[#314258] hover:bg-[#182230]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <FranchiseCrest
                        code={f.code}
                        primaryColor={f.primaryColor}
                        secondaryColor={f.secondaryColor}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-sm text-[#F3F6FA] truncate">
                            {f.name}
                          </span>
                          {isMine && <Badge tone="success">Yours</Badge>}
                        </div>
                        <div className="text-xs text-[#8899AE] mt-0.5 truncate">
                          {isMine
                            ? 'Ready to manage'
                            : isTakenByOther
                              ? `Taken by ${f.managerName}`
                              : 'Available · AI if unpicked'}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-semibold text-[#F3F6FA] tabular-nums">
                        {formatINR(f.remainingPurseLakhs)}
                      </div>
                      <div className="text-[11px] text-[#8899AE] tabular-nums mt-0.5">
                        {counts.openSquadSlots} slots · {counts.openOverseasSlots} OS left
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Participants, Settings & Launch Controls (4 cols) */}
        <aside className="lg:col-span-4 space-y-5">
          {/* Managers List */}
          <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#222E3E]">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#A3B2C6]" aria-hidden="true" />
                <h2 className="font-display text-xl font-bold text-[#F3F6FA]">
                  Managers ({humanCount}/10)
                </h2>
              </div>
              <span className="text-xs text-[#8899AE] tabular-nums">{aiCount} AI</span>
            </div>

            <div className="divide-y divide-[#222E3E]">
              {room.participants.map((p) => {
                const isParticipantConductor = p.isHost && room.hostRole === 'CONDUCTOR';
                return (
                  <div key={p.guestId} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-medium text-[#F3F6FA]">
                        <span className="truncate">{p.username}</span>
                        {p.isHost && (
                          <Crown
                            className="w-3.5 h-3.5 text-[#E0B341] shrink-0"
                            aria-label="Host"
                          />
                        )}
                      </div>
                      <div className="text-xs text-[#8899AE] mt-0.5">
                        {isParticipantConductor
                          ? 'Auctioneer (conduct only)'
                          : p.franchiseCode
                            ? p.franchiseCode
                            : 'Picking team'}{' '}
                        · {p.connected ? 'Online' : 'Offline'}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-semibold shrink-0 ${
                        p.isReady || isParticipantConductor ? 'text-[#4ADE80]' : 'text-[#8899AE]'
                      }`}
                    >
                      {isParticipantConductor ? 'Host' : p.isReady ? 'Ready' : 'Waiting'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Room Rules & Host Settings */}
          <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-5">
            <h2 className="font-display text-lg font-bold text-[#F3F6FA] pb-3 border-b border-[#222E3E]">
              Auction rules
            </h2>
            <dl className="mt-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#8899AE]">Countdown per bid</dt>
                <dd className="font-mono text-[#F3F6FA] tabular-nums">
                  {room.rules.countdownSeconds}s
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#8899AE]">Squad size limit</dt>
                <dd className="font-mono text-[#F3F6FA] tabular-nums">
                  {room.rules.maxSquadSize} players
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#8899AE]">Overseas slots</dt>
                <dd className="font-mono text-[#F3F6FA] tabular-nums">
                  {room.rules.maxOverseas} max
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#8899AE]">Auction pool</dt>
                <dd className="font-mono text-[#F3F6FA] tabular-nums">
                  {room.remainingPoolCount} lots · {room.allSetsSummary.length} sets
                </dd>
              </div>
            </dl>

            {/* Multiplayer Host Role: Play as a team vs Conduct only */}
            {isMultiplayer && (
              <div className="pt-3.5 mt-3.5 border-t border-[#222E3E] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#F3F6FA]">Host role</div>
                  {!isHost && (
                    <span className="font-mono text-xs font-semibold text-[#E0B341]">
                      {room.hostRole === 'CONDUCTOR' ? 'Conduct only' : 'Playing'}
                    </span>
                  )}
                </div>
                {isHost ? (
                  <>
                    <Tabs
                      ariaLabel="Host role"
                      fullWidth
                      value={room.hostRole}
                      onChange={(nextRole) => {
                        if (!busy) {
                          void handleUpdateSetting({ hostRole: nextRole });
                        }
                      }}
                      options={[
                        { value: 'PLAYER', label: 'Play as a team' },
                        { value: 'CONDUCTOR', label: 'Conduct only' },
                      ]}
                    />
                    <p className="text-[11px] text-[#8899AE] leading-snug">
                      {room.hostRole === 'CONDUCTOR'
                        ? 'Run the room as auctioneer without owning a team or bidding.'
                        : 'Manage one franchise and compete alongside other players.'}
                    </p>
                  </>
                ) : (
                  <p className="text-[11px] text-[#8899AE] leading-snug">
                    {room.hostRole === 'CONDUCTOR'
                      ? 'The host is conducting the auction without managing a team.'
                      : 'The host is competing as a franchise manager.'}
                  </p>
                )}
              </div>
            )}

            {/* Allow Skip Setting */}
            <div className="pt-3.5 mt-3.5 border-t border-[#222E3E] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#F3F6FA]">Allow skip</div>
                <div className="text-[11px] text-[#8899AE] mt-0.5 leading-snug">
                  {room.allowSkip
                    ? 'Resolves AI bidding right away once all active humans skip.'
                    : 'Runs the full countdown on every lot.'}
                </div>
              </div>
              {isHost ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={room.allowSkip}
                  aria-label="Allow skip"
                  disabled={busy}
                  onClick={() => handleUpdateSetting({ allowSkip: !room.allowSkip })}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-end shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <span
                    className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-colors ${
                      room.allowSkip
                        ? 'bg-[#15803D] border-[#15803D]'
                        : 'bg-[#0B1017] border-[#314258]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-[#F3F6FA] transition-transform ${
                        room.allowSkip ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              ) : (
                <span
                  className={`font-mono text-xs font-semibold shrink-0 ${
                    room.allowSkip ? 'text-[#4ADE80]' : 'text-[#8899AE]'
                  }`}
                >
                  {room.allowSkip ? 'On' : 'Off'}
                </span>
              )}
            </div>

            {/* Allow Late Joins Setting (Multiplayer only, default Off) */}
            {isMultiplayer && (
              <div className="pt-3.5 mt-3.5 border-t border-[#222E3E] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#F3F6FA]">Allow late joins</div>
                  <div className="text-[11px] text-[#8899AE] mt-0.5 leading-snug">
                    {room.allowLateJoin
                      ? 'New players can join mid-auction and claim an unowned AI team.'
                      : 'Only existing room members can rejoin after start.'}
                  </div>
                </div>
                {isHost ? (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={room.allowLateJoin}
                    aria-label="Allow late joins"
                    disabled={busy}
                    onClick={() => handleUpdateSetting({ allowLateJoin: !room.allowLateJoin })}
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-end shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <span
                      className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-colors ${
                        room.allowLateJoin
                          ? 'bg-[#15803D] border-[#15803D]'
                          : 'bg-[#0B1017] border-[#314258]'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-full bg-[#F3F6FA] transition-transform ${
                          room.allowLateJoin ? 'translate-x-5' : 'translate-x-1'
                        }`}
                      />
                    </span>
                  </button>
                ) : (
                  <span
                    className={`font-mono text-xs font-semibold shrink-0 ${
                      room.allowLateJoin ? 'text-[#4ADE80]' : 'text-[#8899AE]'
                    }`}
                  >
                    {room.allowLateJoin ? 'On' : 'Off'}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Ready & Start Actions */}
          <div className="space-y-2.5">
            {me && !isConductorHost && (
              <Button
                variant="secondary"
                size="md"
                fullWidth
                disabled={busy || !me.franchiseCode}
                onClick={handleReady}
              >
                <UserCheck
                  className={`w-4 h-4 ${me.isReady ? 'text-[#4ADE80]' : 'text-[#A3B2C6]'}`}
                  aria-hidden="true"
                />
                <span>{me.isReady ? 'Ready (click to cancel)' : 'Mark ready'}</span>
              </Button>
            )}

            {isHost ? (
              <>
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={busy}
                  disabled={busy || !canStartAuction}
                  onClick={handleStart}
                >
                  <Play className="w-4 h-4" aria-hidden="true" />
                  <span>{busy ? 'Starting auction…' : 'Start live auction'}</span>
                </Button>
                {isConductorHost && nonHostTeamManagers.length === 0 && (
                  <p className="text-xs text-center text-[#8899AE]">
                    Waiting for at least 1 human player to claim a team.
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs text-center text-[#8899AE] pt-1">
                Waiting for the host to start the auction.
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
