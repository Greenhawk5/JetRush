// Jet Rush v2.4.0 — Stability, Bundle Optimization, Shop Rationalization & Performance Tests

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { gunzipSync } from 'node:zlib';

import { BASE91_ALPHABET, encodeBase91, decodeBase91 } from '../src/shared/Base91.js';
import { CONSTANTS } from '../src/client/config/constants.js';
import { Difficulty } from '../src/client/config/difficulty.js';
import {
    CATALOG_VERSION,
    COSMETIC_CATALOG,
    DEFAULT_LOADOUT,
    RETIRED_ITEM_IDS,
    getCatalogItem,
    getPublicCatalog,
    isRetiredItemId
} from '../src/shared/CosmeticCatalog.js';
import { RULESET_VERSION, simulateRun } from '../src/shared/SimulationCore.js';
import { loadD1Config } from '../src/server/database/DatabaseConfig.js';
import { D1Client } from '../src/server/database/D1Client.js';
import { D1Repository } from '../src/server/database/D1Repository.js';
import { EconomyRepository } from '../src/server/economy/EconomyRepository.js';
import { handleRequest } from '../src/server/worker.js';
import { signPlayerToken } from '../src/server/security.js';
import { AudioManager } from '../src/client/audio/AudioManager.js';
import { spriteManager } from '../src/client/engine/SpriteManager.js';
import { ShopScreen } from '../src/client/ui/ShopScreen.js';
import { Screens } from '../src/client/ui/Screens.js';
import { i18n } from '../src/client/i18n/I18n.js';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { Storage } from '../src/client/engine/Storage.js';
import { ParticleSystem } from '../src/client/engine/ParticleSystem.js';

function createMemStorage() {
    const store = new Map();
    return {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear()
    };
}

function createNoopAudio() {
    return new Proxy({}, { get: () => () => {} });
}

test('v2.4.0 Base91 codec performs lossless round-trip across edge byte lengths and excludes JS template delimiters', () => {
    assert.equal(BASE91_ALPHABET.length, 91);
    assert.equal(BASE91_ALPHABET.includes('\\'), false);
    assert.equal(BASE91_ALPHABET.includes('`'), false);
    assert.equal(BASE91_ALPHABET.includes('$'), false);

    for (const len of [0, 1, 2, 7, 13, 14, 63, 255, 1024]) {
        const src = len === 0 ? new Uint8Array(0) : crypto.randomBytes(len);
        const enc = encodeBase91(src);
        assert.equal(typeof enc, 'string');
        assert.equal(enc.includes('\\'), false);
        assert.equal(enc.includes('`'), false);
        assert.equal(enc.includes('$'), false);
        const dec = decodeBase91(enc);
        assert.equal(Buffer.compare(Buffer.from(src), Buffer.from(dec)), 0, `Round-trip failed for len=${len}`);
    }
});

