import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  CappedStatus,
  DataMode,
  FranchiseCode,
  HostRole,
  PlayerAuctionStatus,
  PlayerDataSource,
  PlayerRole,
  RoomState,
} from './src/shared/types.ts';
import { AuctionEngine } from './server/auctionEngine.ts';
import {
  completedAuctionToCsv,
  parseFranchisePursesCsv,
  parsePlayersCsv,
  playersToCsv,
} from './server/csvUtils.ts';
import {
  bootstrapAdminPassword,
  checkDatabaseHealth,
  clearGuestSessionToken,
  closeDatabaseSafely,
  createGuestAccount,
  deleteCompletedAuction,
  deletePlayer,
  getAdminAuthStatus,
  getAllFranchises,
  getAllPlayers,
  getAuctionRules,
  getCompletedAuctionById,
  getDatabaseEngine,
  getDatabaseValidationReport,
  getFranchiseSquadDetail,
  getFranchiseSquadsOverview,
  hashToken,
  importFranchisePursesBatch,
  importPlayersBatch,
  initDatabase,
  isAdminBootstrapDisabled,
  listCompletedAuctions,
  recoverGuestAccount,
  rotateGuestRecoveryCode,
  updateAuctionRules,
  updateFranchisePurse,
  upsertPlayer,
  verifyAdminPassword,
  verifyGuestToken,
} from './server/db.ts';
import { logServerEvent } from './server/logger.ts';
import {
  ADMIN_SESSION_TTL_MS,
  checkAdminLoginLockout,
  checkSlidingRateLimit,
  clearAdminLoginFailures,
  clearAdminSessionCookie,
  extractAdminCookie,
  getClientIp,
  getUpgradeClientIp,
  isAllowedWebSocketOrigin,
  isHttpsRequest,
  recordAdminLoginFailure,
  setAdminSessionCookie,
  stopSecurityCleanup,
  verifySameOriginOrHeader,
} from './server/security.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const GUEST_COOKIE_NAME = 'ca_guest_session';
const GUEST_COOKIE_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 days
const WS_MAX_PAYLOAD_BYTES = 16 * 1024; // 16 KB
const WS_HEARTBEAT_MS = Math.max(1000, Number(process.env.WS_HEARTBEAT_MS || 30000));

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// ================= HTTP SECURITY HEADERS =================
const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: https: http:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self' https://aistudio.google.com https://*.googleusercontent.com",
].join('; ');

