// Jet Rush v1.8.0 — Deterministic Daily Challenge Fallback & Canonical Parameter Builder
// Server remains authoritative for seed, difficulty, rulesetVersion, and UTC reset window.

import { CONSTANTS } from '../../client/config/constants.js';
import { RULESET_VERSION } from '../../shared/SimulationCore.js';
import { getAuthoritativeDailyChallenge } from '../security.js';

export function computeChallengeWindow(utcDateStr = null, nowMs = Date.now()) {
    const utcDate = (typeof utcDateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(utcDateStr))
        ? utcDateStr
        : new Date(nowMs).toISOString().split('T')[0];
    const utcMonth = utcDate.slice(0, 7);
    const expiresAt = `${utcDate}T23:59:59.999Z`;
    const expiresMs = Date.parse(expiresAt);
    const remainingMs = Math.max(0, expiresMs - nowMs);
    return { utcDate, utcMonth, expiresAt, remainingMs };
}

export function buildCanonicalChallenge({
    utcDate = null,
    title,
    description,
    flavorText = '',
    titleFa = '',
    descriptionFa = '',
    flavorTextFa = '',
    source = 'deterministic',
    generationSource = 'deterministic',
    fallbackReason = null,
    modelIdentifier = null,
    promptVersion = null,
    publishedAt = null,
    expiresAt = null,
    nowMs = Date.now()
}) {
    const base = getAuthoritativeDailyChallenge(utcDate);
    const win = computeChallengeWindow(base.date, nowMs);
    const finalPublishedAt = publishedAt || new Date(nowMs).toISOString();
    const finalExpiresAt = expiresAt || win.expiresAt;
    const isAi = generationSource === 'ai' || source === 'ai_generated';

    return {
        id: base.id,
        date: base.date,
        seed: base.seed,
        version: base.version,
        difficulty: 'pilot',
        rulesetVersion: RULESET_VERSION,
        gameVersion: CONSTANTS.GAME_VERSION,
        title: title || base.title,
        flavorText: flavorText || '',
        titleFa: titleFa || '',
        flavorTextFa: flavorTextFa || '',
        source: isAi ? 'ai_generated' : 'deterministic',
        generationSource: generationSource || (isAi ? 'ai' : 'deterministic'),
        isFallback: !isAi && Boolean(fallbackReason),
        fallbackReason: fallbackReason || null,
        publicationStatus: 'published',
        publishedAt: finalPublishedAt,
        expiresAt: finalExpiresAt,
        remainingMs: Math.max(0, Date.parse(finalExpiresAt) - nowMs),
        modelIdentifier: isAi ? (modelIdentifier || null) : null,
        promptVersion: promptVersion || null,
        rules: {
            mode: 'daily',
            difficulty: 'pilot',
            hazardMultiplier: 1.0,
            description: description || base.rules.description,
            flavorText: flavorText || '',
            titleFa: titleFa || '',
            descriptionFa: descriptionFa || '',
            flavorTextFa: flavorTextFa || ''
        }
    };
}

export function buildFallbackChallenge(utcDate = null, fallbackReason = 'FALLBACK_DEFAULT', nowMs = Date.now()) {
    const base = getAuthoritativeDailyChallenge(utcDate);
    return buildCanonicalChallenge({
        utcDate: base.date,
        title: base.title,
        description: base.rules.description,
        flavorText: '',
        source: 'deterministic',
        generationSource: fallbackReason ? 'fallback' : 'deterministic',
        fallbackReason,
        publishedAt: new Date(nowMs).toISOString(),
        nowMs
    });
}

