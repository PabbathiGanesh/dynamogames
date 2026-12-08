import crypto from 'crypto';
import pg from 'pg';
import type { Pool as PgPool, PoolClient, PoolConfig } from 'pg';
import type {
  AuctionRules,
  CompletedAuctionDetail,
  CompletedAuctionSummary,
  CsvImportReport,
  DataMode,
  Franchise,
  FranchiseCode,
  FranchisePurseImportReport,
  Player,
  PlayerRole,
} from '../../src/shared/types.ts';
import type {
  ParsedCsvPlayerRow,
  ParsedFranchisePurseRow,
} from '../csvUtils.ts';
import { normalizePlayerKey } from '../csvUtils.ts';
import { logServerEvent } from '../logger.ts';
import { timingSafeStringEqual } from '../security.ts';
import { DEFAULT_AUCTION_RULES } from '../seedData.ts';
import type {
  AdminAuthStatus,
  DatabaseAdapter,
  DatabaseCloseResult,
  GuestAccountCreated,
  GuestAccountRecovered,
  VerifiedGuest,
} from './types.ts';
import {
  GUEST_SESSION_TTL_MS,
  generateRecoveryCode,
  hashToken,
  isAdminBootstrapDisabled,
  mapAuctionRulesRow,
  mapCompletedAuctionSummaryRow,
  mapFranchiseRow,
  mapPlayerRow,
  normalizeAuctionRulesUpdate,
  normalizePlayerForUpsert,
  sortFranchisesForDisplay,
  toIsoTimestamp,
} from './types.ts';

const { Pool } = pg;

const LAST_SEEN_THROTTLE_MS = 5 * 60 * 1000; // 5 minutes

const UPSERT_PLAYER_PG_SQL = `
  INSERT INTO players (
    id, name, image_url, country, is_overseas, role, official_specialism,
    batting_style, bowling_style, capped_status, base_price_lakhs, status,
    previous_franchise, retained_franchise, retained_price_lakhs, auction_set,
    serial_number, set_number, set_code, category_name, state_association,
    dob, age, traded_player, batting_rating, bowling_rating, fielding_rating,
    overall_rating, notes, data_source
  ) VALUES (
    $1, $2, $3, $4, $5, $6, $7,
    $8, $9, $10, $11, $12,
    $13, $14, $15, $16,
    $17, $18, $19, $20, $21,
    $22, $23, $24, $25, $26, $27,
    $28, $29, $30
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    image_url = EXCLUDED.image_url,
    country = EXCLUDED.country,
    is_overseas = EXCLUDED.is_overseas,
    role = EXCLUDED.role,
    official_specialism = EXCLUDED.official_specialism,
    batting_style = EXCLUDED.batting_style,
    bowling_style = EXCLUDED.bowling_style,
    capped_status = EXCLUDED.capped_status,
    base_price_lakhs = EXCLUDED.base_price_lakhs,
    status = EXCLUDED.status,
    previous_franchise = EXCLUDED.previous_franchise,
    retained_franchise = EXCLUDED.retained_franchise,
    retained_price_lakhs = EXCLUDED.retained_price_lakhs,
    auction_set = EXCLUDED.auction_set,
    serial_number = EXCLUDED.serial_number,
    set_number = EXCLUDED.set_number,
    set_code = EXCLUDED.set_code,
    category_name = EXCLUDED.category_name,
    state_association = EXCLUDED.state_association,
    dob = EXCLUDED.dob,
    age = EXCLUDED.age,
    traded_player = EXCLUDED.traded_player,
    batting_rating = EXCLUDED.batting_rating,
    bowling_rating = EXCLUDED.bowling_rating,
    fielding_rating = EXCLUDED.fielding_rating,
    overall_rating = EXCLUDED.overall_rating,
    notes = EXCLUDED.notes,
    data_source = EXCLUDED.data_source
`;

const SELECT_ALL_PLAYERS_PG_SQL = `
  SELECT * FROM players ORDER BY
    CASE status
      WHEN 'AVAILABLE' THEN 1
      WHEN 'RETAINED' THEN 2
      WHEN 'WITHDRAWN' THEN 3
      ELSE 4
    END,
    CASE WHEN status = 'AVAILABLE' THEN
      CASE WHEN serial_number IS NULL THEN 999999 ELSE serial_number END
    ELSE 0 END ASC,
    CASE WHEN status = 'RETAINED' THEN COALESCE(retained_franchise, 'ZZZ') ELSE '' END ASC,
    name ASC
`;

