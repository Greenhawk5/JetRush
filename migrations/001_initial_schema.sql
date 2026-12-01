-- Migration: 001_initial_schema.sql
-- Description: Jet Rush Initial PostgreSQL Schema for Persistent Leaderboard & Replay Protection
-- Target: ArvanCloud DBaaS (PostgreSQL 16 / 17)

BEGIN;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Consumed Run Tokens Table (Single-use Anti-Replay Store)
CREATE TABLE IF NOT EXISTS consumed_run_tokens (
    run_id VARCHAR(64) PRIMARY KEY,
    challenge_id VARCHAR(64) NOT NULL,
    player_id VARCHAR(64) NOT NULL,
    consumed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tokens_expires_at ON consumed_run_tokens (expires_at);

-- 2. Daily Challenges Table
CREATE TABLE IF NOT EXISTS daily_challenges (
    challenge_id VARCHAR(64) PRIMARY KEY,
    challenge_date DATE UNIQUE NOT NULL,
    seed BIGINT NOT NULL,
    title VARCHAR(64) NOT NULL,
    description TEXT NOT NULL,
    rules JSONB NOT NULL DEFAULT '{}'::jsonb,
    game_version VARCHAR(16) NOT NULL DEFAULT '1.0.0',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL
);

-- 3. Leaderboard Runs Table (Persistent Global Rankings)
CREATE TABLE IF NOT EXISTS leaderboard_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id VARCHAR(64) UNIQUE NOT NULL REFERENCES consumed_run_tokens(run_id) ON DELETE CASCADE,
    player_id VARCHAR(64) NOT NULL,
    display_name VARCHAR(24) NOT NULL,
    score INT NOT NULL CHECK (score >= 0),
    distance INT NOT NULL CHECK (distance >= 0),
    coins_collected INT NOT NULL DEFAULT 0 CHECK (coins_collected >= 0),
    duration_ms INT NOT NULL CHECK (duration_ms > 0),
    challenge_id VARCHAR(64) NOT NULL DEFAULT 'daily',
    challenge_seed BIGINT NOT NULL,
    game_version VARCHAR(16) NOT NULL DEFAULT '1.0.0',
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_global 
ON leaderboard_runs (distance DESC, duration_ms ASC, verified_at ASC);

CREATE INDEX IF NOT EXISTS idx_leaderboard_daily 
ON leaderboard_runs (challenge_id, distance DESC, duration_ms ASC);

CREATE INDEX IF NOT EXISTS idx_leaderboard_player 
ON leaderboard_runs (player_id, distance DESC);

-- 4. Atomic Function: record_verified_run
CREATE OR REPLACE FUNCTION record_verified_run(
    p_run_id VARCHAR(64),
    p_challenge_id VARCHAR(64),
    p_player_id VARCHAR(64),
    p_expires_at TIMESTAMPTZ,
    p_display_name VARCHAR(24),
    p_distance INT,
    p_coins INT,
    p_duration_ms INT,
    p_seed BIGINT,
    p_version VARCHAR(16)
) RETURNS JSONB AS $$
DECLARE
    v_token_consumed BOOLEAN;
    v_leaderboard_id UUID;
    v_rank INT;
BEGIN
    INSERT INTO consumed_run_tokens (run_id, challenge_id, player_id, expires_at)
    VALUES (p_run_id, p_challenge_id, p_player_id, p_expires_at)
    ON CONFLICT (run_id) DO NOTHING;

    GET DIAGNOSTICS v_token_consumed = ROW_COUNT;

    IF v_token_consumed = FALSE THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'RUN_ALREADY_CONSUMED',
            'message', 'Run session token has already been submitted and consumed.'
        );
    END IF;

    INSERT INTO leaderboard_runs (
        run_id, player_id, display_name, score, distance, coins_collected,
        duration_ms, challenge_id, challenge_seed, game_version
    ) VALUES (
        p_run_id, p_player_id, p_display_name, p_distance, p_distance, p_coins,
        p_duration_ms, p_challenge_id, p_seed, p_version
    ) RETURNING id INTO v_leaderboard_id;

    SELECT COUNT(*) + 1 INTO v_rank
    FROM leaderboard_runs
    WHERE challenge_id = p_challenge_id 
      AND (distance > p_distance OR (distance = p_distance AND duration_ms < p_duration_ms));

    RETURN jsonb_build_object(
        'success', true,
        'code', 'VERIFIED_AND_RECORDED',
        'runId', p_run_id,
        'rank', v_rank,
        'distance', p_distance,
        'coins', p_coins
    );
END;
$$ LANGUAGE plpgsql;

COMMIT;

