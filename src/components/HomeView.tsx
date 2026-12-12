import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronRight,
  Copy,
  Cpu,
  Gavel,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
  Share2,
  SkipForward,
  Timer,
  Trophy,
  UserPlus,
  Users,
  Volume2,
} from 'lucide-react';
import {
  CompletedAuctionSummary,
  DataMode,
  Franchise,
  FranchiseCode,
  FranchiseSquadSummary,
  formatINR,
  getEffectiveSquadCounts,
  GuestSession,
  RejoinableRoomSummary,
  RoomState,
} from '../shared/types.ts';
import { unlockAuctioneerAudio } from '../lib/auctioneerVoice.ts';
import { unlockAudioContext } from '../lib/sound.ts';
import { FranchiseCrest } from './FranchiseCrest.tsx';
import {
  Badge,
  Button,
  EmptyState,
  Input,
  Modal,
  Skeleton,
  Tabs,
  useToast,
} from './ui/index.ts';

export type LaunchModalIntent = 'solo' | 'room' | 'auth';

export interface HomeLaunchRequest {
  intent: LaunchModalIntent;
  nonce: number;
}

interface HomeViewProps {
  guest: GuestSession | null;
  sessionLoading: boolean;
  sessionNotice: string | null;
  pendingRoomCode: string | null;
  franchises: Franchise[];
  franchiseSquads: FranchiseSquadSummary[];
  room: RoomState | null;
  rejoinableRoom?: RejoinableRoomSummary | null;
  rejoinNotice?: string | null;
  completedAuctions: CompletedAuctionSummary[];
  launchRequest?: HomeLaunchRequest | null;
  onEnterGuest: (username: string) => Promise<void>;
  onRecoverGuest: (recoveryCode: string) => Promise<void>;
  onRotateRecoveryCode: () => Promise<void>;
  onLogoutGuest: () => Promise<void>;
  onClearPendingRoom: () => void;
  onClearSessionNotice: () => void;
  onClearRejoinNotice?: () => void;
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

const FEATURES: ReadonlyArray<{
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
}> = [
  {
    icon: Cpu,
    title: 'Solo vs 9 AI managers',
    description:
      'Take control of any franchise while AI desks manage budgets, role gaps, and overseas limits.',
  },
  {
    icon: Users,
    title: 'Private multiplayer rooms',
    description:
      'Share a 6-character code to run a synced live auction with up to 10 friends.',
  },
  {
    icon: Timer,
    title: 'Live 10-second clock',
    description:
      'Server-authoritative countdown resets on every valid bid with IPL-style increments.',
  },
  {
    icon: Volume2,
    title: 'Auctioneer voice and gavel',
    description:
      'Optional Indian English voice callouts with volume, speed, and instant mute controls.',
  },
  {
    icon: SkipForward,
    title: 'Quick skip on any lot',
    description:
      'Pass on players you do not want so AI desks resolve the lot without waiting out the timer.',
  },
  {
    icon: Share2,
    title: 'Squad cards and CSV export',
    description:
      'Download a 1080×1920 story card or full roster CSV as soon as the final gavel falls.',
  },
];

const HOW_IT_WORKS_STEPS: ReadonlyArray<{
  num: string;
  title: string;
  description: string;
}> = [
  {
    num: '01',
    title: 'Pick your franchise',
    description:
      'Choose any of the 10 IPL 2027 teams for a solo auction against AI, or open a private room with friends.',
  },
  {
    num: '02',
    title: 'Bid under the 10-second clock',
    description:
      'Watch remaining purse, squad slots, and overseas limits. Bid before the gavel falls or press Skip to pass.',
  },
  {
    num: '03',
    title: 'Review and share your squad',
    description:
      'Inspect complete team rosters, top buys, and bid history, then share your squad card or export to CSV.',
  },
];

/**
 * Static broadcast-style preview of the live auction desk.
 * Purely visual — zero live WebSocket connections or network requests.
 */
function LiveAuctionPreview() {
  return (
    <div
      aria-label="Preview of the live auction bidding screen"
      className="bg-[#121923] border border-[#222E3E] rounded-2xl overflow-hidden shadow-[0_20px_56px_rgba(2,6,12,0.55)]"
    >
      {/* Top broadcast status strip */}
      <div className="px-4 sm:px-5 py-3 bg-[#0E141D] border-b border-[#222E3E] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Badge tone="brand" dot>
            Live desk
          </Badge>
          <span className="text-xs text-[#A3B2C6] truncate">
            Set 1 · Marquee · Lot 04
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] text-[#8899AE]">Clock</span>
          <span className="font-display text-lg font-bold text-[#F3F6FA] tabular-nums leading-none">
            07s
          </span>
        </div>
      </div>

      {/* Countdown progress hairline */}
      <div className="h-1 w-full bg-[#182230]" aria-hidden="true">
        <div className="h-full w-[70%] bg-[#E0B341]" />
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {/* Player header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#8899AE]">
              Right-arm Fast · India · Capped
            </div>
            <div className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#F3F6FA] mt-0.5 leading-tight truncate">
              Marquee Pace Prospect
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[11px] text-[#8899AE]">Base price</div>
            <div className="text-sm font-semibold text-[#A3B2C6] tabular-nums mt-0.5">
              ₹2.00 Cr
            </div>
          </div>
        </div>

        {/* Active bid focal block */}
        <div className="bg-[#0B1017] border border-[#222E3E] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#8899AE]">
              Current bid
            </div>
            <div className="font-display text-4xl font-bold text-[#E0B341] tabular-nums leading-none mt-1">
              ₹11.50 Cr
            </div>
          </div>

          <div
            className="flex items-center gap-2.5 bg-[#121923] border border-[#222E3E] rounded-lg px-3 py-2 shrink-0"
            style={{ borderLeftColor: '#004BA0', borderLeftWidth: '3px' }}
          >
            <FranchiseCrest
              code="MI"
              primaryColor="#004BA0"
              secondaryColor="#D1AB3E"
              size="sm"
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#F3F6FA] leading-tight">
                Mumbai Indians
              </div>
              <div className="text-[11px] text-[#8899AE] tabular-nums mt-0.5">
                Leading · ₹18.75 Cr left
              </div>
            </div>
          </div>
        </div>

        {/* Mini bid activity */}
        <div className="space-y-1.5 text-xs">
          <div className="flex items-center justify-between text-[#A3B2C6] px-1">
            <span className="truncate">
              <span className="font-semibold text-[#F3F6FA]">MI</span> raised the paddle
            </span>
            <span className="tabular-nums font-medium text-[#E0B341] shrink-0">
              ₹11.50 Cr
            </span>
          </div>
          <div className="flex items-center justify-between text-[#8899AE] px-1">
            <span className="truncate">
              <span className="font-medium text-[#A3B2C6]">CSK</span> bid
            </span>
            <span className="tabular-nums shrink-0">₹11.00 Cr</span>
          </div>
        </div>

        {/* Non-interactive action bar preview */}
        <div
          aria-hidden="true"
          className="pt-3 border-t border-[#222E3E] flex items-center gap-2.5 select-none"
        >
          <div className="flex-1 min-h-[42px] px-4 rounded-[10px] bg-[#15803D] text-white text-sm font-semibold flex items-center justify-center gap-2">
            <Gavel className="w-4 h-4 shrink-0" />
            <span className="tabular-nums">Bid ₹12.00 Cr</span>
          </div>
          <div className="min-h-[42px] px-4 rounded-[10px] bg-[#182230] border border-[#314258] text-[#A3B2C6] text-sm font-semibold flex items-center justify-center">
            Skip
          </div>
        </div>
      </div>
    </div>
  );
}

export function HomeView({
  guest,
  sessionLoading,
  sessionNotice,
  pendingRoomCode,
  franchises,
  franchiseSquads,
  room,
  rejoinableRoom,
  rejoinNotice,
  completedAuctions,
  launchRequest,
  onEnterGuest,
  onRecoverGuest,
  onRotateRecoveryCode,
  onLogoutGuest,
  onClearPendingRoom,
  onClearSessionNotice,
  onClearRejoinNotice,
  onCreateRoom,
  onJoinRoom,
  onReturnToRoom,
  onOpenResults,
  onOpenPlayers,
  onSelectFranchiseSquad,
}: HomeViewProps) {
  const { showToast } = useToast();

  // Launch modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalIntent, setModalIntent] = useState<LaunchModalIntent>('solo');
  const [authTab, setAuthTab] = useState<'new' | 'recover' | 'join'>('new');
  const [roomTab, setRoomTab] = useState<'create' | 'join'>('create');

  // Form states
  const [username, setUsername] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [roomName, setRoomName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [soloFranchise, setSoloFranchise] = useState<FranchiseCode>('PBKS');
  const [dataMode, setDataMode] = useState<DataMode>('OFFICIAL');
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Open modal when triggered from navbar CTA
  useEffect(() => {
    if (!launchRequest) return;
    setError(null);
    setModalIntent(launchRequest.intent);
    if (!guest) {
      setAuthTab(sessionNotice ? 'recover' : 'new');
    } else if (launchRequest.intent === 'room') {
      setRoomTab('create');
    }
    setModalOpen(true);
  }, [launchRequest, guest, sessionNotice]);

  // Auto-open modal when arriving via room invite link or expired-session notice
  useEffect(() => {
    if (sessionLoading || guest) return;
    if (pendingRoomCode) {
      setModalIntent('room');
      setAuthTab('new');
      setModalOpen(true);
    } else if (sessionNotice) {
      setModalIntent('auth');
      setAuthTab('recover');
      setModalOpen(true);
    }
  }, [sessionLoading, guest, pendingRoomCode, sessionNotice]);

  // If guest signs in while modal was opened purely for 'auth', close modal cleanly
  useEffect(() => {
    if (guest && modalOpen && modalIntent === 'auth' && loading === null && !guest.recoveryCode) {
      // Keep open if they explicitly opened their Guest Pass to inspect recovery code
    }
  }, [guest, modalOpen, modalIntent, loading]);

  const openModal = (intent: LaunchModalIntent) => {
    setError(null);
    setModalIntent(intent);
    if (!guest) {
      setAuthTab(sessionNotice ? 'recover' : 'new');
    } else if (intent === 'room') {
      setRoomTab('create');
    }
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setError(null);
  };

  const handleEnter = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading('enter');
    try {
      await onEnterGuest(username);
      if (pendingRoomCode) {
        setModalOpen(false);
      } else if (modalIntent === 'auth') {
        showToast('Guest pass ready.', 'success');
        setModalOpen(false);
      }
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
      showToast('Guest session restored.', 'success');
      if (pendingRoomCode || modalIntent === 'auth') {
        setModalOpen(false);
      }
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
      setModalOpen(false);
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
      setModalOpen(false);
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
    unlockAudioContext();
    unlockAuctioneerAudio({ activateVoice: false });
    setLoading('join');
    try {
      await onJoinRoom(joinCode.trim().toUpperCase());
      if (guest) {
        setModalOpen(false);
      } else {
        setAuthTab('new');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join auction room.');
    } finally {
      setLoading(null);
    }
  };

  const handleQuickRejoin = async (code: string) => {
    unlockAudioContext();
    unlockAuctioneerAudio({ activateVoice: false });
    setLoading('rejoin');
    try {
      await onJoinRoom(code);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not rejoin that auction room.',
        'danger'
      );
    } finally {
      setLoading(null);
    }
  };

  const copyRecovery = () => {
    if (!guest?.recoveryCode) return;
    navigator.clipboard?.writeText(guest.recoveryCode).catch(() => {});
    setCopiedCode(true);
    showToast('Recovery code copied to clipboard.', 'success');
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleRotateCode = async () => {
    setError(null);
    setLoading('rotate');
    try {
      await onRotateRecoveryCode();
      showToast('New recovery code generated.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate recovery code.');
    } finally {
      setLoading(null);
    }
  };

  const modalTitle = !guest
    ? pendingRoomCode
      ? `Join room ${pendingRoomCode}`
      : modalIntent === 'solo'
        ? 'Start a solo auction'
        : modalIntent === 'room'
          ? 'Create or join a room'
          : 'Enter as guest'
    : modalIntent === 'solo'
      ? 'Start solo auction'
      : modalIntent === 'room'
        ? 'Multiplayer room'
        : 'Guest manager pass';

  const modalSubtitle = !guest
    ? 'Pick a display name to jump in — no account, email, or password required.'
    : modalIntent === 'solo'
      ? 'Choose your franchise to compete against 9 AI managers.'
      : modalIntent === 'room'
        ? 'Host a private room for friends or enter a 6-character invite code.'
        : 'Save your recovery code to reclaim this session on another browser.';

  return (
    <div className="min-h-screen bg-[#0B1017]">
      {/* HERO SECTION — independent of sign-in */}
      <section className="relative overflow-hidden border-b border-[#222E3E] stadium-grid-bg">
        {/* Subtle top atmospheric light, no neon glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_at_top,rgba(21,128,61,0.12),transparent_68%)]"
        />

        <div className="relative max-w-[1280px] mx-auto px-4 sm:px-6 py-12 sm:py-16 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left narrative & clear primary actions */}
            <div className="lg:col-span-6 space-y-6">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-[#A3B2C6]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#34D399]" aria-hidden="true" />
                <span>IPL 2027 mock auction · 10 franchises · No account needed</span>
              </div>

              <h1 className="font-display text-4xl sm:text-5xl lg:text-[58px] font-bold leading-[1.03] tracking-tight text-[#F3F6FA]">
                Build your IPL 2027 squad under the gavel
              </h1>

              <p className="text-base text-[#A3B2C6] leading-relaxed max-w-xl">
                Step onto the auction floor against 9 AI managers or up to 10 friends with a
                live 10-second clock, auctioneer voice, and full post-auction squad reports.
              </p>

              {/* Two clear hero CTAs */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                <Button
                  variant="primary"
                  size="lg"
                  onClick={() => openModal('solo')}
                  className="w-full sm:w-auto"
                >
                  <span>Start solo auction</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Button>

                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => openModal('room')}
                  className="w-full sm:w-auto"
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span>Create or join a room</span>
                </Button>
              </div>

              {/* Active room resume bar (only when in a live room) */}
              {room && onReturnToRoom && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={onReturnToRoom}
                    className="w-full sm:w-auto inline-flex items-center justify-between gap-4 px-4 py-2.5 min-h-[44px] bg-[#121923] hover:bg-[#182230] border border-[#15803D]/55 rounded-xl text-xs transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 text-[#F3F6FA]">
                      <Badge tone="brand" dot>
                        Active room
                      </Badge>
                      <span className="font-mono font-semibold text-[#F3F6FA]">
                        {room.code}
                      </span>
                      <span className="text-[#A3B2C6] truncate max-w-[160px]">
                        {room.name}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#34D399] shrink-0">
                      Return
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </button>
                </div>
              )}

              {/* One-click rejoin bar when guest stepped away from a running auction */}
              {!room && rejoinableRoom && (
                <div className="pt-1 space-y-2">
                  <button
                    type="button"
                    disabled={loading === 'rejoin'}
                    onClick={() => handleQuickRejoin(rejoinableRoom.code)}
                    className="w-full sm:w-auto inline-flex items-center justify-between gap-4 px-4 py-2.5 min-h-[44px] bg-[#121923] hover:bg-[#182230] border border-[#E0B341]/55 rounded-xl text-xs transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <span className="flex items-center gap-2 text-[#F3F6FA] min-w-0">
                      <Badge tone="accent">
                        {rejoinableRoom.status === 'PAUSED' ? 'Paused' : 'Reserved'}
                      </Badge>
                      <span className="font-mono font-semibold text-[#F3F6FA]">
                        {rejoinableRoom.code}
                      </span>
                      {rejoinableRoom.franchiseCode && (
                        <span className="text-[#E0B341] font-semibold">
                          {rejoinableRoom.franchiseCode}
                        </span>
                      )}
                      <span className="text-[#A3B2C6] truncate max-w-[150px]">
                        {rejoinableRoom.name}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#E0B341] shrink-0">
                      {loading === 'rejoin' ? 'Rejoining…' : 'Rejoin'}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </button>
                </div>
              )}

              {/* Subtle notice after stepping away from a running room */}
              {!room && rejoinNotice && (
                <div className="text-xs text-[#F3F6FA] bg-[#121923] border border-[#222E3E] rounded-xl px-3.5 py-2.5 flex items-start justify-between gap-3 max-w-xl">
                  <span className="text-[#A3B2C6] leading-relaxed">{rejoinNotice}</span>
                  {onClearRejoinNotice && (
                    <button
                      type="button"
                      onClick={onClearRejoinNotice}
                      className="text-[#8899AE] hover:text-[#F3F6FA] shrink-0 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  )}
                </div>
              )}

              {/* Quiet signed-in status row (never a form wall) */}
              {sessionLoading ? (
                <div className="pt-2">
                  <Skeleton className="h-5 w-56" />
                </div>
              ) : guest ? (
                <div className="pt-3 border-t border-[#222E3E] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#A3B2C6]">
                  <span>
                    Signed in as{' '}
                    <strong className="text-[#F3F6FA] font-semibold">
                      {guest.username}
                    </strong>
                  </span>
                  {guest.recoveryCode ? (
                    <button
                      type="button"
                      onClick={copyRecovery}
                      className="inline-flex items-center gap-1.5 font-mono text-[#E0B341] hover:text-[#ECC35A] transition-colors cursor-pointer"
                      title="Copy your guest recovery code"
                    >
                      {copiedCode ? (
                        <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{guest.recoveryCode}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openModal('auth')}
                      className="text-[#A3B2C6] hover:text-[#F3F6FA] underline underline-offset-4 transition-colors cursor-pointer"
                    >
                      Recovery code
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onLogoutGuest}
                    className="inline-flex items-center gap-1 text-[#8899AE] hover:text-[#F3F6FA] transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Switch guest</span>
                  </button>
                </div>
              ) : (
                <div className="pt-3 border-t border-[#222E3E] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#8899AE]">
                  <span>Free guest play</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('recover');
                      setModalIntent('auth');
                      setModalOpen(true);
                    }}
                    className="text-[#A3B2C6] hover:text-[#F3F6FA] underline underline-offset-4 transition-colors cursor-pointer"
                  >
                    Have a recovery code?
                  </button>
                </div>
              )}
            </div>

            {/* Right static broadcast preview */}
            <div className="lg:col-span-6">
              <LiveAuctionPreview />
            </div>
          </div>
        </div>
      </section>

      {/* HOW IT WORKS — 3 concise steps */}
      <section
        id="how-to-play"
        className="scroll-mt-20 border-b border-[#222E3E]"
      >
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-14 sm:py-16">
          <div className="max-w-xl mb-10">
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#F3F6FA]">
              How it works
            </h2>
            <p className="text-sm text-[#A3B2C6] mt-2 leading-relaxed">
              Go from lobby to final squad report in three straightforward steps.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 lg:gap-10">
            {HOW_IT_WORKS_STEPS.map((step) => (
              <div
                key={step.num}
                className="pt-5 border-t border-[#222E3E] space-y-2.5"
              >
                <div className="font-display text-2xl font-bold text-[#8899AE] tabular-nums leading-none">
                  {step.num}
                </div>
                <h3 className="text-base font-semibold text-[#F3F6FA]">
                  {step.title}
                </h3>
                <p className="text-sm text-[#A3B2C6] leading-relaxed">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FEATURES — scannable 6-item grid without heavy card boxes */}
      <section className="border-b border-[#222E3E] bg-[#0E141D]/50">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-14 sm:py-16">
          <div className="max-w-xl mb-10">
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#F3F6FA]">
              Built for live auction strategy
            </h2>
            <p className="text-sm text-[#A3B2C6] mt-2 leading-relaxed">
              Every tool you need to run a fast, fair mock auction on desktop or mobile.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-8">
            {FEATURES.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-lg bg-[#121923] border border-[#222E3E] flex items-center justify-center shrink-0 mt-0.5">
                    <Icon className="w-4 h-4 text-[#A3B2C6]" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-[#F3F6FA]">
                      {item.title}
                    </h3>
                    <p className="text-sm text-[#A3B2C6] leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* COMPACT FRANCHISE OVERVIEW — one bordered surface, scannable 2-col table */}
      <section className="border-b border-[#222E3E]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-14 sm:py-16">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#F3F6FA]">
                IPL 2027 franchises
              </h2>
              <p className="text-sm text-[#A3B2C6] mt-1.5">
                Remaining purses and retained squad sizes. Select any team to inspect its roster.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenPlayers}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#A3B2C6] hover:text-[#F3F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto min-h-[44px]"
            >
              <span>Browse player database</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="bg-[#121923] border border-[#222E3E] rounded-xl overflow-hidden">
            {franchises.length === 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 divide-y divide-[#222E3E]">
                {Array.from({ length: 10 }).map((_, idx) => (
                  <div
                    key={idx}
                    className={`px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 ${
                      idx % 2 === 1 ? 'lg:border-l lg:border-[#222E3E]' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Skeleton className="w-8 h-8 rounded-md" />
                      <div className="space-y-1.5">
                        <Skeleton className="h-4 w-36" />
                        <Skeleton className="h-3 w-24" />
                      </div>
                    </div>
                    <Skeleton className="h-4 w-20" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2">
                {franchises.map((f, idx) => {
                  const summary = franchiseSquads.find((s) => s.code === f.code);
                  const liveFranchise =
                    room && room.status !== 'LOBBY' ? room.franchises[f.code] : null;
                  const liveCounts =
                    liveFranchise && room
                      ? getEffectiveSquadCounts(liveFranchise, room.rules)
                      : null;
                  const displayPurse = liveFranchise
                    ? liveFranchise.remainingPurseLakhs
                    : summary?.remainingPurseLakhs ??
                      (f.officialPurseLakhs ?? f.initialPurseLakhs);
                  const totalSquad = liveCounts
                    ? liveCounts.effectiveSquadSize
                    : summary?.totalSquadSize ?? 0;
                  const maxSquad = room
                    ? room.rules.maxSquadSize
                    : summary?.maxSquadSize ?? 25;
                  const overseasCount = liveCounts
                    ? liveCounts.effectiveOverseasCount
                    : summary?.overseasCount ?? 0;
                  const maxOverseas = room
                    ? room.rules.maxOverseas
                    : summary?.maxOverseas ?? 8;

                  const isRightCol = idx % 2 === 1;
                  const hasTopBorderMobile = idx > 0;
                  const hasTopBorderDesktop = idx >= 2;

                  return (
                    <button
                      key={f.code}
                      type="button"
                      onClick={() => onSelectFranchiseSquad(f.code)}
                      className={[
                        'w-full text-left px-4 sm:px-5 py-3.5 min-h-[64px] flex items-center justify-between gap-3',
                        'hover:bg-[#182230] transition-colors cursor-pointer group',
                        hasTopBorderMobile ? 'border-t border-[#222E3E]' : '',
                        !hasTopBorderDesktop ? 'lg:border-t-0' : '',
                        isRightCol ? 'lg:border-l lg:border-[#222E3E]' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <FranchiseCrest
                          code={f.code}
                          primaryColor={f.primaryColor}
                          secondaryColor={f.secondaryColor}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#F3F6FA] group-hover:text-white truncate">
                            {f.name}
                          </div>
                          <div className="text-xs text-[#8899AE] tabular-nums mt-0.5">
                            Squad {totalSquad}/{maxSquad} · Overseas {overseasCount}/{maxOverseas}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <div className="text-sm sm:text-[15px] font-semibold text-[#F3F6FA] tabular-nums">
                            {formatINR(displayPurse)}
                          </div>
                          <div className="text-[11px] text-[#8899AE]">
                            {liveFranchise ? 'Remaining' : 'Purse'}
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#8899AE] group-hover:text-[#F3F6FA] transition-colors shrink-0" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* RECENT COMPLETED AUCTIONS */}
      <section className="max-w-[1280px] mx-auto px-4 sm:px-6 py-14 sm:py-16">
        <div className="flex items-end justify-between gap-4 mb-6">
          <div>
            <h2 className="font-display text-3xl font-bold tracking-tight text-[#F3F6FA]">
              Recent results
            </h2>
            <p className="text-sm text-[#A3B2C6] mt-1">
              Completed auctions saved with final rosters and spending breakdowns.
            </p>
          </div>
          {completedAuctions.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenResults()}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#A3B2C6] hover:text-[#F3F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[44px]"
            >
              <span>View all</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>

        {completedAuctions.length === 0 ? (
          <EmptyState
            icon={<Trophy className="w-7 h-7" />}
            title="No completed auctions yet"
            description="Finish a solo or multiplayer auction to view squad summaries, top buys, and shareable result cards here."
            action={
              <Button variant="secondary" size="sm" onClick={() => openModal('solo')}>
                Start solo auction
              </Button>
            }
          />
        ) : (
          <div className="bg-[#121923] border border-[#222E3E] rounded-xl divide-y divide-[#222E3E] overflow-hidden">
            {completedAuctions.slice(0, 4).map((auc) => (
              <button
                key={auc.id}
                type="button"
                onClick={() => onOpenResults(auc.id)}
                className="w-full text-left px-4 sm:px-5 py-4 hover:bg-[#182230] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer group"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-sm font-semibold text-[#F3F6FA] truncate">
                      {auc.roomName}
                    </span>
                    <Badge tone="neutral">{auc.mode === 'SOLO' ? 'Solo' : 'Multiplayer'}</Badge>
                    <span className="font-mono text-xs text-[#8899AE]">
                      {auc.roomCode}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#A3B2C6] tabular-nums">
                    <span>{auc.totalPlayersSold} sold</span>
                    <span aria-hidden="true" className="text-[#314258]">·</span>
                    <span>Total spend {formatINR(auc.totalSpendLakhs)}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  {auc.topBuyPlayerName && (
                    <div className="text-left sm:text-right">
                      <div className="text-[11px] text-[#8899AE]">Top buy</div>
                      <div className="text-xs font-medium text-[#F3F6FA] tabular-nums">
                        {auc.topBuyPlayerName} ({auc.topBuyFranchise}){' '}
                        <span className="font-semibold text-[#E0B341]">
                          {formatINR(auc.topBuyPriceLakhs)}
                        </span>
                      </div>
                    </div>
                  )}
                  <ChevronRight className="w-4 h-4 text-[#8899AE] group-hover:text-[#F3F6FA] transition-colors shrink-0" />
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* QUICK LAUNCH & GUEST PASS MODAL */}
      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={modalTitle}
        subtitle={modalSubtitle}
        maxWidthClass={guest && modalIntent === 'solo' ? 'max-w-xl' : 'max-w-md'}
      >
        {!guest ? (
          <div className="space-y-4">
            <Tabs
              ariaLabel="Guest entry options"
              fullWidth
              value={authTab}
              onChange={(val) => {
                setAuthTab(val);
                setError(null);
              }}
              options={[
                { value: 'new', label: 'New guest' },
                { value: 'recover', label: 'Recovery code' },
                { value: 'join', label: 'Join / rejoin' },
              ]}
            />

            {sessionNotice && (
              <div className="text-xs text-[#FBBF24] bg-[#E0B341]/10 border border-[#E0B341]/35 rounded-lg px-3 py-2.5 flex items-start justify-between gap-2">
                <span className="leading-relaxed">{sessionNotice}</span>
                <button
                  type="button"
                  onClick={onClearSessionNotice}
                  className="text-[#A3B2C6] hover:text-[#F3F6FA] shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {pendingRoomCode && (
              <div className="text-xs text-[#F3F6FA] bg-[#15803D]/15 border border-[#15803D]/40 rounded-lg px-3 py-2.5 flex items-center justify-between gap-2">
                <span>
                  Room <strong className="font-mono text-[#34D399]">{pendingRoomCode}</strong>{' '}
                  ready — enter a name or recovery code to join.
                </span>
                <button
                  type="button"
                  onClick={onClearPendingRoom}
                  className="text-[#A3B2C6] hover:text-[#F3F6FA] shrink-0 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            {authTab === 'new' && (
              <form onSubmit={handleEnter} className="space-y-4">
                <Input
                  id="guest-username"
                  label="Display name"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. Vikram, Coach Priya"
                  maxLength={28}
                  required
                  autoFocus
                  helperText="Your session stays signed in automatically, plus you get a recovery code for another browser."
                  error={error}
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={loading === 'enter'}
                  disabled={username.trim().length < 2}
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>
                    {pendingRoomCode
                      ? `Continue & join ${pendingRoomCode}`
                      : 'Continue as guest'}
                  </span>
                </Button>
              </form>
            )}

            {authTab === 'recover' && (
              <form onSubmit={handleRecover} className="space-y-4">
                <Input
                  id="recovery-code"
                  label="Guest recovery code"
                  type="text"
                  monospace
                  value={recoveryInput}
                  onChange={(e) => setRecoveryInput(e.target.value.toUpperCase())}
                  placeholder="CA27-XXXX-XXXX"
                  required
                  autoFocus
                  helperText="Paste your saved recovery code to restore your manager pass and active room."
                  error={error}
                />
                <Button
                  type="submit"
                  variant="accent"
                  size="lg"
                  fullWidth
                  loading={loading === 'recover'}
                  disabled={!recoveryInput.trim()}
                >
                  <KeyRound className="w-4 h-4 shrink-0" />
                  <span>
                    {pendingRoomCode
                      ? `Recover & join ${pendingRoomCode}`
                      : 'Reconnect session'}
                  </span>
                </Button>
              </form>
            )}

            {authTab === 'join' && (
              <form onSubmit={handleJoin} className="space-y-4">
                <Input
                  id="guest-join-code"
                  label="Room code"
                  type="text"
                  monospace
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="6-char code (e.g. IPL27A)"
                  maxLength={8}
                  required
                  autoFocus
                  helperText="Enter a room code to join a room or rejoin an auction you stepped away from. Use Recovery code if you switched browsers."
                  error={error}
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={loading === 'join'}
                  disabled={!joinCode.trim()}
                >
                  <LogIn className="w-4 h-4 shrink-0" />
                  <span>Continue to room</span>
                </Button>
              </form>
            )}
          </div>
        ) : modalIntent === 'solo' ? (
          <div className="space-y-5">
            {error && (
              <p className="text-xs text-[#F87171] bg-[#B91C1C]/15 border border-[#B91C1C]/40 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            {/* Franchise picker grid */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#A3B2C6]">Select your franchise</span>
                <span className="text-[#8899AE]">1 human vs 9 AI desks</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[280px] overflow-y-auto pr-0.5">
                {franchises.map((f) => {
                  const selected = soloFranchise === f.code;
                  const activePurse =
                    dataMode === 'OFFICIAL'
                      ? (f.officialPurseLakhs ?? f.initialPurseLakhs)
                      : f.initialPurseLakhs;
                  return (
                    <button
                      key={f.code}
                      type="button"
                      onClick={() => setSoloFranchise(f.code)}
                      className={[
                        'text-left px-3 py-2.5 min-h-[52px] rounded-xl border transition-colors flex items-center justify-between gap-2.5 cursor-pointer',
                        selected
                          ? 'bg-[#182230] border-[#E0B341]'
                          : 'bg-[#0B1017] border-[#222E3E] hover:border-[#314258]',
                      ].join(' ')}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FranchiseCrest
                          code={f.code}
                          primaryColor={f.primaryColor}
                          secondaryColor={f.secondaryColor}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F3F6FA] truncate">
                            {f.name}
                          </div>
                          <div className="text-[11px] text-[#8899AE] tabular-nums">
                            {formatINR(activePurse)}
                          </div>
                        </div>
                      </div>
                      {selected && (
                        <Check className="w-4 h-4 text-[#E0B341] shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dataset mode */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#A3B2C6]">Auction mode</span>
                <span className="text-[#8899AE]">
                  {dataMode === 'OFFICIAL'
                    ? 'Official 2027 squads & pool'
                    : 'Includes custom simulator pool'}
                </span>
              </div>
              <Tabs
                ariaLabel="Auction dataset mode"
                fullWidth
                value={dataMode}
                onChange={setDataMode}
                options={[
                  { value: 'OFFICIAL', label: 'Official 2027' },
                  { value: 'CUSTOM_SIMULATOR', label: 'Custom simulator' },
                ]}
              />
            </div>

            <Button
              variant="primary"
              size="lg"
              fullWidth
              loading={loading === 'solo'}
              onClick={handleStartSolo}
            >
              <span>Launch solo auction</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Button>

            <div className="pt-3 border-t border-[#222E3E] flex items-center justify-between text-xs text-[#8899AE]">
              <span>
                Playing as <strong className="text-[#F3F6FA]">{guest.username}</strong>
              </span>
              <button
                type="button"
                onClick={() => setModalIntent('room')}
                className="text-[#A3B2C6] hover:text-[#F3F6FA] underline underline-offset-4 cursor-pointer"
              >
                Play with friends instead
              </button>
            </div>
          </div>
        ) : modalIntent === 'room' ? (
          <div className="space-y-5">
            <Tabs
              ariaLabel="Multiplayer room options"
              fullWidth
              value={roomTab}
              onChange={(val) => {
                setRoomTab(val);
                setError(null);
              }}
              options={[
                { value: 'create', label: 'Create room' },
                { value: 'join', label: 'Join or rejoin' },
              ]}
            />

            {roomTab === 'create' ? (
              <form onSubmit={handleCreateMultiplayer} className="space-y-4">
                <Input
                  id="multi-room-name"
                  label="Room name (optional)"
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="e.g. Friday Night IPL Draft"
                  maxLength={48}
                  autoFocus
                  error={error}
                />

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#A3B2C6]">Auction mode</span>
                    <span className="text-[#8899AE]">
                      {dataMode === 'OFFICIAL'
                        ? 'Official 2027 squads & pool'
                        : 'Includes custom simulator pool'}
                    </span>
                  </div>
                  <Tabs
                    ariaLabel="Multiplayer dataset mode"
                    fullWidth
                    value={dataMode}
                    onChange={setDataMode}
                    options={[
                      { value: 'OFFICIAL', label: 'Official 2027' },
                      { value: 'CUSTOM_SIMULATOR', label: 'Custom simulator' },
                    ]}
                  />
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={loading === 'multi'}
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span>Create private room</span>
                </Button>
              </form>
            ) : (
              <form onSubmit={handleJoin} className="space-y-4">
                <Input
                  id="signed-in-join-code"
                  label="6-character room code"
                  type="text"
                  monospace
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="e.g. IPL27A"
                  maxLength={8}
                  required
                  autoFocus
                  helperText="Enter a code to join an open lobby, join a room with late joins enabled, or rejoin your reserved team."
                  error={error}
                />

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={loading === 'join'}
                  disabled={!joinCode.trim()}
                >
                  <LogIn className="w-4 h-4 shrink-0" />
                  <span>Join / rejoin room</span>
                </Button>
              </form>
            )}

            <div className="pt-3 border-t border-[#222E3E] flex items-center justify-between text-xs text-[#8899AE]">
              <span>
                Playing as <strong className="text-[#F3F6FA]">{guest.username}</strong>
              </span>
              <button
                type="button"
                onClick={() => setModalIntent('solo')}
                className="text-[#A3B2C6] hover:text-[#F3F6FA] underline underline-offset-4 cursor-pointer"
              >
                Start solo auction
              </button>
            </div>
          </div>
        ) : (
          /* Guest Pass modal when clicking guest name in navbar */
          <div className="space-y-4">
            <div className="bg-[#0B1017] border border-[#222E3E] rounded-xl p-4 space-y-2">
              <div className="text-xs text-[#8899AE]">Signed in as guest</div>
              <div className="font-display text-2xl font-bold text-[#F3F6FA]">
                {guest.username}
              </div>
              <div className="text-xs font-mono text-[#8899AE]">
                ID: {guest.guestId}
              </div>
            </div>

            {error && (
              <p className="text-xs text-[#F87171] bg-[#B91C1C]/15 border border-[#B91C1C]/40 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <div className="space-y-2">
              <div className="text-xs font-medium text-[#A3B2C6]">Recovery code</div>
              {guest.recoveryCode ? (
                <button
                  type="button"
                  onClick={copyRecovery}
                  className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#0B1017] border border-[#222E3E] hover:border-[#E0B341] rounded-xl flex items-center justify-between gap-2 font-mono text-sm text-[#E0B341] transition-colors cursor-pointer"
                >
                  <span>{guest.recoveryCode}</span>
                  <span className="inline-flex items-center gap-1 text-xs font-sans font-medium text-[#A3B2C6]">
                    {copiedCode ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </span>
                </button>
              ) : (
                <Button
                  variant="secondary"
                  fullWidth
                  loading={loading === 'rotate'}
                  onClick={handleRotateCode}
                >
                  <RefreshCw className="w-4 h-4 shrink-0" />
                  <span>Generate new recovery code</span>
                </Button>
              )}
              <p className="text-xs text-[#8899AE] leading-relaxed">
                Keep this code handy if you want to restore your guest session on another
                browser or device.
              </p>
            </div>

            <div className="pt-3 border-t border-[#222E3E] flex items-center justify-between gap-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setModalIntent('solo')}
              >
                Start solo auction
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  await onLogoutGuest();
                  setModalOpen(false);
                }}
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Switch guest</span>
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
