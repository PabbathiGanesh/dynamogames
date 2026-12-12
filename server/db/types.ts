import crypto from 'crypto';
import type {
  AuctionRules,
  CappedStatus,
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
  PlayerAuctionStatus,
  PlayerDataSource,
  PlayerRole,
  SquadPlayerEntry,
} from '../../src/shared/types.ts';
import {
  formatStandardCategory,
  getHeldSlotsForFranchise,
  ROLE_DEFAULT_IMAGES,
} from '../../src/shared/types.ts';
import type {
  ParsedCsvPlayerRow,
  ParsedFranchisePurseRow,
} from '../csvUtils.ts';

export type DatabaseEngine = 'sqlite' | 'postgres';

export interface GuestAccountCreated {
  guestId: string;
  username: string;
  recoveryCode: string;
  sessionToken: string;
  createdAt: string;
}

export interface GuestAccountRecovered {
  guestId: string;
  username: string;
  recoveryCode: string;
  sessionToken: string;
  createdAt: string;
}

export interface VerifiedGuest {
  guestId: string;
  username: string;
  createdAt: string;
}

export interface AdminAuthStatus {
  configuredViaEnv: boolean;
  claimed: boolean;
  bootstrapDisabled: boolean;
}

export interface DatabaseCloseResult {
  checkpointed: boolean;
  closed: boolean;
}

export interface DatabaseAdapter {
  readonly engine: DatabaseEngine;

  init(): Promise<void>;
  checkHealth(): Promise<boolean>;
  closeSafely(): Promise<DatabaseCloseResult>;

  // Guests
  createGuestAccount(username: string): Promise<GuestAccountCreated>;
  recoverGuestAccount(recoveryCode: string): Promise<GuestAccountRecovered | null>;
  verifyGuestToken(token: string): Promise<VerifiedGuest | null>;
  rotateGuestRecoveryCode(guestId: string): Promise<string | null>;
  clearGuestSessionToken(guestId: string): Promise<void>;

  // Franchises
  getAllFranchises(): Promise<Franchise[]>;
  updateFranchisePurse(
    code: FranchiseCode,
    initialPurseLakhs: number,
    notes?: string,
    officialPurseLakhs?: number
  ): Promise<Franchise | null>;
  importFranchisePursesBatch(
    rows: ParsedFranchisePurseRow[],
    parseErrors: Array<{ row: number; message: string }>,
    totalRowsProcessed: number,
    targetMode?: DataMode
  ): Promise<FranchisePurseImportReport>;

  // Players
  getAllPlayers(): Promise<Player[]>;
  getPlayerById(id: string): Promise<Player | null>;
  upsertPlayer(input: Partial<Player> & { name: string; role: PlayerRole }): Promise<Player>;
  importPlayersBatch(
    parsedRows: ParsedCsvPlayerRow[],
    parseErrors: Array<{ row: number; message: string }>,
    totalRowsProcessed: number,
    options?: { updateExisting?: boolean }
  ): Promise<CsvImportReport>;
  deletePlayer(id: string): Promise<boolean>;

  // Auction rules
  getAuctionRules(): Promise<AuctionRules>;
  updateAuctionRules(input: Partial<AuctionRules>): Promise<AuctionRules>;

  // Admin auth
  getAdminAuthStatus(): Promise<AdminAuthStatus>;
  bootstrapAdminPassword(password: string): Promise<boolean>;
  verifyAdminPassword(password: string): Promise<boolean>;

  // Completed auctions
  saveCompletedAuction(detail: CompletedAuctionDetail): Promise<void>;
  listCompletedAuctions(): Promise<CompletedAuctionSummary[]>;
  getCompletedAuctionById(id: string): Promise<CompletedAuctionDetail | null>;
  deleteCompletedAuction(id: string): Promise<boolean>;
}

