import 'dotenv/config';
import Database from 'better-sqlite3';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import type { PoolConfig, QueryResultRow } from 'pg';

const { Pool } = pg;

export type ColumnKind = 'text' | 'integer' | 'bigint' | 'boolean' | 'timestamp' | 'jsonb';

export interface ColumnSpec {
  readonly name: string;
  readonly kind: ColumnKind;
  readonly nonNullDefaultEmpty?: boolean;
  readonly fallbackFromColumn?: string;
}

export interface TableSpec {
  readonly name:
    | 'db_meta'
    | 'franchises'
    | 'auction_rules'
    | 'admin_config'
    | 'guests'
    | 'players'
    | 'completed_auctions'
    | 'completed_auction_squads';
  readonly orderBy: string;
  readonly columns: readonly ColumnSpec[];
  readonly hasSerialId?: boolean;
}

/**
 * Exact foreign-key-safe migration order and canonical full-column definitions
 * aligned 1:1 with data/cricket_arena.db and supabase/schema.sql.
 * (active_rooms is intentionally excluded; it belongs to Phase 2C.)
 *
 * Recommended fresh PostgreSQL initialization order:
 *   1. Apply supabase/schema.sql to the empty PostgreSQL database.
 *   2. Run this script (scripts/migrate-sqlite-to-postgres.ts) against the empty database.
 *   3. Start the application with DATABASE_URL configured.
 */
