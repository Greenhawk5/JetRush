// Jet Rush v1.7.0 — Production Cloudflare D1 Domain Repository
// Encapsulates atomic verified-run persistence, player profiles/stats, leaderboards, and daily challenges.

import { DEFAULT_LOADOUT, getDefaultItemIds, normalizeLoadout } from '../../shared/CosmeticCatalog.js';

export function getUtcDateKey(dateInput = new Date()) {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    return d.toISOString().split('T')[0];
}

export function getIsoUtcWeekKey(dateInput = new Date()) {
    const d = dateInput instanceof Date ? new Date(dateInput.getTime()) : new Date(dateInput);
    const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const dayNum = utc.getUTCDay() || 7; // Mon=1 .. Sun=7
    utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
    return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export const SUPPORTED_RUN_MODES = ['standard', 'daily'];
export const SUPPORTED_DIFFICULTIES = ['cadet', 'pilot', 'ace'];

export function normalizeRunMode(mode) {
    return String(mode || '').toLowerCase() === 'daily' ? 'daily' : 'standard';
}

export function normalizeDifficulty(difficulty) {
    const d = String(difficulty || '').toLowerCase();
    if (d === 'cadet' || d === 'pilot' || d === 'ace') {
        return d;
    }
    return 'pilot';
}

export function createEmptyModeRecords() {
    return {
        standard: { cadet: 0, pilot: 0, ace: 0 },
        daily: { cadet: 0, pilot: 0, ace: 0 }
    };
}

export function normalizeModeRecords(raw) {
    const out = createEmptyModeRecords();
    if (!raw || typeof raw !== 'object') return out;
    for (const m of SUPPORTED_RUN_MODES) {
        const srcMode = raw[m];
        if (!srcMode || typeof srcMode !== 'object') continue;
        for (const d of SUPPORTED_DIFFICULTIES) {
            const val = Number(srcMode[d]);
            if (Number.isFinite(val) && val > 0) {
                out[m][d] = Math.floor(val);
            }
        }
    }
    return out;
}

export function normalizeLeaderboardType(type) {
    if (type === 'global' || type === 'daily' || type === 'weekly') {
        return type;
    }
    return 'global';
}

export function resolveScopeKey(type, { date = null, week = null, challengeId = null, now = new Date() } = {}) {
    if (type === 'global') return 'all';
    if (type === 'daily') {
        if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return date;
        }
        if (typeof challengeId === 'string' && /^daily-(\d{4}-\d{2}-\d{2})$/.test(challengeId)) {
            return challengeId.slice(6);
        }
        return getUtcDateKey(now);
    }
    if (type === 'weekly') {
        if (typeof week === 'string' && /^\d{4}-W\d{2}$/.test(week)) {
            return week;
        }
        return getIsoUtcWeekKey(now);
    }
    return 'all';
}

export class D1Repository {
    constructor(d1Client) {
        this.client = d1Client;
    }

    isConfigured() {
        return Boolean(this.client && this.client.isConfigured());
    }

    async findDisplayNameOwner(normalizedName) {
        if (!normalizedName) return null;
        try {
            const row = await this.client.queryOne(
                `SELECT player_id FROM players WHERE display_name_normalized = ? LIMIT 1`,
                [normalizedName],
                { readOnly: true }
            );
            return row ? row.player_id : null;
        } catch (err) {
            if (err && /no such column/i.test(String(err.message || ''))) {
                const row = await this.client.queryOne(
                    `SELECT player_id FROM players WHERE LOWER(TRIM(display_name)) = ? LIMIT 1`,
                    [normalizedName],
                    { readOnly: true }
                );
                return row ? row.player_id : null;
            }
            throw err;
        }
    }

    async ensurePlayer(playerId, displayName, identityType = 'anonymous', nowIso = new Date().toISOString()) {
        const normName = String(displayName || '').trim().toLowerCase();
        await this.client.batch([
            {
                sql: `INSERT INTO players (player_id, display_name, identity_type, created_at, updated_at, last_seen_at, display_name_normalized, name_conflict_legacy)
                      VALUES (?, ?, ?, ?, ?, ?, ?, 0)
                      ON CONFLICT(player_id) DO UPDATE SET
                        last_seen_at = excluded.last_seen_at`,
                params: [playerId, displayName, identityType, nowIso, nowIso, nowIso, normName]
            },
            {
                sql: `INSERT OR IGNORE INTO player_statistics (
                        player_id, total_runs, verified_runs, best_distance, best_score,
                        best_coins_single_run, total_coins, total_distance, total_play_time_ms,
                        last_run_at, updated_at
                      ) VALUES (?, 0, 0, 0, 0, 0, 0, 0, 0, NULL, ?)`,
                params: [playerId, nowIso]
            }
        ], { readOnly: false });

        return this.getPlayerProfile(playerId);
    }