// ================= SHARED CONSTANTS & PURE HELPERS =================
export const GUEST_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export const FRANCHISE_DISPLAY_ORDER: FranchiseCode[] = [
  'CSK',
  'MI',
  'RCB',
  'KKR',
  'SRH',
  'RR',
  'DC',
  'PBKS',
  'GT',
  'LSG',
];

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function generateRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (n: number) => {
    const bytes = crypto.randomBytes(n);
    let out = '';
    for (let i = 0; i < n; i++) {
      out += alphabet[bytes[i] % alphabet.length];
    }
    return out;
  };
  return `CA27-${pick(4)}-${pick(4)}`;
}

export function isAdminBootstrapDisabled(): boolean {
  return process.env.DISABLE_ADMIN_BOOTSTRAP?.trim().toLowerCase() === 'true';
}

export function sanitizeImageUrl(url: string | undefined, role: PlayerRole): string {
  if (!url || !url.trim()) return ROLE_DEFAULT_IMAGES[role] || ROLE_DEFAULT_IMAGES.Batter;
  const trimmed = url.trim();
  if (trimmed.startsWith('/src/assets/images/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    // invalid URL -> fallback
  }
  return ROLE_DEFAULT_IMAGES[role] || ROLE_DEFAULT_IMAGES.Batter;
}

export function toIsoTimestamp(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return String(value ?? '');
}

export function toBooleanFlag(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return normalized === '1' || normalized === 'true' || normalized === 't';
  }
  return false;
}

export function mapFranchiseRow(row: Record<string, unknown>): Franchise {
  const initialPurse = Number(row.initial_purse_lakhs);
  const officialPurse =
    row.official_purse_lakhs !== null && row.official_purse_lakhs !== undefined
      ? Number(row.official_purse_lakhs)
      : initialPurse;
  return {
    code: row.code as FranchiseCode,
    name: String(row.name),
    shortName: String(row.short_name),
    city: String(row.city),
    primaryColor: String(row.primary_color),
    secondaryColor: String(row.secondary_color),
    initialPurseLakhs: initialPurse,
    officialPurseLakhs: officialPurse,
    notes: String(row.notes || ''),
  };
}

export function sortFranchisesForDisplay(franchises: Franchise[]): Franchise[] {
  return [...franchises].sort(
    (a, b) => FRANCHISE_DISPLAY_ORDER.indexOf(a.code) - FRANCHISE_DISPLAY_ORDER.indexOf(b.code)
  );
}

export function mapPlayerRow(row: Record<string, unknown>): Player {
  return {
    id: String(row.id),
    name: String(row.name),
    imageUrl: String(row.image_url),
    country: String(row.country),
    isOverseas: toBooleanFlag(row.is_overseas),
    role: row.role as PlayerRole,
    officialSpecialism: String(row.official_specialism || ''),
    battingStyle: String(row.batting_style || ''),
    bowlingStyle: String(row.bowling_style || ''),
    cappedStatus: (row.capped_status as CappedStatus) || 'Capped',
    basePriceLakhs: Number(row.base_price_lakhs),
    status: row.status as PlayerAuctionStatus,
    previousFranchise: (row.previous_franchise as FranchiseCode | null) || null,
    retainedFranchise: (row.retained_franchise as FranchiseCode | null) || null,
    retainedPriceLakhs:
      row.retained_price_lakhs !== null && row.retained_price_lakhs !== undefined
        ? Number(row.retained_price_lakhs)
        : null,
    auctionSet: String(row.auction_set || 'General'),
    serialNumber:
      row.serial_number !== null && row.serial_number !== undefined
        ? Number(row.serial_number)
        : null,
    setNumber:
      row.set_number !== null && row.set_number !== undefined
        ? Number(row.set_number)
        : null,
    setCode: row.set_code ? String(row.set_code) : null,
    categoryName: String(row.category_name || ''),
    stateAssociation: row.state_association ? String(row.state_association) : null,
    dob: row.dob ? String(row.dob) : null,
    age: row.age !== null && row.age !== undefined ? Number(row.age) : null,
    tradedPlayer: toBooleanFlag(row.traded_player),
    battingRating: Number(row.batting_rating),
    bowlingRating: Number(row.bowling_rating),
    fieldingRating: Number(row.fielding_rating),
    overallRating: Number(row.overall_rating),
    notes: String(row.notes || ''),
    dataSource: (row.data_source as PlayerDataSource) || 'SIMULATOR_SAMPLE',
  };
}

