import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
    loadD1Config,
    unwrapEdgeEnvValue,
    getSafeConfigSummary
} from '../src/server/database/DatabaseConfig.js';
import {
    D1AuthError,
    D1RateLimitError,
    D1ConstraintError,
    D1TimeoutError
} from '../src/server/database/D1Error.js';
import { D1Client } from '../src/server/database/D1Client.js';
import {
    D1Repository,
    getUtcDateKey,
    getIsoUtcWeekKey
} from '../src/server/database/D1Repository.js';
import { PersistentStore } from '../src/server/database.js';
import {
    signPlayerToken,
    verifyPlayerToken,
    sanitizeDisplayName,
    signRunToken,
    sessionStore,
    setValidationLogSilent
} from '../src/server/security.js';
import { handleRequest } from '../src/server/worker.js';
import { simulateRun, RULESET_VERSION } from '../src/shared/SimulationCore.js';
import { CONSTANTS } from '../src/client/config/constants.js';

setValidationLogSilent(true);

/**
 * Faithful transactional in-memory D1 REST simulator for integration tests.
 * Enforces PRIMARY KEY / UNIQUE constraints and atomic batch rollback.
 */
function createTransactionalD1Mock() {
    const state = {
        players: new Map(),
        player_statistics: new Map(),
        verified_runs: new Map(),
        leaderboard_entries: new Map(), // key: `${playerId}|${diff}|${scopeType}|${scopeKey}`
        daily_challenges: new Map(),
        challenge_results: new Map(), // key: `${challengeId}|${playerId}|${diff}`
        outageMode: false
    };

    function execStatement(snap, sql, params) {
        const s = sql.replace(/\s+/g, ' ').trim();

        if (s.startsWith('SELECT 1 AS ok')) {
            return { results: [{ ok: 1 }], success: true, meta: { rows_read: 1, rows_written: 0 } };
        }

        if (s.startsWith('INSERT INTO players')) {
            const [playerId, displayName, identityType, createdAt, updatedAt, lastSeenAt] = params;
            const existing = snap.players.get(playerId);
            if (!existing) {
                snap.players.set(playerId, {
                    player_id: playerId,
                    display_name: displayName,
                    identity_type: identityType,
                    created_at: createdAt,
                    updated_at: updatedAt,
                    last_seen_at: lastSeenAt
                });
            } else {
                if (s.includes('display_name = excluded.display_name')) {
                    existing.display_name = displayName;
                    existing.updated_at = updatedAt;
                }
                existing.last_seen_at = lastSeenAt;
            }
            return { results: [], success: true, meta: { rows_written: 1, changes: 1 } };
        }

        if (s.startsWith('INSERT INTO verified_runs')) {
            const [
                runId, playerId, displayName, challengeId, mode, difficulty,
                distance, coins, score, durationMs, seed, deathCause,
                ticksSimulated, gameVersion, rulesetVersion, replayHash,
                verifiedAt, utcDate, utcWeek
            ] = params;
            if (snap.verified_runs.has(runId)) {
                const err = new Error('UNIQUE constraint failed: verified_runs.run_id');
                err.isConstraint = true;
                throw err;
            }
            snap.verified_runs.set(runId, {
                run_id: runId, player_id: playerId, display_name: displayName,
                challenge_id: challengeId, mode, difficulty, distance, coins, score,
                duration_ms: durationMs, seed, death_cause: deathCause,
                ticks_simulated: ticksSimulated, game_version: gameVersion,
                ruleset_version: rulesetVersion, replay_hash: replayHash,
                verified_at: verifiedAt, utc_date: utcDate, utc_week: utcWeek
            });
            return { results: [], success: true, meta: { rows_written: 1, changes: 1 } };
        }

        if (s.startsWith('INSERT OR IGNORE INTO player_statistics')) {
            const [playerId, updatedAt] = params;
            if (!snap.player_statistics.has(playerId)) {
                snap.player_statistics.set(playerId, {
                    player_id: playerId, total_runs: 0, verified_runs: 0,
                    best_distance: 0, best_score: 0, best_coins_single_run: 0,
                    total_coins: 0, total_distance: 0, total_play_time_ms: 0,
                    last_run_at: null, updated_at: updatedAt
                });
            }
            return { results: [], success: true, meta: { rows_written: 1 } };
        }

        if (s.startsWith('INSERT INTO player_statistics')) {
            const [playerId, dist, score, bestCoins, coins, totalDist, durMs, lastRunAt, updatedAt] = params;
            const cur = snap.player_statistics.get(playerId);
            if (!cur) {
                snap.player_statistics.set(playerId, {
                    player_id: playerId, total_runs: 1, verified_runs: 1,
                    best_distance: dist, best_score: score, best_coins_single_run: bestCoins,
                    total_coins: coins, total_distance: totalDist, total_play_time_ms: durMs,
                    last_run_at: lastRunAt, updated_at: updatedAt
                });
            } else {
                cur.total_runs += 1;
                cur.verified_runs += 1;
                cur.best_distance = Math.max(cur.best_distance, dist);
                cur.best_score = Math.max(cur.best_score, score);
                cur.best_coins_single_run = Math.max(cur.best_coins_single_run, bestCoins);
                cur.total_coins += coins;
                cur.total_distance += totalDist;
                cur.total_play_time_ms += durMs;
                cur.last_run_at = lastRunAt;
                cur.updated_at = updatedAt;
            }
            return { results: [], success: true, meta: { rows_written: 1 } };
        }

        if (s.startsWith('INSERT INTO leaderboard_entries')) {
            const [
                playerId, displayName, difficulty, scopeType, scopeKey,
                runId, distance, coins, score, durationMs, achievedAt, updatedAt
            ] = params;
            const k = `${playerId}|${difficulty}|${scopeType}|${scopeKey}`;
            const cur = snap.leaderboard_entries.get(k);
            if (!cur) {
                snap.leaderboard_entries.set(k, {
                    player_id: playerId, display_name: displayName, difficulty,
                    scope_type: scopeType, scope_key: scopeKey, best_run_id: runId,
                    best_distance: distance, best_coins: coins, best_score: score,
                    duration_ms: durationMs, achieved_at: achievedAt, updated_at: updatedAt
                });
            } else if (distance > cur.best_distance || (distance === cur.best_distance && durationMs < cur.duration_ms)) {
                cur.display_name = displayName;
                cur.best_run_id = runId;
                cur.best_distance = distance;
                cur.best_coins = coins;
                cur.best_score = score;
                cur.duration_ms = durationMs;
                cur.achieved_at = achievedAt;
                cur.updated_at = updatedAt;
            }
            return { results: [], success: true, meta: { rows_written: 1 } };
        }

        if (s.startsWith('UPDATE leaderboard_entries SET display_name')) {
            const [displayName, updatedAt, playerId] = params;
            for (const row of snap.leaderboard_entries.values()) {
                if (row.player_id === playerId) {
                    row.display_name = displayName;
                    row.updated_at = updatedAt;
                }
            }
            return { results: [], success: true, meta: { rows_written: 1 } };
        }

        if (s.startsWith('UPDATE challenge_results SET display_name')) {
            const [displayName, updatedAt, playerId] = params;
            for (const row of snap.challenge_results.values()) {
                if (row.player_id === playerId) {
                    row.display_name = displayName;
                    row.updated_at = updatedAt;
                }
            }
            return { results: [], success: true, meta: { rows_written: 1 } };
        }

        if (s.startsWith('INSERT OR IGNORE INTO daily_challenges')) {
            const [challengeId, utcDate, seed, title, description, rulesJson, version, gameVersion, createdAt] = params;
            if (!snap.daily_challenges.has(challengeId)) {
                snap.daily_challenges.set(challengeId, {
                    challenge_id: challengeId, utc_date: utcDate, seed, title, description,
                    rules_json: rulesJson, version, game_version: gameVersion,
                    source: 'deterministic', created_at: createdAt
                });
            }
            return { results: [], success: true, meta: { rows_written: 1 } };
        }

        if (s.startsWith('INSERT INTO challenge_results')) {
            const [challengeId, playerId, displayName, difficulty, runId, distance, coins, durationMs, achievedAt, updatedAt] = params;
            const k = `${challengeId}|${playerId}|${difficulty}`;
            const cur = snap.challenge_results.get(k);
            if (!cur) {
                snap.challenge_results.set(k, {
                    challenge_id: challengeId, player_id: playerId, display_name: displayName,
                    difficulty, best_run_id: runId, best_distance: distance, best_coins: coins,
                    duration_ms: durationMs, attempts: 1, achieved_at: achievedAt, updated_at: updatedAt
                });
            } else {
                cur.attempts += 1;
                cur.display_name = displayName;
                cur.updated_at = updatedAt;
                if (distance > cur.best_distance || (distance === cur.best_distance && durationMs < cur.duration_ms)) {
                    cur.best_run_id = runId;
                    cur.best_distance = distance;
                    cur.best_coins = coins;
                    cur.duration_ms = durationMs;
                    cur.achieved_at = achievedAt;
                }
            }
            return { results: [], success: true, meta: { rows_written: 1 } };
        }

        if (s.includes('FROM players p LEFT JOIN player_statistics')) {
            const [playerId] = params;
            const p = snap.players.get(playerId);
            if (!p) return { results: [], success: true, meta: { rows_read: 1 } };
            const st = snap.player_statistics.get(playerId) || {};
            return { results: [{ ...p, ...st }], success: true, meta: { rows_read: 2 } };
        }

        if (s.includes('FROM verified_runs WHERE player_id = ? ORDER BY')) {
            const [playerId, limit, offset] = params;
            const list = [...snap.verified_runs.values()]
                .filter(r => r.player_id === playerId)
                .sort((a, b) => b.verified_at.localeCompare(a.verified_at))
                .slice(offset, offset + limit);
            return { results: list, success: true, meta: { rows_read: list.length } };
        }

        if (s.startsWith('SELECT COUNT(*) AS total FROM verified_runs')) {
            const [playerId] = params;
            const total = [...snap.verified_runs.values()].filter(r => r.player_id === playerId).length;
            return { results: [{ total }], success: true, meta: { rows_read: 1 } };
        }

        if (s.includes('FROM leaderboard_entries e WHERE e.player_id = ?')) {
            const [playerId, diff, scopeType, scopeKey] = params;
            const row = snap.leaderboard_entries.get(`${playerId}|${diff}|${scopeType}|${scopeKey}`);
            if (!row) return { results: [], success: true, meta: { rows_read: 1 } };
            let ahead = 0;
            for (const other of snap.leaderboard_entries.values()) {
                if (other.scope_type !== scopeType || other.scope_key !== scopeKey || other.difficulty !== diff) continue;
                if (
                    other.best_distance > row.best_distance ||
                    (other.best_distance === row.best_distance && other.duration_ms < row.duration_ms) ||
                    (other.best_distance === row.best_distance && other.duration_ms === row.duration_ms && other.achieved_at < row.achieved_at) ||
                    (other.best_distance === row.best_distance && other.duration_ms === row.duration_ms && other.achieved_at === row.achieved_at && other.player_id < row.player_id)
                ) {
                    ahead++;
                }
            }
            return { results: [{ ...row, rank: ahead + 1 }], success: true, meta: { rows_read: 1 } };
        }

        if (s.startsWith('SELECT COUNT(*) + 1 AS rank FROM leaderboard_entries')) {
            const [scopeType, scopeKey, diff, dist1, dist2, dur1, dist3, dur2, ach] = params;
            let ahead = 0;
            for (const row of snap.leaderboard_entries.values()) {
                if (row.scope_type !== scopeType || row.scope_key !== scopeKey || row.difficulty !== diff) continue;
                if (
                    row.best_distance > dist1 ||
                    (row.best_distance === dist2 && row.duration_ms < dur1) ||
                    (row.best_distance === dist3 && row.duration_ms === dur2 && row.achieved_at < ach)
                ) {
                    ahead++;
                }
            }
            return { results: [{ rank: ahead + 1 }], success: true, meta: { rows_read: 1 } };
        }

        if (s.startsWith('SELECT COUNT(*) AS total FROM leaderboard_entries')) {
            const [scopeType, scopeKey, diff] = params;
            const total = [...snap.leaderboard_entries.values()]
                .filter(r => r.scope_type === scopeType && r.scope_key === scopeKey && r.difficulty === diff).length;
            return { results: [{ total }], success: true, meta: { rows_read: 1 } };
        }

        if (s.includes('FROM leaderboard_entries WHERE scope_type = ?')) {
            const [scopeType, scopeKey, diff, limit, offset] = params;
            const sorted = [...snap.leaderboard_entries.values()]
                .filter(r => r.scope_type === scopeType && r.scope_key === scopeKey && r.difficulty === diff)
                .sort((a, b) => {
                    if (b.best_distance !== a.best_distance) return b.best_distance - a.best_distance;
                    if (a.duration_ms !== b.duration_ms) return a.duration_ms - b.duration_ms;
                    return a.achieved_at.localeCompare(b.achieved_at);
                });
            return { results: sorted.slice(offset, offset + limit), success: true, meta: { rows_read: sorted.length } };
        }

        if (s.includes('FROM daily_challenges WHERE challenge_id = ?')) {
            const [cid] = params;
            const row = snap.daily_challenges.get(cid);
            return { results: row ? [row] : [], success: true, meta: { rows_read: 1 } };
        }

        return { results: [], success: true, meta: {} };
    }

    function cloneMapOfObjects(m) {
        const out = new Map();
        for (const [k, v] of m.entries()) out.set(k, { ...v });
        return out;
    }

    const fetchImpl = async (_url, init) => {
        if (state.outageMode) {
            throw new Error('ECONNREFUSED simulated D1 outage');
        }
        const body = JSON.parse(init.body);
        // Transactional snapshot so any error rolls back the entire batch atomically
        const snap = {
            players: cloneMapOfObjects(state.players),
            player_statistics: cloneMapOfObjects(state.player_statistics),
            verified_runs: cloneMapOfObjects(state.verified_runs),
            leaderboard_entries: cloneMapOfObjects(state.leaderboard_entries),
            daily_challenges: cloneMapOfObjects(state.daily_challenges),
            challenge_results: cloneMapOfObjects(state.challenge_results)
        };

        try {
            const stmts = Array.isArray(body.batch) ? body.batch : [{ sql: body.sql, params: body.params || [] }];
            const results = stmts.map(st => execStatement(snap, st.sql, st.params || []));
            state.players = snap.players;
            state.player_statistics = snap.player_statistics;
            state.verified_runs = snap.verified_runs;
            state.leaderboard_entries = snap.leaderboard_entries;
            state.daily_challenges = snap.daily_challenges;
            state.challenge_results = snap.challenge_results;
            return new Response(JSON.stringify({ success: true, result: results }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
            });
        } catch (err) {
            return new Response(JSON.stringify({
                success: false,
                errors: [{ code: 7500, message: err.message }]
            }), { status: 400, headers: { 'Content-Type': 'application/json' } });
        }
    };

    return { state, fetchImpl };
}

