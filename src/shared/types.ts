export type FranchiseCode =
  | 'CSK'
  | 'MI'
  | 'RCB'
  | 'KKR'
  | 'SRH'
  | 'RR'
  | 'DC'
  | 'PBKS'
  | 'GT'
  | 'LSG';

export type PlayerRole =
  | 'Batter'
  | 'Bowler'
  | 'All-rounder'
  | 'Wicketkeeper-batter'
  | 'Not Specified';

export type CappedStatus = 'Capped' | 'Uncapped' | 'Associate' | 'Not Specified';

export type PlayerAuctionStatus =
  | 'AVAILABLE'
  | 'RETAINED'
  | 'WITHDRAWN'
  | 'SOLD'
  | 'UNSOLD';

export type DataMode = 'OFFICIAL' | 'CUSTOM_SIMULATOR';

export interface Franchise {
  code: FranchiseCode;
  name: string;
  shortName: string;
  city: string;
  primaryColor: string;
  secondaryColor: string;
  initialPurseLakhs: number; // Custom Simulator purse (100 lakhs = ₹1.00 Crore)
  officialPurseLakhs?: number; // Official IPL 2027 purse kept separate from Custom Simulator edits
  notes?: string;
}

export type PlayerDataSource =
  | 'OFFICIAL_PDF'
  | 'OFFICIAL_RETENTION_CSV'
  | 'CUSTOM_WITHDRAWN'
  | 'SIMULATOR_SAMPLE'
  | 'CSV_IMPORT'
  | 'ADMIN_CUSTOM';

export interface Player {
  id: string;
  name: string;
  imageUrl: string;
  country: string;
  isOverseas: boolean;
  role: PlayerRole;
  officialSpecialism?: string;
  battingStyle: string;
  bowlingStyle: string;
  cappedStatus: CappedStatus;
  basePriceLakhs: number;
  status: PlayerAuctionStatus;
  previousFranchise: FranchiseCode | null;
  retainedFranchise: FranchiseCode | null;
  retainedPriceLakhs: number | null;
  auctionSet: string;
  serialNumber?: number | null;
  setNumber?: number | null;
  setCode?: string | null;
  categoryName?: string;
  stateAssociation?: string | null;
  dob?: string | null;
  age?: number | null;
  tradedPlayer?: boolean;
  // Match-ready ratings for future 10-over / 20-over match engine
  battingRating: number;
  bowlingRating: number;
  fieldingRating: number;
  overallRating: number;
  notes?: string;
  dataSource: PlayerDataSource;
}

export interface CsvImportReport {
  importedCount: number;
  updatedCount: number;
  skippedDuplicates: Array<{ row: number; name: string; reason: string }>;
  errors: Array<{ row: number; message: string }>;
  totalRowsProcessed: number;
}

export interface FranchisePurseImportReport {
  updatedCount: number;
  errors: Array<{ row: number; message: string }>;
  totalRowsProcessed: number;
}

export interface AuctionSetSummary {
  setNumber: number;
  setCode: string;
  categoryName: string;
  totalPlayers: number;
  startSerial: number;
  endSerial: number;
  soldCount: number;
  unsoldCount: number;
  status: 'COMPLETED' | 'ACTIVE' | 'UPCOMING';
}

export interface DatabaseValidationReport {
  generatedAt: string;
  totalAuctionPlayers: number;
  officialPdfAuctionPlayers: number;
  totalRetainedPlayers: number;
  totalWithdrawnPlayers: number;
  totalFranchises: number;
  totalOfficialSets: number;
  playersPerSet: Array<{
    setNumber: number;
    setCode: string;
    categoryName: string;
    count: number;
    startSerial: number;
    endSerial: number;
  }>;
  playersPerCategory: Array<{
    categoryName: string;
    count: number;
  }>;
  playersPerSpecialism: Array<{
    specialism: string;
    count: number;
  }>;
  retainedPerFranchise: Array<{
    franchiseCode: FranchiseCode;
    total: number;
    indian: number;
    overseas: number;
    traded: number;
  }>;
  marcoJansenCheck: {
    removedFromRetained: boolean;
    excludedFromAuctionPool: boolean;
    pbksRetainedCount: number;
    statusInDb: PlayerAuctionStatus | 'ABSENT';
  };
  integrityChecks: {
    pdfSerialContiguous1To282: boolean;
    pdfSetsContiguous1To39: boolean;
    duplicateRecords: Array<{ key: string; count: number; names: string[] }>;
    retainedAndAuctionOverlap: Array<{ name: string; retainedFranchise: FranchiseCode; auctionSerial: number }>;
    invalidBasePrices: Array<{ id: string; name: string; basePriceLakhs: number; status: PlayerAuctionStatus }>;
    missingDataSummary: {
      auctionMissingBowlingStyle: number;
      auctionMissingPreviousFranchise: number;
      auctionMissingStateAssociation: number;
      retainedMissingRole: number;
      retainedMissingPrice: number;
      retainedMissingOverseasCountry: number;
    };
  };
  uploadedFilesAudit: Array<{
    file: string;
    status: 'IMPORTED' | 'NOT_ATTACHED';
    note: string;
  }>;
}

