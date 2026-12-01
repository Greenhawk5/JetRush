// Jet Rush v1.8.0 — Daily Challenge & AI Ledger Repository (Cloudflare D1 + Local Test Parity)
// Uses short atomic SQL statements before and after external AI calls; never holds transactions open.

import { buildCanonicalChallenge } from './ChallengeFallback.js';

export class ChallengeRepository {
    constructor(d1Client = null) {
        this.client = d1Client;
        // Local test fallback storage (used ONLY when d1Client is null/unconfigured)
        this.localChallenges = new Map();
        this.localLedger = new Map();
        this.localResults = new Map();
    }

    isD1Configured() {
        return Boolean(this.client && this.client.isConfigured());
    }

    _mapRowToChallenge(row, nowMs = Date.now()) {
        if (!row) return null;
        let parsedDesc = row.description || '';
        let titleFa = '';
        let descriptionFa = '';
        let flavorTextFa = '';
        try {
            const rules = JSON.parse(row.rules_json || '{}');
            if (rules && typeof rules.description === 'string' && rules.description.length > 0) {
                parsedDesc = rules.description;
            }
            if (rules && typeof rules.titleFa === 'string') titleFa = rules.titleFa;
            if (rules && typeof rules.descriptionFa === 'string') descriptionFa = rules.descriptionFa;
            if (rules && typeof rules.flavorTextFa === 'string') flavorTextFa = rules.flavorTextFa;
        } catch (e) {}

        return buildCanonicalChallenge({
            utcDate: row.utc_date,
            title: row.title,
            description: parsedDesc,
            flavorText: row.flavor_text || '',
            titleFa,
            descriptionFa,
            flavorTextFa,
            source: row.source || 'deterministic',
            generationSource: row.generation_source || (row.source === 'ai_generated' ? 'ai' : 'deterministic'),
            fallbackReason: row.fallback_reason || null,
            modelIdentifier: row.model_identifier || null,
            promptVersion: row.prompt_version || null,
            publishedAt: row.published_at || row.created_at,
            expiresAt: row.expires_at || `${row.utc_date}T23:59:59.999Z`,
            nowMs
        });
    }

    async getPublishedChallenge(utcDate, nowMs = Date.now()) {
        if (!this.isD1Configured()) {
            const local = this.localChallenges.get(utcDate);
            return local ? { ...local, remainingMs: Math.max(0, Date.parse(local.expiresAt) - nowMs) } : null;
        }

        const row = await this.client.queryOne(
            `SELECT challenge_id, utc_date, seed, title, description, rules_json, version,
                    game_version, source, created_at, flavor_text, difficulty, ruleset_version,
                    publication_status, generation_source, fallback_reason, published_at, expires_at,
                    prompt_version, model_identifier
             FROM daily_challenges
             WHERE utc_date = ? AND publication_status = 'published'`,
            [utcDate],
            { readOnly: true }
        );
        return this._mapRowToChallenge(row, nowMs);
    }

    /**
     * Atomically claims the single allowed daily generation attempt AND enforces the monthly budget.
     * Never holds a transaction open across external network calls.
     */
    async claimDailyGeneration({
        utcDate,
        utcMonth,
        claimId,
        modelIdentifier,
        promptVersion,
        monthlyBudget = 31,
        attemptedAt = new Date().toISOString()
    }) {
        if (!this.isD1Configured()) {
            if (this.localLedger.has(utcDate)) {
                return { claimed: false, reason: 'ALREADY_CLAIMED' };
            }
            let usedThisMonth = 0;
            for (const rec of this.localLedger.values()) {
                if (rec.utc_month === utcMonth && (rec.status === 'claimed' || rec.status === 'succeeded' || rec.status === 'failed')) {
                    usedThisMonth++;
                }
            }
            if (usedThisMonth >= monthlyBudget) {
                return { claimed: false, reason: 'MONTHLY_BUDGET_EXHAUSTED' };
            }
            this.localLedger.set(utcDate, {
                utc_date: utcDate,
                utc_month: utcMonth,
                claim_id: claimId,
                status: 'claimed',
                model_identifier: modelIdentifier,
                prompt_version: promptVersion,
                attempted_at: attemptedAt,
                input_tokens: 0,
                output_tokens: 0,
                total_tokens: 0,
                estimated_cost_usd: null
            });
            return { claimed: true };
        }

        try {
            const res = await this.client.query(
                `INSERT INTO ai_generation_ledger (
                    utc_date, utc_month, claim_id, status, model_identifier, prompt_version, attempted_at
                 )
                 SELECT ?, ?, ?, 'claimed', ?, ?, ?
                 WHERE (
                    SELECT COUNT(*)
                    FROM ai_generation_ledger
                    WHERE utc_month = ? AND status IN ('claimed', 'succeeded', 'failed')
                 ) < ?`,
                [utcDate, utcMonth, claimId, modelIdentifier, promptVersion, attemptedAt, utcMonth, monthlyBudget],
                { readOnly: false }
            );
            const changes = (res && res.meta && typeof res.meta.changes === 'number') ? res.meta.changes : 0;
            if (changes === 1) {
                return { claimed: true };
            }
            return { claimed: false, reason: 'MONTHLY_BUDGET_EXHAUSTED' };
        } catch (err) {
            if (err && err.isUniqueViolation) {
                return { claimed: false, reason: 'ALREADY_CLAIMED' };
            }
            throw err;
        }
    }