test('v2.4.0 Built Edge bundle meets >=20% size reduction (<1350 KB), serves compact HTML shell & immutable /assets/* binaries', async () => {
    const bundleTxt = fs.readFileSync(path.resolve('bundle.js'), 'utf8');
    const bundleBytes = Buffer.byteLength(bundleTxt, 'utf8');
    const baselineBytes = 1658719;
    assert.ok(bundleBytes < 1350 * 1024, `bundle.js must be < 1350 KB, got ${(bundleBytes / 1024).toFixed(2)} KB`);
    assert.ok(bundleBytes <= Math.floor(baselineBytes * 0.80), `bundle.js (${bundleBytes}B) must be >= 20% smaller than ${baselineBytes}B`);

    // Execute the actual standalone bundle.js fetch listener in a sandboxed VM context
    let listener = null;
    const sandbox = {
        console,
        crypto: globalThis.crypto,
        TextEncoder,
        TextDecoder,
        URL,
        URLSearchParams,
        Headers,
        Request,
        Response,
        fetch: globalThis.fetch,
        atob: (s) => Buffer.from(s, 'base64').toString('binary'),
        btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
        setTimeout,
        clearTimeout,
        Buffer,
        addEventListener(type, fn) {
            if (type === 'fetch') listener = fn;
        }
    };
    vm.runInNewContext(bundleTxt, sandbox, { filename: 'bundle.js' });
    assert.equal(typeof listener, 'function', 'bundle.js must register fetch listener');

    const dispatch = async (urlPath, method = 'GET') => {
        let p = null;
        listener({
            request: new Request(`https://jet-rush.alifaniani-w4asp.arvanedge.ir${urlPath}`, { method }),
            respondWith(resPromise) { p = Promise.resolve(resPromise); }
        });
        return await p;
    };

    // 1. Compact HTML shell (< 12 KB)
    const htmlResp = await dispatch('/');
    assert.equal(htmlResp.status, 200);
    const html = await htmlResp.text();
    assert.ok(Buffer.byteLength(html, 'utf8') < 12 * 1024, `Initial HTML shell too large: ${Buffer.byteLength(html, 'utf8')}B`);
    assert.ok(html.includes('/assets/app.v2.4.0.bin'));

    // 2. Compressed app binary (/assets/app.v2.4.0.bin)
    const appResp = await dispatch('/assets/app.v2.4.0.bin');
    assert.equal(appResp.status, 200);
    assert.ok((appResp.headers.get('cache-control') || '').includes('immutable'));
    const gzBuf = Buffer.from(await appResp.arrayBuffer());
    const clientJs = gunzipSync(gzBuf).toString('utf8');
    assert.doesNotThrow(() => vm.compileFunction(clientJs, [], { filename: 'app.v2.4.0.js' }));

    // 3. Immutable WebP + OGG lazy assets + 404 for unknown /assets/*
    const atlasResp = await dispatch('/assets/sprites-atlas.webp');
    assert.equal(atlasResp.status, 200);
    assert.equal(atlasResp.headers.get('content-type'), 'image/webp');
    assert.ok((atlasResp.headers.get('cache-control') || '').includes('immutable'));
    const atlasBytes = Buffer.from(await atlasResp.arrayBuffer());
    assert.equal(atlasBytes.subarray(0, 4).toString('ascii'), 'RIFF');

    const legacyResp = await dispatch('/assets/legacy-atlas.webp');
    assert.equal(legacyResp.status, 200);
    assert.equal(legacyResp.headers.get('content-type'), 'image/webp');

    const oggResp = await dispatch('/assets/audio/coin_1.ogg');
    assert.equal(oggResp.status, 200);
    assert.equal(oggResp.headers.get('content-type'), 'audio/ogg');
    assert.ok((oggResp.headers.get('cache-control') || '').includes('immutable'));
    const oggBytes = Buffer.from(await oggResp.arrayBuffer());
    assert.equal(oggBytes.subarray(0, 4).toString('ascii'), 'OggS');

    const missResp = await dispatch('/assets/does-not-exist.bin');
    assert.equal(missResp.status, 404);
    const missJson = await missResp.json();
    assert.equal(missJson.success, false);
    assert.equal(missJson.error.code, 'NOT_FOUND');

    // 4. Health check inside compiled bundle
    const healthResp = await dispatch('/api/health');
    assert.equal(healthResp.status, 200);
    const healthJson = await healthResp.json();
    assert.equal(healthJson.version, '2.4.0');
    assert.equal(healthJson.catalogVersion, '2.4.0-c4');
});

test('v2.4.0 GET /api/health & fail-safe worker error boundary return structured JSON without crashing', async () => {
    const hResp = await handleRequest(new Request('https://jet-rush.alifaniani-w4asp.arvanedge.ir/api/health'), '');
    assert.equal(hResp.status, 200);
    const hData = await hResp.json();
    assert.deepEqual(
        { success: hData.success, status: hData.status, version: hData.version, rulesetVersion: hData.rulesetVersion, catalogVersion: hData.catalogVersion },
        { success: true, status: 'ok', version: '2.4.0', rulesetVersion: '2.3.0-r1', catalogVersion: '2.4.0-c4' }
    );

    const hHead = await handleRequest(new Request('https://jet-rush.alifaniani-w4asp.arvanedge.ir/api/health', { method: 'HEAD' }), '');
    assert.equal(hHead.status, 200);

    // Trigger D1UnavailableError inside request processing
    const d1ErrResp = await handleRequest({
        method: 'GET',
        url: 'https://jet-rush.alifaniani-w4asp.arvanedge.ir/api/daily-challenge',
        headers: { get() { throw Object.assign(new Error('D1 socket timeout'), { name: 'D1UnavailableError', code: 'D1_UNAVAILABLE' }); } }
    }, '');
    assert.equal(d1ErrResp.status, 503);
    const d1Json = await d1ErrResp.json();
    assert.equal(d1Json.success, false);
    assert.equal(d1Json.error.code, 'PERSISTENCE_UNAVAILABLE');
    assert.ok(d1Json.correlationId && d1ErrResp.headers.get('x-correlation-id') === d1Json.correlationId);

    // Trigger generic unexpected error inside request processing
    const genErrResp = await handleRequest({
        method: 'GET',
        url: 'https://jet-rush.alifaniani-w4asp.arvanedge.ir/api/daily-challenge',
        headers: { get() { throw new Error('Unexpected null deref'); } }
    }, '');
    assert.equal(genErrResp.status, 500);
    const genJson = await genErrResp.json();
    assert.equal(genJson.success, false);
    assert.equal(genJson.error.code, 'INTERNAL_ERROR');
    assert.ok(genJson.correlationId);
});

