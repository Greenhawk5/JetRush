// Jet Rush v1.7.0 — Persistent Storage Engine (Cloudflare D1 Primary + Local Unit-Test Fallback)
// Operates directly in ArvanCloud Edge Computing (V8 Service Worker) and Node.js.
// Enforces fail-closed persistence when Cloudflare D1 is configured.

import { DEFAULT_LOADOUT, getDefaultItemIds, normalizeLoadout } from '../shared/CosmeticCatalog.js';
import { LocalRunTokenStore, sanitizeDisplayName, normalizeDisplayNameKey, recordSessionRevocation } from './security.js';
import { loadD1Config } from './database/DatabaseConfig.js';
import { D1Client } from './database/D1Client.js';
import {
    D1Repository,
    getUtcDateKey,
    getIsoUtcWeekKey,
    normalizeRunMode,
    normalizeDifficulty,
    normalizeLeaderboardType,
    createEmptyModeRecords,
    normalizeModeRecords,
    resolveScopeKey
} from './database/D1Repository.js';
import { EconomyRepository } from './economy/EconomyRepository.js';
import { PromoRepository } from './economy/PromoRepository.js';

export class PersistentStore {
    constructor(options = {}) {
        // 1. Primary Production Backend: Cloudflare D1
        if (options.d1Repository) {
            this.d1Repository = options.d1Repository;
            this.d1Client = options.d1Client || options.d1Repository.client || null;
        } else if (options.d1Client) {
            this.d1Client = options.d1Client;
            this.d1Repository = new D1Repository(this.d1Client);
        } else {
            const d1Config = loadD1Config(options);
            this.d1Client = d1Config.configured ? new D1Client({ config: d1Config, fetchImpl: options.fetchImpl }) : null;
            this.d1Repository = this.d1Client ? new D1Repository(this.d1Client) : null;
        }

        // 1b. Authoritative Virtual Economy & Promo Repositories (share D1Client)
        this.economyRepository = options.economyRepository || new EconomyRepository({ d1Client: this.d1Client });
        this.promoRepository = options.promoRepository || new PromoRepository({
            d1Client: this.d1Client,
            economyRepository: this.economyRepository
        });

        // 2. Legacy Gateway Compatibility (used only when explicitly passed in legacy unit tests)
        this.gatewayUrl = options.gatewayUrl || (typeof ARVAN_DB_GATEWAY_URL !== 'undefined' ? ARVAN_DB_GATEWAY_URL : null);
        this.gatewayKey = options.gatewayKey || (typeof ARVAN_DB_GATEWAY_KEY !== 'undefined' ? ARVAN_DB_GATEWAY_KEY : null);
        this.timeoutMs = options.timeoutMs || 2500;

        // 3. In-Isolate Bounded Edge Response Cache (10s TTL for public leaderboard & daily challenge reads)
        this.cacheTtlMs = options.cacheTtlMs || 10000;
        this.leaderboardCache = new Map();
        this.dailyChallengeCache = new Map();
        this.playerAuthCache = new Map();

        // 4. Local Isolate Replay Guard & Memory Store (used ONLY when D1 is unconfigured in local tests)
        this.localReplayStore = options.replayStore || new LocalRunTokenStore();
        this.inFlightRuns = new Set();
        this.localLeaderboard = [];
        this.localPlayers = new Map();
        this.localRuns = [];
        this.localChallenges = new Map();
    }

    isD1Configured() {
        return Boolean(this.d1Repository && this.d1Repository.isConfigured());
    }

    isGatewayConfigured() {
        return !!(this.gatewayUrl && this.gatewayUrl.trim().length > 0);
    }

    isConfigured() {
        return this.isD1Configured() || this.isGatewayConfigured();
    }

    invalidateLeaderboardCache() {
        this.leaderboardCache.clear();
    }

    _getCached(cacheMap, key) {
        const hit = cacheMap.get(key);
        if (!hit) return null;
        if (Date.now() > hit.expiresAt) {
            cacheMap.delete(key);
            return null;
        }
        return hit.value;
    }

    _setCached(cacheMap, key, value, ttlMs = this.cacheTtlMs, maxEntries = 120) {
        if (cacheMap.size >= maxEntries) {
            const firstKey = cacheMap.keys().next().value;
            if (firstKey !== undefined) cacheMap.delete(firstKey);
        }
        cacheMap.set(key, { value, expiresAt: Date.now() + ttlMs });
    }

    // --- PLAYER IDENTITY & PROFILE METHODS ---

    _isUniqueConstraintError(err) {
        if (!err) return false;
        if (err.isConstraint || err.isUniqueViolation) return true;
        return /UNIQUE constraint failed|idx_players_display_name_normalized/i.test(String(err.message || err.cause || ''));
    }