const DEV_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: https: http:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self' https://aistudio.google.com https://*.googleusercontent.com",
].join('; ');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', IS_PROD ? PROD_CSP : DEV_CSP);
  if (IS_PROD && isHttpsRequest(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use(express.json({ limit: '2mb' }));

// ================= SERVER-SIDE ADMIN SESSIONS (HASHED, IN-MEMORY) =================
const adminSessions = new Map<string, { expiresAt: number }>();

const adminSessionCleanup = setInterval(() => {
  const now = Date.now();
  for (const [tokenHash, rec] of adminSessions.entries()) {
    if (now > rec.expiresAt) {
      adminSessions.delete(tokenHash);
    }
  }
}, 10 * 60 * 1000);
adminSessionCleanup.unref();

function issueAdminSession(): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  adminSessions.set(hashToken(rawToken), { expiresAt: Date.now() + ADMIN_SESSION_TTL_MS });
  return rawToken;
}

function verifyAdminSession(rawToken: string): boolean {
  if (!rawToken) return false;
  const tokenHash = hashToken(rawToken);
  const rec = adminSessions.get(tokenHash);
  if (!rec) return false;
  if (Date.now() > rec.expiresAt) {
    adminSessions.delete(tokenHash);
    return false;
  }
  return true;
}

function revokeAdminSession(rawToken: string): void {
  if (!rawToken) return;
  adminSessions.delete(hashToken(rawToken));
}

interface GuestRequest extends Request {
  guest?: { guestId: string; username: string; createdAt: string };
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

function setGuestSessionCookie(req: Request, res: Response, token: string) {
  const https = isHttpsRequest(req);
  const parts = [
    `${GUEST_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${GUEST_COOKIE_MAX_AGE_SEC}`,
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearGuestSessionCookie(req: Request, res: Response) {
  const https = isHttpsRequest(req);
  const parts = [
    `${GUEST_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function extractBearer(req: Request): string {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return '';
}

function extractGuestCookie(cookieHeader?: string): string {
  const cookies = parseCookies(cookieHeader);
  return cookies[GUEST_COOKIE_NAME] || '';
}

function isMutatingMethod(method: string): boolean {
  const m = method.toUpperCase();
  return m === 'POST' || m === 'PUT' || m === 'PATCH' || m === 'DELETE';
}

function passesCsrfCheck(req: Request): boolean {
  if (!isMutatingMethod(req.method)) return true;
  return verifySameOriginOrHeader(req);
}

type AsyncRouteHandler<Req extends Request = Request> = (
  req: Req,
  res: Response,
  next: NextFunction
) => void | Promise<void>;

function asyncHandler<Req extends Request = Request>(
  fn: AsyncRouteHandler<Req>
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req as Req, res, next)).catch(next);
  };
}

const requireGuest = asyncHandler<GuestRequest>(async (req, res, next) => {
  const cookieToken = extractGuestCookie(req.headers.cookie);
  const bearerToken = extractBearer(req);
  const token = cookieToken || bearerToken;

  if (cookieToken && !passesCsrfCheck(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }

  const guest = await verifyGuestToken(token);
  if (!guest) {
    if (cookieToken) {
      clearGuestSessionCookie(req, res);
    }
    res.status(401).json({
      error: 'Valid guest session required.',
      code: 'GUEST_SESSION_INVALID',
    });
    return;
  }
  req.guest = guest;
  next();
});

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const cookieToken = extractAdminCookie(req);

  if (isMutatingMethod(req.method) && !passesCsrfCheck(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }

  if (!verifyAdminSession(cookieToken)) {
    if (cookieToken) {
      clearAdminSessionCookie(req, res);
    }
    res.status(401).json({ error: 'Admin authorization required.' });
    return;
  }
  next();
}

// ================= WEBSOCKET REAL-TIME SERVER =================
const httpServer = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD_BYTES });

interface ClientMeta {
  ws: WebSocket;
  ip: string;
  roomCode: string | null;
  guestId: string | null;
  sessionToken: string | null;
  isAlive: boolean;
}

const clients = new Set<ClientMeta>();

function broadcastRoom(roomCode: string, state: RoomState) {
  const payload = JSON.stringify({ type: 'room:state', state });
  for (const client of clients) {
    if (client.roomCode === roomCode && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

const auctionEngine = new AuctionEngine(broadcastRoom);
let isShuttingDown = false;

httpServer.on('upgrade', (req, socket, head) => {
  let pathname = '';
  try {
    pathname = new URL(req.url || '/', 'http://localhost').pathname;
  } catch {
    socket.destroy();
    return;
  }

  if (pathname !== '/ws') {
    // Let other upgrade handlers (such as Vite HMR in development) proceed untouched
    return;
  }

  if (isShuttingDown) {
    socket.write(
      'HTTP/1.1 503 Service Unavailable\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nServer shutting down'
    );
    socket.destroy();
    return;
  }

  if (!isAllowedWebSocketOrigin(req)) {
    logServerEvent('WARN', 'ws_origin_rejected', {
      ip: getUpgradeClientIp(req),
      details: 'Rejected WebSocket upgrade due to missing or unauthorized Origin header.',
    });
    socket.write(
      'HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nForbidden WebSocket origin'
    );
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

const wsHeartbeatInterval = setInterval(() => {
  for (const client of clients) {
    if (!client.isAlive) {
      client.ws.terminate();
      continue;
    }
    client.isAlive = false;
    try {
      client.ws.ping();
    } catch {
      client.ws.terminate();
    }
  }
}, WS_HEARTBEAT_MS);
wsHeartbeatInterval.unref();

wss.on('error', (err) => {
  logServerEvent('WARN', 'ws_server_error', { details: err.message });
});

wss.on('connection', (ws, req) => {
  const upgradeCookieToken = extractGuestCookie(req.headers.cookie);
  const meta: ClientMeta = {
    ws,
    ip: getUpgradeClientIp(req),
    roomCode: null,
    guestId: null,
    sessionToken: upgradeCookieToken || null,
    isAlive: true,
  };
  clients.add(meta);

  ws.on('error', (err) => {
    clients.delete(meta);
    logServerEvent('WARN', 'ws_client_error', { details: err.message });
  });

  ws.on('pong', () => {
    meta.isAlive = true;
  });

  async function handleWsMessage(raw: unknown) {
    meta.isAlive = true;
    try {
      const msg = JSON.parse(String(raw));
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'room:subscribe') {
        const roomCode = String(msg.roomCode || '').trim().toUpperCase();
        const token = meta.sessionToken || '';
        const guest = await verifyGuestToken(token);
        if (ws.readyState !== WebSocket.OPEN) return;
        if (!guest) {
          ws.send(
            JSON.stringify({
              type: 'auth:expired',
              error: 'Valid guest session required.',
            })
          );
          return;
        }
        if (!roomCode) {
          ws.send(JSON.stringify({ type: 'error', error: 'Room code is required.' }));
          return;
        }
        const state = auctionEngine.getRoomState(roomCode);
        if (!state) {
          ws.send(
            JSON.stringify({
              type: 'error',
              code: 'ROOM_NOT_FOUND',
              error: 'Room not found.',
            })
          );
          return;
        }
        if (!auctionEngine.isParticipant(roomCode, guest.guestId)) {
          ws.send(
            JSON.stringify({
              type: 'error',
              code: 'ROOM_ACCESS_DENIED',
              error: 'Join the room with its room code before subscribing.',
            })
          );
          return;
        }
        meta.guestId = guest.guestId;
        meta.roomCode = roomCode;
        auctionEngine.handleGuestConnectionChange(roomCode, guest.guestId, true);
        const updatedState = auctionEngine.getRoomState(roomCode);
        if (updatedState && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'room:state', state: updatedState }));
        }
        return;
      }

      if (msg.type === 'bid:place') {
        if (!meta.roomCode || !meta.guestId || !meta.sessionToken) {
          ws.send(JSON.stringify({ type: 'bid:rejected', error: 'Not subscribed to a room.' }));
          return;
        }
        const rl = checkSlidingRateLimit(
          `room_bid:${meta.ip}:${meta.guestId}`,
          300,
          5 * 60 * 1000
        );
        if (!rl.allowed) {
          ws.send(
            JSON.stringify({
              type: 'bid:rejected',
              error: 'Too many bid requests. Please slow down slightly.',
            })
          );
          return;
        }
        // Re-verify active guest session on every bid so expired/revoked sessions cannot bid
        const verified = await verifyGuestToken(meta.sessionToken);
        if (ws.readyState !== WebSocket.OPEN) return;
        if (!verified || verified.guestId !== meta.guestId) {
          ws.send(
            JSON.stringify({
              type: 'auth:expired',
              error: 'Valid guest session required.',
            })
          );
          return;
        }
        if (!auctionEngine.isParticipant(meta.roomCode, verified.guestId)) {
          ws.send(JSON.stringify({ type: 'bid:rejected', error: 'You are not in this room.' }));
          return;
        }
        const customAmount =
          typeof msg.amountLakhs === 'number' && Number.isFinite(msg.amountLakhs)
            ? msg.amountLakhs
            : undefined;
        const result = auctionEngine.placeHumanBid(meta.roomCode, verified.guestId, customAmount);
        if (!result.ok && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'bid:rejected', error: result.error }));
        }
        return;
      }

      if (msg.type === 'lot:skip') {
        if (!meta.roomCode || !meta.guestId || !meta.sessionToken) {
          ws.send(JSON.stringify({ type: 'bid:rejected', error: 'Not subscribed to a room.' }));
          return;
        }
        const rl = checkSlidingRateLimit(
          `room_skip:${meta.ip}:${meta.guestId}`,
          180,
          5 * 60 * 1000
        );
        if (!rl.allowed) {
          ws.send(
            JSON.stringify({
              type: 'bid:rejected',
              error: 'Too many skip requests. Please wait a moment.',
            })
          );
          return;
        }
        const verified = await verifyGuestToken(meta.sessionToken);
        if (ws.readyState !== WebSocket.OPEN) return;
        if (!verified || verified.guestId !== meta.guestId) {
          ws.send(
            JSON.stringify({
              type: 'auth:expired',
              error: 'Valid guest session required.',
            })
          );
          return;
        }
        if (!auctionEngine.isParticipant(meta.roomCode, verified.guestId)) {
          ws.send(JSON.stringify({ type: 'bid:rejected', error: 'You are not in this room.' }));
          return;
        }
        const expectedPlayerId =
          typeof msg.playerId === 'string' && msg.playerId.trim() ? msg.playerId.trim() : undefined;
        const expectedLotNumber =
          typeof msg.lotNumber === 'number' && Number.isFinite(msg.lotNumber)
            ? msg.lotNumber
            : undefined;
        const result = auctionEngine.skipActiveLot(
          meta.roomCode,
          verified.guestId,
          expectedPlayerId,
          expectedLotNumber
        );
        if (!result.ok && !result.ignored && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'bid:rejected', error: result.error }));
        }
        return;
      }
    } catch {
      // Ignore malformed websocket frames or transient auth errors
    }
  }

  ws.on('message', (raw) => {
    void handleWsMessage(raw);
  });

  ws.on('close', () => {
    clients.delete(meta);
    if (meta.roomCode && meta.guestId) {
      // Only mark disconnected if this guest has no other active socket in the same room
      const stillConnected = Array.from(clients).some(
        (c) =>
          c.roomCode === meta.roomCode &&
          c.guestId === meta.guestId &&
          c.ws.readyState === WebSocket.OPEN
      );
      if (!stillConnected) {
        auctionEngine.handleGuestConnectionChange(meta.roomCode, meta.guestId, false);
      }
    }
  });
});

// ================= HEALTH CHECK =================
app.get(
  '/api/health',
  asyncHandler(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (isShuttingDown || !(await checkDatabaseHealth())) {
      res.status(503).json({ status: 'unhealthy' });
      return;
    }
    res.status(200).json({ status: 'ok' });
  })
);

// ================= GUEST IDENTITY ROUTES (NO GOOGLE SIGN-IN) =================
app.post(
  '/api/guest/enter',
  asyncHandler(async (req, res) => {
    const ip = getClientIp(req);
    const rl = checkSlidingRateLimit(`guest_enter:${ip}`, 30, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      res.status(429).json({ error: 'Too many guest registrations. Please try again shortly.' });
      return;
    }

    const username = String(req.body?.username || '').trim();
    if (username.length < 2 || username.length > 28) {
      res.status(400).json({ error: 'Username must be between 2 and 28 characters.' });
      return;
    }
    const created = await createGuestAccount(username);
    setGuestSessionCookie(req, res, created.sessionToken);
    // Never expose raw session tokens in public API JSON responses
    res.json({
      session: {
        guestId: created.guestId,
        username: created.username,
        recoveryCode: created.recoveryCode,
        createdAt: created.createdAt,
      },
    });
  })
);

app.post(
  '/api/guest/recover',
  asyncHandler(async (req, res) => {
    const ip = getClientIp(req);
    const rl = checkSlidingRateLimit(`guest_recover:${ip}`, 20, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      res.status(429).json({ error: 'Too many recovery attempts. Please wait a few minutes.' });
      return;
    }

    const recoveryCode = String(req.body?.recoveryCode || '').trim();
    if (!recoveryCode) {
      res.status(400).json({ error: 'Recovery code is required.' });
      return;
    }
    const recovered = await recoverGuestAccount(recoveryCode);
    if (!recovered) {
      res.status(404).json({
        error: 'Recovery code not found or expired. Double-check the code or enter as a new guest.',
      });
      return;
    }
    setGuestSessionCookie(req, res, recovered.sessionToken);
    const activeRoom = auctionEngine.findActiveRoomForGuest(recovered.guestId, {
      includeVoluntarilyLeft: true,
      reconnect: true,
    });
    res.json({
      session: {
        guestId: recovered.guestId,
        username: recovered.username,
        recoveryCode: recovered.recoveryCode,
        createdAt: recovered.createdAt,
      },
      activeRoom,
    });
  })
);

app.get(
  '/api/guest/me',
  asyncHandler(async (req, res) => {
    const cookieToken = extractGuestCookie(req.headers.cookie);
    const bearerToken = extractBearer(req);
    const token = cookieToken || bearerToken;

    if (!token) {
      res.json({
        authenticated: false,
        session: null,
        activeRoom: null,
        rejoinableRoom: null,
        sessionExpired: false,
      });
      return;
    }

    const guest = await verifyGuestToken(token);
    if (!guest) {
      if (cookieToken) {
        clearGuestSessionCookie(req, res);
      }
      res.json({
        authenticated: false,
        session: null,
        activeRoom: null,
        rejoinableRoom: null,
        sessionExpired: true,
      });
      return;
    }

    // Refresh sliding cookie TTL on valid restore
    setGuestSessionCookie(req, res, token);
    const activeRoom = auctionEngine.findActiveRoomForGuest(guest.guestId, {
      includeVoluntarilyLeft: false,
      reconnect: false,
    });
    const rejoinableRoom = auctionEngine.findRejoinableRoomForGuest(guest.guestId);
    res.json({
      authenticated: true,
      session: {
        guestId: guest.guestId,
        username: guest.username,
        createdAt: guest.createdAt,
      },
      activeRoom,
      rejoinableRoom,
      sessionExpired: false,
    });
  })
);

app.post(
  '/api/guest/recovery-code/rotate',
  requireGuest,
  asyncHandler<GuestRequest>(async (req, res) => {
    const recoveryCode = await rotateGuestRecoveryCode(req.guest!.guestId);
    if (!recoveryCode) {
      res.status(404).json({ error: 'Guest account not found.' });
      return;
    }
    res.json({ recoveryCode });
  })
);

app.post(
  '/api/guest/logout',
  asyncHandler(async (req, res) => {
    const cookieToken = extractGuestCookie(req.headers.cookie);
    if (cookieToken && !passesCsrfCheck(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const token = cookieToken || extractBearer(req);
    if (token) {
      const guest = await verifyGuestToken(token);
      if (guest) {
        await clearGuestSessionToken(guest.guestId);
      }
    }
    clearGuestSessionCookie(req, res);
    res.json({ ok: true });
  })
);

// ================= PUBLIC DATA ROUTES =================
app.get(
  '/api/franchises',
  asyncHandler(async (_req, res) => {
    res.json({ franchises: await getAllFranchises() });
  })
);

app.get(
  '/api/franchises/squads',
  asyncHandler(async (req, res) => {
    const dataMode: DataMode =
      String(req.query.dataMode || '').toUpperCase() === 'CUSTOM_SIMULATOR'
        ? 'CUSTOM_SIMULATOR'
        : 'OFFICIAL';
    res.json({ squads: await getFranchiseSquadsOverview(dataMode), dataMode });
  })
);

app.get(
  '/api/franchises/:code/squad',
  asyncHandler(async (req, res) => {
    const code = String(req.params.code || '').toUpperCase() as FranchiseCode;
    const dataMode: DataMode =
      String(req.query.dataMode || '').toUpperCase() === 'CUSTOM_SIMULATOR'
        ? 'CUSTOM_SIMULATOR'
        : 'OFFICIAL';
    const squad = await getFranchiseSquadDetail(code, dataMode);
    if (!squad) {
      res.status(404).json({ error: 'Franchise not found.' });
      return;
    }
    res.json({ squad });
  })
);

app.get(
  '/api/players',
  asyncHandler(async (_req, res) => {
    res.json({ players: await getAllPlayers() });
  })
);

app.get(
  '/api/players/export.csv',
  asyncHandler(async (_req, res) => {
    const csv = playersToCsv(await getAllPlayers());
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ipl-2027-players.csv"');
    res.send(csv);
  })
);

app.get(
  '/api/rules',
  asyncHandler(async (_req, res) => {
    res.json({ rules: await getAuctionRules() });
  })
);

app.get(
  '/api/validation-report',
  asyncHandler(async (_req, res) => {
    res.json({ report: await getDatabaseValidationReport() });
  })
);

app.get(
  '/api/auctions/completed',
  asyncHandler(async (_req, res) => {
    res.json({ auctions: await listCompletedAuctions() });
  })
);

app.get(
  '/api/auctions/completed/:id',
  asyncHandler(async (req, res) => {
    const detail = await getCompletedAuctionById(req.params.id);
    if (!detail) {
      res.status(404).json({ error: 'Auction record not found.' });
      return;
    }
    res.json({ auction: detail });
  })
);

app.get(
  '/api/auctions/completed/:id/export.csv',
  asyncHandler(async (req, res) => {
    const detail = await getCompletedAuctionById(req.params.id);
    if (!detail) {
      res.status(404).json({ error: 'Auction record not found.' });
      return;
    }
    const csv = completedAuctionToCsv(detail);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="cricket-arena-${detail.roomCode.toLowerCase()}-results.csv"`
    );
    res.send(csv);
  })
);

// ================= ROOM & AUCTION ROUTES =================
const ROOM_RATE_WINDOW_MS = 5 * 60 * 1000;

function enforceRoomRateLimit(
  req: GuestRequest,
  res: Response,
  bucket: string,
  maxRequests: number,
  errorMessage: string
): boolean {
  const ip = getClientIp(req);
  const key = req.guest ? `${bucket}:${ip}:${req.guest.guestId}` : `${bucket}:${ip}`;
  const rl = checkSlidingRateLimit(key, maxRequests, ROOM_RATE_WINDOW_MS);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    res.status(429).json({ error: errorMessage });
    return false;
  }
  return true;
}

function ensureRoomMember(req: GuestRequest, res: Response): boolean {
  const code = req.params.code;
  if (!auctionEngine.getRoomState(code)) {
    res.status(404).json({ error: 'Room not found.' });
    return false;
  }
  if (!auctionEngine.isParticipant(code, req.guest!.guestId)) {
    res.status(403).json({ error: 'Join this room using the room code first.' });
    return false;
  }
  return true;
}

app.get('/api/rooms/:code/check', (req, res) => {
  const ip = getClientIp(req);
  const rl = checkSlidingRateLimit(`room_check:${ip}`, 60, ROOM_RATE_WINDOW_MS);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSeconds));
    res.status(429).json({ error: 'Too many room lookup requests. Please wait a moment.' });
    return;
  }
  res.json(auctionEngine.getPublicRoomCheck(req.params.code));
});