export const MIGRATION_TABLE_SPECS: readonly TableSpec[] = [
  {
    name: 'db_meta',
    orderBy: 'key ASC',
    columns: [
      { name: 'key', kind: 'text' },
      { name: 'value', kind: 'text' },
    ],
  },
  {
    name: 'franchises',
    orderBy: 'code ASC',
    columns: [
      { name: 'code', kind: 'text' },
      { name: 'name', kind: 'text' },
      { name: 'short_name', kind: 'text' },
      { name: 'city', kind: 'text' },
      { name: 'primary_color', kind: 'text' },
      { name: 'secondary_color', kind: 'text' },
      { name: 'initial_purse_lakhs', kind: 'integer' },
      { name: 'official_purse_lakhs', kind: 'integer', fallbackFromColumn: 'initial_purse_lakhs' },
      { name: 'notes', kind: 'text', nonNullDefaultEmpty: true },
    ],
  },
  {
    name: 'auction_rules',
    orderBy: 'id ASC',
    columns: [
      { name: 'id', kind: 'integer' },
      { name: 'max_squad_size', kind: 'integer' },
      { name: 'max_overseas', kind: 'integer' },
      { name: 'countdown_seconds', kind: 'integer' },
      { name: 'min_squad_size', kind: 'integer' },
      { name: 'bid_increment_low_lakhs', kind: 'integer' },
      { name: 'bid_increment_mid_lakhs', kind: 'integer' },
      { name: 'bid_increment_high_lakhs', kind: 'integer' },
      { name: 'ai_decision_speed_ms', kind: 'integer' },
    ],
  },
  {
    name: 'admin_config',
    orderBy: 'id ASC',
    columns: [
      { name: 'id', kind: 'integer' },
      { name: 'password_hash', kind: 'text' },
      { name: 'salt', kind: 'text' },
      { name: 'claimed_at', kind: 'timestamp' },
    ],
  },
  {
    name: 'guests',
    orderBy: 'guest_id ASC',
    columns: [
      { name: 'guest_id', kind: 'text' },
      { name: 'username', kind: 'text' },
      { name: 'recovery_code_hash', kind: 'text' },
      { name: 'session_token_hash', kind: 'text' },
      { name: 'created_at', kind: 'timestamp' },
      { name: 'last_seen_at', kind: 'timestamp' },
    ],
  },
  {
    name: 'players',
    orderBy: 'id ASC',
    columns: [
      { name: 'id', kind: 'text' },
      { name: 'name', kind: 'text' },
      { name: 'image_url', kind: 'text' },
      { name: 'country', kind: 'text' },
      { name: 'is_overseas', kind: 'boolean' },
      { name: 'role', kind: 'text' },
      { name: 'official_specialism', kind: 'text', nonNullDefaultEmpty: true },
      { name: 'batting_style', kind: 'text', nonNullDefaultEmpty: true },
      { name: 'bowling_style', kind: 'text', nonNullDefaultEmpty: true },
      { name: 'capped_status', kind: 'text' },
      { name: 'base_price_lakhs', kind: 'integer' },
      { name: 'status', kind: 'text' },
      { name: 'previous_franchise', kind: 'text' },
      { name: 'retained_franchise', kind: 'text' },
      { name: 'retained_price_lakhs', kind: 'integer' },
      { name: 'auction_set', kind: 'text' },
      { name: 'serial_number', kind: 'integer' },
      { name: 'set_number', kind: 'integer' },
      { name: 'set_code', kind: 'text' },
      { name: 'category_name', kind: 'text', nonNullDefaultEmpty: true },
      { name: 'state_association', kind: 'text' },
      { name: 'dob', kind: 'text' },
      { name: 'age', kind: 'integer' },
      { name: 'traded_player', kind: 'boolean' },
      { name: 'batting_rating', kind: 'integer' },
      { name: 'bowling_rating', kind: 'integer' },
      { name: 'fielding_rating', kind: 'integer' },
      { name: 'overall_rating', kind: 'integer' },
      { name: 'notes', kind: 'text', nonNullDefaultEmpty: true },
      { name: 'data_source', kind: 'text' },
    ],
  },
  {
    name: 'completed_auctions',
    orderBy: 'id ASC',
    columns: [
      { name: 'id', kind: 'text' },
      { name: 'room_code', kind: 'text' },
      { name: 'room_name', kind: 'text' },
      { name: 'mode', kind: 'text' },
      { name: 'completed_at', kind: 'timestamp' },
      { name: 'total_players_sold', kind: 'integer' },
      { name: 'total_players_unsold', kind: 'integer' },
      { name: 'total_spend_lakhs', kind: 'integer' },
      { name: 'top_buy_player_name', kind: 'text' },
      { name: 'top_buy_franchise', kind: 'text' },
      { name: 'top_buy_price_lakhs', kind: 'integer' },
      { name: 'payload_json', kind: 'jsonb' },
    ],
  },
  {
    name: 'completed_auction_squads',
    orderBy: 'id ASC',
    hasSerialId: true,
    columns: [
      { name: 'id', kind: 'bigint' },
      { name: 'auction_id', kind: 'text' },
      { name: 'franchise_code', kind: 'text' },
      { name: 'player_id', kind: 'text' },
      { name: 'player_name', kind: 'text' },
      { name: 'role', kind: 'text' },
      { name: 'country', kind: 'text' },
      { name: 'is_overseas', kind: 'boolean' },
      { name: 'purchase_price_lakhs', kind: 'integer' },
      { name: 'acquired_via', kind: 'text' },
      { name: 'batting_rating', kind: 'integer' },
      { name: 'bowling_rating', kind: 'integer' },
      { name: 'fielding_rating', kind: 'integer' },
    ],
  },
];

export interface PgClientLike {
  query<T extends QueryResultRow = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number | null }>;
  release(): void;
}

export interface PgPoolLike {
  connect(): Promise<PgClientLike>;
  end(): Promise<void>;
}

export interface TableMigrationComparison {
  table: TableSpec['name'];
  sourceCount: number;
  destCount: number;
  sourceSha256: string;
  destSha256: string;
  match: boolean;
}

export type MigrationStatus = 'MIGRATED' | 'ALREADY_MIGRATED' | 'CONFLICT' | 'FAILED';

export interface MigrationReport {
  status: MigrationStatus;
  sqliteIntegrity: string;
  sourceDbFile: string;
  targetHost: string;
  tables: TableMigrationComparison[];
  totalSourceRows: number;
  totalDestRows: number;
  combinedSourceSha256: string;
  combinedDestSha256: string;
  overallMatch: boolean;
  message: string;
}

export function sanitizeSecretText(input: string): string {
  return input
    .replace(/\bpostgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]')
    .replace(/\bDATABASE_URL\s*[:=]\s*[^\s,;]+/gi, 'DATABASE_URL=[REDACTED]')
    .replace(/\b(password|passcode|token|secret)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');
}

export function extractSafeTargetHost(databaseUrl?: string): string {
  if (!databaseUrl) return 'injected-test-client';
  try {
    const parsed = new URL(databaseUrl);
    return parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
  } catch {
    return 'invalid-url';
  }
}

export function canonicalizeJsonValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    return value.map(canonicalizeJsonValue);
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = canonicalizeJsonValue(record[key]);
    }
    return sorted;
  }
  return value;
}

