import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AuctionRules,
  CompletedAuctionSummary,
  DataMode,
  Franchise,
  FranchiseCode,
  FranchiseSquadSummary,
  GuestSession,
  HostRole,
  Player,
  RejoinableRoomSummary,
  RoomState,
} from './shared/types.ts';
import { api, ApiError } from './lib/api.ts';
import { AboutView } from './components/AboutView.tsx';
import { AdminDashboardView } from './components/AdminDashboardView.tsx';
import { FranchiseSquadView } from './components/FranchiseSquadView.tsx';
import { HomeLaunchRequest, HomeView, LaunchModalIntent } from './components/HomeView.tsx';
import { LiveAuctionView } from './components/LiveAuctionView.tsx';
import { LobbyView } from './components/LobbyView.tsx';
import { NotFoundView } from './components/NotFoundView.tsx';
import { PlayerDatabaseView } from './components/PlayerDatabaseView.tsx';
import { ResultsView } from './components/ResultsView.tsx';
import { SocialLinks } from './components/SocialLinks.tsx';
import { BrandLogo, Button, ErrorState, ToastProvider } from './components/ui/index.ts';

type AppView =
  | 'HOME'
  | 'FRANCHISES'
  | 'ROOM'
  | 'PLAYERS'
  | 'RESULTS'
  | 'ABOUT'
  | 'ADMIN'
  | 'NOT_FOUND';

const DEFAULT_RULES: AuctionRules = {
  maxSquadSize: 25,
  maxOverseas: 8,
  countdownSeconds: 10,
  minSquadSize: 18,
  bidIncrementLowLakhs: 10,
  bidIncrementMidLakhs: 25,
  bidIncrementHighLakhs: 50,
  aiDecisionSpeedMs: 1400,
};

function syncRoomQueryParam(code: string | null) {
  try {
    const url = new URL(window.location.href);
    if (code) {
      url.searchParams.set('room', code.trim().toUpperCase());
    } else {
      url.searchParams.delete('room');
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history errors in restricted sandbox environments
  }
}

function readRoomQueryParam(): string | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('room');
    const clean = raw?.trim().toUpperCase() || '';
    return clean.length >= 4 && clean.length <= 8 ? clean : null;
  } catch {
    return null;
  }
}

function isAdminRoutePath(): boolean {
  try {
    const pathname = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (pathname === '/control-room' || pathname === '/admin') return true;
    const params = new URLSearchParams(window.location.search);
    return params.get('admin') === '1';
  } catch {
    return false;
  }
}

function isAboutRoutePath(): boolean {
  try {
    const pathname = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    return pathname === '/about';
  } catch {
    return false;
  }
}

