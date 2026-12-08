import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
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
import {
  loadOfficialRetainedPlayersFromCsv,
  parseOfficialAuctionPdfPlayers,
} from '../officialIpl2027Data.ts';
import { timingSafeStringEqual } from '../security.ts';
import {
  DEFAULT_AUCTION_RULES,
  INITIAL_FRANCHISES,
  OFFICIAL_IPL_2027_PURSES_LAKHS,
} from '../seedData.ts';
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
} from './types.ts';

const OFFICIAL_DATASET_VERSION = 'official_ipl2027_v2';
const OFFICIAL_PURSES_VERSION = 'ipl2027_purses_v2';

const UPSERT_PLAYER_SQL = `
  INSERT INTO players (
    id, name, image_url, country, is_overseas, role, official_specialism,
    batting_style, bowling_style, capped_status, base_price_lakhs, status,
    previous_franchise, retained_franchise, retained_price_lakhs, auction_set,
    serial_number, set_number, set_code, category_name, state_association,
    dob, age, traded_player, batting_rating, bowling_rating, fielding_rating,
    overall_rating, notes, data_source
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name,
    image_url = excluded.image_url,
    country = excluded.country,
    is_overseas = excluded.is_overseas,
    role = excluded.role,
    official_specialism = excluded.official_specialism,
    batting_style = excluded.batting_style,
    bowling_style = excluded.bowling_style,
    capped_status = excluded.capped_status,
    base_price_lakhs = excluded.base_price_lakhs,
    status = excluded.status,
    previous_franchise = excluded.previous_franchise,
    retained_franchise = excluded.retained_franchise,
    retained_price_lakhs = excluded.retained_price_lakhs,
    auction_set = excluded.auction_set,
    serial_number = excluded.serial_number,
    set_number = excluded.set_number,
    set_code = excluded.set_code,
    category_name = excluded.category_name,
    state_association = excluded.state_association,
    dob = excluded.dob,
    age = excluded.age,
    traded_player = excluded.traded_player,
    batting_rating = excluded.batting_rating,
    bowling_rating = excluded.bowling_rating,
    fielding_rating = excluded.fielding_rating,
    overall_rating = excluded.overall_rating,
    notes = excluded.notes,
    data_source = excluded.data_source
`;

class SqliteDatabaseAdapter implements DatabaseAdapter {
  public readonly engine = 'sqlite' as const;
  private db: Database.Database | null = null;
  private initialized = false;
  private closedExplicitly = false;

  private resolveDbPath(): string {
    const customDbPath = process.env.CRICKET_ARENA_DB_PATH?.trim();
    const dataDir = customDbPath
      ? path.dirname(path.resolve(customDbPath))
      : path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    return customDbPath
      ? path.resolve(customDbPath)
      : path.join(dataDir, 'cricket_arena.db');
  }

  private ensureDb(): Database.Database {
    if (this.closedExplicitly) {
      throw new Error('SQLite database connection has already been closed.');
    }
    if (!this.db) {
      const dbPath = this.resolveDbPath();
      const instance = new Database(dbPath);
      instance.pragma('journal_mode = WAL');
      instance.pragma('foreign_keys = ON');
      this.db = instance;
    }
    if (!this.initialized) {
      this.initializeSchemaAndSeed(this.db);
      this.initialized = true;
    }
    return this.db;
  }