export function canonicalizeColumnValue(
  rawValue: unknown,
  col: ColumnSpec,
  fullRow: Record<string, unknown>
): unknown {
  let val = rawValue;
  if ((val === null || val === undefined) && col.fallbackFromColumn) {
    val = fullRow[col.fallbackFromColumn];
  }
  if (val === null || val === undefined) {
    return col.nonNullDefaultEmpty ? '' : null;
  }

  switch (col.kind) {
    case 'boolean': {
      if (typeof val === 'boolean') return val;
      if (typeof val === 'number') return val === 1;
      if (typeof val === 'string') {
        const lower = val.trim().toLowerCase();
        return lower === '1' || lower === 'true' || lower === 't';
      }
      return Boolean(val);
    }
    case 'integer':
    case 'bigint': {
      const n = Number(val);
      if (!Number.isFinite(n)) {
        throw new Error(`Non-numeric value encountered for integer column ${col.name}`);
      }
      return Math.trunc(n);
    }
    case 'timestamp': {
      const date = val instanceof Date ? val : new Date(String(val));
      if (Number.isNaN(date.getTime())) {
        throw new Error(`Invalid timestamp encountered for column ${col.name}`);
      }
      return date.toISOString();
    }
    case 'jsonb': {
      const parsed = typeof val === 'string' ? JSON.parse(val) : val;
      return canonicalizeJsonValue(parsed);
    }
    case 'text':
    default:
      return String(val);
  }
}

export function canonicalizeRow(
  row: Record<string, unknown>,
  spec: TableSpec
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const col of spec.columns) {
    out[col.name] = canonicalizeColumnValue(row[col.name], col, row);
  }
  return out;
}

export function computeTableCanonicalHash(
  rows: Record<string, unknown>[],
  spec: TableSpec
): { canonicalRows: Record<string, unknown>[]; sha256: string } {
  const canonicalRows = rows.map((r) => canonicalizeRow(r, spec));
  const sha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify(canonicalRows))
    .digest('hex');
  return { canonicalRows, sha256 };
}

export function computeCombinedHash(
  entries: Array<{ table: string; count: number; sha256: string }>
): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(entries))
    .digest('hex');
}

function isCompatiblePgDataType(kind: ColumnKind, pgDataType: string): boolean {
  const dt = pgDataType.trim().toLowerCase();
  switch (kind) {
    case 'text':
      return dt === 'text' || dt === 'character varying' || dt === 'varchar';
    case 'integer':
      return dt === 'integer' || dt === 'bigint' || dt === 'smallint';
    case 'bigint':
      return dt === 'bigint' || dt === 'integer';
    case 'boolean':
      return dt === 'boolean';
    case 'timestamp':
      return (
        dt === 'timestamp with time zone' ||
        dt === 'timestamp without time zone' ||
        dt === 'timestamptz' ||
        dt === 'text'
      );
    case 'jsonb':
      return dt === 'jsonb' || dt === 'json' || dt === 'text';
    default:
      return false;
  }
}

function buildPgPoolConfig(databaseUrl: string): PoolConfig {
  const config: PoolConfig = {
    connectionString: databaseUrl,
    max: 4,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 10_000,
  };

  let isLocalhost = false;
  let sslMode = (process.env.PGSSLMODE || '').trim().toLowerCase();
  try {
    const parsed = new URL(databaseUrl);
    const host = parsed.hostname.toLowerCase();
    isLocalhost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    const urlSslMode = parsed.searchParams.get('sslmode')?.trim().toLowerCase();
    if (urlSslMode) sslMode = urlSslMode;
  } catch {
    // Allow pg to surface connection URL errors
  }

  if (sslMode === 'disable') {
    config.ssl = false;
  } else if (process.env.PGSSL_CA_CERT?.trim()) {
    config.ssl = { ca: process.env.PGSSL_CA_CERT, rejectUnauthorized: true };
  } else if (
    sslMode === 'verify-full' ||
    sslMode === 'verify-ca' ||
    process.env.PGSSL_REJECT_UNAUTHORIZED === 'true'
  ) {
    config.ssl = { rejectUnauthorized: true };
  } else if (!isLocalhost || sslMode === 'require') {
    config.ssl = { rejectUnauthorized: false };
  }

  return config;
}

