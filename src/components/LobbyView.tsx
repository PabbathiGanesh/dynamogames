import { useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  LogOut,
  Play,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  FranchiseCode,
  formatINR,
  GuestSession,
  RoomState,
} from '../shared/types.ts';
import { unlockAuctioneerAudio } from '../lib/auctioneerVoice.ts';
import { unlockAudioContext } from '../lib/sound.ts';
import { FranchiseCrest } from './FranchiseCrest.tsx';

interface LobbyViewProps {
  room: RoomState;
  guest: GuestSession;
  wsConnected: boolean;
  onSelectFranchise: (code: FranchiseCode) => Promise<void>;
  onToggleReady: (isReady: boolean) => Promise<void>;
  onToggleAllowSkip: (allowSkip: boolean) => Promise<void>;
  onStartAuction: () => Promise<void>;
  onLeaveRoom: () => Promise<void>;
}

export function LobbyView({
  room,
  guest,
  wsConnected,
  onSelectFranchise,
  onToggleReady,
  onToggleAllowSkip,
  onStartAuction,
  onLeaveRoom,
}: LobbyViewProps) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const me = room.participants.find((p) => p.guestId === guest.guestId);
  const isHost = room.hostGuestId === guest.guestId;

  const franchises = Object.values(room.franchises);
  const humanCount = room.participants.length;
  const aiCount = 10 - franchises.filter((f) => f.managedBy === 'HUMAN').length;

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSelect = async (code: FranchiseCode) => {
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

  const handleToggleAllowSkip = async () => {
    if (!isHost) return;
    setError(null);
    setBusy(true);
    try {
      await onToggleAllowSkip(!room.allowSkip);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update Skip setting.');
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
    <div className="max-w-[1280px] mx-auto px-6 py-8">
      {/* Top Room Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-[#1F2B38]">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
            <span>{room.mode === 'SOLO' ? 'Solo Auction Lobby' : 'Multiplayer Auction Room'}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#D4AF37]">
              {room.dataMode === 'OFFICIAL' ? 'Official IPL 2027 Sequence' : 'Custom Simulator Mode'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              {wsConnected ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-[#22C55E]" />
                  <span className="text-[#22C55E]">Live Sync Connected</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-[#F59E0B]" />
                  <span className="text-[#F59E0B]">Reconnecting...</span>
                </>
              )}
            </span>
          </div>
          <h1 className="font-display text-3xl font-bold text-white mt-1">{room.name}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleCopyCode}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#111922] border border-[#263445] hover:border-[#D4AF37] rounded-lg transition-colors cursor-pointer"
          >
            <span className="text-xs text-[#94A3B8]">Room Code:</span>
            <span className="font-mono text-base font-bold text-[#D4AF37] tracking-widest">
              {room.code}
            </span>
            {copied ? (
              <Check className="w-4 h-4 text-[#22C55E]" />
            ) : (
              <Copy className="w-4 h-4 text-[#94A3B8]" />
            )}
          </button>

          <button
            type="button"
            onClick={onLeaveRoom}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-[#CBD5E1] bg-[#111922] hover:bg-[#17222E] border border-[#1F2B38] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Leave Room</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-5 text-sm text-[#F87171] bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-4 py-3">
          {error}
        </div>
      )}

      {room.lastEventMessage && (
        <div className="mt-4 text-xs text-[#CBD5E1] bg-[#111922] border border-[#1F2B38] rounded-lg px-4 py-2.5">
          {room.lastEventMessage}
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Franchise Selection Grid (8 cols) */}
        <div className="lg:col-span-8">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-white">
                Select Your Franchise
              </h2>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                Pick one available franchise. Remaining {aiCount} franchise
                {aiCount === 1 ? '' : 's'} will be managed by rule-based AI desks.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {franchises.map((f) => {
              const isMine = f.managerGuestId === guest.guestId;
              const isTakenByOther = f.managedBy === 'HUMAN' && !isMine;
              return (
                <button
                  key={f.code}
                  type="button"
                  disabled={busy || isTakenByOther}
                  onClick={() => handleSelect(f.code)}
                  className={`text-left p-4 rounded-xl border transition-colors cursor-pointer disabled:cursor-not-allowed ${
                    isMine
                      ? 'bg-[#16A34A]/15 border-[#16A34A]'
                      : isTakenByOther
                        ? 'bg-[#0E151D] border-[#1F2B38] opacity-60'
                        : 'bg-[#111922] border-[#1F2B38] hover:border-[#D4AF37]'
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
                        <div className="font-semibold text-sm text-white truncate">{f.name}</div>
                        <div className="text-xs text-[#94A3B8] mt-0.5">
                          {isMine
                            ? 'Your Franchise'
                            : isTakenByOther
                              ? `Claimed by ${f.managerName}`
                              : 'Available (AI if unselected)'}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-bold text-[#22C55E] tabular-nums">
                        {formatINR(f.remainingPurseLakhs)}
                      </div>
                      <div className="text-[11px] text-[#94A3B8] tabular-nums">
                        {Math.max(0, room.rules.maxSquadSize - f.squad.length)} slots ·{' '}
                        {Math.max(0, room.rules.maxOverseas - f.overseasCount)} OS left
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Participants & Launch Controls (4 cols) */}
        <div className="lg:col-span-4 space-y-5">
          <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#D4AF37]" />
                <h2 className="font-display text-xl font-semibold text-white">
                  Managers ({humanCount}/10)
                </h2>
              </div>
              <span className="text-xs text-[#94A3B8] tabular-nums">{aiCount} AI Desks</span>
            </div>

            <div className="divide-y divide-[#1F2B38]">
              {room.participants.map((p) => (
                <div key={p.guestId} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm font-medium text-white">
                      <span className="truncate">{p.username}</span>
                      {p.isHost && (
                        <Crown className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" aria-label="Room Host" />
                      )}
                    </div>
                    <div className="text-xs text-[#94A3B8] mt-0.5">
                      {p.franchiseCode ? `Managing ${p.franchiseCode}` : 'Selecting franchise...'} ·{' '}
                      {p.connected ? 'Online' : 'Disconnected'}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold shrink-0 ${
                      p.isReady ? 'text-[#22C55E]' : 'text-[#94A3B8]'
                    }`}
                  >
                    {p.isReady ? 'Ready' : 'Waiting'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Room Rules Summary */}
          <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5 space-y-2.5 text-xs">
            <div className="font-semibold text-white text-sm mb-2">Auction Parameters</div>
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Countdown per Bid</span>
              <span className="font-mono text-white tabular-nums">{room.rules.countdownSeconds}s</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Maximum Squad Size</span>
              <span className="font-mono text-white tabular-nums">{room.rules.maxSquadSize} players</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Maximum Overseas</span>
              <span className="font-mono text-white tabular-nums">{room.rules.maxOverseas} players</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Data Mode</span>
              <span className="text-[#D4AF37] font-medium">
                {room.dataMode === 'OFFICIAL' ? 'Official IPL 2027' : 'Custom Simulator'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#94A3B8]">Active Pool</span>
              <span className="font-mono text-[#22C55E] tabular-nums">
                {room.remainingPoolCount} players · {room.allSetsSummary.length} sets
              </span>
            </div>

            <div className="pt-2.5 mt-2.5 border-t border-[#1F2B38] flex items-center justify-between gap-3">
              <div>
                <div className="text-white font-medium">Allow Skip</div>
                <div className="text-[11px] text-[#64748B]">
                  {room.allowSkip
                    ? 'Instant AI resolution when all humans skip'
                    : 'Standard 10s countdown for every lot'}
                </div>
              </div>
              {isHost ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={room.allowSkip}
                  disabled={busy}
                  onClick={handleToggleAllowSkip}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                    room.allowSkip
                      ? 'bg-[#16A34A] border-[#16A34A]'
                      : 'bg-[#0A0F14] border-[#2B3B4E]'
                  }`}
                >
                  <span className="sr-only">Toggle Allow Skip</span>
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                      room.allowSkip ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              ) : (
                <span
                  className={`font-mono font-semibold ${
                    room.allowSkip ? 'text-[#22C55E]' : 'text-[#94A3B8]'
                  }`}
                >
                  {room.allowSkip ? 'ON' : 'OFF'}
                </span>
              )}
            </div>
          </div>

          {/* Ready & Start Actions */}
          <div className="space-y-3">
            {me && (
              <button
                type="button"
                disabled={busy || !me.franchiseCode}
                onClick={handleReady}
                className={`w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                  me.isReady
                    ? 'bg-[#17222E] text-[#22C55E] border border-[#16A34A]/50 hover:bg-[#1E2D3D]'
                    : 'bg-[#17222E] text-white border border-[#2B3B4E] hover:border-[#D4AF37]'
                }`}
              >
                <UserCheck className="w-4 h-4" />
                <span>{me.isReady ? 'Marked Ready (Click to Cancel)' : 'Mark Ready'}</span>
              </button>
            )}

            {isHost ? (
              <button
                type="button"
                disabled={busy || !me?.franchiseCode}
                onClick={handleStart}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>{busy ? 'Starting Auction...' : 'Start Live IPL Auction'}</span>
              </button>
            ) : (
              <p className="text-xs text-center text-[#94A3B8]">
                Waiting for the room host to start the live auction.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