test('v2.4.0 DatabaseConfig defaults, read-first getWallet, single-batch getLeaderboard, and /api/player/bootstrap', async () => {
    const cfg = loadD1Config({ accountId: 'acc', databaseId: 'db', apiToken: 'tok' });
    assert.equal(cfg.timeoutMs, 3200);
    assert.equal(cfg.maxRetries, 1);
    assert.equal(cfg.retryBaseDelayMs, 120);

    // 1. getWallet read-first avoids D1 write transactions for returning players
    const recordedBatches = [];
    const mockD1 = new D1Client({
        config: { ...cfg, configured: true, endpointUrl: 'https://mock.d1.local/query' },
        fetchImpl: async (_url, opts) => {
            const payload = JSON.parse(opts.body);
            recordedBatches.push(payload);
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    result: [
                        {
                            success: true,
                            results: [{ player_id: 'p_mock_wallet', balance: 500, lifetime_earned: 800, lifetime_spent: 300, updated_at: '2026-11-27T00:00:00.000Z' }]
                        },
                        { success: true, results: [] }
                    ]
                })
            };
        }
    });
    const econ = new EconomyRepository({ d1Client: mockD1 });
    const w = await econ.getWallet('p_mock_wallet', { includeRecentLedger: false });
    assert.equal(w.wallet.balance, 500);
    assert.equal(recordedBatches.length, 1, 'Returning player getWallet must perform only 1 D1 HTTP round-trip');
    const walletSql = JSON.stringify(recordedBatches[0]);
    assert.equal(/INSERT/i.test(walletSql), false, 'Returning player getWallet must issue ZERO INSERT writes');

    // 2. getLeaderboard batches top rows + totalCount + requester playerRank into ONE D1 batch call
    const lbBatches = [];
    const mockLbD1 = new D1Client({
        config: { ...cfg, configured: true, endpointUrl: 'https://mock.d1.local/query' },
        fetchImpl: async (_url, opts) => {
            const payload = JSON.parse(opts.body);
            lbBatches.push(payload);
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    result: [
                        { success: true, results: [{ player_id: 'p_top1', display_name: 'Ace1', best_distance: 999, best_coins: 40, best_score: 10000, difficulty: 'pilot', duration_ms: 10000, achieved_at: '2026-11-27T00:00:00Z' }] },
                        { success: true, results: [{ total: 42 }] },
                        { success: true, results: [{ player_id: 'p_req', display_name: 'Runner', best_distance: 250, best_coins: 12, best_score: 2500, duration_ms: 6000, achieved_at: '2026-11-27T00:00:00Z', rank: 12 }] }
                    ]
                })
            };
        }
    });
    const repo = new D1Repository(mockLbD1);
    const lb = await repo.getLeaderboard({ type: 'global', difficulty: 'pilot', playerId: 'p_req', limit: 5 });
    assert.equal(lbBatches.length, 1, 'getLeaderboard must fetch leaderboard + total + requester rank in 1 batch round-trip');
    assert.equal(lb.leaderboard.length, 1);
    assert.equal(lb.leaderboard[0].playerId, undefined, 'Public leaderboard entries must never expose raw playerId');
    assert.equal(lb.playerRank.rank, 12);
    assert.equal(lb.playerRank.distance, 250);
    assert.equal(lb.playerRank.totalPlayers, 42);
    assert.equal(lb.playerRank.name, 'Runner');

    // 3. Worker session + bootstrap endpoint
    const unauthBoot = await handleRequest(new Request('https://jet-rush.alifaniani-w4asp.arvanedge.ir/api/player/bootstrap'), '');
    assert.equal(unauthBoot.status, 401);

    const sessResp = await handleRequest(new Request('https://jet-rush.alifaniani-w4asp.arvanedge.ir/api/player/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'BootPilotV240', includeBootstrap: true })
    }), '');
    assert.equal(sessResp.status, 200);
    const sessJson = await sessResp.json();
    assert.ok(sessJson.playerToken);
    assert.ok(sessJson.bootstrap && sessJson.bootstrap.wallet && sessJson.bootstrap.loadout && sessJson.bootstrap.modeRecords);

    const bootResp = await handleRequest(new Request('https://jet-rush.alifaniani-w4asp.arvanedge.ir/api/player/bootstrap', {
        headers: { 'X-Player-Token': sessJson.playerToken }
    }), '');
    assert.equal(bootResp.status, 200);
    const bootJson = await bootResp.json();
    assert.equal(bootJson.playerId, sessJson.playerId);
    assert.equal(bootJson.wallet.balance, 0);
    assert.deepEqual(bootJson.loadout, DEFAULT_LOADOUT);
});

