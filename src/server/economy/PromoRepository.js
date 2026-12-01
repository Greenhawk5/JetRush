// Jet Rush v2.0.1 — Server-Authoritative Promo Code Repository
// Security architecture:
// - Stores ONLY HMAC-SHA256(PROMO_CODE_PEPPER, normalizedCode) in D1 (`promo_codes.code_hash`).
// - NEVER persists plaintext promo codes in D1, client bundles, HTML, or logs.
// - Enforces atomic D1 batches with UNIQUE (promo_id, player_id), UNIQUE (currency_ledger.idempotency_key),
//   and CHECK (max_redemptions IS NULL OR redeemed_count <= max_redemptions).

import { DEFAULT_LOADOUT, getCatalogItem } from '../../shared/CosmeticCatalog.js';
import { generateRandomHex, utf8ToUint8Array } from '../security.js';

const PROMO_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 unambiguous Crockford chars (5 bits/char)

function resolvePromoEnv(envVarName) {
    if (typeof globalThis !== 'undefined') {
        if (globalThis.env && typeof globalThis.env[envVarName] === 'string' && globalThis.env[envVarName].trim().length > 0) {
            return globalThis.env[envVarName].trim();
        }
        if (typeof globalThis[envVarName] === 'string' && globalThis[envVarName].trim().length > 0) {
            return globalThis[envVarName].trim();
        }
    }
    if (typeof process !== 'undefined' && process && process.env && typeof process.env[envVarName] === 'string' && process.env[envVarName].trim().length > 0) {
        return process.env[envVarName].trim();
    }
    return null;
}

export function constantTimeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const ab = utf8ToUint8Array(a);
    const bb = utf8ToUint8Array(b);
    const len = Math.max(ab.length, bb.length);
    let diff = ab.length ^ bb.length;
    for (let i = 0; i < len; i++) {
        diff |= (ab[i] || 0) ^ (bb[i] || 0);
    }
    return diff === 0;
}

/**
 * Consistently normalizes user-submitted promo codes:
 * trims, uppercases, strips hyphens/spaces/underscores, validates 6..32 alphanumeric chars.
 */
export function normalizePromoCode(rawCode) {
    if (typeof rawCode !== 'string') return null;
    const compact = rawCode.trim().toUpperCase().replace(/[\s\-_]+/g, '');
    if (compact.length < 6 || compact.length > 32) return null;
    if (!/^[A-Z0-9]+$/.test(compact)) return null;
    return compact;
}

/**
 * Generates a high-entropy formatted promo code (e.g. JR-XXXX-XXXX-XXXX = 60 bits of entropy).
 */
export function generateSecurePromoCode(prefix = 'JR', groups = 3, groupLen = 4) {
    const cleanPrefix = String(prefix || 'JR').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'JR';
    const totalChars = groups * groupLen;
    const rand = new Uint8Array(totalChars);
    crypto.getRandomValues(rand);
    const parts = [cleanPrefix];
    for (let g = 0; g < groups; g++) {
        let seg = '';
        for (let k = 0; k < groupLen; k++) {
            seg += PROMO_ALPHABET[rand[g * groupLen + k] % PROMO_ALPHABET.length];
        }
        parts.push(seg);
    }
    return parts.join('-');
}

/**
 * Computes HMAC-SHA256 hex digest of a normalized promo code keyed with server-side PROMO_CODE_PEPPER.
 */
export async function hashPromoCode(normalizedCode, pepper) {
    if (!normalizedCode || typeof pepper !== 'string' || pepper.length < 8) {
        throw new Error('PROMO_PEPPER_UNAVAILABLE');
    }
    const key = await crypto.subtle.importKey(
        'raw',
        utf8ToUint8Array(pepper),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, utf8ToUint8Array(`jet-rush-promo-v1:${normalizedCode}`));
    const bytes = new Uint8Array(sig);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
        hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
}

