import crypto from 'crypto';
import type { IncomingMessage } from 'http';
import type { Request, Response } from 'express';

export const ADMIN_COOKIE_NAME = 'ca_admin_session';
export const ADMIN_SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
export const ADMIN_SESSION_TTL_SECONDS = Math.floor(ADMIN_SESSION_TTL_MS / 1000);

// ================= RATE LIMITING & TEMPORARY LOCKOUT =================
interface FailureTracker {
  attempts: number[];
  lockedUntil: number;
}

interface RateBucketEntry {
  timestamps: number[];
  windowMs: number;
  expiresAt: number;
}

const adminLoginFailures = new Map<string, FailureTracker>();
const genericRateBuckets = new Map<string, RateBucketEntry>();

const ADMIN_MAX_FAILURES = 5;
const ADMIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const ADMIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes temporary lockout
const RATE_LIMIT_CLEANUP_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes

function normalizeIp(raw: string | undefined): string {
  const cleaned = (raw || '').trim();
  if (!cleaned) return 'unknown';
  return cleaned.startsWith('::ffff:') ? cleaned.slice(7) : cleaned;
}

export function getClientIp(req: Request): string {
  // Rely on Express's proxy-trusted req.ip (configured via app.set('trust proxy', 1))
  // rather than manually trusting the client-spoofable leftmost X-Forwarded-For entry.
  return normalizeIp(req.ip || req.socket.remoteAddress);
}

export function getUpgradeClientIp(req: IncomingMessage): string {
  // For raw HTTP upgrade requests outside Express routing, use the socket remote address
  // directly rather than trusting client-controlled X-Forwarded-For headers.
  return normalizeIp(req.socket.remoteAddress);
}

export function pruneRateLimitMaps(now = Date.now()): {
  removedLockouts: number;
  removedBuckets: number;
} {
  let removedLockouts = 0;
  for (const [ip, tracker] of adminLoginFailures.entries()) {
    tracker.attempts = tracker.attempts.filter((ts) => now - ts < ADMIN_WINDOW_MS);
    if (tracker.lockedUntil <= now && tracker.attempts.length === 0) {
      adminLoginFailures.delete(ip);
      removedLockouts += 1;
    }
  }

  let removedBuckets = 0;
  for (const [key, entry] of genericRateBuckets.entries()) {
    if (entry.expiresAt <= now) {
      genericRateBuckets.delete(key);
      removedBuckets += 1;
      continue;
    }
    entry.timestamps = entry.timestamps.filter((ts) => now - ts < entry.windowMs);
    if (entry.timestamps.length === 0) {
      genericRateBuckets.delete(key);
      removedBuckets += 1;
    }
  }

  return { removedLockouts, removedBuckets };
}

const rateLimitCleanupTimer = setInterval(() => {
  pruneRateLimitMaps();
}, RATE_LIMIT_CLEANUP_INTERVAL_MS);
rateLimitCleanupTimer.unref();

export function stopSecurityCleanup(): void {
  clearInterval(rateLimitCleanupTimer);
}

export function checkAdminLoginLockout(ip: string): {
  locked: boolean;
  retryAfterSeconds: number;
  remainingAttempts: number;
} {
  const now = Date.now();
  const tracker = adminLoginFailures.get(ip);
  if (!tracker) {
    return { locked: false, retryAfterSeconds: 0, remainingAttempts: ADMIN_MAX_FAILURES };
  }

  if (tracker.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((tracker.lockedUntil - now) / 1000)),
      remainingAttempts: 0,
    };
  }

  // Prune expired attempts outside window
  tracker.attempts = tracker.attempts.filter((ts) => now - ts < ADMIN_WINDOW_MS);
  if (tracker.attempts.length === 0) {
    adminLoginFailures.delete(ip);
    return { locked: false, retryAfterSeconds: 0, remainingAttempts: ADMIN_MAX_FAILURES };
  }

  return {
    locked: false,
    retryAfterSeconds: 0,
    remainingAttempts: Math.max(0, ADMIN_MAX_FAILURES - tracker.attempts.length),
  };
}

export function recordAdminLoginFailure(ip: string): {
  locked: boolean;
  retryAfterSeconds: number;
  remainingAttempts: number;
} {
  const now = Date.now();
  const tracker = adminLoginFailures.get(ip) || { attempts: [], lockedUntil: 0 };
  tracker.attempts = tracker.attempts.filter((ts) => now - ts < ADMIN_WINDOW_MS);
  tracker.attempts.push(now);

  if (tracker.attempts.length >= ADMIN_MAX_FAILURES) {
    tracker.lockedUntil = now + ADMIN_LOCKOUT_MS;
    adminLoginFailures.set(ip, tracker);
    return {
      locked: true,
      retryAfterSeconds: Math.ceil(ADMIN_LOCKOUT_MS / 1000),
      remainingAttempts: 0,
    };
  }

  adminLoginFailures.set(ip, tracker);
  return {
    locked: false,
    retryAfterSeconds: 0,
    remainingAttempts: Math.max(0, ADMIN_MAX_FAILURES - tracker.attempts.length),
  };
}

export function clearAdminLoginFailures(ip: string): void {
  adminLoginFailures.delete(ip);
}

export function checkSlidingRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const existing = genericRateBuckets.get(bucketKey);
  const list = (existing?.timestamps || []).filter((ts) => now - ts < windowMs);
  if (list.length >= maxRequests) {
    const oldest = list[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    genericRateBuckets.set(bucketKey, {
      timestamps: list,
      windowMs,
      expiresAt: list[list.length - 1] + windowMs,
    });
    return { allowed: false, retryAfterSeconds };
  }
  list.push(now);
  genericRateBuckets.set(bucketKey, {
    timestamps: list,
    windowMs,
    expiresAt: now + windowMs,
  });
  return { allowed: true, retryAfterSeconds: 0 };
}