    async checkDisplayNameAvailability(rawName, requesterPlayerId = null) {
        const cleanName = sanitizeDisplayName(rawName, '');
        const normalizedName = normalizeDisplayNameKey(rawName);
        if (!cleanName || !normalizedName) {
            return {
                success: true,
                valid: false,
                available: false,
                reason: 'INVALID',
                normalizedName: ''
            };
        }

        if (this.isD1Configured()) {
            try {
                const ownerId = await this.d1Repository.findDisplayNameOwner(normalizedName);
                if (!ownerId) {
                    return { success: true, valid: true, available: true, reason: 'AVAILABLE', normalizedName };
                }
                if (requesterPlayerId && ownerId === requesterPlayerId) {
                    return { success: true, valid: true, available: true, isOwnName: true, reason: 'OWN_NAME', normalizedName };
                }
                return { success: true, valid: true, available: false, reason: 'TAKEN', normalizedName };
            } catch (err) {
                return {
                    success: false,
                    status: 503,
                    code: 'PERSISTENCE_UNAVAILABLE',
                    message: 'Unable to check username availability right now'
                };
            }
        }

        for (const p of this.localPlayers.values()) {
            const pNorm = normalizeDisplayNameKey(p.displayName);
            if (pNorm === normalizedName) {
                if (requesterPlayerId && p.playerId === requesterPlayerId) {
                    return { success: true, valid: true, available: true, isOwnName: true, reason: 'OWN_NAME', normalizedName };
                }
                return { success: true, valid: true, available: false, reason: 'TAKEN', normalizedName };
            }
        }
        return { success: true, valid: true, available: true, reason: 'AVAILABLE', normalizedName };
    }

    _defaultBootstrapPayload(playerId, profile) {
        const nowIso = new Date().toISOString();
        const stats = (profile && profile.stats) || {};
        return {
            modeRecords: normalizeModeRecords(stats.modeRecords),
            wallet: {
                playerId,
                balance: Number(stats.totalCoins || 0),
                lifetimeEarned: Number(stats.totalCoins || 0),
                lifetimeSpent: 0,
                updatedAt: nowIso
            },
            ownedItemIds: getDefaultItemIds(),
            loadout: { ...DEFAULT_LOADOUT }
        };
    }

    async getPlayerBootstrap(playerId, { createIfMissing = false, displayName = null } = {}) {
        if (!playerId) {
            return { success: false, status: 400, code: 'INVALID_REQUEST', message: 'Missing playerId' };
        }
        if (this.isD1Configured()) {
            try {
                let boot = await this.d1Repository.getPlayerBootstrap(playerId);
                if (!boot && createIfMissing) {
                    const fallbackName = sanitizeDisplayName(displayName, `Pilot-${playerId.slice(-4).toUpperCase()}`);
                    const ensured = await this.ensurePlayer(playerId, fallbackName, 'anonymous', { includeBootstrap: true });
                    if (!ensured.success) return ensured;
                    return {
                        success: true,
                        playerId,
                        profile: ensured.profile,
                        ...ensured.bootstrap,
                        storage: 'cloudflare_d1'
                    };
                }
                if (!boot) {
                    return { success: false, status: 404, code: 'PLAYER_NOT_FOUND', message: 'Player profile not found' };
                }
                return { success: true, ...boot };
            } catch (err) {
                if (err && /no such table/i.test(String(err.message || ''))) {
                    const prof = await this.getPlayerProfile(playerId);
                    if (!prof.success) return prof;
                    const [wRes, iRes, lRes] = await Promise.all([
                        this.economyRepository.getWallet(playerId, { includeRecentLedger: false }),
                        this.economyRepository.getInventory(playerId),
                        this.economyRepository.getLoadout(playerId)
                    ]);
                    return {
                        success: true,
                        playerId,
                        profile: prof.profile,
                        modeRecords: normalizeModeRecords(prof.profile && prof.profile.stats && prof.profile.stats.modeRecords),
                        wallet: wRes.wallet,
                        ownedItemIds: iRes.ownedItemIds,
                        inventoryItems: iRes.items,
                        loadout: lRes.loadout,
                        storage: 'cloudflare_d1'
                    };
                }
                return {
                    success: false,
                    status: 503,
                    code: 'PERSISTENCE_UNAVAILABLE',
                    message: 'Unable to load player bootstrap state from persistent storage',
                    storage: 'cloudflare_d1'
                };
            }
        }

        let p = this.localPlayers.get(playerId);
        if (!p && createIfMissing) {
            const fallbackName = sanitizeDisplayName(displayName, `Pilot-${playerId.slice(-4).toUpperCase()}`);
            const ensured = await this.ensurePlayer(playerId, fallbackName, 'anonymous', { includeBootstrap: true });
            p = ensured.profile;
        }
        if (!p) {
            return { success: false, status: 404, code: 'PLAYER_NOT_FOUND', message: 'Player profile not found' };
        }
        const [wRes, iRes, lRes] = await Promise.all([
            this.economyRepository.getWallet(playerId, { includeRecentLedger: false }),
            this.economyRepository.getInventory(playerId),
            this.economyRepository.getLoadout(playerId)
        ]);
        return {
            success: true,
            playerId,
            profile: p,
            modeRecords: normalizeModeRecords(p.stats && p.stats.modeRecords),
            wallet: wRes.wallet,
            ownedItemIds: iRes.ownedItemIds,
            inventoryItems: iRes.items,
            loadout: lRes.loadout,
            storage: 'edge_cache'
        };
    }

