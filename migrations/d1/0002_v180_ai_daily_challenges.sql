-- Jet Rush v1.8.0 — Phase 4 Additive D1 Migration (AI Daily Challenge System)
-- Target Database: jetrushdb (SQLite / Cloudflare D1)
-- Migration: 0002_v180_ai_daily_challenges.sql
-- Preserves all existing Phase 3 tables and data.

-- 1. Extend daily_challenges with canonical publication, narrative, and AI/fallback audit metadata
ALTER TABLE daily_challenges ADD COLUMN flavor_text TEXT NOT NULL DEFAULT '';
ALTER TABLE daily_challenges ADD COLUMN difficulty TEXT NOT NULL DEFAULT 'pilot';
ALTER TABLE daily_challenges ADD COLUMN ruleset_version TEXT NOT NULL DEFAULT '1.6.1-r1';
ALTER TABLE daily_challenges ADD COLUMN publication_status TEXT NOT NULL DEFAULT 'published';
ALTER TABLE daily_challenges ADD COLUMN generation_source TEXT NOT NULL DEFAULT 'deterministic';
ALTER TABLE daily_challenges ADD COLUMN fallback_reason TEXT;
ALTER TABLE daily_challenges ADD COLUMN published_at TEXT;
ALTER TABLE daily_challenges ADD COLUMN expires_at TEXT;
ALTER TABLE daily_challenges ADD COLUMN prompt_version TEXT;
ALTER TABLE daily_challenges ADD COLUMN model_identifier TEXT;

UPDATE daily_challenges
SET published_at = COALESCE(published_at, created_at),
    expires_at = COALESCE(expires_at, utc_date || 'T23:59:59.999Z');

-- 2. Persistent AI generation ledger (enforces max 1 paid attempt per UTC day at DB level)
CREATE TABLE IF NOT EXISTS ai_generation_ledger (
    utc_date TEXT PRIMARY KEY,
    utc_month TEXT NOT NULL,
    claim_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('claimed', 'succeeded', 'failed', 'budget_blocked')),
    model_identifier TEXT NOT NULL,
    prompt_version TEXT NOT NULL,
    attempted_at TEXT NOT NULL,
    completed_at TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
    output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
    total_tokens INTEGER NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
    estimated_cost_usd REAL,
    fallback_reason TEXT,
    http_status INTEGER
);

-- 3. Indexes for monthly budget counting and challenge history pagination
CREATE INDEX IF NOT EXISTS idx_ai_ledger_month
    ON ai_generation_ledger (utc_month, status);

CREATE INDEX IF NOT EXISTS idx_daily_challenges_date_desc
    ON daily_challenges (utc_date DESC);

-- 4. Record Phase 4 migration version idempotently
INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES ('0002', 'v180_ai_daily_challenges', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