export interface AuctionRules {
  maxSquadSize: number;
  maxOverseas: number;
  countdownSeconds: number;
  minSquadSize: number;
  bidIncrementLowLakhs: number; // under 1 Cr
  bidIncrementMidLakhs: number; // 1 Cr to 5 Cr
  bidIncrementHighLakhs: number; // 5 Cr+
  aiDecisionSpeedMs: number;
}

export interface GuestSession {
  guestId: string;
  username: string;
  recoveryCode?: string | null;
  createdAt: string;
}

export type HostRole = 'PLAYER' | 'CONDUCTOR';

export type PauseReason = 'HOST' | 'ALL_AWAY';

export interface RejoinableRoomSummary {
  code: string;
  name: string;
  mode: 'SOLO' | 'MULTIPLAYER';
  status: RoomStatus;
  franchiseCode: FranchiseCode | null;
}

export interface RoomCheckInfo {
  exists: boolean;
  code?: string;
  name?: string;
  mode?: 'SOLO' | 'MULTIPLAYER';
  status?: RoomStatus;
  participantCount?: number;
  allowLateJoin?: boolean;
}

export interface RoomParticipant {
  guestId: string;
  username: string;
  franchiseCode: FranchiseCode | null;
  isHost: boolean;
  isReady: boolean;
  connected: boolean;
  status: 'ACTIVE' | 'AWAY';
  awaySince: number | null;
  joinedAt: string;
}

export interface SquadPlayerEntry {
  playerId: string;
  playerName: string;
  role: PlayerRole;
  officialSpecialism?: string;
  battingStyle?: string;
  bowlingStyle?: string;
  cappedStatus?: CappedStatus;
  country: string;
  isOverseas: boolean;
  imageUrl: string;
  purchasePriceLakhs: number | null;
  acquiredVia: 'RETAINED' | 'AUCTION';
  tradedPlayer?: boolean;
  battingRating: number;
  bowlingRating: number;
  fieldingRating: number;
}

export interface FranchiseSquadSummary {
  code: FranchiseCode;
  name: string;
  shortName: string;
  city: string;
  primaryColor: string;
  secondaryColor: string;
  notes?: string;
  dataMode: DataMode;
  startingPurseLakhs: number;
  officialPurseLakhs: number;
  customPurseLakhs: number;
  retainedSpentLakhs: number | null; // null when retention prices are not disclosed in source
  auctionSpentLakhs: number;
  totalSpentLakhs: number;
  remainingPurseLakhs: number;
  totalSquadSize: number;
  retainedCount: number;
  auctionPurchasedCount: number;
  indianCount: number;
  overseasCount: number;
  battersCount: number;
  bowlersCount: number;
  allRoundersCount: number;
  wicketkeepersCount: number;
  availableSquadSlots: number;
  availableOverseasSlots: number;
  maxSquadSize: number;
  maxOverseas: number;
  heldSlots?: FranchiseHeldSlot[];
  heldSquadSlots?: number;
  heldOverseasSlots?: number;
  players: SquadPlayerEntry[];
}