    async ensurePlayer(playerId, displayName, identityType = 'anonymous', options = {}) {
        const enforceUnique = Boolean(options && options.enforceUnique);
        const existingSession = Boolean(options && options.existingSession);
        const includeBootstrap = Boolean(options && options.includeBootstrap);
        const cleanName = sanitizeDisplayName(displayName, 'Pilot');
        const normalizedName = normalizeDisplayNameKey(cleanName);
        const nowIso = new Date().toISOString();

        if (enforceUnique && normalizedName) {
            const avail = await this.checkDisplayNameAvailability(cleanName, playerId);
            if (!avail.success) return avail;
            if (!avail.available) {
                return {
                    success: false,
                    status: 409,
                    code: 'USERNAME_TAKEN',
                    message: 'This username is already taken. Please choose another one.'
                };
            }
        }

        if (this.isD1Configured()) {
            try {
                // Fast read-only path for authenticated returning players: zero D1 writes!
                if (existingSession) {
                    const boot = await this.d1Repository.getPlayerBootstrap(playerId).catch(() => null);
                    if (boot && boot.profile) {
                        const res = { success: true, profile: boot.profile, storage: 'cloudflare_d1' };
                        if (includeBootstrap) {
                            res.bootstrap = {
                                modeRecords: boot.modeRecords,
                                wallet: boot.wallet,
                                ownedItemIds: boot.ownedItemIds,
                                loadout: boot.loadout
                            };
                        }
                        return res;
                    }
                }

                const profile = await this.d1Repository.ensurePlayer(playerId, cleanName, identityType, nowIso);
                const res = { success: true, profile, storage: 'cloudflare_d1' };
                if (includeBootstrap) {
                    res.bootstrap = this._defaultBootstrapPayload(playerId, profile);
                }
                return res;
            } catch (err) {
                if (this._isUniqueConstraintError(err)) {
                    return {
                        success: false,
                        status: 409,
                        code: 'USERNAME_TAKEN',
                        message: 'This username is already taken. Please choose another one.',
                        storage: 'cloudflare_d1'
                    };
                }
                return {
                    success: false,
                    status: 503,
                    code: 'PERSISTENCE_UNAVAILABLE',
                    message: 'Persistent player storage is temporarily unavailable',
                    storage: 'cloudflare_d1'
                };
            }
        }

        // Local unit-test fallback
        let p = this.localPlayers.get(playerId);
        if (!p) {
            p = {
                playerId,
                displayName: cleanName,
                displayNameNormalized: normalizedName,
                identityType,
                sessionVersion: 1,
                tokenRevokedBefore: 0,
                createdAt: nowIso,
                updatedAt: nowIso,
                lastSeenAt: nowIso,
                stats: {
                    totalRuns: 0,
                    verifiedRuns: 0,
                    bestDistance: 0,
                    bestScore: 0,
                    bestCoinsSingleRun: 0,
                    totalCoins: 0,
                    totalDistance: 0,
                    totalPlayTimeMs: 0,
                    lastRunAt: null,
                    modeRecords: createEmptyModeRecords()
                }
            };
            this.localPlayers.set(playerId, p);
        } else {
            p.lastSeenAt = nowIso;
        }
        const localRes = { success: true, profile: p, storage: 'edge_cache' };
        if (includeBootstrap) {
            const [wRes, iRes, lRes] = await Promise.all([
                this.economyRepository.getWallet(playerId, { includeRecentLedger: false }),
                this.economyRepository.getInventory(playerId),
                this.economyRepository.getLoadout(playerId)
            ]);
            localRes.bootstrap = {
                modeRecords: normalizeModeRecords(p.stats && p.stats.modeRecords),
                wallet: wRes.wallet,
                ownedItemIds: iRes.ownedItemIds,
                loadout: lRes.loadout
            };
        }
        return localRes;
    }

    async updatePlayerDisplayName(playerId, displayName) {
        const cleanName = sanitizeDisplayName(displayName, '');
        if (!cleanName) {
            return {
                success: false,
                status: 400,
                code: 'INVALID_DISPLAY_NAME',
                message: 'Display name must be 1 to 16 valid characters'
            };
        }
        const avail = await this.checkDisplayNameAvailability(cleanName, playerId);
        if (!avail.success) return avail;
        if (!avail.available) {
            return {
                success: false,
                status: 409,
                code: 'USERNAME_TAKEN',
                message: 'This username is already taken. Please choose another one.'
            };
        }
        const nowIso = new Date().toISOString();

        if (this.isD1Configured()) {
            try {
                const profile = await this.d1Repository.updatePlayerDisplayName(playerId, cleanName, nowIso);
                this.playerAuthCache.delete(playerId);
                this.invalidateLeaderboardCache();
                return { success: true, profile, storage: 'cloudflare_d1' };
            } catch (err) {
                if (this._isUniqueConstraintError(err)) {
                    return {
                        success: false,
                        status: 409,
                        code: 'USERNAME_TAKEN',
                        message: 'This username is already taken. Please choose another one.',
                        storage: 'cloudflare_d1'
                    };
                }
                return {
                    success: false,
                    status: 503,
                    code: 'PERSISTENCE_UNAVAILABLE',
                    message: 'Unable to update player profile in persistent storage',
                    storage: 'cloudflare_d1'
                };
            }
        }

        const ensured = await this.ensurePlayer(playerId, cleanName);
        ensured.profile.displayName = cleanName;
        ensured.profile.displayNameNormalized = normalizeDisplayNameKey(cleanName);
        ensured.profile.updatedAt = nowIso;
        for (const row of this.localLeaderboard) {
            if (row.playerId === playerId) row.name = cleanName;
        }
        this.invalidateLeaderboardCache();
        return { success: true, profile: ensured.profile, storage: 'edge_cache' };
    }