  private initializeSchemaAndSeed(db: Database.Database): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS db_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS guests (
        guest_id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        recovery_code_hash TEXT NOT NULL UNIQUE,
        session_token_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS franchises (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        short_name TEXT NOT NULL,
        city TEXT NOT NULL,
        primary_color TEXT NOT NULL,
        secondary_color TEXT NOT NULL,
        initial_purse_lakhs INTEGER NOT NULL,
        notes TEXT DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        image_url TEXT NOT NULL,
        country TEXT NOT NULL,
        is_overseas INTEGER NOT NULL DEFAULT 0,
        role TEXT NOT NULL,
        official_specialism TEXT DEFAULT '',
        batting_style TEXT NOT NULL,
        bowling_style TEXT NOT NULL,
        capped_status TEXT NOT NULL,
        base_price_lakhs INTEGER NOT NULL,
        status TEXT NOT NULL,
        previous_franchise TEXT,
        retained_franchise TEXT,
        retained_price_lakhs INTEGER,
        auction_set TEXT NOT NULL DEFAULT 'General',
        serial_number INTEGER,
        set_number INTEGER,
        set_code TEXT,
        category_name TEXT DEFAULT '',
        state_association TEXT,
        dob TEXT,
        age INTEGER,
        traded_player INTEGER NOT NULL DEFAULT 0,
        batting_rating INTEGER NOT NULL DEFAULT 75,
        bowling_rating INTEGER NOT NULL DEFAULT 50,
        fielding_rating INTEGER NOT NULL DEFAULT 75,
        overall_rating INTEGER NOT NULL DEFAULT 75,
        notes TEXT DEFAULT '',
        data_source TEXT NOT NULL DEFAULT 'SIMULATOR_SAMPLE'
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
        claimed_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS completed_auctions (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        room_name TEXT NOT NULL,
        mode TEXT NOT NULL,
        completed_at TEXT NOT NULL,
        total_players_sold INTEGER NOT NULL,
        total_players_unsold INTEGER NOT NULL,
        total_spend_lakhs INTEGER NOT NULL,
        top_buy_player_name TEXT,
        top_buy_franchise TEXT,
        top_buy_price_lakhs INTEGER NOT NULL DEFAULT 0,
        payload_json TEXT NOT NULL
      );

      -- Normalized squad table designed for direct reuse in future 10-over / 20-over matches
      CREATE TABLE IF NOT EXISTS completed_auction_squads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        auction_id TEXT NOT NULL,
        franchise_code TEXT NOT NULL,
        player_id TEXT NOT NULL,
        player_name TEXT NOT NULL,
        role TEXT NOT NULL,
        country TEXT NOT NULL,
        is_overseas INTEGER NOT NULL,
        purchase_price_lakhs INTEGER NOT NULL,
        acquired_via TEXT NOT NULL,
        batting_rating INTEGER NOT NULL,
        bowling_rating INTEGER NOT NULL,
        fielding_rating INTEGER NOT NULL,
        FOREIGN KEY (auction_id) REFERENCES completed_auctions(id) ON DELETE CASCADE
      );
    `);

    this.runSafeMigrations(db);
    this.seedFranchisesAndRulesIfEmpty(db);
    this.syncOfficialIpl2027DatasetIfNeeded(db);
    this.syncOfficialIpl2027PursesIfNeeded(db);
  }

  private runSafeMigrations(db: Database.Database): void {
    const cols = db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
    const colNames = new Set(cols.map((c) => c.name));
    const addIfMissing: Array<[string, string]> = [
      ['data_source', `TEXT NOT NULL DEFAULT 'SIMULATOR_SAMPLE'`],
      ['official_specialism', `TEXT DEFAULT ''`],
      ['serial_number', `INTEGER`],
      ['set_number', `INTEGER`],
      ['set_code', `TEXT`],
      ['category_name', `TEXT DEFAULT ''`],
      ['state_association', `TEXT`],
      ['dob', `TEXT`],
      ['age', `INTEGER`],
      ['traded_player', `INTEGER NOT NULL DEFAULT 0`],
    ];
    for (const [col, def] of addIfMissing) {
      if (!colNames.has(col)) {
        db.exec(`ALTER TABLE players ADD COLUMN ${col} ${def}`);
      }
    }

    const franchiseCols = db
      .prepare('PRAGMA table_info(franchises)')
      .all() as Array<{ name: string }>;
    const franchiseColNames = new Set(franchiseCols.map((c) => c.name));
    if (!franchiseColNames.has('official_purse_lakhs')) {
      db.exec(`ALTER TABLE franchises ADD COLUMN official_purse_lakhs INTEGER`);
      db.exec(
        `UPDATE franchises SET official_purse_lakhs = initial_purse_lakhs WHERE official_purse_lakhs IS NULL`
      );
    }
  }

  private seedFranchisesAndRulesIfEmpty(db: Database.Database): void {
    const franchiseCount = db
      .prepare('SELECT COUNT(*) as cnt FROM franchises')
      .get() as { cnt: number };

    if (franchiseCount.cnt === 0) {
      const insertFranchise = db.prepare(`
        INSERT INTO franchises (code, name, short_name, city, primary_color, secondary_color, initial_purse_lakhs, official_purse_lakhs, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const tx = db.transaction((items: Franchise[]) => {
        for (const f of items) {
          insertFranchise.run(
            f.code,
            f.name,
            f.shortName,
            f.city,
            f.primaryColor,
            f.secondaryColor,
            f.initialPurseLakhs,
            f.officialPurseLakhs ?? f.initialPurseLakhs,
            f.notes || ''
          );
        }
      });
      tx(INITIAL_FRANCHISES);
    }

    const rulesRow = db
      .prepare('SELECT COUNT(*) as cnt FROM auction_rules')
      .get() as { cnt: number };

    if (rulesRow.cnt === 0) {
      db.prepare(`
        INSERT INTO auction_rules (
          id, max_squad_size, max_overseas, countdown_seconds, min_squad_size,
          bid_increment_low_lakhs, bid_increment_mid_lakhs, bid_increment_high_lakhs, ai_decision_speed_ms
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        DEFAULT_AUCTION_RULES.maxSquadSize,
        DEFAULT_AUCTION_RULES.maxOverseas,
        DEFAULT_AUCTION_RULES.countdownSeconds,
        DEFAULT_AUCTION_RULES.minSquadSize,
        DEFAULT_AUCTION_RULES.bidIncrementLowLakhs,
        DEFAULT_AUCTION_RULES.bidIncrementMidLakhs,
        DEFAULT_AUCTION_RULES.bidIncrementHighLakhs,
        DEFAULT_AUCTION_RULES.aiDecisionSpeedMs
      );
    }
  }

  private syncOfficialIpl2027DatasetIfNeeded(db: Database.Database): void {
    const meta = db
      .prepare('SELECT value FROM db_meta WHERE key = ?')
      .get('official_dataset_version') as { value: string } | undefined;

    if (meta?.value === OFFICIAL_DATASET_VERSION) {
      return;
    }

    const pdfPlayers = parseOfficialAuctionPdfPlayers();
    const { retainedPlayers, marcoJansenWithdrawn } = loadOfficialRetainedPlayersFromCsv();
    const insertStmt = db.prepare(UPSERT_PLAYER_SQL);

    const runItem = (p: Player) => {
      insertStmt.run(
        p.id,
        p.name,
        p.imageUrl,
        p.country,
        p.isOverseas ? 1 : 0,
        p.role,
        p.officialSpecialism || '',
        p.battingStyle,
        p.bowlingStyle,
        p.cappedStatus,
        p.basePriceLakhs,
        p.status,
        p.previousFranchise,
        p.retainedFranchise,
        p.retainedPriceLakhs,
        p.auctionSet,
        p.serialNumber ?? null,
        p.setNumber ?? null,
        p.setCode ?? null,
        p.categoryName || '',
        p.stateAssociation ?? null,
        p.dob ?? null,
        p.age ?? null,
        p.tradedPlayer ? 1 : 0,
        p.battingRating,
        p.bowlingRating,
        p.fieldingRating,
        p.overallRating,
        p.notes || '',
        p.dataSource
      );
    };

    const tx = db.transaction(() => {
      db.prepare(
        `DELETE FROM players WHERE data_source IN ('SIMULATOR_SAMPLE', 'OFFICIAL_PDF', 'OFFICIAL_RETENTION_CSV', 'CUSTOM_WITHDRAWN')`
      ).run();

      for (const p of pdfPlayers) {
        runItem(p);
      }
      for (const p of retainedPlayers) {
        runItem(p);
      }
      runItem(marcoJansenWithdrawn);

      db.prepare(
        `INSERT INTO db_meta (key, value) VALUES ('official_dataset_version', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      ).run(OFFICIAL_DATASET_VERSION);
    });

    tx();
  }