async function verifyPostgresSchemaCompatibility(client: PgClientLike): Promise<void> {
  const res = await client.query<{
    table_name: string;
    column_name: string;
    data_type: string;
  }>(
    `
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position
    `
  );

  const schemaMap = new Map<string, Map<string, string>>();
  for (const row of res.rows) {
    const tbl = String(row.table_name);
    let colMap = schemaMap.get(tbl);
    if (!colMap) {
      colMap = new Map<string, string>();
      schemaMap.set(tbl, colMap);
    }
    colMap.set(String(row.column_name), String(row.data_type));
  }

  const incompatibilities: string[] = [];
  for (const spec of MIGRATION_TABLE_SPECS) {
    const colMap = schemaMap.get(spec.name);
    if (!colMap) {
      incompatibilities.push(`Missing table: public.${spec.name}`);
      continue;
    }
    for (const col of spec.columns) {
      const actualType = colMap.get(col.name);
      if (!actualType) {
        incompatibilities.push(`Missing column: public.${spec.name}.${col.name}`);
      } else if (!isCompatiblePgDataType(col.kind, actualType)) {
        incompatibilities.push(
          `Incompatible type on public.${spec.name}.${col.name}: expected ${col.kind}, found ${actualType}`
        );
      }
    }
  }

  if (incompatibilities.length > 0) {
    throw new Error(
      `Destination PostgreSQL schema is not compatible (apply supabase/schema.sql first): ${incompatibilities.join('; ')}`
    );
  }
}

async function snapshotDestinationTables(
  client: PgClientLike
): Promise<Map<TableSpec['name'], { count: number; sha256: string }>> {
  const map = new Map<TableSpec['name'], { count: number; sha256: string }>();
  for (const spec of MIGRATION_TABLE_SPECS) {
    const colList = spec.columns.map((c) => c.name).join(', ');
    const res = await client.query<Record<string, unknown>>(
      `SELECT ${colList} FROM public.${spec.name} ORDER BY ${spec.orderBy}`
    );
    const { sha256 } = computeTableCanonicalHash(res.rows, spec);
    map.set(spec.name, { count: res.rows.length, sha256 });
  }
  return map;
}

function buildComparison(
  sourceSnapshots: Map<TableSpec['name'], { canonicalRows: Record<string, unknown>[]; sha256: string }>,
  destSnapshots: Map<TableSpec['name'], { count: number; sha256: string }>
): {
  tables: TableMigrationComparison[];
  totalSourceRows: number;
  totalDestRows: number;
  combinedSourceSha256: string;
  combinedDestSha256: string;
  overallMatch: boolean;
} {
  const tables: TableMigrationComparison[] = [];
  let totalSourceRows = 0;
  let totalDestRows = 0;

  for (const spec of MIGRATION_TABLE_SPECS) {
    const src = sourceSnapshots.get(spec.name)!;
    const dst = destSnapshots.get(spec.name)!;
    totalSourceRows += src.canonicalRows.length;
    totalDestRows += dst.count;
    tables.push({
      table: spec.name,
      sourceCount: src.canonicalRows.length,
      destCount: dst.count,
      sourceSha256: src.sha256,
      destSha256: dst.sha256,
      match: src.canonicalRows.length === dst.count && src.sha256 === dst.sha256,
    });
  }

  const combinedSourceSha256 = computeCombinedHash(
    tables.map((t) => ({ table: t.table, count: t.sourceCount, sha256: t.sourceSha256 }))
  );
  const combinedDestSha256 = computeCombinedHash(
    tables.map((t) => ({ table: t.table, count: t.destCount, sha256: t.destSha256 }))
  );

  return {
    tables,
    totalSourceRows,
    totalDestRows,
    combinedSourceSha256,
    combinedDestSha256,
    overallMatch: tables.every((t) => t.match) && combinedSourceSha256 === combinedDestSha256,
  };
}

export interface RunMigrationOptions {
  sqlitePath: string;
  databaseUrl?: string;
  pgPool?: PgPoolLike;
}

