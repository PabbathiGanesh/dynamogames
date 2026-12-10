import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
  Shield,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  CompletedAuctionSummary,
  DataMode,
  Franchise,
  FranchiseCode,
  FranchiseSquadSummary,
  formatINR,
  GuestSession,
  HERO_STADIUM_IMAGE,
  RoomState,
} from '../shared/types.ts';
import { unlockAuctioneerAudio } from '../lib/auctioneerVoice.ts';
import { unlockAudioContext } from '../lib/sound.ts';
import { FranchiseCrest } from './FranchiseCrest.tsx';

interface HomeViewProps {
  guest: GuestSession | null;
  sessionLoading: boolean;
  sessionNotice: string | null;
  pendingRoomCode: string | null;
  franchises: Franchise[];
  franchiseSquads: FranchiseSquadSummary[];
  room: RoomState | null;
  completedAuctions: CompletedAuctionSummary[];
  onEnterGuest: (username: string) => Promise<void>;
  onRecoverGuest: (recoveryCode: string) => Promise<void>;
  onRotateRecoveryCode: () => Promise<void>;
  onLogoutGuest: () => Promise<void>;
  onClearPendingRoom: () => void;
  onClearSessionNotice: () => void;
  onCreateRoom: (
    mode: 'SOLO' | 'MULTIPLAYER',
    roomName?: string,
    franchise?: FranchiseCode,
    dataMode?: DataMode
  ) => Promise<void>;
  onJoinRoom: (roomCode: string) => Promise<void>;
  onReturnToRoom?: () => void;
  onOpenResults: (auctionId?: string) => void;
  onOpenPlayers: () => void;
  onSelectFranchiseSquad: (code: FranchiseCode) => void;
}