test('v2.4.0 Shop rationalization: 14 retired items rejected (409), 28 active of 42 total, historical owners preserved', async () => {
    assert.equal(CATALOG_VERSION, '2.4.0-c4');
    assert.equal(COSMETIC_CATALOG.length, 42);
    assert.equal(RETIRED_ITEM_IDS.length, 14);

    const pub = getPublicCatalog();
    assert.equal(pub.catalogVersion, '2.4.0-c4');
    assert.equal(pub.activeCount, 28);
    assert.equal(pub.retiredCount, 14);
    assert.equal(pub.items.length, 42);

    const sessResp = await handleRequest(new Request('https://jet-rush.alifaniani-w4asp.arvanedge.ir/api/player/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'ShopRetireTester' })
    }), '');
    const sessJson = await sessResp.json();

    for (const retiredId of RETIRED_ITEM_IDS) {
        assert.equal(isRetiredItemId(retiredId), true);
        const item = getCatalogItem(retiredId);
        assert.equal(item.available, false);
        assert.equal(item.retired, true);
        assert.equal(item.featured, false);

        const buyResp = await handleRequest(new Request('https://jet-rush.alifaniani-w4asp.arvanedge.ir/api/shop/purchase', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Player-Token': sessJson.playerToken },
            body: JSON.stringify({ itemId: retiredId })
        }), '');
        assert.equal(buyResp.status, 409);
        const buyJson = await buyResp.json();
        assert.equal(buyJson.error.code, 'ITEM_UNAVAILABLE');
        assert.equal(buyJson.error.retired, true);
    }

    // Active catalog filtering hides retired items, whereas Owned tab & loadout equip still preserve them
    const activeJetpacks = ShopScreen.getFilteredItems('jetpack_skin', new Set());
    assert.equal(activeJetpacks.some(i => i.itemId === 'jp_cryo_reactor'), false);

    const ownedWithRetired = ShopScreen.getFilteredItems('owned', new Set(['jp_cryo_reactor']));
    assert.equal(ownedWithRetired.some(i => i.itemId === 'jp_cryo_reactor'), true);

    const econ = new EconomyRepository();
    const pid = 'p_hist_owner_01';
    econ.localInventory.set(pid, new Map([['jp_cryo_reactor', { itemId: 'jp_cryo_reactor', acquiredAt: '2026-10-01T00:00:00Z', source: 'shop_purchase', purchaseTxId: 'tx_old_1' }]]));
    const equipRes = await econ.updateLoadout(pid, { jetpack_skin: 'jp_cryo_reactor' });
    assert.equal(equipRes.success, true);
    assert.equal(equipRes.loadout.jetpack_skin, 'jp_cryo_reactor');
    const unequipRes = await econ.updateLoadout(pid, { jetpack_skin: DEFAULT_LOADOUT.jetpack_skin });
    assert.equal(unequipRes.success, true);
    assert.equal(unequipRes.loadout.jetpack_skin, DEFAULT_LOADOUT.jetpack_skin);
});