test('DatabaseConfig unwraps Arvan encrypted JSON environment variables and never exposes secrets', () => {
    assert.equal(unwrapEdgeEnvValue('"cb7541e63581168f1dcb0bba7eb57767"'), 'cb7541e63581168f1dcb0bba7eb57767');
    assert.equal(unwrapEdgeEnvValue('{"value":"75d60d38-b001-48ab-b874-509154fe51e8"}'), '75d60d38-b001-48ab-b874-509154fe51e8');

    const cfg = loadD1Config({
        accountId: '"acc-123"',
        databaseId: 'db-456',
        apiToken: '{"value":"super-secret-token"}'
    });
    assert.equal(cfg.configured, true);
    assert.equal(cfg.accountId, 'acc-123');
    assert.equal(cfg.databaseId, 'db-456');
    assert.equal(cfg.apiToken, 'super-secret-token');

    const summary = getSafeConfigSummary(cfg);
    assert.equal(JSON.stringify(summary).includes('super-secret-token'), false);
    assert.equal(summary.hasApiToken, true);
});

test('D1Client classifies auth, rate-limit, unique constraint, timeout, and retries ONLY read-only queries', async () => {
    const cfg = loadD1Config({
        accountId: 'acc',
        databaseId: 'db',
        apiToken: 'tok',
        maxRetries: 2,
        retryBaseDelayMs: 20
    });

    // 401 Auth Error (no retry)
    let calls = 0;
    const authClient = new D1Client({
        config: cfg,
        fetchImpl: async () => {
            calls++;
            return new Response(JSON.stringify({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }), { status: 401 });
        }
    });
    await assert.rejects(() => authClient.query('SELECT 1'), err => err instanceof D1AuthError && calls === 1);

    // 429 Rate limit -> retries on readOnly: true, succeeds on attempt 2
    calls = 0;
    const retryReadClient = new D1Client({
        config: cfg,
        fetchImpl: async () => {
            calls++;
            if (calls === 1) {
                return new Response(JSON.stringify({ success: false, errors: [{ message: 'Rate limited' }] }), { status: 429 });
            }
            return new Response(JSON.stringify({ success: true, result: [{ results: [{ ok: 1 }], success: true, meta: {} }] }), { status: 200 });
        }
    });
    const okRow = await retryReadClient.queryOne('SELECT 1 AS ok', [], { readOnly: true });
    assert.equal(okRow.ok, 1);
    assert.equal(calls, 2);

    // Non-idempotent batch write (readOnly: false) NEVER retries on 503
    calls = 0;
    const noRetryWriteClient = new D1Client({
        config: cfg,
        fetchImpl: async () => {
            calls++;
            return new Response(JSON.stringify({ success: false, errors: [{ message: 'Service unavailable' }] }), { status: 503 });
        }
    });
    await assert.rejects(() => noRetryWriteClient.batch([{ sql: 'INSERT INTO x VALUES (1)', params: [] }]), () => calls === 1);

    // UNIQUE constraint mapping
    const uniqueClient = new D1Client({
        config: cfg,
        fetchImpl: async () => new Response(JSON.stringify({
            success: false,
            errors: [{ code: 7500, message: 'UNIQUE constraint failed: verified_runs.run_id' }]
        }), { status: 400 })
    });
    await assert.rejects(() => uniqueClient.batch([{ sql: 'INSERT ...', params: [] }]), err => err instanceof D1ConstraintError && err.isUniqueViolation);

    // Timeout mapping
    const timeoutCfg = loadD1Config({ accountId: 'acc', databaseId: 'db', apiToken: 'tok', timeoutMs: 500, maxRetries: 0 });
    const timeoutClient = new D1Client({
        config: timeoutCfg,
        fetchImpl: (_u, init) => new Promise((_res, rej) => {
            init.signal.addEventListener('abort', () => {
                const e = new Error('aborted');
                e.name = 'AbortError';
                rej(e);
            });
        })
    });
    await assert.rejects(() => timeoutClient.query('SELECT 1'), err => err instanceof D1TimeoutError);
});