export function HomeView({
  guest,
  sessionLoading,
  sessionNotice,
  pendingRoomCode,
  franchises,
  franchiseSquads,
  room,
  completedAuctions,
  onEnterGuest,
  onRecoverGuest,
  onRotateRecoveryCode,
  onLogoutGuest,
  onClearPendingRoom,
  onClearSessionNotice,
  onCreateRoom,
  onJoinRoom,
  onReturnToRoom,
  onOpenResults,
  onOpenPlayers,
  onSelectFranchiseSquad,
}: HomeViewProps) {
  const [authTab, setAuthTab] = useState<'new' | 'recover' | 'join'>('new');
  const [username, setUsername] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [roomName, setRoomName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [soloFranchise, setSoloFranchise] = useState<FranchiseCode>('PBKS');
  const [dataMode, setDataMode] = useState<DataMode>('OFFICIAL');
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Switch to Recovery tab once when an expired-session notice arrives
  useEffect(() => {
    if (!guest && sessionNotice) {
      setAuthTab('recover');
    }
  }, [guest, sessionNotice]);

  // Move from Join Room tab to New Guest once a room code is verified
  useEffect(() => {
    if (!guest && pendingRoomCode) {
      setAuthTab((prev) => (prev === 'join' ? 'new' : prev));
    }
  }, [guest, pendingRoomCode]);

  const handleEnter = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading('enter');
    try {
      await onEnterGuest(username);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create guest session.');
    } finally {
      setLoading(null);
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading('recover');
    try {
      await onRecoverGuest(recoveryInput);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to recover guest session.');
    } finally {
      setLoading(null);
    }
  };

  const handleStartSolo = async () => {
    // Unlock mobile audio/speech on direct tap (voice activates when Start Auction is tapped in lobby)
    unlockAudioContext();
    unlockAuctioneerAudio({ activateVoice: false });
    setError(null);
    setLoading('solo');
    try {
      await onCreateRoom(
        'SOLO',
        `${guest?.username || 'Guest'} Solo Auction`,
        soloFranchise,
        dataMode
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create solo room.');
    } finally {
      setLoading(null);
    }
  };

  const handleCreateMultiplayer = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudioContext();
    unlockAuctioneerAudio({ activateVoice: false });
    setError(null);
    setLoading('multi');
    try {
      await onCreateRoom('MULTIPLAYER', roomName.trim() || undefined, undefined, dataMode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create multiplayer room.');
    } finally {
      setLoading(null);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!joinCode.trim()) {
      setError('Enter a 6-character room code to join.');
      return;
    }
    // Unlock mobile audio/speech inside Join Room gesture without auto-speaking on join
    unlockAudioContext();
    unlockAuctioneerAudio({ activateVoice: false });
    setLoading('join');
    try {
      await onJoinRoom(joinCode.trim().toUpperCase());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join auction room.');
    } finally {
      setLoading(null);
    }
  };

  const copyRecovery = () => {
    if (!guest?.recoveryCode) return;
    navigator.clipboard?.writeText(guest.recoveryCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleRotateCode = async () => {
    setError(null);
    setLoading('rotate');
    try {
      await onRotateRecoveryCode();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate recovery code.');
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="min-h-screen">
      {/* HERO SECTION */}
      <section className="relative overflow-hidden border-b border-[#1F2B38]">
        <div className="absolute inset-0">
          <img
            src={HERO_STADIUM_IMAGE}
            alt="Cricket stadium under floodlights at night"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center opacity-50"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0A0F14] via-[#0A0F14]/88 to-[#0A0F14]/65" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0A0F14] via-transparent to-[#0A0F14]/50" />
        </div>

        <div className="relative max-w-[1280px] mx-auto px-6 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            {/* Left Editorial Narrative */}
            <div className="lg:col-span-7 flex flex-col justify-center">
              <p className="text-xs font-medium tracking-wider text-[#D4AF37] mb-4">
                Guest Mode Web Simulator · All 10 IPL Franchises · Server-Authoritative Bidding
              </p>
              <h1 className="font-display text-4xl sm:text-5xl lg:text-[58px] font-bold leading-[1.05] tracking-tight text-white max-w-2xl">
                Cricket Arena — IPL Auction 2027
              </h1>
              <p className="mt-5 text-base text-[#CBD5E1] leading-relaxed max-w-xl">
                Step onto the auction floor as a franchise owner without creating an account.
                Outbid up to 9 human friends or rule-based AI desks under a live 10-second gavel
                clock, manage squad balance and overseas limits, and export your completed roster.
              </p>

              <div className="mt-8 grid grid-cols-3 gap-6 max-w-lg pt-6 border-t border-white/10">
                <div>
                  <div className="font-mono text-2xl font-bold text-white tabular-nums">282</div>
                  <div className="text-xs text-[#94A3B8] mt-1">Official Auction Lots</div>
                </div>
                <div>
                  <div className="font-mono text-2xl font-bold text-[#22C55E] tabular-nums">39</div>
                  <div className="text-xs text-[#94A3B8] mt-1">Official Sets (BA1–UAL9)</div>
                </div>
                <div>
                  <div className="font-mono text-2xl font-bold text-[#D4AF37] tabular-nums">183</div>
                  <div className="text-xs text-[#94A3B8] mt-1">Retained Squad Players</div>
                </div>
              </div>
            </div>

            {/* Right Guest Entry / Room Launch Panel */}
            <div className="lg:col-span-5 flex flex-col justify-center">
              <div className="bg-[#111922]/95 backdrop-blur-sm border border-[#1F2B38] rounded-xl p-6">
                {sessionLoading ? (
                  <div className="py-12 text-center space-y-2">
                    <div className="text-sm font-medium text-white">Checking guest session...</div>
                    <p className="text-xs text-[#94A3B8]">
                      Restoring your manager pass and active auction room automatically.
                    </p>
                  </div>
                ) : !guest ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                      <h2 className="font-display text-2xl font-semibold text-white">
                        Enter the Auction Floor
                      </h2>
                      <div className="flex items-center gap-1 p-1 bg-[#0A0F14] rounded-lg border border-[#1F2B38]">
                        <button
                          type="button"
                          onClick={() => {
                            setAuthTab('new');
                            setError(null);
                          }}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            authTab === 'new'
                              ? 'bg-[#16A34A] text-white'
                              : 'text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          New Guest
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAuthTab('recover');
                            setError(null);
                          }}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            authTab === 'recover'
                              ? 'bg-[#16A34A] text-white'
                              : 'text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          Recovery
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAuthTab('join');
                            setError(null);
                          }}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            authTab === 'join'
                              ? 'bg-[#16A34A] text-white'
                              : 'text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          Join Room
                        </button>
                      </div>
                    </div>

                    {sessionNotice && (
                      <div className="mb-4 text-xs text-[#FDE68A] bg-[#D4AF37]/10 border border-[#D4AF37]/35 rounded-lg px-3 py-2.5 flex items-start justify-between gap-2">
                        <span>{sessionNotice}</span>
                        <button
                          type="button"
                          onClick={onClearSessionNotice}
                          className="text-[#94A3B8] hover:text-white shrink-0 cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}

                    {pendingRoomCode && (
                      <div className="mb-4 text-xs text-[#CBD5E1] bg-[#16A34A]/10 border border-[#16A34A]/35 rounded-lg px-3 py-2.5 flex items-center justify-between gap-2">
                        <span>
                          Room <strong className="font-mono text-[#22C55E]">{pendingRoomCode}</strong>{' '}
                          verified — enter a Display Name or Recovery Code to join.
                        </span>
                        <button
                          type="button"
                          onClick={onClearPendingRoom}
                          className="text-[#94A3B8] hover:text-white shrink-0 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    {authTab === 'new' ? (
                      <form onSubmit={handleEnter} className="space-y-4">
                        <div>
                          <label
                            htmlFor="guest-username"
                            className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
                          >
                            Manager Display Name
                          </label>
                          <input
                            id="guest-username"
                            type="text"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            placeholder="e.g. Vikram, Coach Priya, DhoniFan07"
                            maxLength={28}
                            required
                            className="w-full bg-[#0A0F14] border border-[#263445] rounded-lg px-4 py-3 text-sm text-white placeholder-[#64748B] focus:border-[#16A34A] focus:outline-none"
                          />
                        </div>
                        <p className="text-xs text-[#94A3B8] leading-relaxed">
                          No Google sign-in, email, or phone required. Your session persists
                          automatically across refreshes via a secure cookie, plus you receive a
                          Recovery Code for returning on another browser.
                        </p>
                        {error && (
                          <p className="text-xs text-[#F87171] bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-3 py-2">
                            {error}
                          </p>
                        )}
                        <button
                          type="submit"
                          disabled={loading === 'enter' || username.trim().length < 2}
                          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <UserPlus className="w-4 h-4" />
                          <span>
                            {loading === 'enter'
                              ? 'Creating Guest Pass...'
                              : pendingRoomCode
                                ? `Enter as Guest & Join ${pendingRoomCode}`
                                : 'Enter as Guest'}
                          </span>
                        </button>
                      </form>
                    ) : authTab === 'recover' ? (
                      <form onSubmit={handleRecover} className="space-y-4">
                        <div>
                          <label
                            htmlFor="recovery-code"
                            className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
                          >
                            Guest Recovery Code
                          </label>
                          <input
                            id="recovery-code"
                            type="text"
                            value={recoveryInput}
                            onChange={(e) => setRecoveryInput(e.target.value.toUpperCase())}
                            placeholder="CA27-XXXX-XXXX"
                            required
                            className="w-full font-mono bg-[#0A0F14] border border-[#263445] rounded-lg px-4 py-3 text-sm text-white placeholder-[#64748B] focus:border-[#D4AF37] focus:outline-none tracking-wider"
                          />
                        </div>
                        <p className="text-xs text-[#94A3B8]">
                          Paste the recovery code from your previous session to restore your
                          manager identity and return directly to your active room.
                        </p>
                        {error && (
                          <p className="text-xs text-[#F87171] bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-3 py-2">
                            {error}
                          </p>
                        )}
                        <button
                          type="submit"
                          disabled={loading === 'recover' || !recoveryInput.trim()}
                          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-[#0A0F14] bg-[#D4AF37] hover:bg-[#EAB308] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <KeyRound className="w-4 h-4" />
                          <span>
                            {loading === 'recover'
                              ? 'Reconnecting...'
                              : pendingRoomCode
                                ? `Recover Session & Join ${pendingRoomCode}`
                                : 'Reconnect Guest Session'}
                          </span>
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleJoin} className="space-y-4">
                        <div>
                          <label
                            htmlFor="guest-join-code"
                            className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
                          >
                            Auction Room Code
                          </label>
                          <input
                            id="guest-join-code"
                            type="text"
                            value={joinCode}
                            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                            placeholder="6-char code (e.g. IPL27A)"
                            maxLength={8}
                            required
                            className="w-full font-mono tracking-widest bg-[#0A0F14] border border-[#263445] rounded-lg px-4 py-3 text-sm text-white placeholder-[#64748B] focus:border-[#16A34A] focus:outline-none"
                          />
                        </div>
                        <p className="text-xs text-[#94A3B8]">
                          Enter your room code first. If your guest session is active we will
                          connect you straight in; otherwise you can pick a display name or use
                          your recovery code.
                        </p>
                        {error && (
                          <p className="text-xs text-[#F87171] bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-3 py-2">
                            {error}
                          </p>
                        )}
                        <button
                          type="submit"
                          disabled={loading === 'join' || !joinCode.trim()}
                          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <LogIn className="w-4 h-4" />
                          <span>{loading === 'join' ? 'Checking Room...' : 'Continue to Room'}</span>
                        </button>
                      </form>
                    )}
                  </>
                ) : (
                  <div className="space-y-5">
                    {/* Signed-in Guest Pass */}
                    <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#1F2B38]">
                      <div className="min-w-0">
                        <div className="text-xs text-[#94A3B8]">Signed in as Guest</div>
                        <div className="font-display text-2xl font-semibold text-white mt-0.5 truncate">
                          {guest.username}
                        </div>
                        <div className="text-xs text-[#94A3B8] font-mono mt-1">
                          ID: {guest.guestId}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        {guest.recoveryCode ? (
                          <button
                            type="button"
                            onClick={copyRecovery}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-mono text-[#D4AF37] bg-[#0A0F14] border border-[#263445] hover:border-[#D4AF37] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            title="Save this code to reconnect after closing the browser or switching devices"
                          >
                            {copiedCode ? (
                              <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{guest.recoveryCode}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleRotateCode}
                            disabled={loading === 'rotate'}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-[#D4AF37] bg-[#0A0F14] border border-[#263445] hover:border-[#D4AF37] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            title="Generate a new recovery code if you need to copy it again"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>
                              {loading === 'rotate' ? 'Generating...' : 'New Recovery Code'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={onLogoutGuest}
                          className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8] hover:text-white transition-colors cursor-pointer"
                        >
                          <LogOut className="w-3 h-3" />
                          <span>Switch Guest</span>
                        </button>
                      </div>
                    </div>

                    {room && onReturnToRoom && (
                      <button
                        type="button"
                        onClick={onReturnToRoom}
                        className="w-full inline-flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-white bg-[#16A34A]/15 hover:bg-[#16A34A]/25 border border-[#16A34A]/45 rounded-lg transition-colors cursor-pointer"
                      >
                        <span>
                          Active Room: <strong className="font-mono">{room.code}</strong> (
                          {room.name})
                        </span>
                        <span className="inline-flex items-center gap-1 text-[#22C55E]">
                          Return <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                      </button>
                    )}

                    {error && (
                      <p className="text-xs text-[#F87171] bg-[#DC2626]/10 border border-[#DC2626]/30 rounded-lg px-3 py-2">
                        {error}
                      </p>
                    )}

                    {/* Official Data Mode vs Custom Simulator Mode */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#CBD5E1]">Auction Dataset Mode</span>
                        <span className="text-[11px] text-[#94A3B8]">
                          {dataMode === 'OFFICIAL' ? '282 PDF Players · Sets 1–39' : 'PDF + Custom/CSV Pool'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1 p-1 bg-[#0A0F14] border border-[#1F2B38] rounded-lg">
                        <button
                          type="button"
                          onClick={() => setDataMode('OFFICIAL')}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                            dataMode === 'OFFICIAL'
                              ? 'bg-[#D4AF37] text-[#0A0F14] font-semibold'
                              : 'text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          Official Data Mode
                        </button>
                        <button
                          type="button"
                          onClick={() => setDataMode('CUSTOM_SIMULATOR')}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                            dataMode === 'CUSTOM_SIMULATOR'
                              ? 'bg-[#16A34A] text-white font-semibold'
                              : 'text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          Custom Simulator
                        </button>
                      </div>
                    </div>

                    {/* Quick Solo vs AI */}
                    <div className="space-y-2.5">
                      <div className="text-xs font-medium text-[#CBD5E1]">
                        Quick Solo Auction (1 Human vs 9 AI Franchises)
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="Choose franchise for solo auction"
                          value={soloFranchise}
                          onChange={(e) => setSoloFranchise(e.target.value as FranchiseCode)}
                          className="flex-1 bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2.5 text-sm text-white focus:border-[#16A34A] focus:outline-none"
                        >
                          {franchises.map((f) => {
                            const activePurse =
                              dataMode === 'OFFICIAL'
                                ? (f.officialPurseLakhs ?? f.initialPurseLakhs)
                                : f.initialPurseLakhs;
                            return (
                              <option key={f.code} value={f.code}>
                                {f.code} — {f.name} ({formatINR(activePurse)})
                              </option>
                            );
                          })}
                        </select>
                        <button
                          type="button"
                          onClick={handleStartSolo}
                          disabled={loading !== null}
                          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>{loading === 'solo' ? 'Launching...' : 'Play Solo'}</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Create Private Multiplayer Room */}
                    <form
                      onSubmit={handleCreateMultiplayer}
                      className="space-y-2.5 pt-4 border-t border-[#1F2B38]"
                    >
                      <div className="text-xs font-medium text-[#CBD5E1]">
                        Create Private Multiplayer Room (Up to 10 Friends)
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={roomName}
                          onChange={(e) => setRoomName(e.target.value)}
                          placeholder="Room name (optional)"
                          maxLength={48}
                          className="flex-1 bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2.5 text-sm text-white placeholder-[#64748B] focus:border-[#D4AF37] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={loading !== null}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-[#0A0F14] bg-[#D4AF37] hover:bg-[#EAB308] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Users className="w-4 h-4" />
                          <span>{loading === 'multi' ? 'Creating...' : 'Create Room'}</span>
                        </button>
                      </div>
                    </form>

                    {/* Join Existing Room */}
                    <form
                      onSubmit={handleJoin}
                      className="space-y-2.5 pt-4 border-t border-[#1F2B38]"
                    >
                      <div className="text-xs font-medium text-[#CBD5E1]">
                        Join Auction Room by Code
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={joinCode}
                          onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                          placeholder="6-char code (e.g. IPL27A)"
                          maxLength={8}
                          className="flex-1 font-mono tracking-widest bg-[#0A0F14] border border-[#263445] rounded-lg px-3 py-2.5 text-sm text-white placeholder-[#64748B] focus:border-[#16A34A] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={loading !== null || !joinCode.trim()}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-[#17222E] hover:bg-[#1F2E3D] border border-[#2B3B4E] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <LogIn className="w-4 h-4" />
                          <span>{loading === 'join' ? 'Joining...' : 'Join Room'}</span>
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FRANCHISE PURSE & SQUAD BOARD */}
      <section className="max-w-[1280px] mx-auto px-6 py-14 border-b border-[#1F2B38]">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="font-display text-3xl font-semibold text-white">
              IPL 2027 Franchise Squads &amp; Purses
            </h2>
            <p className="text-sm text-[#94A3B8] mt-1.5">
              Click any franchise to open its full squad dashboard, retained roster, role balance,
              and live auction purchases. PBKS holds 18 retained players and ₹18.60 Cr purse with
              Marco Jansen marked withdrawn.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPlayers}
            className="text-sm font-medium text-[#D4AF37] hover:text-[#FACC15] transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            Browse Player Database →
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {franchises.map((f) => {
            const summary = franchiseSquads.find((s) => s.code === f.code);
            const liveFranchise =
              room && room.status !== 'LOBBY' ? room.franchises[f.code] : null;
            const displayPurse = liveFranchise
              ? liveFranchise.remainingPurseLakhs
              : summary?.remainingPurseLakhs ?? (f.officialPurseLakhs ?? f.initialPurseLakhs);
            const totalSquad = liveFranchise
              ? liveFranchise.squad.length
              : summary?.totalSquadSize ?? 0;
            const maxSquad = room ? room.rules.maxSquadSize : summary?.maxSquadSize ?? 25;
            const overseasCount = liveFranchise
              ? liveFranchise.overseasCount
              : summary?.overseasCount ?? 0;
            const maxOverseas = room ? room.rules.maxOverseas : summary?.maxOverseas ?? 8;
            const openSlots = Math.max(0, maxSquad - totalSquad);
            const openOverseas = Math.max(0, maxOverseas - overseasCount);
            const auctionBuys = liveFranchise
              ? liveFranchise.squad.filter((p) => p.acquiredVia === 'AUCTION').length
              : summary?.auctionPurchasedCount ?? 0;

            return (
              <button
                key={f.code}
                type="button"
                onClick={() => onSelectFranchiseSquad(f.code)}
                className="text-left bg-[#111922] hover:bg-[#17222E] border border-[#1F2B38] hover:border-[#D4AF37]/70 rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-3">
                  <FranchiseCrest
                    code={f.code}
                    primaryColor={f.primaryColor}
                    secondaryColor={f.secondaryColor}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-white group-hover:text-[#D4AF37] transition-colors truncate">
                      {f.name}
                    </div>
                    <div className="text-xs text-[#94A3B8]">{f.city}</div>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#1F2B38] space-y-1.5">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs text-[#94A3B8]">
                      {liveFranchise ? 'Remaining Purse' : 'Auction Purse'}
                    </span>
                    <span className="font-mono text-base font-bold text-[#22C55E] tabular-nums">
                      {formatINR(displayPurse)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#94A3B8]">
                    <span>
                      Squad {totalSquad}/{maxSquad}
                      {auctionBuys > 0 ? ` (+${auctionBuys})` : ''}
                    </span>
                    <span>
                      OS {overseasCount}/{maxOverseas}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#CBD5E1]">
                    <span>{openSlots} slots open</span>
                    <span className="text-[#D4AF37]">{openOverseas} OS open</span>
                  </div>
                  <div className="text-[11px] font-medium text-[#D4AF37] flex items-center justify-between pt-1">
                    <span>Inspect Current Squad</span>
                    <span aria-hidden="true">→</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* HOW TO PLAY + PREVIOUS RESULTS */}
      <section id="how-to-play" className="max-w-[1280px] mx-auto px-6 py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          {/* How to Play */}
          <div className="lg:col-span-7">
            <h2 className="font-display text-3xl font-semibold text-white mb-6">
              How to Play
            </h2>
            <div className="space-y-6">
              {[
                {
                  step: '01. Enter as Guest',
                  desc: 'Pick any display name and enter instantly—no Google login or email required. Copy your Recovery Code so you can reconnect after refreshing or switching tabs.',
                },
                {
                  step: '02. Pick Your Franchise',
                  desc: 'Launch a Solo Auction against 9 AI desks or create a private room code for up to 10 friends. Each franchise can only be controlled by one manager at a time.',
                },
                {
                  step: '03. Outbid Under the 10-Second Clock',
                  desc: 'Every valid bid resets the server-authoritative 10-second countdown. Watch squad vacancies (max 25), overseas slots (max 8), and remaining purse.',
                },
                {
                  step: '04. Review & Export Match-Ready Squads',
                  desc: 'Once the gavel falls on the final lot, inspect complete franchise rosters, spending summaries, bid logs, and download everything as CSV.',
                },
              ].map((item) => (
                <div key={item.step} className="pb-6 border-b border-[#1F2B38] last:border-b-0">
                  <h3 className="text-base font-semibold text-white">{item.step}</h3>
                  <p className="text-sm text-[#94A3B8] mt-1.5 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Previous Auction Results */}
          <div className="lg:col-span-5">
            <div className="flex items-center justify-between gap-4 mb-6">
              <h2 className="font-display text-3xl font-semibold text-white">
                Previous Results
              </h2>
              <button
                type="button"
                onClick={() => onOpenResults()}
                className="text-sm font-medium text-[#D4AF37] hover:text-[#FACC15] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                View All →
              </button>
            </div>

            {completedAuctions.length === 0 ? (
              <div className="bg-[#111922] border border-[#1F2B38] rounded-xl p-6 text-center">
                <Trophy className="w-8 h-8 text-[#D4AF37] mx-auto mb-3 opacity-80" />
                <p className="text-sm font-medium text-white">No completed auctions yet</p>
                <p className="text-xs text-[#94A3B8] mt-1.5 leading-relaxed">
                  Complete a Solo or Multiplayer auction to save final squads, total spending, and
                  CSV exports here.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {completedAuctions.slice(0, 4).map((auc) => (
                  <button
                    key={auc.id}
                    type="button"
                    onClick={() => onOpenResults(auc.id)}
                    className="w-full text-left bg-[#111922] hover:bg-[#17222E] border border-[#1F2B38] rounded-xl p-4 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-semibold text-sm text-white truncate">
                        {auc.roomName}
                      </span>
                      <span className="font-mono text-xs text-[#D4AF37] shrink-0">
                        {auc.roomCode}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-[#94A3B8] mt-1.5">
                      <span>{auc.mode}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{auc.totalPlayersSold} sold</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-[#22C55E]">
                        {formatINR(auc.totalSpendLakhs)}
                      </span>
                    </div>
                    {auc.topBuyPlayerName && (
                      <div className="text-xs text-[#CBD5E1] mt-2 pt-2 border-t border-[#1F2B38]">
                        Top Buy: {auc.topBuyPlayerName} ({auc.topBuyFranchise}) —{' '}
                        <span className="font-mono text-[#D4AF37] tabular-nums">
                          {formatINR(auc.topBuyPriceLakhs)}
                        </span>
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}

            <div className="mt-6 bg-[#111922] border border-[#1F2B38] rounded-xl p-4 flex items-start gap-3">
              <Shield className="w-5 h-5 text-[#16A34A] shrink-0 mt-0.5" />
              <div className="text-xs text-[#94A3B8] leading-relaxed">
                <strong className="text-white font-medium">Match-Ready Roster Format:</strong>{' '}
                Every completed auction stores normalized player ratings and franchise squads so
                they can directly power future 10-over or 20-over matches.
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