test('v2.4.0 EconomyRepository.refundRetiredItem() executes transactional idempotent coin refund & 5-way race protection', async () => {
    // 1. Stateful D1 mock verifying SQL tx_type='REFUND', metadata reason, inventory delete, loadout reset & idempotency UNIQUE guard
    const dbState = {
        wallet: { player_id: 'p_refund_1', balance: 120, lifetime_earned: 470, lifetime_spent: 350, updated_at: '2026-11-26T00:00:00Z' },
        ledger: [{ tx_id: 'tx_buy_hist_350', player_id: 'p_refund_1', tx_type: 'ITEM_PURCHASE', amount: -350, balance_before: 470, balance_after: 120, ref_id: 'jp_cryo_reactor', idempotency_key: 'p_refund_1:buy:jp_cryo_reactor', metadata_json: '{}', created_at: '2026-11-26T00:00:00Z' }],
        inventory: new Map([['jp_cryo_reactor', { player_id: 'p_refund_1', item_id: 'jp_cryo_reactor', acquired_at: '2026-11-26T00:00:00Z', purchase_tx_id: 'tx_buy_hist_350', acquisition_source: 'shop_purchase' }]]),
        loadout: { ...DEFAULT_LOADOUT, jetpack_skin: 'jp_cryo_reactor', updated_at: '2026-11-26T00:00:00Z' }
    };
    const mockD1 = new D1Client({
        config: { accountId: 'a', databaseId: 'b', apiToken: 't', endpointUrl: 'https://mock.d1.local/query', configured: true, timeoutMs: 3200, maxRetries: 1, retryBaseDelayMs: 120 },
        fetchImpl: async (_url, opts) => {
            const payload = JSON.parse(opts.body);
            const batch = Array.isArray(payload.batch) ? payload.batch : [{ sql: payload.sql, params: payload.params || [] }];
            const out = [];
            for (const stmt of batch) {
                const sql = stmt.sql;
                const p = stmt.params || [];
                if (sql.includes('FROM currency_ledger WHERE idempotency_key')) {
                    const hit = dbState.ledger.filter(t => t.idempotency_key === p[0]);
                    out.push({ success: true, results: hit.slice(0, 1) });
                } else if (sql.includes('FROM player_inventory WHERE player_id = ? AND item_id = ?')) {
                    const r = dbState.inventory.get(p[1]);
                    out.push({ success: true, results: (r && p[0] === dbState.wallet.player_id) ? [r] : [] });
                } else if (sql.includes('FROM player_wallets WHERE player_id')) {
                    out.push({ success: true, results: [{ ...dbState.wallet }] });
                } else if (sql.includes('FROM player_loadout WHERE player_id')) {
                    out.push({ success: true, results: [{ ...dbState.loadout }] });
                } else if (sql.includes('FROM currency_ledger') && sql.includes('ITEM_PURCHASE')) {
                    const hits = dbState.ledger.filter(t => t.tx_type === 'ITEM_PURCHASE' && t.ref_id === p[1]);
                    out.push({ success: true, results: hits.slice(0, 1) });
                } else if (sql.includes('FROM currency_ledger WHERE tx_id')) {
                    const hit = dbState.ledger.filter(t => t.tx_id === p[0]);
                    out.push({ success: true, results: hit.slice(0, 1) });
                } else if (sql.includes("INSERT INTO currency_ledger") && sql.includes("'REFUND'")) {
                    const idemKey = p[4];
                    if (dbState.ledger.some(t => t.idempotency_key === idemKey)) {
                        return { ok: false, status: 400, json: async () => ({ success: false, errors: [{ message: 'UNIQUE constraint failed: currency_ledger.idempotency_key' }] }) };
                    }
                    dbState.ledger.push({
                        tx_id: p[0],
                        player_id: dbState.wallet.player_id,
                        tx_type: 'REFUND',
                        amount: p[1],
                        balance_before: dbState.wallet.balance,
                        balance_after: dbState.wallet.balance + p[2],
                        ref_id: p[3],
                        idempotency_key: idemKey,
                        metadata_json: p[5],
                        created_at: p[6]
                    });
                    out.push({ success: true, results: [], meta: { changes: 1 } });
                } else if (sql.includes('UPDATE player_wallets')) {
                    dbState.wallet.balance += Number(p[0]);
                    dbState.wallet.updated_at = p[1];
                    out.push({ success: true, results: [], meta: { changes: 1 } });
                } else if (sql.includes('DELETE FROM player_inventory')) {
                    dbState.inventory.delete(p[1]);
                    out.push({ success: true, results: [], meta: { changes: 1 } });
                } else if (sql.includes('UPDATE player_loadout')) {
                    if (dbState.loadout.jetpack_skin === p[0]) {
                        dbState.loadout.jetpack_skin = p[1];
                    }
                    dbState.loadout.updated_at = p[2];
                    out.push({ success: true, results: [], meta: { changes: 1 } });
                } else {
                    out.push({ success: true, results: [] });
                }
            }
            return { ok: true, status: 200, json: async () => ({ success: true, result: out }) };
        }
    });

    const d1Econ = new EconomyRepository({ d1Client: mockD1 });
    // 5-way concurrent race: only ONE commit succeeds; all others replay idempotently!
    const raceResults = await Promise.all(
        Array.from({ length: 5 }, () => d1Econ.refundRetiredItem({ playerId: 'p_refund_1', itemId: 'jp_cryo_reactor' }))
    );
    assert.ok(raceResults.every(r => r.success), 'Every concurrent caller must resolve cleanly');
    assert.equal(dbState.wallet.balance, 470, 'Balance must be credited exactly once (+350 -> 470)');
    assert.equal(dbState.inventory.has('jp_cryo_reactor'), false, 'Inventory entry must be removed');
    assert.equal(dbState.loadout.jetpack_skin, DEFAULT_LOADOUT.jetpack_skin, 'Equipped retired slot must reset to default starter');
    assert.equal(dbState.ledger.filter(t => t.tx_type === 'REFUND').length, 1, 'Exactly one REFUND ledger entry written');
    assert.equal(dbState.ledger.some(t => t.tx_id === 'tx_buy_hist_350'), true, 'Original ITEM_PURCHASE ledger row preserved');
    const refundMeta = JSON.parse(dbState.ledger.find(t => t.tx_type === 'REFUND').metadata_json);
    assert.equal(refundMeta.reason, 'SHOP_ITEM_RETIREMENT_REFUND');

    const seqReplay = await d1Econ.refundRetiredItem({ playerId: 'p_refund_1', itemId: 'jp_cryo_reactor' });
    assert.equal(seqReplay.success, true);
    assert.equal(seqReplay.alreadyRefunded, true);
    assert.equal(dbState.wallet.balance, 470);

    // 2. Local memory fallback & safety refusals
    const localEcon = new EconomyRepository();
    const notRetired = await localEcon.refundRetiredItem({ playerId: 'p_loc', itemId: 'char_arctic_engineer' });
    assert.equal(notRetired.status, 400);
    assert.equal(notRetired.code, 'ITEM_NOT_RETIRED');

    const notOwned = await localEcon.refundRetiredItem({ playerId: 'p_loc', itemId: 'jp_cryo_reactor' });
    assert.equal(notOwned.status, 404);

    localEcon.localInventory.set('p_grant', new Map([['jp_cryo_reactor', { itemId: 'jp_cryo_reactor', source: 'grant', purchaseTxId: null }]]));
    const grantRefused = await localEcon.refundRetiredItem({ playerId: 'p_grant', itemId: 'jp_cryo_reactor' });
    assert.equal(grantRefused.status, 422);
    assert.equal(grantRefused.code, 'REFUND_INELIGIBLE_NON_PURCHASE');

    localEcon.localInventory.set('p_noproof', new Map([['jp_cryo_reactor', { itemId: 'jp_cryo_reactor', source: 'shop_purchase', purchaseTxId: 'tx_missing' }]]));
    const unverifiable = await localEcon.refundRetiredItem({ playerId: 'p_noproof', itemId: 'jp_cryo_reactor' });
    assert.equal(unverifiable.status, 422);
    assert.equal(unverifiable.code, 'REFUND_UNVERIFIABLE_AMOUNT');
});