// ================= HTTP-ONLY ADMIN SESSION COOKIES =================
export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function isHttpsRequest(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  const isLocalhost =
    host === 'localhost' ||
    host.startsWith('localhost:') ||
    host === '127.0.0.1' ||
    host.startsWith('127.0.0.1:');
  if (req.secure || xfProto.includes('https')) return true;
  return process.env.NODE_ENV === 'production' && !isLocalhost;
}

export function setAdminSessionCookie(req: Request, res: Response, rawToken: string): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    `Max-Age=${ADMIN_SESSION_TTL_SECONDS}`,
    'HttpOnly',
  ];
  if (https) {
    // Secure + SameSite=None + Partitioned supports both top-level HTTPS and embedded preview iframes
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    // Plain localhost HTTP development/testing fallback
    parts.push('SameSite=Strict');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearAdminSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${ADMIN_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Strict');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function extractAdminCookie(req: Request): string {
  const cookies = parseCookies(req);
  return cookies[ADMIN_COOKIE_NAME] || '';
}

function getExplicitAllowedOrigins(req: IncomingMessage): Set<string> {
  const allowed = new Set<string>();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const xfProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const isLocalhost =
    host === 'localhost' ||
    host.startsWith('localhost:') ||
    host === '127.0.0.1' ||
    host.startsWith('127.0.0.1:');

  if (host) {
    allowed.add(`https://${host}`);
    if (isLocalhost || (xfProto !== 'https' && process.env.NODE_ENV !== 'production')) {
      allowed.add(`http://${host}`);
    }
  }

  const extraOrigins: string[] = [];
  if (process.env.APP_URL?.trim()) {
    extraOrigins.push(process.env.APP_URL.trim());
  }
  if (process.env.ALLOWED_ORIGINS?.trim()) {
    for (const part of process.env.ALLOWED_ORIGINS.split(',')) {
      const cleaned = part.trim();
      if (cleaned && cleaned !== '*') {
        extraOrigins.push(cleaned);
      }
    }
  }

  for (const raw of extraOrigins) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        allowed.add(parsed.origin.toLowerCase());
      }
    } catch {
      // Ignore malformed env origin entries
    }
  }

  return allowed;
}

export function isAllowedWebSocketOrigin(req: IncomingMessage): boolean {
  const originHeader = req.headers.origin;
  if (typeof originHeader !== 'string' || !originHeader.trim()) {
    return false;
  }
  try {
    const parsed = new URL(originHeader.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const allowed = getExplicitAllowedOrigins(req);
    return allowed.has(parsed.origin.toLowerCase());
  } catch {
    return false;
  }
}

// ================= CSRF PROTECTION FOR COOKIE-AUTHENTICATED MUTATIONS =================
export function verifySameOriginOrHeader(req: Request): boolean {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.trim().length > 0) {
    // When Origin is present, it must strictly match an allowed origin (never allow cross-site Origin)
    return isAllowedWebSocketOrigin(req);
  }

  // When Origin is absent, require the explicit non-simple SPA header
  const requestedWith = String(req.headers['x-requested-with'] || '');
  return requestedWith === 'CricketArenaSPA' || requestedWith === 'CricketArena';
}

// ================= CONSTANT-TIME SECRET COMPARISON =================
export function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

// ================= OPTIONAL GOOGLE OAUTH ADMIN VERIFICATION =================
export function getGoogleAdminOAuthConfig(): {
  enabled: boolean;
  clientId: string | null;
  allowedEmail: string | null;
} {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() || '';
  const allowedEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || '';
  const enabled = clientId.length > 0 && allowedEmail.length > 0;
  return {
    enabled,
    clientId: enabled ? clientId : null,
    allowedEmail: enabled ? allowedEmail : null,
  };
}

export async function verifyGoogleAdminIdToken(
  idToken: string
): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  const cfg = getGoogleAdminOAuthConfig();
  if (!cfg.enabled || !cfg.clientId || !cfg.allowedEmail) {
    return { ok: false, error: 'Google OAuth admin sign-in is not configured on this server.' };
  }

  const cleanToken = idToken.trim();
  if (!cleanToken || cleanToken.length < 20) {
    return { ok: false, error: 'Invalid Google credential token.' };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(cleanToken)}`,
      { signal: controller.signal }
    );
    clearTimeout(timeout);

    if (!res.ok) {
      return { ok: false, error: 'Google token verification failed.' };
    }

    const payload = (await res.json()) as {
      aud?: string;
      email?: string;
      email_verified?: string | boolean;
      exp?: string;
    };

    if (payload.aud !== cfg.clientId) {
      return { ok: false, error: 'Google token audience mismatch.' };
    }
    const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
    const tokenEmail = String(payload.email || '').trim().toLowerCase();
    const expSec = Number(payload.exp || 0);
    if (!emailVerified || !tokenEmail || (expSec > 0 && expSec * 1000 < Date.now())) {
      return { ok: false, error: 'Google account email is unverified or token expired.' };
    }

    if (!timingSafeStringEqual(tokenEmail, cfg.allowedEmail)) {
      return { ok: false, error: 'This Google account is not authorized for administrator access.' };
    }

    return { ok: true, email: tokenEmail };
  } catch {
    return { ok: false, error: 'Unable to verify Google sign-in token right now.' };
  }
}