function isPromoUniqueConstraintError(err) {
    if (err && err.isUniqueViolation) return true;
    const msg = String((err && (err.message || err.cause)) || '');
    return /UNIQUE constraint failed|PRIMARY KEY constraint failed/i.test(msg);
}

function isPromoCheckConstraintError(err) {
    if (err && err.isCheckViolation) return true;
    const msg = String((err && (err.message || err.cause)) || '');
    return /CHECK constraint failed|Check constraint violation/i.test(msg);
}

export class PromoRepository {
    constructor({ d1Client = null, economyRepository = null, pepper = null, adminSecret = null } = {}) {
        this.d1Client = d1Client;
        this.economyRepository = economyRepository;
        this._overridePepper = pepper || null;
        this._overrideAdminSecret = adminSecret || null;
        this._inFlight = new Set();

        // Local in-memory store used ONLY in isolated unit tests when D1 is unconfigured
        this.localPromosByHash = new Map();
        this.localRedemptions = new Map(); // `${promoId}|${playerId}` -> row
    }

    isD1Configured() {
        return Boolean(this.d1Client && this.d1Client.isConfigured());
    }

    getPepper() {
        return this._overridePepper || resolvePromoEnv('PROMO_CODE_PEPPER');
    }

    getAdminSecret() {
        return this._overrideAdminSecret || resolvePromoEnv('PROMO_ADMIN_SECRET');
    }

    verifyAdminAuth(providedSecret) {
        const expected = this.getAdminSecret();
        if (!expected || expected.length < 16) {
            return { ok: false, status: 503, code: 'PROMO_ADMIN_NOT_CONFIGURED', message: 'Administrative promo provisioning is not configured on this Edge environment' };
        }
        if (!providedSecret || typeof providedSecret !== 'string' || !constantTimeEqual(providedSecret.trim(), expected)) {
            return { ok: false, status: 401, code: 'UNAUTHORIZED', message: 'Invalid or missing administrative credentials' };
        }
        return { ok: true };
    }