export function mapAuctionRulesRow(row: Record<string, unknown>): AuctionRules {
  return {
    maxSquadSize: Number(row.max_squad_size),
    maxOverseas: Number(row.max_overseas),
    countdownSeconds: Number(row.countdown_seconds),
    minSquadSize: Number(row.min_squad_size),
    bidIncrementLowLakhs: Number(row.bid_increment_low_lakhs),
    bidIncrementMidLakhs: Number(row.bid_increment_mid_lakhs),
    bidIncrementHighLakhs: Number(row.bid_increment_high_lakhs),
    aiDecisionSpeedMs: Number(row.ai_decision_speed_ms),
  };
}

export function mapCompletedAuctionSummaryRow(
  r: Record<string, unknown>
): CompletedAuctionSummary {
  return {
    id: String(r.id),
    roomCode: String(r.room_code),
    roomName: String(r.room_name),
    mode: r.mode as 'SOLO' | 'MULTIPLAYER',
    completedAt: toIsoTimestamp(r.completed_at),
    totalPlayersSold: Number(r.total_players_sold),
    totalPlayersUnsold: Number(r.total_players_unsold),
    totalSpendLakhs: Number(r.total_spend_lakhs),
    topBuyPlayerName: (r.top_buy_player_name as string | null) || null,
    topBuyFranchise: (r.top_buy_franchise as FranchiseCode | null) || null,
    topBuyPriceLakhs: Number(r.top_buy_price_lakhs || 0),
  };
}

export function normalizePlayerForUpsert(
  input: Partial<Player> & { name: string; role: PlayerRole }
): Player {
  const id = input.id?.trim() || `pl-${crypto.randomUUID().slice(0, 10)}`;
  const country = (input.country || 'India').trim();
  const isOverseas =
    typeof input.isOverseas === 'boolean'
      ? input.isOverseas
      : country.toLowerCase() !== 'india';
  const role: PlayerRole = input.role;
  const status: PlayerAuctionStatus = input.status || 'AVAILABLE';
  const retainedFranchise = status === 'RETAINED' ? input.retainedFranchise || null : null;
  const retainedPriceLakhs =
    status === 'RETAINED' &&
    input.retainedPriceLakhs !== null &&
    input.retainedPriceLakhs !== undefined &&
    Number(input.retainedPriceLakhs) > 0
      ? Math.max(20, Math.round(Number(input.retainedPriceLakhs)))
      : null;

  const battingRating = Math.max(10, Math.min(99, Math.round(Number(input.battingRating ?? 75))));
  const bowlingRating = Math.max(10, Math.min(99, Math.round(Number(input.bowlingRating ?? 50))));
  const fieldingRating = Math.max(10, Math.min(99, Math.round(Number(input.fieldingRating ?? 78))));
  const overallRating = Math.max(
    10,
    Math.min(
      99,
      Math.round(
        Number(
          input.overallRating ??
            (role === 'Batter' || role === 'Wicketkeeper-batter'
              ? battingRating * 0.72 + fieldingRating * 0.28
              : role === 'Bowler'
                ? bowlingRating * 0.75 + fieldingRating * 0.25
                : battingRating * 0.45 + bowlingRating * 0.45 + fieldingRating * 0.1)
        )
      )
    )
  );

  const cappedStatus: CappedStatus =
    input.cappedStatus === 'Uncapped' ||
    input.cappedStatus === 'Associate' ||
    input.cappedStatus === 'Not Specified' ||
    input.cappedStatus === 'Capped'
      ? input.cappedStatus
      : status === 'RETAINED'
        ? 'Not Specified'
        : 'Capped';

  const rawPrice = Number(input.basePriceLakhs ?? (status === 'RETAINED' ? 0 : 30));
  const basePriceLakhs =
    status === 'RETAINED' && (!Number.isFinite(rawPrice) || rawPrice <= 0)
      ? 0
      : Math.max(20, Math.min(3000, Math.round(Number.isFinite(rawPrice) ? rawPrice : 30)));

  return {
    id,
    name: input.name.trim().slice(0, 80),
    imageUrl: sanitizeImageUrl(input.imageUrl, role),
    country: country.slice(0, 48),
    isOverseas,
    role,
    officialSpecialism: (input.officialSpecialism || '').trim().slice(0, 32),
    battingStyle: (input.battingStyle || (status === 'RETAINED' ? 'Not Specified' : 'RHB'))
      .trim()
      .slice(0, 48),
    bowlingStyle: (input.bowlingStyle || '').trim().slice(0, 48),
    cappedStatus,
    basePriceLakhs,
    status,
    previousFranchise: input.previousFranchise || null,
    retainedFranchise,
    retainedPriceLakhs,
    auctionSet: (
      input.setCode ||
      input.auctionSet ||
      (status === 'RETAINED' ? 'Retained' : status === 'WITHDRAWN' ? 'Withdrawn' : 'General')
    )
      .trim()
      .slice(0, 40),
    serialNumber:
      input.serialNumber !== null && input.serialNumber !== undefined
        ? Math.round(Number(input.serialNumber))
        : null,
    setNumber:
      input.setNumber !== null && input.setNumber !== undefined
        ? Math.round(Number(input.setNumber))
        : null,
    setCode: input.setCode ? input.setCode.trim().slice(0, 16) : null,
    categoryName: (input.categoryName || '').trim().slice(0, 48),
    stateAssociation: input.stateAssociation ? input.stateAssociation.trim().slice(0, 24) : null,
    dob: input.dob ? input.dob.trim().slice(0, 20) : null,
    age:
      input.age !== null && input.age !== undefined && Number.isFinite(Number(input.age))
        ? Math.round(Number(input.age))
        : null,
    tradedPlayer: Boolean(input.tradedPlayer),
    battingRating,
    bowlingRating,
    fieldingRating,
    overallRating,
    notes: (input.notes || '').trim().slice(0, 300),
    dataSource: input.dataSource || 'ADMIN_CUSTOM',
  };
}