    async finalizeGenerationSuccess({ challenge, claimId, usage, httpStatus = 200, completedAt = new Date().toISOString() }) {
        if (!this.isD1Configured()) {
            const rec = this.localLedger.get(challenge.date);
            if (rec && rec.claim_id === claimId) {
                rec.status = 'succeeded';
                rec.completed_at = completedAt;
                rec.input_tokens = usage ? usage.inputTokens : 0;
                rec.output_tokens = usage ? usage.outputTokens : 0;
                rec.total_tokens = usage ? usage.totalTokens : 0;
                rec.estimated_cost_usd = usage ? usage.estimatedCostUsd : null;
                rec.http_status = httpStatus;
            }
            this.localChallenges.set(challenge.date, challenge);
            return challenge;
        }

        await this.client.batch([
            {
                sql: `UPDATE ai_generation_ledger
                      SET status = 'succeeded',
                          completed_at = ?,
                          input_tokens = ?,
                          output_tokens = ?,
                          total_tokens = ?,
                          estimated_cost_usd = ?,
                          http_status = ?
                      WHERE utc_date = ? AND claim_id = ?`,
                params: [
                    completedAt,
                    usage ? usage.inputTokens : 0,
                    usage ? usage.outputTokens : 0,
                    usage ? usage.totalTokens : 0,
                    usage ? usage.estimatedCostUsd : null,
                    httpStatus,
                    challenge.date,
                    claimId
                ]
            },
            {
                sql: `INSERT INTO daily_challenges (
                        challenge_id, utc_date, seed, title, description, rules_json,
                        version, game_version, source, created_at, flavor_text, difficulty,
                        ruleset_version, publication_status, generation_source, fallback_reason,
                        published_at, expires_at, prompt_version, model_identifier
                      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ai_generated', ?, ?, ?, ?, 'published', 'ai', NULL, ?, ?, ?, ?)
                      ON CONFLICT(utc_date) DO UPDATE SET
                        title = excluded.title,
                        description = excluded.description,
                        rules_json = excluded.rules_json,
                        source = 'ai_generated',
                        flavor_text = excluded.flavor_text,
                        publication_status = 'published',
                        generation_source = 'ai',
                        fallback_reason = NULL,
                        published_at = excluded.published_at,
                        expires_at = excluded.expires_at,
                        prompt_version = excluded.prompt_version,
                        model_identifier = excluded.model_identifier`,
                params: [
                    challenge.id,
                    challenge.date,
                    challenge.seed,
                    challenge.title,
                    challenge.rules.description,
                    JSON.stringify(challenge.rules),
                    challenge.version,
                    challenge.gameVersion,
                    challenge.publishedAt,
                    challenge.flavorText,
                    challenge.difficulty,
                    challenge.rulesetVersion,
                    challenge.publishedAt,
                    challenge.expiresAt,
                    challenge.promptVersion,
                    challenge.modelIdentifier
                ]
            }
        ], { readOnly: false });

        return challenge;
    }

    async finalizeGenerationFallback({
        challenge,
        claimId = null,
        fallbackReason,
        usage = null,
        httpStatus = null,
        completedAt = new Date().toISOString()
    }) {
        if (!this.isD1Configured()) {
            if (claimId) {
                const rec = this.localLedger.get(challenge.date);
                if (rec && rec.claim_id === claimId) {
                    rec.status = 'failed';
                    rec.completed_at = completedAt;
                    rec.fallback_reason = fallbackReason;
                    rec.http_status = httpStatus;
                    if (usage) {
                        rec.input_tokens = usage.inputTokens;
                        rec.output_tokens = usage.outputTokens;
                        rec.total_tokens = usage.totalTokens;
                        rec.estimated_cost_usd = usage.estimatedCostUsd;
                    }
                }
            }
            if (!this.localChallenges.has(challenge.date)) {
                this.localChallenges.set(challenge.date, challenge);
            }
            return this.localChallenges.get(challenge.date);
        }

        const stmts = [];
        if (claimId) {
            stmts.push({
                sql: `UPDATE ai_generation_ledger
                      SET status = 'failed',
                          completed_at = ?,
                          input_tokens = ?,
                          output_tokens = ?,
                          total_tokens = ?,
                          estimated_cost_usd = ?,
                          fallback_reason = ?,
                          http_status = ?
                      WHERE utc_date = ? AND claim_id = ?`,
                params: [
                    completedAt,
                    usage ? usage.inputTokens : 0,
                    usage ? usage.outputTokens : 0,
                    usage ? usage.totalTokens : 0,
                    usage ? usage.estimatedCostUsd : null,
                    fallbackReason,
                    httpStatus,
                    challenge.date,
                    claimId
                ]
            });
        }
        stmts.push({
            sql: `INSERT INTO daily_challenges (
                    challenge_id, utc_date, seed, title, description, rules_json,
                    version, game_version, source, created_at, flavor_text, difficulty,
                    ruleset_version, publication_status, generation_source, fallback_reason,
                    published_at, expires_at, prompt_version, model_identifier
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'deterministic', ?, ?, ?, ?, 'published', ?, ?, ?, ?, ?, NULL)
                  ON CONFLICT(utc_date) DO UPDATE SET
                    publication_status = 'published',
                    fallback_reason = excluded.fallback_reason
                  WHERE daily_challenges.publication_status != 'published'`,
            params: [
                challenge.id,
                challenge.date,
                challenge.seed,
                challenge.title,
                challenge.rules.description,
                JSON.stringify(challenge.rules),
                challenge.version,
                challenge.gameVersion,
                challenge.publishedAt,
                challenge.flavorText,
                challenge.difficulty,
                challenge.rulesetVersion,
                challenge.generationSource || 'fallback',
                fallbackReason || null,
                challenge.publishedAt,
                challenge.expiresAt,
                challenge.promptVersion
            ]
        });

        await this.client.batch(stmts, { readOnly: false });
        return challenge;
    }

