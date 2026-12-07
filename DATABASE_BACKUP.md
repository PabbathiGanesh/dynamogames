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
