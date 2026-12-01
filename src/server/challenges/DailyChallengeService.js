// Jet Rush v1.8.0 — Daily Challenge Orchestration Service
// Enforces 13-step cost-controlled lifecycle:
// D1 cache check -> atomic DB claim -> single AI call -> strict validation -> atomic publish/fallback.

import { generateRandomHex } from '../security.js';
import { buildCanonicalChallenge, buildFallbackChallenge, computeChallengeWindow } from './ChallengeFallback.js';
import { ChallengeGenerator, AI_PROMPT_VERSION } from './ChallengeGenerator.js';
import { ChallengeRepository } from './ChallengeRepository.js';

export class DailyChallengeService {
    constructor(options = {}) {
        this.repository = options.repository || new ChallengeRepository(options.d1Client || null);
        this.generator = options.generator || new ChallengeGenerator(options.aiOptions || {});
        this.cacheTtlMs = options.cacheTtlMs || 60000;
        this.inMemoryCache = new Map();
        this.inFlightToday = new Map();
    }

    _getCached(utcDate, nowMs) {
        const hit = this.inMemoryCache.get(utcDate);
        if (!hit) return null;
        if (nowMs > hit.cacheExpiresAt) {
            this.inMemoryCache.delete(utcDate);
            return null;
        }
        return {
            ...hit.challenge,
            remainingMs: Math.max(0, Date.parse(hit.challenge.expiresAt) - nowMs)
        };
    }

    _setCached(utcDate, challenge, nowMs) {
        if (this.inMemoryCache.size > 16) {
            const oldest = this.inMemoryCache.keys().next().value;
            if (oldest !== undefined) this.inMemoryCache.delete(oldest);
        }
        this.inMemoryCache.set(utcDate, {
            challenge,
            cacheExpiresAt: nowMs + this.cacheTtlMs
        });
    }

    async getTodayChallenge({ utcDate = null, nowMs = Date.now(), bypassCache = false } = {}) {
        const win = computeChallengeWindow(utcDate, nowMs);
        const targetDate = win.utcDate;

        // 1. Fast isolate read cache (zero DB/AI calls on page refresh)
        if (!bypassCache) {
            const cached = this._getCached(targetDate, nowMs);
            if (cached) return cached;
        }

        // 2. Coalesce concurrent requests inside the same isolate
        if (this.inFlightToday.has(targetDate)) {
            return this.inFlightToday.get(targetDate);
        }

        const promise = this._resolveOrGenerateChallenge(targetDate, win.utcMonth, nowMs)
            .finally(() => {
                this.inFlightToday.delete(targetDate);
            });
        this.inFlightToday.set(targetDate, promise);
        return promise;
    }

    async _resolveOrGenerateChallenge(utcDate, utcMonth, nowMs) {
        // Step 1-2: Check D1 for already-published canonical challenge
        let existing = null;
        try {
            existing = await this.repository.getPublishedChallenge(utcDate, nowMs);
        } catch (err) {
            // D1 unavailable: NEVER spend AI credits when persistent ledger cannot guard against duplicates!
            return buildFallbackChallenge(utcDate, 'D1_UNAVAILABLE', nowMs);
        }

        if (existing) {
            this._setCached(utcDate, existing, nowMs);
            return existing;
        }

        // Step 3: If AI Gateway is not configured, publish deterministic challenge without consuming AI claim
        if (!this.generator.isConfigured()) {
            const fallback = buildFallbackChallenge(utcDate, 'AI_NOT_CONFIGURED', nowMs);
            try {
                await this.repository.finalizeGenerationFallback({
                    challenge: fallback,
                    claimId: null,
                    fallbackReason: 'AI_NOT_CONFIGURED'
                });
            } catch (e) {}
            this._setCached(utcDate, fallback, nowMs);
            return fallback;
        }

        // Step 4-5: Atomically claim the single daily generation slot & verify monthly budget in D1
        const claimId = `claim_${generateRandomHex(8)}`;
        let claimResult;
        try {
            claimResult = await this.repository.claimDailyGeneration({
                utcDate,
                utcMonth,
                claimId,
                modelIdentifier: this.generator.config.model,
                promptVersion: AI_PROMPT_VERSION,
                monthlyBudget: this.generator.config.monthlyBudget,
                attemptedAt: new Date(nowMs).toISOString()
            });
        } catch (err) {
            // D1 claim error: fail safe to deterministic fallback without calling paid AI!
            return buildFallbackChallenge(utcDate, 'D1_CLAIM_ERROR', nowMs);
        }

        // Another POP/request already claimed today OR monthly budget exhausted
        if (!claimResult.claimed) {
            if (claimResult.reason === 'ALREADY_CLAIMED') {
                // Check briefly if the winning worker already published; otherwise return deterministic fallback
                try {
                    const publishedByPeer = await this.repository.getPublishedChallenge(utcDate, nowMs);
                    if (publishedByPeer) {
                        this._setCached(utcDate, publishedByPeer, nowMs);
                        return publishedByPeer;
                    }
                } catch (e) {}
                return buildFallbackChallenge(utcDate, 'GENERATION_ALREADY_CLAIMED', nowMs);
            }

            const budgetFallback = buildFallbackChallenge(utcDate, 'MONTHLY_BUDGET_EXHAUSTED', nowMs);
            try {
                await this.repository.finalizeGenerationFallback({
                    challenge: budgetFallback,
                    claimId: null,
                    fallbackReason: 'MONTHLY_BUDGET_EXHAUSTED'
                });
            } catch (e) {}
            this._setCached(utcDate, budgetFallback, nowMs);
            return budgetFallback;
        }

        // Step 6-9: Single paid AI Gateway call (NO DB transaction held open, ZERO retries)
        const genResult = await this.generator.generateNarrative(utcDate);

        if (genResult.ok) {
            const aiChallenge = buildCanonicalChallenge({
                utcDate,
                title: genResult.content.title,
                description: genResult.content.description,
                flavorText: genResult.content.flavorText,
                titleFa: genResult.content.titleFa || '',
                descriptionFa: genResult.content.descriptionFa || '',
                flavorTextFa: genResult.content.flavorTextFa || '',
                source: 'ai_generated',
                generationSource: 'ai',
                fallbackReason: null,
                modelIdentifier: genResult.model,
                promptVersion: genResult.promptVersion,
                publishedAt: new Date().toISOString(),
                nowMs
            });
            try {
                await this.repository.finalizeGenerationSuccess({
                    challenge: aiChallenge,
                    claimId,
                    usage: genResult.usage,
                    httpStatus: genResult.httpStatus
                });
                this._setCached(utcDate, aiChallenge, nowMs);
                return aiChallenge;
            } catch (e) {
                // Even if D1 finalization fails, return the validated challenge for this response
                return aiChallenge;
            }
        }

        // Step 10: AI failed or produced invalid output -> persist deterministic fallback and mark ledger failed
        const fallback = buildFallbackChallenge(utcDate, genResult.reason || 'AI_GENERATION_FAILED', nowMs);
        try {
            await this.repository.finalizeGenerationFallback({
                challenge: fallback,
                claimId,
                fallbackReason: genResult.reason || 'AI_GENERATION_FAILED',
                usage: genResult.usage,
                httpStatus: genResult.httpStatus
            });
        } catch (e) {}
        this._setCached(utcDate, fallback, nowMs);
        return fallback;
    }

    async getChallengeHistory(options = {}) {
        return this.repository.getChallengeHistory(options);
    }

    async getPlayerChallengeResult(options = {}) {
        return this.repository.getPlayerChallengeResult(options);
    }
}