app.post(
  '/api/rooms',
  requireGuest,
  asyncHandler<GuestRequest>(async (req, res) => {
    if (
      !enforceRoomRateLimit(
        req,
        res,
        'room_create',
        15,
        'Too many room creation requests. Please wait a moment.'
      )
    ) {
      return;
    }
    const mode = req.body?.mode === 'SOLO' ? 'SOLO' : 'MULTIPLAYER';
    const dataMode: DataMode =
      req.body?.dataMode === 'CUSTOM_SIMULATOR' ? 'CUSTOM_SIMULATOR' : 'OFFICIAL';
    const name = typeof req.body?.name === 'string' ? req.body.name : undefined;
    const franchiseCode = req.body?.franchiseCode as FranchiseCode | undefined;

    const room = await auctionEngine.createRoom({
      hostGuestId: req.guest!.guestId,
      hostUsername: req.guest!.username,
      name,
      mode,
      dataMode,
      franchiseCode,
    });
    res.json({ room });
  })
);

app.post('/api/rooms/:code/join', requireGuest, (req: GuestRequest, res) => {
  if (
    !enforceRoomRateLimit(
      req,
      res,
      'room_join',
      30,
      'Too many join attempts. Please wait a moment.'
    )
  ) {
    return;
  }
  const result = auctionEngine.joinRoom(
    req.params.code,
    req.guest!.guestId,
    req.guest!.username
  );
  if (!result.ok) {
    res.status(result.statusCode || 400).json({ error: result.error });
    return;
  }
  res.json({ room: result.room, rejoined: result.rejoined });
});