    async updatePlayerDisplayName(playerId, displayName, nowIso = new Date().toISOString()) {
        const normName = String(displayName || '').trim().toLowerCase();
        await this.client.batch([
            {
                sql: `INSERT INTO players (player_id, display_name, identity_type, created_at, updated_at, last_seen_at, display_name_normalized, name_conflict_legacy)
                      VALUES (?, ?, 'anonymous', ?, ?, ?, ?, 0)
                      ON CONFLICT(player_id) DO UPDATE SET
                        display_name = excluded.display_name,
                        display_name_normalized = excluded.display_name_normalized,
                        name_conflict_legacy = 0,
                        updated_at = excluded.updated_at,
                        last_seen_at = excluded.last_seen_at`,
                params: [playerId, displayName, nowIso, nowIso, nowIso, normName]
            },
            {
                sql: `INSERT OR IGNORE INTO player_statistics (
                        player_id, total_runs, verified_runs, best_distance, best_score,
                        best_coins_single_run, total_coins, total_distance, total_play_time_ms,
                        last_run_at, updated_at
                      ) VALUES (?, 0, 0, 0, 0, 0, 0, 0, 0, NULL, ?)`,
                params: [playerId, nowIso]
            },
            {
                sql: `UPDATE leaderboard_entries
                      SET display_name = ?, updated_at = ?
                      WHERE player_id = ?`,
                params: [displayName, nowIso, playerId]
            },
            {
                sql: `UPDATE challenge_results
                      SET display_name = ?, updated_at = ?
                      WHERE player_id = ?`,
                params: [displayName, nowIso, playerId]
            }
        ], { readOnly: false });

        return this.getPlayerProfile(playerId);
    }

    _formatModeRecordsRows(rows) {
        const records = createEmptyModeRecords();
        for (const r of (Array.isArray(rows) ? rows : [])) {
            const m = r.mode === 'daily' ? 'daily' : (r.mode === 'standard' ? 'standard' : null);
            const d = (r.difficulty === 'cadet' || r.difficulty === 'pilot' || r.difficulty === 'ace') ? r.difficulty : null;
            if (m && d) {
                records[m][d] = Math.max(records[m][d], Math.max(0, Math.floor(Number(r.best_distance || 0))));
            }
        }
        return records;
    }

    _formatProfileRow(row, modeRecords) {
        if (!row) return null;
        return {
            playerId: row.player_id,
            displayName: row.display_name,
            identityType: row.identity_type,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            lastSeenAt: row.last_seen_at,
            stats: {
                totalRuns: Number(row.total_runs || 0),
                verifiedRuns: Number(row.verified_runs || 0),
                bestDistance: Number(row.best_distance || 0),
                bestScore: Number(row.best_score || 0),
                bestCoinsSingleRun: Number(row.best_coins_single_run || 0),
                totalCoins: Number(row.total_coins || 0),
                totalDistance: Number(row.total_distance || 0),
                totalPlayTimeMs: Number(row.total_play_time_ms || 0),
                lastRunAt: row.last_run_at || null,
                modeRecords
            }
        };
    }

    async getPlayerModeRecords(playerId) {
        const records = createEmptyModeRecords();
        if (!playerId) return records;
        try {
            const rows = await this.client.queryAll(
                `SELECT mode, difficulty, best_distance FROM player_mode_records WHERE player_id = ?`,
                [playerId],
                { readOnly: true }
            );
            return this._formatModeRecordsRows(rows);
        } catch (err) {
            if (!err || !/no such table/i.test(String(err.message || ''))) {
                throw err;
            }
        }

        // Fallback ONLY if table does not exist yet (pre-0007): derive strictly from verified_runs
        try {
            const vrRows = await this.client.queryAll(
                `SELECT mode, difficulty, MAX(distance) AS best_distance
                 FROM verified_runs WHERE player_id = ? GROUP BY mode, difficulty`,
                [playerId],
                { readOnly: true }
            );
            return this._formatModeRecordsRows(vrRows);
        } catch (_) {}
        return records;
    }

    async getPlayerProfile(playerId) {
        const profileSql = `SELECT
                p.player_id,
                p.display_name,
                p.identity_type,
                p.created_at,
                p.updated_at,
                p.last_seen_at,
                COALESCE(s.total_runs, 0) AS total_runs,
                COALESCE(s.verified_runs, 0) AS verified_runs,
                COALESCE(s.best_distance, 0) AS best_distance,
                COALESCE(s.best_score, 0) AS best_score,
                COALESCE(s.best_coins_single_run, 0) AS best_coins_single_run,
                COALESCE(s.total_coins, 0) AS total_coins,
                COALESCE(s.total_distance, 0) AS total_distance,
                COALESCE(s.total_play_time_ms, 0) AS total_play_time_ms,
                s.last_run_at
             FROM players p
             LEFT JOIN player_statistics s ON s.player_id = p.player_id
             WHERE p.player_id = ?`;

        let row = null;
        let modeRecords = createEmptyModeRecords();
        try {
            // Single D1 HTTPS roundtrip for both lifetime stats & per-mode records
            const batchRes = await this.client.batch([
                { sql: profileSql, params: [playerId] },
                { sql: `SELECT mode, difficulty, best_distance FROM player_mode_records WHERE player_id = ?`, params: [playerId] }
            ], { readOnly: true });
            const pRows = Array.isArray(batchRes) && batchRes[0] && Array.isArray(batchRes[0].results) ? batchRes[0].results : [];
            row = pRows[0] || null;
            const mRows = Array.isArray(batchRes) && batchRes[1] && Array.isArray(batchRes[1].results) ? batchRes[1].results : [];
            modeRecords = this._formatModeRecordsRows(mRows);
        } catch (err) {
            if (err && /no such table/i.test(String(err.message || ''))) {
                row = await this.client.queryOne(profileSql, [playerId], { readOnly: true });
                if (row) {
                    modeRecords = await this.getPlayerModeRecords(playerId);
                }
            } else {
                throw err;
            }
        }

        return this._formatProfileRow(row, modeRecords);
    }

