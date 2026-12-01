import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { decodeBase91 } from '../src/shared/Base91.js';

import { CONSTANTS } from '../src/client/config/constants.js';
import { AUDIO_ASSET_MANIFEST, AUDIO_ENGINE_ORIGIN, decodeBase64ToArrayBuffer } from '../src/client/audio/AudioAssets.js';
import { AudioManager } from '../src/client/audio/AudioManager.js';
import { LEGACY_ATLAS_META, LEGACY_ATLAS_DATA_URI } from '../src/client/assets/LegacyAtlasData.js';
import {
    COSMETIC_CATALOG,
    CosmeticCategory,
    CosmeticRarity,
    DEFAULT_LOADOUT,
    getPublicCatalog
} from '../src/shared/CosmeticCatalog.js';
import {
    CosmeticRenderer,
    CHARACTER_ATTACHMENT_ANCHORS,
    JETPACK_ATTACHMENT_OFFSETS
} from '../src/client/engine/CosmeticRenderer.js';
import { Player, PlayerState } from '../src/client/entities/Player.js';
import { ShopScreen, SHOP_CATEGORIES } from '../src/client/ui/ShopScreen.js';
import { GameSession } from '../src/client/systems/GameSession.js';
import { Storage } from '../src/client/engine/Storage.js';
import { ParticleSystem } from '../src/client/engine/ParticleSystem.js';
import { simulateRun, RULESET_VERSION } from '../src/shared/SimulationCore.js';
import { D1Client } from '../src/server/database/D1Client.js';
import { loadD1Config } from '../src/server/database/DatabaseConfig.js';
import { EconomyRepository } from '../src/server/economy/EconomyRepository.js';
import {
    PromoRepository,
    normalizePromoCode,
    generateSecurePromoCode,
    hashPromoCode
} from '../src/server/economy/PromoRepository.js';
import { signPlayerToken, setValidationLogSilent } from '../src/server/security.js';
import { handleRequest } from '../src/server/worker.js';

setValidationLogSilent(true);