app.get('/api/rooms/:code', requireGuest, (req: GuestRequest, res) => {
  if (
    !enforceRoomRateLimit(
      req,
      res,
      'room_get',
      120,
      'Too many room state requests. Please wait a moment.'
    )
  ) {
    return;
  }
  if (!ensureRoomMember(req, res)) return;
  const room = auctionEngine.getRoomState(req.params.code)!;
  res.json({ room });
});

app.post('/api/rooms/:code/franchise', requireGuest, (req: GuestRequest, res) => {
  if (
    !enforceRoomRateLimit(
      req,
      res,
      'room_franchise',
      60,
      'Too many franchise selection requests. Please wait a moment.'
    )
  ) {
    return;
  }
  if (!ensureRoomMember(req, res)) return;
  const franchiseCode = String(req.body?.franchiseCode || '').toUpperCase() as FranchiseCode;
  const result = auctionEngine.selectFranchise(
    req.params.code,
    req.guest!.guestId,
    franchiseCode
  );
  if (!result.ok) {
    res.status(result.statusCode || 400).json({ error: result.error });
    return;
  }
  res.json({ room: result.room });
});

app.post('/api/rooms/:code/ready', requireGuest, (req: GuestRequest, res) => {
  if (
    !enforceRoomRateLimit(
      req,
      res,
      'room_ready',
      60,
      'Too many ready status updates. Please wait a moment.'
    )
  ) {
    return;
  }
  if (!ensureRoomMember(req, res)) return;
  const isReady = Boolean(req.body?.isReady);
  const result = auctionEngine.setReady(req.params.code, req.guest!.guestId, isReady);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ room: result.room });
});