    async getPlayerBootstrap(playerId) {
        if (!playerId) return null;
        const nowIso = new Date().toISOString();
        const profileSql = `SELECT
                p.player_id,
                p.display_name,
                p.identity_type,
                p.created_at,
                p.updated_at,
                p.last_seen_at,
                COALESCE(s.total_runs, 0) AS total_runs,
                COALESCE(s.verified_runs, 0) AS verified_runs,
                COALESCE(s.best_distance, 0) AS best_distance,
                COALESCE(s.best_score, 0) AS best_score,
                COALESCE(s.best_coins_single_run, 0) AS best_coins_single_run,
                COALESCE(s.total_coins, 0) AS total_coins,
                COALESCE(s.total_distance, 0) AS total_distance,
                COALESCE(s.total_play_time_ms, 0) AS total_play_time_ms,
                s.last_run_at
             FROM players p
             LEFT JOIN player_statistics s ON s.player_id = p.player_id
             WHERE p.player_id = ?`;

        const batchRes = await this.client.batch([
            { sql: profileSql, params: [playerId] },
            { sql: `SELECT mode, difficulty, best_distance FROM player_mode_records WHERE player_id = ?`, params: [playerId] },
            { sql: `SELECT player_id, balance, lifetime_earned, lifetime_spent, updated_at FROM player_wallets WHERE player_id = ?`, params: [playerId] },
            { sql: `SELECT item_id, acquired_at, purchase_tx_id, acquisition_source FROM player_inventory WHERE player_id = ? ORDER BY acquired_at DESC`, params: [playerId] },
            { sql: `SELECT character_skin, jetpack_skin, trail_effect, environment_theme, npc_pack, victory_effect, updated_at FROM player_loadout WHERE player_id = ?`, params: [playerId] }
        ], { readOnly: true });

        const pRow = batchRes[0] && batchRes[0].results && batchRes[0].results[0];
        if (!pRow) return null;

        const mRows = batchRes[1] && batchRes[1].results;
        const modeRecords = this._formatModeRecordsRows(mRows);
        const profile = this._formatProfileRow(pRow, modeRecords);

        const wRow = batchRes[2] && batchRes[2].results && batchRes[2].results[0];
        const fallbackCoins = Number(pRow.total_coins || 0);
        const wallet = {
            playerId,
            balance: Number(wRow ? wRow.balance : fallbackCoins),
            lifetimeEarned: Number(wRow ? wRow.lifetime_earned : fallbackCoins),
            lifetimeSpent: Number(wRow ? wRow.lifetime_spent : 0),
            updatedAt: (wRow && wRow.updated_at) || nowIso
        };

        const defaults = getDefaultItemIds();
        const ownedSet = new Set(defaults);
        const inventoryItems = defaults.map(defId => ({
            itemId: defId,
            acquiredAt: null,
            purchaseTxId: null,
            source: 'starter_default'
        }));
        const invRows = (batchRes[3] && Array.isArray(batchRes[3].results)) ? batchRes[3].results : [];
        for (const r of invRows) {
            if (ownedSet.has(r.item_id)) continue;
            ownedSet.add(r.item_id);
            inventoryItems.push({
                itemId: r.item_id,
                acquiredAt: r.acquired_at,
                purchaseTxId: r.purchase_tx_id || null,
                source: r.acquisition_source || 'shop_purchase'
            });
        }

        const lRow = batchRes[4] && batchRes[4].results && batchRes[4].results[0];
        const loadout = normalizeLoadout(lRow || DEFAULT_LOADOUT);

        return {
            playerId,
            profile,
            modeRecords,
            wallet,
            ownedItemIds: [...ownedSet],
            inventoryItems,
            loadout,
            storage: 'cloudflare_d1'
        };
    }

    async getPlayerAuthState(playerId) {
        try {
            const row = await this.client.queryOne(
                `SELECT player_id, display_name, session_version, token_revoked_before FROM players WHERE player_id = ?`,
                [playerId],
                { readOnly: true }
            );
            if (!row) {
                return { exists: false, displayName: '', sessionVersion: 1, tokenRevokedBefore: 0 };
            }
            return {
                exists: true,
                displayName: row.display_name || '',
                sessionVersion: Math.max(1, Number(row.session_version ?? 1)),
                tokenRevokedBefore: Math.max(0, Number(row.token_revoked_before ?? 0))
            };
        } catch (err) {
            if (err && /no such column/i.test(String(err.message || ''))) {
                return { exists: false, displayName: '', sessionVersion: 1, tokenRevokedBefore: 0 };
            }
            throw err;
        }
    }

    async revokePlayerSessions(playerId, revokedBeforeSec, nowIso = new Date().toISOString()) {
        const revSec = Math.max(0, Math.floor(Number(revokedBeforeSec) || Math.floor(Date.now() / 1000)));
        await this.client.query(
            `UPDATE players
             SET session_version = COALESCE(session_version, 1) + 1,
                 token_revoked_before = MAX(COALESCE(token_revoked_before, 0), ?),
                 updated_at = ?,
                 last_seen_at = ?
             WHERE player_id = ?`,
            [revSec, nowIso, nowIso, playerId],
            { readOnly: false }
        );
        const state = await this.getPlayerAuthState(playerId);
        return {
            sessionVersion: Math.max(2, state.sessionVersion),
            tokenRevokedBefore: Math.max(revSec, state.tokenRevokedBefore)
        };
    }