    async getChallengeHistory({ limit = 14, offset = 0 } = {}) {
        const safeLimit = Math.min(30, Math.max(1, parseInt(limit, 10) || 14));
        const safeOffset = Math.max(0, parseInt(offset, 10) || 0);

        if (!this.isD1Configured()) {
            const list = [...this.localChallenges.values()]
                .sort((a, b) => b.date.localeCompare(a.date));
            return {
                total: list.length,
                limit: safeLimit,
                offset: safeOffset,
                challenges: list.slice(safeOffset, safeOffset + safeLimit).map(c => ({
                    id: c.id,
                    date: c.date,
                    title: c.title,
                    description: c.rules.description,
                    flavorText: c.flavorText,
                    difficulty: c.difficulty,
                    source: c.source,
                    generationSource: c.generationSource,
                    publishedAt: c.publishedAt,
                    expiresAt: c.expiresAt
                }))
            };
        }

        const [rowsRes, countRes] = await this.client.batch([
            {
                sql: `SELECT challenge_id, utc_date, title, description, flavor_text, difficulty,
                             source, generation_source, published_at, expires_at
                      FROM daily_challenges
                      WHERE publication_status = 'published'
                      ORDER BY utc_date DESC
                      LIMIT ? OFFSET ?`,
                params: [safeLimit, safeOffset]
            },
            {
                sql: `SELECT COUNT(*) AS total FROM daily_challenges WHERE publication_status = 'published'`,
                params: []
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
            challenges: rows.map(r => ({
                id: r.challenge_id,
                date: r.utc_date,
                title: r.title,
                description: r.description,
                flavorText: r.flavor_text || '',
                difficulty: r.difficulty || 'pilot',
                source: r.source,
                generationSource: r.generation_source || 'deterministic',
                publishedAt: r.published_at,
                expiresAt: r.expires_at
            }))
        };
    }

    async getPlayerChallengeResult({ challengeId, playerId, difficulty = 'pilot' }) {
        if (!playerId || !challengeId) return null;
        if (!this.isD1Configured()) {
            return this.localResults.get(`${challengeId}|${playerId}|${difficulty}`) || null;
        }

        const row = await this.client.queryOne(
            `SELECT challenge_id, player_id, display_name, difficulty, best_run_id,
                    best_distance, best_coins, duration_ms, attempts, achieved_at
             FROM challenge_results
             WHERE challenge_id = ? AND player_id = ? AND difficulty = ?`,
            [challengeId, playerId, difficulty],
            { readOnly: true }
        );
        if (!row) return null;

        const rankRow = await this.client.queryOne(
            `SELECT COUNT(*) + 1 AS rank
             FROM challenge_results
             WHERE challenge_id = ? AND difficulty = ?
               AND (
                    best_distance > ?
                 OR (best_distance = ? AND duration_ms < ?)
                 OR (best_distance = ? AND duration_ms = ? AND achieved_at < ?)
                 OR (best_distance = ? AND duration_ms = ? AND achieved_at = ? AND player_id < ?)
               )`,
            [
                challengeId, difficulty,
                row.best_distance,
                row.best_distance, row.duration_ms,
                row.best_distance, row.duration_ms, row.achieved_at,
                row.best_distance, row.duration_ms, row.achieved_at, row.player_id
            ],
            { readOnly: true }
        );

        return {
            rank: rankRow ? Number(rankRow.rank) : 1,
            playerId: row.player_id,
            name: row.display_name,
            distance: Number(row.best_distance || 0),
            coins: Number(row.best_coins || 0),
            duration: Math.max(1, Math.round(Number(row.duration_ms || 0) / 1000)),
            durationMs: Number(row.duration_ms || 0),
            attempts: Number(row.attempts || 1),
            runId: row.best_run_id,
            date: String(row.achieved_at || '').split('T')[0]
        };
    }
}

