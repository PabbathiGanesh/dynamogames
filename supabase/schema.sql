-- Cricket Arena – IPL Auction 2027
-- Production PostgreSQL / Supabase Schema (Phase 2B Stage 2)
--
-- Aligned 1:1 with the authoritative SQLite database (data/cricket_arena.db)
-- and server/db/postgresAdapter.ts.
--
-- Design guarantees:
--   1. Pure DDL only (zero hardcoded seed rows so initial SQLite-to-PostgreSQL
--      migration starts from a verified empty destination without conflicts).
--   2. Preserves all 8 core tables, columns, relationships, and exact domain values
--      (including 'Not Specified' roles, 'Associate'/'Not Specified' capped statuses,
--      zero base prices for retained players, DD/MM/YYYY text DOBs, and JSONB payloads).
--   3. Server-side access only: enables Row Level Security with no anon/authenticated
--      policies and revokes client role privileges when Supabase roles exist.
--   4. Does NOT include active_rooms (deferred to Phase 2C).
--
-- Recommended fresh PostgreSQL initialization order:
--   Step 1: Apply this file (supabase/schema.sql) to the empty PostgreSQL database.
--   Step 2: Run scripts/migrate-sqlite-to-postgres.ts against the empty database.
--   Step 3: Start the application with DATABASE_URL configured.

-- ================= 1. DATABASE METADATA =================
CREATE TABLE IF NOT EXISTS public.db_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- ================= 2. IPL FRANCHISES =================
CREATE TABLE IF NOT EXISTS public.franchises (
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

-- ================= 3. CONFIGURABLE AUCTION RULES (SINGLETON) =================
CREATE TABLE IF NOT EXISTS public.auction_rules (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  max_squad_size INTEGER NOT NULL DEFAULT 25,
  max_overseas INTEGER NOT NULL DEFAULT 8,
  countdown_seconds INTEGER NOT NULL DEFAULT 10,
  min_squad_size INTEGER NOT NULL DEFAULT 18,
  bid_increment_low_lakhs INTEGER NOT NULL DEFAULT 10,
  bid_increment_mid_lakhs INTEGER NOT NULL DEFAULT 25,
  bid_increment_high_lakhs INTEGER NOT NULL DEFAULT 50,
  ai_decision_speed_ms INTEGER NOT NULL DEFAULT 1400
);

-- ================= 4. ADMIN CONFIGURATION (SINGLETON) =================
CREATE TABLE IF NOT EXISTS public.admin_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ================= 5. GUEST IDENTITIES =================
CREATE TABLE IF NOT EXISTS public.guests (
  guest_id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  recovery_code_hash TEXT NOT NULL UNIQUE,
  session_token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ================= 6. PLAYER DATABASE =================
CREATE TABLE IF NOT EXISTS public.players (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  image_url TEXT NOT NULL,
  country TEXT NOT NULL,
  is_overseas BOOLEAN NOT NULL DEFAULT FALSE,
  role TEXT NOT NULL CHECK (
    role IN ('Batter', 'Bowler', 'All-rounder', 'Wicketkeeper-batter', 'Not Specified')
  ),
  official_specialism TEXT NOT NULL DEFAULT '',
  batting_style TEXT NOT NULL DEFAULT '',
  bowling_style TEXT NOT NULL DEFAULT '',
  capped_status TEXT NOT NULL CHECK (
    capped_status IN ('Capped', 'Uncapped', 'Associate', 'Not Specified')
  ),
  base_price_lakhs INTEGER NOT NULL CHECK (base_price_lakhs >= 0),
  status TEXT NOT NULL CHECK (
    status IN ('AVAILABLE', 'RETAINED', 'WITHDRAWN', 'SOLD', 'UNSOLD')
  ),
  previous_franchise TEXT REFERENCES public.franchises(code) ON DELETE SET NULL,
  retained_franchise TEXT REFERENCES public.franchises(code) ON DELETE SET NULL,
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
    data_source IN (
      'OFFICIAL_PDF',
      'OFFICIAL_RETENTION_CSV',
      'CUSTOM_WITHDRAWN',
      'SIMULATOR_SAMPLE',
      'CSV_IMPORT',
      'ADMIN_CUSTOM'
    )
  )
);

-- ================= 7. COMPLETED AUCTIONS =================
CREATE TABLE IF NOT EXISTS public.completed_auctions (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL,
  room_name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('SOLO', 'MULTIPLAYER')),
  completed_at TIMESTAMPTZ NOT NULL,
  total_players_sold INTEGER NOT NULL,
  total_players_unsold INTEGER NOT NULL,
  total_spend_lakhs INTEGER NOT NULL,
  top_buy_player_name TEXT,
  top_buy_franchise TEXT REFERENCES public.franchises(code) ON DELETE SET NULL,
  top_buy_price_lakhs INTEGER NOT NULL DEFAULT 0,
  payload_json JSONB NOT NULL
);

-- ================= 8. COMPLETED AUCTION SQUADS =================
CREATE TABLE IF NOT EXISTS public.completed_auction_squads (
  id BIGSERIAL PRIMARY KEY,
  auction_id TEXT NOT NULL REFERENCES public.completed_auctions(id) ON DELETE CASCADE,
  franchise_code TEXT NOT NULL REFERENCES public.franchises(code) ON DELETE RESTRICT,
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

-- ================= INDEXES =================
CREATE INDEX IF NOT EXISTS idx_players_status_serial
  ON public.players (status, serial_number);

CREATE INDEX IF NOT EXISTS idx_players_retained_franchise
  ON public.players (retained_franchise)
  WHERE status = 'RETAINED';

CREATE INDEX IF NOT EXISTS idx_players_data_source
  ON public.players (data_source);

CREATE INDEX IF NOT EXISTS idx_completed_auctions_completed_at
  ON public.completed_auctions (completed_at DESC);

CREATE INDEX IF NOT EXISTS idx_completed_auction_squads_auction_id
  ON public.completed_auction_squads (auction_id);

CREATE INDEX IF NOT EXISTS idx_completed_auction_squads_franchise
  ON public.completed_auction_squads (franchise_code);

CREATE INDEX IF NOT EXISTS idx_guests_session_token_hash
  ON public.guests (session_token_hash);

CREATE INDEX IF NOT EXISTS idx_guests_recovery_code_hash
  ON public.guests (recovery_code_hash);

-- ================= SERVER-SIDE ACCESS POSTURE (RLS) =================
-- All Cricket Arena database traffic runs server-side over DATABASE_URL.
-- Enabling RLS with no anon/authenticated policies prevents direct browser
-- PostgREST access while preserving full server-side access.
ALTER TABLE public.db_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.franchises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.completed_auctions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.completed_auction_squads ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE
      public.db_meta,
      public.franchises,
      public.auction_rules,
      public.admin_config,
      public.guests,
      public.players,
      public.completed_auctions,
      public.completed_auction_squads
    FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE
      public.db_meta,
      public.franchises,
      public.auction_rules,
      public.admin_config,
      public.guests,
      public.players,
      public.completed_auctions,
      public.completed_auction_squads
    FROM authenticated;
  END IF;
END
$$;
