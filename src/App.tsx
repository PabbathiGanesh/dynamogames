import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AuctionRules,
  CompletedAuctionSummary,
  DataMode,
  Franchise,
  FranchiseCode,
  FranchiseSquadSummary,
  GuestSession,
  Player,
  RoomState,
} from './shared/types.ts';
import { api, ApiError } from './lib/api.ts';
import { AboutView } from './components/AboutView.tsx';
import { AdminDashboardView } from './components/AdminDashboardView.tsx';
import { FranchiseSquadView } from './components/FranchiseSquadView.tsx';
import { HomeView } from './components/HomeView.tsx';
import { LiveAuctionView } from './components/LiveAuctionView.tsx';
import { LobbyView } from './components/LobbyView.tsx';
import { PlayerDatabaseView } from './components/PlayerDatabaseView.tsx';
import { ResultsView } from './components/ResultsView.tsx';
import { SocialLinks } from './components/SocialLinks.tsx';

type AppView = 'HOME' | 'FRANCHISES' | 'ROOM' | 'PLAYERS' | 'RESULTS' | 'ABOUT' | 'ADMIN';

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
  const [view, setView] = useState<AppView>(() =>
    isAdminRoutePath() ? 'ADMIN' : isAboutRoutePath() ? 'ABOUT' : 'HOME'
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

  const [room, setRoom] = useState<RoomState | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [bidError, setBidError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadPublicData = useCallback(async (modeOverride?: DataMode) => {
    const modeToUse = modeOverride ?? squadsDataMode;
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
    } catch {
      // Server temporarily unreachable; keep current state
    }
  }, [squadsDataMode]);

  useEffect(() => {
    loadPublicData();
  }, [loadPublicData]);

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

          if (urlRoomCode) {
            try {
              const joined = await api.joinRoom(urlRoomCode);
              if (cancelled) return;
              setClockOffsetMs(Date.now() - joined.room.serverTime);
              setRoom(joined.room);
              syncRoomQueryParam(joined.room.code);
              setView('ROOM');
              return;
            } catch {
              // URL room no longer exists; fall back to any active room for this guest
              syncRoomQueryParam(null);
            }
          }

          if (me.activeRoom && !isAdminRoutePath() && !isAboutRoutePath()) {
            setClockOffsetMs(Date.now() - me.activeRoom.serverTime);
            setRoom(me.activeRoom);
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
      if (isAdminRoutePath()) {
        setView('ADMIN');
      } else if (isAboutRoutePath()) {
        setView('ABOUT');
      } else {
        setView('HOME');
      }
    };
    window.addEventListener('popstate', handlePopState);

    return () => {
      cancelled = true;
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const navigatePublicView = useCallback((next: Exclude<AppView, 'ADMIN'>) => {
    if (next === 'ABOUT') {
      syncPublicPathname('/about', true);
    } else {
      syncPublicPathname('/', isAboutRoutePath());
    }
    setView(next);
  }, []);

  const handleGuestSessionExpired = useCallback(
    (attemptedRoomCode?: string | null) => {
      setGuest(null);
      setRoom(null);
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

  const handleToggleAllowSkip = async (allowSkip: boolean) => {
    if (!guest || !room) return;
    try {
      const res = await api.updateRoomSettings(room.code, { allowSkip });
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
    if (guest && room) {
      await api.leaveRoom(room.code).catch(() => {});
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

  return (
    <div className="min-h-screen flex flex-col bg-[#0A0F14] text-[#F1F5F9]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-[#0A0F14]/95 backdrop-blur-md border-b border-[#1F2B38]">
        <div className="max-w-[1360px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => navigatePublicView('HOME')}
            className="font-display text-xl font-bold tracking-wide text-white hover:text-[#D4AF37] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cricket Arena
          </button>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#94A3B8]"
          >
            <button
              type="button"
              onClick={() => navigatePublicView('HOME')}
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'HOME' ? 'text-white underline underline-offset-8 decoration-[#16A34A] decoration-2' : ''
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
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'FRANCHISES' ? 'text-white underline underline-offset-8 decoration-[#16A34A] decoration-2' : ''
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
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'PLAYERS' ? 'text-white underline underline-offset-8 decoration-[#16A34A] decoration-2' : ''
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
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'RESULTS' ? 'text-white underline underline-offset-8 decoration-[#16A34A] decoration-2' : ''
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
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              How to Play
            </button>
            <button
              type="button"
              onClick={() => navigatePublicView('ABOUT')}
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'ABOUT' ? 'text-white underline underline-offset-8 decoration-[#16A34A] decoration-2' : ''
              }`}
            >
              About
            </button>
            {adminAuthenticated && (
              <button
                type="button"
                onClick={() => setView('ADMIN')}
                className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'ADMIN' ? 'text-white underline underline-offset-8 decoration-[#D4AF37] decoration-2' : ''
                }`}
              >
                Control Room
              </button>
            )}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            {room && guest ? (
              <button
                type="button"
                onClick={() => setView('ROOM')}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Room {room.code}
              </button>
            ) : guest ? (
              <button
                type="button"
                onClick={() => setView('HOME')}
                className="px-4 py-2 text-xs font-semibold text-[#0A0F14] bg-[#D4AF37] hover:bg-[#EAB308] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {guest.username}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setView('HOME');
                  setTimeout(() => document.getElementById('guest-username')?.focus(), 60);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Enter as Guest
              </button>
            )}
          </div>
        </div>

        {/* Mobile Compact Nav */}
        <div className="md:hidden border-t border-[#1F2B38] px-4 py-2 flex items-center justify-between text-xs font-medium text-[#94A3B8] overflow-x-auto gap-4">
          <button
            type="button"
            onClick={() => navigatePublicView('HOME')}
            className={`whitespace-nowrap shrink-0 ${view === 'HOME' ? 'text-white' : ''}`}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => {
              navigatePublicView('FRANCHISES');
              loadPublicData();
            }}
            className={`whitespace-nowrap shrink-0 ${view === 'FRANCHISES' ? 'text-white' : ''}`}
          >
            Franchises
          </button>
          <button
            type="button"
            onClick={() => {
              navigatePublicView('PLAYERS');
              loadPublicData();
            }}
            className={`whitespace-nowrap shrink-0 ${view === 'PLAYERS' ? 'text-white' : ''}`}
          >
            Players
          </button>
          <button
            type="button"
            onClick={() => {
              clearAdminRoutePathIfPresent();
              handleOpenResults();
            }}
            className={`whitespace-nowrap shrink-0 ${view === 'RESULTS' ? 'text-white' : ''}`}
          >
            Results
          </button>
          <button
            type="button"
            onClick={() => {
              clearAdminRoutePathIfPresent();
              handleNavHowToPlay();
            }}
            className="whitespace-nowrap shrink-0"
          >
            How to Play
          </button>
          <button
            type="button"
            onClick={() => navigatePublicView('ABOUT')}
            className={`whitespace-nowrap shrink-0 ${view === 'ABOUT' ? 'text-white' : ''}`}
          >
            About
          </button>
          {adminAuthenticated && (
            <button
              type="button"
              onClick={() => setView('ADMIN')}
              className={`whitespace-nowrap shrink-0 ${view === 'ADMIN' ? 'text-[#D4AF37]' : ''}`}
            >
              Control Room
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {view === 'HOME' && (
          <HomeView
            guest={guest}
            sessionLoading={sessionLoading}
            sessionNotice={sessionNotice}
            pendingRoomCode={pendingRoomCode}
            franchises={franchises}
            franchiseSquads={franchiseSquads}
            room={room}
            completedAuctions={completedAuctions}
            onEnterGuest={handleEnterGuest}
            onRecoverGuest={handleRecoverGuest}
            onRotateRecoveryCode={handleRotateRecoveryCode}
            onLogoutGuest={handleLogoutGuest}
            onClearPendingRoom={() => {
              setPendingRoomCode(null);
              syncRoomQueryParam(null);
            }}
            onClearSessionNotice={() => setSessionNotice(null)}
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
              onToggleAllowSkip={handleToggleAllowSkip}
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
      </main>

      {/* Clean Minimal Footer */}
      <footer className="border-t border-[#1F2B38] mt-auto">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-6 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-[#64748B]">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-2 text-center sm:text-left">
            <span>Cricket Arena – IPL Auction 2027 · Guest Mode Web Simulator</span>
            <div className="inline-flex items-center gap-3">
              <button
                type="button"
                onClick={() => navigatePublicView('ABOUT')}
                className="text-[#94A3B8] hover:text-white transition-colors underline underline-offset-4 cursor-pointer"
              >
                About
              </button>
              <span aria-hidden="true" className="text-[#334155]">·</span>
              <a
                href="/about#contact"
                onClick={(e) => {
                  e.preventDefault();
                  handleNavContact();
                }}
                className="text-[#94A3B8] hover:text-white transition-colors underline underline-offset-4 cursor-pointer"
              >
                Contact
              </a>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <SocialLinks variant="footer" />
            <span className="text-center sm:text-right">
              282 Official Auction List PDF players (Sets 1–39) · 183 Retained Players
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