export async function runSqliteToPostgresMigration(
  options: RunMigrationOptions
): Promise<MigrationReport> {
  const resolvedSqlitePath = path.resolve(options.sqlitePath);
  const sourceDbFile = path.basename(resolvedSqlitePath);
  const targetHost = extractSafeTargetHost(options.databaseUrl);

  if (!options.pgPool && (!options.databaseUrl || !options.databaseUrl.trim())) {
    throw new Error(
      'DATABASE_URL is required to run migration. Refusing to connect without an explicit PostgreSQL target.'
    );
  }

  // 1. Open source SQLite database strictly in read-only mode
  const sqliteDb = new Database(resolvedSqlitePath, {
    readonly: true,
    fileMustExist: true,
  });

  let sqliteIntegrity = 'unknown';
  const sourceSnapshots = new Map<
    TableSpec['name'],
    { canonicalRows: Record<string, unknown>[]; sha256: string }
  >();

  try {
    // 2. Verify SQLite integrity before reading or connecting to PostgreSQL
    sqliteIntegrity = String(sqliteDb.pragma('integrity_check', { simple: true }));
    if (sqliteIntegrity !== 'ok') {
      throw new Error(`SQLite PRAGMA integrity_check failed: ${sqliteIntegrity}`);
    }

    // Read and canonically hash every table from SQLite
    for (const spec of MIGRATION_TABLE_SPECS) {
      const colList = spec.columns.map((c) => c.name).join(', ');
      const rows = sqliteDb
        .prepare(`SELECT ${colList} FROM ${spec.name} ORDER BY ${spec.orderBy}`)
        .all() as Record<string, unknown>[];
      sourceSnapshots.set(spec.name, computeTableCanonicalHash(rows, spec));
    }
  } finally {
    sqliteDb.close();
  }

  // 3. Connect to PostgreSQL using either explicit DATABASE_URL or injected test pool
  const ownsPool = !options.pgPool;
  const pool: PgPoolLike =
    options.pgPool ?? (new Pool(buildPgPoolConfig(options.databaseUrl!.trim())) as unknown as PgPoolLike);

  const client = await pool.connect();
  let inTransaction = false;

  try {
    // 4. Verify destination schema compatibility before starting writes
    await verifyPostgresSchemaCompatibility(client);

    await client.query('BEGIN');
    inTransaction = true;

    // 5. Inspect destination state inside the transaction (non-destructive conflict policy)
    const preDestSnapshots = await snapshotDestinationTables(client);
    const preComparison = buildComparison(sourceSnapshots, preDestSnapshots);

    if (preComparison.totalDestRows > 0) {
      await client.query('ROLLBACK');
      inTransaction = false;

      if (preComparison.overallMatch) {
        return {
          status: 'ALREADY_MIGRATED',
          sqliteIntegrity,
          sourceDbFile,
          targetHost,
          ...preComparison,
          message:
            'Destination PostgreSQL database already matches source SQLite 100% across all 8 tables (counts and full-column SHA-256 hashes). No data was modified.',
        };
      }

      const conflictingTables = preComparison.tables
        .filter((t) => !t.match)
        .map((t) => `${t.table} (source=${t.sourceCount}, dest=${t.destCount})`)
        .join(', ');

      return {
        status: 'CONFLICT',
        sqliteIntegrity,
        sourceDbFile,
        targetHost,
        ...preComparison,
        message: `Non-empty destination conflicts with source SQLite on: ${conflictingTables}. Stopped without modifying or overwriting any destination data.`,
      };
    }

    // 6. Destination is verified empty -> copy all tables in foreign-key-safe order (plain INSERT only; never UPSERT)
    for (const spec of MIGRATION_TABLE_SPECS) {
      const src = sourceSnapshots.get(spec.name)!;
      if (src.canonicalRows.length === 0) continue;

      const colNames = spec.columns.map((c) => c.name).join(', ');
      const placeholders = spec.columns
        .map((c, idx) => (c.kind === 'jsonb' ? `$${idx + 1}::jsonb` : `$${idx + 1}`))
        .join(', ');
      const insertSql = `INSERT INTO public.${spec.name} (${colNames}) VALUES (${placeholders})`;

      for (const row of src.canonicalRows) {
        const values = spec.columns.map((c) => {
          const val = row[c.name];
          return c.kind === 'jsonb' ? JSON.stringify(val) : val;
        });
        await client.query(insertSql, values);
      }

      // 7. Synchronize BIGSERIAL sequence after preserving explicit IDs
      if (spec.hasSerialId) {
        await client.query(
          `
            SELECT setval(
              pg_get_serial_sequence('public.${spec.name}', 'id'),
              COALESCE((SELECT MAX(id) FROM public.${spec.name}), 1),
              (SELECT COUNT(*) > 0 FROM public.${spec.name})
            )
          `
        );
      }
    }

    // 8. Validate complete post-migration count & full-column SHA-256 parity BEFORE COMMIT
    const postDestSnapshots = await snapshotDestinationTables(client);
    const postComparison = buildComparison(sourceSnapshots, postDestSnapshots);

    if (!postComparison.overallMatch) {
      await client.query('ROLLBACK');
      inTransaction = false;
      const mismatched = postComparison.tables
        .filter((t) => !t.match)
        .map((t) => t.table)
        .join(', ');
      return {
        status: 'FAILED',
        sqliteIntegrity,
        sourceDbFile,
        targetHost,
        ...postComparison,
        message: `Post-migration parity verification failed on: ${mismatched}. Transaction rolled back cleanly.`,
      };
    }

    await client.query('COMMIT');
    inTransaction = false;

    return {
      status: 'MIGRATED',
      sqliteIntegrity,
      sourceDbFile,
      targetHost,
      ...postComparison,
      message:
        'Migration succeeded atomically. All 8 tables verified with 100% row-count and full-column SHA-256 parity.',
    };
  } catch (err) {
    if (inTransaction) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure on broken connection
      }
    }
    const safeError = sanitizeSecretText(err instanceof Error ? err.message : String(err));
    const emptyTables: TableMigrationComparison[] = MIGRATION_TABLE_SPECS.map((spec) => {
      const src = sourceSnapshots.get(spec.name)!;
      return {
        table: spec.name,
        sourceCount: src.canonicalRows.length,
        destCount: 0,
        sourceSha256: src.sha256,
        destSha256: '',
        match: false,
      };
    });
    const totalSourceRows = emptyTables.reduce((s, t) => s + t.sourceCount, 0);
    const combinedSourceSha256 = computeCombinedHash(
      emptyTables.map((t) => ({ table: t.table, count: t.sourceCount, sha256: t.sourceSha256 }))
    );

    return {
      status: 'FAILED',
      sqliteIntegrity,
      sourceDbFile,
      targetHost,
      tables: emptyTables,
      totalSourceRows,
      totalDestRows: 0,
      combinedSourceSha256,
      combinedDestSha256: '',
      overallMatch: false,
      message: `Migration aborted and rolled back: ${safeError}`,
    };
  } finally {
    client.release();
    if (ownsPool) {
      await pool.end().catch(() => undefined);
    }
  }
}