test('PersistentStore + D1Repository atomic batch persistence, 10x concurrent duplicate rollback, ranking, tie-breaking, pagination & fail-closed outage', async () => {
    const mock = createTransactionalD1Mock();
    const cfg = loadD1Config({ accountId: 'acc', databaseId: 'db', apiToken: 'tok', maxRetries: 0 });
    const client = new D1Client({ config: cfg, fetchImpl: mock.fetchImpl });
    const repo = new D1Repository(client);
    const store = new PersistentStore({ d1Repository: repo, d1Client: client });

    assert.equal(store.isD1Configured(), true);

    const todayChallenge = {
        id: `daily-${getUtcDateKey()}`,
        date: getUtcDateKey(),
        seed: 424242,
        version: 1,
        gameVersion: '1.7.0',
        title: 'SECTOR 7 CONTAINMENT BREACH',
        rules: { mode: 'daily', description: 'Test' }
    };

    // 1. Record 10x concurrent duplicate submissions for the exact same runId (bypassing localReplayStore to test DB atomicity)
    const runPayload = {
        runId: 'r_concurrent_01',
        playerId: 'p_0000000000000001',
        displayName: 'AceOne',
        challengeId: todayChallenge.id,
        mode: 'daily',
        difficulty: 'pilot',
        distance: 1500,
        coins: 40,
        durationMs: 42000,
        seed: 424242,
        deathCause: 'zapper',
        ticksSimulated: 2520,
        rulesetVersion: RULESET_VERSION,
        dailyChallenge: todayChallenge,
        version: '1.7.0'
    };

    // Simulate 10 independent Edge POPs racing on D1 with the same runId
    const results = await Promise.all(
        Array.from({ length: 10 }, () => {
            const popStore = new PersistentStore({ d1Repository: repo, d1Client: client });
            return popStore.recordVerifiedRun(runPayload);
        })
    );

    const successes = results.filter(r => r.success);
    const duplicates = results.filter(r => !r.success && r.code === 'RUN_ALREADY_CONSUMED');
    assert.equal(successes.length, 1, 'Exactly 1 concurrent submission must succeed');
    assert.equal(duplicates.length, 9, 'All 9 racing duplicates must return RUN_ALREADY_CONSUMED');
    assert.equal(successes[0].storage, 'cloudflare_d1');

    // Verify atomic rollback prevented stats inflation (total_runs must be 1, total_coins must be 40)
    const prof = await store.getPlayerProfile('p_0000000000000001');
    assert.equal(prof.profile.stats.totalRuns, 1);
    assert.equal(prof.profile.stats.totalCoins, 40);
    assert.equal(prof.profile.stats.bestDistance, 1500);

    // 2. Lower score for same player updates cumulative stats but preserves higher leaderboard best
    const lowerRes = await store.recordVerifiedRun({
        ...runPayload,
        runId: 'r_lower_02',
        distance: 800,
        coins: 15,
        durationMs: 20000
    });
    assert.equal(lowerRes.success, true);
    const prof2 = await store.getPlayerProfile('p_0000000000000001');
    assert.equal(prof2.profile.stats.totalRuns, 2);
    assert.equal(prof2.profile.stats.totalCoins, 55);
    assert.equal(prof2.profile.stats.bestDistance, 1500);

    // 3. Add two more players for tie-breaking & pagination checks
    await store.recordVerifiedRun({
        ...runPayload,
        runId: 'r_p2_01',
        playerId: 'p_0000000000000002',
        displayName: 'FastTie',
        distance: 1500,
        durationMs: 39000 // Same 1500m, faster duration -> ranks ABOVE AceOne
    });
    await store.recordVerifiedRun({
        ...runPayload,
        runId: 'r_p3_01',
        playerId: 'p_0000000000000003',
        displayName: 'TopPilot',
        distance: 2400,
        durationMs: 61000
    });

    for (const lbType of ['global', 'daily', 'weekly']) {
        const lb = await store.getLeaderboard({ type: lbType, difficulty: 'pilot', limit: 2, offset: 0, playerId: 'p_0000000000000001' });
        assert.equal(lb.success, true);
        assert.equal(lb.source, 'cloudflare_d1');
        assert.equal(lb.total, 3);
        assert.equal(lb.leaderboard.length, 2);
        assert.equal(lb.leaderboard[0].name, 'TopPilot');
        assert.equal(lb.leaderboard[1].name, 'FastTie');
        assert.equal(lb.playerRank.rank, 3, `AceOne should rank #3 on ${lbType} behind FastTie`);

        const page2 = await store.getLeaderboard({ type: lbType, difficulty: 'pilot', limit: 2, offset: 2 });
        assert.equal(page2.leaderboard.length, 1);
        assert.equal(page2.leaderboard[0].name, 'AceOne');
        assert.equal(page2.leaderboard[0].rank, 3);
    }

    // 4. Rename updates leaderboard & invalidates cache
    await store.updatePlayerDisplayName('p_0000000000000001', 'AceRenamed');
    const lbAfterRename = await store.getLeaderboard({ type: 'global', difficulty: 'pilot', limit: 10, offset: 0 });
    assert.equal(lbAfterRename.leaderboard[2].name, 'AceRenamed');

    // 5. Fail-closed on D1 outage (never fabricates rows or claims saved)
    mock.state.outageMode = true;
    const outageRun = await store.recordVerifiedRun({
        ...runPayload,
        runId: 'r_outage_01',
        playerId: 'p_0000000000000001'
    });
    assert.equal(outageRun.success, false);
    assert.equal(outageRun.status, 503);
    assert.equal(outageRun.code, 'PERSISTENCE_UNAVAILABLE');
    assert.equal(outageRun.persistent, false);

    const outageLb = await store.getLeaderboard({ type: 'global', difficulty: 'pilot', bypassCache: true });
    assert.equal(outageLb.success, false);
    assert.equal(outageLb.status, 503);
    assert.deepEqual(outageLb.leaderboard, []);
});