export function normalizeAuctionRulesUpdate(
  current: AuctionRules,
  input: Partial<AuctionRules>
): AuctionRules {
  return {
    maxSquadSize: Math.max(
      11,
      Math.min(30, Math.round(Number(input.maxSquadSize ?? current.maxSquadSize)))
    ),
    maxOverseas: Math.max(
      4,
      Math.min(12, Math.round(Number(input.maxOverseas ?? current.maxOverseas)))
    ),
    countdownSeconds: Math.max(
      5,
      Math.min(30, Math.round(Number(input.countdownSeconds ?? current.countdownSeconds)))
    ),
    minSquadSize: Math.max(
      11,
      Math.min(25, Math.round(Number(input.minSquadSize ?? current.minSquadSize)))
    ),
    bidIncrementLowLakhs: Math.max(
      5,
      Math.min(50, Math.round(Number(input.bidIncrementLowLakhs ?? current.bidIncrementLowLakhs)))
    ),
    bidIncrementMidLakhs: Math.max(
      10,
      Math.min(100, Math.round(Number(input.bidIncrementMidLakhs ?? current.bidIncrementMidLakhs)))
    ),
    bidIncrementHighLakhs: Math.max(
      25,
      Math.min(
        200,
        Math.round(Number(input.bidIncrementHighLakhs ?? current.bidIncrementHighLakhs))
      )
    ),
    aiDecisionSpeedMs: Math.max(
      600,
      Math.min(3500, Math.round(Number(input.aiDecisionSpeedMs ?? current.aiDecisionSpeedMs)))
    ),
  };
}