test('v2.4.0 SpriteManager defers legacyAtlas until requested and AudioManager respects mute & failed fetches', async () => {
    // 1. SpriteManager lazy legacyAtlas
    const prevImage = globalThis.Image;
    const prevReq = spriteManager._legacyRequested;
    const prevImg = spriteManager.images.legacyAtlas;
    const prevLoaded = spriteManager.loaded.legacyAtlas;
    const createdSrcs = [];
    try {
        globalThis.Image = class FakeImage {
            set src(v) {
                this._src = v;
                createdSrcs.push(v);
            }
            get src() { return this._src; }
        };
        spriteManager._legacyRequested = false;
        delete spriteManager.images.legacyAtlas;
        spriteManager.loaded.legacyAtlas = false;

        assert.equal(spriteManager._initBrowserImages(), undefined);
        assert.equal(createdSrcs.length, 0, '_initBrowserImages must not re-run or load legacyAtlas when already initialized');

        const startedFirst = spriteManager.ensureLegacyAtlas();
        const startedSecond = spriteManager.ensureLegacyAtlas();
        assert.equal(startedFirst, true);
        assert.equal(startedSecond, false, 'ensureLegacyAtlas must be idempotent');
        assert.equal(createdSrcs.length, 1);
    } finally {
        globalThis.Image = prevImage;
        spriteManager._legacyRequested = prevReq;
        if (prevImg) spriteManager.images.legacyAtlas = prevImg;
        else delete spriteManager.images.legacyAtlas;
        spriteManager.loaded.legacyAtlas = prevLoaded;
    }

    // 2. AudioManager muted lazy loading & unmute trigger + graceful OGG failure
    const prevWin = globalThis.window;
    const prevFetch = globalThis.fetch;
    const prevLS = globalThis.localStorage;
    globalThis.localStorage = createMemStorage();
    let fetchCount = 0;
    try {
        class MockGain { constructor() { this.gain = { setValueAtTime() {}, setTargetAtTime() {} }; } connect() {} }
        class MockFilter { constructor() { this.frequency = { setValueAtTime() {} }; this.Q = { setValueAtTime() {} }; } connect() {} }
        class MockCompressor { constructor() { this.threshold = { setValueAtTime() {} }; this.knee = { setValueAtTime() {} }; this.ratio = { setValueAtTime() {} }; this.attack = { setValueAtTime() {} }; this.release = { setValueAtTime() {} }; } connect() {} }
        class MockAudioCtx {
            constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
            createDynamicsCompressor() { return new MockCompressor(); }
            createGain() { return new MockGain(); }
            createBiquadFilter() { return new MockFilter(); }
            createBuffer(_c, len) { return { getChannelData: () => new Float32Array(len) }; }
            async decodeAudioData(ab) { return { decoded: true, byteLength: ab.byteLength }; }
        }
        globalThis.window = { AudioContext: MockAudioCtx };
        globalThis.fetch = async () => { fetchCount += 1; throw new Error('offline'); };

        const am = new AudioManager();
        am.setMuted(true);
        am.init();
        am.preloadGameplayAudio();
        await new Promise(r => setTimeout(r, 20));
        assert.equal(am.decodedBuffers.size, 0, 'Muted init + preloadGameplayAudio must decode 0 assets');
        assert.equal(fetchCount, 0, 'Muted audio must trigger 0 fetches');

        am.setMuted(false);
        const deadline = Date.now() + 600;
        while (am.decodedBuffers.size < 31 && Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 15));
        }
        assert.equal(am.decodedBuffers.size, 31, 'Unmuting mid-run loads both menu and gameplay audio cues');
        assert.equal(am.getDiagnostics().totalAssets, 31);
    } finally {
        globalThis.window = prevWin;
        globalThis.fetch = prevFetch;
        globalThis.localStorage = prevLS;
    }
});

