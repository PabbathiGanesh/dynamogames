# Cricket Arena – Database Backup & Recovery Guide

Cricket Arena stores all persistent data (guest accounts & recovery codes, player records, retained squads, franchise purses, auction rules, admin configuration, completed auction results, and user feedback) in a SQLite database in WAL mode:

- **Primary database:** `data/cricket_arena.db`
- **WAL files (active while running):** `data/cricket_arena.db-wal` and `data/cricket_arena.db-shm`
- **Automated snapshots directory:** `data/backups/`

> **Important:** Never copy `cricket_arena.db` with plain `cp` while the server is under heavy write load without using SQLite's online backup API or checkpointing WAL first.

---

## 1. One-Click Online Backup (Recommended)

Authorized administrators signed in at `/control-room` can click **Create Database Snapshot** inside the **Security & Backups** tab.

This uses SQLite's native online backup API (`db.backup(...)`) to create a consistent point-in-time snapshot inside `data/backups/cricket_arena_backup_<timestamp>.db` with restrictive owner-only file permissions (`chmod 600`) without interrupting live auctions.

---

## 2. Command-Line Online Backup

Run from the project root while the server is running:

```bash
mkdir -p data/backups && chmod 700 data/backups
npx tsx -e '
import Database from "better-sqlite3";
const db = new Database("data/cricket_arena.db");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const target = `data/backups/cricket_arena_${stamp}.db`;
db.backup(target).then(() => {
  console.log("Backup created:", target);
  db.close();
});
'
chmod 600 data/backups/cricket_arena_*.db
```

---

## 3. Restoring a Backup Safely

1. Stop the running Cricket Arena server process.
2. Back up the current database before replacing it:
   ```bash
   cp data/cricket_arena.db data/backups/pre_restore_$(date +%Y%m%d_%H%M%S).db
   ```
3. Remove stale WAL/SHM files and copy the chosen backup into place:
   ```bash
   rm -f data/cricket_arena.db-wal data/cricket_arena.db-shm
   cp data/backups/<your-backup-file>.db data/cricket_arena.db
   chmod 600 data/cricket_arena.db
   ```
4. Restart the server (`npm run start` or `npm run dev`).

---

## 4. Recommended Production Schedule

- **Before every release or CSV import:** Take a manual snapshot via `/control-room` or CLI.
- **Daily automated off-box backup:** Sync `data/backups/` to encrypted cloud object storage (e.g., GCS / S3) via a scheduled cron job and retain at least 14–30 daily snapshots.
- **File permissions:** Keep `data/` at `0700` and `data/*.db` / `data/server.log` at `0600` so only the application service account can read or modify them.

---

## 5. Audited Data Baseline (SHA-256)

Canonical SHA-256 hashes computed over `JSON.stringify` of rows ordered by primary key (`ORDER BY id` for `players`, `ORDER BY code` for `franchises`).

### Current Baseline (Updated 2026-12-09 — Official IPL 2027, verified against `iplt20.com/auction/2027` on 10-12-2026)
- **Authorized changes from prior baseline:**
  - Trade: `Suryansh Shedge` (`PBKS` → `GT`, `traded_player = 1`)
  - Trade: `Gurnoor Singh Brar` (`GT` → `PBKS`, `traded_player = 1`)
  - Purse: `PBKS` updated from `1760` (`₹17.60 Cr`) → `1860` (`₹18.60 Cr`); Marco Jansen remains `WITHDRAWN` (excluded from squad/overseas counts)
  - Purse: `MI` updated from `3225` (`₹32.25 Cr`) → `3025` (`₹30.25 Cr`)
  - Combined 10-franchise purse: `₹295.60 Cr` (`29,560` lakhs); total players: `466` (`282` available, `183` retained, `1` withdrawn)
- **`players` (`466` rows) SHA-256:**
  `07ef8ce919732154296e44ffa3716a76cc911cf18061a36bdd8d4fe1d2f676f8`
- **`franchises` (`10` rows) SHA-256:**
  `393224d4139a7a44c02c0845aaaae63d57783daaeae33a627f0386500127d177`

### Previous Baseline (Pre-Trade)
- **`players` (`466` rows) SHA-256:**
  `a9e6eeddd5aeac7358bc3d7961cc40c7938ca9b4015cb5daea84b9b78b391888`
- **`franchises` (`10` rows) SHA-256:**
  `189a87bffe7ecd395d056b0b9f328e0a369a1db912e9550e2ef2988c32e464bf`