    async getPlayerProfile(playerId) {
        if (this.isD1Configured()) {
            try {
                const profile = await this.d1Repository.getPlayerProfile(playerId);
                if (!profile) {
                    return { success: false, status: 404, code: 'PLAYER_NOT_FOUND', message: 'Player profile not found' };
                }
                return { success: true, profile, storage: 'cloudflare_d1' };
            } catch (err) {
                return {
                    success: false,
                    status: 503,
                    code: 'PERSISTENCE_UNAVAILABLE',
                    message: 'Unable to load player profile from persistent storage',
                    storage: 'cloudflare_d1'
                };
            }
        }

        const p = this.localPlayers.get(playerId);
        if (!p) {
            return { success: false, status: 404, code: 'PLAYER_NOT_FOUND', message: 'Player profile not found' };
        }
        return { success: true, profile: p, storage: 'edge_cache' };
    }

    async getPlayerModeRecords(playerId) {
        if (this.isD1Configured()) {
            try {
                const modeRecords = await this.d1Repository.getPlayerModeRecords(playerId);
                return { success: true, modeRecords, storage: 'cloudflare_d1' };
            } catch (err) {
                return {
                    success: false,
                    status: 503,
                    code: 'PERSISTENCE_UNAVAILABLE',
                    message: 'Unable to load per-mode records from persistent storage',
                    storage: 'cloudflare_d1'
                };
            }
        }
        const p = this.localPlayers.get(playerId);
        const modeRecords = normalizeModeRecords(p && p.stats && p.stats.modeRecords);
        return { success: true, modeRecords, storage: 'edge_cache' };
    }

    async getPlayerAuthState(playerId) {
        if (!playerId) return { exists: false, sessionVersion: 1, tokenRevokedBefore: 0 };
        const cached = this._getCached(this.playerAuthCache, playerId);
        if (cached) return cached;

        if (this.isD1Configured()) {
            try {
                const state = await this.d1Repository.getPlayerAuthState(playerId);
                this._setCached(this.playerAuthCache, playerId, state, 15000, 500);
                return state;
            } catch (err) {
                return { exists: false, sessionVersion: 1, tokenRevokedBefore: 0 };
            }
        }

        const p = this.localPlayers.get(playerId);
        if (!p) return { exists: false, displayName: '', sessionVersion: 1, tokenRevokedBefore: 0 };
        return {
            exists: true,
            displayName: p.displayName || '',
            sessionVersion: Math.max(1, Number(p.sessionVersion || 1)),
            tokenRevokedBefore: Math.max(0, Number(p.tokenRevokedBefore || 0))
        };
    }

    async revokePlayerSessions(playerId) {
        const nowSec = Math.floor(Date.now() / 1000);
        const nowIso = new Date().toISOString();
        this.playerAuthCache.delete(playerId);

        if (this.isD1Configured()) {
            try {
                const res = await this.d1Repository.revokePlayerSessions(playerId, nowSec, nowIso);
                recordSessionRevocation(playerId, {
                    sessionVersion: res.sessionVersion,
                    revokedBefore: res.tokenRevokedBefore
                });
                return { success: true, ...res, storage: 'cloudflare_d1' };
            } catch (err) {
                return {
                    success: false,
                    status: 503,
                    code: 'PERSISTENCE_UNAVAILABLE',
                    message: 'Unable to revoke player sessions in persistent storage'
                };
            }
        }

        const p = this.localPlayers.get(playerId);
        const nextSv = p ? Math.max(1, Number(p.sessionVersion || 1)) + 1 : 2;
        if (p) {
            p.sessionVersion = nextSv;
            p.tokenRevokedBefore = nowSec;
            p.updatedAt = nowIso;
        }
        recordSessionRevocation(playerId, { sessionVersion: nextSv, revokedBefore: nowSec });
        return { success: true, sessionVersion: nextSv, tokenRevokedBefore: nowSec, storage: 'edge_cache' };
    }

