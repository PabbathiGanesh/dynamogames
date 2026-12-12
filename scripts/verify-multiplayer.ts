import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import WebSocket from 'ws';
import type { RoomState } from '../src/shared/types.ts';

const TEST_PORT = 3229;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const WS_URL = `ws://127.0.0.1:${TEST_PORT}/ws`;
const REAL_DB_PATH = path.resolve(process.cwd(), 'data/cricket_arena.db');

const EXPECTED_FRANCHISES_HASH =
  '393224d4139a7a44c02c0845aaaae63d57783daaeae33a627f0386500127d177';
const EXPECTED_PLAYERS_HASH =
  '5153ee674fdf7ca86d9e918d1d70052aa079d8aeec72c3943aeb678012c6aa1d';

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForCondition(
  fn: () => Promise<boolean> | boolean,
  timeoutMs = 15000,
  intervalMs = 120,
  label = 'condition'
) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await sleep(intervalMs);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for: ${label}`);
}

class TestClient {
  public name: string;
  public cookie = '';
  public guestId = '';
  public recoveryCode = '';
  public ws: WebSocket | null = null;
  public lastState: RoomState | null = null;
  public wsMessages: any[] = [];

  constructor(name: string) {
    this.name = name;
  }

  async request(
    method: string,
    urlPath: string,
    body?: unknown,
    opts?: { omitCsrf?: boolean }
  ): Promise<{ status: number; data: any }> {
    const headers: Record<string, string> = {};
    if (this.cookie) headers['Cookie'] = this.cookie;
    if (!opts?.omitCsrf) {
      headers['Origin'] = BASE_URL;
      headers['X-Cricket-Arena-Client'] = '1';
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(`${BASE_URL}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const setCookies =
      typeof (res.headers as any).getSetCookie === 'function'
        ? (res.headers as any).getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie')!]
          : [];
    for (const sc of setCookies) {
      const pair = sc.split(';')[0]?.trim();
      if (pair && pair.startsWith('ca_guest_session=')) {
        const val = pair.slice('ca_guest_session='.length);
        this.cookie = val ? pair : '';
      }
    }

    let data: any = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { status: res.status, data };
  }

  async enterGuest(username: string) {
    const res = await this.request('POST', '/api/guest/enter', { username });
    assert.equal(res.status, 200, `${this.name} enterGuest failed: ${JSON.stringify(res.data)}`);
    assert.ok(this.cookie, `${this.name} did not receive HttpOnly guest cookie`);
    this.guestId = res.data.session.guestId;
    this.recoveryCode = res.data.session.recoveryCode;
    return res.data.session;
  }

  async connectWs(roomCode: string): Promise<void> {
    this.disconnectWs();
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(WS_URL, {
        headers: {
          Cookie: this.cookie,
          Origin: BASE_URL,
        },
      });
      this.ws = ws;
      let resolved = false;
      const timer = setTimeout(() => {
        if (!resolved) reject(new Error(`${this.name} WS connect/subscribe timed out`));
      }, 5000);

      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'room:subscribe', roomCode }));
      });
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(String(raw));
          this.wsMessages.push(msg);
          if (msg.type === 'room:state' && msg.state) {
            this.lastState = msg.state as RoomState;
            if (!resolved) {
              resolved = true;
              clearTimeout(timer);
              resolve();
            }
          }
        } catch {
          // ignore
        }
      });
      ws.on('error', (err) => {
        if (!resolved) {
          resolved = true;
          clearTimeout(timer);
          reject(err);
        }
      });
    });
  }

  disconnectWs() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}

function hashRealDbTables() {
  const db = new Database(REAL_DB_PATH, { readonly: true });
  try {
    const fRows = db.prepare('SELECT * FROM franchises ORDER BY 1').all();
    const pRows = db.prepare('SELECT * FROM players ORDER BY 1').all();
    return {
      franchisesCount: fRows.length,
      franchisesHash: crypto.createHash('sha256').update(JSON.stringify(fRows)).digest('hex'),
      playersCount: pRows.length,
      playersHash: crypto.createHash('sha256').update(JSON.stringify(pRows)).digest('hex'),
    };
  } finally {
    db.close();
  }
}

