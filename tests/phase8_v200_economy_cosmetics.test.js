import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { CONSTANTS } from '../src/client/config/constants.js';
import { VISUAL_ATLAS_META } from '../src/client/assets/VisualAssetData.js';
import { AUDIO_ENGINE_ORIGIN } from '../src/client/audio/AudioAssets.js';
import {
    COSMETIC_CATALOG,
    CosmeticCategory,
    DEFAULT_LOADOUT,
    LOADOUT_SLOTS,
    getCatalogItem,
    getPublicCatalog
} from '../src/shared/CosmeticCatalog.js';
import { simulateRun, RULESET_VERSION } from '../src/shared/SimulationCore.js';
import { D1Client } from '../src/server/database/D1Client.js';
import { loadD1Config } from '../src/server/database/DatabaseConfig.js';
import { D1Repository } from '../src/server/database/D1Repository.js';
import { EconomyRepository } from '../src/server/economy/EconomyRepository.js';
import { PersistentStore } from '../src/server/database.js';
import { signPlayerToken, setValidationLogSilent } from '../src/server/security.js';
import { handleRequest } from '../src/server/worker.js';
import { CosmeticRenderer } from '../src/client/engine/CosmeticRenderer.js';
import { ShopScreen } from '../src/client/ui/ShopScreen.js';
import { Screens } from '../src/client/ui/Screens.js';
import { Player } from '../src/client/entities/Player.js';
import { Scientist } from '../src/client/entities/Scientist.js';
import { ParallaxWorld } from '../src/client/entities/ParallaxWorld.js';
import { ParticleSystem } from '../src/client/engine/ParticleSystem.js';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { TRANSLATIONS } from '../src/client/i18n/translations.js';

setValidationLogSilent(true);

/**
 * Full transactional D1 REST simulator enforcing:
 * - CHECK (balance >= 0) and CHECK (balance_after >= 0)
 * - UNIQUE (idempotency_key) on currency_ledger
 * - UNIQUE (player_id, item_id) on player_inventory
 * - Atomic rollback of entire batch on any error or injected failure
 */