    async getPlayerRuns(playerId, options = {}) {
        const limit = Math.min(50, Math.max(1, parseInt(options.limit, 10) || 15));
        const offset = Math.max(0, parseInt(options.offset, 10) || 0);

        if (this.isD1Configured()) {
            try {
                const result = await this.d1Repository.getPlayerRuns(playerId, { limit, offset });
                return { success: true, ...result, storage: 'cloudflare_d1' };
            } catch (err) {
                return {
                    success: false,
                    status: 503,
                    code: 'PERSISTENCE_UNAVAILABLE',
                    message: 'Unable to load player runs from persistent storage',
                    storage: 'cloudflare_d1'
                };
            }
        }

        const filtered = this.localRuns
            .filter(r => r.playerId === playerId)
            .sort((a, b) => (b.verifiedAt || '').localeCompare(a.verifiedAt || ''));
        return {
            success: true,
            total: filtered.length,
            limit,
            offset,
            runs: filtered.slice(offset, offset + limit),
            storage: 'edge_cache'
        };
    }

    // --- ATOMIC VERIFIED RUN PERSISTENCE ---

    async recordVerifiedRun(runData) {
        const {
            runId,
            challengeId = 'daily',
            playerId = 'anon',
            expiresAt,
            displayName = 'Pilot',
            distance = 0,
            coins = 0,
            durationMs = 1000,
            seed = 0,
            difficulty = 'pilot',
            mode = 'daily',
            deathCause = 'unknown',
            ticksSimulated = 0,
            rulesetVersion = '1.6.1-r1',
            replayHash = null,
            dailyChallenge = null,
            version = '1.7.0'
        } = runData;

        const cleanName = sanitizeDisplayName(displayName, 'Pilot');
        const normDiff = normalizeDifficulty(difficulty);
        const normMode = normalizeRunMode(mode);

        // 1. Synchronous in-flight & local replay guard before any await
        if (this.inFlightRuns.has(runId)) {
            return {
                success: false,
                status: 409,
                code: 'RUN_IN_PROGRESS',
                message: 'This run session is currently being recorded',
                persistent: false
            };
        }
        if (this.localReplayStore.isConsumed(runId)) {
            return {
                success: false,
                status: 409,
                code: 'RUN_ALREADY_CONSUMED',
                message: 'This run session token has already been submitted and consumed in active memory',
                persistent: this.isD1Configured()
            };
        }

        this.inFlightRuns.add(runId);
        try {
            // 2A. Primary Production Path: Cloudflare D1 (STRICT FAIL-CLOSED)
            if (this.isD1Configured()) {
                try {
                    const result = await this.d1Repository.recordVerifiedRunBatch({
                        runId,
                        playerId,
                        displayName: cleanName,
                        challengeId,
                        mode: normMode,
                        difficulty: normDiff,
                        distance,
                        coins,
                        score: distance,
                        durationMs,
                        seed,
                        deathCause,
                        ticksSimulated,
                        gameVersion: version,
                        rulesetVersion,
                        replayHash,
                        dailyChallenge
                    });

                    this.localReplayStore.consume(runId, runData);
                    this.invalidateLeaderboardCache();

                    return {
                        success: true,
                        status: 200,
                        code: 'VERIFIED_AND_RECORDED',
                        persistent: true,
                        degraded: false,
                        rank: result.rank,
                        wallet: result.wallet || null,
                        modeRecords: result.modeRecords || null,
                        storage: 'cloudflare_d1'
                    };
                } catch (err) {
                    if (err && err.isUniqueViolation) {
                        this.localReplayStore.consume(runId, runData);
                        return {
                            success: false,
                            status: 409,
                            code: 'RUN_ALREADY_CONSUMED',
                            message: 'This run session token has already been submitted and consumed in persistent storage',
                            persistent: true
                        };
                    }
                    // Fail closed: NEVER pretend score was persisted if D1 failed!
                    return {
                        success: false,
                        status: 503,
                        code: 'PERSISTENCE_UNAVAILABLE',
                        errorDetailCode: (err && err.code) || 'PERSISTENCE_UNAVAILABLE',
                        message: 'Persistent database is temporarily unavailable; verified score could not be saved',
                        persistent: false,
                        retryable: Boolean(err && err.retryable)
                    };
                }
            }

            // 2B. Legacy Gateway Path (preserved strictly for existing unit tests)
            if (this.isGatewayConfigured()) {
                try {
                    const controller = new AbortController();
                    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

                    const headers = { 'Content-Type': 'application/json' };
                    if (this.gatewayKey) {
                        headers['Authorization'] = `Bearer ${this.gatewayKey}`;
                    }

                    const response = await fetch(`${this.gatewayUrl}/gateway/record-run`, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({
                            runId,
                            challengeId,
                            playerId,
                            expiresAt: new Date((expiresAt || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
                            displayName: cleanName,
                            distance,
                            coins,
                            durationMs,
                            seed,
                            version
                        }),
                        signal: controller.signal
                    });

                    clearTimeout(timer);

                    if (response.status === 409) {
                        this.localReplayStore.consume(runId, runData);
                        return {
                            success: false,
                            status: 409,
                            code: 'RUN_ALREADY_CONSUMED',
                            message: 'This run session token has already been submitted and consumed in persistent storage',
                            persistent: true
                        };
                    }

                    if (response.ok) {
                        const data = await response.json();
                        this.localReplayStore.consume(runId, runData);
                        this.recordLocalEntry({
                            playerId,
                            name: cleanName,
                            distance,
                            coins,
                            durationMs,
                            duration: Math.max(1, Math.round(durationMs / 1000)),
                            challengeId,
                            difficulty: normDiff
                        });

                        return {
                            success: true,
                            status: 200,
                            code: 'VERIFIED_AND_RECORDED',
                            persistent: true,
                            rank: data.rank || this.calculateLocalRank(distance, normDiff),
                            storage: 'arvan_dbaas'
                        };
                    }
                } catch (err) {
                    // Legacy gateway fallback for legacy unit test
                }
            }

            // Re-check local store after await
            if (this.localReplayStore.isConsumed(runId)) {
                return {
                    success: false,
                    status: 409,
                    code: 'RUN_ALREADY_CONSUMED',
                    message: 'This run session token has already been submitted and consumed in active memory',
                    persistent: false
                };
            }

            // 3. Local Unit-Test / Unconfigured Dev Memory Store
            this.localReplayStore.consume(runId, runData);
            const nowIso = new Date().toISOString();
            const utcDate = getUtcDateKey();
            const utcWeek = getIsoUtcWeekKey();

            const ensured = await this.ensurePlayer(playerId, cleanName);
            const st = ensured.profile.stats;
            if (!st.modeRecords) st.modeRecords = createEmptyModeRecords();
            st.modeRecords[normMode][normDiff] = Math.max(st.modeRecords[normMode][normDiff] || 0, distance);
            st.totalRuns += 1;
            st.verifiedRuns += 1;
            st.bestDistance = Math.max(st.bestDistance, distance);
            st.bestScore = Math.max(st.bestScore, distance);
            st.bestCoinsSingleRun = Math.max(st.bestCoinsSingleRun, coins);
            st.totalCoins += coins;
            st.totalDistance += distance;
            st.totalPlayTimeMs += durationMs;
            st.lastRunAt = nowIso;
            if (this.economyRepository && typeof this.economyRepository.creditLocalRunReward === 'function') {
                this.economyRepository.creditLocalRunReward(playerId, runId, coins, nowIso);
            }

            this.localRuns.push({
                runId,
                playerId,
                challengeId,
                mode: normMode,
                difficulty: normDiff,
                distance,
                coins,
                score: distance,
                durationMs,
                deathCause,
                ticksSimulated,
                gameVersion: version,
                rulesetVersion,
                verifiedAt: nowIso
            });

            const localRank = this.recordLocalEntry({
                playerId,
                name: cleanName,
                distance,
                coins,
                durationMs,
                duration: Math.max(1, Math.round(durationMs / 1000)),
                challengeId,
                difficulty: normDiff,
                utcDate,
                utcWeek
            });

            return {
                success: true,
                status: 200,
                code: 'VERIFIED_AND_RECORDED',
                persistent: false,
                degraded: true,
                rank: localRank,
                modeRecords: normalizeModeRecords(st.modeRecords),
                storage: 'edge_cache'
            };
        } finally {
            this.inFlightRuns.delete(runId);
        }
    }

    // --- LEADERBOARD QUERIES ---

    async getLeaderboard(options = {}) {
        const type = normalizeLeaderboardType(options.type);
        const difficulty = options.difficulty ? normalizeDifficulty(options.difficulty) : null;
        const effectiveDiff = difficulty || 'pilot';
        const scopeKey = resolveScopeKey(type, {
            date: options.date,
            week: options.week,
            challengeId: options.challengeId
        });
        const safeLimit = Math.min(50, Math.max(1, parseInt(options.limit, 10) || 10));
        const safeOffset = Math.max(0, parseInt(options.offset, 10) || 0);
        const playerId = (typeof options.playerId === 'string' && options.playerId.length > 0) ? options.playerId : null;

        // 1. Primary Production Path: Cloudflare D1 (with 30s public Edge response cache)
        if (this.isD1Configured()) {
            const cacheKey = `${type}|${effectiveDiff}|${scopeKey}|${safeLimit}|${safeOffset}`;
            if (!playerId && !options.bypassCache) {
                const cached = this._getCached(this.leaderboardCache, cacheKey);
                if (cached) {
                    return { ...cached, cached: true };
                }
            }

            try {
                const result = await this.d1Repository.getLeaderboard({
                    type,
                    difficulty: effectiveDiff,
                    date: options.date,
                    week: options.week,
                    challengeId: options.challengeId,
                    limit: safeLimit,
                    offset: safeOffset,
                    playerId
                });
                if (!playerId) {
                    this._setCached(this.leaderboardCache, cacheKey, result, this.cacheTtlMs);
                }
                return { ...result, cached: false };
            } catch (err) {
                return {
                    success: false,
                    status: 503,
                    code: 'PERSISTENCE_UNAVAILABLE',
                    errorDetailCode: (err && err.code) || 'PERSISTENCE_UNAVAILABLE',
                    message: 'Persistent leaderboard storage is temporarily unavailable',
                    type,
                    scopeKey,
                    difficulty: effectiveDiff,
                    source: 'cloudflare_d1',
                    total: 0,
                    limit: safeLimit,
                    offset: safeOffset,
                    leaderboard: [],
                    playerRank: null
                };
            }
        }

        // 2. Legacy Gateway Path
        if (this.isGatewayConfigured()) {
            try {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), this.timeoutMs);
                const headers = {};
                if (this.gatewayKey) headers['Authorization'] = `Bearer ${this.gatewayKey}`;

                const qParams = {
                    type,
                    challengeId: options.challengeId || 'daily',
                    limit: String(safeLimit),
                    offset: String(safeOffset)
                };
                if (difficulty) qParams.difficulty = difficulty;
                const q = new URLSearchParams(qParams);

                const response = await fetch(`${this.gatewayUrl}/gateway/leaderboard?${q.toString()}`, {
                    headers,
                    signal: controller.signal
                });
                clearTimeout(timer);

                if (response.ok) {
                    const data = await response.json();
                    if (data && Array.isArray(data.leaderboard)) {
                        return {
                            success: true,
                            type,
                            scopeKey,
                            difficulty: effectiveDiff,
                            source: 'arvan_dbaas',
                            total: data.total || data.leaderboard.length,
                            limit: safeLimit,
                            offset: safeOffset,
                            leaderboard: data.leaderboard,
                            playerRank: null
                        };
                    }
                }
            } catch (err) {}
        }