async function runSuite() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-mp-test-'));
  const tmpDbPath = path.join(tmpDir, 'cricket_arena_test.db');
  fs.copyFileSync(REAL_DB_PATH, tmpDbPath);

  const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
  const serverProc = spawn(tsxBin, ['server.ts'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(TEST_PORT),
      CRICKET_ARENA_DB_PATH: tmpDbPath,
      HOST_FAILOVER_TIMEOUT_MS: '1500',
      ROOM_ALL_AWAY_TTL_MS: '2500',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let serverLogs = '';
  serverProc.stdout.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });
  serverProc.stderr.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });

  const clients: TestClient[] = [];

  try {
    // Wait for test server health
    await waitForCondition(
      async () => {
        try {
          const r = await fetch(`${BASE_URL}/api/health`);
          return r.ok;
        } catch {
          return false;
        }
      },
      15000,
      150,
      'test server /api/health'
    );
    console.log('✓ Test server booted against disposable DB copy');

    // =========================================================================
    // TEST 1: PBKS held-slot counts unchanged (19/25, 6/8, 6 open, 2 OS open)
    // =========================================================================
    const squadsRes = await fetch(`${BASE_URL}/api/franchises/squads?mode=OFFICIAL`);
    assert.equal(squadsRes.status, 200);
    const squadsJson = (await squadsRes.json()) as { squads: any[] };
    const pbks = squadsJson.squads.find((s) => s.code === 'PBKS');
    assert.ok(pbks, 'PBKS squad summary missing');
    assert.equal(pbks.totalSquadSize, 19, 'PBKS squad size must be 19');
    assert.equal(pbks.overseasCount, 6, 'PBKS overseas count must be 6');
    assert.equal(pbks.availableSquadSlots, 6, 'PBKS remaining slots must be 6');
    assert.equal(pbks.availableOverseasSlots, 2, 'PBKS overseas slots remaining must be 2');
    console.log('✓ Test 1 passed: PBKS held-slot counts verified (19/25 squad, 6/8 overseas)');

    // Create 4 independent clients
    const hostA = new TestClient('HostA');
    const playerB = new TestClient('PlayerB');
    const playerC = new TestClient('PlayerC');
    const strangerD = new TestClient('StrangerD');
    clients.push(hostA, playerB, playerC, strangerD);

    await hostA.enterGuest('Host Alpha');
    await playerB.enterGuest('Player Bravo');
    await playerC.enterGuest('Player Charlie');
    await strangerD.enterGuest('Stranger Delta');

    // =========================================================================
    // TEST 2: Lobby Leave frees franchise + Late Join default OFF
    // =========================================================================
    const createRes = await hostA.request('POST', '/api/rooms', {
      mode: 'MULTIPLAYER',
      dataMode: 'OFFICIAL',
      name: 'Multiplayer Verification Room',
    });
    assert.equal(createRes.status, 200);
    const roomCode: string = createRes.data.room.code;
    assert.equal(createRes.data.room.allowLateJoin, false, 'Late joins must default OFF');
    assert.equal(createRes.data.room.hostRole, 'PLAYER');

    assert.equal((await hostA.request('POST', `/api/rooms/${roomCode}/franchise`, { franchiseCode: 'CSK' })).status, 200);
    assert.equal((await playerB.request('POST', `/api/rooms/${roomCode}/join`)).status, 200);
    assert.equal((await playerB.request('POST', `/api/rooms/${roomCode}/franchise`, { franchiseCode: 'MI' })).status, 200);

    // Leave in Lobby -> frees MI immediately
    const lobbyLeaveRes = await playerB.request('POST', `/api/rooms/${roomCode}/leave`);
    assert.equal(lobbyLeaveRes.status, 200);
    assert.equal(lobbyLeaveRes.data.reserved, false, 'Lobby leave should not reserve team');

    const afterLobbyLeave = await hostA.request('GET', `/api/rooms/${roomCode}`);
    assert.equal(afterLobbyLeave.data.room.franchises.MI.managerGuestId, null, 'MI must be freed after lobby leave');
    assert.equal(afterLobbyLeave.data.room.participants.length, 1);

    // Player B & C join and ready up
    assert.equal((await playerB.request('POST', `/api/rooms/${roomCode}/join`)).status, 200);
    assert.equal((await playerB.request('POST', `/api/rooms/${roomCode}/franchise`, { franchiseCode: 'MI' })).status, 200);
    assert.equal((await playerB.request('POST', `/api/rooms/${roomCode}/ready`, { isReady: true })).status, 200);

    assert.equal((await playerC.request('POST', `/api/rooms/${roomCode}/join`)).status, 200);
    assert.equal((await playerC.request('POST', `/api/rooms/${roomCode}/franchise`, { franchiseCode: 'RCB' })).status, 200);
    assert.equal((await playerC.request('POST', `/api/rooms/${roomCode}/ready`, { isReady: true })).status, 200);

    assert.equal((await hostA.request('POST', `/api/rooms/${roomCode}/ready`, { isReady: true })).status, 200);

    // Connect all 3 WebSockets
    await Promise.all([
      hostA.connectWs(roomCode),
      playerB.connectWs(roomCode),
      playerC.connectWs(roomCode),
    ]);

    // Start live auction
    const startRes = await hostA.request('POST', `/api/rooms/${roomCode}/start`);
    assert.equal(startRes.status, 200);
    assert.equal(startRes.data.room.status, 'LIVE');
    console.log('✓ Test 2 passed: Lobby leave frees franchise; late joins default OFF; live auction started');

    // =========================================================================
    // TEST 3: Security checks (late join blocked, non-member blocked, CSRF blocked)
    // =========================================================================
    const lateBlocked = await strangerD.request('POST', `/api/rooms/${roomCode}/join`);
    assert.equal(lateBlocked.status, 403, 'Stranger must be blocked when allowLateJoin is false');

    const nonMemberGet = await strangerD.request('GET', `/api/rooms/${roomCode}`);
    assert.equal(nonMemberGet.status, 403, 'Non-member must be blocked from GET /api/rooms/:code');

    const csrfBlocked = await hostA.request('POST', `/api/rooms/${roomCode}/pause`, undefined, {
      omitCsrf: true,
    });
    assert.equal(csrfBlocked.status, 403, 'Request without Origin/header must be rejected by CSRF check');
    console.log('✓ Test 3 passed: Security checks enforced (late-join 403, non-member 403, CSRF 403)');

    // =========================================================================
    // TEST 4: Multiplayer Next/Prev lot blocked (403); Solo still allowed
    // =========================================================================
    const mpNextRes = await hostA.request('POST', `/api/rooms/${roomCode}/next`);
    assert.equal(mpNextRes.status, 403, 'Multiplayer host must be blocked from /next');
    const mpPrevRes = await hostA.request('POST', `/api/rooms/${roomCode}/prev`);
    assert.equal(mpPrevRes.status, 403, 'Multiplayer host must be blocked from /prev');
    assert.equal(startRes.data.room.canGoNext, false);
    assert.equal(startRes.data.room.canGoPrev, false);

    // Quick Solo check using StrangerD (who is not in the MP room)
    const soloCreate = await strangerD.request('POST', '/api/rooms', {
      mode: 'SOLO',
      dataMode: 'OFFICIAL',
      franchiseCode: 'KKR',
      name: 'Solo Nav Check',
    });
    assert.equal(soloCreate.status, 200);
    const soloCode = soloCreate.data.room.code;
    assert.equal((await strangerD.request('POST', `/api/rooms/${soloCode}/start`)).status, 200);
    const soloNext = await strangerD.request('POST', `/api/rooms/${soloCode}/next`);
    assert.equal(soloNext.status, 200, 'Solo host must still be able to use /next');
    const soloPrev = await strangerD.request('POST', `/api/rooms/${soloCode}/prev`);
    assert.equal(soloPrev.status, 200, 'Solo host must still be able to use /prev');
    await strangerD.request('POST', `/api/rooms/${soloCode}/leave`);
    console.log('✓ Test 4 passed: /next and /prev blocked (403) in multiplayer, preserved in Solo');

    // =========================================================================
    // TEST 5: Pause / Resume freezes timer & blocks bids/skips (HTTP + WS)
    // =========================================================================
    const nonHostPause = await playerB.request('POST', `/api/rooms/${roomCode}/pause`);
    assert.ok(nonHostPause.status >= 400, 'Non-host must not be able to pause');

    const pauseRes = await hostA.request('POST', `/api/rooms/${roomCode}/pause`);
    assert.equal(pauseRes.status, 200);
    assert.equal(pauseRes.data.room.status, 'PAUSED');
    assert.equal(pauseRes.data.room.pausedBy, 'HOST');
    const frozenMs = pauseRes.data.room.pausedRemainingMs;
    assert.ok(typeof frozenMs === 'number' && frozenMs > 0, 'pausedRemainingMs must be recorded');

    await sleep(600);
    const stillPaused = await hostA.request('GET', `/api/rooms/${roomCode}`);
    assert.equal(stillPaused.data.room.status, 'PAUSED');
    assert.equal(stillPaused.data.room.pausedRemainingMs, frozenMs, 'Timer must stay frozen while paused');

    // Bid & skip rejected over HTTP while paused
    const bidWhilePaused = await playerB.request('POST', `/api/rooms/${roomCode}/bid`, {});
    assert.equal(bidWhilePaused.status, 400, 'HTTP bid must be rejected while paused');
    const skipWhilePaused = await playerC.request('POST', `/api/rooms/${roomCode}/skip`, {
      playerId: stillPaused.data.room.activeLot.player.id,
      lotNumber: stillPaused.data.room.activeLot.lotNumber,
    });
    assert.equal(skipWhilePaused.status, 400, 'HTTP skip must be rejected while paused');

    // Bid & skip rejected over WS while paused
    const prevMsgCount = playerB.wsMessages.length;
    playerB.ws!.send(JSON.stringify({ type: 'bid:place' }));
    await waitForCondition(
      () => playerB.wsMessages.slice(prevMsgCount).some((m) => m.type === 'bid:rejected'),
      3000,
      50,
      'WS bid:rejected while paused'
    );

    const prevSkipMsgCount = playerC.wsMessages.length;
    playerC.ws!.send(
      JSON.stringify({
        type: 'lot:skip',
        playerId: stillPaused.data.room.activeLot.player.id,
        lotNumber: stillPaused.data.room.activeLot.lotNumber,
      })
    );
    await waitForCondition(
      () => playerC.wsMessages.slice(prevSkipMsgCount).some((m) => m.type === 'bid:rejected'),
      3000,
      50,
      'WS lot:skip rejected while paused'
    );

    // Resume
    const resumeRes = await hostA.request('POST', `/api/rooms/${roomCode}/pause`);
    assert.equal(resumeRes.status, 200);
    assert.equal(resumeRes.data.room.status, 'LIVE');
    assert.equal(resumeRes.data.room.pausedBy, null);
    console.log('✓ Test 5 passed: Pause freezes timer & blocks HTTP/WS bids and skips; Resume restores live clock');

    // =========================================================================
    // TEST 6: Mid-lot Away skip stays on return; Away highest bidder wins while away
    // =========================================================================
    // First pause briefly to inspect lot cleanly, or operate on live Lot 1
    const liveState1 = (await hostA.request('GET', `/api/rooms/${roomCode}`)).data.room as RoomState;
    const lot1Number = liveState1.activeLot!.lotNumber;
    const lot1PlayerId = liveState1.activeLot!.player.id;
    const miPurseBefore = liveState1.franchises.MI.remainingPurseLakhs;
    const miSquadCountBefore = liveState1.franchises.MI.squad.length;

    // Player C disconnects mid-lot (not holding highest bid) -> marked AWAY + auto-skipped for Lot 1
    playerC.disconnectWs();
    await waitForCondition(async () => {
      const s = (await hostA.request('GET', `/api/rooms/${roomCode}`)).data.room as RoomState;
      const pc = s.participants.find((p) => p.guestId === playerC.guestId);
      return pc?.status === 'AWAY' && Boolean(s.activeLot?.skippedFranchiseCodes.includes('RCB'));
    }, 5000, 100, 'Player C marked AWAY and RCB skipped on Lot 1');

    // Player C returns mid-lot -> status ACTIVE, but skip stays for Lot 1!
    const rejoinC = await playerC.request('POST', `/api/rooms/${roomCode}/join`);
    assert.equal(rejoinC.status, 200);
    assert.equal(rejoinC.data.rejoined, true);
    await playerC.connectWs(roomCode);
    const bidAfterMidLotReturn = await playerC.request('POST', `/api/rooms/${roomCode}/bid`, {});
    assert.equal(
      bidAfterMidLotReturn.status,
      400,
      'Returning mid-lot must keep skip active for current lot'
    );

    // Now have Player B (MI) bid high enough to definitely hold highest bid over AI
    const miStateNow = (await playerB.request('GET', `/api/rooms/${roomCode}`)).data.room as RoomState;
    const baseOrCurr = Math.max(
      miStateNow.activeLot!.currentBidLakhs,
      miStateNow.activeLot!.player.basePriceLakhs
    );
    const targetBid = Math.min(
      Math.max(baseOrCurr + 50, 2200),
      Math.max(baseOrCurr + 50, miStateNow.franchises.MI.remainingPurseLakhs - 300)
    );
    const bidB = await playerB.request('POST', `/api/rooms/${roomCode}/bid`, {
      amountLakhs: targetBid,
    });
    assert.equal(bidB.status, 200, `Player B bid failed: ${JSON.stringify(bidB.data)}`);
    assert.equal(bidB.data.room.activeLot.highestBidderCode, 'MI');

    // Player B clicks Leave while holding highest bid!
    const leaveB = await playerB.request('POST', `/api/rooms/${roomCode}/leave`);
    assert.equal(leaveB.status, 200);
    assert.equal(leaveB.data.reserved, true, 'Live leave must reserve team');
    playerB.disconnectWs();

    // Verify /api/guest/me shows rejoinableRoom for Player B
    const meB = await playerB.request('GET', '/api/guest/me');
    assert.equal(meB.data.rejoinableRoom?.code, roomCode);
    assert.equal(meB.data.rejoinableRoom?.franchiseCode, 'MI');

    // Verify MI is NOT skipped because MI holds the highest bid
    const afterBLeave = (await hostA.request('GET', `/api/rooms/${roomCode}`)).data.room as RoomState;
    assert.equal(
      afterBLeave.activeLot!.skippedFranchiseCodes.includes('MI'),
      false,
      'Highest bidder going away must NOT be skipped'
    );

    // Host A skips Lot 1 so all non-highest humans have skipped -> lot resolves quickly (within ~1-11s)
    await hostA.request('POST', `/api/rooms/${roomCode}/skip`, {
      playerId: lot1PlayerId,
      lotNumber: lot1Number,
    });

    // Wait for Lot 1 to advance to Lot 2 (means Lot 1 sold/resolved!)
    await waitForCondition(async () => {
      const s = (await hostA.request('GET', `/api/rooms/${roomCode}`)).data.room as RoomState;
      return (s.activeLot?.lotNumber ?? 0) > lot1Number;
    }, 16000, 250, 'Lot 1 resolution while Player B is away');

    const lot2State = (await hostA.request('GET', `/api/rooms/${roomCode}`)).data.room as RoomState;
    const boughtByMI = lot2State.franchises.MI.squad.some((p) => p.playerId === lot1PlayerId);
    assert.equal(boughtByMI, true, 'Away player holding highest bid must win the player while away');
    assert.equal(
      lot2State.franchises.MI.squad.length,
      miSquadCountBefore + 1,
      'MI squad count must increment after winning while away'
    );
    assert.ok(
      lot2State.franchises.MI.remainingPurseLakhs < miPurseBefore,
      'MI purse must be deducted after winning while away'
    );

    // Verify Player C (who was mid-lot skipped on Lot 1) CAN now bid on Lot 2!
    const bidCLot2 = await playerC.request('POST', `/api/rooms/${roomCode}/bid`, {});
    assert.equal(bidCLot2.status, 200, 'Player C must be able to bid on Lot 2 after returning mid-Lot 1');

    // Player B recovers via recovery code in a brand new cookie jar (simulating lost session / new browser)
    const playerBRecovered = new TestClient('PlayerB-Recovered');
    clients.push(playerBRecovered);
    const recoverRes = await playerBRecovered.request('POST', '/api/guest/recover', {
      recoveryCode: playerB.recoveryCode,
    });
    assert.equal(recoverRes.status, 200, 'Recovery code restore failed');
    playerBRecovered.guestId = recoverRes.data.session.guestId;
    assert.equal(recoverRes.data.activeRoom?.code, roomCode, 'Recovering guest must restore their room');
    const miAfterRecover = recoverRes.data.activeRoom.franchises.MI;
    assert.equal(miAfterRecover.managerGuestId, playerB.guestId, 'Exact guest identity must be restored');
    assert.equal(
      miAfterRecover.squad.some((p: any) => p.playerId === lot1PlayerId),
      true,
      'Recovered guest must see player bought while away'
    );
    await playerBRecovered.connectWs(roomCode);
    console.log('✓ Test 6 passed: Mid-lot Away skip stays & clears next lot; Away highest bidder wins; Recovery code restores exact team/purse/squad');

    // =========================================================================
    // TEST 7: Host Failover (>1.5s in test = 60s in prod) + Hand Back Host
    // =========================================================================
    const leaveHostA = await hostA.request('POST', `/api/rooms/${roomCode}/leave`);
    assert.equal(leaveHostA.status, 200);
    assert.equal(leaveHostA.data.reserved, true);
    hostA.disconnectWs();

    // Immediately after leaving, hostA is still host (grace timer active)
    const rightAfterHostLeave = (await playerC.request('GET', `/api/rooms/${roomCode}`)).data.room as RoomState;
    assert.equal(rightAfterHostLeave.hostGuestId, hostA.guestId, 'Host must not transfer immediately');

    // Wait past HOST_FAILOVER_TIMEOUT_MS (1500ms)
    await waitForCondition(async () => {
      const s = (await playerC.request('GET', `/api/rooms/${roomCode}`)).data.room as RoomState;
      return s.hostGuestId !== hostA.guestId;
    }, 4500, 150, 'Host failover after grace timer');

    const afterFailover = (await playerC.request('GET', `/api/rooms/${roomCode}`)).data.room as RoomState;
    const newHostClient =
      afterFailover.hostGuestId === playerB.guestId ? playerBRecovered : playerC;
    assert.equal(afterFailover.originalHostGuestId, hostA.guestId);
    assert.ok(
      typeof afterFailover.lastEventMessage === 'string' &&
        /host/i.test(afterFailover.lastEventMessage),
      `Failover must notify room via lastEventMessage (got: ${afterFailover.lastEventMessage})`
    );

    // Original Host A rejoins -> joins as normal participant (isHost: false)
    const rejoinHostA = await hostA.request('POST', `/api/rooms/${roomCode}/join`);
    assert.equal(rejoinHostA.status, 200);
    assert.equal(rejoinHostA.data.room.hostGuestId, newHostClient.guestId);
    const hostAParticipant = rejoinHostA.data.room.participants.find(
      (p: any) => p.guestId === hostA.guestId
    );
    assert.equal(hostAParticipant.isHost, false, 'Original host must return as normal participant');
    assert.equal(hostAParticipant.franchiseCode, 'CSK', 'Original host keeps their franchise');
    await hostA.connectWs(roomCode);

    // Original host cannot pause while not host
    const origPauseDenied = await hostA.request('POST', `/api/rooms/${roomCode}/pause`);
    assert.ok(origPauseDenied.status >= 400, 'Original host must not have host powers before handback');

    // New host hands back host to original host
    const handbackRes = await newHostClient.request('POST', `/api/rooms/${roomCode}/transfer-host`, {
      targetGuestId: hostA.guestId,
    });
    assert.equal(handbackRes.status, 200);
    assert.equal(handbackRes.data.room.hostGuestId, hostA.guestId, 'Hand back host must restore Host A');
    console.log('✓ Test 7 passed: Host failover after grace timeout; original host returns normal; Hand back host restores control');

    // =========================================================================
    // TEST 8: All Humans Away -> Auto-Pause -> Return Cancels Expiry (Stays Paused) -> Expiry Deletes Room
    // =========================================================================
    await hostA.request('POST', `/api/rooms/${roomCode}/leave`);
    hostA.disconnectWs();
    await playerBRecovered.request('POST', `/api/rooms/${roomCode}/leave`);
    playerBRecovered.disconnectWs();
    await playerC.request('POST', `/api/rooms/${roomCode}/leave`);
    playerC.disconnectWs();

    const checkAllAway = await hostA.request('GET', `/api/rooms/${roomCode}/check`);
    assert.equal(checkAllAway.data.exists, true);
    assert.equal(checkAllAway.data.status, 'PAUSED', 'Room must auto-pause when all humans are away');

    // Wait 700ms (< 2500ms TTL), then Host A returns -> cancels expiry, stays PAUSED!
    await sleep(700);
    const returnFromAllAway = await hostA.request('POST', `/api/rooms/${roomCode}/join`);
    assert.equal(returnFromAllAway.status, 200);
    assert.equal(returnFromAllAway.data.room.status, 'PAUSED', 'Room must stay PAUSED after returning from all-away');
    assert.equal(returnFromAllAway.data.room.pausedBy, 'ALL_AWAY');
    assert.equal(returnFromAllAway.data.room.allAwayExpiresAt, null, 'Expiry timer must cancel on return');
    await hostA.connectWs(roomCode);

    // Wait 2800ms (> 2500ms TTL) to prove expiry timer was truly cancelled!
    await sleep(2800);
    const stillAlive = await hostA.request('GET', `/api/rooms/${roomCode}`);
    assert.equal(stillAlive.status, 200, 'Room must remain alive after return cancelled expiry');
    assert.equal(stillAlive.data.room.status, 'PAUSED', 'Room must remain PAUSED until host clicks Resume');

    // Host resumes
    const resumeAfterAllAway = await hostA.request('POST', `/api/rooms/${roomCode}/pause`);
    assert.equal(resumeAfterAllAway.status, 200);
    assert.equal(resumeAfterAllAway.data.room.status, 'LIVE');

    // Now Host A leaves again (all 3 are away now) and wait past ROOM_ALL_AWAY_TTL_MS (2500ms) -> room expires!
    await hostA.request('POST', `/api/rooms/${roomCode}/leave`);
    hostA.disconnectWs();
    await waitForCondition(async () => {
      const c = await hostA.request('GET', `/api/rooms/${roomCode}/check`);
      return c.data?.exists === false;
    }, 5000, 200, 'All-away room expiry deletion');
    console.log('✓ Test 8 passed: All-away auto-pause, expiry cancel (stays Paused), host resume, and expiry cleanup');

    // =========================================================================
    // TEST 9: Conduct-Only Host Mode + Late Join ON (AI-only team claim)
    // =========================================================================
    const condCreate = await hostA.request('POST', '/api/rooms', {
      mode: 'MULTIPLAYER',
      dataMode: 'OFFICIAL',
      name: 'Conductor & Late Join Test',
    });
    assert.equal(condCreate.status, 200);
    const condCode = condCreate.data.room.code;

    // Host switches to CONDUCTOR and enables allowLateJoin
    const condSettings = await hostA.request('POST', `/api/rooms/${condCode}/settings`, {
      hostRole: 'CONDUCTOR',
      allowLateJoin: true,
    });
    assert.equal(condSettings.status, 200);
    assert.equal(condSettings.data.room.hostRole, 'CONDUCTOR');
    assert.equal(condSettings.data.room.allowLateJoin, true);

    // Conduct-only host cannot pick a franchise
    const condPickDenied = await hostA.request('POST', `/api/rooms/${condCode}/franchise`, {
      franchiseCode: 'CSK',
    });
    assert.equal(condPickDenied.status, 400, 'Conduct-only host must not be allowed to pick a franchise');

    // Conduct-only host cannot start without at least 1 human franchise manager
    const condStartAlone = await hostA.request('POST', `/api/rooms/${condCode}/start`);
    assert.equal(condStartAlone.status, 400, 'Conduct-only host cannot start with 0 human teams');

    // Player C joins, picks CSK, readies up -> Host A starts auction
    assert.equal((await playerC.request('POST', `/api/rooms/${condCode}/join`)).status, 200);
    assert.equal((await playerC.request('POST', `/api/rooms/${condCode}/franchise`, { franchiseCode: 'CSK' })).status, 200);
    assert.equal((await playerC.request('POST', `/api/rooms/${condCode}/ready`, { isReady: true })).status, 200);

    const condStart = await hostA.request('POST', `/api/rooms/${condCode}/start`);
    assert.equal(condStart.status, 200);
    assert.equal(condStart.data.room.status, 'LIVE');
    await hostA.connectWs(condCode);
    await playerC.connectWs(condCode);

    // Conduct-only host cannot bid, skip, or use /next or /prev
    assert.equal((await hostA.request('POST', `/api/rooms/${condCode}/bid`, {})).status, 400);
    assert.equal(
      (
        await hostA.request('POST', `/api/rooms/${condCode}/skip`, {
          playerId: condStart.data.room.activeLot.player.id,
          lotNumber: condStart.data.room.activeLot.lotNumber,
        })
      ).status,
      400
    );
    assert.equal((await hostA.request('POST', `/api/rooms/${condCode}/next`)).status, 403);
    assert.equal((await hostA.request('POST', `/api/rooms/${condCode}/prev`)).status, 403);

    // Skip counting excludes Conduct-only host: Player C skipping triggers fast resolution immediately!
    const skipOnlyHuman = await playerC.request('POST', `/api/rooms/${condCode}/skip`, {
      playerId: condStart.data.room.activeLot.player.id,
      lotNumber: condStart.data.room.activeLot.lotNumber,
    });
    assert.equal(skipOnlyHuman.status, 200);
    const condLotPhase = skipOnlyHuman.data.room.activeLot.phase;
    assert.ok(
      condLotPhase === 'AI_RESOLVING' ||
        condLotPhase === 'SOLD_REVEAL' ||
        condLotPhase === 'UNSOLD_REVEAL' ||
        skipOnlyHuman.data.room.activeLot.fastResolved === true,
      `Conduct-only host must be excluded from skip counting (got phase=${condLotPhase})`
    );

    // Late Join ON: Stranger D joins mid-auction -> succeeds with no franchise yet
    const lateJoinOn = await strangerD.request('POST', `/api/rooms/${condCode}/join`);
    assert.equal(lateJoinOn.status, 200, 'Late join must succeed when allowLateJoin is true');
    const strangerParticipant = lateJoinOn.data.room.participants.find(
      (p: any) => p.guestId === strangerD.guestId
    );
    assert.equal(strangerParticipant.franchiseCode, null);

    // Stranger D cannot claim Player C's human-owned CSK
    const stealHumanTeam = await strangerD.request('POST', `/api/rooms/${condCode}/franchise`, {
      franchiseCode: 'CSK',
    });
    assert.equal(stealHumanTeam.status, 403, 'Late joiner must NOT be able to claim human-owned team');

    // Player C leaves -> CSK becomes Away-reserved; Stranger D STILL cannot claim CSK!
    await playerC.request('POST', `/api/rooms/${condCode}/leave`);
    playerC.disconnectWs();
    const stealReservedTeam = await strangerD.request('POST', `/api/rooms/${condCode}/franchise`, {
      franchiseCode: 'CSK',
    });
    assert.equal(
      stealReservedTeam.status,
      403,
      'Late joiner must NOT be able to claim Away-reserved team'
    );

    // Stranger D claims unowned AI team GT -> succeeds!
    const claimAiTeam = await strangerD.request('POST', `/api/rooms/${condCode}/franchise`, {
      franchiseCode: 'GT',
    });
    assert.equal(claimAiTeam.status, 200, 'Late joiner must be able to claim an unowned AI team');
    assert.equal(claimAiTeam.data.room.franchises.GT.managerGuestId, strangerD.guestId);
    console.log('✓ Test 9 passed: Conduct-only host restrictions, skip exclusion, and Late Join AI-only team claim');

    // Cleanly end the conductor room
    await hostA.request('POST', `/api/rooms/${condCode}/finish`);

    // =========================================================================
    // TEST 10: Verify REAL data/cricket_arena.db hashes are untouched!
    // =========================================================================
    const hashes = hashRealDbTables();
    assert.equal(
      hashes.franchisesHash,
      EXPECTED_FRANCHISES_HASH,
      `Real franchises table hash changed! Got ${hashes.franchisesHash}`
    );
    assert.equal(
      hashes.playersHash,
      EXPECTED_PLAYERS_HASH,
      `Real players table hash changed! Got ${hashes.playersHash}`
    );
    console.log(
      `✓ Test 10 passed: Real DB untouched (franchises=${hashes.franchisesCount} [${hashes.franchisesHash.slice(0, 12)}…], players=${hashes.playersCount} [${hashes.playersHash.slice(0, 12)}…])`
    );

    console.log('\nALL 10 MULTIPLAYER VERIFICATION TESTS PASSED!');
  } catch (err) {
    console.error('\nTEST FAILED:', err);
    if (serverLogs) {
      console.error('\n--- Test server logs ---\n' + serverLogs.slice(-2000));
    }
    process.exitCode = 1;
  } finally {
    for (const c of clients) {
      c.disconnectWs();
    }
    if (serverProc.pid) {
      try {
        process.kill(-serverProc.pid, 'SIGTERM');
      } catch {
        // already exited
      }
      await sleep(300);
      try {
        process.kill(-serverProc.pid, 'SIGKILL');
      } catch {
        // already exited
      }
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
    process.exit(process.exitCode ?? 0);
  }
}

runSuite();
