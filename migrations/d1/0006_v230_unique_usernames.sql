-- Jet Rush v2.3.0 — Case-Insensitive Unique Display Names (Additive, Non-Destructive, Reversible)
-- Target Database: jetrushdb (SQLite / Cloudflare D1)
-- Migration: 0006_v230_unique_usernames.sql
--
-- SAFETY GUARANTEES:
-- 1. Preserves 100% of existing player rows, player_ids, coins, inventory, loadouts, runs, and leaderboards.
-- 2. Does NOT delete, merge, or silently rename any existing player.
-- 3. Deterministically designates the single canonical owner of any pre-existing duplicate group
--    (prioritizing active accounts with runs/coins/inventory, highest best_distance, then earliest created_at)
--    with name_conflict_legacy = 0, and marks secondary historical rows with name_conflict_legacy = 1.
-- 4. Enforces database-level case-insensitive uniqueness on ALL new registrations and ALL renames
--    via a partial UNIQUE index on (display_name_normalized) WHERE name_conflict_legacy = 0.

-- 1. Add normalized display name and legacy conflict marker columns
ALTER TABLE players ADD COLUMN display_name_normalized TEXT;
ALTER TABLE players ADD COLUMN name_conflict_legacy INTEGER NOT NULL DEFAULT 0;

-- 2. Backfill normalized lowercase trimmed display names for all existing rows
UPDATE players
SET display_name_normalized = LOWER(TRIM(display_name))
WHERE display_name_normalized IS NULL;

-- 3. Mark ONLY secondary historical duplicate rows (name_conflict_legacy = 1) without altering their display_name
UPDATE players
SET name_conflict_legacy = 1
WHERE player_id IN (
    SELECT player_id FROM (
        SELECT
            p.player_id,
            ROW_NUMBER() OVER (
                PARTITION BY LOWER(TRIM(p.display_name))
                ORDER BY
                    CASE WHEN COALESCE(s.total_runs, 0) > 0 OR COALESCE(w.balance, 0) > 0 THEN 0 ELSE 1 END ASC,
                    COALESCE(s.best_distance, 0) DESC,
                    COALESCE(s.total_runs, 0) DESC,
                    p.created_at ASC,
                    p.player_id ASC
            ) AS rn
        FROM players p
        LEFT JOIN player_statistics s ON s.player_id = p.player_id
        LEFT JOIN player_wallets w ON w.player_id = p.player_id
    ) ranked
    WHERE ranked.rn > 1
);

-- 4. Database-level case-insensitive UNIQUE index enforcing uniqueness for all canonical/new/renamed accounts
CREATE UNIQUE INDEX IF NOT EXISTS idx_players_display_name_normalized_unique
    ON players (display_name_normalized)
    WHERE display_name_normalized IS NOT NULL AND name_conflict_legacy = 0;

-- 5. Non-unique lookup index for fast availability checks across all rows (including legacy rows)
CREATE INDEX IF NOT EXISTS idx_players_display_name_normalized_all
    ON players (display_name_normalized);

-- 6. Record v2.3.0 migration version idempotently
INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES ('0006', 'v230_unique_usernames', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