export interface FranchiseRoomState {
  code: FranchiseCode;
  name: string;
  shortName: string;
  primaryColor: string;
  secondaryColor: string;
  initialPurseLakhs: number;
  remainingPurseLakhs: number;
  totalSpentLakhs: number;
  managedBy: 'HUMAN' | 'AI';
  managerGuestId: string | null;
  managerName: string;
  squad: SquadPlayerEntry[];
  overseasCount: number;
  heldSlots?: FranchiseHeldSlot[];
  heldSquadSlots?: number;
  heldOverseasSlots?: number;
}

export interface BidEntry {
  id: string;
  playerId: string;
  playerName: string;
  franchiseCode: FranchiseCode;
  franchiseName: string;
  amountLakhs: number;
  placedBy: string;
  isAi: boolean;
  entryType?: 'BID' | 'SKIP';
  timestamp: string;
}

export type RoomStatus = 'LOBBY' | 'LIVE' | 'PAUSED' | 'COMPLETED';

export type LotPhase =
  | 'BIDDING'
  | 'AI_RESOLVING'
  | 'SOLD_REVEAL'
  | 'UNSOLD_REVEAL'
  | 'COMPLETED';

export interface NextInSetPreview {
  id: string;
  serialNumber: number | null;
  name: string;
  role: PlayerRole;
  country: string;
  isOverseas: boolean;
  basePriceLakhs: number;
  setCode: string | null;
}

export interface ActiveLot {
  player: Player;
  lotNumber: number;
  totalLots: number;
  currentSetNumber: number | null;
  currentSetCode: string;
  currentCategoryName: string;
  currentSetIndex: number; // 1-based index within current set
  currentSetTotal: number; // total players in current set
  nextPlayerInSet: NextInSetPreview | null;
  currentBidLakhs: number;
  highestBidderCode: FranchiseCode | null;
  highestBidderName: string | null;
  phase: LotPhase;
  countdownEndsAt: number; // server epoch ms
  phaseEndsAt: number; // server epoch ms for SOLD/UNSOLD reveal
  bidsOnLot: BidEntry[];
  nextValidBidLakhs: number;
  skippedFranchiseCodes: FranchiseCode[];
  fastResolved?: boolean;
}

export interface RoomState {
  code: string;
  name: string;
  mode: 'SOLO' | 'MULTIPLAYER';
  dataMode: DataMode;
  allowSkip: boolean;
  allowLateJoin: boolean;
  hostRole: HostRole;
  status: RoomStatus;
  hostGuestId: string;
  originalHostGuestId: string;
  pausedBy: PauseReason | null;
  pausedRemainingMs: number | null;
  allAwayExpiresAt: number | null;
  createdAt: string;
  serverTime: number;
  rules: AuctionRules;
  participants: RoomParticipant[];
  franchises: Record<FranchiseCode, FranchiseRoomState>;
  activeLot: ActiveLot | null;
  soldCount: number;
  unsoldCount: number;
  remainingPoolCount: number;
  totalPoolCount: number;
  completedSets: AuctionSetSummary[];
  allSetsSummary: AuctionSetSummary[];
  canGoPrev: boolean;
  canGoNext: boolean;
  upcomingPlayers: Array<{
    id: string;
    serialNumber: number | null;
    setNumber: number | null;
    setCode: string | null;
    categoryName?: string;
    name: string;
    role: PlayerRole;
    country: string;
    isOverseas: boolean;
    basePriceLakhs: number;
    auctionSet: string;
  }>;
  unsoldPlayers: Player[];
  bidHistory: BidEntry[];
  completedAuctionId: string | null;
  lastEventMessage: string | null;
}

export interface CompletedAuctionSummary {
  id: string;
  roomCode: string;
  roomName: string;
  mode: 'SOLO' | 'MULTIPLAYER';
  completedAt: string;
  totalPlayersSold: number;
  totalPlayersUnsold: number;
  totalSpendLakhs: number;
  topBuyPlayerName: string | null;
  topBuyFranchise: FranchiseCode | null;
  topBuyPriceLakhs: number;
}

export interface CompletedAuctionDetail extends CompletedAuctionSummary {
  franchises: Record<FranchiseCode, FranchiseRoomState>;
  unsoldPlayers: Player[];
  bidHistory: BidEntry[];
  rules: AuctionRules;
}

export function formatINR(lakhs: number): string {
  if (lakhs <= 0) return '—';
  if (lakhs >= 100) {
    const cr = lakhs / 100;
    return `₹${cr.toFixed(2)} Cr`;
  }
  return `₹${lakhs} L`;
}