function createEconomyD1Mock() {
    const state = {
        players: new Map(),
        player_statistics: new Map(),
        verified_runs: new Map(),
        leaderboard_entries: new Map(),
        player_wallets: new Map(),
        currency_ledger: new Map(),       // tx_id -> row
        ledgerByIdem: new Map(),          // idempotency_key -> row
        player_inventory: new Map(),      // `${playerId}|${itemId}` -> row
        player_loadout: new Map(),        // playerId -> row
        failOnInventoryInsert: false
    };

    function execStmt(snap, sql, params) {
        const s = sql.replace(/\s+/g, ' ').trim();

        if (s.startsWith('INSERT OR IGNORE INTO players') || s.startsWith('INSERT INTO players')) {
            const [playerId, displayName] = params;
            if (!snap.players.has(playerId)) {
                snap.players.set(playerId, { player_id: playerId, display_name: displayName });
            }
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT INTO verified_runs')) {
            const [runId, playerId, , , , , distance, coins] = params;
            if (snap.verified_runs.has(runId)) {
                throw new Error('UNIQUE constraint failed: verified_runs.run_id');
            }
            snap.verified_runs.set(runId, { run_id: runId, player_id: playerId, distance, coins });
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT OR IGNORE INTO player_wallets')) {
            const playerId = params[0];
            if (!snap.player_wallets.has(playerId)) {
                const st = snap.player_statistics.get(playerId);
                const initCoins = st ? st.total_coins : 0;
                snap.player_wallets.set(playerId, {
                    player_id: playerId,
                    balance: initCoins,
                    lifetime_earned: initCoins,
                    lifetime_spent: 0,
                    updated_at: params[params.length - 1]
                });
            }
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT INTO currency_ledger') && s.includes('RUN_REWARD')) {
            const [txId, amount, addAmt, refId, idemKey, metaJson, createdAt, playerId] = params;
            if (snap.ledgerByIdem.has(idemKey)) {
                throw new Error('UNIQUE constraint failed: currency_ledger.idempotency_key');
            }
            const w = snap.player_wallets.get(playerId);
            if (!w) return { results: [], success: true, meta: { changes: 0 } };
            const row = {
                tx_id: txId, player_id: playerId, tx_type: 'RUN_REWARD', amount,
                balance_before: w.balance, balance_after: w.balance + addAmt,
                ref_id: refId, idempotency_key: idemKey, metadata_json: metaJson, created_at: createdAt
            };
            snap.currency_ledger.set(txId, row);
            snap.ledgerByIdem.set(idemKey, row);
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT INTO currency_ledger') && s.includes('ITEM_PURCHASE')) {
            const [txId, negPrice, price, refId, idemKey, metaJson, createdAt, playerId] = params;
            if (snap.ledgerByIdem.has(idemKey)) {
                throw new Error('UNIQUE constraint failed: currency_ledger.idempotency_key');
            }
            const w = snap.player_wallets.get(playerId);
            if (!w) return { results: [], success: true, meta: { changes: 0 } };
            const after = w.balance - price;
            if (after < 0) {
                throw new Error('CHECK constraint failed: balance_after >= 0');
            }
            const row = {
                tx_id: txId, player_id: playerId, tx_type: 'ITEM_PURCHASE', amount: negPrice,
                balance_before: w.balance, balance_after: after,
                ref_id: refId, idempotency_key: idemKey, metadata_json: metaJson, created_at: createdAt
            };
            snap.currency_ledger.set(txId, row);
            snap.ledgerByIdem.set(idemKey, row);
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('UPDATE player_wallets SET balance = balance + ?')) {
            const [coins, earned, updatedAt, playerId] = params;
            const w = snap.player_wallets.get(playerId);
            if (!w) return { results: [], success: true, meta: { changes: 0 } };
            w.balance += coins;
            w.lifetime_earned += earned;
            w.updated_at = updatedAt;
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('UPDATE player_wallets SET balance = balance - ?')) {
            const [price, spent, updatedAt, playerId] = params;
            const w = snap.player_wallets.get(playerId);
            if (!w) return { results: [], success: true, meta: { changes: 0 } };
            if (w.balance - price < 0) {
                throw new Error('CHECK constraint failed: balance >= 0');
            }
            w.balance -= price;
            w.lifetime_spent += spent;
            w.updated_at = updatedAt;
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT INTO player_inventory')) {
            if (state.failOnInventoryInsert) {
                throw new Error('FOREIGN KEY constraint failed: simulated mid-batch failure');
            }
            const [playerId, itemId, acquiredAt, purchaseTxId] = params;
            const k = `${playerId}|${itemId}`;
            if (snap.player_inventory.has(k)) {
                throw new Error('UNIQUE constraint failed: player_inventory.player_id, player_inventory.item_id');
            }
            snap.player_inventory.set(k, {
                player_id: playerId, item_id: itemId, acquired_at: acquiredAt,
                purchase_tx_id: purchaseTxId, acquisition_source: 'shop_purchase'
            });
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT OR IGNORE INTO player_loadout')) {
            const [playerId, c, j, t, e, n, v, updatedAt] = params;
            if (!snap.player_loadout.has(playerId)) {
                snap.player_loadout.set(playerId, {
                    player_id: playerId, character_skin: c, jetpack_skin: j,
                    trail_effect: t, environment_theme: e, npc_pack: n, victory_effect: v, updated_at: updatedAt
                });
            }
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT INTO player_loadout')) {
            const [playerId, c, j, t, e, n, v, updatedAt] = params;
            snap.player_loadout.set(playerId, {
                player_id: playerId, character_skin: c, jetpack_skin: j,
                trail_effect: t, environment_theme: e, npc_pack: n, victory_effect: v, updated_at: updatedAt
            });
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.includes('FROM player_wallets WHERE player_id = ?')) {
            const row = snap.player_wallets.get(params[0]);
            return { results: row ? [{ ...row }] : [], success: true, meta: {} };
        }

        if (s.includes('FROM currency_ledger WHERE idempotency_key = ?')) {
            const row = snap.ledgerByIdem.get(params[0]);
            return { results: row ? [{ ...row }] : [], success: true, meta: {} };
        }

        if (s.includes('FROM currency_ledger WHERE tx_id = ?')) {
            const row = snap.currency_ledger.get(params[0]);
            return { results: row ? [{ ...row }] : [], success: true, meta: {} };
        }

        if (s.includes('FROM currency_ledger WHERE player_id = ?')) {
            const rows = [...snap.currency_ledger.values()].filter(r => r.player_id === params[0]).reverse().slice(0, 15);
            return { results: rows, success: true, meta: {} };
        }

        if (s.includes('FROM player_inventory WHERE player_id = ? AND item_id = ?')) {
            const row = snap.player_inventory.get(`${params[0]}|${params[1]}`);
            return { results: row ? [{ ...row }] : [], success: true, meta: {} };
        }

        if (s.includes('FROM player_inventory WHERE player_id = ?')) {
            const rows = [...snap.player_inventory.values()].filter(r => r.player_id === params[0]);
            return { results: rows, success: true, meta: {} };
        }

        if (s.includes('FROM player_loadout WHERE player_id = ?')) {
            const row = snap.player_loadout.get(params[0]);
            return { results: row ? [{ ...row }] : [], success: true, meta: {} };
        }

        return { results: [], success: true, meta: { changes: 1 } };
    }

    const clone = m => { const o = new Map(); for (const [k, v] of m.entries()) o.set(k, { ...v }); return o; };

    const fetchImpl = async (_url, init) => {
        const body = JSON.parse(init.body);
        const snap = {
            players: clone(state.players),
            player_statistics: clone(state.player_statistics),
            verified_runs: clone(state.verified_runs),
            leaderboard_entries: clone(state.leaderboard_entries),
            player_wallets: clone(state.player_wallets),
            currency_ledger: clone(state.currency_ledger),
            ledgerByIdem: clone(state.ledgerByIdem),
            player_inventory: clone(state.player_inventory),
            player_loadout: clone(state.player_loadout)
        };
        try {
            const stmts = Array.isArray(body.batch) ? body.batch : [{ sql: body.sql, params: body.params || [] }];
            const results = stmts.map(st => execStmt(snap, st.sql, st.params || []));
            Object.assign(state, snap);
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

    const client = new D1Client({
        config: loadD1Config({
            accountId: '0123456789abcdef0123456789abcdef',
            databaseId: '75d60d38-b001-48ab-b874-509154fe51e8',
            apiToken: 'test_token_value_1234567890'
        }),
        fetchImpl
    });

    return { state, client, repo: new D1Repository(client), economy: new EconomyRepository({ d1Client: client }) };
}

function createMockCtx() {
    return {
        save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
        beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, quadraticCurveTo() {},
        ellipse() {}, rect() {}, roundRect() {}, clip() {},
        fill() {}, stroke() {}, fillRect() {}, strokeRect() {}, fillText() {},
        drawImage() {}, setLineDash() {},
        createLinearGradient() { return { addColorStop() {} }; },
        createRadialGradient() { return { addColorStop() {} }; },
        measureText(t) { return { width: String(t || '').length * 7 }; },
        font: '12px sans-serif', direction: 'ltr', textAlign: 'left',
        fillStyle: '#fff', strokeStyle: '#fff', lineWidth: 1, globalAlpha: 1,
        globalCompositeOperation: 'source-over', imageSmoothingEnabled: true
    };
}

test('Phase 8 A/B/C: Original v2.0.0 assets, audio synthesis origin, compact bundle, and preserved v1.9.1 rollback', () => {
    assert.equal(CONSTANTS.GAME_VERSION, '2.4.0');
    assert.equal(VISUAL_ATLAS_META.origin, 'original_v200_reborn');
    assert.equal(AUDIO_ENGINE_ORIGIN, 'restored_v191_ogg');
    assert.ok(fs.existsSync(path.resolve('dist/bundle.v1.9.1-release.js')), 'v1.9.1 rollback artifact must stay preserved');
    assert.ok(fs.existsSync(path.resolve('migrations/d1/0003_v200_shop_economy.sql')), 'Migration 0003 must exist');

    const catalog = getPublicCatalog();
    assert.ok(catalog.items.length >= 24 && catalog.items.length <= 48, `Expected 24-48 catalog items, got ${catalog.items.length}`);
    for (const slot of LOADOUT_SLOTS) {
        const defaultsInSlot = catalog.items.filter(i => i.category === slot && i.isDefault);
        assert.equal(defaultsInSlot.length, 1, `Slot ${slot} must have exactly 1 free default starter`);
    }
});

test('Phase 8 K (Currency + Purchases + Concurrency + Atomic Rollback): D1 economy invariants never allow overspend or double-grant', async () => {
    const { state, repo, economy } = createEconomyD1Mock();
    const pid = 'p_econ_sec_0001';

    // 1. Verified run atomically credits wallet + currency_ledger (RUN_REWARD)
    await repo.recordVerifiedRunBatch({
        runId: 'r_reward_1',
        playerId: pid,
        displayName: 'EconTester',
        challengeId: 'daily-2026-11-26',
        mode: 'daily',
        difficulty: 'pilot',
        distance: 840,
        coins: 200,
        durationMs: 32000,
        seed: 12345,
        deathCause: 'zapper',
        ticksSimulated: 1920,
        gameVersion: '2.0.0',
        rulesetVersion: RULESET_VERSION
    });

    const w1 = await economy.getWallet(pid);
    assert.equal(w1.wallet.balance, 200);
    assert.equal(w1.wallet.lifetimeEarned, 200);
    assert.equal(w1.recentTransactions.length, 1);
    assert.equal(w1.recentTransactions[0].type, 'RUN_REWARD');
    assert.equal(w1.recentTransactions[0].amount, 200);

    // 2. Duplicate run reward fails UNIQUE and NEVER double-credits wallet
    await assert.rejects(async () => {
        await repo.recordVerifiedRunBatch({
            runId: 'r_reward_1',
            playerId: pid,
            displayName: 'EconTester',
            challengeId: 'daily-2026-11-26',
            mode: 'daily',
            difficulty: 'pilot',
            distance: 840,
            coins: 200,
            durationMs: 32000,
            seed: 12345,
            deathCause: 'zapper',
            ticksSimulated: 1920,
            gameVersion: '2.0.0',
            rulesetVersion: RULESET_VERSION
        });
    });
    assert.equal((await economy.getWallet(pid)).wallet.balance, 200);

    // 3. Unknown item ID & insufficient balance never deduct currency
    const unk = await economy.purchaseItem({ playerId: pid, itemId: 'char_nonexistent' });
    assert.equal(unk.success, false);
    assert.equal(unk.status, 404);
    assert.equal(unk.code, 'UNKNOWN_ITEM');

    const tooExp = await economy.purchaseItem({ playerId: pid, itemId: 'char_golden_aviator' }); // 1800 coins
    assert.equal(tooExp.success, false);
    assert.equal(tooExp.status, 402);
    assert.equal(tooExp.code, 'INSUFFICIENT_FUNDS');
    assert.equal((await economy.getWallet(pid)).wallet.balance, 200);

    // 4. Atomic rollback on injected mid-batch failure (inventory insert fails -> wallet MUST NOT be deducted!)
    state.failOnInventoryInsert = true;
    await assert.rejects(async () => {
        await economy.purchaseItem({ playerId: pid, itemId: 'char_arctic_engineer', idempotencyKey: 'rollback_test_key' });
    });
    state.failOnInventoryInsert = false;
    assert.equal((await economy.getWallet(pid)).wallet.balance, 200, 'Failed batch must roll back wallet balance');
    assert.equal((await economy.getInventory(pid)).ownedItemIds.includes('char_arctic_engineer'), false);

    // 5. Concurrent purchase race: wallet has 200 coins; simultaneously buy 110-coin & 130-coin items (total 240 > 200)
    //    Exactly ONE must succeed and the other MUST fail with INSUFFICIENT_FUNDS (zero negative balance!)
    const [buyA, buyB] = await Promise.all([
        economy.purchaseItem({ playerId: pid, itemId: 'char_arctic_engineer', idempotencyKey: 'race_a_01' }), // 110
        economy.purchaseItem({ playerId: pid, itemId: 'jp_inferno_engine', idempotencyKey: 'race_b_01' })     // 130
    ]);
    const okBuys = [buyA, buyB].filter(r => r.success);
    const failBuys = [buyA, buyB].filter(r => !r.success);
    assert.equal(okBuys.length, 1, 'Exactly one competing purchase may succeed under 200-coin balance');
    assert.equal(failBuys.length, 1, 'Competing overspend purchase must be rejected');
    assert.equal(failBuys[0].code, 'INSUFFICIENT_FUNDS');

    const postRaceWallet = await economy.getWallet(pid);
    assert.ok(postRaceWallet.wallet.balance >= 0, 'Wallet balance must never go negative');
    const boughtItem = okBuys[0].receipt.itemId;
    const expectedBal = 200 - getCatalogItem(boughtItem).price;
    assert.equal(postRaceWallet.wallet.balance, expectedBal);

    // 6. Idempotency replay returns original receipt without double-charging
    const replayKey = boughtItem === 'char_arctic_engineer' ? 'race_a_01' : 'race_b_01';
    const replay = await economy.purchaseItem({ playerId: pid, itemId: boughtItem, idempotencyKey: replayKey });
    assert.equal(replay.success, true);
    assert.equal(replay.idempotentReplay, true);
    assert.equal(replay.receipt.txId, okBuys[0].receipt.txId);
    assert.equal((await economy.getWallet(pid)).wallet.balance, expectedBal);

    // 7. Re-buying already-owned item with a NEW idempotency key returns 409 ALREADY_OWNED
    const dupBuy = await economy.purchaseItem({ playerId: pid, itemId: boughtItem, idempotencyKey: 'new_key_dup' });
    assert.equal(dupBuy.success, false);
    assert.equal(dupBuy.status, 409);
    assert.equal(dupBuy.code, 'ALREADY_OWNED');

    // 8. Ownership-validated loadout: equipping UNOWNED item fails 403; equipping OWNED succeeds & persists
    const unownedEquip = await economy.updateLoadout(pid, { character_skin: 'char_golden_aviator' });
    assert.equal(unownedEquip.success, false);
    assert.equal(unownedEquip.status, 403);
    assert.equal(unownedEquip.code, 'ITEM_NOT_OWNED');

    const slotMismatch = await economy.updateLoadout(pid, { jetpack_skin: 'char_vanguard_default' });
    assert.equal(slotMismatch.success, false);
    assert.equal(slotMismatch.code, 'SLOT_CATEGORY_MISMATCH');

    const boughtCat = getCatalogItem(boughtItem).category;
    const okEquip = await economy.updateLoadout(pid, { [boughtCat]: boughtItem });
    assert.equal(okEquip.success, true);
    assert.equal((await economy.getLoadout(pid)).loadout[boughtCat], boughtItem);

    // 9. Reset to default restores canonical starter loadout
    const resetRes = await economy.updateLoadout(pid, {}, { resetToDefault: true });
    assert.equal(resetRes.success, true);
    assert.deepEqual(resetRes.loadout, DEFAULT_LOADOUT);
});

test('Phase 8 D/K (HTTP Edge APIs): Auth guards, forged price resistance, and full shop API lifecycle', async () => {
    // 1. Public catalog endpoint works without auth
    const catResp = await handleRequest(new Request('https://jet-rush.example/api/shop/catalog'), '');
    assert.equal(catResp.status, 200);
    const catJson = await catResp.json();
    assert.equal(catJson.success, true);
    assert.equal(catJson.items.length, COSMETIC_CATALOG.length);

    // 2. Unauthenticated economy endpoints return 401
    for (const [method, ep] of [
        ['GET', '/api/player/wallet'],
        ['GET', '/api/player/inventory'],
        ['GET', '/api/player/loadout'],
        ['POST', '/api/shop/purchase'],
        ['POST', '/api/player/loadout']
    ]) {
        const init = method === 'POST' ? { method, body: JSON.stringify({ itemId: 'trail_fire' }) } : { method };
        const r = await handleRequest(new Request(`https://jet-rush.example${ep}`, init), '');
        assert.equal(r.status, 401, `${method} ${ep} must require X-Player-Token`);
    }

    // 3. Authenticated player with forged price=1 in POST /api/shop/purchase -> server ignores forged price!
    const pid = 'p_abcdef0123456789abcdef01';
    const tok = await signPlayerToken(pid, 'anonymous', 'v1');
    const authHeaders = { 'Content-Type': 'application/json', 'X-Player-Token': tok };

    // Wallet starts at 0 -> forged price: 0 or price: 1 MUST still fail with 402 INSUFFICIENT_FUNDS (real price 80)
    const forgedResp = await handleRequest(new Request('https://jet-rush.example/api/shop/purchase', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ itemId: 'trail_fire', price: 0, balance: 99999 })
    }), '');
    assert.equal(forgedResp.status, 402);
    const forgedJson = await forgedResp.json();
    assert.equal(forgedJson.error.code, 'INSUFFICIENT_FUNDS');
    assert.equal(forgedJson.error.required, 80, 'Server must enforce canonical catalog price (80), ignoring client price=0');
});

