// Jet Rush v2.0.0 REBORN — Server-Authoritative Virtual Economy Repository
// Operates over Cloudflare D1 (primary production) with deterministic local fallback for unit tests.
// Enforces atomic D1 batches, CHECK (balance >= 0) overspend prevention, UNIQUE ownership, and idempotency.

import {
    CATALOG_VERSION,
    DEFAULT_LOADOUT,
    LOADOUT_SLOTS,
    getCatalogItem,
    getDefaultItemIds,
    isDefaultItemId,
    normalizeLoadout
} from '../../shared/CosmeticCatalog.js';
import { generateRandomHex } from '../security.js';

function isCheckConstraintError(err) {
    if (err && err.isCheckViolation) return true;
    const msg = String((err && (err.message || err.cause)) || '');
    return /CHECK constraint failed|Check constraint violation/i.test(msg);
}

function isUniqueConstraintError(err) {
    if (err && err.isUniqueViolation) return true;
    const msg = String((err && (err.message || err.cause)) || '');
    return /UNIQUE constraint failed|PRIMARY KEY constraint failed/i.test(msg);
}

export class EconomyRepository {
    constructor({ d1Client = null } = {}) {
        this.d1Client = d1Client;
        // Local in-memory transactional store used ONLY when D1 is unconfigured in unit tests
        this.localWallets = new Map();
        this.localLedger = [];
        this.localLedgerByKey = new Map();
        this.localInventory = new Map(); // playerId -> Map(itemId -> row)
        this.localLoadouts = new Map();  // playerId -> loadout
    }

    isD1Configured() {
        return Boolean(this.d1Client && this.d1Client.isConfigured());
    }

    _sanitizeIdempotencyKey(rawKey, playerId, itemId) {
        if (typeof rawKey === 'string') {
            const trimmed = rawKey.trim().slice(0, 96);
            if (/^[a-zA-Z0-9_.:-]{6,96}$/.test(trimmed)) {
                return `buy:${playerId}:${trimmed}`;
            }
        }
        return `buy:${playerId}:${itemId}:${generateRandomHex(8)}`;
    }

    // --- WALLET ---