export function formatINRDual(lakhs: number): string {
  if (lakhs <= 0) return 'Not Disclosed';
  const cr = (lakhs / 100).toFixed(2);
  return `₹${lakhs} L (₹${cr} Cr)`;
}

export function formatStandardCategory(
  role?: PlayerRole | string,
  officialSpecialism?: string
): 'BATTER' | 'BOWLER' | 'ALL-ROUNDER' | 'WICKETKEEPER' | 'NOT AVAILABLE' {
  const spec = (officialSpecialism || '').trim().toUpperCase();
  if (spec === 'BATTER' || spec === 'BOWLER' || spec === 'ALL-ROUNDER' || spec === 'WICKETKEEPER') {
    return spec;
  }
  switch (role) {
    case 'Batter':
      return 'BATTER';
    case 'Bowler':
      return 'BOWLER';
    case 'All-rounder':
      return 'ALL-ROUNDER';
    case 'Wicketkeeper-batter':
      return 'WICKETKEEPER';
    default:
      return 'NOT AVAILABLE';
  }
}

export function formatCricketStyle(style?: string | null): string {
  const clean = (style || '').trim();
  if (!clean || clean === 'Not Specified' || clean === 'None' || clean === '-') {
    return 'Not Available in Source';
  }
  const upper = clean.toUpperCase();
  if (upper === 'RHB') return 'Right-hand bat';
  if (upper === 'LHB') return 'Left-hand bat';
  const map: Record<string, string> = {
    'RIGHT ARM MEDIUM FAST': 'Right-arm medium-fast',
    'RIGHT ARM FAST MEDIUM': 'Right-arm fast-medium',
    'RIGHT ARM OFF SPIN': 'Right-arm off-break',
    'RIGHT ARM LEG SPIN': 'Right-arm leg-break',
    'RIGHT ARM FAST': 'Right-arm fast',
    'LEFT ARM MEDIUM FAST': 'Left-arm medium-fast',
    'LEFT ARM FAST MEDIUM': 'Left-arm fast-medium',
    'LEFT ARM SLOW ORTHODOX': 'Left-arm orthodox',
    'LEFT ARM UNORTHODOX': 'Left-arm wrist-spin',
    'LEFT ARM FAST': 'Left-arm fast',
  };
  return map[upper] || clean;
}

export const MIN_PLAYER_RESERVE_PRICE_LAKHS = 30;

export function computeMinSquadReserveLakhs(
  currentSquadSize: number,
  minSquadSize: number
): {
  remainingMinSlotsAfterBuy: number;
  reserveLakhs: number;
} {
  const remainingMinSlotsAfterBuy = Math.max(0, minSquadSize - currentSquadSize - 1);
  return {
    remainingMinSlotsAfterBuy,
    reserveLakhs: remainingMinSlotsAfterBuy * MIN_PLAYER_RESERVE_PRICE_LAKHS,
  };
}

export function computeNextBidLakhs(
  currentBidLakhs: number,
  basePriceLakhs: number,
  hasBid: boolean,
  rules: AuctionRules
): number {
  if (!hasBid) return basePriceLakhs;
  if (currentBidLakhs < 100) return currentBidLakhs + rules.bidIncrementLowLakhs;
  if (currentBidLakhs < 500) return currentBidLakhs + rules.bidIncrementMidLakhs;
  return currentBidLakhs + rules.bidIncrementHighLakhs;
}

export const ROLE_DEFAULT_IMAGES: Record<PlayerRole, string> = {
  Batter: '/src/assets/images/player_batter_portrait_1796558625459.jpg',
  Bowler: '/src/assets/images/player_bowler_portrait_1796558624948.jpg',
  'All-rounder': '/src/assets/images/player_allrounder_portrait_1796558626244.jpg',
  'Wicketkeeper-batter': '/src/assets/images/player_keeper_portrait_1796558626275.jpg',
  'Not Specified': '/src/assets/images/player_batter_portrait_1796558625459.jpg',
};

export const HERO_STADIUM_IMAGE =
  '/src/assets/images/hero_cricket_stadium_1796558624339.jpg';