test('Signed Player Identity tokens reject tampering & sanitize Unicode/XSS display names', async () => {
    const pid = 'p_abcdef1234567890abcdef12';
    const token = await signPlayerToken(pid, 'anonymous', 'v1');
    const ok = await verifyPlayerToken(token);
    assert.equal(ok.valid, true);
    assert.equal(ok.payload.playerId, pid);

    // Tamper payload
    const [p, sig] = token.split('.');
    const tampered = `${p.slice(0, -2)}AA.${sig}`;
    const bad = await verifyPlayerToken(tampered);
    assert.equal(bad.valid, false);
    assert.equal(bad.error, 'INVALID_PLAYER_TOKEN');

    // Sanitization & NFC normalization
    assert.equal(sanitizeDisplayName('<script>alert(1)</script>'), 'scriptalert(1)/s');
    assert.equal(sanitizeDisplayName('  کورش\u200B  ۱۲۳  '), 'کورش ۱۲۳');
    assert.equal(sanitizeDisplayName('   ', 'Pilot'), 'Pilot');
});

test('Worker API enforces player auth on /api/player/profile and /api/player/runs', async () => {
    sessionStore.reset();
    const unauthProfile = await handleRequest(new Request('https://example.com/api/player/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'Hacker' })
    }), '');
    assert.equal(unauthProfile.status, 401);

    const unauthRuns = await handleRequest(new Request('https://example.com/api/player/runs', { method: 'GET' }), '');
    assert.equal(unauthRuns.status, 401);

    const sessResp = await handleRequest(new Request('https://example.com/api/player/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'ValidPilot' })
    }), '');
    assert.equal(sessResp.status, 200);
    const sessJson = await sessResp.json();
    assert.ok(sessJson.playerId.startsWith('p_'));
    assert.ok(sessJson.playerToken.includes('.'));

    // Authenticated rename succeeds
    const renameResp = await handleRequest(new Request('https://example.com/api/player/profile', {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            'X-Player-Token': sessJson.playerToken
        },
        body: JSON.stringify({ displayName: 'NewCallSign' })
    }), '');
    assert.equal(renameResp.status, 200);
    const renameJson = await renameResp.json();
    assert.equal(renameJson.profile.displayName, 'NewCallSign');

    // Run start + deterministic replay verification binds to signed playerId
    const nowSec = Math.floor(Date.now() / 1000);
    const runPayloadClaims = {
        runId: 'r_worker_auth_bind_01',
        nonce: 'n_worker_auth_bind_01',
        issuedAt: nowSec - 60,
        issuedAtMs: Date.now() - 60000,
        expiresAt: nowSec + 840,
        challengeId: `daily-${getUtcDateKey()}`,
        challengeSeed: 123456789,
        seed: 123456789,
        difficulty: 'pilot',
        mode: 'daily',
        playerId: sessJson.playerId,
        gameVersion: CONSTANTS.GAME_VERSION,
        rulesetVersion: RULESET_VERSION,
        tokenVersion: 3
    };
    sessionStore.registerIssued(runPayloadClaims);
    const signedRunTok = await signRunToken(runPayloadClaims, 'v1');
    const sim = simulateRun({
        seed: 123456789,
        difficulty: 'pilot',
        replay: { version: 1, tickRate: 60, totalTicks: 2400, initialThrust: false, toggles: [10, 35, 70, 95] }
    });
    // Spoofed/forged playerId in body must be explicitly rejected with 403 IDENTITY_MISMATCH
    const forgedResp = await handleRequest(new Request('https://example.com/api/verify-run', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Player-Token': sessJson.playerToken
        },
        body: JSON.stringify({
            token: signedRunTok,
            runId: runPayloadClaims.runId,
            challengeId: runPayloadClaims.challengeId,
            difficulty: 'pilot',
            gameVersion: CONSTANTS.GAME_VERSION,
            rulesetVersion: RULESET_VERSION,
            playerId: 'p_spoofed_unsigned_id',
            playerName: 'NewCallSign',
            replay: { version: 1, tickRate: 60, totalTicks: sim.deathTick + 1, initialThrust: false, toggles: [10, 35, 70, 95] }
        })
    }), '');
    assert.equal(forgedResp.status, 403);
    const forgedJson = await forgedResp.json();
    assert.equal(forgedJson.error.code, 'IDENTITY_MISMATCH');

    // Clean authenticated request (without forged playerId) succeeds and binds to signed playerId
    const verifyResp = await handleRequest(new Request('https://example.com/api/verify-run', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Player-Token': sessJson.playerToken
        },
        body: JSON.stringify({
            token: signedRunTok,
            runId: runPayloadClaims.runId,
            challengeId: runPayloadClaims.challengeId,
            difficulty: 'pilot',
            gameVersion: CONSTANTS.GAME_VERSION,
            rulesetVersion: RULESET_VERSION,
            playerName: 'NewCallSign',
            replay: { version: 1, tickRate: 60, totalTicks: sim.deathTick + 1, initialThrust: false, toggles: [10, 35, 70, 95] }
        })
    }), '');
    assert.equal(verifyResp.status, 200);
    const verifyJson = await verifyResp.json();
    assert.equal(verifyJson.playerId, sessJson.playerId);
});

test('Production bundle size fits Arvan Edge limit, exposes zero secrets, and preserves v1.6.1 rollback', () => {
    const bundlePath = path.resolve('bundle.js');
    const bundleBytes = fs.statSync(bundlePath).size;
    assert.ok(bundleBytes < 1620 * 1024, `bundle.js (${(bundleBytes / 1024).toFixed(2)} KB) must be < 1620 KB`);

    const html = fs.readFileSync(path.resolve('dist/index.html'), 'utf8');
    for (const secretPattern of ['CF_D1_API_TOKEN', 'ARVAN_EDGE_SECRET', 'arvan_jet_rush_sec_', 'api.cloudflare.com']) {
        assert.equal(html.includes(secretPattern), false, `Client HTML must never contain ${secretPattern}`);
    }

    assert.ok(fs.existsSync(path.resolve('dist/bundle.v1.6.1-release.js')), 'v1.6.1 rollback bundle must remain preserved');
});
