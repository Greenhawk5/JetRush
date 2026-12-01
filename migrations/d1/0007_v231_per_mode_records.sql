-- Jet Rush v2.3.1 — Per-Mode & Per-Difficulty All-Time Personal Records (Additive, Non-Destructive, Reversible)
-- Target Database: jetrushdb (SQLite / Cloudflare D1)
-- Migration: 0007_v231_per_mode_records.sql
--
-- SAFETY GUARANTEES:
-- 1. Preserves 100% of existing players, player_statistics, verified_runs, leaderboard_entries, wallets, and inventory.
-- 2. Backfills player_mode_records strictly from historical verified_runs rows using their recorded (mode, difficulty).
-- 3. NEVER invents or copies a record into any mode where a player has no recorded verified runs.

CREATE TABLE IF NOT EXISTS player_mode_records (
    player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('standard', 'daily')),
    difficulty TEXT NOT NULL CHECK (difficulty IN ('cadet', 'pilot', 'ace')),
    best_run_id TEXT REFERENCES verified_runs(run_id) ON DELETE SET NULL,
    best_distance INTEGER NOT NULL DEFAULT 0 CHECK (best_distance >= 0),
    best_score INTEGER NOT NULL DEFAULT 0 CHECK (best_score >= 0),
    best_coins INTEGER NOT NULL DEFAULT 0 CHECK (best_coins >= 0),
    best_duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (best_duration_ms >= 0),
    total_runs INTEGER NOT NULL DEFAULT 0 CHECK (total_runs >= 0),
    last_run_at TEXT,
    achieved_at TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (player_id, mode, difficulty)
);

CREATE INDEX IF NOT EXISTS idx_player_mode_records_lookup
    ON player_mode_records (player_id, mode, difficulty);

-- Deterministically backfill each player's true historical personal best per (mode, difficulty) from verified_runs
WITH ranked_runs AS (
    SELECT
        player_id,
        mode,
        difficulty,
        run_id,
        distance,
        score,
        coins,
        duration_ms,
        verified_at,
        ROW_NUMBER() OVER (
            PARTITION BY player_id, mode, difficulty
            ORDER BY distance DESC, duration_ms ASC, verified_at ASC, run_id ASC
        ) AS rn
    FROM verified_runs
),
mode_agg AS (
    SELECT
        player_id,
        mode,
        difficulty,
        COUNT(*) AS total_runs,
        MAX(verified_at) AS last_run_at
    FROM verified_runs
    GROUP BY player_id, mode, difficulty
)
INSERT OR IGNORE INTO player_mode_records (
    player_id, mode, difficulty, best_run_id, best_distance, best_score,
    best_coins, best_duration_ms, total_runs, last_run_at, achieved_at, updated_at
)
SELECT
    r.player_id,
    r.mode,
    r.difficulty,
    r.run_id,
    r.distance,
    r.score,
    r.coins,
    r.duration_ms,
    a.total_runs,
    a.last_run_at,
    r.verified_at,
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM ranked_runs r
JOIN mode_agg a
  ON a.player_id = r.player_id
 AND a.mode = r.mode
 AND a.difficulty = r.difficulty
WHERE r.rn = 1;

INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES ('0007', 'v231_per_mode_records', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