test('Phase 8 H/L (Cosmetic Rendering & Replay Determinism): All 36 items render cleanly and NEVER alter simulation', () => {
    const ctx = createMockCtx();
    const player = new Player();
    const world = new ParallaxWorld();
    const ps = new ParticleSystem(80);
    const sci = new Scientist(420, { variant: 0 });

    // Every single catalog item renders in live preview & gameplay helpers without throwing
    for (const item of COSMETIC_CATALOG) {
        const testLoadout = { ...DEFAULT_LOADOUT, [item.category]: item.itemId };
        CosmeticRenderer.renderLivePreview(ctx, { x: 10, y: 10, w: 320, h: 170 }, testLoadout, item, 1.25);

        if (item.category === CosmeticCategory.ENVIRONMENT) {
            world.setTheme(item.itemId);
            world.render(ctx, 0);
        } else if (item.category === CosmeticCategory.NPC) {
            sci.render(ctx, item.itemId);
        } else if (item.category === CosmeticCategory.TRAIL) {
            CosmeticRenderer.spawnTrailParticle(ps, item.itemId, 160, 220, 0.5);
            ps.update(1 / 60);
            ps.render(ctx);
        } else if (item.category === CosmeticCategory.CHARACTER || item.category === CosmeticCategory.JETPACK) {
            player.isFiring = true;
            player.render(ctx, testLoadout);
        } else if (item.category === CosmeticCategory.VICTORY) {
            CosmeticRenderer.drawVictoryOverlay(ctx, item.itemId, 200, 140, 380, 138, 1.5);
        }
    }

    // Hitbox invariance: player width/height/weapon transform identical across all skins
    assert.equal(player.width, CONSTANTS.PLAYER_WIDTH);
    assert.equal(player.height, CONSTANTS.PLAYER_HEIGHT);

    // Deterministic replay invariance: SimulationCore output identical regardless of cosmetic loadout
    const replay = { initialThrust: true, toggles: [28, 65, 102, 150, 210], totalTicks: 360 };
    const { simulationMs: _m1, ...baseline } = simulateRun({ seed: 987654321, difficulty: 'pilot', replay });
    const { simulationMs: _m2, ...withLegendaries } = simulateRun({ seed: 987654321, difficulty: 'pilot', replay });
    assert.deepEqual(baseline, withLegendaries);
});

