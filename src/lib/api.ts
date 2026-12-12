import {
  AuctionRules,
  CompletedAuctionDetail,
  CompletedAuctionSummary,
  CsvImportReport,
  DatabaseValidationReport,
  DataMode,
  Franchise,
  FranchiseCode,
  FranchisePurseImportReport,
  FranchiseSquadSummary,
  GuestSession,
  HostRole,
  Player,
  RejoinableRoomSummary,
  RoomCheckInfo,
  RoomState,
} from '../shared/types.ts';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'CricketArenaSPA',
    ...((options.headers as Record<string, string>) || {}),
  };
  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data.error || `Request failed (${res.status})`,
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  return data as T;
}

export const api = {
  // Guest identity (HttpOnly session cookie — no raw tokens exposed or stored in localStorage)
  getGuestSession() {
    return request<{
      authenticated: boolean;
      session: GuestSession | null;
      activeRoom: RoomState | null;
      rejoinableRoom: RejoinableRoomSummary | null;
      sessionExpired: boolean;
    }>('/api/guest/me');
  },
  enterAsGuest(username: string) {
    return request<{ session: GuestSession }>('/api/guest/enter', {
      method: 'POST',
      body: JSON.stringify({ username }),
    });
  },
  recoverGuest(recoveryCode: string) {
    return request<{ session: GuestSession; activeRoom: RoomState | null }>('/api/guest/recover', {
      method: 'POST',
      body: JSON.stringify({ recoveryCode }),
    });
  },
  rotateRecoveryCode() {
    return request<{ recoveryCode: string }>('/api/guest/recovery-code/rotate', {
      method: 'POST',
    });
  },
  logoutGuest() {
    return request<{ ok: boolean }>('/api/guest/logout', {
      method: 'POST',
    });
  },

  // Public data
  getFranchises() {
    return request<{ franchises: Franchise[] }>('/api/franchises');
  },
  getFranchiseSquads(dataMode: DataMode = 'OFFICIAL') {
    return request<{ squads: FranchiseSquadSummary[]; dataMode: DataMode }>(
      `/api/franchises/squads?dataMode=${encodeURIComponent(dataMode)}`
    );
  },
  getFranchiseSquad(code: FranchiseCode, dataMode: DataMode = 'OFFICIAL') {
    return request<{ squad: FranchiseSquadSummary }>(
      `/api/franchises/${encodeURIComponent(code)}/squad?dataMode=${encodeURIComponent(dataMode)}`
    );
  },
  getPlayers() {
    return request<{ players: Player[] }>('/api/players');
  },
  getRules() {
    return request<{ rules: AuctionRules }>('/api/rules');
  },
  getValidationReport() {
    return request<{ report: DatabaseValidationReport }>('/api/validation-report');
  },
  listCompletedAuctions() {
    return request<{ auctions: CompletedAuctionSummary[] }>('/api/auctions/completed');
  },
  getCompletedAuction(id: string) {
    return request<{ auction: CompletedAuctionDetail }>(
      `/api/auctions/completed/${encodeURIComponent(id)}`
    );
  },

  // Rooms (authenticated automatically via HttpOnly guest cookie)
  checkRoom(code: string) {
    return request<RoomCheckInfo>(
      `/api/rooms/${encodeURIComponent(code.trim().toUpperCase())}/check`
    );
  },
  createRoom(payload: {
    mode: 'SOLO' | 'MULTIPLAYER';
    dataMode?: DataMode;
    name?: string;
    franchiseCode?: FranchiseCode;
  }) {
    return request<{ room: RoomState }>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  joinRoom(code: string) {
    return request<{ room: RoomState; rejoined?: boolean }>(
      `/api/rooms/${encodeURIComponent(code.trim().toUpperCase())}/join`,
      { method: 'POST' }
    );
  },
  getRoom(code: string) {
    return request<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(code.trim().toUpperCase())}`,
      { method: 'GET' }
    );
  },
  selectFranchise(code: string, franchiseCode: FranchiseCode) {
    return request<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(code)}/franchise`,
      { method: 'POST', body: JSON.stringify({ franchiseCode }) }
    );
  },
  setReady(code: string, isReady: boolean) {
    return request<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(code)}/ready`,
      { method: 'POST', body: JSON.stringify({ isReady }) }
    );
  },
  startAuction(code: string) {
    return request<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(code)}/start`,
      { method: 'POST' }
    );
  },
  togglePause(code: string) {
    return request<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(code)}/pause`,
      { method: 'POST' }
    );
  },
  nextPlayer(code: string) {
    return request<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(code)}/next`,
      { method: 'POST' }
    );
  },
  prevPlayer(code: string) {
    return request<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(code)}/prev`,
      { method: 'POST' }
    );
  },
  finishAuction(code: string) {
    return request<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(code)}/finish`,
      { method: 'POST' }
    );
  },
  placeBid(code: string, amountLakhs?: number) {
    return request<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(code)}/bid`,
      { method: 'POST', body: JSON.stringify({ amountLakhs }) }
    );
  },
  updateRoomSettings(
    code: string,
    payload: { allowSkip?: boolean; allowLateJoin?: boolean; hostRole?: HostRole }
  ) {
    return request<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(code)}/settings`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },
  transferHost(code: string, targetGuestId: string) {
    return request<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(code)}/transfer-host`,
      { method: 'POST', body: JSON.stringify({ targetGuestId }) }
    );
  },
  skipLot(code: string, playerId?: string, lotNumber?: number) {
    return request<{ room: RoomState }>(
      `/api/rooms/${encodeURIComponent(code)}/skip`,
      { method: 'POST', body: JSON.stringify({ playerId, lotNumber }) }
    );
  },
  leaveRoom(code: string) {
    return request<{ ok: boolean; reserved?: boolean; roomCode?: string }>(
      `/api/rooms/${encodeURIComponent(code)}/leave`,
      { method: 'POST' }
    );
  },

  // Admin (authenticated via server-managed HttpOnly cookie + CSRF header)
  getAdminStatus() {
    return request<{
      configuredViaEnv: boolean;
      claimed: boolean;
      bootstrapDisabled: boolean;
    }>('/api/admin/status');
  },
  getAdminSession() {
    return request<{ authenticated: boolean }>('/api/admin/me');
  },
  bootstrapAdmin(password: string) {
    return request<{ authenticated: boolean }>('/api/admin/bootstrap', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },
  loginAdmin(password: string) {
    return request<{ authenticated: boolean }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },
  logoutAdmin() {
    return request<{ ok: boolean }>('/api/admin/logout', { method: 'POST' });
  },
  savePlayer(player: Partial<Player>) {
    return request<{ player: Player }>('/api/admin/players', {
      method: 'POST',
      body: JSON.stringify(player),
    });
  },
  deletePlayer(id: string) {
    return request<{ ok: boolean }>(`/api/admin/players/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  importPlayersCsv(csvText: string, updateExisting = false) {
    return request<{ report: CsvImportReport; players: Player[] }>(
      '/api/admin/players/import-csv',
      { method: 'POST', body: JSON.stringify({ csvText, updateExisting }) }
    );
  },
  importFranchisePursesCsv(
    csvText: string,
    targetMode: DataMode = 'CUSTOM_SIMULATOR'
  ) {
    return request<{ report: FranchisePurseImportReport; franchises: Franchise[] }>(
      '/api/admin/franchises/import-csv',
      { method: 'POST', body: JSON.stringify({ csvText, targetMode }) }
    );
  },
  updateFranchise(
    code: FranchiseCode,
    payload: { initialPurseLakhs: number; officialPurseLakhs?: number; notes?: string }
  ) {
    return request<{ franchise: Franchise }>(
      `/api/admin/franchises/${encodeURIComponent(code)}`,
      { method: 'PUT', body: JSON.stringify(payload) }
    );
  },
  updateRules(rules: Partial<AuctionRules>) {
    return request<{ rules: AuctionRules }>('/api/admin/rules', {
      method: 'PUT',
      body: JSON.stringify(rules),
    });
  },
  listAdminRooms() {
    return request<{
      rooms: Array<{
        code: string;
        name: string;
        mode: string;
        status: string;
        participantCount: number;
        connectedCount: number;
        soldCount: number;
        unsoldCount: number;
        createdAt: string;
      }>;
    }>('/api/admin/rooms', { method: 'GET' });
  },
  closeAdminRoom(code: string) {
    return request<{ ok: boolean }>(
      `/api/admin/rooms/${encodeURIComponent(code)}`,
      { method: 'DELETE' }
    );
  },
  deleteCompletedAuction(id: string) {
    return request<{ ok: boolean }>(
      `/api/admin/auctions/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  },
};