  private syncOfficialIpl2027PursesIfNeeded(db: Database.Database): void {
    const meta = db
      .prepare('SELECT value FROM db_meta WHERE key = ?')
      .get('official_purses_version') as { value: string } | undefined;

    if (meta?.value === OFFICIAL_PURSES_VERSION) {
      return;
    }

    const pbksSeed = INITIAL_FRANCHISES.find((f) => f.code === 'PBKS');
    const pbksNotes =
      pbksSeed?.notes ??
      'Configured at ₹17.60 Cr. Marco Jansen is marked WITHDRAWN; his previous ₹7.00 Cr salary is already reflected in this purse.';

    const tx = db.transaction(() => {
      if (meta?.value === 'ipl2027_purses_v1') {
        // Targeted PBKS-only correction (2560 -> 1760 lakhs / ₹17.60 Cr); leave the other 9 franchises untouched
        db.prepare(`
          UPDATE franchises
          SET initial_purse_lakhs = ?, official_purse_lakhs = ?, notes = ?
          WHERE code = 'PBKS'
        `).run(OFFICIAL_IPL_2027_PURSES_LAKHS.PBKS, OFFICIAL_IPL_2027_PURSES_LAKHS.PBKS, pbksNotes);
      } else {
        const updateStmt = db.prepare(`
          UPDATE franchises
          SET initial_purse_lakhs = ?, official_purse_lakhs = ?
          WHERE code = ?
        `);
        for (const [code, purseLakhs] of Object.entries(OFFICIAL_IPL_2027_PURSES_LAKHS)) {
          updateStmt.run(purseLakhs, purseLakhs, code);
        }
        db.prepare(`
          UPDATE franchises
          SET notes = ?
          WHERE code = 'PBKS' AND notes LIKE '%25.60%'
        `).run(pbksNotes);
      }

      db.prepare(
        `INSERT INTO db_meta (key, value) VALUES ('official_purses_version', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      ).run(OFFICIAL_PURSES_VERSION);
    });

    tx();
  }

  public async init(): Promise<void> {
    this.ensureDb();
  }

  public async checkHealth(): Promise<boolean> {
    try {
      if (this.closedExplicitly) return false;
      const db = this.ensureDb();
      if (!db.open) return false;
      const row = db.prepare('SELECT 1 AS ok').get() as { ok?: number } | undefined;
      return row?.ok === 1;
    } catch {
      return false;
    }
  }

  public async closeSafely(): Promise<DatabaseCloseResult> {
    this.closedExplicitly = true;
    if (!this.db || !this.db.open) {
      return { checkpointed: false, closed: false };
    }

    let checkpointed = false;
    let closed = false;

    try {
      this.db.pragma('wal_checkpoint(TRUNCATE)');
      checkpointed = true;
    } catch {
      checkpointed = false;
    }

    try {
      this.db.close();
      closed = true;
    } catch {
      closed = false;
    }

    return { checkpointed, closed };
  }

  // ================= GUEST QUERIES =================
  public async createGuestAccount(username: string): Promise<GuestAccountCreated> {
    const db = this.ensureDb();
    const cleanName = username.trim().slice(0, 28);
    const guestId = `gst_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const recoveryCode = generateRecoveryCode();
    const sessionToken = crypto.randomBytes(32).toString('hex');
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO guests (guest_id, username, recovery_code_hash, session_token_hash, created_at, last_seen_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      guestId,
      cleanName,
      hashToken(recoveryCode.toUpperCase()),
      hashToken(sessionToken),
      now,
      now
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
    const db = this.ensureDb();
    const normalized = recoveryCode.trim().toUpperCase();
    const row = db
      .prepare('SELECT guest_id, username, created_at FROM guests WHERE recovery_code_hash = ?')
      .get(hashToken(normalized)) as
      | { guest_id: string; username: string; created_at: string }
      | undefined;

    if (!row) return null;

    const newSessionToken = crypto.randomBytes(32).toString('hex');
    const now = new Date().toISOString();
    db.prepare(
      'UPDATE guests SET session_token_hash = ?, last_seen_at = ? WHERE guest_id = ?'
    ).run(hashToken(newSessionToken), now, row.guest_id);

    return {
      guestId: row.guest_id,
      username: row.username,
      recoveryCode: normalized,
      sessionToken: newSessionToken,
      createdAt: row.created_at,
    };
  }

  public async verifyGuestToken(token: string): Promise<VerifiedGuest | null> {
    if (!token) return null;
    const db = this.ensureDb();
    const row = db
      .prepare(
        'SELECT guest_id, username, created_at, last_seen_at FROM guests WHERE session_token_hash = ?'
      )
      .get(hashToken(token)) as
      | { guest_id: string; username: string; created_at: string; last_seen_at: string }
      | undefined;
    if (!row) return null;

    const lastSeenMs = Date.parse(row.last_seen_at);
    if (Number.isFinite(lastSeenMs) && Date.now() - lastSeenMs > GUEST_SESSION_TTL_MS) {
      return null;
    }

    db.prepare('UPDATE guests SET last_seen_at = ? WHERE guest_id = ?').run(
      new Date().toISOString(),
      row.guest_id
    );
    return {
      guestId: row.guest_id,
      username: row.username,
      createdAt: row.created_at,
    };
  }

  public async rotateGuestRecoveryCode(guestId: string): Promise<string | null> {
    const db = this.ensureDb();
    const existing = db
      .prepare('SELECT guest_id FROM guests WHERE guest_id = ?')
      .get(guestId) as { guest_id: string } | undefined;
    if (!existing) return null;

    const newRecoveryCode = generateRecoveryCode();
    db.prepare(
      'UPDATE guests SET recovery_code_hash = ?, last_seen_at = ? WHERE guest_id = ?'
    ).run(hashToken(newRecoveryCode.toUpperCase()), new Date().toISOString(), guestId);
    return newRecoveryCode;
  }

  public async clearGuestSessionToken(guestId: string): Promise<void> {
    const db = this.ensureDb();
    const revokedHash = hashToken(crypto.randomBytes(32).toString('hex'));
    db.prepare('UPDATE guests SET session_token_hash = ? WHERE guest_id = ?').run(
      revokedHash,
      guestId
    );
  }

  // ================= FRANCHISE QUERIES =================
  public async getAllFranchises(): Promise<Franchise[]> {
    const db = this.ensureDb();
    const rows = db
      .prepare('SELECT * FROM franchises ORDER BY code ASC')
      .all() as Record<string, unknown>[];
    return sortFranchisesForDisplay(rows.map(mapFranchiseRow));
  }

  private updateFranchisePurseSync(
    db: Database.Database,
    code: FranchiseCode,
    initialPurseLakhs: number,
    notes?: string,
    officialPurseLakhs?: number
  ): Franchise | null {
    const existing = db
      .prepare('SELECT * FROM franchises WHERE code = ?')
      .get(code) as Record<string, unknown> | undefined;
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

    db.prepare(
      'UPDATE franchises SET initial_purse_lakhs = ?, official_purse_lakhs = ?, notes = ? WHERE code = ?'
    ).run(
      clampedCustom,
      clampedOfficial,
      notes !== undefined ? notes.slice(0, 300) : String(existing.notes || ''),
      code
    );
    const updated = db
      .prepare('SELECT * FROM franchises WHERE code = ?')
      .get(code) as Record<string, unknown>;
    return mapFranchiseRow(updated);
  }

  public async updateFranchisePurse(
    code: FranchiseCode,
    initialPurseLakhs: number,
    notes?: string,
    officialPurseLakhs?: number
  ): Promise<Franchise | null> {
    const db = this.ensureDb();
    return this.updateFranchisePurseSync(db, code, initialPurseLakhs, notes, officialPurseLakhs);
  }

  public async importFranchisePursesBatch(
    rows: ParsedFranchisePurseRow[],
    parseErrors: Array<{ row: number; message: string }>,
    totalRowsProcessed: number,
    targetMode: DataMode = 'CUSTOM_SIMULATOR'
  ): Promise<FranchisePurseImportReport> {
    const db = this.ensureDb();
    let updatedCount = 0;
    const errors = [...parseErrors];

    const tx = db.transaction(() => {
      for (const item of rows) {
        const existing = db
          .prepare('SELECT initial_purse_lakhs, official_purse_lakhs FROM franchises WHERE code = ?')
          .get(item.code) as
          | { initial_purse_lakhs: number; official_purse_lakhs: number | null }
          | undefined;
        if (!existing) {
          errors.push({ row: item.rowNumber, message: `Franchise ${item.code} not found.` });
          continue;
        }
        const nextCustom =
          targetMode === 'CUSTOM_SIMULATOR'
            ? item.initialPurseLakhs
            : existing.initial_purse_lakhs;
        const nextOfficial =
          targetMode === 'OFFICIAL'
            ? item.initialPurseLakhs
            : (existing.official_purse_lakhs ?? existing.initial_purse_lakhs);
        const updated = this.updateFranchisePurseSync(
          db,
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
    tx();

    return {
      updatedCount,
      errors,
      totalRowsProcessed,
    };
  }

  // ================= PLAYER QUERIES =================
  private getAllPlayersSync(db: Database.Database): Player[] {
    const rows = db
      .prepare(
        `SELECT * FROM players ORDER BY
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
          name ASC`
      )
      .all() as Record<string, unknown>[];
    return rows.map(mapPlayerRow);
  }

  public async getAllPlayers(): Promise<Player[]> {
    const db = this.ensureDb();
    return this.getAllPlayersSync(db);
  }

  public async getPlayerById(id: string): Promise<Player | null> {
    const db = this.ensureDb();
    const row = db
      .prepare('SELECT * FROM players WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapPlayerRow(row) : null;
  }

  private upsertPlayerSync(
    db: Database.Database,
    input: Partial<Player> & { name: string; role: PlayerRole }
  ): Player {
    const player = normalizePlayerForUpsert(input);
    db.prepare(UPSERT_PLAYER_SQL).run(
      player.id,
      player.name,
      player.imageUrl,
      player.country,
      player.isOverseas ? 1 : 0,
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
      player.tradedPlayer ? 1 : 0,
      player.battingRating,
      player.bowlingRating,
      player.fieldingRating,
      player.overallRating,
      player.notes || '',
      player.dataSource
    );
    return player;
  }

  public async upsertPlayer(
    input: Partial<Player> & { name: string; role: PlayerRole }
  ): Promise<Player> {
    const db = this.ensureDb();
    return this.upsertPlayerSync(db, input);
  }

  public async importPlayersBatch(
    parsedRows: ParsedCsvPlayerRow[],
    parseErrors: Array<{ row: number; message: string }>,
    totalRowsProcessed: number,
    options: { updateExisting?: boolean } = {}
  ): Promise<CsvImportReport> {
    const db = this.ensureDb();
    const existingPlayers = this.getAllPlayersSync(db);
    const existingById = new Map<string, Player>();
    const existingByKey = new Map<string, Player>();

    for (const p of existingPlayers) {
      existingById.set(p.id, p);
      existingByKey.set(normalizePlayerKey(p.name, p.country), p);
    }

    const seenInCsvKeys = new Set<string>();
    const seenInCsvIds = new Set<string>();

    let importedCount = 0;
    let updatedCount = 0;
    const skippedDuplicates: Array<{ row: number; name: string; reason: string }> = [];
    const errors = [...parseErrors];

    const tx = db.transaction(() => {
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
            const updated = this.upsertPlayerSync(db, {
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

        const created = this.upsertPlayerSync(db, {
          ...player,
          dataSource: 'CSV_IMPORT',
        });
        existingById.set(created.id, created);
        existingByKey.set(key, created);
        importedCount += 1;
      }
    });

    tx();

    return {
      importedCount,
      updatedCount,
      skippedDuplicates,
      errors,
      totalRowsProcessed,
    };
  }

  public async deletePlayer(id: string): Promise<boolean> {
    const db = this.ensureDb();
    const result = db.prepare('DELETE FROM players WHERE id = ?').run(id);
    return result.changes > 0;
  }

  // ================= AUCTION RULES =================
  public async getAuctionRules(): Promise<AuctionRules> {
    const db = this.ensureDb();
    const row = db
      .prepare('SELECT * FROM auction_rules WHERE id = 1')
      .get() as Record<string, unknown> | undefined;
    if (!row) return { ...DEFAULT_AUCTION_RULES };
    return mapAuctionRulesRow(row);
  }

  public async updateAuctionRules(input: Partial<AuctionRules>): Promise<AuctionRules> {
    const db = this.ensureDb();
    const current = await this.getAuctionRules();
    const next = normalizeAuctionRulesUpdate(current, input);
    db.prepare(`
      UPDATE auction_rules SET
        max_squad_size = ?,
        max_overseas = ?,
        countdown_seconds = ?,
        min_squad_size = ?,
        bid_increment_low_lakhs = ?,
        bid_increment_mid_lakhs = ?,
        bid_increment_high_lakhs = ?,
        ai_decision_speed_ms = ?
      WHERE id = 1
    `).run(
      next.maxSquadSize,
      next.maxOverseas,
      next.countdownSeconds,
      next.minSquadSize,
      next.bidIncrementLowLakhs,
      next.bidIncrementMidLakhs,
      next.bidIncrementHighLakhs,
      next.aiDecisionSpeedMs
    );
    return next;
  }

  // ================= ADMIN AUTH =================
  public async getAdminAuthStatus(): Promise<AdminAuthStatus> {
    const db = this.ensureDb();
    const configuredViaEnv = Boolean(
      process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0
    );
    const bootstrapDisabled = isAdminBootstrapDisabled();
    const row = db.prepare('SELECT id FROM admin_config WHERE id = 1').get();
    return {
      configuredViaEnv,
      claimed: configuredViaEnv || Boolean(row),
      bootstrapDisabled,
    };
  }

  public async bootstrapAdminPassword(password: string): Promise<boolean> {
    const status = await this.getAdminAuthStatus();
    if (status.bootstrapDisabled || status.configuredViaEnv || status.claimed) {
      return false;
    }
    const db = this.ensureDb();
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    try {
      db.prepare(
        'INSERT INTO admin_config (id, password_hash, salt, claimed_at) VALUES (1, ?, ?, ?)'
      ).run(derived, salt, new Date().toISOString());
      return true;
    } catch {
      return false;
    }
  }

  public async verifyAdminPassword(password: string): Promise<boolean> {
    const envPass = process.env.ADMIN_PASSCODE?.trim();
    if (envPass && envPass.length > 0) {
      return timingSafeStringEqual(password, envPass);
    }
    const db = this.ensureDb();
    const row = db
      .prepare('SELECT password_hash, salt FROM admin_config WHERE id = 1')
      .get() as { password_hash: string; salt: string } | undefined;
    if (!row) return false;
    const derived = crypto.scryptSync(password, row.salt, 64);
    const stored = Buffer.from(row.password_hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  }

  // ================= COMPLETED AUCTIONS =================
  public async saveCompletedAuction(detail: CompletedAuctionDetail): Promise<void> {
    const db = this.ensureDb();
    const insertAuction = db.prepare(`
      INSERT OR REPLACE INTO completed_auctions (
        id, room_code, room_name, mode, completed_at,
        total_players_sold, total_players_unsold, total_spend_lakhs,
        top_buy_player_name, top_buy_franchise, top_buy_price_lakhs, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertSquadRow = db.prepare(`
      INSERT INTO completed_auction_squads (
        auction_id, franchise_code, player_id, player_name, role, country,
        is_overseas, purchase_price_lakhs, acquired_via,
        batting_rating, bowling_rating, fielding_rating
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const tx = db.transaction(() => {
      insertAuction.run(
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
        JSON.stringify(detail)
      );
      db.prepare('DELETE FROM completed_auction_squads WHERE auction_id = ?').run(detail.id);
      for (const franchise of Object.values(detail.franchises)) {
        for (const p of franchise.squad) {
          insertSquadRow.run(
            detail.id,
            franchise.code,
            p.playerId,
            p.playerName,
            p.role,
            p.country,
            p.isOverseas ? 1 : 0,
            p.purchasePriceLakhs ?? 0,
            p.acquiredVia,
            p.battingRating,
            p.bowlingRating,
            p.fieldingRating
          );
        }
      }
    });
    tx();
  }

  public async listCompletedAuctions(): Promise<CompletedAuctionSummary[]> {
    const db = this.ensureDb();
    const rows = db
      .prepare(`
        SELECT id, room_code, room_name, mode, completed_at,
          total_players_sold, total_players_unsold, total_spend_lakhs,
          top_buy_player_name, top_buy_franchise, top_buy_price_lakhs
        FROM completed_auctions
        ORDER BY completed_at DESC
        LIMIT 50
      `)
      .all() as Record<string, unknown>[];

    return rows.map(mapCompletedAuctionSummaryRow);
  }

  public async getCompletedAuctionById(id: string): Promise<CompletedAuctionDetail | null> {
    const db = this.ensureDb();
    const row = db
      .prepare('SELECT payload_json FROM completed_auctions WHERE id = ?')
      .get(id) as { payload_json: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.payload_json) as CompletedAuctionDetail;
    } catch {
      return null;
    }
  }

  public async deleteCompletedAuction(id: string): Promise<boolean> {
    const db = this.ensureDb();
    const res = db.prepare('DELETE FROM completed_auctions WHERE id = ?').run(id);
    return res.changes > 0;
  }
}

export function createSqliteAdapter(): DatabaseAdapter {
  return new SqliteDatabaseAdapter();
}