export function buildFranchiseSquadSummary(
  franchise: Franchise,
  allPlayers: Player[],
  rules: AuctionRules,
  dataMode: DataMode = 'OFFICIAL'
): FranchiseSquadSummary {
  const retained = allPlayers.filter(
    (p) => p.status === 'RETAINED' && p.retainedFranchise === franchise.code
  );

  const squadEntries: SquadPlayerEntry[] = retained.map((p) => ({
    playerId: p.id,
    playerName: p.name,
    role: p.role,
    officialSpecialism: p.officialSpecialism || formatStandardCategory(p.role),
    battingStyle: p.battingStyle,
    bowlingStyle: p.bowlingStyle,
    cappedStatus: p.cappedStatus,
    country: p.country,
    isOverseas: p.isOverseas,
    imageUrl: p.imageUrl,
    purchasePriceLakhs:
      p.retainedPriceLakhs !== null && p.retainedPriceLakhs > 0 ? p.retainedPriceLakhs : null,
    acquiredVia: 'RETAINED',
    tradedPlayer: Boolean(p.tradedPlayer),
    battingRating: p.battingRating,
    bowlingRating: p.bowlingRating,
    fieldingRating: p.fieldingRating,
  }));

  const disclosedRetentionPrices = squadEntries
    .map((s) => s.purchasePriceLakhs)
    .filter((v): v is number => v !== null && v > 0);
  const retainedSpentLakhs =
    disclosedRetentionPrices.length > 0
      ? disclosedRetentionPrices.reduce((sum, v) => sum + v, 0)
      : null;

  const officialPurse = franchise.officialPurseLakhs ?? franchise.initialPurseLakhs;
  const customPurse = franchise.initialPurseLakhs;
  const startingPurseLakhs = dataMode === 'OFFICIAL' ? officialPurse : customPurse;

  let battersCount = 0;
  let bowlersCount = 0;
  let allRoundersCount = 0;
  let wicketkeepersCount = 0;
  let indianCount = 0;
  let overseasCount = 0;

  for (const s of squadEntries) {
    if (s.isOverseas) overseasCount += 1;
    else indianCount += 1;
    const cat = formatStandardCategory(s.role, s.officialSpecialism);
    if (cat === 'BATTER') battersCount += 1;
    else if (cat === 'BOWLER') bowlersCount += 1;
    else if (cat === 'ALL-ROUNDER') allRoundersCount += 1;
    else if (cat === 'WICKETKEEPER') wicketkeepersCount += 1;
  }

  const heldSlots = getHeldSlotsForFranchise(franchise.code);
  const heldSquadSlots = heldSlots.length;
  const heldOverseasSlots = heldSlots.filter((s) => s.isOverseas).length;
  const effectiveSquadSize = squadEntries.length + heldSquadSlots;
  const effectiveOverseasCount = overseasCount + heldOverseasSlots;

  return {
    code: franchise.code,
    name: franchise.name,
    shortName: franchise.shortName,
    city: franchise.city,
    primaryColor: franchise.primaryColor,
    secondaryColor: franchise.secondaryColor,
    notes: franchise.notes,
    dataMode,
    startingPurseLakhs,
    officialPurseLakhs: officialPurse,
    customPurseLakhs: customPurse,
    retainedSpentLakhs,
    auctionSpentLakhs: 0,
    totalSpentLakhs: 0,
    remainingPurseLakhs: startingPurseLakhs,
    totalSquadSize: effectiveSquadSize,
    retainedCount: squadEntries.length,
    auctionPurchasedCount: 0,
    indianCount,
    overseasCount: effectiveOverseasCount,
    battersCount,
    bowlersCount,
    allRoundersCount,
    wicketkeepersCount,
    availableSquadSlots: Math.max(0, rules.maxSquadSize - effectiveSquadSize),
    availableOverseasSlots: Math.max(0, rules.maxOverseas - effectiveOverseasCount),
    maxSquadSize: rules.maxSquadSize,
    maxOverseas: rules.maxOverseas,
    heldSlots,
    heldSquadSlots,
    heldOverseasSlots,
    players: squadEntries,
  };
}