    async getPlayerRuns(playerId, { limit = 15, offset = 0 } = {}) {
        const safeLimit = Math.min(50, Math.max(1, parseInt(limit, 10) || 15));
        const safeOffset = Math.max(0, parseInt(offset, 10) || 0);

        const [rowsRes, countRes] = await this.client.batch([
            {
                sql: `SELECT
                        run_id, challenge_id, mode, difficulty, distance, coins, score,
                        duration_ms, death_cause, ticks_simulated, game_version, ruleset_version, verified_at
                      FROM verified_runs
                      WHERE player_id = ?
                      ORDER BY verified_at DESC
                      LIMIT ? OFFSET ?`,
                params: [playerId, safeLimit, safeOffset]
            },
            {
                sql: `SELECT COUNT(*) AS total FROM verified_runs WHERE player_id = ?`,
                params: [playerId]
            }
        ], { readOnly: true });

        const rows = (rowsRes && Array.isArray(rowsRes.results)) ? rowsRes.results : [];
        const total = (countRes && countRes.results && countRes.results[0])
            ? Number(countRes.results[0].total || 0)
            : rows.length;

        return {
            total,
            limit: safeLimit,
            offset: safeOffset,
            runs: rows.map(r => ({
                runId: r.run_id,
                challengeId: r.challenge_id,
                mode: r.mode,
                difficulty: r.difficulty,
                distance: Number(r.distance || 0),
                coins: Number(r.coins || 0),
                score: Number(r.score || 0),
                durationMs: Number(r.duration_ms || 0),
                deathCause: r.death_cause,
                ticksSimulated: Number(r.ticks_simulated || 0),
                gameVersion: r.game_version,
                rulesetVersion: r.ruleset_version,
                verifiedAt: r.verified_at
            }))
        };
    }

