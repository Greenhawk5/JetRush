-- Jet Rush v2.0.0 REBORN — Virtual Economy, Cosmetic Shop, Inventory & Loadout Schema
-- Target Database: jetrushdb (SQLite / Cloudflare D1)
-- Migration: 0003_v200_shop_economy.sql
-- Additive & idempotent: preserves 100% of existing players, verified runs, leaderboards, and earned coins.

-- 1. Authoritative player coin wallet (single source of truth; engine-enforced non-negative balance)
CREATE TABLE IF NOT EXISTS player_wallets (
    player_id TEXT PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
    balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
    lifetime_earned INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_earned >= 0),
    lifetime_spent INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_spent >= 0),
    updated_at TEXT NOT NULL
);

-- 2. Immutable append-only auditable currency transaction ledger
CREATE TABLE IF NOT EXISTS currency_ledger (
    tx_id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
    tx_type TEXT NOT NULL CHECK (tx_type IN ('RUN_REWARD', 'ITEM_PURCHASE', 'REFUND', 'ADMIN_ADJUSTMENT', 'MIGRATION_BACKFILL')),
    amount INTEGER NOT NULL,
    balance_before INTEGER NOT NULL CHECK (balance_before >= 0),
    balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
    ref_id TEXT,
    idempotency_key TEXT NOT NULL UNIQUE,
    metadata_json TEXT,
    created_at TEXT NOT NULL
);

-- 3. Persistent non-consumable cosmetic ownership inventory
CREATE TABLE IF NOT EXISTS player_inventory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    acquired_at TEXT NOT NULL,
    purchase_tx_id TEXT REFERENCES currency_ledger(tx_id),
    acquisition_source TEXT NOT NULL DEFAULT 'shop_purchase' CHECK (acquisition_source IN ('shop_purchase', 'starter_default', 'grant', 'migration')),
    UNIQUE (player_id, item_id)
);

-- 4. Persistent equipped cosmetic loadout per player
CREATE TABLE IF NOT EXISTS player_loadout (
    player_id TEXT PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
    character_skin TEXT NOT NULL DEFAULT 'char_vanguard_default',
    jetpack_skin TEXT NOT NULL DEFAULT 'jp_standard_assault',
    trail_effect TEXT NOT NULL DEFAULT 'trail_cyan_energy',
    environment_theme TEXT NOT NULL DEFAULT 'env_classic_lab',
    npc_pack TEXT NOT NULL DEFAULT 'npc_research_team',
    victory_effect TEXT NOT NULL DEFAULT 'vic_classic_burst',
    updated_at TEXT NOT NULL
);

-- Indexes for fast authenticated economy & audit lookups
CREATE INDEX IF NOT EXISTS idx_currency_ledger_player_time
    ON currency_ledger (player_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_currency_ledger_ref
    ON currency_ledger (ref_id);

CREATE INDEX IF NOT EXISTS idx_player_inventory_player
    ON player_inventory (player_id, acquired_at DESC);

-- =========================================================================
-- SAFE IDEMPOTENT BACKFILL FOR EXISTING PRODUCTION PLAYERS
-- Preserves every historical coin earned prior to v2.0.0 without double-granting.
-- =========================================================================

INSERT OR IGNORE INTO player_wallets (player_id, balance, lifetime_earned, lifetime_spent, updated_at)
SELECT
    p.player_id,
    COALESCE(s.total_coins, 0),
    COALESCE(s.total_coins, 0),
    0,
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM players p
LEFT JOIN player_statistics s ON s.player_id = p.player_id;

INSERT OR IGNORE INTO currency_ledger (
    tx_id, player_id, tx_type, amount, balance_before, balance_after,
    ref_id, idempotency_key, metadata_json, created_at
)
SELECT
    'tx_mig_' || p.player_id,
    p.player_id,
    'MIGRATION_BACKFILL',
    COALESCE(s.total_coins, 0),
    0,
    COALESCE(s.total_coins, 0),
    'migration_0003_v200',
    'migration:v200:' || p.player_id,
    '{"source":"player_statistics.total_coins","version":"2.0.0"}',
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM players p
LEFT JOIN player_statistics s ON s.player_id = p.player_id
WHERE COALESCE(s.total_coins, 0) > 0;

INSERT OR IGNORE INTO player_loadout (
    player_id, character_skin, jetpack_skin, trail_effect,
    environment_theme, npc_pack, victory_effect, updated_at
)
SELECT
    p.player_id,
    'char_vanguard_default',
    'jp_standard_assault',
    'trail_cyan_energy',
    'env_classic_lab',
    'npc_research_team',
    'vic_classic_burst',
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM players p;

-- Record migration version idempotently
INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES ('0003', 'v200_shop_economy', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

