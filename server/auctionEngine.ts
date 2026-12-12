import crypto from 'crypto';
import type {
  ActiveLot,
  AuctionRules,
  AuctionSetSummary,
  BidEntry,
  CompletedAuctionDetail,
  DataMode,
  FranchiseCode,
  FranchiseRoomState,
  HostRole,
  NextInSetPreview,
  PauseReason,
  Player,
  PlayerRole,
  RejoinableRoomSummary,
  RoomCheckInfo,
  RoomParticipant,
  RoomState,
  RoomStatus,
  SquadPlayerEntry,
} from '../src/shared/types.ts';
import {
  computeMinSquadReserveLakhs,
  computeNextBidLakhs,
  ENABLE_PBKS_JANSEN_HELD_SLOT,
  getEffectiveSquadCounts,
  getHeldSlotsForFranchise,
} from '../src/shared/types.ts';
import {
  getAllFranchises,
  getAllPlayers,
  getAuctionRules,
  saveCompletedAuction,
} from './db.ts';
import { logServerEvent } from './logger.ts';

interface InternalParticipant extends RoomParticipant {
  voluntarilyLeft: boolean;
}

interface InternalRoom {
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
  rules: AuctionRules;
  participants: Map<string, InternalParticipant>;
  franchises: Record<FranchiseCode, FranchiseRoomState>;
  playerPool: Player[];
  currentPoolIndex: number;
  activeLot: ActiveLot | null;
  soldCount: number;
  unsoldCount: number;
  unsoldPlayers: Player[];
  bidHistory: BidEntry[];
  soldPlayerIds: Set<string>;
  completedAuctionId: string | null;
  lastEventMessage: string | null;
  aiValuationSeed: number;
  aiNextCheckAt: number;
  hostDisconnectTimer: NodeJS.Timeout | null;
  allAwayExpiryTimer: NodeJS.Timeout | null;
  completing: boolean;
}

export const DEFAULT_HOST_FAILOVER_TIMEOUT_MS = 60_000;
export const DEFAULT_ROOM_ALL_AWAY_TTL_MS = 30 * 60_000;

function parsePositiveEnvMs(envName: string, fallbackMs: number): number {
  const raw = process.env[envName]?.trim();
  if (!raw) return fallbackMs;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : fallbackMs;
}

type BroadcastFn = (roomCode: string, state: RoomState) => void;

const ROLE_TARGETS: Record<PlayerRole, number> = {
  Batter: 7,
  Bowler: 7,
  'All-rounder': 5,
  'Wicketkeeper-batter': 3,
  'Not Specified': 4,
};

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

function getEffectiveSetKey(p: Player): string {
  if (p.setCode) return p.setCode;
  return p.auctionSet || 'CUSTOM';
}

function getEffectiveSetNumber(p: Player): number {
  return p.setNumber ?? 999;
}

function getEffectiveCategoryName(p: Player): string {
  return p.categoryName || p.auctionSet || 'Custom Pool';
}

export class AuctionEngine {
  private rooms = new Map<string, InternalRoom>();
  private broadcast: BroadcastFn;
  private tickHandle: NodeJS.Timeout;
  private enableHeldSlots: boolean;
  private hostFailoverTimeoutMs: number;
  private allAwayTtlMs: number;

  constructor(
    broadcast: BroadcastFn,
    options?: {
      enableHeldSlots?: boolean;
      hostFailoverTimeoutMs?: number;
      allAwayTtlMs?: number;
    }
  ) {
    this.broadcast = broadcast;
    this.enableHeldSlots = options?.enableHeldSlots ?? ENABLE_PBKS_JANSEN_HELD_SLOT;
    this.hostFailoverTimeoutMs =
      options?.hostFailoverTimeoutMs ??
      parsePositiveEnvMs('HOST_FAILOVER_TIMEOUT_MS', DEFAULT_HOST_FAILOVER_TIMEOUT_MS);
    this.allAwayTtlMs =
      options?.allAwayTtlMs ??
      parsePositiveEnvMs('ROOM_ALL_AWAY_TTL_MS', DEFAULT_ROOM_ALL_AWAY_TTL_MS);
    this.tickHandle = setInterval(() => this.tick(), 250);
  }

  public shutdown() {
    clearInterval(this.tickHandle);
    for (const room of this.rooms.values()) {
      this.clearRoomTimers(room);
    }
  }

  private clearRoomTimers(room: InternalRoom) {
    if (room.hostDisconnectTimer) {
      clearTimeout(room.hostDisconnectTimer);
      room.hostDisconnectTimer = null;
    }
    if (room.allAwayExpiryTimer) {
      clearTimeout(room.allAwayExpiryTimer);
      room.allAwayExpiryTimer = null;
    }
  }

  private async buildInitialFranchises(dataMode: DataMode): Promise<{
    franchises: Record<FranchiseCode, FranchiseRoomState>;
    pool: Player[];
  }> {
    const [dbFranchises, dbPlayers] = await Promise.all([
      getAllFranchises(),
      getAllPlayers(),
    ]);

    const franchises = {} as Record<FranchiseCode, FranchiseRoomState>;
    for (const f of dbFranchises) {
      const activePurse =
        dataMode === 'OFFICIAL'
          ? (f.officialPurseLakhs ?? f.initialPurseLakhs)
          : f.initialPurseLakhs;
      const heldSlots = getHeldSlotsForFranchise(f.code, this.enableHeldSlots);
      franchises[f.code] = {
        code: f.code,
        name: f.name,
        shortName: f.shortName,
        primaryColor: f.primaryColor,
        secondaryColor: f.secondaryColor,
        initialPurseLakhs: activePurse,
        remainingPurseLakhs: activePurse,
        totalSpentLakhs: 0,
        managedBy: 'AI',
        managerGuestId: null,
        managerName: `${f.shortName} AI Desk`,
        squad: [],
        overseasCount: 0,
        heldSlots,
        heldSquadSlots: heldSlots.length,
        heldOverseasSlots: heldSlots.filter((s) => s.isOverseas).length,
      };
    }

    // Track retained names to guarantee no retained player can ever enter the active auction pool
    const retainedNameSet = new Set<string>();

    // Attach active retained players ONLY (never WITHDRAWN like Marco Jansen)
    // NOTE: Never double-deduct retained values from remainingPurseLakhs (configured purse is already post-retention).
    for (const p of dbPlayers) {
      if (p.status === 'RETAINED' && p.retainedFranchise && franchises[p.retainedFranchise]) {
        retainedNameSet.add(p.name.trim().toLowerCase());
        const fState = franchises[p.retainedFranchise];
        fState.squad.push({
          playerId: p.id,
          playerName: p.name,
          role: p.role,
          officialSpecialism: p.officialSpecialism,
          battingStyle: p.battingStyle,
          bowlingStyle: p.bowlingStyle,
          cappedStatus: p.cappedStatus,
          country: p.country,
          isOverseas: p.isOverseas,
          imageUrl: p.imageUrl,
          purchasePriceLakhs:
            p.retainedPriceLakhs !== null && p.retainedPriceLakhs > 0
              ? p.retainedPriceLakhs
              : null,
          acquiredVia: 'RETAINED',
          tradedPlayer: Boolean(p.tradedPlayer),
          battingRating: p.battingRating,
          bowlingRating: p.bowlingRating,
          fieldingRating: p.fieldingRating,
        });
        if (p.isOverseas) {
          fState.overseasCount += 1;
        }
      }
    }

    // Active auction pool: strictly AVAILABLE players (excludes RETAINED, WITHDRAWN, and any name in retained squads)
    // In OFFICIAL mode: strictly official TATA IPL 2027 PDF records (Serial 1..282, Sets 1..39)
    // In CUSTOM_SIMULATOR mode: official PDF records in exact sequence followed by any custom/CSV-imported AVAILABLE players
    const eligible = dbPlayers.filter((p) => {
      if (p.status !== 'AVAILABLE') return false;
      if (retainedNameSet.has(p.name.trim().toLowerCase())) return false;
      if (p.name.trim().toLowerCase() === 'marco jansen') return false;
      if (dataMode === 'OFFICIAL' && p.dataSource !== 'OFFICIAL_PDF') return false;
      return true;
    });

    // Strict official PDF sequence: NEVER sort alphabetically, NEVER mix sets!
    const pool = [...eligible].sort((a, b) => {
      const aSerial = a.serialNumber ?? 999999;
      const bSerial = b.serialNumber ?? 999999;
      if (aSerial !== bSerial) return aSerial - bSerial;
      const aSet = a.setNumber ?? 999999;
      const bSet = b.setNumber ?? 999999;
      if (aSet !== bSet) return aSet - bSet;
      return a.id.localeCompare(b.id);
    });

    return { franchises, pool };
  }

  public async createRoom(params: {
    hostGuestId: string;
    hostUsername: string;
    name?: string;
    mode: 'SOLO' | 'MULTIPLAYER';
    dataMode?: DataMode;
    franchiseCode?: FranchiseCode;
  }): Promise<RoomState> {
    let code = generateRoomCode();
    while (this.rooms.has(code)) {
      code = generateRoomCode();
    }

    const dataMode: DataMode =
      params.dataMode === 'CUSTOM_SIMULATOR' ? 'CUSTOM_SIMULATOR' : 'OFFICIAL';
    const [{ franchises, pool }, rules] = await Promise.all([
      this.buildInitialFranchises(dataMode),
      getAuctionRules(),
    ]);
    const now = new Date().toISOString();

    const room: InternalRoom = {
      code,
      name: (params.name?.trim() || `${params.hostUsername}'s IPL 2027 Room`).slice(0, 48),
      mode: params.mode,
      dataMode,
      allowSkip: true,
      allowLateJoin: false,
      hostRole: 'PLAYER',
      status: 'LOBBY',
      hostGuestId: params.hostGuestId,
      originalHostGuestId: params.hostGuestId,
      pausedBy: null,
      pausedRemainingMs: null,
      allAwayExpiresAt: null,
      createdAt: now,
      rules,
      participants: new Map(),
      franchises,
      playerPool: pool,
      currentPoolIndex: -1,
      activeLot: null,
      soldCount: 0,
      unsoldCount: 0,
      unsoldPlayers: [],
      bidHistory: [],
      soldPlayerIds: new Set(),
      completedAuctionId: null,
      lastEventMessage: `${params.hostUsername} created the auction room (${dataMode === 'OFFICIAL' ? 'Official IPL 2027 Sequence' : 'Custom Simulator Mode'}).`,
      aiValuationSeed: crypto.randomInt(1, 100000),
      aiNextCheckAt: 0,
      hostDisconnectTimer: null,
      allAwayExpiryTimer: null,
      completing: false,
    };

    const hostParticipant: InternalParticipant = {
      guestId: params.hostGuestId,
      username: params.hostUsername,
      franchiseCode: null,
      isHost: true,
      isReady: params.mode === 'SOLO',
      connected: true,
      status: 'ACTIVE',
      awaySince: null,
      voluntarilyLeft: false,
      joinedAt: now,
    };
    room.participants.set(params.hostGuestId, hostParticipant);
    this.rooms.set(code, room);

    if (params.franchiseCode && room.franchises[params.franchiseCode]) {
      this.selectFranchise(code, params.hostGuestId, params.franchiseCode);
    }

    return this.serializeRoom(room);
  }

