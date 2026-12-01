-- Jet Rush v2.2.1 — P0 Identity Isolation & Session Security Migration (Additive, Reversible)
-- Target Database: jetrushdb (SQLite / Cloudflare D1)
-- Migration: 0005_v221_identity_security.sql
-- Preserves 100% of existing players, wallets, inventory, loadouts, runs, leaderboards, and promo records.

-- 1. Add per-player session versioning and revocation timestamp to immutable player_id accounts
ALTER TABLE players ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE players ADD COLUMN token_revoked_before INTEGER NOT NULL DEFAULT 0;

-- 2. Non-unique case-insensitive display_name index for auditability (duplicate display names remain explicitly allowed)
CREATE INDEX IF NOT EXISTS idx_players_display_name_nocase
    ON players (display_name COLLATE NOCASE);

-- 3. Record v2.2.1 security migration idempotently
INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES ('0005', 'v221_identity_security', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