    async createPromoCode({
        customCode = null,
        prefix = 'JR',
        campaignName = 'Jet Rush Promotion',
        rewardType = 'CURRENCY',
        rewardAmount = 15000,
        rewardItemId = null,
        maxRedemptions = null,
        startsAt = null,
        expiresAt = null,
        isActive = true,
        nowIso = new Date().toISOString()
    } = {}) {
        const pepper = this.getPepper();
        if (!pepper || pepper.length < 8) {
            return {
                success: false,
                status: 503,
                code: 'PROMO_SERVICE_NOT_CONFIGURED',
                message: 'PROMO_CODE_PEPPER secret is not configured on this Edge environment'
            };
        }

        const rType = rewardType === 'COSMETIC_ITEM' ? 'COSMETIC_ITEM' : 'CURRENCY';
        const amount = Math.floor(Number(rewardAmount) || 0);
        if (!Number.isInteger(amount) || amount <= 0 || amount > 10000000) {
            return { success: false, status: 400, code: 'INVALID_REWARD_AMOUNT', message: 'rewardAmount must be a positive integer <= 10,000,000' };
        }
        if (rType === 'COSMETIC_ITEM') {
            if (!rewardItemId || !getCatalogItem(rewardItemId)) {
                return { success: false, status: 400, code: 'INVALID_REWARD_ITEM', message: 'rewardItemId must reference a valid catalog cosmetic' };
            }
        }

        let maxRed = null;
        if (maxRedemptions !== null && maxRedemptions !== undefined && maxRedemptions !== '') {
            const parsedMax = Math.floor(Number(maxRedemptions));
            if (!Number.isInteger(parsedMax) || parsedMax <= 0) {
                return { success: false, status: 400, code: 'INVALID_MAX_REDEMPTIONS', message: 'maxRedemptions must be a positive integer or null' };
            }
            maxRed = parsedMax;
        }

        if (startsAt && Number.isNaN(Date.parse(startsAt))) {
            return { success: false, status: 400, code: 'INVALID_TIMESTAMP', message: 'startsAt must be a valid ISO-8601 timestamp' };
        }
        if (expiresAt && Number.isNaN(Date.parse(expiresAt))) {
            return { success: false, status: 400, code: 'INVALID_TIMESTAMP', message: 'expiresAt must be a valid ISO-8601 timestamp' };
        }
        if (startsAt && expiresAt && Date.parse(expiresAt) <= Date.parse(startsAt)) {
            return { success: false, status: 400, code: 'INVALID_WINDOW', message: 'expiresAt must be later than startsAt' };
        }

        const plaintextCode = customCode ? String(customCode).trim().toUpperCase() : generateSecurePromoCode(prefix);
        const normalized = normalizePromoCode(plaintextCode);
        if (!normalized) {
            return { success: false, status: 400, code: 'INVALID_PROMO_FORMAT', message: 'Promo code must contain 6 to 32 alphanumeric characters' };
        }

        const codeHash = await hashPromoCode(normalized, pepper);
        const promoId = `promo_${generateRandomHex(10)}`;
        const cleanCampaign = String(campaignName || 'Jet Rush Promotion').trim().slice(0, 120) || 'Jet Rush Promotion';
        const activeInt = isActive ? 1 : 0;

        if (this.isD1Configured()) {
            try {
                await this.d1Client.query(
                    `INSERT INTO promo_codes (
                        promo_id, code_hash, campaign_name, reward_type, reward_amount,
                        reward_item_id, is_active, max_redemptions, redeemed_count,
                        starts_at, expires_at, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
                    [
                        promoId, codeHash, cleanCampaign, rType, amount,
                        rType === 'COSMETIC_ITEM' ? rewardItemId : null,
                        activeInt, maxRed, startsAt || null, expiresAt || null, nowIso
                    ],
                    { readOnly: false }
                );
            } catch (err) {
                if (isPromoUniqueConstraintError(err)) {
                    return { success: false, status: 409, code: 'PROMO_CODE_EXISTS', message: 'A promotion with this code already exists' };
                }
                throw err;
            }
            return {
                success: true,
                status: 201,
                promo: {
                    promoId,
                    campaignName: cleanCampaign,
                    rewardType: rType,
                    rewardAmount: amount,
                    rewardItemId: rType === 'COSMETIC_ITEM' ? rewardItemId : null,
                    isActive: Boolean(activeInt),
                    maxRedemptions: maxRed,
                    redeemedCount: 0,
                    startsAt: startsAt || null,
                    expiresAt: expiresAt || null,
                    createdAt: nowIso
                },
                // Returned ONCE to the authenticated administrator; database stores ONLY code_hash!
                plaintextCodeOneTime: plaintextCode,
                storage: 'cloudflare_d1'
            };
        }

        if (this.localPromosByHash.has(codeHash)) {
            return { success: false, status: 409, code: 'PROMO_CODE_EXISTS', message: 'A promotion with this code already exists' };
        }
        const record = {
            promo_id: promoId,
            code_hash: codeHash,
            campaign_name: cleanCampaign,
            reward_type: rType,
            reward_amount: amount,
            reward_item_id: rType === 'COSMETIC_ITEM' ? rewardItemId : null,
            is_active: activeInt,
            max_redemptions: maxRed,
            redeemed_count: 0,
            starts_at: startsAt || null,
            expires_at: expiresAt || null,
            created_at: nowIso
        };
        this.localPromosByHash.set(codeHash, record);
        return {
            success: true,
            status: 201,
            promo: {
                promoId,
                campaignName: cleanCampaign,
                rewardType: rType,
                rewardAmount: amount,
                rewardItemId: record.reward_item_id,
                isActive: Boolean(activeInt),
                maxRedemptions: maxRed,
                redeemedCount: 0,
                startsAt: record.starts_at,
                expiresAt: record.expires_at,
                createdAt: nowIso
            },
            plaintextCodeOneTime: plaintextCode,
            storage: 'edge_cache'
        };
    }

    async redeemPromoCode({ playerId, rawCode, nowIso = new Date().toISOString() }) {
        const normalized = normalizePromoCode(rawCode);
        if (!normalized) {
            return {
                success: false,
                status: 400,
                code: 'INVALID_PROMO_FORMAT',
                message: 'Invalid promo code format'
            };
        }

        const pepper = this.getPepper();
        if (!pepper || pepper.length < 8) {
            return {
                success: false,
                status: 503,
                code: 'PROMO_SERVICE_NOT_CONFIGURED',
                message: 'Promo redemption is temporarily unavailable'
            };
        }

        const codeHash = await hashPromoCode(normalized, pepper);
        const nowMs = Date.parse(nowIso);

        // 1. Primary Cloudflare D1 atomic path
        if (this.isD1Configured()) {
            const promo = await this.d1Client.queryOne(
                `SELECT promo_id, campaign_name, reward_type, reward_amount, reward_item_id,
                        is_active, max_redemptions, redeemed_count, starts_at, expires_at
                 FROM promo_codes
                 WHERE code_hash = ?`,
                [codeHash],
                { readOnly: true }
            );

            if (!promo) {
                return { success: false, status: 404, code: 'PROMO_NOT_FOUND', message: 'Promo code not found' };
            }
            if (!Number(promo.is_active)) {
                return { success: false, status: 410, code: 'PROMO_INACTIVE', message: 'This promotion is no longer active' };
            }
            if (promo.starts_at && nowMs < Date.parse(promo.starts_at)) {
                return { success: false, status: 410, code: 'PROMO_NOT_STARTED', message: 'This promotion is not active yet' };
            }
            if (promo.expires_at && nowMs > Date.parse(promo.expires_at)) {
                return { success: false, status: 410, code: 'PROMO_EXPIRED', message: 'This promotion has expired' };
            }
            if (promo.max_redemptions !== null && promo.max_redemptions !== undefined &&
                Number(promo.redeemed_count || 0) >= Number(promo.max_redemptions)) {
                return { success: false, status: 410, code: 'PROMO_LIMIT_REACHED', message: 'This promotion has reached its redemption limit' };
            }

            const lockKey = `${promo.promo_id}|${playerId}`;
            if (this._inFlight.has(lockKey)) {
                return { success: false, status: 409, code: 'PROMO_ALREADY_REDEEMED', message: 'This promo code has already been redeemed' };
            }
            this._inFlight.add(lockKey);

            try {
                const rewardAmt = Math.floor(Number(promo.reward_amount) || 0);
                const redemptionId = `pred_${generateRandomHex(10)}`;
                const txId = `tx_promo_${generateRandomHex(10)}`;
                const idemKey = `promo:${promo.promo_id}:${playerId}`;
                const metaJson = JSON.stringify({
                    source: 'promo_code',
                    promoId: promo.promo_id,
                    campaign: promo.campaign_name,
                    rewardType: promo.reward_type
                });

                const statements = [
                    // Ensure player, wallet, and loadout exist before atomic reward credit
                    {
                        sql: `INSERT OR IGNORE INTO players (player_id, display_name, identity_type, created_at, updated_at, last_seen_at)
                              VALUES (?, ?, 'anonymous', ?, ?, ?)`,
                        params: [playerId, `Pilot-${String(playerId).slice(-4).toUpperCase()}`, nowIso, nowIso, nowIso]
                    },
                    {
                        sql: `INSERT OR IGNORE INTO player_wallets (player_id, balance, lifetime_earned, lifetime_spent, updated_at)
                              SELECT ?, COALESCE((SELECT total_coins FROM player_statistics WHERE player_id = ?), 0),
                                        COALESCE((SELECT total_coins FROM player_statistics WHERE player_id = ?), 0), 0, ?`,
                        params: [playerId, playerId, playerId, nowIso]
                    },
                    {
                        sql: `INSERT OR IGNORE INTO player_loadout (
                                player_id, character_skin, jetpack_skin, trail_effect,
                                environment_theme, npc_pack, victory_effect, updated_at
                              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                        params: [
                            playerId,
                            DEFAULT_LOADOUT.character_skin,
                            DEFAULT_LOADOUT.jetpack_skin,
                            DEFAULT_LOADOUT.trail_effect,
                            DEFAULT_LOADOUT.environment_theme,
                            DEFAULT_LOADOUT.npc_pack,
                            DEFAULT_LOADOUT.victory_effect,
                            nowIso
                        ]
                    },
                    // Atomic global limit guard: CHECK (max_redemptions IS NULL OR redeemed_count <= max_redemptions)
                    {
                        sql: `UPDATE promo_codes
                              SET redeemed_count = redeemed_count + 1
                              WHERE promo_id = ? AND is_active = 1`,
                        params: [promo.promo_id]
                    },
                    // Immutable currency ledger entry (tx_type = 'ADMIN_ADJUSTMENT' with metadata source='promo_code',
                    // preserving 100% compatibility with live migration 0003 CHECK constraint without destructive rebuild!)
                    {
                        sql: `INSERT INTO currency_ledger (
                                tx_id, player_id, tx_type, amount, balance_before, balance_after,
                                ref_id, idempotency_key, metadata_json, created_at
                              )
                              SELECT
                                ?, w.player_id, 'ADMIN_ADJUSTMENT', ?, w.balance, w.balance + ?,
                                ?, ?, ?, ?
                              FROM player_wallets w
                              WHERE w.player_id = ?`,
                        params: [txId, rewardAmt, rewardAmt, promo.promo_id, idemKey, metaJson, nowIso, playerId]
                    },
                    // Atomic wallet credit
                    {
                        sql: `UPDATE player_wallets
                              SET balance = balance + ?,
                                  lifetime_earned = lifetime_earned + ?,
                                  updated_at = ?
                              WHERE player_id = ?`,
                        params: [rewardAmt, rewardAmt, nowIso, playerId]
                    },
                    // Atomic per-player uniqueness guard: UNIQUE (promo_id, player_id) rolls back entire batch on race/duplicate
                    {
                        sql: `INSERT INTO promo_redemptions (
                                redemption_id, promo_id, player_id, reward_amount, ledger_tx_id, redeemed_at
                              ) VALUES (?, ?, ?, ?, ?, ?)`,
                        params: [redemptionId, promo.promo_id, playerId, rewardAmt, txId, nowIso]
                    }
                ];

                if (promo.reward_type === 'COSMETIC_ITEM' && promo.reward_item_id) {
                    statements.push({
                        sql: `INSERT OR IGNORE INTO player_inventory (player_id, item_id, acquired_at, purchase_tx_id, acquisition_source)
                              VALUES (?, ?, ?, ?, 'grant')`,
                        params: [playerId, promo.reward_item_id, nowIso, txId]
                    });
                }

                const walletSelectIdx = statements.length;
                statements.push({
                    sql: `SELECT player_id, balance, lifetime_earned, lifetime_spent, updated_at
                          FROM player_wallets WHERE player_id = ?`,
                    params: [playerId]
                });

                const results = await this.d1Client.batch(statements, { readOnly: false });
                const wRow = results[walletSelectIdx] && results[walletSelectIdx].results && results[walletSelectIdx].results[0];
                const wallet = {
                    playerId,
                    balance: Number(wRow ? wRow.balance : 0),
                    lifetimeEarned: Number(wRow ? wRow.lifetime_earned : 0),
                    lifetimeSpent: Number(wRow ? wRow.lifetime_spent : 0),
                    updatedAt: wRow ? wRow.updated_at : nowIso
                };

                return {
                    success: true,
                    status: 200,
                    redeemed: true,
                    redemptionId,
                    promoId: promo.promo_id,
                    campaignName: promo.campaign_name,
                    rewardType: promo.reward_type,
                    rewardAmount: rewardAmt,
                    rewardItemId: promo.reward_item_id || null,
                    ledgerTxId: txId,
                    wallet,
                    storage: 'cloudflare_d1'
                };
            } catch (err) {
                if (isPromoUniqueConstraintError(err)) {
                    return {
                        success: false,
                        status: 409,
                        code: 'PROMO_ALREADY_REDEEMED',
                        message: 'You have already redeemed this promo code'
                    };
                }
                if (isPromoCheckConstraintError(err)) {
                    return {
                        success: false,
                        status: 410,
                        code: 'PROMO_LIMIT_REACHED',
                        message: 'This promotion has reached its redemption limit'
                    };
                }
                throw err;
            } finally {
                this._inFlight.delete(lockKey);
            }
        }

        // 2. Local in-memory transactional fallback (isolated unit tests ONLY)
        const promo = this.localPromosByHash.get(codeHash);
        if (!promo) {
            return { success: false, status: 404, code: 'PROMO_NOT_FOUND', message: 'Promo code not found' };
        }
        if (!promo.is_active) {
            return { success: false, status: 410, code: 'PROMO_INACTIVE', message: 'This promotion is no longer active' };
        }
        if (promo.starts_at && nowMs < Date.parse(promo.starts_at)) {
            return { success: false, status: 410, code: 'PROMO_NOT_STARTED', message: 'This promotion is not active yet' };
        }
        if (promo.expires_at && nowMs > Date.parse(promo.expires_at)) {
            return { success: false, status: 410, code: 'PROMO_EXPIRED', message: 'This promotion has expired' };
        }
        const key = `${promo.promo_id}|${playerId}`;
        if (this.localRedemptions.has(key)) {
            return { success: false, status: 409, code: 'PROMO_ALREADY_REDEEMED', message: 'You have already redeemed this promo code' };
        }
        if (promo.max_redemptions !== null && promo.redeemed_count >= promo.max_redemptions) {
            return { success: false, status: 410, code: 'PROMO_LIMIT_REACHED', message: 'This promotion has reached its redemption limit' };
        }

        promo.redeemed_count += 1;
        const redemptionId = `pred_${generateRandomHex(10)}`;
        const txId = `tx_promo_${generateRandomHex(10)}`;
        this.localRedemptions.set(key, {
            redemption_id: redemptionId,
            promo_id: promo.promo_id,
            player_id: playerId,
            reward_amount: promo.reward_amount,
            ledger_tx_id: txId,
            redeemed_at: nowIso
        });

        let wallet = { playerId, balance: promo.reward_amount, lifetimeEarned: promo.reward_amount, lifetimeSpent: 0, updatedAt: nowIso };
        if (this.economyRepository) {
            await this.economyRepository.ensureWallet(playerId, nowIso);
            const w = this.economyRepository.localWallets.get(playerId);
            const before = w.balance;
            w.balance += promo.reward_amount;
            w.lifetimeEarned += promo.reward_amount;
            w.updatedAt = nowIso;
            const idemKey = `promo:${promo.promo_id}:${playerId}`;
            const tx = {
                txId,
                playerId,
                type: 'ADMIN_ADJUSTMENT',
                amount: promo.reward_amount,
                balanceBefore: before,
                balanceAfter: w.balance,
                refId: promo.promo_id,
                idempotencyKey: idemKey,
                createdAt: nowIso
            };
            this.economyRepository.localLedger.push(tx);
            this.economyRepository.localLedgerByKey.set(idemKey, tx);
            wallet = { ...w };
        }

        return {
            success: true,
            status: 200,
            redeemed: true,
            redemptionId,
            promoId: promo.promo_id,
            campaignName: promo.campaign_name,
            rewardType: promo.reward_type,
            rewardAmount: promo.reward_amount,
            rewardItemId: promo.reward_item_id || null,
            ledgerTxId: txId,
            wallet,
            storage: 'edge_cache'
        };
    }
}