function playerToPgParams(player: Player): unknown[] {
  return [
    player.id,
    player.name,
    player.imageUrl,
    player.country,
    Boolean(player.isOverseas),
    player.role,
    player.officialSpecialism || '',
    player.battingStyle,
    player.bowlingStyle,
    player.cappedStatus,
    player.basePriceLakhs,
    player.status,
    player.previousFranchise,
    player.retainedFranchise,
    player.retainedPriceLakhs,
    player.auctionSet,
    player.serialNumber ?? null,
    player.setNumber ?? null,
    player.setCode ?? null,
    player.categoryName || '',
    player.stateAssociation ?? null,
    player.dob ?? null,
    player.age ?? null,
    Boolean(player.tradedPlayer),
    player.battingRating,
    player.bowlingRating,
    player.fieldingRating,
    player.overallRating,
    player.notes || '',
    player.dataSource,
  ];
}

function buildPoolConfig(databaseUrl: string): PoolConfig {
  const maxConnections = Math.max(2, Math.min(20, Number(process.env.PG_POOL_MAX || 10)));
  const config: PoolConfig = {
    connectionString: databaseUrl,
    max: maxConnections,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  };

  let isLocalhost = false;
  let sslMode = (process.env.PGSSLMODE || '').trim().toLowerCase();
  try {
    const parsed = new URL(databaseUrl);
    const host = parsed.hostname.toLowerCase();
    isLocalhost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    const urlSslMode = parsed.searchParams.get('sslmode')?.trim().toLowerCase();
    if (urlSslMode) {
      sslMode = urlSslMode;
    }
  } catch {
    // Let pg validate the connection string on connect
  }

  if (sslMode === 'disable') {
    config.ssl = false;
  } else if (process.env.PGSSL_CA_CERT?.trim()) {
    config.ssl = {
      ca: process.env.PGSSL_CA_CERT,
      rejectUnauthorized: true,
    };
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

class PostgresDatabaseAdapter implements DatabaseAdapter {
  public readonly engine = 'postgres' as const;
  private readonly databaseUrl: string;
  private pool: PgPool | null = null;
  private initialized = false;
  private closedExplicitly = false;
  private lastSeenUpdates = new Map<string, number>();

  constructor(databaseUrl: string) {
    this.databaseUrl = databaseUrl;
  }

  private getPool(): PgPool {
    if (this.closedExplicitly) {
      throw new Error('PostgreSQL database pool has already been closed.');
    }
    if (!this.pool) {
      const pool = new Pool(buildPoolConfig(this.databaseUrl));
      pool.on('error', (err) => {
        logServerEvent('ERROR', 'postgres_pool_error', {
          details: err?.message || 'Unexpected PostgreSQL pool error',
        });
      });
      this.pool = pool;
    }
    return this.pool;
  }

  private async withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.getPool().connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure on broken socket
      }
      throw err;
    } finally {
      client.release();
    }
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    const pool = this.getPool();

    // Non-destructive pure-DDL schema bootstrap for the 8 core tables
    // (active_rooms is deferred to Phase 2C).
    // Recommended fresh PostgreSQL initialization order:
    //   1. Apply supabase/schema.sql to the empty PostgreSQL database.
    //   2. Run scripts/migrate-sqlite-to-postgres.ts while all 8 tables are empty.
    //   3. Start the application with DATABASE_URL configured.
    // Note: init() intentionally does NOT insert default rows (such as auction_rules)
    // so starting against an empty PostgreSQL database never conflicts with initial
    // SQLite-to-PostgreSQL migration; getAuctionRules() falls back to DEFAULT_AUCTION_RULES
    // until rows are migrated or saved via updateAuctionRules().
    await pool.query(`
      CREATE TABLE IF NOT EXISTS db_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS guests (
        guest_id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        recovery_code_hash TEXT NOT NULL UNIQUE,
        session_token_hash TEXT NOT NULL UNIQUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS franchises (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        short_name TEXT NOT NULL,
        city TEXT NOT NULL,
        primary_color TEXT NOT NULL,
        secondary_color TEXT NOT NULL,
        initial_purse_lakhs INTEGER NOT NULL CHECK (initial_purse_lakhs >= 100),
        official_purse_lakhs INTEGER NOT NULL CHECK (official_purse_lakhs >= 100),
        notes TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        image_url TEXT NOT NULL,
        country TEXT NOT NULL,
        is_overseas BOOLEAN NOT NULL DEFAULT FALSE,
        role TEXT NOT NULL CHECK (role IN ('Batter', 'Bowler', 'All-rounder', 'Wicketkeeper-batter', 'Not Specified')),
        official_specialism TEXT NOT NULL DEFAULT '',
        batting_style TEXT NOT NULL DEFAULT '',
        bowling_style TEXT NOT NULL DEFAULT '',
        capped_status TEXT NOT NULL CHECK (capped_status IN ('Capped', 'Uncapped', 'Associate', 'Not Specified')),
        base_price_lakhs INTEGER NOT NULL CHECK (base_price_lakhs >= 0),
        status TEXT NOT NULL CHECK (status IN ('AVAILABLE', 'RETAINED', 'WITHDRAWN', 'SOLD', 'UNSOLD')),
        previous_franchise TEXT REFERENCES franchises(code) ON DELETE SET NULL,
        retained_franchise TEXT REFERENCES franchises(code) ON DELETE SET NULL,
        retained_price_lakhs INTEGER,
        auction_set TEXT NOT NULL DEFAULT 'General',
        serial_number INTEGER,
        set_number INTEGER,
        set_code TEXT,
        category_name TEXT NOT NULL DEFAULT '',
        state_association TEXT,
        dob TEXT,
        age INTEGER,
        traded_player BOOLEAN NOT NULL DEFAULT FALSE,
        batting_rating INTEGER NOT NULL DEFAULT 75,
        bowling_rating INTEGER NOT NULL DEFAULT 50,
        fielding_rating INTEGER NOT NULL DEFAULT 75,
        overall_rating INTEGER NOT NULL DEFAULT 75,
        notes TEXT NOT NULL DEFAULT '',
        data_source TEXT NOT NULL DEFAULT 'SIMULATOR_SAMPLE' CHECK (
          data_source IN ('OFFICIAL_PDF', 'OFFICIAL_RETENTION_CSV', 'CUSTOM_WITHDRAWN', 'SIMULATOR_SAMPLE', 'CSV_IMPORT', 'ADMIN_CUSTOM')
        )
      );

      CREATE TABLE IF NOT EXISTS auction_rules (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        max_squad_size INTEGER NOT NULL,
        max_overseas INTEGER NOT NULL,
        countdown_seconds INTEGER NOT NULL,
        min_squad_size INTEGER NOT NULL,
        bid_increment_low_lakhs INTEGER NOT NULL,
        bid_increment_mid_lakhs INTEGER NOT NULL,
        bid_increment_high_lakhs INTEGER NOT NULL,
        ai_decision_speed_ms INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admin_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS completed_auctions (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        room_name TEXT NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('SOLO', 'MULTIPLAYER')),
        completed_at TIMESTAMPTZ NOT NULL,
        total_players_sold INTEGER NOT NULL,
        total_players_unsold INTEGER NOT NULL,
        total_spend_lakhs INTEGER NOT NULL,
        top_buy_player_name TEXT,
        top_buy_franchise TEXT REFERENCES franchises(code) ON DELETE SET NULL,
        top_buy_price_lakhs INTEGER NOT NULL DEFAULT 0,
        payload_json JSONB NOT NULL
      );

      CREATE TABLE IF NOT EXISTS completed_auction_squads (
        id BIGSERIAL PRIMARY KEY,
        auction_id TEXT NOT NULL REFERENCES completed_auctions(id) ON DELETE CASCADE,
        franchise_code TEXT NOT NULL REFERENCES franchises(code) ON DELETE RESTRICT,
        player_id TEXT NOT NULL,
        player_name TEXT NOT NULL,
        role TEXT NOT NULL,
        country TEXT NOT NULL,
        is_overseas BOOLEAN NOT NULL,
        purchase_price_lakhs INTEGER NOT NULL,
        acquired_via TEXT NOT NULL CHECK (acquired_via IN ('RETAINED', 'AUCTION')),
        batting_rating INTEGER NOT NULL,
        bowling_rating INTEGER NOT NULL,
        fielding_rating INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_players_status_serial ON players(status, serial_number);
      CREATE INDEX IF NOT EXISTS idx_players_retained_franchise ON players(retained_franchise) WHERE status = 'RETAINED';
      CREATE INDEX IF NOT EXISTS idx_players_data_source ON players(data_source);
      CREATE INDEX IF NOT EXISTS idx_completed_auctions_completed_at ON completed_auctions(completed_at DESC);
      CREATE INDEX IF NOT EXISTS idx_completed_auction_squads_auction_id ON completed_auction_squads(auction_id);
      CREATE INDEX IF NOT EXISTS idx_completed_auction_squads_franchise ON completed_auction_squads(franchise_code);
      CREATE INDEX IF NOT EXISTS idx_guests_session_token_hash ON guests(session_token_hash);
      CREATE INDEX IF NOT EXISTS idx_guests_recovery_code_hash ON guests(recovery_code_hash);
    `);

    this.initialized = true;
  }

  public async checkHealth(): Promise<boolean> {
    try {
      if (this.closedExplicitly || !this.pool) return false;
      const res = await this.pool.query('SELECT 1 AS ok');
      return Number(res.rows[0]?.ok) === 1;
    } catch {
      return false;
    }
  }

  public async closeSafely(): Promise<DatabaseCloseResult> {
    this.closedExplicitly = true;
    this.lastSeenUpdates.clear();
    if (!this.pool) {
      return { checkpointed: false, closed: false };
    }
    const pool = this.pool;
    this.pool = null;
    try {
      await pool.end();
      return { checkpointed: false, closed: true };
    } catch {
      return { checkpointed: false, closed: false };
    }
  }

  // ================= GUEST QUERIES =================
  public async createGuestAccount(username: string): Promise<GuestAccountCreated> {
    const cleanName = username.trim().slice(0, 28);
    const guestId = `gst_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const recoveryCode = generateRecoveryCode();
    const sessionToken = crypto.randomBytes(32).toString('hex');
    const now = new Date().toISOString();

    await this.getPool().query(
      `
        INSERT INTO guests (guest_id, username, recovery_code_hash, session_token_hash, created_at, last_seen_at)
        VALUES ($1, $2, $3, $4, $5, $6)
      `,
      [
        guestId,
        cleanName,
        hashToken(recoveryCode.toUpperCase()),
        hashToken(sessionToken),
        now,
        now,
      ]
    );

    return {
      guestId,
      username: cleanName,
      recoveryCode,
      sessionToken,
      createdAt: now,
    };
  }

  public async recoverGuestAccount(recoveryCode: string): Promise<GuestAccountRecovered | null> {
    const normalized = recoveryCode.trim().toUpperCase();
    const pool = this.getPool();
    const res = await pool.query(
      'SELECT guest_id, username, created_at FROM guests WHERE recovery_code_hash = $1',
      [hashToken(normalized)]
    );
    const row = res.rows[0] as
      | { guest_id: string; username: string; created_at: Date | string }
      | undefined;

    if (!row) return null;

    const newSessionToken = crypto.randomBytes(32).toString('hex');
    const now = new Date().toISOString();
    await pool.query(
      'UPDATE guests SET session_token_hash = $1, last_seen_at = $2 WHERE guest_id = $3',
      [hashToken(newSessionToken), now, row.guest_id]
    );
    this.lastSeenUpdates.set(row.guest_id, Date.now());

    return {
      guestId: row.guest_id,
      username: row.username,
      recoveryCode: normalized,
      sessionToken: newSessionToken,
      createdAt: toIsoTimestamp(row.created_at),
    };
  }

  public async verifyGuestToken(token: string): Promise<VerifiedGuest | null> {
    if (!token) return null;
    const pool = this.getPool();
    const res = await pool.query(
      'SELECT guest_id, username, created_at, last_seen_at FROM guests WHERE session_token_hash = $1',
      [hashToken(token)]
    );
    const row = res.rows[0] as
      | { guest_id: string; username: string; created_at: Date | string; last_seen_at: Date | string }
      | undefined;
    if (!row) return null;

    const lastSeenIso = toIsoTimestamp(row.last_seen_at);
    const lastSeenMs = Date.parse(lastSeenIso);
    const nowMs = Date.now();
    if (Number.isFinite(lastSeenMs) && nowMs - lastSeenMs > GUEST_SESSION_TTL_MS) {
      return null;
    }

    // Throttle last_seen_at writes to avoid remote write amplification during live bidding
    const lastLocalWrite = this.lastSeenUpdates.get(row.guest_id) ?? 0;
    if (nowMs - lastLocalWrite >= LAST_SEEN_THROTTLE_MS) {
      this.lastSeenUpdates.set(row.guest_id, nowMs);
      await pool.query('UPDATE guests SET last_seen_at = $1 WHERE guest_id = $2', [
        new Date(nowMs).toISOString(),
        row.guest_id,
      ]);
    }

    return {
      guestId: row.guest_id,
      username: row.username,
      createdAt: toIsoTimestamp(row.created_at),
    };
  }

  public async rotateGuestRecoveryCode(guestId: string): Promise<string | null> {
    const pool = this.getPool();
    const existing = await pool.query('SELECT guest_id FROM guests WHERE guest_id = $1', [guestId]);
    if (existing.rowCount === 0) return null;

    const newRecoveryCode = generateRecoveryCode();
    await pool.query(
      'UPDATE guests SET recovery_code_hash = $1, last_seen_at = $2 WHERE guest_id = $3',
      [hashToken(newRecoveryCode.toUpperCase()), new Date().toISOString(), guestId]
    );
    this.lastSeenUpdates.set(guestId, Date.now());
    return newRecoveryCode;
  }

  public async clearGuestSessionToken(guestId: string): Promise<void> {
    const revokedHash = hashToken(crypto.randomBytes(32).toString('hex'));
    await this.getPool().query(
      'UPDATE guests SET session_token_hash = $1 WHERE guest_id = $2',
      [revokedHash, guestId]
    );
    this.lastSeenUpdates.delete(guestId);
  }

  // ================= FRANCHISE QUERIES =================
  public async getAllFranchises(): Promise<Franchise[]> {
    const res = await this.getPool().query('SELECT * FROM franchises ORDER BY code ASC');
    return sortFranchisesForDisplay(
      (res.rows as Record<string, unknown>[]).map(mapFranchiseRow)
    );
  }

  private async updateFranchisePurseWithClient(
    client: PoolClient | PgPool,
    code: FranchiseCode,
    initialPurseLakhs: number,
    notes?: string,
    officialPurseLakhs?: number
  ): Promise<Franchise | null> {
    const existingRes = await client.query('SELECT * FROM franchises WHERE code = $1', [code]);
    const existing = existingRes.rows[0] as Record<string, unknown> | undefined;
    if (!existing) return null;

    const clampedCustom = Math.max(100, Math.min(20000, Math.round(initialPurseLakhs)));
    const existingOfficial =
      existing.official_purse_lakhs !== null && existing.official_purse_lakhs !== undefined
        ? Number(existing.official_purse_lakhs)
        : Number(existing.initial_purse_lakhs);
    const clampedOfficial =
      officialPurseLakhs !== undefined && Number.isFinite(officialPurseLakhs)
        ? Math.max(100, Math.min(20000, Math.round(officialPurseLakhs)))
        : existingOfficial;

    const updatedRes = await client.query(
      `
        UPDATE franchises
        SET initial_purse_lakhs = $1, official_purse_lakhs = $2, notes = $3
        WHERE code = $4
        RETURNING *
      `,
      [
        clampedCustom,
        clampedOfficial,
        notes !== undefined ? notes.slice(0, 300) : String(existing.notes || ''),
        code,
      ]
    );
    const updated = updatedRes.rows[0] as Record<string, unknown> | undefined;
    return updated ? mapFranchiseRow(updated) : null;
  }

  public async updateFranchisePurse(
    code: FranchiseCode,
    initialPurseLakhs: number,
    notes?: string,
    officialPurseLakhs?: number
  ): Promise<Franchise | null> {
    return this.updateFranchisePurseWithClient(
      this.getPool(),
      code,
      initialPurseLakhs,
      notes,
      officialPurseLakhs
    );
  }

  public async importFranchisePursesBatch(
    rows: ParsedFranchisePurseRow[],
    parseErrors: Array<{ row: number; message: string }>,
    totalRowsProcessed: number,
    targetMode: DataMode = 'CUSTOM_SIMULATOR'
  ): Promise<FranchisePurseImportReport> {
    let updatedCount = 0;
    const errors = [...parseErrors];

    await this.withTransaction(async (client) => {
      for (const item of rows) {
        const existingRes = await client.query(
          'SELECT initial_purse_lakhs, official_purse_lakhs FROM franchises WHERE code = $1',
          [item.code]
        );
        const existing = existingRes.rows[0] as
          | { initial_purse_lakhs: number; official_purse_lakhs: number | null }
          | undefined;
        if (!existing) {
          errors.push({ row: item.rowNumber, message: `Franchise ${item.code} not found.` });
          continue;
        }
        const nextCustom =
          targetMode === 'CUSTOM_SIMULATOR'
            ? item.initialPurseLakhs
            : Number(existing.initial_purse_lakhs);
        const nextOfficial =
          targetMode === 'OFFICIAL'
            ? item.initialPurseLakhs
            : Number(existing.official_purse_lakhs ?? existing.initial_purse_lakhs);
        const updated = await this.updateFranchisePurseWithClient(
          client,
          item.code,
          nextCustom,
          item.notes,
          nextOfficial
        );
        if (updated) {
          updatedCount += 1;
        }
      }
    });

    return {
      updatedCount,
      errors,
      totalRowsProcessed,
    };
  }

  // ================= PLAYER QUERIES =================
  public async getAllPlayers(): Promise<Player[]> {
    const res = await this.getPool().query(SELECT_ALL_PLAYERS_PG_SQL);
    return (res.rows as Record<string, unknown>[]).map(mapPlayerRow);
  }

  public async getPlayerById(id: string): Promise<Player | null> {
    const res = await this.getPool().query('SELECT * FROM players WHERE id = $1', [id]);
    const row = res.rows[0] as Record<string, unknown> | undefined;
    return row ? mapPlayerRow(row) : null;
  }

  private async upsertPlayerWithClient(
    client: PoolClient | PgPool,
    input: Partial<Player> & { name: string; role: PlayerRole }
  ): Promise<Player> {
    const player = normalizePlayerForUpsert(input);
    await client.query(UPSERT_PLAYER_PG_SQL, playerToPgParams(player));
    return player;
  }

  public async upsertPlayer(
    input: Partial<Player> & { name: string; role: PlayerRole }
  ): Promise<Player> {
    return this.upsertPlayerWithClient(this.getPool(), input);
  }

  public async importPlayersBatch(
    parsedRows: ParsedCsvPlayerRow[],
    parseErrors: Array<{ row: number; message: string }>,
    totalRowsProcessed: number,
    options: { updateExisting?: boolean } = {}
  ): Promise<CsvImportReport> {
    let importedCount = 0;
    let updatedCount = 0;
    const skippedDuplicates: Array<{ row: number; name: string; reason: string }> = [];
    const errors = [...parseErrors];

    await this.withTransaction(async (client) => {
      const existingRes = await client.query(SELECT_ALL_PLAYERS_PG_SQL);
      const existingPlayers = (existingRes.rows as Record<string, unknown>[]).map(mapPlayerRow);
      const existingById = new Map<string, Player>();
      const existingByKey = new Map<string, Player>();

      for (const p of existingPlayers) {
        existingById.set(p.id, p);
        existingByKey.set(normalizePlayerKey(p.name, p.country), p);
      }

      const seenInCsvKeys = new Set<string>();
      const seenInCsvIds = new Set<string>();

      for (const item of parsedRows) {
        const { rowNumber, player } = item;
        const key = normalizePlayerKey(player.name, player.country);
        const idTrimmed = player.id?.trim();

        if (seenInCsvKeys.has(key) || (idTrimmed && seenInCsvIds.has(idTrimmed))) {
          skippedDuplicates.push({
            row: rowNumber,
            name: player.name,
            reason: 'Duplicate entry within the same CSV file',
          });
          continue;
        }
        seenInCsvKeys.add(key);
        if (idTrimmed) seenInCsvIds.add(idTrimmed);

        const matchedExisting =
          (idTrimmed ? existingById.get(idTrimmed) : undefined) || existingByKey.get(key);

        if (matchedExisting) {
          if (options.updateExisting) {
            const updated = await this.upsertPlayerWithClient(client, {
              ...player,
              id: matchedExisting.id,
              dataSource: 'CSV_IMPORT',
            });
            existingById.set(updated.id, updated);
            existingByKey.set(normalizePlayerKey(updated.name, updated.country), updated);
            updatedCount += 1;
          } else {
            skippedDuplicates.push({
              row: rowNumber,
              name: player.name,
              reason: `Already exists in database (${matchedExisting.country}, ${matchedExisting.status})`,
            });
          }
          continue;
        }

        const created = await this.upsertPlayerWithClient(client, {
          ...player,
          dataSource: 'CSV_IMPORT',
        });
        existingById.set(created.id, created);
        existingByKey.set(key, created);
        importedCount += 1;
      }
    });

    return {
      importedCount,
      updatedCount,
      skippedDuplicates,
      errors,
      totalRowsProcessed,
    };
  }

  public async deletePlayer(id: string): Promise<boolean> {
    const res = await this.getPool().query('DELETE FROM players WHERE id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }

  // ================= AUCTION RULES =================
  public async getAuctionRules(): Promise<AuctionRules> {
    const res = await this.getPool().query('SELECT * FROM auction_rules WHERE id = 1');
    const row = res.rows[0] as Record<string, unknown> | undefined;
    if (!row) return { ...DEFAULT_AUCTION_RULES };
    return mapAuctionRulesRow(row);
  }

  public async updateAuctionRules(input: Partial<AuctionRules>): Promise<AuctionRules> {
    const current = await this.getAuctionRules();
    const next = normalizeAuctionRulesUpdate(current, input);
    await this.getPool().query(
      `
        INSERT INTO auction_rules (
          id, max_squad_size, max_overseas, countdown_seconds, min_squad_size,
          bid_increment_low_lakhs, bid_increment_mid_lakhs, bid_increment_high_lakhs, ai_decision_speed_ms
        ) VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (id) DO UPDATE SET
          max_squad_size = EXCLUDED.max_squad_size,
          max_overseas = EXCLUDED.max_overseas,
          countdown_seconds = EXCLUDED.countdown_seconds,
          min_squad_size = EXCLUDED.min_squad_size,
          bid_increment_low_lakhs = EXCLUDED.bid_increment_low_lakhs,
          bid_increment_mid_lakhs = EXCLUDED.bid_increment_mid_lakhs,
          bid_increment_high_lakhs = EXCLUDED.bid_increment_high_lakhs,
          ai_decision_speed_ms = EXCLUDED.ai_decision_speed_ms
      `,
      [
        next.maxSquadSize,
        next.maxOverseas,
        next.countdownSeconds,
        next.minSquadSize,
        next.bidIncrementLowLakhs,
        next.bidIncrementMidLakhs,
        next.bidIncrementHighLakhs,
        next.aiDecisionSpeedMs,
      ]
    );
    return next;
  }

  // ================= ADMIN AUTH =================
  public async getAdminAuthStatus(): Promise<AdminAuthStatus> {
    const configuredViaEnv = Boolean(
      process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0
    );
    const bootstrapDisabled = isAdminBootstrapDisabled();
    const res = await this.getPool().query('SELECT id FROM admin_config WHERE id = 1');
    return {
      configuredViaEnv,
      claimed: configuredViaEnv || (res.rowCount ?? 0) > 0,
      bootstrapDisabled,
    };
  }

  public async bootstrapAdminPassword(password: string): Promise<boolean> {
    const status = await this.getAdminAuthStatus();
    if (status.bootstrapDisabled || status.configuredViaEnv || status.claimed) {
      return false;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    const res = await this.getPool().query(
      `
        INSERT INTO admin_config (id, password_hash, salt, claimed_at)
        VALUES (1, $1, $2, $3)
        ON CONFLICT (id) DO NOTHING
      `,
      [derived, salt, new Date().toISOString()]
    );
    return (res.rowCount ?? 0) > 0;
  }

  public async verifyAdminPassword(password: string): Promise<boolean> {
    const envPass = process.env.ADMIN_PASSCODE?.trim();
    if (envPass && envPass.length > 0) {
      return timingSafeStringEqual(password, envPass);
    }
    const res = await this.getPool().query(
      'SELECT password_hash, salt FROM admin_config WHERE id = 1'
    );
    const row = res.rows[0] as { password_hash: string; salt: string } | undefined;
    if (!row) return false;
    const derived = crypto.scryptSync(password, row.salt, 64);
    const stored = Buffer.from(row.password_hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  }

  // ================= COMPLETED AUCTIONS =================
  public async saveCompletedAuction(detail: CompletedAuctionDetail): Promise<void> {
    await this.withTransaction(async (client) => {
      await client.query(
        `
          INSERT INTO completed_auctions (
            id, room_code, room_name, mode, completed_at,
            total_players_sold, total_players_unsold, total_spend_lakhs,
            top_buy_player_name, top_buy_franchise, top_buy_price_lakhs, payload_json
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)
          ON CONFLICT (id) DO UPDATE SET
            room_code = EXCLUDED.room_code,
            room_name = EXCLUDED.room_name,
            mode = EXCLUDED.mode,
            completed_at = EXCLUDED.completed_at,
            total_players_sold = EXCLUDED.total_players_sold,
            total_players_unsold = EXCLUDED.total_players_unsold,
            total_spend_lakhs = EXCLUDED.total_spend_lakhs,
            top_buy_player_name = EXCLUDED.top_buy_player_name,
            top_buy_franchise = EXCLUDED.top_buy_franchise,
            top_buy_price_lakhs = EXCLUDED.top_buy_price_lakhs,
            payload_json = EXCLUDED.payload_json
        `,
        [
          detail.id,
          detail.roomCode,
          detail.roomName,
          detail.mode,
          detail.completedAt,
          detail.totalPlayersSold,
          detail.totalPlayersUnsold,
          detail.totalSpendLakhs,
          detail.topBuyPlayerName,
          detail.topBuyFranchise,
          detail.topBuyPriceLakhs,
          JSON.stringify(detail),
        ]
      );

      await client.query('DELETE FROM completed_auction_squads WHERE auction_id = $1', [
        detail.id,
      ]);

      for (const franchise of Object.values(detail.franchises)) {
        for (const p of franchise.squad) {
          await client.query(
            `
              INSERT INTO completed_auction_squads (
                auction_id, franchise_code, player_id, player_name, role, country,
                is_overseas, purchase_price_lakhs, acquired_via,
                batting_rating, bowling_rating, fielding_rating
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
            `,
            [
              detail.id,
              franchise.code,
              p.playerId,
              p.playerName,
              p.role,
              p.country,
              Boolean(p.isOverseas),
              p.purchasePriceLakhs ?? 0,
              p.acquiredVia,
              p.battingRating,
              p.bowlingRating,
              p.fieldingRating,
            ]
          );
        }
      }
    });
  }

  public async listCompletedAuctions(): Promise<CompletedAuctionSummary[]> {
    const res = await this.getPool().query(`
      SELECT id, room_code, room_name, mode, completed_at,
        total_players_sold, total_players_unsold, total_spend_lakhs,
        top_buy_player_name, top_buy_franchise, top_buy_price_lakhs
      FROM completed_auctions
      ORDER BY completed_at DESC
      LIMIT 50
    `);
    return (res.rows as Record<string, unknown>[]).map(mapCompletedAuctionSummaryRow);
  }

  public async getCompletedAuctionById(id: string): Promise<CompletedAuctionDetail | null> {
    const res = await this.getPool().query(
      'SELECT payload_json FROM completed_auctions WHERE id = $1',
      [id]
    );
    const row = res.rows[0] as { payload_json: unknown } | undefined;
    if (!row || !row.payload_json) return null;
    if (typeof row.payload_json === 'string') {
      try {
        return JSON.parse(row.payload_json) as CompletedAuctionDetail;
      } catch {
        return null;
      }
    }
    return row.payload_json as CompletedAuctionDetail;
  }

  public async deleteCompletedAuction(id: string): Promise<boolean> {
    const res = await this.getPool().query('DELETE FROM completed_auctions WHERE id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }
}

export function createPostgresAdapter(databaseUrl: string): DatabaseAdapter {
  return new PostgresDatabaseAdapter(databaseUrl);
}