export function formatMigrationReport(report: MigrationReport): string {
  // Never prints row contents, guest tokens/hashes, password hashes, recovery codes, or credentials
  return JSON.stringify(report, null, 2);
}

async function runCli() {
  const sqlitePath =
    process.env.CRICKET_ARENA_DB_PATH?.trim() ||
    path.resolve(process.cwd(), 'data', 'cricket_arena.db');
  const databaseUrl = process.env.DATABASE_URL?.trim();

  if (!databaseUrl) {
    process.stderr.write(
      'ERROR: DATABASE_URL environment variable is required. Refusing to connect without an explicit PostgreSQL target.\n'
    );
    process.exit(1);
  }

  try {
    const report = await runSqliteToPostgresMigration({
      sqlitePath,
      databaseUrl,
    });
    process.stdout.write(`${formatMigrationReport(report)}\n`);
    if (report.status === 'MIGRATED' || report.status === 'ALREADY_MIGRATED') {
      process.exit(0);
    }
    process.exit(1);
  } catch (err) {
    const safeMsg = sanitizeSecretText(err instanceof Error ? err.message : String(err));
    process.stderr.write(`ERROR: ${safeMsg}\n`);
    process.exit(1);
  }
}

const currentFile = fileURLToPath(import.meta.url);
const executedFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (executedFile === currentFile) {
  void runCli();
}
