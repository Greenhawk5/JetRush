-- Jet Rush v1.7.0 — Production Cloudflare D1 Initial Schema Migration
-- Target Database: jetrushdb (SQLite / Cloudflare D1)
-- Migration: 0001_v170_initial_schema.sql

-- 1. Schema migration ledger (application-level audit trail alongside Wrangler d1_migrations)
CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
);

-- 2. Persistent player profiles (server-signed anonymous identity, future-ready for auth upgrade)
CREATE TABLE IF NOT EXISTS players (
    player_id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL CHECK (length(display_name) >= 1 AND length(display_name) <= 16),
    identity_type TEXT NOT NULL DEFAULT 'anonymous' CHECK (identity_type IN ('anonymous', 'authenticated')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
);

-- 3. Persistent lifetime player statistics (atomically updated on every verified run)
CREATE TABLE IF NOT EXISTS player_statistics (
    player_id TEXT PRIMARY KEY REFERENCES players(player_id) ON DELETE CASCADE,
    total_runs INTEGER NOT NULL DEFAULT 0 CHECK (total_runs >= 0),
    verified_runs INTEGER NOT NULL DEFAULT 0 CHECK (verified_runs >= 0),
    best_distance INTEGER NOT NULL DEFAULT 0 CHECK (best_distance >= 0),
    best_score INTEGER NOT NULL DEFAULT 0 CHECK (best_score >= 0),
    best_coins_single_run INTEGER NOT NULL DEFAULT 0 CHECK (best_coins_single_run >= 0),
    total_coins INTEGER NOT NULL DEFAULT 0 CHECK (total_coins >= 0),
    total_distance INTEGER NOT NULL DEFAULT 0 CHECK (total_distance >= 0),
    total_play_time_ms INTEGER NOT NULL DEFAULT 0 CHECK (total_play_time_ms >= 0),
    last_run_at TEXT,
    updated_at TEXT NOT NULL
);

-- 4. Authoritative verified runs ledger (run_id PRIMARY KEY enforces global anti-replay atomicity)
CREATE TABLE IF NOT EXISTS verified_runs (
    run_id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
    display_name TEXT NOT NULL CHECK (length(display_name) >= 1 AND length(display_name) <= 16),
    challenge_id TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'daily' CHECK (mode IN ('daily', 'standard')),
    difficulty TEXT NOT NULL CHECK (difficulty IN ('cadet', 'pilot', 'ace')),
    distance INTEGER NOT NULL CHECK (distance >= 0),
    coins INTEGER NOT NULL CHECK (coins >= 0),
    score INTEGER NOT NULL CHECK (score >= 0),
    duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0),
    seed INTEGER NOT NULL,
    death_cause TEXT NOT NULL DEFAULT 'unknown',
    ticks_simulated INTEGER NOT NULL DEFAULT 0 CHECK (ticks_simulated >= 0),
    game_version TEXT NOT NULL,
    ruleset_version TEXT NOT NULL,
    replay_hash TEXT,
    verified_at TEXT NOT NULL,
    utc_date TEXT NOT NULL,
    utc_week TEXT NOT NULL
);

-- 5. Materialized persistent leaderboard entries (one best row per player + difficulty + scope)
CREATE TABLE IF NOT EXISTS leaderboard_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
    display_name TEXT NOT NULL CHECK (length(display_name) >= 1 AND length(display_name) <= 16),
    difficulty TEXT NOT NULL CHECK (difficulty IN ('cadet', 'pilot', 'ace')),
    scope_type TEXT NOT NULL CHECK (scope_type IN ('global', 'daily', 'weekly')),
    scope_key TEXT NOT NULL,
    best_run_id TEXT NOT NULL REFERENCES verified_runs(run_id) ON DELETE CASCADE,
    best_distance INTEGER NOT NULL CHECK (best_distance >= 0),
    best_coins INTEGER NOT NULL CHECK (best_coins >= 0),
    best_score INTEGER NOT NULL CHECK (best_score >= 0),
    duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0),
    achieved_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (player_id, difficulty, scope_type, scope_key)
);

-- 6. Daily challenges catalog (deterministic in v1.7.0; future-ready for AI/curated metadata)
CREATE TABLE IF NOT EXISTS daily_challenges (
    challenge_id TEXT PRIMARY KEY,
    utc_date TEXT NOT NULL UNIQUE,
    seed INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    rules_json TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    game_version TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'deterministic' CHECK (source IN ('deterministic', 'ai_generated', 'curated')),
    created_at TEXT NOT NULL
);

-- 7. Daily challenge per-player best results
CREATE TABLE IF NOT EXISTS challenge_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    challenge_id TEXT NOT NULL REFERENCES daily_challenges(challenge_id) ON DELETE CASCADE,
    player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
    display_name TEXT NOT NULL CHECK (length(display_name) >= 1 AND length(display_name) <= 16),
    difficulty TEXT NOT NULL CHECK (difficulty IN ('cadet', 'pilot', 'ace')),
    best_run_id TEXT NOT NULL REFERENCES verified_runs(run_id) ON DELETE CASCADE,
    best_distance INTEGER NOT NULL CHECK (best_distance >= 0),
    best_coins INTEGER NOT NULL CHECK (best_coins >= 0),
    duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0),
    attempts INTEGER NOT NULL DEFAULT 1 CHECK (attempts >= 1),
    achieved_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (challenge_id, player_id, difficulty)
);

-- Composite indexes for zero-full-scan hot queries
CREATE INDEX IF NOT EXISTS idx_players_last_seen
    ON players (last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_verified_runs_player_time
    ON verified_runs (player_id, verified_at DESC);

CREATE INDEX IF NOT EXISTS idx_verified_runs_date_diff
    ON verified_runs (utc_date, difficulty, distance DESC);

CREATE INDEX IF NOT EXISTS idx_leaderboard_rank
    ON leaderboard_entries (scope_type, scope_key, difficulty, best_distance DESC, duration_ms ASC, achieved_at ASC);

CREATE INDEX IF NOT EXISTS idx_leaderboard_player
    ON leaderboard_entries (player_id, scope_type, scope_key);

CREATE INDEX IF NOT EXISTS idx_challenge_results_rank
    ON challenge_results (challenge_id, difficulty, best_distance DESC, duration_ms ASC, achieved_at ASC);

-- Record initial schema version idempotently
INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES ('0001', 'v170_initial_schema', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

