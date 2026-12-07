import type {
  AuctionRules,
  CompletedAuctionDetail,
  CompletedAuctionSummary,
  CsvImportReport,
  DataMode,
  DatabaseValidationReport,
  Franchise,
  FranchiseCode,
  FranchisePurseImportReport,
  FranchiseSquadSummary,
  Player,
  PlayerRole,
} from '../src/shared/types.ts';
import type {
  ParsedCsvPlayerRow,
  ParsedFranchisePurseRow,
} from './csvUtils.ts';
import { createPostgresAdapter } from './db/postgresAdapter.ts';
import { createSqliteAdapter } from './db/sqliteAdapter.ts';
import type {
  AdminAuthStatus,
  DatabaseAdapter,
  DatabaseCloseResult,
  DatabaseEngine,
  GuestAccountCreated,
  GuestAccountRecovered,
  VerifiedGuest,
} from './db/types.ts';
import {
  buildDatabaseValidationReport,
  buildFranchiseSquadSummary,
  generateRecoveryCode,
  hashToken,
  isAdminBootstrapDisabled,
  sanitizeImageUrl,
} from './db/types.ts';

let activeAdapter: DatabaseAdapter | null = null;

function resolveAdapter(): DatabaseAdapter {
  if (activeAdapter) return activeAdapter;
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl && databaseUrl.length > 0) {
    activeAdapter = createPostgresAdapter(databaseUrl);
  } else {
    activeAdapter = createSqliteAdapter();
  }
  return activeAdapter;
}

export function getDatabaseEngine(): DatabaseEngine {
  return resolveAdapter().engine;
}

export async function initDatabase(): Promise<void> {
  await resolveAdapter().init();
}

export async function checkDatabaseHealth(): Promise<boolean> {
  return resolveAdapter().checkHealth();
}

export async function closeDatabaseSafely(): Promise<DatabaseCloseResult> {
  if (!activeAdapter) {
    return { checkpointed: false, closed: false };
  }
  return activeAdapter.closeSafely();
}

// ================= PURE / SYNC HELPERS =================
export {
  buildFranchiseSquadSummary,
  generateRecoveryCode,
  hashToken,
  isAdminBootstrapDisabled,
  sanitizeImageUrl,
};

// ================= GUEST QUERIES =================
export async function createGuestAccount(username: string): Promise<GuestAccountCreated> {
  return resolveAdapter().createGuestAccount(username);
}

export async function recoverGuestAccount(
  recoveryCode: string
): Promise<GuestAccountRecovered | null> {
  return resolveAdapter().recoverGuestAccount(recoveryCode);
}

export async function verifyGuestToken(token: string): Promise<VerifiedGuest | null> {
  return resolveAdapter().verifyGuestToken(token);
}

export async function rotateGuestRecoveryCode(guestId: string): Promise<string | null> {
  return resolveAdapter().rotateGuestRecoveryCode(guestId);
}

export async function clearGuestSessionToken(guestId: string): Promise<void> {
  return resolveAdapter().clearGuestSessionToken(guestId);
}

// ================= FRANCHISE QUERIES =================
export async function getAllFranchises(): Promise<Franchise[]> {
  return resolveAdapter().getAllFranchises();
}

export async function updateFranchisePurse(
  code: FranchiseCode,
  initialPurseLakhs: number,
  notes?: string,
  officialPurseLakhs?: number
): Promise<Franchise | null> {
  return resolveAdapter().updateFranchisePurse(
    code,
    initialPurseLakhs,
    notes,
    officialPurseLakhs
  );
}

export async function importFranchisePursesBatch(
  rows: ParsedFranchisePurseRow[],
  parseErrors: Array<{ row: number; message: string }>,
  totalRowsProcessed: number,
  targetMode: DataMode = 'CUSTOM_SIMULATOR'
): Promise<FranchisePurseImportReport> {
  return resolveAdapter().importFranchisePursesBatch(
    rows,
    parseErrors,
    totalRowsProcessed,
    targetMode
  );
}

export async function getFranchiseSquadsOverview(
  dataMode: DataMode = 'OFFICIAL'
): Promise<FranchiseSquadSummary[]> {
  const [franchises, players, rules] = await Promise.all([
    getAllFranchises(),
    getAllPlayers(),
    getAuctionRules(),
  ]);
  return franchises.map((f) => buildFranchiseSquadSummary(f, players, rules, dataMode));
}

export async function getFranchiseSquadDetail(
  code: FranchiseCode,
  dataMode: DataMode = 'OFFICIAL'
): Promise<FranchiseSquadSummary | null> {
  const [franchises, players, rules] = await Promise.all([
    getAllFranchises(),
    getAllPlayers(),
    getAuctionRules(),
  ]);
  const franchise = franchises.find((f) => f.code === code);
  if (!franchise) return null;
  return buildFranchiseSquadSummary(franchise, players, rules, dataMode);
}

// ================= PLAYER QUERIES =================
export async function getAllPlayers(): Promise<Player[]> {
  return resolveAdapter().getAllPlayers();
}

export async function getPlayerById(id: string): Promise<Player | null> {
  return resolveAdapter().getPlayerById(id);
}

export async function upsertPlayer(
  input: Partial<Player> & { name: string; role: PlayerRole }
): Promise<Player> {
  return resolveAdapter().upsertPlayer(input);
}

export async function importPlayersBatch(
  parsedRows: ParsedCsvPlayerRow[],
  parseErrors: Array<{ row: number; message: string }>,
  totalRowsProcessed: number,
  options: { updateExisting?: boolean } = {}
): Promise<CsvImportReport> {
  return resolveAdapter().importPlayersBatch(parsedRows, parseErrors, totalRowsProcessed, options);
}

export async function deletePlayer(id: string): Promise<boolean> {
  return resolveAdapter().deletePlayer(id);
}

export async function getDatabaseValidationReport(): Promise<DatabaseValidationReport> {
  const [players, franchises] = await Promise.all([getAllPlayers(), getAllFranchises()]);
  return buildDatabaseValidationReport(players, franchises);
}

// ================= AUCTION RULES =================
export async function getAuctionRules(): Promise<AuctionRules> {
  return resolveAdapter().getAuctionRules();
}

export async function updateAuctionRules(input: Partial<AuctionRules>): Promise<AuctionRules> {
  return resolveAdapter().updateAuctionRules(input);
}

// ================= ADMIN AUTH =================
export async function getAdminAuthStatus(): Promise<AdminAuthStatus> {
  return resolveAdapter().getAdminAuthStatus();
}

export async function bootstrapAdminPassword(password: string): Promise<boolean> {
  return resolveAdapter().bootstrapAdminPassword(password);
}

export async function verifyAdminPassword(password: string): Promise<boolean> {
  return resolveAdapter().verifyAdminPassword(password);
}

// ================= COMPLETED AUCTIONS =================
export async function saveCompletedAuction(detail: CompletedAuctionDetail): Promise<void> {
  return resolveAdapter().saveCompletedAuction(detail);
}

export async function listCompletedAuctions(): Promise<CompletedAuctionSummary[]> {
  return resolveAdapter().listCompletedAuctions();
}

export async function getCompletedAuctionById(id: string): Promise<CompletedAuctionDetail | null> {
  return resolveAdapter().getCompletedAuctionById(id);
}

export async function deleteCompletedAuction(id: string): Promise<boolean> {
  return resolveAdapter().deleteCompletedAuction(id);
}