function createPromoEconomyD1Mock() {
    const state = {
        players: new Map(),
        player_statistics: new Map(),
        player_wallets: new Map(),
        currency_ledger: new Map(),
        ledgerByIdem: new Map(),
        player_inventory: new Map(),
        player_loadout: new Map(),
        promo_codes: new Map(),           // promo_id -> row
        promoByHash: new Map(),           // code_hash -> row
        promo_redemptions: new Map()      // `${promo_id}|${player_id}` -> row
    };

    function execStmt(snap, sql, params) {
        const s = sql.replace(/\s+/g, ' ').trim();

        if (s.startsWith('INSERT INTO promo_codes')) {
            const [promoId, codeHash, campaignName, rewardType, rewardAmount, rewardItemId, isActive, maxRed, startsAt, expiresAt, createdAt] = params;
            if (snap.promoByHash.has(codeHash)) {
                throw new Error('UNIQUE constraint failed: promo_codes.code_hash');
            }
            const row = {
                promo_id: promoId, code_hash: codeHash, campaign_name: campaignName,
                reward_type: rewardType, reward_amount: rewardAmount, reward_item_id: rewardItemId,
                is_active: isActive, max_redemptions: maxRed, redeemed_count: 0,
                starts_at: startsAt, expires_at: expiresAt, created_at: createdAt
            };
            snap.promo_codes.set(promoId, row);
            snap.promoByHash.set(codeHash, row);
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.includes('FROM promo_codes WHERE code_hash = ?')) {
            const row = snap.promoByHash.get(params[0]);
            return { results: row ? [{ ...row }] : [], success: true, meta: {} };
        }

        if (s.startsWith('UPDATE promo_codes SET redeemed_count = redeemed_count + 1')) {
            const promo = snap.promo_codes.get(params[0]);
            if (!promo || !promo.is_active) return { results: [], success: true, meta: { changes: 0 } };
            const nextCount = promo.redeemed_count + 1;
            if (promo.max_redemptions !== null && promo.max_redemptions !== undefined && nextCount > promo.max_redemptions) {
                throw new Error('CHECK constraint failed: redeemed_count <= max_redemptions');
            }
            promo.redeemed_count = nextCount;
            snap.promoByHash.set(promo.code_hash, promo);
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT INTO promo_redemptions')) {
            const [redId, promoId, playerId, rewardAmt, txId, redeemedAt] = params;
            const k = `${promoId}|${playerId}`;
            if (snap.promo_redemptions.has(k)) {
                throw new Error('UNIQUE constraint failed: promo_redemptions.promo_id, promo_redemptions.player_id');
            }
            snap.promo_redemptions.set(k, {
                redemption_id: redId, promo_id: promoId, player_id: playerId,
                reward_amount: rewardAmt, ledger_tx_id: txId, redeemed_at: redeemedAt
            });
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT OR IGNORE INTO players')) {
            const [playerId, displayName] = params;
            if (!snap.players.has(playerId)) snap.players.set(playerId, { player_id: playerId, display_name: displayName });
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT OR IGNORE INTO player_wallets')) {
            const playerId = params[0];
            if (!snap.player_wallets.has(playerId)) {
                snap.player_wallets.set(playerId, {
                    player_id: playerId, balance: 0, lifetime_earned: 0, lifetime_spent: 0, updated_at: params[params.length - 1]
                });
            }
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT OR IGNORE INTO player_loadout')) {
            const playerId = params[0];
            if (!snap.player_loadout.has(playerId)) snap.player_loadout.set(playerId, { ...DEFAULT_LOADOUT, player_id: playerId });
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT INTO currency_ledger') && s.includes('ADMIN_ADJUSTMENT')) {
            const [txId, amount, addAmt, refId, idemKey, metaJson, createdAt, playerId] = params;
            if (snap.ledgerByIdem.has(idemKey)) {
                throw new Error('UNIQUE constraint failed: currency_ledger.idempotency_key');
            }
            const w = snap.player_wallets.get(playerId);
            const row = {
                tx_id: txId, player_id: playerId, tx_type: 'ADMIN_ADJUSTMENT', amount,
                balance_before: w.balance, balance_after: w.balance + addAmt,
                ref_id: refId, idempotency_key: idemKey, metadata_json: metaJson, created_at: createdAt
            };
            snap.currency_ledger.set(txId, row);
            snap.ledgerByIdem.set(idemKey, row);
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT INTO currency_ledger') && s.includes('ITEM_PURCHASE')) {
            const [txId, negPrice, price, refId, idemKey, metaJson, createdAt, playerId] = params;
            if (snap.ledgerByIdem.has(idemKey)) throw new Error('UNIQUE constraint failed: currency_ledger.idempotency_key');
            const w = snap.player_wallets.get(playerId);
            if (w.balance - price < 0) throw new Error('CHECK constraint failed: balance_after >= 0');
            const row = {
                tx_id: txId, player_id: playerId, tx_type: 'ITEM_PURCHASE', amount: negPrice,
                balance_before: w.balance, balance_after: w.balance - price,
                ref_id: refId, idempotency_key: idemKey, metadata_json: metaJson, created_at: createdAt
            };
            snap.currency_ledger.set(txId, row);
            snap.ledgerByIdem.set(idemKey, row);
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('UPDATE player_wallets SET balance = balance + ?')) {
            const [amt, earned, updatedAt, playerId] = params;
            const w = snap.player_wallets.get(playerId);
            w.balance += amt;
            w.lifetime_earned += earned;
            w.updated_at = updatedAt;
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('UPDATE player_wallets SET balance = balance - ?')) {
            const [price, spent, updatedAt, playerId] = params;
            const w = snap.player_wallets.get(playerId);
            if (w.balance - price < 0) throw new Error('CHECK constraint failed: balance >= 0');
            w.balance -= price;
            w.lifetime_spent += spent;
            w.updated_at = updatedAt;
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.startsWith('INSERT INTO player_inventory') || s.startsWith('INSERT OR IGNORE INTO player_inventory')) {
            const [playerId, itemId, acquiredAt, purchaseTxId] = params;
            const k = `${playerId}|${itemId}`;
            if (snap.player_inventory.has(k)) {
                if (s.startsWith('INSERT OR IGNORE')) return { results: [], success: true, meta: { changes: 0 } };
                throw new Error('UNIQUE constraint failed: player_inventory.player_id, player_inventory.item_id');
            }
            snap.player_inventory.set(k, { player_id: playerId, item_id: itemId, acquired_at: acquiredAt, purchase_tx_id: purchaseTxId });
            return { results: [], success: true, meta: { changes: 1 } };
        }

        if (s.includes('FROM player_wallets WHERE player_id = ?')) {
            const row = snap.player_wallets.get(params[0]);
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
        if (s.includes('FROM currency_ledger WHERE player_id = ?')) {
            const rows = [...snap.currency_ledger.values()].filter(r => r.player_id === params[0]).reverse();
            return { results: rows, success: true, meta: {} };
        }
        return { results: [], success: true, meta: { changes: 1 } };
    }

    const clone = m => { const o = new Map(); for (const [k, v] of m.entries()) o.set(k, { ...v }); return o; };
    const fetchImpl = async (_url, init) => {
        const body = JSON.parse(init.body);
        const snap = {
            players: clone(state.players),
            player_statistics: clone(state.player_statistics),
            player_wallets: clone(state.player_wallets),
            currency_ledger: clone(state.currency_ledger),
            ledgerByIdem: clone(state.ledgerByIdem),
            player_inventory: clone(state.player_inventory),
            player_loadout: clone(state.player_loadout),
            promo_codes: clone(state.promo_codes),
            promoByHash: clone(state.promoByHash),
            promo_redemptions: clone(state.promo_redemptions)
        };
        try {
            const stmts = Array.isArray(body.batch) ? body.batch : [{ sql: body.sql, params: body.params || [] }];
            const results = stmts.map(st => execStmt(snap, st.sql, st.params || []));
            Object.assign(state, snap);
            return new Response(JSON.stringify({ success: true, result: results }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        } catch (err) {
            return new Response(JSON.stringify({ success: false, errors: [{ code: 7500, message: err.message }] }), { status: 400, headers: { 'Content-Type': 'application/json' } });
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
    const economy = new EconomyRepository({ d1Client: client });
    const promo = new PromoRepository({
        d1Client: client,
        economyRepository: economy,
        pepper: 'test_promo_pepper_secret_9876543210',
        adminSecret: 'test_admin_secret_0123456789abcdef'
    });
    return { state, client, economy, promo };
}

test('Phase 8.1 A: Restored v1.9.1 OGG Vorbis audio assets (31 cues), magic bytes, and AudioSettings preserved', () => {
    assert.equal(CONSTANTS.GAME_VERSION, '2.4.0');
    assert.equal(AUDIO_ENGINE_ORIGIN, 'restored_v191_ogg');
    const keys = Object.keys(AUDIO_ASSET_MANIFEST);
    assert.equal(keys.length, 31, `Expected all 31 restored v1.9.1 OGG audio assets, got ${keys.length}`);
    for (const k of keys) {
        const buf = new Uint8Array(decodeBase64ToArrayBuffer(AUDIO_ASSET_MANIFEST[k]));
        // Every restored payload must start with OGG container magic bytes 'OggS'
        assert.deepEqual([...buf.subarray(0, 4)], [0x4f, 0x67, 0x67, 0x53], `Asset ${k} must be authentic OGG Vorbis`);
    }
    const am = new AudioManager();
    assert.equal(typeof am.setMasterVolume, 'function');
    assert.equal(typeof am.setMusicVolume, 'function');
    assert.equal(typeof am.setSfxVolume, 'function');
    assert.equal(typeof am.toggleMute, 'function');
    assert.equal(typeof am.playNewRecord, 'function');
    assert.ok(fs.existsSync(path.resolve('dist/bundle.v2.0.0-release.js')), 'v2.0.0 rollback artifact must stay preserved');
});

test('Phase 8.1 B & E: Data-driven attachment anchors cover all 9x10 pilot-jetpack combinations with zero chest overlap & centered Shop framing', () => {
    const chars = COSMETIC_CATALOG.filter(i => i.category === CosmeticCategory.CHARACTER);
    const jps = COSMETIC_CATALOG.filter(i => i.category === CosmeticCategory.JETPACK);
    assert.equal(chars.length, 9);
    assert.equal(jps.length, 10);

    const player = new Player();
    const poses = [PlayerState.RUNNING, PlayerState.THRUSTING, PlayerState.FALLING, PlayerState.DEAD_SLIDING];
    for (const ch of chars) {
        assert.ok(CHARACTER_ATTACHMENT_ANCHORS[ch.itemId], `Missing attachment anchor for ${ch.itemId}`);
        for (const jp of jps) {
            assert.ok(JETPACK_ATTACHMENT_OFFSETS[jp.itemId], `Missing jetpack offset for ${jp.itemId}`);
            for (const st of poses) {
                const att = CosmeticRenderer.resolveAttachmentTransform(ch.itemId, jp.itemId, {
                    state: st, isFiring: st === PlayerState.THRUSTING, runCycle: 1.1, visualLean: 0.04
                });
                const L = att.layout;
                // Nozzle === muzzle === flame origin across every combination
                assert.equal(L.nozzleLocalX, L.muzzleLocalX);
                assert.equal(L.nozzleLocalY, L.muzzleLocalY);
                assert.equal(L.nozzleLocalX, L.flameOriginLocalX);
                assert.equal(L.nozzleLocalY, L.flameOriginLocalY);
                // Jetpack chassis stays strictly behind character torso center (no chest overlap)
                assert.ok(att.bodyBox.x + att.bodyBox.w <= att.anchor.torsoCenterX + 1.5,
                    `${ch.itemId}+${jp.itemId} jetpack overlaps torso center`);
                assert.ok(L.nozzleLocalX < att.anchor.torsoCenterX, `${ch.itemId}+${jp.itemId} nozzle must stay behind character`);

                // Player.getWeaponTransform(loadout) aligns identically
                player.state = st;
                player.isFiring = st === PlayerState.THRUSTING;
                const wt = player.getWeaponTransform({ character_skin: ch.itemId, jetpack_skin: jp.itemId });
                assert.equal(wt.nozzleX, wt.muzzleX);
                assert.equal(wt.nozzleY, wt.muzzleY);
            }
        }
    }

    // Mythic Legacy Archive catalog + valid WebP legacy atlas
    assert.equal(LEGACY_ATLAS_META.origin, 'restored_v191_legacy_mythic');
    const legacyRaw = Buffer.from(LEGACY_ATLAS_DATA_URI.split(',', 2)[1], 'base64');
    assert.equal(legacyRaw.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(legacyRaw.subarray(8, 12).toString('ascii'), 'WEBP');
    const legacyItems = COSMETIC_CATALOG.filter(i => i.isLegacy);
    assert.equal(legacyItems.length, 6);
    for (const item of legacyItems) {
        assert.equal(item.rarity, CosmeticRarity.MYTHIC);
        assert.ok(item.price >= 5000 && item.price <= 12000);
    }
    assert.ok(SHOP_CATEGORIES.some(c => c.id === 'legacy'), 'Shop must include LEGACY category tab');

    // Category-specific Shop card preview framing keeps every jetpack centered inside card art box
    const cardRect = { x: 10, y: 10, w: 159, h: 96 };
    for (const jp of jps) {
        const f = ShopScreen.getCardArtFraming(jp, cardRect);
        assert.ok(f.scale > 0.5 && f.scale < 2.2, `Jetpack ${jp.itemId} framing scale out of bounds: ${f.scale}`);
        assert.ok(Math.abs(f.visualCenterY - (cardRect.y + cardRect.h * 0.5)) < 1, `Jetpack ${jp.itemId} must be vertically centered`);
    }
    // Non-overlapping Desktop & Portrait Shop layouts with promoBtn and 10 tabs (incl. LEGACY + VEHICLES)
    for (const isRtl of [false, true]) {
        for (const isPortrait of [false, true]) {
            const layout = ShopScreen.getLayout(isRtl, isPortrait, 6, 0);
            assert.ok(layout.promoBtn, 'Shop layout must include promoBtn');
            assert.equal(layout.categoryTabs.length, 10);
            const headerControls = isPortrait
                ? [layout.backBtn, layout.walletPill]
                : [layout.backBtn, layout.resetBtn, layout.promoBtn, layout.walletPill];
            for (let i = 0; i < headerControls.length; i++) {
                for (let j = i + 1; j < headerControls.length; j++) {
                    const a = headerControls[i], b = headerControls[j];
                    const overlap = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
                    assert.equal(overlap, false, `Shop header overlap rtl=${isRtl} portrait=${isPortrait}`);
                }
            }
        }
    }
});

test('Phase 8.1 C: Promo code security, 15,000-coin Friends Launch Reward, duplicate/concurrent/limit enforcement & Mythic purchase', async () => {
    const { state, economy, promo } = createPromoEconomyD1Mock();

    // 1. Normalization & high-entropy generation
    assert.equal(normalizePromoCode('  jr-ab12-cd34  '), 'JRAB12CD34');
    assert.equal(normalizePromoCode('bad!'), null);
    const genCode = generateSecurePromoCode('JR');
    assert.match(genCode, /^JR-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    // 2. Admin auth fails closed if secret wrong or missing
    assert.equal(promo.verifyAdminAuth('wrong-secret').ok, false);
    const unconfiguredPromo = new PromoRepository({ d1Client: null, pepper: null, adminSecret: null });
    assert.equal(unconfiguredPromo.verifyAdminAuth('anything').status, 503);

    // 3. Provision 15,000-coin Jet Rush Friends Launch Reward (stores ONLY HMAC hash!)
    const created = await promo.createPromoCode({
        campaignName: 'Jet Rush Friends Launch Reward',
        rewardType: 'CURRENCY',
        rewardAmount: 15000,
        maxRedemptions: 3,
        isActive: true
    });
    assert.equal(created.success, true);
    assert.equal(created.status, 201);
    const launchCode = created.plaintextCodeOneTime;
    assert.ok(launchCode && launchCode.startsWith('JR-'));
    const storedRow = state.promo_codes.get(created.promo.promoId);
    assert.notEqual(storedRow.code_hash, launchCode);
    assert.equal(storedRow.code_hash, await hashPromoCode(normalizePromoCode(launchCode), 'test_promo_pepper_secret_9876543210'));

    // 4. Player A redeems 15,000 coins + retries + 8x concurrent race -> EXACTLY 15,000 granted!
    const pA = 'p_promo_qa_player_a001';
    const [r1, ...races] = await Promise.all([
        promo.redeemPromoCode({ playerId: pA, rawCode: launchCode.toLowerCase() }),
        promo.redeemPromoCode({ playerId: pA, rawCode: launchCode }),
        promo.redeemPromoCode({ playerId: pA, rawCode: launchCode }),
        promo.redeemPromoCode({ playerId: pA, rawCode: launchCode }),
        promo.redeemPromoCode({ playerId: pA, rawCode: launchCode })
    ]);
    const allA = [r1, ...races];
    assert.equal(allA.filter(x => x.success && x.status === 200).length, 1);
    assert.equal(allA.filter(x => !x.success && x.status === 409 && x.code === 'PROMO_ALREADY_REDEEMED').length, 4);

    // Explicit repeat after completion -> 409
    const repeatA = await promo.redeemPromoCode({ playerId: pA, rawCode: launchCode });
    assert.equal(repeatA.status, 409);
    assert.equal(repeatA.code, 'PROMO_ALREADY_REDEEMED');

    const wA = await economy.getWallet(pA);
    assert.equal(wA.wallet.balance, 15000);
    // Wallet-to-ledger mathematical parity
    const ledgerSumA = [...state.currency_ledger.values()].filter(l => l.player_id === pA).reduce((s, l) => s + l.amount, 0);
    assert.equal(wA.wallet.balance, ledgerSumA);

    // 5. Player A uses the 15,000 promo coins to purchase Mythic Legacy Pilot (10,000) -> 5,000 remaining!
    const buyMythic = await economy.purchaseItem({ playerId: pA, itemId: 'char_legacy_pilot', idempotencyKey: 'buy_mythic_1' });
    assert.equal(buyMythic.success, true);
    assert.equal(buyMythic.wallet.balance, 5000);
    const ledgerSumAAfter = [...state.currency_ledger.values()].filter(l => l.player_id === pA).reduce((s, l) => s + l.amount, 0);
    assert.equal(buyMythic.wallet.balance, ledgerSumAAfter);

    // 6. Player B & Player C redeem the SAME launch code (reusable across different eligible players!)
    const rB = await promo.redeemPromoCode({ playerId: 'p_promo_qa_player_b002', rawCode: launchCode });
    const rC = await promo.redeemPromoCode({ playerId: 'p_promo_qa_player_c003', rawCode: launchCode });
    assert.equal(rB.status, 200);
    assert.equal(rB.wallet.balance, 15000);
    assert.equal(rC.status, 200);
    assert.equal(rC.wallet.balance, 15000);

    // 7. Player D exceeds max_redemptions=3 -> 410 PROMO_LIMIT_REACHED
    const rD = await promo.redeemPromoCode({ playerId: 'p_promo_qa_player_d004', rawCode: launchCode });
    assert.equal(rD.status, 410);
    assert.equal(rD.code, 'PROMO_LIMIT_REACHED');

    // 8. Error status codes: 400 invalid format, 404 unknown code, 410 expired campaign
    assert.equal((await promo.redeemPromoCode({ playerId: pA, rawCode: 'xx' })).status, 400);
    assert.equal((await promo.redeemPromoCode({ playerId: pA, rawCode: 'JR-ZZZZ-ZZZZ-ZZZZ' })).status, 404);
    const exp = await promo.createPromoCode({
        campaignName: 'Expired Promo',
        rewardAmount: 500,
        expiresAt: '2020-01-01T00:00:00.000Z'
    });
    assert.equal((await promo.redeemPromoCode({ playerId: 'p_promo_qa_player_e005', rawCode: exp.plaintextCodeOneTime })).status, 410);

    // 9. Worker HTTP auth & fail-closed checks + zero secret leakage in bundle.js
    const unauthRedeem = await handleRequest(new Request('https://jet-rush.alifaniani-w4asp.arvanedge.ir/api/promo/redeem', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'JR-TEST-1234' })
    }), '');
    assert.equal(unauthRedeem.status, 401);

    const pTok = await signPlayerToken('p_abcdef0123456789');
    const badFmt = await handleRequest(new Request('https://jet-rush.alifaniani-w4asp.arvanedge.ir/api/promo/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Player-Token': pTok },
        body: JSON.stringify({ code: '!' })
    }), '');
    assert.equal(badFmt.status, 400);

    const bundleTxt = fs.readFileSync(path.resolve('bundle.js'), 'utf8');
    const clientMatch = bundleTxt.match(/(?:const INLINED_CLIENT_JS\s*=\s*|function getInlinedClientJs\(\)\s*\{\r?\nreturn )`([\s\S]*?)`;(?:\r?\n\})?\s*\naddEventListener/);
    assert.ok(clientMatch, 'bundle.js must contain lazy inlined client JS payload');
    const rawInlined = vm.runInNewContext('`' + clientMatch[1] + '`');
    const unwrappedClient = rawInlined.startsWith('~GZB91:')
        ? gunzipSync(Buffer.from(decodeBase91(rawInlined.slice(7)))).toString('utf8')
        : rawInlined;
    assert.equal(unwrappedClient.includes('PROMO_ADMIN_SECRET'), false);
    assert.equal(unwrappedClient.includes('PROMO_CODE_PEPPER'), false);
    assert.ok(Buffer.byteLength(bundleTxt, 'utf8') < 1350 * 1024, 'bundle.js must stay < 1350 KB');
});

test('Phase 8.1 D: Zero optimistic coin mutation, crash-safe pre-flight pending queue, flushPendingRuns wallet sync & long-run simulation', async () => {
    const prevStorage = globalThis.localStorage;
    const prevFetch = globalThis.fetch;
    const store = new Map();
    globalThis.localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear()
    };

    try {
        Storage.markOnboardingCompleted();
        Storage.setPlayerIdentity({ playerId: 'p_d1_qa_1234567890', playerToken: 'tok-d1' });
        Storage.setAuthoritativeCoins(127);

        let sawPendingDuringFetch = false;
        globalThis.fetch = async (url) => {
            if (String(url).includes('/api/verify-run')) {
                // Verify run was durably queued BEFORE fetch returned (crash-safe against reload mid-flight!)
                sawPendingDuringFetch = Storage.getPendingRuns().length === 1;
                return { ok: false, status: 503, text: async () => JSON.stringify({ success: false, error: { code: 'PERSISTENCE_UNAVAILABLE' } }) };
            }
            return { ok: true, status: 200, json: async () => ({ success: true, leaderboard: [] }) };
        };

        const gs = new GameSession(new Proxy({}, { get: () => () => {} }), new ParticleSystem(16));
        gs.activeRunToken = 'tok.run.d1';
        gs.activeRunId = 'r_crashsafe_001';
        gs.distanceMeters = 900;
        gs.coinsCollected = 55;
        await gs.verifyRunOnEdge();

        assert.equal(sawPendingDuringFetch, true, 'Run must be queued before network request completes');
        assert.equal(gs.walletBalance, 127, 'Wallet must NEVER be optimistically mutated before D1 commit');
        assert.equal(Storage.getTotalCoins(), 127);

        // Now Edge recovers and flushPendingRuns() commits & immediately syncs authoritative wallet + best!
        globalThis.fetch = async (url) => {
            if (String(url).includes('/api/verify-run')) {
                return {
                    ok: true,
                    status: 200,
                    text: async () => JSON.stringify({
                        success: true, verified: true, distance: 900, coins: 55, rank: 1,
                        wallet: { playerId: 'p_d1_qa_1234567890', balance: 182, lifetimeEarned: 292, lifetimeSpent: 110 }
                    })
                };
            }
            return { ok: true, status: 200, json: async () => ({ success: true, leaderboard: [] }) };
        };
        const flushed = await gs.flushPendingRuns();
        assert.equal(flushed.flushed, 1);
        assert.equal(gs.walletBalance, 182, 'flushPendingRuns must immediately update walletBalance');
        assert.equal(Storage.getTotalCoins(), 182);
        assert.equal(gs.bestDistance, 900);

        // Long-run replay simulation executes well within Edge CPU budget
        const toggles = [];
        for (let t = 12; t < 3600; t += 28) toggles.push(t);
        const sim = simulateRun({
            seed: 424242,
            difficulty: 'cadet',
            replay: { version: 1, tickRate: 60, totalTicks: 3600, initialThrust: true, toggles }
        });
        assert.ok(sim.ticksSimulated > 0 && sim.simulationMs < 35, `Expected fast long-run sim, got ${sim.simulationMs}ms`);
        assert.equal(RULESET_VERSION, '2.3.0-r1');
    } finally {
        globalThis.localStorage = prevStorage;
        globalThis.fetch = prevFetch;
    }
});