test('v2.4.0 GameSession boots in <=3 API calls, deduplicates requests, retries only 5xx, avoids fake LOCAL PRACTICE SECTOR, and preserves physics parity', async () => {
    const prevLS = globalThis.localStorage;
    const prevFetch = globalThis.fetch;
    globalThis.localStorage = createMemStorage();
    Storage.markOnboardingCompleted();
    Storage.setPlayerIdentity({ playerId: 'p_boot_v240_1234', playerToken: 'tok.boot.v240' });

    try {
        // 1. Count initial boot calls + lazy catalog on openShop()
        const bootUrls = [];
        globalThis.fetch = async (url) => {
            bootUrls.push(String(url));
            const u = String(url);
            if (u === '/api/player/session') {
                return {
                    ok: true, status: 200,
                    json: async () => ({
                        success: true,
                        playerId: 'p_boot_v240_1234',
                        playerToken: 'tok.boot.v240',
                        profile: { stats: { modeRecords: { standard: { cadet: 0, pilot: 100, ace: 0 }, daily: { cadet: 0, pilot: 0, ace: 0 } } } },
                        bootstrap: { wallet: { balance: 88 }, ownedItemIds: ['char_arctic_engineer'], loadout: DEFAULT_LOADOUT, modeRecords: { standard: { cadet: 0, pilot: 100, ace: 0 }, daily: { cadet: 0, pilot: 0, ace: 0 } } }
                    })
                };
            }
            if (u.startsWith('/api/daily-challenge')) {
                return { ok: true, status: 200, json: async () => ({ success: true, challenge: { id: 'daily-test', seed: 987654, title: 'TEST SECTOR', rules: { description: 'Live' } } }) };
            }
            if (u.startsWith('/api/leaderboard')) {
                return { ok: true, status: 200, json: async () => ({ success: true, leaderboard: [], playerRank: { rank: null, bestDistance: 0, totalPlayers: 1, ranked: false } }) };
            }
            if (u === '/api/shop/catalog') {
                return { ok: true, status: 200, json: async () => ({ success: true, items: COSMETIC_CATALOG }) };
            }
            if (u === '/api/player/bootstrap') {
                return { ok: true, status: 200, json: async () => ({ success: true, wallet: { balance: 88 }, ownedItemIds: ['char_arctic_engineer'], loadout: DEFAULT_LOADOUT, modeRecords: {} }) };
            }
            return { ok: false, status: 404, json: async () => ({ success: false }) };
        };

        const gs = new GameSession(createNoopAudio(), new ParticleSystem(8));
        await Promise.all([gs._playerSessionPromise, new Promise(r => setTimeout(r, 30))]);

        assert.ok(bootUrls.length <= 3, `Initial boot made ${bootUrls.length} API calls (${bootUrls.join(', ')}), expected <= 3`);
        assert.equal(bootUrls.some(u => u.includes('/api/player/wallet') || u.includes('/api/player/inventory') || u.includes('/api/player/loadout') || u.includes('/api/player/records') || u.includes('/api/shop/catalog')), false);
        assert.equal(gs.walletBalance, 88);

        // Concurrent duplicate fetchDailyChallenge collapses to 1 call
        const beforeDaily = bootUrls.length;
        await Promise.all([gs.fetchDailyChallenge(), gs.fetchDailyChallenge()]);
        assert.equal(bootUrls.slice(beforeDaily).filter(u => u.startsWith('/api/daily-challenge')).length, 1);

        // openShop triggers lazy /api/shop/catalog ONCE
        gs.openShop();
        await new Promise(r => setTimeout(r, 25));
        assert.equal(bootUrls.filter(u => u === '/api/shop/catalog').length, 1);
        gs.openShop();
        await new Promise(r => setTimeout(r, 25));
        assert.equal(bootUrls.filter(u => u === '/api/shop/catalog').length, 1, 'Catalog must be cached after first openShop');

        // 2. Retry bounds: max 2 retries (3 total) on HTTP 500, 0 retries on 401/403/409/422
        let attempts500 = 0;
        globalThis.fetch = async () => { attempts500 += 1; return { ok: false, status: 500 }; };
        await gs._fetchWithRetry('/api/test', {}, { maxRetries: 2, baseDelayMs: 1 });
        assert.equal(attempts500, 3, 'HTTP 500 must perform 1 initial + 2 retry attempts');

        for (const st of [401, 403, 409, 422]) {
            let attempts4xx = 0;
            globalThis.fetch = async () => { attempts4xx += 1; return { ok: false, status: st }; };
            await gs._fetchWithRetry('/api/test', {}, { maxRetries: 2, baseDelayMs: 1 });
            assert.equal(attempts4xx, 1, `HTTP ${st} must NEVER be retried`);
        }

        // 3. Honest unavailable card without fake LOCAL PRACTICE SECTOR
        gs.dailyChallenge = null;
        globalThis.fetch = async () => { throw new Error('edge down'); };
        await gs.fetchDailyChallenge();
        assert.equal(gs.dailyChallengeError, true);
        assert.equal(gs.dailyChallenge, null, 'Failed /api/daily-challenge must NOT fabricate fake LOCAL PRACTICE SECTOR object');

        // Render card text check when dailyChallengeError && !dailyChallenge
        i18n.setLanguage('en');
        const textsRendered = [];
        const mockCtx = {
            save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
            beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
            arc() {}, ellipse() {}, quadraticCurveTo() {}, rect() {}, roundRect() {}, clip() {},
            fill() {}, stroke() {}, fillRect() {}, strokeRect() {}, drawImage() {}, setLineDash() {},
            createLinearGradient() { return { addColorStop() {} }; },
            createRadialGradient() { return { addColorStop() {} }; },
            measureText(t) { return { width: String(t || '').length * 7 }; },
            fillText(t) { textsRendered.push(String(t)); },
            font: '12px sans-serif', direction: 'ltr', textAlign: 'left', fillStyle: '#fff', strokeStyle: '#fff', lineWidth: 1, globalAlpha: 1
        };
        Screens.renderStartScreen(mockCtx, gs);
        assert.equal(textsRendered.some(t => t.includes('LOCAL PRACTICE SECTOR')), false);
        assert.equal(textsRendered.some(t => t.includes('DAILY MISSION UNAVAILABLE')), true);

        // 4. Simulation physics parity check
        assert.equal(RULESET_VERSION, '2.3.0-r1');
        const simReplay = { version: 1, tickRate: 60, totalTicks: 600, initialThrust: false, toggles: [20, 90, 180, 260, 350, 440, 520] };
        const simA = simulateRun({ seed: 135792468, difficulty: Difficulty.PILOT, replay: simReplay });
        const simB = simulateRun({ seed: 135792468, difficulty: Difficulty.PILOT, replay: simReplay });
        const { simulationMs: _msA, ...physicsA } = simA;
        const { simulationMs: _msB, ...physicsB } = simB;
        assert.deepEqual(physicsA, physicsB);
    } finally {
        globalThis.localStorage = prevLS;
        globalThis.fetch = prevFetch;
    }
});