/**
 * Single on/off flag for matching official IPL 2027 slot figures that still count
 * Marco Jansen (retired 30 Nov 2026) in PBKS's squad (19/25, 6/8 overseas, 6 slots open).
 * Set to `false` to revert PBKS to 18/25 and 3 overseas slots with zero database changes.
 */
export const ENABLE_PBKS_JANSEN_HELD_SLOT = true;

export interface FranchiseHeldSlot {
  id: string;
  franchiseCode: FranchiseCode;
  playerName: string;
  isOverseas: boolean;
  label: string;
  shortNote: string;
  note: string;
}

const PBKS_JANSEN_HELD_SLOT: FranchiseHeldSlot = {
  id: 'held-pbks-marco-jansen',
  franchiseCode: 'PBKS',
  playerName: 'Marco Jansen',
  isOverseas: true,
  label: 'Marco Jansen (retired) — slot held',
  shortNote: '+ 1 slot held for Marco Jansen (retired)',
  note: 'Official IPL 2027 figures still count Marco Jansen (retired 30 Nov 2026) in PBKS’s squad. He stays withdrawn and non-playable, while 1 overseas slot is held (19/25 squad, 6/8 overseas, 6 slots open: up to 2 overseas + 4 Indian).',
};

export function getHeldSlotsForFranchise(
  code: FranchiseCode,
  enabled: boolean = ENABLE_PBKS_JANSEN_HELD_SLOT
): FranchiseHeldSlot[] {
  if (!enabled) return [];
  return code === 'PBKS' ? [PBKS_JANSEN_HELD_SLOT] : [];
}

export function getHeldSlotCounts(franchise: {
  heldSlots?: FranchiseHeldSlot[];
  heldSquadSlots?: number;
  heldOverseasSlots?: number;
}): {
  heldSlots: FranchiseHeldSlot[];
  heldSquadSlots: number;
  heldOverseasSlots: number;
} {
  const heldSlots = franchise.heldSlots ?? [];
  const heldSquadSlots = franchise.heldSquadSlots ?? heldSlots.length;
  const heldOverseasSlots =
    franchise.heldOverseasSlots ?? heldSlots.filter((s) => s.isOverseas).length;
  return { heldSlots, heldSquadSlots, heldOverseasSlots };
}

export function getEffectiveSquadCounts(
  franchise: Pick<
    FranchiseRoomState,
    'squad' | 'overseasCount' | 'heldSlots' | 'heldSquadSlots' | 'heldOverseasSlots'
  >,
  rules: Pick<AuctionRules, 'maxSquadSize' | 'maxOverseas'>
): {
  playableSquadSize: number;
  playableOverseasCount: number;
  playableIndianCount: number;
  heldSlots: FranchiseHeldSlot[];
  heldSquadSlots: number;
  heldOverseasSlots: number;
  effectiveSquadSize: number;
  effectiveOverseasCount: number;
  openSquadSlots: number;
  openOverseasSlots: number;
} {
  const playableSquadSize = franchise.squad.length;
  const playableOverseasCount = franchise.overseasCount;
  const playableIndianCount = Math.max(0, playableSquadSize - playableOverseasCount);
  const { heldSlots, heldSquadSlots, heldOverseasSlots } = getHeldSlotCounts(franchise);
  const effectiveSquadSize = playableSquadSize + heldSquadSlots;
  const effectiveOverseasCount = playableOverseasCount + heldOverseasSlots;
  const openSquadSlots = Math.max(0, rules.maxSquadSize - effectiveSquadSize);
  const openOverseasSlots = Math.max(0, rules.maxOverseas - effectiveOverseasCount);

  return {
    playableSquadSize,
    playableOverseasCount,
    playableIndianCount,
    heldSlots,
    heldSquadSlots,
    heldOverseasSlots,
    effectiveSquadSize,
    effectiveOverseasCount,
    openSquadSlots,
    openOverseasSlots,
  };
}

export function getHeldSlotShortNote(
  heldSlots?: FranchiseHeldSlot[],
  heldSquadSlots?: number
): string | null {
  if (heldSlots && heldSlots.length > 0) {
    return heldSlots.map((s) => s.shortNote).join('; ');
  }
  if ((heldSquadSlots ?? 0) > 0) {
    return PBKS_JANSEN_HELD_SLOT.shortNote;
  }
  return null;
}