app.post(
  '/api/rooms/:code/start',
  requireGuest,
  asyncHandler<GuestRequest>(async (req, res) => {
    if (
      !enforceRoomRateLimit(
        req,
        res,
        'room_start',
        15,
        'Too many start requests. Please wait a moment.'
      )
    ) {
      return;
    }
    if (!ensureRoomMember(req, res)) return;
    const result = await auctionEngine.startAuction(req.params.code, req.guest!.guestId);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ room: result.room });
  })
);

app.post('/api/rooms/:code/pause', requireGuest, (req: GuestRequest, res) => {
  if (
    !enforceRoomRateLimit(
      req,
      res,
      'room_pause',
      60,
      'Too many pause/resume requests. Please wait a moment.'
    )
  ) {
    return;
  }
  if (!ensureRoomMember(req, res)) return;
  const result = auctionEngine.togglePause(req.params.code, req.guest!.guestId);
  if (!result.ok) {
    res.status(result.statusCode || 400).json({ error: result.error });
    return;
  }
  res.json({ room: result.room });
});

app.post('/api/rooms/:code/transfer-host', requireGuest, (req: GuestRequest, res) => {
  if (
    !enforceRoomRateLimit(
      req,
      res,
      'room_transfer_host',
      20,
      'Too many host transfer requests. Please wait a moment.'
    )
  ) {
    return;
  }
  if (!ensureRoomMember(req, res)) return;
  const targetGuestId =
    typeof req.body?.targetGuestId === 'string' ? req.body.targetGuestId.trim() : '';
  if (!targetGuestId) {
    res.status(400).json({ error: 'targetGuestId is required.' });
    return;
  }
  const result = auctionEngine.transferHost(
    req.params.code,
    req.guest!.guestId,
    targetGuestId
  );
  if (!result.ok) {
    res.status(result.statusCode || 400).json({ error: result.error });
    return;
  }
  res.json({ room: result.room });
});

app.post(
  '/api/rooms/:code/next',
  requireGuest,
  asyncHandler<GuestRequest>(async (req, res) => {
    if (
      !enforceRoomRateLimit(
        req,
        res,
        'room_nav',
        120,
        'Too many lot navigation requests. Please wait a moment.'
      )
    ) {
      return;
    }
    if (!ensureRoomMember(req, res)) return;
    const result = await auctionEngine.navigateNextPlayer(req.params.code, req.guest!.guestId);
    if (!result.ok) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }
    res.json({ room: result.room });
  })
);

app.post('/api/rooms/:code/prev', requireGuest, (req: GuestRequest, res) => {
  if (
    !enforceRoomRateLimit(
      req,
      res,
      'room_nav',
      120,
      'Too many lot navigation requests. Please wait a moment.'
    )
  ) {
    return;
  }
  if (!ensureRoomMember(req, res)) return;
  const result = auctionEngine.navigatePreviousPlayer(req.params.code, req.guest!.guestId);
  if (!result.ok) {
    res.status(result.statusCode || 400).json({ error: result.error });
    return;
  }
  res.json({ room: result.room });
});

app.post(
  '/api/rooms/:code/finish',
  requireGuest,
  asyncHandler<GuestRequest>(async (req, res) => {
    if (
      !enforceRoomRateLimit(
        req,
        res,
        'room_finish',
        15,
        'Too many finish requests. Please wait a moment.'
      )
    ) {
      return;
    }
    if (!ensureRoomMember(req, res)) return;
    const result = await auctionEngine.finishAuctionEarly(req.params.code, req.guest!.guestId);
    if (!result.ok) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }
    res.json({ room: result.room });
  })
);

app.post('/api/rooms/:code/bid', requireGuest, (req: GuestRequest, res) => {
  if (
    !enforceRoomRateLimit(
      req,
      res,
      'room_bid',
      300,
      'Too many bid requests. Please slow down slightly.'
    )
  ) {
    return;
  }
  if (!ensureRoomMember(req, res)) return;
  const customAmount =
    typeof req.body?.amountLakhs === 'number' && Number.isFinite(req.body.amountLakhs)
      ? req.body.amountLakhs
      : undefined;
  const result = auctionEngine.placeHumanBid(
    req.params.code,
    req.guest!.guestId,
    customAmount
  );
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ room: result.room });
});

app.post('/api/rooms/:code/settings', requireGuest, (req: GuestRequest, res) => {
  if (
    !enforceRoomRateLimit(
      req,
      res,
      'room_settings',
      40,
      'Too many room setting updates. Please wait a moment.'
    )
  ) {
    return;
  }
  if (!ensureRoomMember(req, res)) return;

  const payload: {
    allowSkip?: boolean;
    allowLateJoin?: boolean;
    hostRole?: HostRole;
  } = {};

  if (req.body?.allowSkip !== undefined) {
    if (typeof req.body.allowSkip !== 'boolean') {
      res.status(400).json({ error: 'allowSkip must be a boolean.' });
      return;
    }
    payload.allowSkip = req.body.allowSkip;
  }

  if (req.body?.allowLateJoin !== undefined) {
    if (typeof req.body.allowLateJoin !== 'boolean') {
      res.status(400).json({ error: 'allowLateJoin must be a boolean.' });
      return;
    }
    payload.allowLateJoin = req.body.allowLateJoin;
  }

  if (req.body?.hostRole !== undefined) {
    if (req.body.hostRole !== 'PLAYER' && req.body.hostRole !== 'CONDUCTOR') {
      res.status(400).json({ error: 'hostRole must be PLAYER or CONDUCTOR.' });
      return;
    }
    payload.hostRole = req.body.hostRole;
  }

  if (
    payload.allowSkip === undefined &&
    payload.allowLateJoin === undefined &&
    payload.hostRole === undefined
  ) {
    res.status(400).json({ error: 'At least one room setting must be provided.' });
    return;
  }

  const result = auctionEngine.updateRoomSettings(
    req.params.code,
    req.guest!.guestId,
    payload
  );
  if (!result.ok) {
    res.status(result.statusCode || 400).json({ error: result.error });
    return;
  }
  res.json({ room: result.room });
});