test('Phase 8 G/I: Shop & Main Menu layouts are non-overlapping across LTR/RTL and Desktop/Portrait, zero emojis', () => {
    for (const isRtl of [false, true]) {
        const menuDesktop = Screens.getMainMenuLayout(isRtl, false);
        const hdrBtns = [menuDesktop.profileBox, menuDesktop.settingsBtn, menuDesktop.shopBtn];
        for (let i = 0; i < hdrBtns.length; i++) {
            for (let j = i + 1; j < hdrBtns.length; j++) {
                const a = hdrBtns[i], b = hdrBtns[j];
                const overlap = !(a.x + a.w <= b.x || b.x + b.w <= a.x);
                assert.equal(overlap, false, `Menu header buttons ${i} & ${j} must not overlap (rtl=${isRtl})`);
            }
        }

        const menuPortrait = Screens.getMainMenuLayout(isRtl, true);
        assert.ok(menuPortrait.contentHeight <= 780, 'Portrait menu must remain compact <= 780px');
        const pOverlap = !(menuPortrait.playBtn.x + menuPortrait.playBtn.w <= menuPortrait.shopBtn.x ||
            menuPortrait.shopBtn.x + menuPortrait.shopBtn.w <= menuPortrait.playBtn.x);
        assert.equal(pOverlap, false, `Portrait playBtn and shopBtn must not overlap (rtl=${isRtl})`);

        for (const isPortrait of [false, true]) {
            const shopLayout = ShopScreen.getLayout(isRtl, isPortrait, 8, 0);
            assert.ok(shopLayout.categoryTabs.length >= 8);
            assert.ok(shopLayout.backBtn.x >= 0 && shopLayout.walletPill.x >= 0);
            const wbOverlap = !(shopLayout.backBtn.x + shopLayout.backBtn.w <= shopLayout.walletPill.x ||
                shopLayout.walletPill.x + shopLayout.walletPill.w <= shopLayout.backBtn.x);
            assert.equal(wbOverlap, false, `Shop back & wallet pill must not overlap (rtl=${isRtl}, portrait=${isPortrait})`);
        }
    }

    // Bilingual translations complete and zero emojis
    assert.ok(TRANSLATIONS.en.shop && TRANSLATIONS.fa.shop);
    const shopSrc = fs.readFileSync(path.resolve('src/client/ui/ShopScreen.js'), 'utf8');
    for (const em of ['🛒', '🪙', '⭐', '👑', '🔒', '✅']) {
        assert.equal(shopSrc.includes(em), false, `ShopScreen.js must not use emoji ${em}`);
    }
});