function isUnknownRoutePath(): boolean {
  try {
    const raw = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    const pathname = raw === '' ? '/' : raw;
    if (pathname === '/' || pathname === '/about' || pathname === '/admin' || pathname === '/control-room') {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function resolveInitialViewFromLocation(): AppView {
  if (isAdminRoutePath()) return 'ADMIN';
  if (isAboutRoutePath()) return 'ABOUT';
  if (isUnknownRoutePath()) return 'NOT_FOUND';
  return 'HOME';
}

function syncPublicPathname(
  targetPath: '/' | '/about',
  usePush = false,
  targetHash = ''
) {
  try {
    const url = new URL(window.location.href);
    const currentPath = url.pathname.replace(/\/+$/, '').toLowerCase() || '/';
    let changed = false;

    if (currentPath !== targetPath) {
      url.pathname = targetPath;
      changed = true;
    }
    if (url.hash !== targetHash) {
      url.hash = targetHash;
      changed = true;
    }
    if (url.searchParams.has('admin')) {
      url.searchParams.delete('admin');
      changed = true;
    }
    if (targetPath === '/about' && url.searchParams.has('room')) {
      url.searchParams.delete('room');
      changed = true;
    }

    if (changed) {
      if (usePush) {
        window.history.pushState({}, '', url.toString());
      } else {
        window.history.replaceState({}, '', url.toString());
      }
    }
  } catch {
    // Ignore history errors in restricted sandbox environments
  }
}

function clearAdminRoutePathIfPresent() {
  syncPublicPathname('/', false);
}

export default function App() {
  const [view, setView] = useState<AppView>(() => resolveInitialViewFromLocation());
  const [notFoundPath, setNotFoundPath] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  // Guest identity restored from server-verified HttpOnly cookie (never stored in localStorage)
  const [guest, setGuest] = useState<GuestSession | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(null);
  const [adminAuthenticated, setAdminAuthenticated] = useState(false);

  const [franchises, setFranchises] = useState<Franchise[]>([]);
  const [franchiseSquads, setFranchiseSquads] = useState<FranchiseSquadSummary[]>([]);
  const [squadsDataMode, setSquadsDataMode] = useState<DataMode>('OFFICIAL');
  const [selectedFranchiseCode, setSelectedFranchiseCode] = useState<FranchiseCode>('CSK');
  const [players, setPlayers] = useState<Player[]>([]);
  const [rules, setRules] = useState<AuctionRules>(DEFAULT_RULES);
  const [completedAuctions, setCompletedAuctions] = useState<CompletedAuctionSummary[]>([]);
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null);
  const [publicDataLoading, setPublicDataLoading] = useState(true);
  const [publicDataError, setPublicDataError] = useState<string | null>(null);

  const [room, setRoom] = useState<RoomState | null>(null);
  const [rejoinableRoom, setRejoinableRoom] = useState<RejoinableRoomSummary | null>(null);
  const [rejoinNotice, setRejoinNotice] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [bidError, setBidError] = useState<string | null>(null);
  const [launchRequest, setLaunchRequest] = useState<HomeLaunchRequest | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadPublicData = useCallback(async (modeOverride?: DataMode) => {
    const modeToUse = modeOverride ?? squadsDataMode;
    setPublicDataLoading(true);
    try {
      const [fRes, sRes, pRes, rRes, cRes] = await Promise.all([
        api.getFranchises(),
        api.getFranchiseSquads(modeToUse),
        api.getPlayers(),
        api.getRules(),
        api.listCompletedAuctions(),
      ]);
      setFranchises(fRes.franchises);
      setFranchiseSquads(sRes.squads);
      setPlayers(pRes.players);
      setRules(rRes.rules);
      setCompletedAuctions(cRes.auctions);
      setPublicDataError(null);
    } catch (err) {
      setPublicDataError(
        err instanceof Error ? err.message : 'Unable to reach the Cricket Arena server.'
      );
    } finally {
      setPublicDataLoading(false);
    }
  }, [squadsDataMode]);

  useEffect(() => {
    loadPublicData();
  }, [loadPublicData]);

  // Keep page <title> and <meta name="description"> synced to the active view
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const metaByView: Record<AppView, { title: string; description: string }> = {
      HOME: {
        title: 'Cricket Arena – IPL Auction 2027',
        description:
          'Run a live IPL 2027 mock auction solo against 9 AI desks or in multiplayer rooms with friends. Manage purses, retained squads, and overseas slots.',
      },
      FRANCHISES: {
        title: `${selectedFranchiseCode} Squad & Purse – Cricket Arena`,
        description:
          'Inspect all 10 IPL 2027 franchise squads, remaining purses, open squad slots, overseas slots, and retained cores.',
      },
      PLAYERS: {
        title: 'IPL 2027 Players Directory – Cricket Arena',
        description:
          'Search and filter the full IPL 2027 player pool by auction set, role, franchise, base price, and capped status.',
      },
      RESULTS: {
        title: 'Auction Results & Squad Reports – Cricket Arena',
        description:
          'Review completed IPL 2027 auction squads, top buys, unsold lots, full bid logs, shareable squad cards, and CSV exports.',
      },
      ABOUT: {
        title: 'About & How to Play – Cricket Arena',
        description:
          'Learn how to play Cricket Arena IPL Auction 2027, review auction rules and data sources, or contact us.',
      },
      ROOM: {
        title: room
          ? `${room.status === 'LOBBY' ? 'Lobby' : 'Live Auction'} (${room.code}) – Cricket Arena`
          : 'Live Auction Room – Cricket Arena',
        description:
          'Live IPL 2027 auction room with real-time bidding, 10-second countdown, Skip option, auctioneer voice, and purse tracking.',
      },
      ADMIN: {
        title: 'Control Room – Cricket Arena',
        description: 'Administrator dashboard for managing IPL 2027 players, purses, and rules.',
      },
      NOT_FOUND: {
        title: 'Page Not Found – Cricket Arena',
        description: 'The requested Cricket Arena page could not be found.',
      },
    };

    const meta = metaByView[view];
    document.title = meta.title;
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) {
      descEl.setAttribute('content', meta.description);
    }
  }, [view, selectedFranchiseCode, room?.code, room?.status]);

  // Automatically restore guest session and active room on page load / refresh
  useEffect(() => {
    let cancelled = false;

    const restoreSession = async () => {
      const urlRoomCode = readRoomQueryParam();
      try {
        const me = await api.getGuestSession();
        if (cancelled) return;

        if (me.authenticated && me.session) {
          setGuest(me.session);
          setSessionNotice(null);
          setRejoinableRoom(me.rejoinableRoom ?? null);

          if (urlRoomCode) {
            try {
              const joined = await api.joinRoom(urlRoomCode);
              if (cancelled) return;
              setClockOffsetMs(Date.now() - joined.room.serverTime);
              setRoom(joined.room);
              setRejoinableRoom(null);
              setRejoinNotice(null);
              syncRoomQueryParam(joined.room.code);
              setView('ROOM');
              return;
            } catch {
              // URL room no longer exists; fall back to any active room for this guest
              syncRoomQueryParam(null);
            }
          }

          if (me.activeRoom && !isAdminRoutePath() && !isAboutRoutePath() && !isUnknownRoutePath()) {
            setClockOffsetMs(Date.now() - me.activeRoom.serverTime);
            setRoom(me.activeRoom);
            setRejoinableRoom(null);
            syncRoomQueryParam(me.activeRoom.code);
            setView('ROOM');
          }
        } else {
          if (me.sessionExpired) {
            setSessionNotice(
              'Your previous guest session expired or was recovered in another browser. Reconnect with your Recovery Code or enter as a new guest.'
            );
          }

          if (urlRoomCode) {
            try {
              const check = await api.checkRoom(urlRoomCode);
              if (!cancelled) {
                if (check.exists && check.status !== 'COMPLETED') {
                  setPendingRoomCode(urlRoomCode);
                } else {
                  syncRoomQueryParam(null);
                }
              }
            } catch {
              // ignore room check error during boot
            }
          }
        }
      } catch {
        // Server unreachable during boot; allow user to proceed manually
      } finally {
        if (!cancelled) {
          setSessionLoading(false);
        }
      }
    };

    restoreSession();

    const handlePopState = () => {
      const nextView = resolveInitialViewFromLocation();
      if (nextView === 'NOT_FOUND') {
        setNotFoundPath(window.location.pathname);
      }
      setView(nextView);
    };
    window.addEventListener('popstate', handlePopState);

    return () => {
      cancelled = true;
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const navigatePublicView = useCallback((next: Exclude<AppView, 'ADMIN' | 'NOT_FOUND'>) => {
    if (next === 'ABOUT') {
      syncPublicPathname('/about', true);
    } else {
      syncPublicPathname('/', isAboutRoutePath() || isUnknownRoutePath());
    }
    setView(next);
  }, []);

  const handleGuestSessionExpired = useCallback(
    (attemptedRoomCode?: string | null) => {
      setGuest(null);
      setRoom(null);
      setRejoinableRoom(null);
      setBidError(null);
      if (attemptedRoomCode) {
        setPendingRoomCode(attemptedRoomCode.trim().toUpperCase());
      }
      setSessionNotice(
        'Your guest session expired or was rotated in another window. Reconnect using your Recovery Code or enter as a new guest.'
      );
      setView('HOME');
    },
    []
  );

  const handleOpenFranchiseSquad = (code: FranchiseCode) => {
    setSelectedFranchiseCode(code);
    setView('FRANCHISES');
    loadPublicData();
  };

  const handleChangeSquadsDataMode = (mode: DataMode) => {
    setSquadsDataMode(mode);
    loadPublicData(mode);
  };

  const handleRoomUnavailable = useCallback((message?: string) => {
    setRoom(null);
    setRejoinableRoom(null);
    setBidError(null);
    setWsConnected(false);
    syncRoomQueryParam(null);
    setSessionNotice(
      message ||
        'This auction room has ended or is no longer available on the server.'
    );
    setView('HOME');
  }, []);

  // Real-time WebSocket subscription for active room (authenticated automatically via HttpOnly cookie)
  useEffect(() => {
    const roomCode = room?.code;
    const guestId = guest?.guestId;

    if (!roomCode || !guestId) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsConnected(false);
      return;
    }

    let stopped = false;
    let reconnectAttempt = 0;

    const connect = () => {
      if (stopped) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (stopped) return;
        setWsConnected(true);
        ws.send(JSON.stringify({ type: 'room:subscribe', roomCode }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.type === 'room:state' && msg.state) {
            reconnectAttempt = 0;
            const nextState = msg.state as RoomState;
            setClockOffsetMs(Date.now() - nextState.serverTime);
            setRoom(nextState);
            setBidError(null);
            if (nextState.status === 'COMPLETED') {
              loadPublicData();
            }
          } else if (msg.type === 'bid:rejected') {
            setBidError(msg.error || 'Bid rejected by server.');
          } else if (msg.type === 'auth:expired') {
            stopped = true;
            if (reconnectTimerRef.current) {
              clearTimeout(reconnectTimerRef.current);
              reconnectTimerRef.current = null;
            }
            ws.close();
            handleGuestSessionExpired(roomCode);
          } else if (msg.type === 'error') {
            const errText = String(msg.error || '');
            const isRoomGone =
              msg.code === 'ROOM_NOT_FOUND' ||
              msg.code === 'ROOM_ACCESS_DENIED' ||
              /room not found|join the room/i.test(errText);
            if (isRoomGone) {
              stopped = true;
              if (reconnectTimerRef.current) {
                clearTimeout(reconnectTimerRef.current);
                reconnectTimerRef.current = null;
              }
              ws.close();
              handleRoomUnavailable(
                msg.code === 'ROOM_NOT_FOUND' || /room not found/i.test(errText)
                  ? `Auction room ${roomCode} has ended or is no longer available on the server.`
                  : errText || `Unable to reconnect to room ${roomCode}.`
              );
            }
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!stopped) {
          const delayMs = Math.min(15000, 1500 * Math.pow(2, reconnectAttempt));
          reconnectAttempt += 1;
          if (reconnectTimerRef.current) {
            clearTimeout(reconnectTimerRef.current);
          }
          reconnectTimerRef.current = setTimeout(connect, delayMs);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      stopped = true;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [room?.code, guest?.guestId, loadPublicData, handleGuestSessionExpired, handleRoomUnavailable]);

  // Handlers
  const handleEnterGuest = async (username: string) => {
    const res = await api.enterAsGuest(username);
    setGuest(res.session);
    setSessionNotice(null);

    if (pendingRoomCode) {
      const code = pendingRoomCode;
      try {
        const joined = await api.joinRoom(code);
        setPendingRoomCode(null);
        setClockOffsetMs(Date.now() - joined.room.serverTime);
        setRoom(joined.room);
        syncRoomQueryParam(joined.room.code);
        setView('ROOM');
      } catch (err) {
        setPendingRoomCode(null);
        throw err;
      }
    }
  };

  const handleRecoverGuest = async (recoveryCode: string) => {
    const res = await api.recoverGuest(recoveryCode);
    setGuest(res.session);
    setSessionNotice(null);

    if (pendingRoomCode) {
      const code = pendingRoomCode;
      try {
        const joined = await api.joinRoom(code);
        setPendingRoomCode(null);
        setClockOffsetMs(Date.now() - joined.room.serverTime);
        setRoom(joined.room);
        syncRoomQueryParam(joined.room.code);
        setView('ROOM');
        return;
      } catch (err) {
        setPendingRoomCode(null);
        throw err;
      }
    }

    if (res.activeRoom) {
      setClockOffsetMs(Date.now() - res.activeRoom.serverTime);
      setRoom(res.activeRoom);
      setRejoinableRoom(null);
      setRejoinNotice(null);
      syncRoomQueryParam(res.activeRoom.code);
      setView('ROOM');
    }
  };

  const handleRotateRecoveryCode = async () => {
    try {
      const res = await api.rotateRecoveryCode();
      setGuest((prev) => (prev ? { ...prev, recoveryCode: res.recoveryCode } : prev));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleGuestSessionExpired(room?.code);
        return;
      }
      throw err;
    }
  };

  const handleLogoutGuest = async () => {
    await api.logoutGuest().catch(() => {});
    setGuest(null);
    setRoom(null);
    setRejoinableRoom(null);
    setRejoinNotice(null);
    setPendingRoomCode(null);
    setSessionNotice(null);
    syncRoomQueryParam(null);
    setView('HOME');
  };

  const handleCreateRoom = async (
    mode: 'SOLO' | 'MULTIPLAYER',
    name?: string,
    franchiseCode?: FranchiseCode,
    dataMode: DataMode = 'OFFICIAL'
  ) => {
    if (!guest) return;
    try {
      const res = await api.createRoom({
        mode,
        dataMode,
        name,
        franchiseCode,
      });
      setClockOffsetMs(Date.now() - res.room.serverTime);
      setRoom(res.room);
      setRejoinableRoom(null);
      setRejoinNotice(null);
      syncRoomQueryParam(res.room.code);
      setView('ROOM');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleGuestSessionExpired(null);
        return;
      }
      throw err;
    }
  };

  const handleJoinRoom = async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    // Always verify room existence first so invalid room codes never trigger auth errors
    const check = await api.checkRoom(code);
    if (!check.exists) {
      throw new Error('Room not found. Check the 6-character room code.');
    }
    if (check.status === 'COMPLETED') {
      throw new Error('This auction room has already completed.');
    }

    // If client state has no guest yet, verify if a valid HttpOnly session cookie exists
    let activeGuest = guest;
    if (!activeGuest) {
      const me = await api.getGuestSession();
      if (me.authenticated && me.session) {
        activeGuest = me.session;
        setGuest(me.session);
        setSessionNotice(null);
      } else {
        setPendingRoomCode(code);
        if (me.sessionExpired) {
          setSessionNotice(
            'Your previous guest session expired. Reconnect with your Recovery Code to reclaim your seat, or enter a Display Name to join as a new guest.'
          );
        }
        return;
      }
    }

    try {
      const res = await api.joinRoom(code);
      setPendingRoomCode(null);
      setClockOffsetMs(Date.now() - res.room.serverTime);
      setRoom(res.room);
      setRejoinableRoom(null);
      setRejoinNotice(null);
      syncRoomQueryParam(res.room.code);
      setView('ROOM');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleGuestSessionExpired(code);
        return;
      }
      throw err;
    }
  };

  const handleSelectFranchise = async (franchiseCode: FranchiseCode) => {
    if (!guest || !room) return;
    try {
      const res = await api.selectFranchise(room.code, franchiseCode);
      setRoom(res.room);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleGuestSessionExpired(room.code);
        return;
      }
      throw err;
    }
  };

  const handleToggleReady = async (isReady: boolean) => {
    if (!guest || !room) return;
    try {
      const res = await api.setReady(room.code, isReady);
      setRoom(res.room);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleGuestSessionExpired(room.code);
        return;
      }
      throw err;
    }
  };

  const handleUpdateRoomSettings = async (settings: {
    allowSkip?: boolean;
    allowLateJoin?: boolean;
    hostRole?: HostRole;
  }) => {
    if (!guest || !room) return;
    try {
      const res = await api.updateRoomSettings(room.code, settings);
      setRoom(res.room);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleGuestSessionExpired(room.code);
        return;
      }
      throw err;
    }
  };

  const handleTransferHost = async (targetGuestId: string) => {
    if (!guest || !room) return;
    try {
      const res = await api.transferHost(room.code, targetGuestId);
      setRoom(res.room);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleGuestSessionExpired(room.code);
        return;
      }
      throw err;
    }
  };

  const handleStartAuction = async () => {
    if (!guest || !room) return;
    try {
      const res = await api.startAuction(room.code);
      setClockOffsetMs(Date.now() - res.room.serverTime);
      setRoom(res.room);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleGuestSessionExpired(room.code);
        return;
      }
      throw err;
    }
  };

  const handleTogglePause = async () => {
    if (!guest || !room) return;
    try {
      const res = await api.togglePause(room.code);
      setRoom(res.room);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleGuestSessionExpired(room.code);
        return;
      }
      throw err;
    }
  };

  const handleNextPlayer = async () => {
    if (!guest || !room) return;
    setBidError(null);
    try {
      const res = await api.nextPlayer(room.code);
      setClockOffsetMs(Date.now() - res.room.serverTime);
      setRoom(res.room);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleGuestSessionExpired(room.code);
        return;
      }
      setBidError(err instanceof Error ? err.message : 'Could not advance to next player.');
    }
  };

  const handlePrevPlayer = async () => {
    if (!guest || !room) return;
    setBidError(null);
    try {
      const res = await api.prevPlayer(room.code);
      setClockOffsetMs(Date.now() - res.room.serverTime);
      setRoom(res.room);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleGuestSessionExpired(room.code);
        return;
      }
      setBidError(err instanceof Error ? err.message : 'Could not return to previous player.');
    }
  };

  const handleFinishAuction = async () => {
    if (!guest || !room) return;
    try {
      const res = await api.finishAuction(room.code);
      setRoom(res.room);
      await loadPublicData();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleGuestSessionExpired(room.code);
        return;
      }
      throw err;
    }
  };

  const handlePlaceBid = (amountLakhs?: number) => {
    setBidError(null);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'bid:place', amountLakhs }));
    } else if (guest && room) {
      api
        .placeBid(room.code, amountLakhs)
        .then((res) => setRoom(res.room))
        .catch((err) => {
          if (err instanceof ApiError && err.status === 401) {
            handleGuestSessionExpired(room.code);
            return;
          }
          setBidError(err instanceof Error ? err.message : 'Bid rejected.');
        });
    }
  };

  const handleSkipLot = () => {
    if (!room?.activeLot) return;
    setBidError(null);
    const playerId = room.activeLot.player.id;
    const lotNumber = room.activeLot.lotNumber;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'lot:skip', playerId, lotNumber }));
    } else if (guest) {
      api
        .skipLot(room.code, playerId, lotNumber)
        .then((res) => setRoom(res.room))
        .catch((err) => {
          if (err instanceof ApiError && err.status === 401) {
            handleGuestSessionExpired(room.code);
            return;
          }
          setBidError(err instanceof Error ? err.message : 'Unable to skip player.');
        });
    }
  };

  const handleLeaveRoom = async () => {
    const leavingRoom = room;
    let leaveRes: { ok: boolean; reserved?: boolean; roomCode?: string } | null = null;
    if (guest && leavingRoom) {
      leaveRes = await api.leaveRoom(leavingRoom.code).catch(() => null);
    }
    if (leaveRes?.reserved && leavingRoom && guest) {
      const me = leavingRoom.participants.find((p) => p.guestId === guest.guestId);
      setRejoinableRoom({
        code: leavingRoom.code,
        name: leavingRoom.name,
        mode: leavingRoom.mode,
        status: leavingRoom.status === 'PAUSED' ? 'PAUSED' : 'LIVE',
        franchiseCode: me?.franchiseCode ?? null,
      });
      setRejoinNotice(
        `You left room ${leavingRoom.code} — your team stays reserved. Rejoin anytime with code ${leavingRoom.code}.`
      );
    } else {
      setRejoinableRoom(null);
      setRejoinNotice(null);
    }
    setRoom(null);
    syncRoomQueryParam(null);
    setView('HOME');
    await loadPublicData();
  };

  const handleOpenResults = (auctionId?: string) => {
    syncPublicPathname('/', isAboutRoutePath());
    setSelectedResultId(auctionId || null);
    setView('RESULTS');
    loadPublicData();
  };

  const handleNavHowToPlay = () => {
    syncPublicPathname('/', isAboutRoutePath());
    setView('HOME');
    setTimeout(() => {
      document.getElementById('how-to-play')?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const handleNavContact = () => {
    syncPublicPathname('/about', true, '#contact');
    setView('ABOUT');
    setTimeout(() => {
      document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const triggerHomeModal = useCallback(
    (intent: LaunchModalIntent) => {
      syncPublicPathname('/', isAboutRoutePath());
      setView('HOME');
      setLaunchRequest({ intent, nonce: Date.now() });
    },
    []
  );

  return (
    <ToastProvider>
      <div className="min-h-screen flex flex-col bg-[#0B1017] text-[#F3F6FA]">
        {/* Strict 3-Zone Top Bar */}
        <header className="sticky top-0 z-40 bg-[#0B1017]/95 backdrop-blur-md border-b border-[#222E3E]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
            {/* Zone 1: Brand Mark & Wordmark */}
            <button
              type="button"
              onClick={() => navigatePublicView('HOME')}
              className="hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              aria-label="Cricket Arena Home"
            >
              <BrandLogo />
            </button>

            {/* Zone 2: Clean Single-Line Nav Links */}
            <nav
              aria-label="Primary navigation"
              className="hidden md:flex items-center gap-6 lg:gap-7 text-sm font-medium text-[#A3B2C6]"
            >
              <button
                type="button"
                onClick={() => navigatePublicView('HOME')}
                className={`py-2 hover:text-[#F3F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'HOME'
                    ? 'text-[#F3F6FA] underline underline-offset-8 decoration-[#E0B341] decoration-2'
                    : ''
                }`}
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => {
                  navigatePublicView('FRANCHISES');
                  loadPublicData();
                }}
                className={`py-2 hover:text-[#F3F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'FRANCHISES'
                    ? 'text-[#F3F6FA] underline underline-offset-8 decoration-[#E0B341] decoration-2'
                    : ''
                }`}
              >
                Franchises
              </button>
              <button
                type="button"
                onClick={() => {
                  navigatePublicView('PLAYERS');
                  loadPublicData();
                }}
                className={`py-2 hover:text-[#F3F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'PLAYERS'
                    ? 'text-[#F3F6FA] underline underline-offset-8 decoration-[#E0B341] decoration-2'
                    : ''
                }`}
              >
                Players
              </button>
              <button
                type="button"
                onClick={() => {
                  clearAdminRoutePathIfPresent();
                  handleOpenResults();
                }}
                className={`py-2 hover:text-[#F3F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'RESULTS'
                    ? 'text-[#F3F6FA] underline underline-offset-8 decoration-[#E0B341] decoration-2'
                    : ''
                }`}
              >
                Results
              </button>
              <button
                type="button"
                onClick={() => {
                  clearAdminRoutePathIfPresent();
                  handleNavHowToPlay();
                }}
                className="py-2 hover:text-[#F3F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                How to Play
              </button>
              <button
                type="button"
                onClick={() => navigatePublicView('ABOUT')}
                className={`py-2 hover:text-[#F3F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'ABOUT'
                    ? 'text-[#F3F6FA] underline underline-offset-8 decoration-[#E0B341] decoration-2'
                    : ''
                }`}
              >
                About
              </button>
              {adminAuthenticated && (
                <button
                  type="button"
                  onClick={() => setView('ADMIN')}
                  className={`py-2 hover:text-[#F3F6FA] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    view === 'ADMIN'
                      ? 'text-[#F3F6FA] underline underline-offset-8 decoration-[#E0B341] decoration-2'
                      : ''
                  }`}
                >
                  Control Room
                </button>
              )}
            </nav>

            {/* Zone 3: Single Action */}
            <div className="shrink-0">
              {room && guest ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setView('ROOM')}
                  className="min-h-[40px] px-3.5"
                >
                  Room <span className="font-mono">{room.code}</span>
                </Button>
              ) : guest ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => triggerHomeModal('auth')}
                  className="min-h-[40px] px-3.5 max-w-[140px] truncate"
                >
                  <span className="truncate">{guest.username}</span>
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => triggerHomeModal('auth')}
                  className="min-h-[40px] px-3.5"
                >
                  Sign in
                </Button>
              )}
            </div>
          </div>

          {/* Mobile Accessible Nav (44px tap targets) */}
          <nav
            aria-label="Mobile navigation"
            className="md:hidden border-t border-[#222E3E] px-2 flex items-center text-xs font-medium text-[#A3B2C6] overflow-x-auto gap-1"
          >
            <button
              type="button"
              onClick={() => navigatePublicView('HOME')}
              className={`min-h-[44px] px-3 inline-flex items-center whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'HOME' ? 'text-[#F3F6FA] font-semibold' : ''
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => {
                navigatePublicView('FRANCHISES');
                loadPublicData();
              }}
              className={`min-h-[44px] px-3 inline-flex items-center whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'FRANCHISES' ? 'text-[#F3F6FA] font-semibold' : ''
              }`}
            >
              Franchises
            </button>
            <button
              type="button"
              onClick={() => {
                navigatePublicView('PLAYERS');
                loadPublicData();
              }}
              className={`min-h-[44px] px-3 inline-flex items-center whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'PLAYERS' ? 'text-[#F3F6FA] font-semibold' : ''
              }`}
            >
              Players
            </button>
            <button
              type="button"
              onClick={() => {
                clearAdminRoutePathIfPresent();
                handleOpenResults();
              }}
              className={`min-h-[44px] px-3 inline-flex items-center whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'RESULTS' ? 'text-[#F3F6FA] font-semibold' : ''
              }`}
            >
              Results
            </button>
            <button
              type="button"
              onClick={() => {
                clearAdminRoutePathIfPresent();
                handleNavHowToPlay();
              }}
              className="min-h-[44px] px-3 inline-flex items-center whitespace-nowrap shrink-0 cursor-pointer"
            >
              How to Play
            </button>
            <button
              type="button"
              onClick={() => navigatePublicView('ABOUT')}
              className={`min-h-[44px] px-3 inline-flex items-center whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'ABOUT' ? 'text-[#F3F6FA] font-semibold' : ''
              }`}
            >
              About
            </button>
            {adminAuthenticated && (
              <button
                type="button"
                onClick={() => setView('ADMIN')}
                className={`min-h-[44px] px-3 inline-flex items-center whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'ADMIN' ? 'text-[#E0B341] font-semibold' : ''
                }`}
              >
                Control Room
              </button>
            )}
          </nav>
        </header>

      {/* Main Content */}
      <main className="flex-1">
        {publicDataError && franchises.length === 0 && view !== 'ADMIN' && view !== 'NOT_FOUND' && (
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 pt-6">
            <ErrorState
              title="Couldn’t load IPL 2027 data"
              message={publicDataError}
              onRetry={() => loadPublicData()}
              retryLabel="Retry"
            />
          </div>
        )}

        {view === 'HOME' && (
          <HomeView
            guest={guest}
            sessionLoading={sessionLoading}
            sessionNotice={sessionNotice}
            pendingRoomCode={pendingRoomCode}
            franchises={franchises}
            franchiseSquads={franchiseSquads}
            room={room}
            rejoinableRoom={rejoinableRoom}
            rejoinNotice={rejoinNotice}
            completedAuctions={completedAuctions}
            launchRequest={launchRequest}
            onEnterGuest={handleEnterGuest}
            onRecoverGuest={handleRecoverGuest}
            onRotateRecoveryCode={handleRotateRecoveryCode}
            onLogoutGuest={handleLogoutGuest}
            onClearPendingRoom={() => {
              setPendingRoomCode(null);
              syncRoomQueryParam(null);
            }}
            onClearSessionNotice={() => setSessionNotice(null)}
            onClearRejoinNotice={() => setRejoinNotice(null)}
            onCreateRoom={handleCreateRoom}
            onJoinRoom={handleJoinRoom}
            onReturnToRoom={room && guest ? () => setView('ROOM') : undefined}
            onOpenResults={handleOpenResults}
            onOpenPlayers={() => setView('PLAYERS')}
            onSelectFranchiseSquad={handleOpenFranchiseSquad}
          />
        )}

        {view === 'FRANCHISES' && (
          <FranchiseSquadView
            selectedCode={selectedFranchiseCode}
            squads={franchiseSquads}
            franchises={franchises}
            players={players}
            rules={rules}
            room={room}
            dataMode={squadsDataMode}
            onChangeDataMode={handleChangeSquadsDataMode}
            onSelectFranchise={(code) => setSelectedFranchiseCode(code)}
            onBack={() => setView('HOME')}
            onReturnToRoom={room && guest ? () => setView('ROOM') : undefined}
          />
        )}

        {view === 'ROOM' && room && guest && (
          room.status === 'LOBBY' ? (
            <LobbyView
              room={room}
              guest={guest}
              wsConnected={wsConnected}
              onSelectFranchise={handleSelectFranchise}
              onToggleReady={handleToggleReady}
              onUpdateRoomSettings={handleUpdateRoomSettings}
              onStartAuction={handleStartAuction}
              onLeaveRoom={handleLeaveRoom}
            />
          ) : (
            <LiveAuctionView
              room={room}
              guest={guest}
              wsConnected={wsConnected}
              clockOffsetMs={clockOffsetMs}
              bidError={bidError}
              onPlaceBid={handlePlaceBid}
              onSkipLot={handleSkipLot}
              onTogglePause={handleTogglePause}
              onNextPlayer={handleNextPlayer}
              onPrevPlayer={handlePrevPlayer}
              onFinishAuction={handleFinishAuction}
              onLeaveRoom={handleLeaveRoom}
              onSelectFranchise={handleSelectFranchise}
              onTransferHost={handleTransferHost}
              onOpenCompletedResults={(id) => handleOpenResults(id)}
              onOpenFranchiseDashboard={handleOpenFranchiseSquad}
            />
          )
        )}

        {view === 'PLAYERS' && (
          <PlayerDatabaseView
            players={players}
            franchises={franchises}
            room={room}
            loading={publicDataLoading && players.length === 0}
          />
        )}

        {view === 'RESULTS' && (
          <ResultsView
            summaries={completedAuctions}
            initialAuctionId={selectedResultId}
            guest={guest}
            onRefreshList={loadPublicData}
          />
        )}

        {view === 'ABOUT' && (
          <AboutView onStartAuction={() => navigatePublicView('HOME')} />
        )}

        {view === 'ADMIN' && (
          <AdminDashboardView
            adminAuthenticated={adminAuthenticated}
            onSetAdminAuthenticated={setAdminAuthenticated}
            franchises={franchises}
            players={players}
            rules={rules}
            completedAuctions={completedAuctions}
            onDataChanged={loadPublicData}
          />
        )}

        {view === 'NOT_FOUND' && (
          <NotFoundView
            pathname={notFoundPath}
            onGoHome={() => navigatePublicView('HOME')}
            onGoFranchises={() => {
              navigatePublicView('FRANCHISES');
              loadPublicData();
            }}
            onGoPlayers={() => {
              navigatePublicView('PLAYERS');
              loadPublicData();
            }}
          />
        )}
      </main>

        {/* Clean Minimal Footer */}
        <footer className="border-t border-[#222E3E] bg-[#0B1017] mt-auto">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-7 space-y-4">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-5 gap-y-2">
                <BrandLogo compact />
                <div className="inline-flex items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => navigatePublicView('ABOUT')}
                    className="min-h-[36px] inline-flex items-center text-[#A3B2C6] hover:text-[#F3F6FA] transition-colors underline underline-offset-4 cursor-pointer"
                  >
                    About
                  </button>
                  <span aria-hidden="true" className="text-[#314258]">·</span>
                  <a
                    href="/about#contact"
                    onClick={(e) => {
                      e.preventDefault();
                      handleNavContact();
                    }}
                    className="min-h-[36px] inline-flex items-center text-[#A3B2C6] hover:text-[#F3F6FA] transition-colors underline underline-offset-4 cursor-pointer"
                  >
                    Contact
                  </a>
                </div>
              </div>
              <SocialLinks variant="footer" />
            </div>

            <p className="text-xs text-[#8899AE] text-center sm:text-left leading-relaxed border-t border-[#222E3E]/70 pt-4">
              Cricket Arena is a fan-made game and is not affiliated with, endorsed by, or
              connected to the IPL, BCCI or any franchise.
            </p>
          </div>
        </footer>
      </div>
    </ToastProvider>
  );
}