  public joinRoom(
    rawCode: string,
    guestId: string,
    username: string
  ): { ok: true; room: RoomState; rejoined: boolean } | { ok: false; error: string; statusCode?: number } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room not found or has expired. Check the 6-character room code.', statusCode: 404 };
    }

    const existing = room.participants.get(guestId);
    if (existing) {
      const wasAway = !existing.connected || existing.status === 'AWAY';
      existing.connected = true;
      existing.status = 'ACTIVE';
      existing.awaySince = null;
      existing.voluntarilyLeft = false;
      existing.username = username;

      // Cancel room all-away expiry timer (auction stays paused until host resumes)
      if (room.allAwayExpiryTimer) {
        clearTimeout(room.allAwayExpiryTimer);
        room.allAwayExpiryTimer = null;
        room.allAwayExpiresAt = null;
      }

      if (room.hostGuestId === guestId && room.hostDisconnectTimer) {
        clearTimeout(room.hostDisconnectTimer);
        room.hostDisconnectTimer = null;
      } else if (room.hostGuestId !== guestId) {
        this.checkOverdueHostFailoverOnReturn(room);
      }

      if (wasAway) {
        room.lastEventMessage = existing.franchiseCode
          ? `${username} (${existing.franchiseCode}) rejoined the auction.`
          : `${username} rejoined the room.`;
      } else {
        room.lastEventMessage = `${username} reconnected to the room.`;
      }

      const serialized = this.serializeRoom(room);
      this.broadcast(code, serialized);
      return { ok: true, room: serialized, rejoined: true };
    }

    if (room.status === 'COMPLETED') {
      return { ok: false, error: 'This auction room has already completed.', statusCode: 400 };
    }

    const maxParticipants = room.hostRole === 'CONDUCTOR' ? 11 : 10;
    if (room.participants.size >= maxParticipants) {
      return { ok: false, error: 'Room is full (maximum 10 franchise managers).', statusCode: 400 };
    }

    if (room.status !== 'LOBBY') {
      if (room.mode === 'SOLO' || !room.allowLateJoin) {
        return {
          ok: false,
          error: 'This auction has already started and late joins are disabled by the host.',
          statusCode: 403,
        };
      }
      const openAiTeams = Object.values(room.franchises).filter(
        (f) => f.managedBy === 'AI' && !f.managerGuestId
      );
      if (openAiTeams.length === 0) {
        return {
          ok: false,
          error: 'All 10 franchises are already claimed or reserved in this room.',
          statusCode: 400,
        };
      }
    }

    const participant: InternalParticipant = {
      guestId,
      username,
      franchiseCode: null,
      isHost: false,
      isReady: false,
      connected: true,
      status: 'ACTIVE',
      awaySince: null,
      voluntarilyLeft: false,
      joinedAt: new Date().toISOString(),
    };
    room.participants.set(guestId, participant);
    room.lastEventMessage =
      room.status === 'LOBBY'
        ? `${username} joined the room.`
        : `${username} joined the live auction (select an available AI team to bid).`;

    const serialized = this.serializeRoom(room);
    this.broadcast(code, serialized);
    return { ok: true, room: serialized, rejoined: false };
  }

  public getRoomState(rawCode: string): RoomState | null {
    const room = this.rooms.get(rawCode.trim().toUpperCase());
    return room ? this.serializeRoom(room) : null;
  }

  public isParticipant(rawCode: string, guestId: string): boolean {
    const room = this.rooms.get(rawCode.trim().toUpperCase());
    if (!room) return false;
    return room.participants.has(guestId);
  }

  public getPublicRoomCheck(rawCode: string): RoomCheckInfo {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { exists: false };
    }
    return {
      exists: true,
      code: room.code,
      name: room.name,
      mode: room.mode,
      status: room.status,
      participantCount: room.participants.size,
      allowLateJoin: room.allowLateJoin,
    };
  }

  public findActiveRoomForGuest(
    guestId: string,
    options?: { includeVoluntarilyLeft?: boolean; reconnect?: boolean }
  ): RoomState | null {
    const includeVoluntarilyLeft = options?.includeVoluntarilyLeft ?? false;
    const reconnect = options?.reconnect ?? false;
    let matched: InternalRoom | null = null;
    for (const room of this.rooms.values()) {
      if (room.status === 'COMPLETED') continue;
      const p = room.participants.get(guestId);
      if (!p) continue;
      if (!includeVoluntarilyLeft && p.voluntarilyLeft) continue;
      if (!matched || room.createdAt > matched.createdAt) {
        matched = room;
      }
    }
    if (!matched) return null;
    const participant = matched.participants.get(guestId);
    if (participant && reconnect) {
      participant.connected = true;
      participant.status = 'ACTIVE';
      participant.awaySince = null;
      participant.voluntarilyLeft = false;
      if (matched.allAwayExpiryTimer) {
        clearTimeout(matched.allAwayExpiryTimer);
        matched.allAwayExpiryTimer = null;
        matched.allAwayExpiresAt = null;
      }
      if (matched.hostGuestId === guestId && matched.hostDisconnectTimer) {
        clearTimeout(matched.hostDisconnectTimer);
        matched.hostDisconnectTimer = null;
      } else if (matched.hostGuestId !== guestId) {
        this.checkOverdueHostFailoverOnReturn(matched);
      }
      const serialized = this.serializeRoom(matched);
      this.broadcast(matched.code, serialized);
      return serialized;
    }
    return this.serializeRoom(matched);
  }

  public findRejoinableRoomForGuest(guestId: string): RejoinableRoomSummary | null {
    let matched: InternalRoom | null = null;
    for (const room of this.rooms.values()) {
      if (room.status === 'COMPLETED') continue;
      if (room.participants.has(guestId)) {
        if (!matched || room.createdAt > matched.createdAt) {
          matched = room;
        }
      }
    }
    if (!matched) return null;
    const participant = matched.participants.get(guestId)!;
    return {
      code: matched.code,
      name: matched.name,
      mode: matched.mode,
      status: matched.status,
      franchiseCode: participant.franchiseCode,
    };
  }

  public listActiveRoomsSummary() {
    return Array.from(this.rooms.values()).map((r) => ({
      code: r.code,
      name: r.name,
      mode: r.mode,
      dataMode: r.dataMode,
      status: r.status,
      participantCount: r.participants.size,
      connectedCount: Array.from(r.participants.values()).filter((p) => p.connected).length,
      soldCount: r.soldCount,
      unsoldCount: r.unsoldCount,
      createdAt: r.createdAt,
    }));
  }

  public closeRoomByAdmin(rawCode: string): boolean {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return false;
    this.clearRoomTimers(room);
    this.rooms.delete(code);
    return true;
  }

  private async syncLobbyRoomWithDatabase(room: InternalRoom): Promise<void> {
    if (room.status !== 'LOBBY') return;
    const [{ franchises, pool }, rules] = await Promise.all([
      this.buildInitialFranchises(room.dataMode),
      getAuctionRules(),
    ]);
    if (room.status !== 'LOBBY') return;
    for (const code of Object.keys(franchises) as FranchiseCode[]) {
      const prev = room.franchises[code];
      if (prev && prev.managedBy === 'HUMAN') {
        franchises[code].managedBy = 'HUMAN';
        franchises[code].managerGuestId = prev.managerGuestId;
        franchises[code].managerName = prev.managerName;
      }
    }
    room.franchises = franchises;
    room.playerPool = pool;
    room.rules = rules;
  }

  public async refreshLobbyRoomsPool(): Promise<void> {
    for (const room of Array.from(this.rooms.values())) {
      if (room.status === 'LOBBY') {
        await this.syncLobbyRoomWithDatabase(room);
        if (room.status === 'LOBBY') {
          this.broadcast(room.code, this.serializeRoom(room));
        }
      }
    }
  }

  public selectFranchise(
    rawCode: string,
    guestId: string,
    franchiseCode: FranchiseCode
  ): { ok: true; room: RoomState } | { ok: false; error: string; statusCode?: number } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.', statusCode: 404 };

    const participant = room.participants.get(guestId);
    if (!participant) return { ok: false, error: 'You are not in this room.', statusCode: 403 };

    const target = room.franchises[franchiseCode];
    if (!target) return { ok: false, error: 'Invalid franchise code.', statusCode: 400 };

    if (room.hostGuestId === guestId && room.hostRole === 'CONDUCTOR') {
      return {
        ok: false,
        error:
          room.status === 'LOBBY'
            ? 'Switch to "Play as a team" to select a franchise.'
            : 'Conduct-only host cannot claim a franchise.',
        statusCode: 400,
      };
    }

    if (room.status === 'LOBBY') {
      if (target.managerGuestId && target.managerGuestId !== guestId) {
        return {
          ok: false,
          error: `${target.name} is already managed by ${target.managerName}.`,
          statusCode: 400,
        };
      }

      if (participant.franchiseCode && participant.franchiseCode !== franchiseCode) {
        const prev = room.franchises[participant.franchiseCode];
        if (prev && prev.managerGuestId === guestId) {
          prev.managedBy = 'AI';
          prev.managerGuestId = null;
          prev.managerName = `${prev.shortName} AI Desk`;
        }
      }

      participant.franchiseCode = franchiseCode;
      target.managedBy = 'HUMAN';
      target.managerGuestId = guestId;
      target.managerName = participant.username;
      room.lastEventMessage = `${participant.username} selected ${target.name} (${target.code}).`;

      const serialized = this.serializeRoom(room);
      this.broadcast(code, serialized);
      return { ok: true, room: serialized };
    }

    // Mid-auction late join franchise claim (unowned AI teams only)
    if (room.status === 'LIVE' || room.status === 'PAUSED') {
      if (room.mode !== 'MULTIPLAYER' || !room.allowLateJoin) {
        return {
          ok: false,
          error: 'Franchises are locked once the auction starts.',
          statusCode: 403,
        };
      }
      if (participant.franchiseCode) {
        return {
          ok: false,
          error: `You already manage ${participant.franchiseCode} in this room.`,
          statusCode: 400,
        };
      }
      if (target.managedBy !== 'AI' || target.managerGuestId !== null) {
        return {
          ok: false,
          error: `${target.name} is already owned or reserved by ${target.managerName}.`,
          statusCode: 403,
        };
      }

      participant.franchiseCode = franchiseCode;
      participant.isReady = true;
      target.managedBy = 'HUMAN';
      target.managerGuestId = guestId;
      target.managerName = participant.username;
      room.lastEventMessage = `${participant.username} joined mid-auction and took over ${target.name} (${target.code}).`;

      const serialized = this.serializeRoom(room);
      this.broadcast(code, serialized);
      return { ok: true, room: serialized };
    }

    return { ok: false, error: 'This auction has already completed.', statusCode: 400 };
  }

  public setReady(
    rawCode: string,
    guestId: string,
    isReady: boolean
  ): { ok: true; room: RoomState } | { ok: false; error: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.status !== 'LOBBY') return { ok: false, error: 'Auction already started.' };

    const participant = room.participants.get(guestId);
    if (!participant) return { ok: false, error: 'Not in room.' };

    if (room.hostGuestId === guestId && room.hostRole === 'CONDUCTOR') {
      participant.isReady = true;
      return { ok: true, room: this.serializeRoom(room) };
    }

    if (isReady && !participant.franchiseCode) {
      return { ok: false, error: 'Select a franchise before marking ready.' };
    }

    participant.isReady = isReady;
    room.lastEventMessage = `${participant.username} is ${isReady ? 'ready' : 'not ready'}.`;

    const serialized = this.serializeRoom(room);
    this.broadcast(code, serialized);
    return { ok: true, room: serialized };
  }

  public updateRoomSettings(
    rawCode: string,
    guestId: string,
    settings: {
      allowSkip?: boolean;
      allowLateJoin?: boolean;
      hostRole?: HostRole;
    }
  ): { ok: true; room: RoomState } | { ok: false; error: string; statusCode?: number } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.', statusCode: 404 };
    if (room.hostGuestId !== guestId) {
      return { ok: false, error: 'Only the room host can change room settings.', statusCode: 403 };
    }
    if (room.status !== 'LOBBY') {
      return {
        ok: false,
        error: 'Room settings can only be changed in the lobby before the auction starts.',
        statusCode: 400,
      };
    }

    const changes: string[] = [];

    if (typeof settings.allowSkip === 'boolean' && settings.allowSkip !== room.allowSkip) {
      room.allowSkip = settings.allowSkip;
      changes.push(`${room.allowSkip ? 'enabled' : 'disabled'} Skip`);
    }

    if (typeof settings.allowLateJoin === 'boolean') {
      if (room.mode === 'SOLO' && settings.allowLateJoin) {
        return {
          ok: false,
          error: 'Late joins are only available in multiplayer rooms.',
          statusCode: 400,
        };
      }
      if (settings.allowLateJoin !== room.allowLateJoin) {
        room.allowLateJoin = settings.allowLateJoin;
        changes.push(`${room.allowLateJoin ? 'enabled' : 'disabled'} Late Joins`);
      }
    }

    if (settings.hostRole === 'PLAYER' || settings.hostRole === 'CONDUCTOR') {
      if (room.mode === 'SOLO' && settings.hostRole === 'CONDUCTOR') {
        return {
          ok: false,
          error: 'Conduct-only mode is only available in multiplayer rooms.',
          statusCode: 400,
        };
      }
      if (settings.hostRole !== room.hostRole) {
        room.hostRole = settings.hostRole;
        const host = room.participants.get(guestId);
        if (host) {
          if (room.hostRole === 'CONDUCTOR') {
            if (host.franchiseCode) {
              const prev = room.franchises[host.franchiseCode];
              if (prev && prev.managerGuestId === guestId) {
                prev.managedBy = 'AI';
                prev.managerGuestId = null;
                prev.managerName = `${prev.shortName} AI Desk`;
              }
              host.franchiseCode = null;
            }
            host.isReady = true;
            changes.push('switched to Conduct-only (Auctioneer) mode');
          } else {
            host.isReady = Boolean(host.franchiseCode);
            changes.push('switched to Play as a team mode');
          }
        }
      }
    }

    if (changes.length > 0) {
      room.lastEventMessage = `Host ${changes.join(', ')}.`;
    }

    const serialized = this.serializeRoom(room);
    this.broadcast(code, serialized);
    return { ok: true, room: serialized };
  }

  public setAllowSkip(
    rawCode: string,
    guestId: string,
    allowSkip: boolean
  ): { ok: true; room: RoomState } | { ok: false; error: string } {
    return this.updateRoomSettings(rawCode, guestId, { allowSkip });
  }

  public async startAuction(
    rawCode: string,
    guestId: string
  ): Promise<{ ok: true; room: RoomState } | { ok: false; error: string }> {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.hostGuestId !== guestId) {
      return { ok: false, error: 'Only the room host can start the auction.' };
    }
    if (room.status !== 'LOBBY') {
      return { ok: false, error: 'Auction has already started.' };
    }

    const host = room.participants.get(guestId);
    if (!host) {
      return { ok: false, error: 'Host participant not found.' };
    }

    if (room.hostRole === 'CONDUCTOR') {
      const teamParticipants = Array.from(room.participants.values()).filter(
        (p) => p.guestId !== room.hostGuestId && p.connected && p.franchiseCode !== null
      );
      if (teamParticipants.length === 0) {
        return {
          ok: false,
          error:
            'At least 1 human participant must select a franchise before starting in Conduct-only mode.',
        };
      }
      const unready = Array.from(room.participants.values()).filter(
        (p) => p.guestId !== room.hostGuestId && p.connected && (!p.franchiseCode || !p.isReady)
      );
      if (unready.length > 0) {
        return {
          ok: false,
          error: `Waiting for ${unready.map((u) => u.username).join(', ')} to select a franchise and mark Ready.`,
        };
      }
    } else {
      if (!host.franchiseCode) {
        return { ok: false, error: 'Please select your franchise before starting.' };
      }

      if (room.mode === 'MULTIPLAYER' && room.participants.size > 1) {
        const unready = Array.from(room.participants.values()).filter(
          (p) => p.connected && (!p.franchiseCode || !p.isReady)
        );
        if (unready.length > 0) {
          return {
            ok: false,
            error: `Waiting for ${unready.map((u) => u.username).join(', ')} to select a franchise and mark Ready.`,
          };
        }
      }
    }

    await this.syncLobbyRoomWithDatabase(room);

    if (room.status !== 'LOBBY') {
      return { ok: false, error: 'Auction has already started.' };
    }

    if (room.playerPool.length === 0) {
      return { ok: false, error: 'No available players in the auction pool.' };
    }

    room.status = 'LIVE';
    room.pausedBy = null;
    room.pausedRemainingMs = null;
    room.lastEventMessage =
      'TATA IPL 2027 Auction is now LIVE — following official Set 1 (BA1) to Set 39 (UAL9) sequence.';
    const opened = this.openNextAvailableLotSync(room);
    if (!opened) {
      room.status = 'LOBBY';
      return { ok: false, error: 'No available players in the auction pool.' };
    }

    const serialized = this.serializeRoom(room);
    this.broadcast(code, serialized);
    return { ok: true, room: serialized };
  }

  public togglePause(
    rawCode: string,
    guestId: string
  ): { ok: true; room: RoomState } | { ok: false; error: string; statusCode?: number } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.', statusCode: 404 };
    if (room.hostGuestId !== guestId) {
      return { ok: false, error: 'Only the room host can pause or resume.', statusCode: 403 };
    }
    if (room.completing) {
      return { ok: false, error: 'Auction completion is in progress.', statusCode: 400 };
    }
    if (!room.activeLot) return { ok: false, error: 'No active lot.', statusCode: 400 };

    const now = Date.now();
    if (room.status === 'LIVE') {
      room.status = 'PAUSED';
      room.pausedBy = 'HOST';
      room.pausedRemainingMs = Math.max(
        100,
        room.activeLot.phase === 'BIDDING'
          ? room.activeLot.countdownEndsAt - now
          : room.activeLot.phaseEndsAt - now
      );
      room.lastEventMessage = 'Auction paused by host.';
    } else if (room.status === 'PAUSED') {
      room.status = 'LIVE';
      const remaining = room.pausedRemainingMs ?? room.rules.countdownSeconds * 1000;
      if (room.activeLot.phase === 'BIDDING') {
        room.activeLot.countdownEndsAt = now + remaining;
      } else {
        room.activeLot.phaseEndsAt = now + remaining;
      }
      room.pausedRemainingMs = null;
      room.pausedBy = null;
      room.aiNextCheckAt = now + 900;
      room.lastEventMessage = 'Auction resumed by host.';
    } else {
      return { ok: false, error: 'Auction is not active.', statusCode: 400 };
    }

    const serialized = this.serializeRoom(room);
    this.broadcast(code, serialized);
    return { ok: true, room: serialized };
  }

  public transferHost(
    rawCode: string,
    requesterGuestId: string,
    targetGuestId: string
  ): { ok: true; room: RoomState } | { ok: false; error: string; statusCode?: number } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.', statusCode: 404 };
    if (room.hostGuestId !== requesterGuestId) {
      return { ok: false, error: 'Only the current host can transfer host controls.', statusCode: 403 };
    }
    if (requesterGuestId === targetGuestId) {
      return { ok: false, error: 'You are already the host.', statusCode: 400 };
    }

    const requester = room.participants.get(requesterGuestId);
    const target = room.participants.get(targetGuestId);
    if (!target) {
      return { ok: false, error: 'Target participant is not in this room.', statusCode: 404 };
    }
    if (!target.connected || target.status === 'AWAY') {
      return { ok: false, error: 'Can only transfer host controls to an active player.', statusCode: 400 };
    }

    if (room.hostDisconnectTimer) {
      clearTimeout(room.hostDisconnectTimer);
      room.hostDisconnectTimer = null;
    }

    if (requester) requester.isHost = false;
    target.isHost = true;
    room.hostGuestId = target.guestId;
    room.hostRole = target.franchiseCode ? 'PLAYER' : 'CONDUCTOR';
    room.lastEventMessage = `${requester?.username ?? 'Host'} handed host controls to ${target.username}.`;

    const serialized = this.serializeRoom(room);
    this.broadcast(code, serialized);
    return { ok: true, room: serialized };
  }

  // PART 5: Host Next Player navigation (SOLO ONLY — blocked for all multiplayer hosts)
  public async navigateNextPlayer(
    rawCode: string,
    guestId: string
  ): Promise<{ ok: true; room: RoomState } | { ok: false; error: string; statusCode?: number }> {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.', statusCode: 404 };
    if (room.hostGuestId !== guestId) {
      return { ok: false, error: 'Only the room host can navigate lots.', statusCode: 403 };
    }
    if (room.mode === 'MULTIPLAYER') {
      return {
        ok: false,
        error: 'Next lot navigation is disabled in multiplayer rooms.',
        statusCode: 403,
      };
    }
    if (room.completing) {
      return { ok: false, error: 'Auction completion is already in progress.', statusCode: 400 };
    }
    if ((room.status !== 'LIVE' && room.status !== 'PAUSED') || !room.activeLot) {
      return { ok: false, error: 'No active lot to advance from.', statusCode: 400 };
    }

    const lot = room.activeLot;
    const now = Date.now();

    if (lot.phase === 'BIDDING' || lot.phase === 'AI_RESOLVING') {
      if (lot.highestBidderCode) {
        // Settle the active winning bid cleanly before moving on
        this.settleLot(room, now, false);
      } else {
        // No bid placed — record as unsold (avoiding duplicate entries)
        if (!room.unsoldPlayers.some((u) => u.id === lot.player.id)) {
          room.unsoldPlayers.push(lot.player);
          room.unsoldCount = room.unsoldPlayers.length;
        }
      }
    }

    const openedNext = this.openNextAvailableLotSync(room);
    if (!openedNext) {
      const completed = await this.completeRoom(
        room,
        'All players in the IPL 2027 auction sequence have been completed!'
      );
      if (!completed.ok) {
        return { ok: false, error: completed.error, statusCode: 500 };
      }
    }

    const serialized = this.serializeRoom(room);
    this.broadcast(code, serialized);
    return { ok: true, room: serialized };
  }

  // PART 5: Host Previous Player navigation (SOLO ONLY — blocked for all multiplayer hosts)
  public navigatePreviousPlayer(
    rawCode: string,
    guestId: string
  ): { ok: true; room: RoomState } | { ok: false; error: string; statusCode?: number } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.', statusCode: 404 };
    if (room.hostGuestId !== guestId) {
      return { ok: false, error: 'Only the room host can navigate lots.', statusCode: 403 };
    }
    if (room.mode === 'MULTIPLAYER') {
      return {
        ok: false,
        error: 'Previous lot navigation is disabled in multiplayer rooms.',
        statusCode: 403,
      };
    }
    if (room.completing) {
      return { ok: false, error: 'Auction completion is in progress.', statusCode: 400 };
    }
    if ((room.status !== 'LIVE' && room.status !== 'PAUSED') || !room.activeLot) {
      return { ok: false, error: 'Auction is not active.', statusCode: 400 };
    }
    if (room.activeLot.phase === 'BIDDING' && room.activeLot.highestBidderCode) {
      return {
        ok: false,
        error: 'Cannot step backward while an active bid is live on the current player.',
        statusCode: 400,
      };
    }

    // Find the nearest earlier index in the pool that was NOT already sold
    let targetIdx = -1;
    for (let i = room.currentPoolIndex - 1; i >= 0; i--) {
      const candidate = room.playerPool[i];
      if (!room.soldPlayerIds.has(candidate.id) && candidate.status === 'AVAILABLE') {
        targetIdx = i;
        break;
      }
    }

    if (targetIdx === -1) {
      return {
        ok: false,
        error: 'No earlier unsold player available to revisit (already-sold players are locked).',
        statusCode: 400,
      };
    }

    const targetPlayer = room.playerPool[targetIdx];
    // Remove targetPlayer from unsoldPlayers since it is being placed back on the block
    const unsoldIdx = room.unsoldPlayers.findIndex((u) => u.id === targetPlayer.id);
    if (unsoldIdx !== -1) {
      room.unsoldPlayers.splice(unsoldIdx, 1);
      room.unsoldCount = room.unsoldPlayers.length;
    }

    room.currentPoolIndex = targetIdx;
    this.openLotAtIndex(room, targetIdx, `Host returned to Sr. #${targetPlayer.serialNumber ?? targetIdx + 1} ${targetPlayer.name} (${getEffectiveSetKey(targetPlayer)}).`);

    const serialized = this.serializeRoom(room);
    this.broadcast(code, serialized);
    return { ok: true, room: serialized };
  }

  public async finishAuctionEarly(
    rawCode: string,
    guestId: string
  ): Promise<{ ok: true; room: RoomState } | { ok: false; error: string; statusCode?: number }> {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.hostGuestId !== guestId) {
      return { ok: false, error: 'Only the host can conclude and save the auction.' };
    }
    if (room.completing) {
      return { ok: false, error: 'Auction completion is already in progress.' };
    }
    if (room.status !== 'LIVE' && room.status !== 'PAUSED') {
      return { ok: false, error: 'Auction is not active.' };
    }

    // Build remaining unsold list non-destructively so live room state stays intact if persistence fails
    const finalUnsoldPlayers = [...room.unsoldPlayers];
    for (let i = Math.max(0, room.currentPoolIndex); i < room.playerPool.length; i++) {
      const p = room.playerPool[i];
      if (!room.soldPlayerIds.has(p.id) && !finalUnsoldPlayers.some((u) => u.id === p.id)) {
        finalUnsoldPlayers.push(p);
      }
    }

    const completed = await this.completeRoom(
      room,
      'Auction concluded by host and results saved.',
      finalUnsoldPlayers
    );
    if (!completed.ok) {
      return { ok: false, error: completed.error, statusCode: 500 };
    }

    const serialized = this.serializeRoom(room);
    this.broadcast(code, serialized);
    return { ok: true, room: serialized };
  }

  public placeHumanBid(
    rawCode: string,
    guestId: string,
    customAmountLakhs?: number
  ): { ok: true; room: RoomState } | { ok: false; error: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.' };

    const participant = room.participants.get(guestId);
    if (!participant || !participant.franchiseCode) {
      return {
        ok: false,
        error:
          room.hostGuestId === guestId && room.hostRole === 'CONDUCTOR'
            ? 'Conduct-only host cannot place bids.'
            : 'You do not manage a franchise in this room.',
      };
    }

    return this.executeAtomicBid(
      room,
      participant.franchiseCode,
      participant.username,
      false,
      customAmountLakhs
    );
  }

  public skipActiveLot(
    rawCode: string,
    guestId: string,
    expectedPlayerId?: string,
    expectedLotNumber?: number
  ): { ok: true; room: RoomState } | { ok: false; error: string; ignored?: boolean } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (!room.allowSkip) {
      return { ok: false, error: 'Skip is disabled by the room host.' };
    }
    if (room.status === 'PAUSED') {
      return { ok: false, error: 'Auction is paused.' };
    }
    if (room.status !== 'LIVE' || !room.activeLot || room.completing) {
      return { ok: false, error: 'Auction is not currently accepting skips.' };
    }

    const participant = room.participants.get(guestId);
    if (!participant || !participant.franchiseCode) {
      return {
        ok: false,
        error:
          room.hostGuestId === guestId && room.hostRole === 'CONDUCTOR'
            ? 'Conduct-only host cannot skip lots.'
            : 'You do not manage a franchise in this room.',
      };
    }

    const lot = room.activeLot;
    if (
      (expectedPlayerId && expectedPlayerId !== lot.player.id) ||
      (expectedLotNumber !== undefined && expectedLotNumber !== lot.lotNumber)
    ) {
      return { ok: false, ignored: true, error: 'Skipped lot is no longer active.' };
    }

    if (lot.phase !== 'BIDDING') {
      return { ok: false, ignored: true, error: 'Bidding has already closed for this player.' };
    }

    const franchiseCode = participant.franchiseCode;
    const franchise = room.franchises[franchiseCode];
    if (!franchise) return { ok: false, error: 'Franchise not found.' };

    if (lot.highestBidderCode === franchiseCode) {
      return {
        ok: false,
        error: 'You currently hold the highest bid and cannot skip this lot.',
      };
    }

    // Idempotent if already skipped on this lot
    if (lot.skippedFranchiseCodes.includes(franchiseCode)) {
      return { ok: true, room: this.serializeRoom(room) };
    }

    const now = Date.now();
    lot.skippedFranchiseCodes.push(franchiseCode);

    const skipEntry: BidEntry = {
      id: `skip_${crypto.randomUUID().slice(0, 10)}`,
      playerId: lot.player.id,
      playerName: lot.player.name,
      franchiseCode,
      franchiseName: franchise.name,
      amountLakhs: 0,
      placedBy: participant.username,
      isAi: false,
      entryType: 'SKIP',
      timestamp: new Date(now).toISOString(),
    };
    room.bidHistory.unshift(skipEntry);
    room.lastEventMessage = `${franchise.code} skipped ${lot.player.name}.`;

    const handled = this.checkAndHandleSkipResolution(room, now);
    const serialized = this.serializeRoom(room);
    if (!handled) {
      this.broadcast(code, serialized);
    }
    return { ok: true, room: serialized };
  }

  private executeAtomicBid(
    room: InternalRoom,
    franchiseCode: FranchiseCode,
    placedBy: string,
    isAi: boolean,
    requestedAmountLakhs?: number
  ): { ok: true; room: RoomState } | { ok: false; error: string } {
    if (room.status === 'PAUSED') {
      return { ok: false, error: 'Auction is paused.' };
    }
    if (room.status !== 'LIVE' || !room.activeLot || room.completing) {
      return { ok: false, error: 'Auction is not currently accepting bids.' };
    }

    const lot = room.activeLot;
    if (lot.phase !== 'BIDDING') {
      return { ok: false, error: 'Bidding has closed for this player.' };
    }

    const now = Date.now();
    if (now >= lot.countdownEndsAt) {
      return { ok: false, error: 'Countdown expired before bid arrived.' };
    }

    const player = lot.player;
    if (player.status !== 'AVAILABLE' || room.soldPlayerIds.has(player.id)) {
      return { ok: false, error: 'Player is unavailable for bidding.' };
    }

    const franchise = room.franchises[franchiseCode];
    if (!franchise) return { ok: false, error: 'Franchise not found.' };

    if (!isAi && lot.skippedFranchiseCodes.includes(franchiseCode)) {
      return { ok: false, error: 'You skipped this player and cannot bid on this lot.' };
    }

    if (lot.highestBidderCode === franchiseCode) {
      return { ok: false, error: 'Your franchise already holds the highest bid.' };
    }

    const slotCounts = getEffectiveSquadCounts(franchise, room.rules);

    if (slotCounts.effectiveSquadSize >= room.rules.maxSquadSize) {
      return {
        ok: false,
        error: `Maximum squad size (${room.rules.maxSquadSize}) reached for ${franchise.code}.`,
      };
    }

    if (player.isOverseas && slotCounts.effectiveOverseasCount >= room.rules.maxOverseas) {
      return {
        ok: false,
        error: `Maximum overseas limit (${room.rules.maxOverseas}) reached for ${franchise.code}.`,
      };
    }

    const hasBid = lot.highestBidderCode !== null;
    const minValidBid = computeNextBidLakhs(
      lot.currentBidLakhs,
      player.basePriceLakhs,
      hasBid,
      room.rules
    );
    const amountLakhs =
      requestedAmountLakhs !== undefined
        ? Math.round(requestedAmountLakhs)
        : minValidBid;

    if (!hasBid && amountLakhs < player.basePriceLakhs) {
      return {
        ok: false,
        error: `Opening bid must be at least the base price (₹${player.basePriceLakhs} L).`,
      };
    }

    if (hasBid && amountLakhs < minValidBid) {
      return {
        ok: false,
        error: `Outbid — next valid bid is at least ₹${(minValidBid / 100).toFixed(2)} Cr.`,
      };
    }

    if (amountLakhs > franchise.remainingPurseLakhs) {
      return {
        ok: false,
        error: `Insufficient purse for ${franchise.code}. Available: ₹${(franchise.remainingPurseLakhs / 100).toFixed(2)} Cr.`,
      };
    }

    const { remainingMinSlotsAfterBuy, reserveLakhs } = computeMinSquadReserveLakhs(
      slotCounts.effectiveSquadSize,
      room.rules.minSquadSize
    );
    const maxSpendableLakhs = Math.max(0, franchise.remainingPurseLakhs - reserveLakhs);
    if (amountLakhs > maxSpendableLakhs) {
      return {
        ok: false,
        error: `Minimum squad reserve required for ${franchise.code}: must keep ₹${(reserveLakhs / 100).toFixed(2)} Cr for ${remainingMinSlotsAfterBuy} remaining mandatory slot${remainingMinSlotsAfterBuy === 1 ? '' : 's'} (max bid: ₹${(maxSpendableLakhs / 100).toFixed(2)} Cr).`,
      };
    }

    lot.currentBidLakhs = amountLakhs;
    lot.highestBidderCode = franchiseCode;
    lot.highestBidderName = franchise.name;
    lot.countdownEndsAt = now + room.rules.countdownSeconds * 1000;
    lot.nextValidBidLakhs = computeNextBidLakhs(amountLakhs, player.basePriceLakhs, true, room.rules);

    const entry: BidEntry = {
      id: `bid_${crypto.randomUUID().slice(0, 10)}`,
      playerId: player.id,
      playerName: player.name,
      franchiseCode,
      franchiseName: franchise.name,
      amountLakhs,
      placedBy,
      isAi,
      entryType: 'BID',
      timestamp: new Date(now).toISOString(),
    };

    lot.bidsOnLot.unshift(entry);
    room.bidHistory.unshift(entry);
    room.lastEventMessage = `${franchise.code} bid ₹${(amountLakhs / 100).toFixed(2)} Cr for ${player.name}.`;

    room.aiNextCheckAt = now + Math.max(700, room.rules.aiDecisionSpeedMs + crypto.randomInt(-300, 650));

    const serialized = this.serializeRoom(room);
    this.broadcast(room.code, serialized);

    // When Allow Skip is ON and a human just became the leader with zero remaining eligible human challengers,
    // immediately ask AI if it wants to counter-bid (1 counter-bid + normal 10s countdown) or settle immediately.
    if (!isAi && room.allowSkip) {
      this.checkAndHandleSkipResolution(room, now);
    }

    return { ok: true, room: this.serializeRoom(room) };
  }

  private scheduleHostFailoverTimer(room: InternalRoom, delayMs?: number) {
    if (room.hostDisconnectTimer) return;
    const waitMs = Math.max(50, delayMs ?? this.hostFailoverTimeoutMs);
    room.hostDisconnectTimer = setTimeout(() => {
      room.hostDisconnectTimer = null;
      this.reassignHostIfNeeded(room);
    }, waitMs);
  }

  private checkOverdueHostFailoverOnReturn(room: InternalRoom) {
    const currentHost = room.participants.get(room.hostGuestId);
    if (!currentHost || currentHost.connected) return;
    const now = Date.now();
    const awayElapsed = currentHost.awaySince ? now - currentHost.awaySince : 0;
    if (awayElapsed >= this.hostFailoverTimeoutMs) {
      if (room.hostDisconnectTimer) {
        clearTimeout(room.hostDisconnectTimer);
        room.hostDisconnectTimer = null;
      }
      this.reassignHostIfNeeded(room);
    } else if (!room.hostDisconnectTimer) {
      this.scheduleHostFailoverTimer(room, this.hostFailoverTimeoutMs - awayElapsed);
    }
  }

  private scheduleAllAwayExpiry(room: InternalRoom, now: number) {
    if (room.allAwayExpiryTimer) return;
    room.allAwayExpiresAt = now + this.allAwayTtlMs;
    const roomCode = room.code;
    room.allAwayExpiryTimer = setTimeout(() => {
      room.allAwayExpiryTimer = null;
      const current = this.rooms.get(roomCode);
      if (!current || current.status === 'COMPLETED') return;
      const activeHumans = Array.from(current.participants.values()).filter((p) => p.connected);
      if (activeHumans.length > 0) {
        current.allAwayExpiresAt = null;
        return;
      }
      this.clearRoomTimers(current);
      this.rooms.delete(roomCode);
      logServerEvent('INFO', 'room_expired_all_away', {
        details: `room=${roomCode}`,
      });
    }, this.allAwayTtlMs);
  }

  private markParticipantAway(
    room: InternalRoom,
    participant: InternalParticipant,
    reason: 'LEFT' | 'DISCONNECTED'
  ) {
    const now = Date.now();
    participant.connected = false;
    participant.status = 'AWAY';
    if (participant.awaySince === null) {
      participant.awaySince = now;
    }
    if (reason === 'LEFT') {
      participant.voluntarilyLeft = true;
    }

    const activeHumans = Array.from(room.participants.values()).filter((p) => p.connected);

    // If ALL humans are now away during an active/paused auction: auto-pause + start 30-min expiry timer
    if (
      activeHumans.length === 0 &&
      (room.status === 'LIVE' || room.status === 'PAUSED') &&
      !room.completing
    ) {
      if (room.status === 'LIVE' && room.activeLot) {
        room.status = 'PAUSED';
        room.pausedBy = 'ALL_AWAY';
        room.pausedRemainingMs = Math.max(
          100,
          room.activeLot.phase === 'BIDDING'
            ? room.activeLot.countdownEndsAt - now
            : room.activeLot.phaseEndsAt - now
        );
      }
      this.scheduleAllAwayExpiry(room, now);
      if (room.hostGuestId === participant.guestId) {
        this.scheduleHostFailoverTimer(room);
      }
      const ttlMinutes = Math.max(1, Math.round(this.allAwayTtlMs / 60_000));
      room.lastEventMessage = `All players are away — auction auto-paused (room stays open for ${ttlMinutes} min).`;
      this.broadcast(room.code, this.serializeRoom(room));
      return;
    }

    // At least one human remains active:
    // Record away participant's franchise as skipped on the current BIDDING lot UNLESS they hold the highest bid.
    if (
      room.status === 'LIVE' &&
      room.activeLot &&
      room.activeLot.phase === 'BIDDING' &&
      participant.franchiseCode &&
      room.activeLot.highestBidderCode !== participant.franchiseCode &&
      !room.activeLot.skippedFranchiseCodes.includes(participant.franchiseCode)
    ) {
      room.activeLot.skippedFranchiseCodes.push(participant.franchiseCode);
    }

    if (room.hostGuestId === participant.guestId) {
      this.scheduleHostFailoverTimer(room);
    }

    room.lastEventMessage =
      reason === 'LEFT'
        ? participant.franchiseCode
          ? `${participant.username} (${participant.franchiseCode}) stepped away — team reserved.`
          : `${participant.username} stepped away.`
        : participant.franchiseCode
          ? `${participant.username} (${participant.franchiseCode}) disconnected — team reserved.`
          : `${participant.username} disconnected.`;

    let handledSkip = false;
    if (room.allowSkip && room.status === 'LIVE') {
      handledSkip = this.checkAndHandleSkipResolution(room, now);
    }

    if (!handledSkip) {
      this.broadcast(room.code, this.serializeRoom(room));
    }
  }

  public handleGuestConnectionChange(rawCode: string, guestId: string, connected: boolean) {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return;

    const participant = room.participants.get(guestId);
    if (!participant) return;

    if (connected) {
      const wasAway = !participant.connected || participant.status === 'AWAY';
      participant.connected = true;
      participant.status = 'ACTIVE';
      participant.awaySince = null;
      participant.voluntarilyLeft = false;

      if (room.allAwayExpiryTimer) {
        clearTimeout(room.allAwayExpiryTimer);
        room.allAwayExpiryTimer = null;
        room.allAwayExpiresAt = null;
      }

      if (room.hostGuestId === guestId && room.hostDisconnectTimer) {
        clearTimeout(room.hostDisconnectTimer);
        room.hostDisconnectTimer = null;
      } else if (room.hostGuestId !== guestId) {
        this.checkOverdueHostFailoverOnReturn(room);
      }

      if (wasAway) {
        room.lastEventMessage = participant.franchiseCode
          ? `${participant.username} (${participant.franchiseCode}) reconnected.`
          : `${participant.username} reconnected.`;
        this.broadcast(code, this.serializeRoom(room));
      }
      return;
    }

    // Disconnected: if already marked AWAY (e.g. just clicked Leave), avoid duplicate event/overwrite
    if (participant.status === 'AWAY' && !participant.connected) {
      return;
    }

    if (room.status === 'LIVE' || room.status === 'PAUSED') {
      this.markParticipantAway(room, participant, 'DISCONNECTED');
      return;
    }

    // In LOBBY or COMPLETED
    participant.connected = false;
    participant.status = 'AWAY';
    participant.awaySince = Date.now();
    if (room.status === 'LOBBY') {
      room.lastEventMessage = `${participant.username} disconnected.`;
      if (room.hostGuestId === guestId) {
        this.scheduleHostFailoverTimer(room);
      }
      this.broadcast(code, this.serializeRoom(room));
    }
  }

  public leaveRoom(
    rawCode: string,
    guestId: string
  ): { ok: true; reserved: boolean; roomCode: string } | { ok: false; error: string } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.' };

    const participant = room.participants.get(guestId);
    if (!participant) return { ok: false, error: 'You are not in this room.' };

    // During a LIVE or PAUSED auction, leaving reserves the player's team & marks them Away so they can rejoin
    if (room.status === 'LIVE' || room.status === 'PAUSED') {
      this.markParticipantAway(room, participant, 'LEFT');
      return { ok: true, reserved: true, roomCode: room.code };
    }

    // In COMPLETED room, just mark disconnected/left so they can return to Home
    if (room.status === 'COMPLETED') {
      participant.connected = false;
      participant.status = 'AWAY';
      participant.voluntarilyLeft = true;
      return { ok: true, reserved: false, roomCode: room.code };
    }

    // In LOBBY: remove participant and free their franchise immediately
    if (participant.franchiseCode) {
      const f = room.franchises[participant.franchiseCode];
      if (f && f.managerGuestId === guestId) {
        f.managedBy = 'AI';
        f.managerGuestId = null;
        f.managerName = `${f.shortName} AI Desk`;
      }
    }

    room.participants.delete(guestId);
    room.lastEventMessage = `${participant.username} left the lobby.`;

    if (room.participants.size === 0) {
      this.clearRoomTimers(room);
      this.rooms.delete(code);
      return { ok: true, reserved: false, roomCode: code };
    }

    if (room.hostGuestId === guestId) {
      if (room.hostDisconnectTimer) {
        clearTimeout(room.hostDisconnectTimer);
        room.hostDisconnectTimer = null;
      }
      this.reassignHostIfNeeded(
        room,
        `${participant.username} left the lobby — host controls transferred.`
      );
    } else {
      this.broadcast(code, this.serializeRoom(room));
    }

    return { ok: true, reserved: false, roomCode: code };
  }

  private reassignHostIfNeeded(room: InternalRoom, customMessage?: string) {
    const currentHost = room.participants.get(room.hostGuestId);
    if (currentHost && currentHost.connected) return;

    const candidates = Array.from(room.participants.values()).filter(
      (p) => p.connected && p.guestId !== room.hostGuestId
    );
    if (candidates.length === 0) return;

    candidates.sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
    const nextHost = candidates[0];
    if (currentHost) currentHost.isHost = false;
    nextHost.isHost = true;
    room.hostGuestId = nextHost.guestId;
    room.hostRole = nextHost.franchiseCode ? 'PLAYER' : 'CONDUCTOR';
    const secs = Math.round(this.hostFailoverTimeoutMs / 1000);
    room.lastEventMessage =
      customMessage ||
      `Host was away for ${secs}s — ${nextHost.username} is now the room host.`;
    this.broadcast(room.code, this.serializeRoom(room));
  }

  private buildLotForIndex(room: InternalRoom, idx: number, now: number): ActiveLot {
    const player = room.playerPool[idx];
    const currentSetCode = getEffectiveSetKey(player);
    const currentSetNumber = player.setNumber ?? null;
    const currentCategoryName = getEffectiveCategoryName(player);

    // Compute exact 1-based index and total inside this official set
    let currentSetIndex = 0;
    let currentSetTotal = 0;
    let nextPlayerInSet: NextInSetPreview | null = null;

    for (let i = 0; i < room.playerPool.length; i++) {
      const p = room.playerPool[i];
      if (getEffectiveSetKey(p) === currentSetCode) {
        currentSetTotal += 1;
        if (i <= idx) {
          currentSetIndex += 1;
        } else if (!nextPlayerInSet && !room.soldPlayerIds.has(p.id) && p.status === 'AVAILABLE') {
          nextPlayerInSet = {
            id: p.id,
            serialNumber: p.serialNumber ?? null,
            name: p.name,
            role: p.role,
            country: p.country,
            isOverseas: p.isOverseas,
            basePriceLakhs: p.basePriceLakhs,
            setCode: p.setCode ?? p.auctionSet,
          };
        }
      }
    }

    // Any human team manager currently AWAY when a lot opens is counted as skipped for this lot
    const initialSkipped: FranchiseCode[] = [];
    for (const p of room.participants.values()) {
      if (p.franchiseCode && (!p.connected || p.status === 'AWAY')) {
        if (!initialSkipped.includes(p.franchiseCode)) {
          initialSkipped.push(p.franchiseCode);
        }
      }
    }

    return {
      player,
      lotNumber: idx + 1,
      totalLots: room.playerPool.length,
      currentSetNumber,
      currentSetCode,
      currentCategoryName,
      currentSetIndex,
      currentSetTotal,
      nextPlayerInSet,
      currentBidLakhs: 0,
      highestBidderCode: null,
      highestBidderName: null,
      phase: 'BIDDING',
      countdownEndsAt: now + room.rules.countdownSeconds * 1000,
      phaseEndsAt: 0,
      bidsOnLot: [],
      nextValidBidLakhs: player.basePriceLakhs,
      skippedFranchiseCodes: initialSkipped,
      fastResolved: false,
    };
  }

  private openLotAtIndex(room: InternalRoom, idx: number, customMessage?: string) {
    const prevSetCode = room.activeLot?.currentSetCode;
    const now = Date.now();
    const lot = this.buildLotForIndex(room, idx, now);
    room.activeLot = lot;
    if (room.status === 'PAUSED') {
      room.pausedRemainingMs = room.rules.countdownSeconds * 1000;
    }
    room.aiNextCheckAt = now + Math.max(900, room.rules.aiDecisionSpeedMs);

    const player = lot.player;
    const setTransition =
      prevSetCode && prevSetCode !== lot.currentSetCode
        ? `Advancing to Set ${lot.currentSetNumber ?? ''} (${lot.currentSetCode} · ${lot.currentCategoryName}) — `
        : '';
    room.lastEventMessage =
      customMessage ||
      `${setTransition}Sr. #${player.serialNumber ?? idx + 1}: ${player.name} (${lot.currentSetCode}, Base ₹${player.basePriceLakhs} L / ₹${(player.basePriceLakhs / 100).toFixed(2)} Cr).`;
  }

  // Synchronously advances to the next available lot; returns false when the pool is exhausted (zero DB queries).
  private openNextAvailableLotSync(room: InternalRoom): boolean {
    let nextIdx = room.currentPoolIndex + 1;
    while (
      nextIdx < room.playerPool.length &&
      (room.playerPool[nextIdx].status !== 'AVAILABLE' ||
        room.soldPlayerIds.has(room.playerPool[nextIdx].id))
    ) {
      nextIdx += 1;
    }

    if (nextIdx >= room.playerPool.length) {
      return false;
    }

    room.currentPoolIndex = nextIdx;
    // If this player was previously in unsoldPlayers (e.g. from host stepping back), remove before opening
    const upcoming = room.playerPool[nextIdx];
    const existingUnsoldIdx = room.unsoldPlayers.findIndex((u) => u.id === upcoming.id);
    if (existingUnsoldIdx !== -1) {
      room.unsoldPlayers.splice(existingUnsoldIdx, 1);
      room.unsoldCount = room.unsoldPlayers.length;
    }

    this.openLotAtIndex(room, nextIdx);
    return true;
  }

  private async completeRoom(
    room: InternalRoom,
    message: string,
    overrideUnsoldPlayers?: Player[]
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    if (room.status === 'COMPLETED') {
      return { ok: true };
    }
    if (room.completing) {
      return { ok: false, error: 'Auction completion is already in progress.' };
    }

    room.completing = true;
    const auctionId = `auc_${Date.now()}_${room.code.toLowerCase()}`;
    const finalUnsoldPlayers = overrideUnsoldPlayers ?? room.unsoldPlayers;

    let totalSpendLakhs = 0;
    let topBuyPlayerName: string | null = null;
    let topBuyFranchise: FranchiseCode | null = null;
    let topBuyPriceLakhs = 0;

    for (const f of Object.values(room.franchises)) {
      totalSpendLakhs += f.totalSpentLakhs;
      for (const s of f.squad) {
        const price = s.purchasePriceLakhs ?? 0;
        if (s.acquiredVia === 'AUCTION' && price > topBuyPriceLakhs) {
          topBuyPriceLakhs = price;
          topBuyPlayerName = s.playerName;
          topBuyFranchise = f.code;
        }
      }
    }

    const detail: CompletedAuctionDetail = {
      id: auctionId,
      roomCode: room.code,
      roomName: room.name,
      mode: room.mode,
      completedAt: new Date().toISOString(),
      totalPlayersSold: room.soldCount,
      totalPlayersUnsold: finalUnsoldPlayers.length,
      totalSpendLakhs,
      topBuyPlayerName,
      topBuyFranchise,
      topBuyPriceLakhs,
      franchises: room.franchises,
      unsoldPlayers: finalUnsoldPlayers,
      bidHistory: room.bidHistory,
      rules: room.rules,
    };

    try {
      // Persist completed auction BEFORE marking room COMPLETED or broadcasting completion
      await saveCompletedAuction(detail);
    } catch (err) {
      room.completing = false;
      logServerEvent('ERROR', 'completed_auction_persist_failed', {
        details: `room=${room.code} error=${err instanceof Error ? err.message : 'unknown'}`,
      });
      return {
        ok: false,
        error: 'Failed to save completed auction results. Please retry.',
      };
    }

    this.clearRoomTimers(room);
    room.unsoldPlayers = finalUnsoldPlayers;
    room.unsoldCount = finalUnsoldPlayers.length;
    room.status = 'COMPLETED';
    room.activeLot = null;
    room.pausedBy = null;
    room.pausedRemainingMs = null;
    room.allAwayExpiresAt = null;
    room.completedAuctionId = auctionId;
    room.lastEventMessage = message;
    room.completing = false;
    return { ok: true };
  }

  private async finalizeExhaustedRoomFromTick(room: InternalRoom): Promise<void> {
    const result = await this.completeRoom(
      room,
      'All players in the IPL 2027 auction sequence have been completed!'
    );
    if (result.ok) {
      this.broadcast(room.code, this.serializeRoom(room));
      return;
    }

    // Persistence failed: never mark COMPLETED; pause so host can retry cleanly without tick spin
    room.status = 'PAUSED';
    room.pausedRemainingMs = 1000;
    room.lastEventMessage =
      'Unable to save final auction results. Please retry concluding the auction.';
    this.broadcast(room.code, this.serializeRoom(room));
  }

  private evaluateAiMaxBid(
    room: InternalRoom,
    franchise: FranchiseRoomState,
    player: Player
  ): number {
    const slotCounts = getEffectiveSquadCounts(franchise, room.rules);
    if (slotCounts.effectiveSquadSize >= room.rules.maxSquadSize) return 0;
    if (player.isOverseas && slotCounts.effectiveOverseasCount >= room.rules.maxOverseas) return 0;

    const { reserveLakhs: reservedLakhs } = computeMinSquadReserveLakhs(
      slotCounts.effectiveSquadSize,
      room.rules.minSquadSize
    );
    const spendablePurse = franchise.remainingPurseLakhs - reservedLakhs;
    if (spendablePurse < player.basePriceLakhs) return 0;

    // Role depth uses playable squad only (never counts retired held slots)
    const currentRoleCount = franchise.squad.filter((s) => s.role === player.role).length;
    const targetRoleCount = ROLE_TARGETS[player.role] ?? 5;
    const roleDeficit = Math.max(0, targetRoleCount - currentRoleCount);
    const roleMultiplier =
      roleDeficit >= 3 ? 1.28 : roleDeficit === 2 ? 1.12 : roleDeficit === 1 ? 0.96 : 0.62;

    const ratingAbove75 = Math.max(0, player.overallRating - 75);
    let intrinsicValue =
      player.basePriceLakhs * 1.35 +
      ratingAbove75 * ratingAbove75 * 2.4 +
      (player.cappedStatus === 'Capped' ? 60 : 25);

    const overseasSlotsLeft = slotCounts.openOverseasSlots;
    if (!player.isOverseas && player.cappedStatus === 'Capped') {
      intrinsicValue *= 1.15;
    } else if (player.isOverseas && overseasSlotsLeft <= 2) {
      intrinsicValue *= 0.84;
    }

    if (player.previousFranchise === franchise.code) {
      intrinsicValue *= 1.09;
    }

    const hash = crypto
      .createHash('sha256')
      .update(`${room.aiValuationSeed}:${franchise.code}:${player.id}`)
      .digest();
    const affinity = 0.78 + (hash[0] / 255) * 0.46;

    const purseFactor = Math.min(1.25, Math.max(0.65, franchise.remainingPurseLakhs / 2600));
    const maxBid = Math.round(intrinsicValue * roleMultiplier * affinity * purseFactor);

    const singlePlayerCap = Math.max(
      player.basePriceLakhs,
      Math.round(spendablePurse * 0.58)
    );
    return Math.min(spendablePurse, singlePlayerCap, maxBid);
  }

  private canFranchiseLegallyBidOnLot(
    room: InternalRoom,
    franchise: FranchiseRoomState,
    lot: ActiveLot
  ): boolean {
    const slotCounts = getEffectiveSquadCounts(franchise, room.rules);
    if (slotCounts.effectiveSquadSize >= room.rules.maxSquadSize) return false;
    if (lot.player.isOverseas && slotCounts.effectiveOverseasCount >= room.rules.maxOverseas) return false;
    const nextBid = lot.nextValidBidLakhs;
    if (nextBid > franchise.remainingPurseLakhs) return false;
    const { reserveLakhs } = computeMinSquadReserveLakhs(
      slotCounts.effectiveSquadSize,
      room.rules.minSquadSize
    );
    const maxSpendable = Math.max(0, franchise.remainingPurseLakhs - reserveLakhs);
    return nextBid <= maxSpendable;
  }

  private getRemainingHumanChallengers(room: InternalRoom, lot: ActiveLot): RoomParticipant[] {
    const challengers: RoomParticipant[] = [];
    for (const p of room.participants.values()) {
      if (!p.franchiseCode) continue;
      if (!p.connected) continue; // Disconnected humans count as skipped for this lot
      if (p.franchiseCode === lot.highestBidderCode) continue; // Current leader does not need to skip
      if (lot.skippedFranchiseCodes.includes(p.franchiseCode)) continue;
      const f = room.franchises[p.franchiseCode];
      if (!f || !this.canFranchiseLegallyBidOnLot(room, f, lot)) continue;
      challengers.push(p);
    }
    return challengers;
  }

  private findBestAiCandidateForNextBid(
    room: InternalRoom,
    lot: ActiveLot
  ): { code: FranchiseCode; maxBid: number } | null {
    const nextBid = lot.nextValidBidLakhs;
    const candidates: Array<{ code: FranchiseCode; maxBid: number }> = [];

    for (const f of Object.values(room.franchises)) {
      if (f.managedBy !== 'AI') continue;
      if (lot.highestBidderCode === f.code) continue;
      if (!this.canFranchiseLegallyBidOnLot(room, f, lot)) continue;
      const maxBid = this.evaluateAiMaxBid(room, f, lot.player);
      if (maxBid >= nextBid && nextBid <= f.remainingPurseLakhs) {
        candidates.push({ code: f.code, maxBid });
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.maxBid - a.maxBid);
    const poolTop = candidates.slice(0, Math.min(3, candidates.length));
    return poolTop[crypto.randomInt(0, poolTop.length)];
  }

  private checkAndHandleSkipResolution(room: InternalRoom, now: number): boolean {
    if (!room.allowSkip || room.status !== 'LIVE' || !room.activeLot || room.completing) {
      return false;
    }
    const lot = room.activeLot;
    if (lot.phase !== 'BIDDING') return false;

    const remainingChallengers = this.getRemainingHumanChallengers(room, lot);
    if (remainingChallengers.length > 0) {
      return false;
    }

    // Check if an unskipped connected human currently holds the highest bid
    const leaderCode = lot.highestBidderCode;
    const leaderFranchise = leaderCode ? room.franchises[leaderCode] : null;
    const leaderParticipant =
      leaderFranchise?.managedBy === 'HUMAN' && leaderFranchise.managerGuestId
        ? room.participants.get(leaderFranchise.managerGuestId)
        : null;
    const humanLeaderActive =
      Boolean(leaderParticipant) &&
      Boolean(leaderParticipant!.connected) &&
      leaderCode !== null &&
      !lot.skippedFranchiseCodes.includes(leaderCode);

    if (humanLeaderActive) {
      // Give AI an instant decision: if an AI wants to outbid the human leader, place 1 immediate counter-bid
      // and run the normal 10s countdown so the human leader can counter-bid or Skip.
      const aiCandidate = this.findBestAiCandidateForNextBid(room, lot);
      if (aiCandidate) {
        const aiFranchise = room.franchises[aiCandidate.code];
        this.executeAtomicBid(room, aiFranchise.code, aiFranchise.managerName, true, lot.nextValidBidLakhs);
        return true;
      }

      // No AI wants to bid higher and no human challenger remains -> settle to human leader without 10s wait
      lot.phase = 'AI_RESOLVING';
      lot.phaseEndsAt = now + 350;
      lot.fastResolved = true;
      room.lastEventMessage = 'All players skipped — AI deciding...';
      this.broadcast(room.code, this.serializeRoom(room));
      return true;
    }

    // All humans have skipped (or cannot bid / disconnected) and no active human is leading -> fast AI resolution
    lot.phase = 'AI_RESOLVING';
    lot.phaseEndsAt = now + 450;
    lot.fastResolved = true;
    room.lastEventMessage = 'All players skipped — AI deciding...';
    this.broadcast(room.code, this.serializeRoom(room));
    return true;
  }

  private resolveLotWithFastAi(room: InternalRoom, now: number) {
    const lot = room.activeLot;
    if (!lot || lot.phase !== 'AI_RESOLVING') return;

    const player = lot.player;
    const fastAiTeams: FranchiseCode[] = [];
    const maxFastRounds = 200;

    for (let round = 0; round < maxFastRounds; round++) {
      const candidate = this.findBestAiCandidateForNextBid(room, lot);
      if (!candidate) break;

      const f = room.franchises[candidate.code];
      const amountLakhs = lot.nextValidBidLakhs;

      // Double-check every hard auction invariant before applying fast AI bid
      if (
        !f ||
        f.managedBy !== 'AI' ||
        lot.highestBidderCode === f.code ||
        !this.canFranchiseLegallyBidOnLot(room, f, lot)
      ) {
        break;
      }

      lot.currentBidLakhs = amountLakhs;
      lot.highestBidderCode = f.code;
      lot.highestBidderName = f.name;
      lot.nextValidBidLakhs = computeNextBidLakhs(amountLakhs, player.basePriceLakhs, true, room.rules);

      const entry: BidEntry = {
        id: `bid_${crypto.randomUUID().slice(0, 10)}`,
        playerId: player.id,
        playerName: player.name,
        franchiseCode: f.code,
        franchiseName: f.name,
        amountLakhs,
        placedBy: f.managerName,
        isAi: true,
        entryType: 'BID',
        timestamp: new Date(now + round).toISOString(),
      };
      lot.bidsOnLot.unshift(entry);
      room.bidHistory.unshift(entry);

      if (!fastAiTeams.includes(f.code)) {
        fastAiTeams.push(f.code);
      }
    }

    // Settle via the exact same authoritative purse/squad/overseas commit logic
    this.settleLot(room, now, false);

    const settledLot = room.activeLot;
    if (settledLot && settledLot.phase === 'SOLD_REVEAL' && settledLot.highestBidderCode) {
      if (fastAiTeams.length > 0) {
        room.lastEventMessage = `AI bidding: ${fastAiTeams.join(', ')} — ${settledLot.highestBidderCode} won ${player.name} at ₹${(settledLot.currentBidLakhs / 100).toFixed(2)} Cr.`;
      }
    } else if (settledLot && settledLot.phase === 'UNSOLD_REVEAL') {
      room.lastEventMessage = `All players skipped — no AI bids, ${player.name} goes UNSOLD.`;
    }

    this.broadcast(room.code, this.serializeRoom(room));
  }

  private runAiTurn(room: InternalRoom, now: number) {
    const lot = room.activeLot;
    if (!lot || lot.phase !== 'BIDDING') return;
    if (now < room.aiNextCheckAt) return;
    if (lot.countdownEndsAt - now < 650) return;

    const chosen = this.findBestAiCandidateForNextBid(room, lot);
    if (!chosen) {
      room.aiNextCheckAt = lot.countdownEndsAt + 1000;
      return;
    }

    const f = room.franchises[chosen.code];
    this.executeAtomicBid(room, f.code, f.managerName, true, lot.nextValidBidLakhs);
  }

  private tick() {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.status !== 'LIVE' || !room.activeLot || room.completing) continue;

      const lot = room.activeLot;
      if (lot.phase === 'BIDDING') {
        if (now >= lot.countdownEndsAt) {
          this.settleLot(room, now, true);
        } else {
          this.runAiTurn(room, now);
        }
      } else if (lot.phase === 'AI_RESOLVING') {
        if (now >= lot.phaseEndsAt) {
          this.resolveLotWithFastAi(room, now);
        }
      } else if (lot.phase === 'SOLD_REVEAL' || lot.phase === 'UNSOLD_REVEAL') {
        if (now >= lot.phaseEndsAt) {
          const openedNext = this.openNextAvailableLotSync(room);
          if (openedNext) {
            this.broadcast(room.code, this.serializeRoom(room));
          } else {
            void this.finalizeExhaustedRoomFromTick(room);
          }
        }
      }
    }
  }

  private settleLot(room: InternalRoom, now: number, shouldBroadcast: boolean) {
    const lot = room.activeLot;
    if (!lot) return;

    const player = lot.player;
    if (lot.highestBidderCode && !room.soldPlayerIds.has(player.id)) {
      const winner = room.franchises[lot.highestBidderCode];
      const winnerCounts = winner ? getEffectiveSquadCounts(winner, room.rules) : null;
      if (
        winner &&
        winnerCounts &&
        !winner.squad.some((s) => s.playerId === player.id) &&
        winner.remainingPurseLakhs >= lot.currentBidLakhs &&
        winnerCounts.effectiveSquadSize < room.rules.maxSquadSize &&
        (!player.isOverseas || winnerCounts.effectiveOverseasCount < room.rules.maxOverseas)
      ) {
        winner.remainingPurseLakhs -= lot.currentBidLakhs;
        winner.totalSpentLakhs += lot.currentBidLakhs;
        const entry: SquadPlayerEntry = {
          playerId: player.id,
          playerName: player.name,
          role: player.role,
          officialSpecialism: player.officialSpecialism,
          battingStyle: player.battingStyle,
          bowlingStyle: player.bowlingStyle,
          cappedStatus: player.cappedStatus,
          country: player.country,
          isOverseas: player.isOverseas,
          imageUrl: player.imageUrl,
          purchasePriceLakhs: lot.currentBidLakhs,
          acquiredVia: 'AUCTION',
          tradedPlayer: false,
          battingRating: player.battingRating,
          bowlingRating: player.bowlingRating,
          fieldingRating: player.fieldingRating,
        };
        winner.squad.push(entry);
        if (player.isOverseas) winner.overseasCount += 1;

        room.soldPlayerIds.add(player.id);
        room.soldCount = room.soldPlayerIds.size;
        lot.phase = 'SOLD_REVEAL';
        lot.phaseEndsAt = now + 3200;
        room.lastEventMessage = `SOLD! Sr. #${player.serialNumber ?? lot.lotNumber} ${player.name} goes to ${winner.name} (${winner.code}) for ₹${(lot.currentBidLakhs / 100).toFixed(2)} Cr.`;
        if (shouldBroadcast) {
          this.broadcast(room.code, this.serializeRoom(room));
        }
        return;
      }
    }

    if (!room.unsoldPlayers.some((u) => u.id === player.id)) {
      room.unsoldPlayers.push(player);
    }
    room.unsoldCount = room.unsoldPlayers.length;
    lot.phase = 'UNSOLD_REVEAL';
    lot.phaseEndsAt = now + 2200;
    room.lastEventMessage = `UNSOLD — Sr. #${player.serialNumber ?? lot.lotNumber} ${player.name} received no bids.`;
    if (shouldBroadcast) {
      this.broadcast(room.code, this.serializeRoom(room));
    }
  }

  private computeSetsSummary(room: InternalRoom): AuctionSetSummary[] {
    const unsoldIdSet = new Set(room.unsoldPlayers.map((u) => u.id));
    const activeSetCode = room.activeLot?.currentSetCode ?? null;
    const summaryMap = new Map<string, AuctionSetSummary>();
    const order: string[] = [];

    for (let i = 0; i < room.playerPool.length; i++) {
      const p = room.playerPool[i];
      const setCode = getEffectiveSetKey(p);
      const setNum = getEffectiveSetNumber(p);
      const sr = p.serialNumber ?? i + 1;
      let entry = summaryMap.get(setCode);
      if (!entry) {
        entry = {
          setNumber: setNum,
          setCode,
          categoryName: getEffectiveCategoryName(p),
          totalPlayers: 0,
          startSerial: sr,
          endSerial: sr,
          soldCount: 0,
          unsoldCount: 0,
          status: 'UPCOMING',
        };
        summaryMap.set(setCode, entry);
        order.push(setCode);
      }
      entry.totalPlayers += 1;
      entry.startSerial = Math.min(entry.startSerial, sr);
      entry.endSerial = Math.max(entry.endSerial, sr);
      if (room.soldPlayerIds.has(p.id)) entry.soldCount += 1;
      else if (unsoldIdSet.has(p.id)) entry.unsoldCount += 1;
    }

    const result: AuctionSetSummary[] = [];
    for (const setCode of order) {
      const entry = summaryMap.get(setCode)!;
      if (room.status === 'COMPLETED') {
        entry.status = 'COMPLETED';
      } else if (activeSetCode && setCode === activeSetCode) {
        entry.status = 'ACTIVE';
      } else if (entry.soldCount + entry.unsoldCount >= entry.totalPlayers) {
        entry.status = 'COMPLETED';
      } else {
        entry.status = 'UPCOMING';
      }
      result.push(entry);
    }

    return result;
  }

  private serializeRoom(room: InternalRoom): RoomState {
    const upcomingStart = Math.max(0, room.currentPoolIndex + 1);
    const upcomingPlayers = room.playerPool
      .slice(upcomingStart, upcomingStart + 12)
      .map((p) => ({
        id: p.id,
        serialNumber: p.serialNumber ?? null,
        setNumber: p.setNumber ?? null,
        setCode: p.setCode ?? p.auctionSet,
        categoryName: p.categoryName,
        name: p.name,
        role: p.role,
        country: p.country,
        isOverseas: p.isOverseas,
        basePriceLakhs: p.basePriceLakhs,
        auctionSet: p.auctionSet,
      }));

    const allSetsSummary = this.computeSetsSummary(room);
    const completedSets = allSetsSummary.filter((s) => s.status === 'COMPLETED');

    let canGoPrev = false;
    if (
      room.mode === 'SOLO' &&
      (room.status === 'LIVE' || room.status === 'PAUSED') &&
      room.activeLot &&
      !(room.activeLot.phase === 'BIDDING' && room.activeLot.highestBidderCode)
    ) {
      for (let i = room.currentPoolIndex - 1; i >= 0; i--) {
        const c = room.playerPool[i];
        if (!room.soldPlayerIds.has(c.id) && c.status === 'AVAILABLE') {
          canGoPrev = true;
          break;
        }
      }
    }

    const canGoNext =
      room.mode === 'SOLO' &&
      (room.status === 'LIVE' || room.status === 'PAUSED') &&
      room.activeLot !== null;

    const participants: RoomParticipant[] = Array.from(room.participants.values()).map((p) => ({
      guestId: p.guestId,
      username: p.username,
      franchiseCode: p.franchiseCode,
      isHost: p.isHost,
      isReady: p.isReady,
      connected: p.connected,
      status: p.status,
      awaySince: p.awaySince,
      joinedAt: p.joinedAt,
    }));

    return {
      code: room.code,
      name: room.name,
      mode: room.mode,
      dataMode: room.dataMode,
      allowSkip: room.allowSkip,
      allowLateJoin: room.allowLateJoin,
      hostRole: room.hostRole,
      status: room.status,
      hostGuestId: room.hostGuestId,
      originalHostGuestId: room.originalHostGuestId,
      pausedBy: room.pausedBy,
      pausedRemainingMs: room.pausedRemainingMs,
      allAwayExpiresAt: room.allAwayExpiresAt,
      createdAt: room.createdAt,
      serverTime: Date.now(),
      rules: room.rules,
      participants,
      franchises: room.franchises,
      activeLot: room.activeLot,
      soldCount: room.soldCount,
      unsoldCount: room.unsoldCount,
      remainingPoolCount: Math.max(0, room.playerPool.length - Math.max(0, room.currentPoolIndex + 1)),
      totalPoolCount: room.playerPool.length,
      completedSets,
      allSetsSummary,
      canGoPrev,
      canGoNext,
      upcomingPlayers,
      unsoldPlayers: room.unsoldPlayers,
      bidHistory: room.bidHistory.slice(0, 80),
      completedAuctionId: room.completedAuctionId,
      lastEventMessage: room.lastEventMessage,
    };
  }
}