    _buildEnsureStatements(playerId, nowIso) {
        return [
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
            }
        ];
    }

    _formatInventoryRows(playerId, rows, storage = 'cloudflare_d1') {
        const defaults = getDefaultItemIds();
        const ownedSet = new Set(defaults);
        const items = [];
        for (const defId of defaults) {
            items.push({
                itemId: defId,
                acquiredAt: null,
                purchaseTxId: null,
                source: 'starter_default'
            });
        }
        for (const r of (Array.isArray(rows) ? rows : [])) {
            if (ownedSet.has(r.item_id)) continue;
            ownedSet.add(r.item_id);
            items.push({
                itemId: r.item_id,
                acquiredAt: r.acquired_at,
                purchaseTxId: r.purchase_tx_id || null,
                source: r.acquisition_source || 'shop_purchase'
            });
        }
        return {
            playerId,
            ownedItemIds: [...ownedSet],
            items,
            storage
        };
    }

    async ensureWallet(playerId, nowIso = new Date().toISOString()) {
        if (this.isD1Configured()) {
            await this.d1Client.batch(this._buildEnsureStatements(playerId, nowIso), { readOnly: false });
            return;
        }

        if (!this.localWallets.has(playerId)) {
            this.localWallets.set(playerId, {
                playerId,
                balance: 0,
                lifetimeEarned: 0,
                lifetimeSpent: 0,
                updatedAt: nowIso
            });
        }
        if (!this.localLoadouts.has(playerId)) {
            this.localLoadouts.set(playerId, { ...DEFAULT_LOADOUT, updatedAt: nowIso });
        }
    }

    _formatWalletPayload(playerId, wRow, ledgerRows, nowIso, storage = 'cloudflare_d1') {
        return {
            wallet: {
                playerId,
                balance: Number(wRow ? wRow.balance : 0),
                lifetimeEarned: Number(wRow ? wRow.lifetime_earned : 0),
                lifetimeSpent: Number(wRow ? wRow.lifetime_spent : 0),
                updatedAt: wRow ? wRow.updated_at : nowIso
            },
            recentTransactions: (Array.isArray(ledgerRows) ? ledgerRows : []).map(r => ({
                txId: r.tx_id,
                type: r.tx_type,
                amount: Number(r.amount),
                balanceBefore: Number(r.balance_before),
                balanceAfter: Number(r.balance_after),
                refId: r.ref_id || null,
                createdAt: r.created_at
            })),
            storage
        };
    }

    async getWallet(playerId, { includeRecentLedger = true } = {}) {
        const nowIso = new Date().toISOString();
        if (this.isD1Configured()) {
            // Read-first: avoid write-on-read for 99%+ returning-player GET /api/player/wallet calls
            const readStmts = [
                {
                    sql: `SELECT player_id, balance, lifetime_earned, lifetime_spent, updated_at
                          FROM player_wallets WHERE player_id = ?`,
                    params: [playerId]
                }
            ];
            if (includeRecentLedger) {
                readStmts.push({
                    sql: `SELECT tx_id, tx_type, amount, balance_before, balance_after, ref_id, created_at
                          FROM currency_ledger
                          WHERE player_id = ?
                          ORDER BY created_at DESC
                          LIMIT 15`,
                    params: [playerId]
                });
            }
            const readRes = await this.d1Client.batch(readStmts, { readOnly: true });
            const existingRow = readRes[0] && readRes[0].results && readRes[0].results[0];
            if (existingRow) {
                const existingLedger = (includeRecentLedger && readRes[1] && Array.isArray(readRes[1].results))
                    ? readRes[1].results : [];
                return this._formatWalletPayload(playerId, existingRow, existingLedger, nowIso, 'cloudflare_d1');
            }

            // Fallback ONLY for uninitialized players: atomically ensure + select in one batch
            const ensureStmts = [
                ...this._buildEnsureStatements(playerId, nowIso),
                ...readStmts
            ];
            const ensureRes = await this.d1Client.batch(ensureStmts, { readOnly: false });
            const wRow = ensureRes[3] && ensureRes[3].results && ensureRes[3].results[0];
            const ledgerRows = (includeRecentLedger && ensureRes[4] && Array.isArray(ensureRes[4].results))
                ? ensureRes[4].results : [];
            return this._formatWalletPayload(playerId, wRow, ledgerRows, nowIso, 'cloudflare_d1');
        }

        await this.ensureWallet(playerId, nowIso);
        const w = this.localWallets.get(playerId);
        const recent = includeRecentLedger
            ? this.localLedger.filter(t => t.playerId === playerId).slice(-15).reverse()
            : [];
        return {
            wallet: { ...w },
            recentTransactions: recent,
            storage: 'edge_cache'
        };
    }

    /**
     * Local fallback helper for verified-run coin rewards when D1 is unconfigured (tests).
     * On Cloudflare D1, run rewards are committed atomically inside D1Repository.recordVerifiedRunBatch().
     */
    creditLocalRunReward(playerId, runId, coins, nowIso = new Date().toISOString()) {
        const amt = Math.max(0, Math.floor(Number(coins) || 0));
        if (amt <= 0) return { credited: false, balance: this.localWallets.get(playerId)?.balance || 0 };
        const idemKey = `run:${runId}`;
        if (this.localLedgerByKey.has(idemKey)) {
            return { credited: false, duplicate: true, balance: this.localWallets.get(playerId)?.balance || 0 };
        }
        if (!this.localWallets.has(playerId)) {
            this.localWallets.set(playerId, { playerId, balance: 0, lifetimeEarned: 0, lifetimeSpent: 0, updatedAt: nowIso });
        }
        const w = this.localWallets.get(playerId);
        const before = w.balance;
        w.balance += amt;
        w.lifetimeEarned += amt;
        w.updatedAt = nowIso;
        const tx = {
            txId: `tx_run_${runId}`,
            playerId,
            type: 'RUN_REWARD',
            amount: amt,
            balanceBefore: before,
            balanceAfter: w.balance,
            refId: runId,
            idempotencyKey: idemKey,
            createdAt: nowIso
        };
        this.localLedger.push(tx);
        this.localLedgerByKey.set(idemKey, tx);
        return { credited: true, balance: w.balance, tx };
    }

    // --- INVENTORY ---

    async getInventory(playerId) {
        const defaults = getDefaultItemIds();
        if (this.isD1Configured()) {
            const res = await this.d1Client.query(
                `SELECT item_id, acquired_at, purchase_tx_id, acquisition_source
                 FROM player_inventory
                 WHERE player_id = ?
                 ORDER BY acquired_at DESC`,
                [playerId],
                { readOnly: true }
            );
            const rows = (res && Array.isArray(res.results)) ? res.results : [];
            const ownedSet = new Set(defaults);
            const items = [];
            for (const defId of defaults) {
                items.push({
                    itemId: defId,
                    acquiredAt: null,
                    purchaseTxId: null,
                    source: 'starter_default'
                });
            }
            for (const r of rows) {
                if (ownedSet.has(r.item_id)) continue;
                ownedSet.add(r.item_id);
                items.push({
                    itemId: r.item_id,
                    acquiredAt: r.acquired_at,
                    purchaseTxId: r.purchase_tx_id || null,
                    source: r.acquisition_source || 'shop_purchase'
                });
            }
            return {
                playerId,
                ownedItemIds: [...ownedSet],
                items,
                storage: 'cloudflare_d1'
            };
        }

        const ownedMap = this.localInventory.get(playerId) || new Map();
        const ownedSet = new Set(defaults);
        const items = defaults.map(id => ({ itemId: id, acquiredAt: null, purchaseTxId: null, source: 'starter_default' }));
        for (const [id, r] of ownedMap.entries()) {
            if (ownedSet.has(id)) continue;
            ownedSet.add(id);
            items.push({ ...r });
        }
        return {
            playerId,
            ownedItemIds: [...ownedSet],
            items,
            storage: 'edge_cache'
        };
    }

    // --- LOADOUT ---

    async getLoadout(playerId) {
        const nowIso = new Date().toISOString();
        if (this.isD1Configured()) {
            const row = await this.d1Client.queryOne(
                `SELECT character_skin, jetpack_skin, trail_effect, environment_theme, npc_pack, victory_effect, updated_at
                 FROM player_loadout WHERE player_id = ?`,
                [playerId],
                { readOnly: true }
            );
            return {
                playerId,
                loadout: normalizeLoadout(row || DEFAULT_LOADOUT),
                updatedAt: row ? row.updated_at : nowIso,
                storage: 'cloudflare_d1'
            };
        }

        const cur = this.localLoadouts.get(playerId) || DEFAULT_LOADOUT;
        return {
            playerId,
            loadout: normalizeLoadout(cur),
            updatedAt: cur.updatedAt || nowIso,
            storage: 'edge_cache'
        };
    }

    async updateLoadout(playerId, patch = {}, { resetToDefault = false } = {}) {
        const nowIso = new Date().toISOString();
        let nextLoadout = { ...DEFAULT_LOADOUT };

        if (!resetToDefault) {
            if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
                return {
                    success: false,
                    status: 400,
                    code: 'INVALID_LOADOUT',
                    message: 'Loadout update payload must be an object'
                };
            }

            let currentLoadout = { ...DEFAULT_LOADOUT };
            let owned;
            if (this.isD1Configured()) {
                // Single batched read for both current loadout and owned inventory (1 RT instead of 2)
                const [lRes, iRes] = await this.d1Client.batch([
                    {
                        sql: `SELECT character_skin, jetpack_skin, trail_effect, environment_theme, npc_pack, victory_effect
                              FROM player_loadout WHERE player_id = ?`,
                        params: [playerId]
                    },
                    {
                        sql: `SELECT item_id FROM player_inventory WHERE player_id = ?`,
                        params: [playerId]
                    }
                ], { readOnly: true });
                const lRow = lRes && lRes.results && lRes.results[0];
                currentLoadout = normalizeLoadout(lRow || DEFAULT_LOADOUT);
                owned = new Set(getDefaultItemIds());
                if (iRes && Array.isArray(iRes.results)) {
                    for (const r of iRes.results) owned.add(r.item_id);
                }
            } else {
                currentLoadout = (await this.getLoadout(playerId)).loadout;
                owned = new Set((await this.getInventory(playerId)).ownedItemIds);
            }
            nextLoadout = { ...currentLoadout };

            for (const slot of LOADOUT_SLOTS) {
                if (patch[slot] === undefined) continue;
                const candidateId = String(patch[slot] || '');
                const catalogItem = getCatalogItem(candidateId);
                if (!catalogItem) {
                    return {
                        success: false,
                        status: 400,
                        code: 'UNKNOWN_ITEM',
                        message: `Unknown cosmetic item for slot ${slot}`
                    };
                }
                if (catalogItem.category !== slot) {
                    return {
                        success: false,
                        status: 400,
                        code: 'SLOT_CATEGORY_MISMATCH',
                        message: `Item ${candidateId} cannot be equipped in slot ${slot}`
                    };
                }
                if (!catalogItem.isDefault && !owned.has(candidateId)) {
                    return {
                        success: false,
                        status: 403,
                        code: 'ITEM_NOT_OWNED',
                        message: 'You must own this cosmetic before equipping it'
                    };
                }
                nextLoadout[slot] = candidateId;
            }
        }

        if (this.isD1Configured()) {
            // Single atomic batch: ensure player/wallet + upsert loadout (1 RT instead of 2!)
            await this.d1Client.batch([
                ...this._buildEnsureStatements(playerId, nowIso),
                {
                    sql: `INSERT INTO player_loadout (
                            player_id, character_skin, jetpack_skin, trail_effect,
                            environment_theme, npc_pack, victory_effect, updated_at
                         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                         ON CONFLICT(player_id) DO UPDATE SET
                            character_skin = excluded.character_skin,
                            jetpack_skin = excluded.jetpack_skin,
                            trail_effect = excluded.trail_effect,
                            environment_theme = excluded.environment_theme,
                            npc_pack = excluded.npc_pack,
                            victory_effect = excluded.victory_effect,
                            updated_at = excluded.updated_at`,
                    params: [
                        playerId,
                        nextLoadout.character_skin,
                        nextLoadout.jetpack_skin,
                        nextLoadout.trail_effect,
                        nextLoadout.environment_theme,
                        nextLoadout.npc_pack,
                        nextLoadout.victory_effect,
                        nowIso
                    ]
                }
            ], { readOnly: false });
            return {
                success: true,
                status: 200,
                loadout: nextLoadout,
                updatedAt: nowIso,
                storage: 'cloudflare_d1'
            };
        }

        this.localLoadouts.set(playerId, { ...nextLoadout, updatedAt: nowIso });
        return {
            success: true,
            status: 200,
            loadout: nextLoadout,
            updatedAt: nowIso,
            storage: 'edge_cache'
        };
    }

    // --- ATOMIC SERVER-AUTHORITATIVE PURCHASE ---

    async purchaseItem({ playerId, itemId, idempotencyKey = null, nowIso = new Date().toISOString() }) {
        // 1. Validate item strictly against server-authoritative catalog (NEVER trust client price!)
        const item = getCatalogItem(itemId);
        if (!item) {
            return { success: false, status: 404, code: 'UNKNOWN_ITEM', message: 'Cosmetic item not found in catalog' };
        }
        if (!item.available) {
            return {
                success: false,
                status: 409,
                code: 'ITEM_UNAVAILABLE',
                retired: Boolean(item.retired),
                message: item.retired
                    ? 'This cosmetic has been retired from the shop'
                    : 'This cosmetic is currently unavailable'
            };
        }
        if (item.isDefault || item.price <= 0) {
            return { success: false, status: 409, code: 'ALREADY_OWNED', message: 'Default starter cosmetics are already owned' };
        }

        const price = Math.floor(item.price);
        const scopedIdemKey = this._sanitizeIdempotencyKey(idempotencyKey, playerId, item.itemId);
        const txId = `tx_buy_${generateRandomHex(12)}`;

        if (this.isD1Configured()) {
            // RT #1: Single batched pre-flight (ensure player/wallet/loadout + idempotency check + balance + ownership)
            const preStmts = [
                ...this._buildEnsureStatements(playerId, nowIso),
                {
                    sql: `SELECT player_id, balance, lifetime_earned, lifetime_spent, updated_at
                          FROM player_wallets WHERE player_id = ?`,
                    params: [playerId]
                },
                {
                    sql: `SELECT item_id FROM player_inventory WHERE player_id = ? AND item_id = ?`,
                    params: [playerId, item.itemId]
                }
            ];
            if (idempotencyKey) {
                preStmts.push({
                    sql: `SELECT tx_id, player_id, tx_type, amount, balance_before, balance_after, ref_id, created_at
                          FROM currency_ledger WHERE idempotency_key = ?`,
                    params: [scopedIdemKey]
                });
            }
            const preRes = await this.d1Client.batch(preStmts, { readOnly: false });
            const wRowPre = preRes[3] && preRes[3].results && preRes[3].results[0];
            const invHit = preRes[4] && preRes[4].results && preRes[4].results.length > 0;
            const existingTx = idempotencyKey && preRes[5] && preRes[5].results && preRes[5].results[0];

            // 2. Idempotency replay returns original receipt safely with 1 read batch
            if (existingTx) {
                const [invSnapRes, loadSnapRes] = await this.d1Client.batch([
                    { sql: `SELECT item_id, acquired_at, purchase_tx_id, acquisition_source FROM player_inventory WHERE player_id = ? ORDER BY acquired_at DESC`, params: [playerId] },
                    { sql: `SELECT character_skin, jetpack_skin, trail_effect, environment_theme, npc_pack, victory_effect FROM player_loadout WHERE player_id = ?`, params: [playerId] }
                ], { readOnly: true });
                return {
                    success: true,
                    status: 200,
                    idempotentReplay: true,
                    receipt: {
                        txId: existingTx.tx_id,
                        itemId: existingTx.ref_id || item.itemId,
                        pricePaid: Math.abs(Number(existingTx.amount)),
                        balanceBefore: Number(existingTx.balance_before),
                        balanceAfter: Number(existingTx.balance_after),
                        purchasedAt: existingTx.created_at
                    },
                    wallet: {
                        playerId,
                        balance: Number(wRowPre ? wRowPre.balance : existingTx.balance_after),
                        lifetimeEarned: Number(wRowPre ? wRowPre.lifetime_earned : 0),
                        lifetimeSpent: Number(wRowPre ? wRowPre.lifetime_spent : 0),
                        updatedAt: wRowPre ? wRowPre.updated_at : nowIso
                    },
                    inventory: this._formatInventoryRows(playerId, invSnapRes && invSnapRes.results),
                    loadout: normalizeLoadout((loadSnapRes && loadSnapRes.results && loadSnapRes.results[0]) || DEFAULT_LOADOUT),
                    storage: 'cloudflare_d1'
                };
            }

            if (invHit) {
                return { success: false, status: 409, code: 'ALREADY_OWNED', message: 'You already own this cosmetic item' };
            }
            const preBalance = Number(wRowPre ? wRowPre.balance : 0);
            if (preBalance < price) {
                return {
                    success: false,
                    status: 402,
                    code: 'INSUFFICIENT_FUNDS',
                    message: 'Not enough coins to purchase this cosmetic',
                    required: price,
                    balance: preBalance
                };
            }

            // RT #2: SINGLE ATOMIC PURCHASE + POST-COMMIT SNAPSHOT BATCH
            //   1. INSERT currency_ledger ... SELECT (enforces CHECK(balance_after >= 0) + UNIQUE(idempotency_key))
            //   2. UPDATE player_wallets (enforces CHECK(balance >= 0))
            //   3. INSERT player_inventory (enforces UNIQUE(player_id, item_id))
            //   4-7. SELECT post-commit wallet, inventory, loadout, and tx receipt inside the same transaction!
            //   ANY failure in 1, 2, or 3 rolls back ALL statements atomically in Cloudflare D1!
            try {
                const batchRes = await this.d1Client.batch([
                    {
                        sql: `INSERT INTO currency_ledger (
                                tx_id, player_id, tx_type, amount, balance_before, balance_after,
                                ref_id, idempotency_key, metadata_json, created_at
                              )
                              SELECT
                                ?, w.player_id, 'ITEM_PURCHASE', ?, w.balance, w.balance - ?,
                                ?, ?, ?, ?
                              FROM player_wallets w
                              WHERE w.player_id = ?`,
                        params: [
                            txId,
                            -price,
                            price,
                            item.itemId,
                            scopedIdemKey,
                            JSON.stringify({ category: item.category, rarity: item.rarity, catalogVersion: CATALOG_VERSION }),
                            nowIso,
                            playerId
                        ]
                    },
                    {
                        sql: `UPDATE player_wallets
                              SET balance = balance - ?,
                                  lifetime_spent = lifetime_spent + ?,
                                  updated_at = ?
                              WHERE player_id = ?`,
                        params: [price, price, nowIso, playerId]
                    },
                    {
                        sql: `INSERT INTO player_inventory (player_id, item_id, acquired_at, purchase_tx_id, acquisition_source)
                              VALUES (?, ?, ?, ?, 'shop_purchase')`,
                        params: [playerId, item.itemId, nowIso, txId]
                    },
                    {
                        sql: `SELECT player_id, balance, lifetime_earned, lifetime_spent, updated_at
                              FROM player_wallets WHERE player_id = ?`,
                        params: [playerId]
                    },
                    {
                        sql: `SELECT item_id, acquired_at, purchase_tx_id, acquisition_source
                              FROM player_inventory WHERE player_id = ? ORDER BY acquired_at DESC`,
                        params: [playerId]
                    },
                    {
                        sql: `SELECT character_skin, jetpack_skin, trail_effect, environment_theme, npc_pack, victory_effect
                              FROM player_loadout WHERE player_id = ?`,
                        params: [playerId]
                    },
                    {
                        sql: `SELECT tx_id, balance_before, balance_after, created_at
                              FROM currency_ledger WHERE tx_id = ?`,
                        params: [txId]
                    }
                ], { readOnly: false });

                const ledgerChanges = batchRes[0] && batchRes[0].meta ? Number(batchRes[0].meta.changes ?? 1) : 1;
                const walletChanges = batchRes[1] && batchRes[1].meta ? Number(batchRes[1].meta.changes ?? 1) : 1;
                if (ledgerChanges === 0 || walletChanges === 0) {
                    return { success: false, status: 500, code: 'PURCHASE_FAILED', message: 'Wallet update did not commit' };
                }

                const postW = batchRes[3] && batchRes[3].results && batchRes[3].results[0];
                const postInv = this._formatInventoryRows(playerId, batchRes[4] && batchRes[4].results);
                const postLoad = normalizeLoadout((batchRes[5] && batchRes[5].results && batchRes[5].results[0]) || DEFAULT_LOADOUT);
                const committedTx = batchRes[6] && batchRes[6].results && batchRes[6].results[0];

                const walletObj = {
                    playerId,
                    balance: Number(postW ? postW.balance : Math.max(0, preBalance - price)),
                    lifetimeEarned: Number(postW ? postW.lifetime_earned : 0),
                    lifetimeSpent: Number(postW ? postW.lifetime_spent : price),
                    updatedAt: postW ? postW.updated_at : nowIso
                };

                return {
                    success: true,
                    status: 200,
                    idempotentReplay: false,
                    receipt: {
                        txId,
                        itemId: item.itemId,
                        pricePaid: price,
                        balanceBefore: Number(committedTx ? committedTx.balance_before : preBalance),
                        balanceAfter: Number(committedTx ? committedTx.balance_after : walletObj.balance),
                        purchasedAt: committedTx ? committedTx.created_at : nowIso
                    },
                    wallet: walletObj,
                    inventory: postInv,
                    loadout: postLoad,
                    storage: 'cloudflare_d1'
                };
            } catch (err) {
                if (isCheckConstraintError(err)) {
                    const freshRow = await this.d1Client.queryOne(
                        `SELECT balance FROM player_wallets WHERE player_id = ?`,
                        [playerId],
                        { readOnly: true }
                    ).catch(() => null);
                    return {
                        success: false,
                        status: 402,
                        code: 'INSUFFICIENT_FUNDS',
                        message: 'Insufficient coin balance for this purchase',
                        required: price,
                        balance: Number(freshRow ? freshRow.balance : 0)
                    };
                }
                if (isUniqueConstraintError(err)) {
                    // Distinguish idempotency key collision vs already-owned collision in 1 single read batch
                    if (idempotencyKey) {
                        const [replayRes, wSnapRes, invSnapRes, loadSnapRes] = await this.d1Client.batch([
                            { sql: `SELECT tx_id, amount, balance_before, balance_after, ref_id, created_at FROM currency_ledger WHERE idempotency_key = ?`, params: [scopedIdemKey] },
                            { sql: `SELECT player_id, balance, lifetime_earned, lifetime_spent, updated_at FROM player_wallets WHERE player_id = ?`, params: [playerId] },
                            { sql: `SELECT item_id, acquired_at, purchase_tx_id, acquisition_source FROM player_inventory WHERE player_id = ? ORDER BY acquired_at DESC`, params: [playerId] },
                            { sql: `SELECT character_skin, jetpack_skin, trail_effect, environment_theme, npc_pack, victory_effect FROM player_loadout WHERE player_id = ?`, params: [playerId] }
                        ], { readOnly: true }).catch(() => [null, null, null, null]);
                        const replayTx = replayRes && replayRes.results && replayRes.results[0];
                        if (replayTx) {
                            const wRow = wSnapRes && wSnapRes.results && wSnapRes.results[0];
                            return {
                                success: true,
                                status: 200,
                                idempotentReplay: true,
                                receipt: {
                                    txId: replayTx.tx_id,
                                    itemId: replayTx.ref_id || item.itemId,
                                    pricePaid: Math.abs(Number(replayTx.amount)),
                                    balanceBefore: Number(replayTx.balance_before),
                                    balanceAfter: Number(replayTx.balance_after),
                                    purchasedAt: replayTx.created_at
                                },
                                wallet: {
                                    playerId,
                                    balance: Number(wRow ? wRow.balance : replayTx.balance_after),
                                    lifetimeEarned: Number(wRow ? wRow.lifetime_earned : 0),
                                    lifetimeSpent: Number(wRow ? wRow.lifetime_spent : 0),
                                    updatedAt: wRow ? wRow.updated_at : nowIso
                                },
                                inventory: this._formatInventoryRows(playerId, invSnapRes && invSnapRes.results),
                                loadout: normalizeLoadout((loadSnapRes && loadSnapRes.results && loadSnapRes.results[0]) || DEFAULT_LOADOUT),
                                storage: 'cloudflare_d1'
                            };
                        }
                    }
                    return { success: false, status: 409, code: 'ALREADY_OWNED', message: 'You already own this cosmetic item' };
                }
                throw err;
            }
        }

        // --- LOCAL MEMORY ATOMIC FALLBACK (Unit Tests Only) ---
        await this.ensureWallet(playerId, nowIso);
        if (idempotencyKey && this.localLedgerByKey.has(scopedIdemKey)) {
            const tx = this.localLedgerByKey.get(scopedIdemKey);
            return {
                success: true,
                status: 200,
                idempotentReplay: true,
                receipt: {
                    txId: tx.txId,
                    itemId: tx.refId,
                    pricePaid: Math.abs(tx.amount),
                    balanceBefore: tx.balanceBefore,
                    balanceAfter: tx.balanceAfter,
                    purchasedAt: tx.createdAt
                },
                wallet: { ...this.localWallets.get(playerId) },
                inventory: await this.getInventory(playerId),
                loadout: (await this.getLoadout(playerId)).loadout,
                storage: 'edge_cache'
            };
        }

        if (!this.localInventory.has(playerId)) this.localInventory.set(playerId, new Map());
        const pInv = this.localInventory.get(playerId);
        if (pInv.has(item.itemId) || isDefaultItemId(item.itemId)) {
            return { success: false, status: 409, code: 'ALREADY_OWNED', message: 'You already own this cosmetic item' };
        }
        const w = this.localWallets.get(playerId);
        if (w.balance < price) {
            return {
                success: false,
                status: 402,
                code: 'INSUFFICIENT_FUNDS',
                message: 'Not enough coins to purchase this cosmetic',
                required: price,
                balance: w.balance
            };
        }

        const before = w.balance;
        w.balance -= price;
        w.lifetimeSpent += price;
        w.updatedAt = nowIso;

        const tx = {
            txId,
            playerId,
            type: 'ITEM_PURCHASE',
            amount: -price,
            balanceBefore: before,
            balanceAfter: w.balance,
            refId: item.itemId,
            idempotencyKey: scopedIdemKey,
            createdAt: nowIso
        };
        this.localLedger.push(tx);
        this.localLedgerByKey.set(scopedIdemKey, tx);
        pInv.set(item.itemId, {
            itemId: item.itemId,
            acquiredAt: nowIso,
            purchaseTxId: txId,
            source: 'shop_purchase'
        });

        return {
            success: true,
            status: 200,
            idempotentReplay: false,
            receipt: {
                txId,
                itemId: item.itemId,
                pricePaid: price,
                balanceBefore: before,
                balanceAfter: w.balance,
                purchasedAt: nowIso
            },
            wallet: { ...w },
            inventory: await this.getInventory(playerId),
            loadout: (await this.getLoadout(playerId)).loadout,
            storage: 'edge_cache'
        };
    }

    // --- TRANSACTIONAL IDEMPOTENT RETIREMENT REFUND ---

    /**
     * Safely and idempotently refunds a retired shop item using the EXACT historical
     * amount paid in `currency_ledger` (`ITEM_PURCHASE`). Refuses starter defaults,
     * promo/grant items, and purchases without a verifiable historical debit.
     */
    async refundRetiredItem({
        playerId,
        itemId,
        reason = 'SHOP_ITEM_RETIREMENT_REFUND',
        nowIso = new Date().toISOString()
    }) {
        const item = getCatalogItem(itemId);
        if (!item) {
            return { success: false, status: 404, code: 'UNKNOWN_ITEM', message: 'Cosmetic item not found in catalog' };
        }
        if (!item.retired || item.available) {
            return { success: false, status: 400, code: 'ITEM_NOT_RETIRED', message: 'Item is still active and cannot be retirement-refunded' };
        }
        if (item.isDefault || !LOADOUT_SLOTS.includes(item.category)) {
            return { success: false, status: 422, code: 'REFUND_INELIGIBLE_NON_PURCHASE', message: 'Default items are not eligible for refund' };
        }

        const idemKey = `retire_refund:${playerId}:${item.itemId}`;
        const slotCol = item.category;

        if (this.isD1Configured()) {
            const preRes = await this.d1Client.batch([
                {
                    sql: `SELECT tx_id, player_id, tx_type, amount, balance_before, balance_after, ref_id, created_at
                          FROM currency_ledger WHERE idempotency_key = ? LIMIT 1`,
                    params: [idemKey]
                },
                {
                    sql: `SELECT player_id, item_id, acquired_at, purchase_tx_id, acquisition_source
                          FROM player_inventory WHERE player_id = ? AND item_id = ? LIMIT 1`,
                    params: [playerId, item.itemId]
                },
                {
                    sql: `SELECT player_id, balance, lifetime_earned, lifetime_spent, updated_at
                          FROM player_wallets WHERE player_id = ? LIMIT 1`,
                    params: [playerId]
                },
                {
                    sql: `SELECT character_skin, jetpack_skin, trail_effect, environment_theme, npc_pack, victory_effect
                          FROM player_loadout WHERE player_id = ? LIMIT 1`,
                    params: [playerId]
                },
                {
                    sql: `SELECT tx_id, amount, created_at
                          FROM currency_ledger
                          WHERE player_id = ? AND tx_type = 'ITEM_PURCHASE' AND ref_id = ? AND amount < 0
                          ORDER BY created_at DESC LIMIT 1`,
                    params: [playerId, item.itemId]
                }
            ], { readOnly: true });

            const existingRefund = preRes[0] && preRes[0].results && preRes[0].results[0];
            const invRow = preRes[1] && preRes[1].results && preRes[1].results[0];
            const wRowPre = preRes[2] && preRes[2].results && preRes[2].results[0];
            const lRowPre = preRes[3] && preRes[3].results && preRes[3].results[0];
            const fallbackBuyTx = preRes[4] && preRes[4].results && preRes[4].results[0];

            if (existingRefund) {
                return {
                    success: true,
                    status: 200,
                    idempotentReplay: true,
                    alreadyRefunded: true,
                    receipt: {
                        txId: existingRefund.tx_id,
                        itemId: item.itemId,
                        refundAmount: Math.abs(Number(existingRefund.amount)),
                        balanceBefore: Number(existingRefund.balance_before),
                        balanceAfter: Number(existingRefund.balance_after),
                        refundedAt: existingRefund.created_at
                    },
                    wallet: this._formatWalletPayload(playerId, wRowPre, [], nowIso).wallet,
                    loadout: normalizeLoadout(lRowPre || DEFAULT_LOADOUT),
                    storage: 'cloudflare_d1'
                };
            }

            if (!invRow) {
                return { success: false, status: 404, code: 'ITEM_NOT_OWNED', message: 'Player does not own this retired item' };
            }
            if (invRow.acquisition_source !== 'shop_purchase') {
                return {
                    success: false,
                    status: 422,
                    code: 'REFUND_INELIGIBLE_NON_PURCHASE',
                    message: 'Only direct shop purchases are eligible for coin refund'
                };
            }

            let purchaseTx = fallbackBuyTx;
            if (invRow.purchase_tx_id) {
                const linked = await this.d1Client.queryOne(
                    `SELECT tx_id, amount, tx_type, ref_id, created_at
                     FROM currency_ledger WHERE tx_id = ? AND player_id = ? LIMIT 1`,
                    [invRow.purchase_tx_id, playerId],
                    { readOnly: true }
                );
                if (linked && linked.tx_type === 'ITEM_PURCHASE' && Number(linked.amount) < 0) {
                    purchaseTx = linked;
                }
            }

            if (!purchaseTx || !(Number(purchaseTx.amount) < 0)) {
                return {
                    success: false,
                    status: 422,
                    code: 'REFUND_UNVERIFIABLE_AMOUNT',
                    message: 'No verifiable purchase transaction exists; refusing to guess refund amount'
                };
            }

            const paidAmount = Math.abs(Math.floor(Number(purchaseTx.amount)));
            const txId = `tx_ref_${generateRandomHex(12)}`;
            const metadataJson = JSON.stringify({
                reason,
                itemId: item.itemId,
                originalPurchaseTxId: purchaseTx.tx_id,
                catalogVersion: CATALOG_VERSION
            });
            const defaultSlotItem = DEFAULT_LOADOUT[slotCol];

            try {
                const batchRes = await this.d1Client.batch([
                    {
                        sql: `INSERT INTO currency_ledger (
                                tx_id, player_id, tx_type, amount, balance_before, balance_after,
                                ref_id, idempotency_key, metadata_json, created_at
                              )
                              SELECT
                                ?, w.player_id, 'REFUND', ?, w.balance, w.balance + ?,
                                ?, ?, ?, ?
                              FROM player_wallets w
                              WHERE w.player_id = ?`,
                        params: [txId, paidAmount, paidAmount, item.itemId, idemKey, metadataJson, nowIso, playerId]
                    },
                    {
                        sql: `UPDATE player_wallets
                              SET balance = balance + ?,
                                  updated_at = ?
                              WHERE player_id = ?`,
                        params: [paidAmount, nowIso, playerId]
                    },
                    {
                        sql: `DELETE FROM player_inventory
                              WHERE player_id = ? AND item_id = ?`,
                        params: [playerId, item.itemId]
                    },
                    {
                        sql: `UPDATE player_loadout
                              SET ${slotCol} = CASE WHEN ${slotCol} = ? THEN ? ELSE ${slotCol} END,
                                  updated_at = ?
                              WHERE player_id = ?`,
                        params: [item.itemId, defaultSlotItem, nowIso, playerId]
                    },
                    {
                        sql: `SELECT player_id, balance, lifetime_earned, lifetime_spent, updated_at
                              FROM player_wallets WHERE player_id = ?`,
                        params: [playerId]
                    },
                    {
                        sql: `SELECT character_skin, jetpack_skin, trail_effect, environment_theme, npc_pack, victory_effect
                              FROM player_loadout WHERE player_id = ?`,
                        params: [playerId]
                    }
                ], { readOnly: false });

                const ledgerChanges = batchRes[0] && batchRes[0].meta ? Number(batchRes[0].meta.changes ?? 1) : 1;
                if (ledgerChanges === 0) {
                    return { success: false, status: 500, code: 'REFUND_FAILED', message: 'Wallet refund did not commit' };
                }

                const postW = batchRes[4] && batchRes[4].results && batchRes[4].results[0];
                const postL = batchRes[5] && batchRes[5].results && batchRes[5].results[0];
                const balAfter = Number(postW ? postW.balance : ((wRowPre ? Number(wRowPre.balance) : 0) + paidAmount));

                return {
                    success: true,
                    status: 200,
                    idempotentReplay: false,
                    alreadyRefunded: false,
                    receipt: {
                        txId,
                        itemId: item.itemId,
                        refundAmount: paidAmount,
                        originalPurchaseTxId: purchaseTx.tx_id,
                        balanceBefore: balAfter - paidAmount,
                        balanceAfter: balAfter,
                        refundedAt: nowIso
                    },
                    wallet: this._formatWalletPayload(playerId, postW, [], nowIso).wallet,
                    loadout: normalizeLoadout(postL || DEFAULT_LOADOUT),
                    storage: 'cloudflare_d1'
                };
            } catch (err) {
                if (isUniqueConstraintError(err)) {
                    const [repRes, wSnap, lSnap] = await this.d1Client.batch([
                        { sql: `SELECT tx_id, amount, balance_before, balance_after, created_at FROM currency_ledger WHERE idempotency_key = ? LIMIT 1`, params: [idemKey] },
                        { sql: `SELECT player_id, balance, lifetime_earned, lifetime_spent, updated_at FROM player_wallets WHERE player_id = ? LIMIT 1`, params: [playerId] },
                        { sql: `SELECT character_skin, jetpack_skin, trail_effect, environment_theme, npc_pack, victory_effect FROM player_loadout WHERE player_id = ? LIMIT 1`, params: [playerId] }
                    ], { readOnly: true });
                    const existingTx = repRes && repRes.results && repRes.results[0];
                    if (existingTx) {
                        return {
                            success: true,
                            status: 200,
                            idempotentReplay: true,
                            alreadyRefunded: true,
                            receipt: {
                                txId: existingTx.tx_id,
                                itemId: item.itemId,
                                refundAmount: Math.abs(Number(existingTx.amount)),
                                balanceBefore: Number(existingTx.balance_before),
                                balanceAfter: Number(existingTx.balance_after),
                                refundedAt: existingTx.created_at
                            },
                            wallet: this._formatWalletPayload(playerId, wSnap && wSnap.results && wSnap.results[0], [], nowIso).wallet,
                            loadout: normalizeLoadout((lSnap && lSnap.results && lSnap.results[0]) || DEFAULT_LOADOUT),
                            storage: 'cloudflare_d1'
                        };
                    }
                }
                throw err;
            }
        }

        // --- LOCAL MEMORY TRANSACTIONAL FALLBACK (Unit Tests) ---
        await this.ensureWallet(playerId, nowIso);
        if (this.localLedgerByKey.has(idemKey)) {
            const tx = this.localLedgerByKey.get(idemKey);
            return {
                success: true,
                status: 200,
                idempotentReplay: true,
                alreadyRefunded: true,
                receipt: {
                    txId: tx.txId,
                    itemId: item.itemId,
                    refundAmount: tx.amount,
                    balanceBefore: tx.balanceBefore,
                    balanceAfter: tx.balanceAfter,
                    refundedAt: tx.createdAt
                },
                wallet: { ...this.localWallets.get(playerId) },
                loadout: (await this.getLoadout(playerId)).loadout,
                storage: 'edge_cache'
            };
        }

        const pInv = this.localInventory.get(playerId);
        const invEntry = pInv ? pInv.get(item.itemId) : null;
        if (!invEntry) {
            return { success: false, status: 404, code: 'ITEM_NOT_OWNED', message: 'Player does not own this retired item' };
        }
        if (invEntry.source !== 'shop_purchase') {
            return {
                success: false,
                status: 422,
                code: 'REFUND_INELIGIBLE_NON_PURCHASE',
                message: 'Only direct shop purchases are eligible for coin refund'
            };
        }
        const origTx = this.localLedger.find(t =>
            t.playerId === playerId &&
            t.type === 'ITEM_PURCHASE' &&
            t.amount < 0 &&
            (invEntry.purchaseTxId ? t.txId === invEntry.purchaseTxId : t.refId === item.itemId)
        );
        if (!origTx || !(origTx.amount < 0)) {
            return {
                success: false,
                status: 422,
                code: 'REFUND_UNVERIFIABLE_AMOUNT',
                message: 'No verifiable purchase transaction exists; refusing to guess refund amount'
            };
        }

        const paidAmount = Math.abs(Math.floor(origTx.amount));
        const w = this.localWallets.get(playerId);
        const before = w.balance;
        w.balance += paidAmount;
        w.updatedAt = nowIso;

        const txId = `tx_ref_${generateRandomHex(12)}`;
        const tx = {
            txId,
            playerId,
            type: 'REFUND',
            amount: paidAmount,
            balanceBefore: before,
            balanceAfter: w.balance,
            refId: item.itemId,
            idempotencyKey: idemKey,
            metadata: {
                reason,
                itemId: item.itemId,
                originalPurchaseTxId: origTx.txId,
                catalogVersion: CATALOG_VERSION
            },
            createdAt: nowIso
        };
        this.localLedger.push(tx);
        this.localLedgerByKey.set(idemKey, tx);
        pInv.delete(item.itemId);

        const curLoad = this.localLoadouts.get(playerId);
        if (curLoad && curLoad[slotCol] === item.itemId) {
            curLoad[slotCol] = DEFAULT_LOADOUT[slotCol];
            curLoad.updatedAt = nowIso;
        }

        return {
            success: true,
            status: 200,
            idempotentReplay: false,
            alreadyRefunded: false,
            receipt: {
                txId,
                itemId: item.itemId,
                refundAmount: paidAmount,
                originalPurchaseTxId: origTx.txId,
                balanceBefore: before,
                balanceAfter: w.balance,
                refundedAt: nowIso
            },
            wallet: { ...w },
            loadout: (await this.getLoadout(playerId)).loadout,
            storage: 'edge_cache'
        };
    }
}