app.post('/api/rooms/:code/skip', requireGuest, (req: GuestRequest, res) => {
  if (
    !enforceRoomRateLimit(
      req,
      res,
      'room_skip',
      180,
      'Too many skip requests. Please wait a moment.'
    )
  ) {
    return;
  }
  if (!ensureRoomMember(req, res)) return;
  const expectedPlayerId =
    typeof req.body?.playerId === 'string' && req.body.playerId.trim()
      ? req.body.playerId.trim()
      : undefined;
  const expectedLotNumber =
    typeof req.body?.lotNumber === 'number' && Number.isFinite(req.body.lotNumber)
      ? req.body.lotNumber
      : undefined;
  const result = auctionEngine.skipActiveLot(
    req.params.code,
    req.guest!.guestId,
    expectedPlayerId,
    expectedLotNumber
  );
  if (!result.ok) {
    res.status(result.ignored ? 409 : 400).json({ error: result.error, ignored: Boolean(result.ignored) });
    return;
  }
  res.json({ room: result.room });
});

app.post('/api/rooms/:code/leave', requireGuest, (req: GuestRequest, res) => {
  if (
    !enforceRoomRateLimit(
      req,
      res,
      'room_leave',
      30,
      'Too many leave requests. Please wait a moment.'
    )
  ) {
    return;
  }
  if (!ensureRoomMember(req, res)) return;
  const normalizedCode = req.params.code.trim().toUpperCase();
  const result = auctionEngine.leaveRoom(normalizedCode, req.guest!.guestId);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  // Detach any open WebSocket subscriptions for this guest in this room
  for (const client of clients) {
    if (client.roomCode === normalizedCode && client.guestId === req.guest!.guestId) {
      client.roomCode = null;
    }
  }
  res.json({ ok: true, reserved: result.reserved, roomCode: result.roomCode });
});

// ================= SECURE ADMIN ROUTES (SERVER-SIDE RBAC + HTTP-ONLY COOKIE) =================
app.get(
  '/api/admin/status',
  asyncHandler(async (_req, res) => {
    res.json(await getAdminAuthStatus());
  })
);

app.get('/api/admin/me', (req, res) => {
  const cookieToken = extractAdminCookie(req);
  if (!cookieToken) {
    res.json({ authenticated: false });
    return;
  }
  if (!verifyAdminSession(cookieToken)) {
    clearAdminSessionCookie(req, res);
    res.json({ authenticated: false });
    return;
  }
  res.json({ authenticated: true });
});

app.post(
  '/api/admin/bootstrap',
  asyncHandler(async (req, res) => {
    const ip = getClientIp(req);
    const rl = checkSlidingRateLimit(`admin_bootstrap:${ip}`, 5, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }

    if (isAdminBootstrapDisabled()) {
      logServerEvent('WARN', 'admin_bootstrap_blocked', {
        ip,
        details: 'Admin bootstrap attempt rejected because DISABLE_ADMIN_BOOTSTRAP=true.',
      });
      res.status(403).json({ error: 'Admin bootstrap is disabled by server configuration.' });
      return;
    }

    const password = String(req.body?.password || '');
    if (password.length < 8) {
      res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
      return;
    }
    const ok = await bootstrapAdminPassword(password);
    if (!ok) {
      res.status(409).json({ error: 'Admin password has already been configured.' });
      return;
    }
    const rawToken = issueAdminSession();
    setAdminSessionCookie(req, res, rawToken);
    logServerEvent('INFO', 'admin_bootstrap_success', { ip });
    res.json({ authenticated: true });
  })
);

app.post(
  '/api/admin/login',
  asyncHandler(async (req, res) => {
    const ip = getClientIp(req);
    const lockout = checkAdminLoginLockout(ip);
    if (lockout.locked) {
      res.setHeader('Retry-After', String(lockout.retryAfterSeconds));
      logServerEvent('WARN', 'admin_login_locked', { ip });
      res.status(429).json({
        error: 'Too many failed sign-in attempts. Please try again later.',
        retryAfterSeconds: lockout.retryAfterSeconds,
      });
      return;
    }

    const password = String(req.body?.password || '');
    if (!(await verifyAdminPassword(password))) {
      const failureState = recordAdminLoginFailure(ip);
      logServerEvent('WARN', 'admin_login_failed', {
        ip,
        details: failureState.locked ? 'Temporary lockout triggered.' : 'Invalid credentials.',
      });
      if (failureState.locked) {
        res.setHeader('Retry-After', String(failureState.retryAfterSeconds));
        res.status(429).json({
          error: 'Too many failed sign-in attempts. Please try again later.',
          retryAfterSeconds: failureState.retryAfterSeconds,
        });
        return;
      }
      res.status(401).json({ error: 'Invalid admin credentials.' });
      return;
    }

    clearAdminLoginFailures(ip);
    const rawToken = issueAdminSession();
    setAdminSessionCookie(req, res, rawToken);
    logServerEvent('INFO', 'admin_login_success', { ip });
    res.json({ authenticated: true });
  })
);