    /**
     * Atomically persists a verified run, updates player profile & statistics,
     * updates global/daily/weekly leaderboard_entries, and records daily challenge results.
     *
     * Statement 2 (`INSERT INTO verified_runs`) intentionally has NO `ON CONFLICT` clause:
     * any duplicate `run_id` triggers SQLite UNIQUE failure and rolls back the entire D1 batch.
     */
    async recordVerifiedRunBatch(runData) {
        const nowDate = runData.verifiedAt ? new Date(runData.verifiedAt) : new Date();
        const nowIso = nowDate.toISOString();
        const utcDate = runData.utcDate || getUtcDateKey(nowDate);
        const utcWeek = runData.utcWeek || getIsoUtcWeekKey(nowDate);

        const runId = runData.runId;
        const playerId = runData.playerId;
        const displayName = runData.displayName || 'Pilot';
        const identityType = runData.identityType || 'anonymous';
        const challengeId = runData.challengeId || `daily-${utcDate}`;
        const mode = runData.mode === 'standard' ? 'standard' : 'daily';
        const difficulty = normalizeDifficulty(runData.difficulty);
        const distance = Math.max(0, Math.floor(Number(runData.distance) || 0));
        const coins = Math.max(0, Math.floor(Number(runData.coins) || 0));
        const score = Math.max(0, Math.floor(Number(runData.score !== undefined ? runData.score : distance) || 0));
        const durationMs = Math.max(0, Math.floor(Number(runData.durationMs) || 0));
        const seed = Math.floor(Number(runData.seed) || 0);
        const deathCause = String(runData.deathCause || 'unknown').slice(0, 32);
        const ticksSimulated = Math.max(0, Math.floor(Number(runData.ticksSimulated) || 0));
        const gameVersion = String(runData.gameVersion || '1.7.0').slice(0, 24);
        const rulesetVersion = String(runData.rulesetVersion || '1.6.1-r1').slice(0, 24);
        const replayHash = runData.replayHash ? String(runData.replayHash).slice(0, 64) : null;

        const leaderboardUpsertSql = `
            INSERT INTO leaderboard_entries (
                player_id, display_name, difficulty, scope_type, scope_key,
                best_run_id, best_distance, best_coins, best_score, duration_ms,
                achieved_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(player_id, difficulty, scope_type, scope_key) DO UPDATE SET
                display_name = excluded.display_name,
                best_run_id = excluded.best_run_id,
                best_distance = excluded.best_distance,
                best_coins = excluded.best_coins,
                best_score = excluded.best_score,
                duration_ms = excluded.duration_ms,
                achieved_at = excluded.achieved_at,
                updated_at = excluded.updated_at
            WHERE excluded.best_distance > leaderboard_entries.best_distance
               OR (excluded.best_distance = leaderboard_entries.best_distance AND excluded.duration_ms < leaderboard_entries.duration_ms)
        `;

        const statements = [
            // 1. Upsert player record (never overwrite an existing registered display_name or normalized unique key)
            {
                sql: `INSERT INTO players (player_id, display_name, display_name_normalized, name_conflict_legacy, identity_type, created_at, updated_at, last_seen_at)
                      VALUES (?, ?, ?, 0, ?, ?, ?, ?)
                      ON CONFLICT(player_id) DO UPDATE SET
                        display_name = CASE WHEN players.display_name IS NULL OR TRIM(players.display_name) = '' THEN excluded.display_name ELSE players.display_name END,
                        display_name_normalized = CASE WHEN players.display_name_normalized IS NULL OR TRIM(players.display_name_normalized) = '' THEN excluded.display_name_normalized ELSE players.display_name_normalized END,
                        updated_at = excluded.updated_at,
                        last_seen_at = excluded.last_seen_at`,
                params: [playerId, displayName, String(displayName || '').trim().toLowerCase() || null, identityType, nowIso, nowIso, nowIso]
            },
            // 2. Atomic single-use verified run insert (UNIQUE PRIMARY KEY rolls back whole batch on replay)
            {
                sql: `INSERT INTO verified_runs (
                        run_id, player_id, display_name, challenge_id, mode, difficulty,
                        distance, coins, score, duration_ms, seed, death_cause,
                        ticks_simulated, game_version, ruleset_version, replay_hash,
                        verified_at, utc_date, utc_week
                      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                params: [
                    runId, playerId, displayName, challengeId, mode, difficulty,
                    distance, coins, score, durationMs, seed, deathCause,
                    ticksSimulated, gameVersion, rulesetVersion, replayHash,
                    nowIso, utcDate, utcWeek
                ]
            },
            // 3. Upsert lifetime player statistics
            {
                sql: `INSERT INTO player_statistics (
                        player_id, total_runs, verified_runs, best_distance, best_score,
                        best_coins_single_run, total_coins, total_distance, total_play_time_ms,
                        last_run_at, updated_at
                      ) VALUES (?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?)
                      ON CONFLICT(player_id) DO UPDATE SET
                        total_runs = player_statistics.total_runs + 1,
                        verified_runs = player_statistics.verified_runs + 1,
                        best_distance = MAX(player_statistics.best_distance, excluded.best_distance),
                        best_score = MAX(player_statistics.best_score, excluded.best_score),
                        best_coins_single_run = MAX(player_statistics.best_coins_single_run, excluded.best_coins_single_run),
                        total_coins = player_statistics.total_coins + excluded.total_coins,
                        total_distance = player_statistics.total_distance + excluded.total_distance,
                        total_play_time_ms = player_statistics.total_play_time_ms + excluded.total_play_time_ms,
                        last_run_at = excluded.last_run_at,
                        updated_at = excluded.updated_at`,
                params: [
                    playerId, distance, score, coins, coins, distance, durationMs,
                    nowIso, nowIso
                ]
            },
            // 3b. Atomic per-mode & per-difficulty All-Time personal record (strictly scoped to (playerId, mode, difficulty))
            {
                sql: `INSERT INTO player_mode_records (
                        player_id, mode, difficulty, best_run_id, best_distance, best_score,
                        best_coins, best_duration_ms, total_runs, last_run_at, achieved_at, updated_at
                      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
                      ON CONFLICT(player_id, mode, difficulty) DO UPDATE SET
                        total_runs = player_mode_records.total_runs + 1,
                        last_run_at = excluded.last_run_at,
                        best_run_id = CASE
                            WHEN excluded.best_distance > player_mode_records.best_distance
                              OR (excluded.best_distance = player_mode_records.best_distance AND excluded.best_duration_ms < player_mode_records.best_duration_ms)
                            THEN excluded.best_run_id ELSE player_mode_records.best_run_id END,
                        best_distance = MAX(player_mode_records.best_distance, excluded.best_distance),
                        best_score = MAX(player_mode_records.best_score, excluded.best_score),
                        best_coins = CASE
                            WHEN excluded.best_distance > player_mode_records.best_distance
                              OR (excluded.best_distance = player_mode_records.best_distance AND excluded.best_duration_ms < player_mode_records.best_duration_ms)
                            THEN excluded.best_coins ELSE player_mode_records.best_coins END,
                        best_duration_ms = CASE
                            WHEN excluded.best_distance > player_mode_records.best_distance
                              OR (excluded.best_distance = player_mode_records.best_distance AND excluded.best_duration_ms < player_mode_records.best_duration_ms)
                            THEN excluded.best_duration_ms ELSE player_mode_records.best_duration_ms END,
                        achieved_at = CASE
                            WHEN excluded.best_distance > player_mode_records.best_distance
                              OR (excluded.best_distance = player_mode_records.best_distance AND excluded.best_duration_ms < player_mode_records.best_duration_ms)
                            THEN excluded.achieved_at ELSE player_mode_records.achieved_at END,
                        updated_at = excluded.updated_at`,
                params: [
                    playerId, mode, difficulty, runId, distance, score,
                    coins, durationMs, nowIso, nowIso, nowIso
                ]
            },
            // 4. Global leaderboard entry
            {
                sql: leaderboardUpsertSql,
                params: [
                    playerId, displayName, difficulty, 'global', 'all',
                    runId, distance, coins, score, durationMs, nowIso, nowIso
                ]
            },
            // 5. Daily leaderboard entry
            {
                sql: leaderboardUpsertSql,
                params: [
                    playerId, displayName, difficulty, 'daily', utcDate,
                    runId, distance, coins, score, durationMs, nowIso, nowIso
                ]
            },
            // 6. Weekly leaderboard entry
            {
                sql: leaderboardUpsertSql,
                params: [
                    playerId, displayName, difficulty, 'weekly', utcWeek,
                    runId, distance, coins, score, durationMs, nowIso, nowIso
                ]
            },
            // 6b. Ensure authoritative player wallet exists before crediting verified run reward
            {
                sql: `INSERT OR IGNORE INTO player_wallets (
                        player_id, balance, lifetime_earned, lifetime_spent, updated_at
                      ) VALUES (?, 0, 0, 0, ?)`,
                params: [playerId, nowIso]
            }
        ];

        // 6c-6d. Atomic single-grant verified run coin reward + immutable currency ledger entry
        if (coins > 0) {
            statements.push({
                sql: `INSERT INTO currency_ledger (
                        tx_id, player_id, tx_type, amount, balance_before, balance_after,
                        ref_id, idempotency_key, metadata_json, created_at
                      )
                      SELECT
                        ?, w.player_id, 'RUN_REWARD', ?, w.balance, w.balance + ?,
                        ?, ?, ?, ?
                      FROM player_wallets w
                      WHERE w.player_id = ?`,
                params: [
                    `tx_run_${runId}`,
                    coins,
                    coins,
                    runId,
                    `run:${runId}`,
                    JSON.stringify({ difficulty, mode, distance }),
                    nowIso,
                    playerId
                ]
            });
            statements.push({
                sql: `UPDATE player_wallets
                      SET balance = balance + ?,
                          lifetime_earned = lifetime_earned + ?,
                          updated_at = ?
                      WHERE player_id = ?`,
                params: [coins, coins, nowIso, playerId]
            });
        }

        // 7-8. Daily challenge persistence (when daily mode)
        if (mode === 'daily') {
            const challengeObj = runData.dailyChallenge || null;
            if (challengeObj && challengeObj.id === challengeId) {
                statements.push({
                    sql: `INSERT OR IGNORE INTO daily_challenges (
                            challenge_id, utc_date, seed, title, description,
                            rules_json, version, game_version, source, created_at
                          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'deterministic', ?)`,
                    params: [
                        challengeObj.id,
                        challengeObj.date || utcDate,
                        Math.floor(Number(challengeObj.seed) || seed),
                        String(challengeObj.title || 'DAILY MISSION').slice(0, 120),
                        String((challengeObj.rules && challengeObj.rules.description) || '').slice(0, 500),
                        JSON.stringify(challengeObj.rules || { mode: 'daily' }),
                        Math.floor(Number(challengeObj.version) || 1),
                        String(challengeObj.gameVersion || gameVersion).slice(0, 24),
                        nowIso
                    ]
                });
                statements.push({
                    sql: `INSERT INTO challenge_results (
                            challenge_id, player_id, display_name, difficulty,
                            best_run_id, best_distance, best_coins, duration_ms,
                            attempts, achieved_at, updated_at
                          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                          ON CONFLICT(challenge_id, player_id, difficulty) DO UPDATE SET
                            display_name = excluded.display_name,
                            attempts = challenge_results.attempts + 1,
                            best_run_id = CASE
                                WHEN excluded.best_distance > challenge_results.best_distance
                                  OR (excluded.best_distance = challenge_results.best_distance AND excluded.duration_ms < challenge_results.duration_ms)
                                THEN excluded.best_run_id ELSE challenge_results.best_run_id END,
                            best_distance = MAX(challenge_results.best_distance, excluded.best_distance),
                            best_coins = CASE
                                WHEN excluded.best_distance > challenge_results.best_distance
                                  OR (excluded.best_distance = challenge_results.best_distance AND excluded.duration_ms < challenge_results.duration_ms)
                                THEN excluded.best_coins ELSE challenge_results.best_coins END,
                            duration_ms = CASE
                                WHEN excluded.best_distance > challenge_results.best_distance
                                  OR (excluded.best_distance = challenge_results.best_distance AND excluded.duration_ms < challenge_results.duration_ms)
                                THEN excluded.duration_ms ELSE challenge_results.duration_ms END,
                            achieved_at = CASE
                                WHEN excluded.best_distance > challenge_results.best_distance
                                  OR (excluded.best_distance = challenge_results.best_distance AND excluded.duration_ms < challenge_results.duration_ms)
                                THEN excluded.achieved_at ELSE challenge_results.achieved_at END,
                            updated_at = excluded.updated_at`,
                    params: [
                        challengeId, playerId, displayName, difficulty,
                        runId, distance, coins, durationMs, nowIso, nowIso
                    ]
                });
            }
        }

        const walletSelectIdx = statements.length;
        statements.push({
            sql: `SELECT player_id, balance, lifetime_earned, lifetime_spent, updated_at
                  FROM player_wallets WHERE player_id = ?`,
            params: [playerId]
        });

        // Single-roundtrip post-commit global rank lookup (eliminates 2nd D1 HTTPS roundtrip!)
        const rankSelectIdx = statements.length;
        statements.push({
            sql: `SELECT
                    (SELECT COUNT(*) + 1
                     FROM leaderboard_entries o
                     WHERE o.scope_type = e.scope_type AND o.scope_key = e.scope_key AND o.difficulty = e.difficulty
                       AND (
                            o.best_distance > e.best_distance
                         OR (o.best_distance = e.best_distance AND o.duration_ms < e.duration_ms)
                         OR (o.best_distance = e.best_distance AND o.duration_ms = e.duration_ms AND o.achieved_at < e.achieved_at)
                         OR (o.best_distance = e.best_distance AND o.duration_ms = e.duration_ms AND o.achieved_at = e.achieved_at AND o.player_id < e.player_id)
                       )
                    ) AS rank
                  FROM leaderboard_entries e
                  WHERE e.player_id = ? AND e.difficulty = ? AND e.scope_type = 'global' AND e.scope_key = 'all'`,
            params: [playerId, difficulty]
        });

        const modeSelectIdx = statements.length;
        statements.push({
            sql: `SELECT mode, difficulty, best_distance FROM player_mode_records WHERE player_id = ?`,
            params: [playerId]
        });

        const batchResults = await this.client.batch(statements, { readOnly: false });
        const walletRes = Array.isArray(batchResults) && batchResults[walletSelectIdx] && Array.isArray(batchResults[walletSelectIdx].results)
            ? batchResults[walletSelectIdx].results[0]
            : null;
        const wallet = walletRes ? {
            playerId,
            balance: Number(walletRes.balance || 0),
            lifetimeEarned: Number(walletRes.lifetime_earned || 0),
            lifetimeSpent: Number(walletRes.lifetime_spent || 0),
            updatedAt: walletRes.updated_at || nowIso
        } : null;

        const rankRow = Array.isArray(batchResults) && batchResults[rankSelectIdx] && Array.isArray(batchResults[rankSelectIdx].results)
            ? batchResults[rankSelectIdx].results[0]
            : null;
        const rank = (rankRow && rankRow.rank !== undefined && rankRow.rank !== null)
            ? Number(rankRow.rank)
            : null;

        const modeRows = Array.isArray(batchResults) && batchResults[modeSelectIdx] && Array.isArray(batchResults[modeSelectIdx].results)
            ? batchResults[modeSelectIdx].results
            : [];
        const modeRecords = createEmptyModeRecords();
        for (const r of modeRows) {
            const m = r.mode === 'daily' ? 'daily' : (r.mode === 'standard' ? 'standard' : null);
            const d = (r.difficulty === 'cadet' || r.difficulty === 'pilot' || r.difficulty === 'ace') ? r.difficulty : null;
            if (m && d) {
                modeRecords[m][d] = Math.max(modeRecords[m][d], Math.max(0, Math.floor(Number(r.best_distance || 0))));
            }
        }
        modeRecords[mode][difficulty] = Math.max(modeRecords[mode][difficulty], distance);

        return {
            recorded: true,
            runId,
            playerId,
            mode,
            difficulty,
            utcDate,
            utcWeek,
            rank,
            wallet,
            modeRecords
        };
    }

    _formatRankEntry(entry, normDiff, fallbackTotal = null) {
        if (!entry) return null;
        return {
            rank: Number(entry.rank || 1),
            totalPlayers: Number(entry.total_players !== undefined ? entry.total_players : (fallbackTotal || 1)),
            playerId: entry.player_id,
            name: entry.display_name,
            distance: Number(entry.best_distance || 0),
            coins: Number(entry.best_coins || 0),
            score: Number(entry.best_score || 0),
            duration: Math.max(1, Math.round(Number(entry.duration_ms || 0) / 1000)),
            durationMs: Number(entry.duration_ms || 0),
            difficulty: normDiff,
            date: String(entry.achieved_at || '').split('T')[0]
        };
    }

    async getPlayerRank({ playerId, type = 'global', difficulty = 'pilot', scopeKey = null }) {
        const normType = normalizeLeaderboardType(type);
        const normDiff = normalizeDifficulty(difficulty);
        const key = scopeKey || resolveScopeKey(normType);

        const entry = await this.client.queryOne(
            `SELECT
                e.player_id, e.display_name, e.best_distance, e.best_coins, e.best_score, e.duration_ms, e.achieved_at,
                (SELECT COUNT(*) + 1
                 FROM leaderboard_entries o
                 WHERE o.scope_type = e.scope_type AND o.scope_key = e.scope_key AND o.difficulty = e.difficulty
                   AND (
                        o.best_distance > e.best_distance
                     OR (o.best_distance = e.best_distance AND o.duration_ms < e.duration_ms)
                     OR (o.best_distance = e.best_distance AND o.duration_ms = e.duration_ms AND o.achieved_at < e.achieved_at)
                     OR (o.best_distance = e.best_distance AND o.duration_ms = e.duration_ms AND o.achieved_at = e.achieved_at AND o.player_id < e.player_id)
                   )
                ) AS rank,
                (SELECT COUNT(*)
                 FROM leaderboard_entries t
                 WHERE t.scope_type = e.scope_type AND t.scope_key = e.scope_key AND t.difficulty = e.difficulty
                ) AS total_players
             FROM leaderboard_entries e
             WHERE e.player_id = ? AND e.difficulty = ? AND e.scope_type = ? AND e.scope_key = ?`,
            [playerId, normDiff, normType, key],
            { readOnly: true }
        );
        return this._formatRankEntry(entry, normDiff);
    }

    async getLeaderboard(options = {}) {
        const type = normalizeLeaderboardType(options.type);
        const difficulty = normalizeDifficulty(options.difficulty);
        const scopeKey = resolveScopeKey(type, {
            date: options.date,
            week: options.week,
            challengeId: options.challengeId
        });
        const limit = Math.min(50, Math.max(1, parseInt(options.limit, 10) || 10));
        const offset = Math.max(0, parseInt(options.offset, 10) || 0);
        const requesterId = (options.playerId && typeof options.playerId === 'string') ? options.playerId : null;

        const stmts = [
            {
                sql: `SELECT
                        player_id, display_name, difficulty, best_run_id,
                        best_distance, best_coins, best_score, duration_ms, achieved_at
                      FROM leaderboard_entries
                      WHERE scope_type = ? AND scope_key = ? AND difficulty = ?
                      ORDER BY best_distance DESC, duration_ms ASC, achieved_at ASC, player_id ASC
                      LIMIT ? OFFSET ?`,
                params: [type, scopeKey, difficulty, limit, offset]
            },
            {
                sql: `SELECT COUNT(*) AS total
                      FROM leaderboard_entries
                      WHERE scope_type = ? AND scope_key = ? AND difficulty = ?`,
                params: [type, scopeKey, difficulty]
            }
        ];
        if (requesterId) {
            stmts.push({
                sql: `SELECT
                        e.player_id, e.display_name, e.best_distance, e.best_coins, e.best_score, e.duration_ms, e.achieved_at,
                        (SELECT COUNT(*) + 1
                         FROM leaderboard_entries o
                         WHERE o.scope_type = e.scope_type AND o.scope_key = e.scope_key AND o.difficulty = e.difficulty
                           AND (
                                o.best_distance > e.best_distance
                             OR (o.best_distance = e.best_distance AND o.duration_ms < e.duration_ms)
                             OR (o.best_distance = e.best_distance AND o.duration_ms = e.duration_ms AND o.achieved_at < e.achieved_at)
                             OR (o.best_distance = e.best_distance AND o.duration_ms = e.duration_ms AND o.achieved_at = e.achieved_at AND o.player_id < e.player_id)
                           )
                        ) AS rank
                      FROM leaderboard_entries e
                      WHERE e.player_id = ? AND e.difficulty = ? AND e.scope_type = ? AND e.scope_key = ?`,
                params: [requesterId, difficulty, type, scopeKey]
            });
        }

        const batchRes = await this.client.batch(stmts, { readOnly: true });
        const rowsRes = batchRes[0];
        const countRes = batchRes[1];
        const rankRes = requesterId ? batchRes[2] : null;

        const rows = (rowsRes && Array.isArray(rowsRes.results)) ? rowsRes.results : [];
        const total = (countRes && countRes.results && countRes.results[0])
            ? Number(countRes.results[0].total || 0)
            : rows.length;

        const leaderboard = rows.map((row, idx) => ({
            rank: offset + idx + 1,
            isSelf: Boolean(requesterId && row.player_id === requesterId),
            name: row.display_name,
            distance: Number(row.best_distance || 0),
            coins: Number(row.best_coins || 0),
            score: Number(row.best_score || 0),
            duration: Math.max(1, Math.round(Number(row.duration_ms || 0) / 1000)),
            durationMs: Number(row.duration_ms || 0),
            difficulty: row.difficulty,
            runId: row.best_run_id,
            date: String(row.achieved_at || '').split('T')[0]
        }));

        const rankRow = (rankRes && Array.isArray(rankRes.results) && rankRes.results[0]) ? rankRes.results[0] : null;
        const playerRank = requesterId ? this._formatRankEntry(rankRow, difficulty, total) : null;

        return {
            success: true,
            type,
            scopeKey,
            difficulty,
            source: 'cloudflare_d1',
            total,
            limit,
            offset,
            leaderboard,
            playerRank
        };
    }

    async getOrCreateDailyChallenge(challengeObj) {
        const nowIso = new Date().toISOString();
        const utcDate = challengeObj.date || getUtcDateKey();
        const challengeId = challengeObj.id || `daily-${utcDate}`;

        await this.client.query(
            `INSERT OR IGNORE INTO daily_challenges (
                challenge_id, utc_date, seed, title, description,
                rules_json, version, game_version, source, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'deterministic', ?)`,
            [
                challengeId,
                utcDate,
                Math.floor(Number(challengeObj.seed) || 0),
                String(challengeObj.title || 'DAILY MISSION').slice(0, 120),
                String((challengeObj.rules && challengeObj.rules.description) || '').slice(0, 500),
                JSON.stringify(challengeObj.rules || { mode: 'daily' }),
                Math.floor(Number(challengeObj.version) || 1),
                String(challengeObj.gameVersion || '1.7.0').slice(0, 24),
                nowIso
            ],
            { readOnly: false }
        );

        const row = await this.client.queryOne(
            `SELECT challenge_id, utc_date, seed, title, description, rules_json, version, game_version, source, created_at
             FROM daily_challenges
             WHERE challenge_id = ?`,
            [challengeId],
            { readOnly: true }
        );

        if (!row) return challengeObj;

        let rules = challengeObj.rules || { mode: 'daily', description: row.description };
        try {
            const parsed = JSON.parse(row.rules_json);
            if (parsed && typeof parsed === 'object') rules = parsed;
        } catch (e) {}

        return {
            id: row.challenge_id,
            date: row.utc_date,
            seed: Number(row.seed),
            version: Number(row.version),
            gameVersion: row.game_version,
            title: row.title,
            source: row.source,
            rules
        };
    }

    async getChallengeResults({ challengeId, difficulty = 'pilot', limit = 10, offset = 0, playerId = null }) {
        const normDiff = normalizeDifficulty(difficulty);
        const safeLimit = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));
        const safeOffset = Math.max(0, parseInt(offset, 10) || 0);

        const [rowsRes, countRes] = await this.client.batch([
            {
                sql: `SELECT
                        player_id, display_name, difficulty, best_run_id,
                        best_distance, best_coins, duration_ms, attempts, achieved_at
                      FROM challenge_results
                      WHERE challenge_id = ? AND difficulty = ?
                      ORDER BY best_distance DESC, duration_ms ASC, achieved_at ASC, player_id ASC
                      LIMIT ? OFFSET ?`,
                params: [challengeId, normDiff, safeLimit, safeOffset]
            },
            {
                sql: `SELECT COUNT(*) AS total
                      FROM challenge_results
                      WHERE challenge_id = ? AND difficulty = ?`,
                params: [challengeId, normDiff]
            }
        ], { readOnly: true });

        const rows = (rowsRes && Array.isArray(rowsRes.results)) ? rowsRes.results : [];
        const total = (countRes && countRes.results && countRes.results[0])
            ? Number(countRes.results[0].total || 0)
            : rows.length;

        return {
            success: true,
            challengeId,
            difficulty: normDiff,
            source: 'cloudflare_d1',
            total,
            limit: safeLimit,
            offset: safeOffset,
            results: rows.map((r, idx) => ({
                rank: safeOffset + idx + 1,
                isSelf: Boolean(playerId && r.player_id === playerId),
                name: r.display_name,
                distance: Number(r.best_distance || 0),
                coins: Number(r.best_coins || 0),
                duration: Math.max(1, Math.round(Number(r.duration_ms || 0) / 1000)),
                durationMs: Number(r.duration_ms || 0),
                attempts: Number(r.attempts || 1),
                runId: r.best_run_id,
                date: String(r.achieved_at || '').split('T')[0]
            }))
        };
    }
}