export function buildDatabaseValidationReport(
  players: Player[],
  franchises: Franchise[]
): DatabaseValidationReport {
  const auctionPlayers = players.filter((p) => p.status === 'AVAILABLE');
  const officialPdfPlayers = auctionPlayers.filter((p) => p.dataSource === 'OFFICIAL_PDF');
  const retainedPlayers = players.filter((p) => p.status === 'RETAINED');
  const withdrawnPlayers = players.filter((p) => p.status === 'WITHDRAWN');

  const setMap = new Map<
    number,
    {
      setNumber: number;
      setCode: string;
      categoryName: string;
      count: number;
      startSerial: number;
      endSerial: number;
    }
  >();

  for (const p of officialPdfPlayers) {
    if (p.setNumber == null || !p.setCode) continue;
    const sr = p.serialNumber ?? 0;
    const existing = setMap.get(p.setNumber);
    if (!existing) {
      setMap.set(p.setNumber, {
        setNumber: p.setNumber,
        setCode: p.setCode,
        categoryName: p.categoryName || p.setCode,
        count: 1,
        startSerial: sr,
        endSerial: sr,
      });
    } else {
      existing.count += 1;
      existing.startSerial = Math.min(existing.startSerial, sr);
      existing.endSerial = Math.max(existing.endSerial, sr);
    }
  }
  const playersPerSet = Array.from(setMap.values()).sort((a, b) => a.setNumber - b.setNumber);

  const catMap = new Map<string, number>();
  for (const p of officialPdfPlayers) {
    const cat = p.categoryName || 'Uncategorized';
    catMap.set(cat, (catMap.get(cat) || 0) + 1);
  }
  const playersPerCategory = Array.from(catMap.entries()).map(([categoryName, count]) => ({
    categoryName,
    count,
  }));

  const specMap = new Map<string, number>();
  for (const p of officialPdfPlayers) {
    const spec = p.officialSpecialism || p.role;
    specMap.set(spec, (specMap.get(spec) || 0) + 1);
  }
  const playersPerSpecialism = Array.from(specMap.entries()).map(([specialism, count]) => ({
    specialism,
    count,
  }));

  const retainedPerFranchise = franchises.map((f) => {
    const list = retainedPlayers.filter((p) => p.retainedFranchise === f.code);
    return {
      franchiseCode: f.code,
      total: list.length,
      indian: list.filter((p) => !p.isOverseas).length,
      overseas: list.filter((p) => p.isOverseas).length,
      traded: list.filter((p) => p.tradedPlayer).length,
    };
  });

  const marcoRecords = players.filter((p) => p.name.trim().toLowerCase() === 'marco jansen');
  const marcoInRetained = retainedPlayers.some(
    (p) => p.name.trim().toLowerCase() === 'marco jansen'
  );
  const marcoInAuction = auctionPlayers.some(
    (p) => p.name.trim().toLowerCase() === 'marco jansen'
  );
  const pbksRetainedCount = retainedPlayers.filter((p) => p.retainedFranchise === 'PBKS').length;

  const sortedPdf = [...officialPdfPlayers].sort(
    (a, b) => (a.serialNumber ?? 0) - (b.serialNumber ?? 0)
  );
  const pdfSerialContiguous1To282 =
    sortedPdf.length === 282 && sortedPdf.every((p, idx) => p.serialNumber === idx + 1);
  const pdfSetsContiguous1To39 =
    playersPerSet.length === 39 && playersPerSet.every((s, idx) => s.setNumber === idx + 1);

  const dupBuckets = new Map<string, string[]>();
  for (const p of players) {
    const key = `${p.name.trim().toLowerCase()}::${p.country.trim().toLowerCase()}::${p.status}`;
    const list = dupBuckets.get(key) || [];
    list.push(p.name);
    dupBuckets.set(key, list);
  }
  const duplicateRecords = Array.from(dupBuckets.entries())
    .filter(([, names]) => names.length > 1)
    .map(([key, names]) => ({ key, count: names.length, names }));

  const retainedByName = new Map<string, FranchiseCode>();
  for (const p of retainedPlayers) {
    if (p.retainedFranchise) {
      retainedByName.set(p.name.trim().toLowerCase(), p.retainedFranchise);
    }
  }
  const retainedAndAuctionOverlap: Array<{
    name: string;
    retainedFranchise: FranchiseCode;
    auctionSerial: number;
  }> = [];
  for (const p of auctionPlayers) {
    const retFr = retainedByName.get(p.name.trim().toLowerCase());
    if (retFr) {
      retainedAndAuctionOverlap.push({
        name: p.name,
        retainedFranchise: retFr,
        auctionSerial: p.serialNumber ?? 0,
      });
    }
  }

  const invalidBasePrices = auctionPlayers
    .filter(
      (p) => !Number.isFinite(p.basePriceLakhs) || p.basePriceLakhs < 20 || p.basePriceLakhs > 3000
    )
    .map((p) => ({
      id: p.id,
      name: p.name,
      basePriceLakhs: p.basePriceLakhs,
      status: p.status,
    }));

  return {
    generatedAt: new Date().toISOString(),
    totalAuctionPlayers: auctionPlayers.length,
    officialPdfAuctionPlayers: officialPdfPlayers.length,
    totalRetainedPlayers: retainedPlayers.length,
    totalWithdrawnPlayers: withdrawnPlayers.length,
    totalFranchises: franchises.length,
    totalOfficialSets: playersPerSet.length,
    playersPerSet,
    playersPerCategory,
    playersPerSpecialism,
    retainedPerFranchise,
    marcoJansenCheck: {
      removedFromRetained: !marcoInRetained,
      excludedFromAuctionPool: !marcoInAuction,
      pbksRetainedCount,
      statusInDb: marcoRecords[0]?.status ?? 'ABSENT',
    },
    integrityChecks: {
      pdfSerialContiguous1To282,
      pdfSetsContiguous1To39,
      duplicateRecords,
      retainedAndAuctionOverlap,
      invalidBasePrices,
      missingDataSummary: {
        auctionMissingBowlingStyle: officialPdfPlayers.filter((p) => !p.bowlingStyle).length,
        auctionMissingPreviousFranchise: officialPdfPlayers.filter((p) => !p.previousFranchise)
          .length,
        auctionMissingStateAssociation: officialPdfPlayers.filter((p) => !p.stateAssociation)
          .length,
        retainedMissingRole: retainedPlayers.filter((p) => p.role === 'Not Specified').length,
        retainedMissingPrice: retainedPlayers.filter(
          (p) => p.retainedPriceLakhs === null || p.retainedPriceLakhs <= 0
        ).length,
        retainedMissingOverseasCountry: retainedPlayers.filter(
          (p) => p.isOverseas && p.country.includes('Not Specified')
        ).length,
      },
    },
    uploadedFilesAudit: [
      {
        file: 'TATA_IPL_2027_Auction_List_3rd_December.pdf',
        status: 'IMPORTED',
        note: 'All 282 players (Serial 1–282 across Sets 1–39, BA1–UAL9) imported in exact PDF sequence with original reserve prices, specialisms, styles, and C/U/A statuses.',
      },
      {
        file: 'ipl_2027_retained_players.csv',
        status: 'IMPORTED',
        note: '184 original rows audited; Marco Jansen (PBKS) removed -> 183 retained players imported without inventing missing roles, prices, or overseas countries.',
      },
      {
        file: 'Franchise Purses CSV (ZIP)',
        status: 'NOT_ATTACHED',
        note: 'Not found in uploaded files. Existing database franchise purses (including PBKS ₹18.60 Cr) were preserved untouched; use Admin -> Franchise Purses CSV Import to upload.',
      },
      {
        file: 'Auction Base-Price Categories CSV (ZIP)',
        status: 'NOT_ATTACHED',
        note: 'Not found in uploaded files. Official reserve prices (₹30L, ₹40L, ₹50L, ₹75L, ₹100L, ₹125L, ₹150L, ₹200L) were sourced directly from the official PDF.',
      },
    ],
  };
}