app.post('/api/admin/logout', (req, res) => {
  const cookieToken = extractAdminCookie(req);
  if (cookieToken && !passesCsrfCheck(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  if (cookieToken) {
    revokeAdminSession(cookieToken);
  }
  clearAdminSessionCookie(req, res);
  res.json({ ok: true });
});

app.post(
  '/api/admin/players',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const role = body.role as PlayerRole;
    const validRoles: PlayerRole[] = [
      'Batter',
      'Bowler',
      'All-rounder',
      'Wicketkeeper-batter',
      'Not Specified',
    ];
    if (!name || !validRoles.includes(role)) {
      res.status(400).json({ error: 'Player name and valid role are required.' });
      return;
    }

    const validCapped: CappedStatus[] = ['Capped', 'Uncapped', 'Associate', 'Not Specified'];
    const cappedStatus: CappedStatus = validCapped.includes(body.cappedStatus)
      ? body.cappedStatus
      : 'Capped';

    const validStatuses: PlayerAuctionStatus[] = [
      'AVAILABLE',
      'RETAINED',
      'WITHDRAWN',
      'SOLD',
      'UNSOLD',
    ];
    let status: PlayerAuctionStatus = 'AVAILABLE';
    if (body.status !== undefined && body.status !== null && body.status !== '') {
      if (
        typeof body.status !== 'string' ||
        !validStatuses.includes(body.status as PlayerAuctionStatus)
      ) {
        res.status(400).json({
          error: `Invalid player status. Must be one of: ${validStatuses.join(', ')}.`,
        });
        return;
      }
      status = body.status as PlayerAuctionStatus;
    }

    const validDataSources: PlayerDataSource[] = [
      'OFFICIAL_PDF',
      'OFFICIAL_RETENTION_CSV',
      'CUSTOM_WITHDRAWN',
      'SIMULATOR_SAMPLE',
      'CSV_IMPORT',
      'ADMIN_CUSTOM',
    ];
    let dataSource: PlayerDataSource = 'ADMIN_CUSTOM';
    if (body.dataSource !== undefined && body.dataSource !== null && body.dataSource !== '') {
      if (
        typeof body.dataSource !== 'string' ||
        !validDataSources.includes(body.dataSource as PlayerDataSource)
      ) {
        res.status(400).json({
          error: `Invalid player dataSource. Must be one of: ${validDataSources.join(', ')}.`,
        });
        return;
      }
      dataSource = body.dataSource as PlayerDataSource;
    }

    const validFranchises: FranchiseCode[] = [
      'CSK',
      'DC',
      'GT',
      'KKR',
      'LSG',
      'MI',
      'PBKS',
      'RCB',
      'RR',
      'SRH',
    ];
    let previousFranchise: FranchiseCode | null = null;
    if (
      body.previousFranchise !== undefined &&
      body.previousFranchise !== null &&
      body.previousFranchise !== ''
    ) {
      const code = String(body.previousFranchise).trim().toUpperCase() as FranchiseCode;
      if (!validFranchises.includes(code)) {
        res.status(400).json({ error: 'Invalid previousFranchise code.' });
        return;
      }
      previousFranchise = code;
    }

    let retainedFranchise: FranchiseCode | null = null;
    if (
      body.retainedFranchise !== undefined &&
      body.retainedFranchise !== null &&
      body.retainedFranchise !== ''
    ) {
      const code = String(body.retainedFranchise).trim().toUpperCase() as FranchiseCode;
      if (!validFranchises.includes(code)) {
        res.status(400).json({ error: 'Invalid retainedFranchise code.' });
        return;
      }
      retainedFranchise = code;
    }

    const basePriceLakhs = Number(body.basePriceLakhs ?? 30);
    if (!Number.isFinite(basePriceLakhs) || basePriceLakhs < 0) {
      res.status(400).json({ error: 'basePriceLakhs must be a non-negative number.' });
      return;
    }

    const player = await upsertPlayer({
      id: body.id ? String(body.id) : undefined,
      name,
      role,
      officialSpecialism: body.officialSpecialism ? String(body.officialSpecialism) : undefined,
      country: body.country ? String(body.country) : 'India',
      isOverseas: typeof body.isOverseas === 'boolean' ? body.isOverseas : undefined,
      battingStyle: body.battingStyle ? String(body.battingStyle) : 'RHB',
      bowlingStyle: body.bowlingStyle !== undefined ? String(body.bowlingStyle) : '',
      cappedStatus,
      basePriceLakhs,
      status,
      previousFranchise,
      retainedFranchise,
      retainedPriceLakhs: body.retainedPriceLakhs ? Number(body.retainedPriceLakhs) : null,
      serialNumber:
        body.serialNumber != null && body.serialNumber !== '' ? Number(body.serialNumber) : null,
      setNumber: body.setNumber != null && body.setNumber !== '' ? Number(body.setNumber) : null,
      setCode: body.setCode ? String(body.setCode) : null,
      categoryName: body.categoryName ? String(body.categoryName) : undefined,
      auctionSet: body.setCode
        ? String(body.setCode)
        : body.auctionSet
          ? String(body.auctionSet)
          : 'General',
      battingRating: Number(body.battingRating ?? 78),
      bowlingRating: Number(body.bowlingRating ?? 55),
      fieldingRating: Number(body.fieldingRating ?? 78),
      imageUrl: body.imageUrl ? String(body.imageUrl) : undefined,
      notes: body.notes ? String(body.notes) : '',
      dataSource,
    });
    await auctionEngine.refreshLobbyRoomsPool();
    res.json({ player });
  })
);

app.delete(
  '/api/admin/players/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const deleted = await deletePlayer(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Player not found.' });
      return;
    }
    await auctionEngine.refreshLobbyRoomsPool();
    res.json({ ok: true });
  })
);

app.post(
  '/api/admin/players/import-csv',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const csvText = String(req.body?.csvText || '');
    const updateExisting = Boolean(req.body?.updateExisting);
    if (!csvText.trim()) {
      res.status(400).json({ error: 'CSV content is empty.' });
      return;
    }
    const { rows, errors, totalRowsProcessed } = parsePlayersCsv(csvText);
    const report = await importPlayersBatch(rows, errors, totalRowsProcessed, { updateExisting });
    if (report.importedCount > 0 || report.updatedCount > 0) {
      await auctionEngine.refreshLobbyRoomsPool();
    }
    res.json({ report, players: await getAllPlayers() });
  })
);

app.post(
  '/api/admin/franchises/import-csv',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const csvText = String(req.body?.csvText || '');
    const targetMode: DataMode =
      req.body?.targetMode === 'OFFICIAL' ? 'OFFICIAL' : 'CUSTOM_SIMULATOR';
    if (!csvText.trim()) {
      res.status(400).json({ error: 'Franchise purse CSV content is empty.' });
      return;
    }
    const { rows, errors, totalRowsProcessed } = parseFranchisePursesCsv(csvText);
    const report = await importFranchisePursesBatch(rows, errors, totalRowsProcessed, targetMode);
    if (report.updatedCount > 0) {
      await auctionEngine.refreshLobbyRoomsPool();
    }
    res.json({ report, franchises: await getAllFranchises() });
  })
);