        // 3. Local Unit-Test Memory Store
        return this.getLocalLeaderboard(type, options.challengeId || 'daily', safeLimit, safeOffset, difficulty, scopeKey, options.playerId || null);
    }

    async getPlayerLeaderboardRank({ playerId, type = 'global', difficulty = 'pilot', date = null, week = null, challengeId = null } = {}) {
        const normType = normalizeLeaderboardType(type);
        const normDiff = normalizeDifficulty(difficulty);
        const scopeKey = resolveScopeKey(normType, { date, week, challengeId });

        if (this.isD1Configured()) {
            try {
                const entry = await this.d1Repository.getPlayerRank({
                    playerId,
                    type: normType,
                    difficulty: normDiff,
                    scopeKey
                });
                return {
                    success: true,
                    type: normType,
                    scopeKey,
                    difficulty: normDiff,
                    source: 'cloudflare_d1',
                    ranked: Boolean(entry),
                    rank: entry ? entry.rank : null,
                    totalPlayers: entry ? entry.totalPlayers : null,
                    entry
                };
            } catch (err) {
                return {
                    success: false,
                    status: 503,
                    code: 'PERSISTENCE_UNAVAILABLE',
                    message: 'Personal rank is temporarily unavailable'
                };
            }
        }

        const local = this.getLocalLeaderboard(normType, challengeId || 'daily', 1, 0, normDiff, scopeKey, playerId);
        return {
            success: true,
            type: normType,
            scopeKey,
            difficulty: normDiff,
            source: 'edge_cache',
            ranked: Boolean(local.playerRank),
            rank: local.playerRank ? local.playerRank.rank : null,
            totalPlayers: local.total,
            entry: local.playerRank ? { ...local.playerRank, totalPlayers: local.total } : null
        };
    }

    // --- DAILY CHALLENGE PERSISTENCE ---

    async getOrCreateDailyChallenge(challengeObj) {
        if (!challengeObj) return null;
        const cacheKey = challengeObj.id || challengeObj.date;
        const cached = this._getCached(this.dailyChallengeCache, cacheKey);
        if (cached) return cached;

        if (this.isD1Configured()) {
            try {
                const stored = await this.d1Repository.getOrCreateDailyChallenge(challengeObj);
                this._setCached(this.dailyChallengeCache, cacheKey, stored, 300000, 32);
                return stored;
            } catch (err) {
                // Daily challenge metadata is deterministic; fall back to canonical object on transient read error
                return challengeObj;
            }
        }

        if (!this.localChallenges.has(cacheKey)) {
            this.localChallenges.set(cacheKey, challengeObj);
        }
        return this.localChallenges.get(cacheKey);
    }

    async getChallengeResults(options = {}) {
        const challengeId = options.challengeId || `daily-${getUtcDateKey()}`;
        const difficulty = normalizeDifficulty(options.difficulty);
        const limit = Math.min(50, Math.max(1, parseInt(options.limit, 10) || 10));
        const offset = Math.max(0, parseInt(options.offset, 10) || 0);

        const requesterId = options.playerId || null;

        if (this.isD1Configured()) {
            try {
                return await this.d1Repository.getChallengeResults({ challengeId, difficulty, limit, offset, playerId: requesterId });
            } catch (err) {
                return {
                    success: false,
                    status: 503,
                    code: 'PERSISTENCE_UNAVAILABLE',
                    message: 'Daily challenge results are temporarily unavailable',
                    challengeId,
                    difficulty,
                    source: 'cloudflare_d1',
                    total: 0,
                    results: []
                };
            }
        }

        const list = this.localLeaderboard
            .filter(item => item.challengeId === challengeId && (item.difficulty || 'pilot') === difficulty);
        return {
            success: true,
            challengeId,
            difficulty,
            source: 'edge_cache',
            total: list.length,
            limit,
            offset,
            results: list.slice(offset, offset + limit).map((item, idx) => ({
                rank: offset + idx + 1,
                isSelf: Boolean(requesterId && item.playerId === requesterId),
                name: item.name,
                distance: item.distance,
                coins: item.coins,
                duration: item.duration,
                attempts: 1,
                date: item.verifiedAt
            }))
        };
    }

    // --- LOCAL MEMORY HELPERS (UNIT TESTS ONLY) ---

    recordLocalEntry(entry) {
        const cleanName = sanitizeDisplayName(entry.name, 'Pilot');
        const dateStr = entry.utcDate || getUtcDateKey();
        const weekStr = entry.utcWeek || getIsoUtcWeekKey();

        const achievedAt = entry.verifiedAt || new Date().toISOString();
        const durMs = entry.durationMs || ((entry.duration || 1) * 1000);
        const pid = entry.playerId || 'anon';
        const diff = entry.difficulty || 'pilot';
        const existingIdx = (pid && pid !== 'anon')
            ? this.localLeaderboard.findIndex(item => item.playerId === pid && (item.difficulty || 'pilot') === diff && item.challengeId === (entry.challengeId || 'daily'))
            : -1;
        const nextRow = {
            playerId: pid,
            name: cleanName,
            distance: entry.distance,
            coins: entry.coins,
            duration: entry.duration || 1,
            durationMs: durMs,
            challengeId: entry.challengeId || 'daily',
            difficulty: diff,
            verifiedAt: dateStr,
            achievedAt,
            utcDate: dateStr,
            utcWeek: weekStr
        };
        if (existingIdx >= 0) {
            const cur = this.localLeaderboard[existingIdx];
            if (nextRow.distance > cur.distance || (nextRow.distance === cur.distance && nextRow.durationMs < (cur.durationMs || cur.duration * 1000))) {
                this.localLeaderboard[existingIdx] = nextRow;
            }
        } else {
            this.localLeaderboard.push(nextRow);
        }

        this.localLeaderboard.sort((a, b) => {
            if (b.distance !== a.distance) return b.distance - a.distance;
            const dA = Number(a.durationMs ?? (a.duration * 1000) ?? 0);
            const dB = Number(b.durationMs ?? (b.duration * 1000) ?? 0);
            if (dA !== dB) return dA - dB;
            const tA = String(a.achievedAt || a.verifiedAt || '');
            const tB = String(b.achievedAt || b.verifiedAt || '');
            if (tA !== tB) return tA.localeCompare(tB);
            return String(a.playerId || '').localeCompare(String(b.playerId || ''));
        });
        if (this.localLeaderboard.length > 200) {
            this.localLeaderboard.length = 200;
        }

        return this.calculateLocalRank(entry.distance, entry.difficulty);
    }

    calculateLocalRank(distance, difficulty = null) {
        let rank = 1;
        for (const item of this.localLeaderboard) {
            if (difficulty && item.difficulty && item.difficulty !== difficulty) {
                continue;
            }
            if (item.distance > distance) {
                rank++;
            }
        }
        return rank;
    }

    getLocalLeaderboard(type, challengeId, limit, offset, difficulty = null, scopeKey = 'all', requesterId = null) {
        let list = [...this.localLeaderboard];
        if (type === 'daily') {
            list = list.filter(item => item.utcDate === scopeKey || item.challengeId === challengeId);
        } else if (type === 'weekly') {
            list = list.filter(item => item.utcWeek === scopeKey);
        }
        if (difficulty) {
            list = list.filter(item => (item.difficulty || 'pilot') === difficulty);
        }

        const total = list.length;
        const page = list.slice(offset, offset + limit).map((item, idx) => ({
            rank: offset + idx + 1,
            isSelf: Boolean(requesterId && item.playerId === requesterId),
            name: item.name,
            distance: item.distance,
            coins: item.coins,
            duration: item.duration,
            difficulty: item.difficulty || 'pilot',
            date: item.verifiedAt
        }));

        let playerRank = null;
        if (requesterId) {
            const selfIdx = list.findIndex(item => item.playerId === requesterId);
            if (selfIdx >= 0) {
                const selfItem = list[selfIdx];
                playerRank = {
                    rank: selfIdx + 1,
                    playerId: selfItem.playerId,
                    name: selfItem.name,
                    distance: selfItem.distance,
                    coins: selfItem.coins,
                    duration: selfItem.duration,
                    difficulty: selfItem.difficulty || 'pilot',
                    date: selfItem.verifiedAt
                };
            }
        }

        return {
            success: true,
            type,
            scopeKey,
            difficulty: difficulty || 'pilot',
            source: 'edge_cache',
            total,
            limit,
            offset,
            leaderboard: page,
            playerRank
        };
    }
}

export const persistentStore = new PersistentStore();
