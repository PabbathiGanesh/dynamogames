import fs from 'fs';
import path from 'path';

export type AuditLevel = 'INFO' | 'WARN' | 'ERROR';

export interface AuditLogEntry {
  timestamp: string;
  level: AuditLevel;
  event: string;
  ip?: string;
  details?: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const LOG_FILE = path.join(DATA_DIR, 'server.log');
const MAX_IN_MEMORY_LOGS = 150;
const recentAuditLogs: AuditLogEntry[] = [];

function sanitizeLogText(input?: string): string | undefined {
  if (!input) return input;
  return input
    .replace(/\bpostgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]')
    .replace(/\bDATABASE_URL\s*[:=]\s*[^\s,;]+/gi, 'DATABASE_URL=[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/\b(ca_admin_session|ca_guest_session)=[^;\s]+/gi, '$1=[REDACTED]')
    .replace(/\b(password|passcode|token|secret|authorization|cookie)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .replace(/\bCA27-[A-Z0-9]{4}-[A-Z0-9]{4}\b/gi, 'CA27-[REDACTED]');
}

function ensureLogDirectory() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
  } catch {
    // ignore permission errors on restricted filesystems
  }
}

export function logServerEvent(
  level: AuditLevel,
  event: string,
  meta?: { ip?: string; details?: string }
): void {
  const entry: AuditLogEntry = {
    timestamp: new Date().toISOString(),
    level,
    event,
    ip: meta?.ip,
    details: sanitizeLogText(meta?.details),
  };

  recentAuditLogs.unshift(entry);
  if (recentAuditLogs.length > MAX_IN_MEMORY_LOGS) {
    recentAuditLogs.length = MAX_IN_MEMORY_LOGS;
  }

  const line = JSON.stringify(entry);
  if (level === 'ERROR') {
    process.stderr.write(`[CricketArena] ${line}\n`);
  } else if (level === 'WARN') {
    process.stderr.write(`[CricketArena] ${line}\n`);
  } else {
    process.stdout.write(`[CricketArena] ${line}\n`);
  }

  // In production, log strictly to stdout/stderr for container log aggregation (never write ephemeral log files)
  if (process.env.NODE_ENV === 'production') {
    return;
  }

  try {
    ensureLogDirectory();
    fs.appendFileSync(LOG_FILE, `${line}\n`, { mode: 0o600 });
    fs.chmodSync(LOG_FILE, 0o600);
  } catch {
    // Non-fatal if filesystem is read-only
  }
}

export function getRecentAuditLogs(limit = 50): AuditLogEntry[] {
  return recentAuditLogs.slice(0, Math.min(limit, MAX_IN_MEMORY_LOGS));
}