app.put(
  '/api/admin/franchises/:code',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const code = String(req.params.code || '').toUpperCase() as FranchiseCode;
    const initialPurseLakhs = Number(req.body?.initialPurseLakhs);
    const officialPurseLakhs =
      req.body?.officialPurseLakhs !== undefined
        ? Number(req.body.officialPurseLakhs)
        : undefined;
    if (!Number.isFinite(initialPurseLakhs) || initialPurseLakhs < 100) {
      res.status(400).json({ error: 'Custom simulator purse must be at least ₹1.00 Cr (100 lakhs).' });
      return;
    }
    if (
      officialPurseLakhs !== undefined &&
      (!Number.isFinite(officialPurseLakhs) || officialPurseLakhs < 100)
    ) {
      res.status(400).json({ error: 'Official purse must be at least ₹1.00 Cr (100 lakhs).' });
      return;
    }
    const updated = await updateFranchisePurse(
      code,
      initialPurseLakhs,
      typeof req.body?.notes === 'string' ? req.body.notes : undefined,
      officialPurseLakhs
    );
    if (!updated) {
      res.status(404).json({ error: 'Franchise not found.' });
      return;
    }
    await auctionEngine.refreshLobbyRoomsPool();
    res.json({ franchise: updated });
  })
);

app.put(
  '/api/admin/rules',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const updated = await updateAuctionRules(req.body || {});
    await auctionEngine.refreshLobbyRoomsPool();
    res.json({ rules: updated });
  })
);

app.get('/api/admin/rooms', requireAdmin, (_req, res) => {
  res.json({ rooms: auctionEngine.listActiveRoomsSummary() });
});

app.delete('/api/admin/rooms/:code', requireAdmin, (req, res) => {
  const closed = auctionEngine.closeRoomByAdmin(req.params.code);
  if (!closed) {
    res.status(404).json({ error: 'Room not found.' });
    return;
  }
  res.json({ ok: true });
});

app.delete(
  '/api/admin/auctions/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const deleted = await deleteCompletedAuction(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Completed auction not found.' });
      return;
    }
    res.json({ ok: true });
  })
);

// ================= UNKNOWN API ROUTES (404 JSON) =================
app.all(['/api', '/api/*'], (_req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

// ================= GLOBAL EXPRESS ERROR HANDLER =================
app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const errObj = err as { status?: number; statusCode?: number; type?: string; name?: string; message?: string };
  const status = errObj?.status || errObj?.statusCode || 500;

  if (errObj?.type === 'entity.too.large' || status === 413) {
    res.status(413).json({ error: 'Request payload is too large.' });
    return;
  }
  if (err instanceof SyntaxError && status === 400) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }

  logServerEvent('ERROR', 'unhandled_http_error', {
    ip: getClientIp(req),
    details: `${req.method} ${req.path} -> ${errObj?.name || 'Error'}: ${IS_PROD ? 'internal error' : errObj?.message || 'unknown'}`,
  });

  if (res.headersSent) return;

  if (req.path.startsWith('/api/')) {
    res.status(status >= 400 && status < 600 ? status : 500).json({
      error: status >= 400 && status < 500 ? 'Request failed.' : 'Internal server error.',
    });
    return;
  }
  res.status(500).send('Internal server error.');
});

// ================= VITE MIDDLEWARE / STATIC SERVING =================
async function startServer() {
  await initDatabase();

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    logServerEvent('INFO', 'server_started', {
      details: `Listening on port ${PORT} (${IS_PROD ? 'production' : 'development'}, db=${getDatabaseEngine()})`,
    });
  });
}

async function gracefulShutdown(signal: 'SIGTERM' | 'SIGINT') {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logServerEvent('INFO', 'server_shutdown_started', {
    details: `Received ${signal}; beginning graceful shutdown.`,
  });

  const forceExitTimer = setTimeout(() => {
    logServerEvent('ERROR', 'server_shutdown_timeout', {
      details: `Forced exit after timeout during ${signal}.`,
    });
    process.exit(1);
  }, 8000);
  forceExitTimer.unref();

  try {
    clearInterval(wsHeartbeatInterval);
    clearInterval(adminSessionCleanup);
    stopSecurityCleanup();
    auctionEngine.shutdown();

    for (const client of Array.from(clients)) {
      try {
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.close(1001, 'Server shutting down');
        } else {
          client.ws.terminate();
        }
      } catch {
        try {
          client.ws.terminate();
        } catch {
          // ignore
        }
      }
    }
    clients.clear();

    await new Promise<void>((resolve) => {
      wss.close(() => resolve());
    });

    await new Promise<void>((resolve) => {
      if (!httpServer.listening) {
        resolve();
        return;
      }
      httpServer.close(() => resolve());
      if (typeof httpServer.closeIdleConnections === 'function') {
        httpServer.closeIdleConnections();
      }
    });

    const dbClose = await closeDatabaseSafely();
    logServerEvent('INFO', 'server_shutdown_complete', {
      details: `signal=${signal} engine=${getDatabaseEngine()} walCheckpointed=${dbClose.checkpointed} dbClosed=${dbClose.closed}`,
    });

    clearTimeout(forceExitTimer);
    process.exit(0);
  } catch {
    logServerEvent('ERROR', 'server_shutdown_error', {
      details: `Unexpected error during ${signal} shutdown.`,
    });
    await closeDatabaseSafely().catch(() => undefined);
    clearTimeout(forceExitTimer);
    process.exit(1);
  }
}

process.on('SIGTERM', () => {
  void gracefulShutdown('SIGTERM');
});

process.on('SIGINT', () => {
  void gracefulShutdown('SIGINT');
});

startServer().catch(async (err: unknown) => {
  const message = err instanceof Error ? err.message : 'Unknown startup error';
  logServerEvent('ERROR', 'server_startup_failed', {
    details: `Failed to start Cricket Arena server: ${IS_PROD ? 'initialization failed' : message}`,
  });
  await closeDatabaseSafely().catch(() => undefined);
  process.exit(1);
});
