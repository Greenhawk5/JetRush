-- Jet Rush v2.0.1 — Secure Promo Code Redemption System
-- Target Database: jetrushdb (SQLite / Cloudflare D1)
-- Migration: 0004_v201_promo_codes.sql
-- Strictly additive & idempotent: preserves 100% of existing players, runs, wallets, ledger, inventory, and loadouts.

-- 1. Promotional campaigns (stores ONLY HMAC-SHA256 code_hash, NEVER plaintext codes)
CREATE TABLE IF NOT EXISTS promo_codes (
    promo_id TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL UNIQUE,
    campaign_name TEXT NOT NULL DEFAULT 'Jet Rush Promotion',
    reward_type TEXT NOT NULL DEFAULT 'CURRENCY' CHECK (reward_type IN ('CURRENCY', 'COSMETIC_ITEM')),
    reward_amount INTEGER NOT NULL CHECK (reward_amount > 0),
    reward_item_id TEXT,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    max_redemptions INTEGER CHECK (max_redemptions IS NULL OR max_redemptions > 0),
    redeemed_count INTEGER NOT NULL DEFAULT 0 CHECK (
        redeemed_count >= 0 AND (max_redemptions IS NULL OR redeemed_count <= max_redemptions)
    ),
    starts_at TEXT,
    expires_at TEXT,
    created_at TEXT NOT NULL
);

-- 2. Immutable per-player redemption log (engine-enforced single redemption per player per promo)
CREATE TABLE IF NOT EXISTS promo_redemptions (
    redemption_id TEXT PRIMARY KEY,
    promo_id TEXT NOT NULL REFERENCES promo_codes(promo_id) ON DELETE CASCADE,
    player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
    reward_amount INTEGER NOT NULL CHECK (reward_amount > 0),
    ledger_tx_id TEXT REFERENCES currency_ledger(tx_id),
    redeemed_at TEXT NOT NULL,
    UNIQUE (promo_id, player_id)
);

-- Indexes for fast active lookup and redemption auditing
CREATE INDEX IF NOT EXISTS idx_promo_codes_active_window
    ON promo_codes (is_active, starts_at, expires_at);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_player
    ON promo_redemptions (player_id, redeemed_at DESC);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_promo
    ON promo_redemptions (promo_id, redeemed_at DESC);

-- Record migration version idempotently
INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES ('0004', 'v201_promo_codes', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

