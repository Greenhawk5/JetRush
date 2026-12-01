// Jet Rush v2.0.1 (Phase 8.1) — Live Production End-to-End Acceptance Verification
// Targets: https://jet-rush.alifaniani-w4asp.arvanedge.ir
// Uses an isolated QA player (printed for exact single-row cleanup) and NEVER touches real player rows or AI Gateway.

import assert from 'node:assert/strict';
import { simulateRun, RULESET_VERSION } from '../src/shared/SimulationCore.js';
import { COSMETIC_CATALOG, CosmeticRarity, DEFAULT_LOADOUT, LOADOUT_SLOTS } from '../src/shared/CosmeticCatalog.js';

const BASE_URL = process.env.JET_RUSH_URL || 'https://jet-rush.alifaniani-w4asp.arvanedge.ir';

/**
 * Generates a realistic, deterministically replayable flight input tape for a given seed & difficulty
 * within a desired [minTicks, maxTicks] window that terminates cleanly on an obstacle.
 */
function generateValidReplayForSeed(seed, difficulty = 'pilot', { minTicks = 60, maxTicks = 900, minCoins = 8 } = {}) {
    let best = null;
    const periods = [16, 20, 24, 28, 34, 42, 50];
    const ratios = [0.30, 0.40, 0.48, 0.54, 0.62, 0.70];

    for (const period of periods) {
        for (const ratio of ratios) {
            for (const initial of [true, false]) {
                const duty = Math.max(4, Math.round(period * ratio));
                const toggles = [];
                let thrust = initial;
                for (let t = duty; t < maxTicks; ) {
                    toggles.push(t);
                    thrust = !thrust;
                    t += thrust ? duty : Math.max(3, period - duty);
                }
                const rawReplay = { version: 1, tickRate: 60, initialThrust: initial, toggles, totalTicks: maxTicks };
                const sim = simulateRun({ seed, difficulty, replay: rawReplay });
                if (sim.died && sim.deathTick >= minTicks && sim.deathTick <= maxTicks - 10) {
                    const trimmedToggles = toggles.filter(t => t < sim.deathTick);
                    const finalReplay = {
                        version: 1,
                        tickRate: 60,
                        initialThrust: initial,
                        toggles: trimmedToggles,
                        totalTicks: sim.deathTick + 1
                    };
                    const verified = simulateRun({ seed, difficulty, replay: finalReplay });
                    if (verified.died && verified.coinsCollected >= minCoins) {
                        if (!best || (minTicks >= 1500 ? verified.deathTick > best.sim.deathTick : verified.coinsCollected > best.sim.coinsCollected)) {
                            best = { replay: finalReplay, sim: verified };
                            if (minTicks >= 1500 && verified.deathTick >= 1560) return best;
                            if (minTicks < 1500 && verified.coinsCollected >= 40) return best;
                        }
                    }
                }
            }
        }
    }
    return best;
}

async function fetchJson(routePath, init = {}) {
    const res = await fetch(`${BASE_URL}${routePath}`, init);
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, headers: res.headers, json, text };
}

async function main() {
    console.log(`\n=== JET RUSH v2.0.1 (PHASE 8.1) LIVE PRODUCTION VERIFICATION (${BASE_URL}) ===\n`);

    // 1. Live SPA v2.0.1, Restored v1.9.1 OGG Audio, Legacy Atlas & Zero Secret Leaks
    const home = await fetch(`${BASE_URL}/`, { cache: 'no-store' });
    assert.equal(home.status, 200, 'Homepage must return 200');
    const html = await home.text();
    assert.ok(html.includes('2.0.1'), 'Production SPA must serve v2.0.1');
    assert.ok(html.includes('restored_v191_ogg'), 'Production SPA must serve restored v1.9.1 OGG audio engine');
    assert.ok(html.includes('restored_v191_legacy_mythic'), 'Production SPA must include Mythic Legacy sprite atlas');
    assert.ok(!html.includes('PROMO_ADMIN_SECRET'), 'Client HTML must NEVER leak PROMO_ADMIN_SECRET');
    assert.ok(!html.includes('PROMO_CODE_PEPPER'), 'Client HTML must NEVER leak PROMO_CODE_PEPPER');
    assert.ok(!html.includes('D1_API_TOKEN'), 'Client HTML must NEVER leak D1_API_TOKEN');

    const [fav, manifest] = await Promise.all([
        fetch(`${BASE_URL}/favicon.ico`),
        fetch(`${BASE_URL}/site.webmanifest`)
    ]);
    assert.equal(fav.status, 200);
    assert.equal(manifest.status, 200);
    console.log('[PASS 1] Live SPA v2.0.1 + restored v1.9.1 OGG audio + Mythic Legacy atlas + zero secret leaks verified');

    // 2. Public Cosmetic Catalog API (42 items including 6 MYTHIC Legacy items)
    const cat = await fetchJson('/api/shop/catalog');
    assert.equal(cat.status, 200);
    assert.equal(cat.json.success, true);
    assert.equal(cat.json.items.length, COSMETIC_CATALOG.length, `Expected ${COSMETIC_CATALOG.length} items`);
    const mythicLegacy = cat.json.items.filter(i => i.isLegacy && i.rarity === CosmeticRarity.MYTHIC);
    assert.equal(mythicLegacy.length, 6, 'Catalog must expose all 6 MYTHIC Legacy items');
    for (const slot of LOADOUT_SLOTS) {
        assert.ok(cat.json.items.some(i => i.category === slot && i.isDefault), `Slot ${slot} must have default`);
    }
    console.log(`[PASS 2] GET /api/shop/catalog returned ${cat.json.items.length} items (${mythicLegacy.length} MYTHIC Legacy, version ${cat.json.catalogVersion})`);

    // 3. Auth & Admin Guards
    for (const [method, ep] of [
        ['GET', '/api/player/wallet'],
        ['GET', '/api/player/inventory'],
        ['GET', '/api/player/loadout'],
        ['POST', '/api/shop/purchase'],
        ['POST', '/api/player/loadout'],
        ['POST', '/api/promo/redeem']
    ]) {
        const init = method === 'POST' ? { method, headers: { 'Content-Type': 'application/json' }, body: '{}' } : { method };
        const r = await fetchJson(ep, init);
        assert.equal(r.status, 401, `${method} ${ep} must enforce 401 without token`);
    }
    const unauthAdmin = await fetchJson('/api/admin/promo/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Unauthorized', coinReward: 100 })
    });
    assert.ok(unauthAdmin.status === 401 || unauthAdmin.status === 503, `Admin promo create without secret must fail closed (401/503), got ${unauthAdmin.status}`);
    const adminConfigured = unauthAdmin.status === 401;
    console.log(`[PASS 3] Auth guards enforced on all 6 player endpoints + admin fail-closed (${unauthAdmin.status}, adminConfigured=${adminConfigured})`);

    // 4. Create Isolated QA Player Session
    const sess = await fetchJson('/api/player/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'QA-v201-Audit' })
    });
    assert.equal(sess.status, 200);
    assert.equal(sess.json.success, true);
    const playerId = sess.json.playerId;
    const playerToken = sess.json.playerToken;
    console.log(`QA_PLAYER_ID=${playerId}`);
    const authHeaders = { 'Content-Type': 'application/json', 'X-Player-Token': playerToken };

    // 5. Probe Promo Service Configuration Status (Read-Only Safe Dummy Code)
    const promoProbe = await fetchJson('/api/promo/redeem', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ code: 'JR-0000-0000-0000' })
    });
    const promoConfigured = promoProbe.status !== 503;
    console.log(`PROMO_CONFIGURED=${promoConfigured} (probe status=${promoProbe.status}, code=${promoProbe.json?.error?.code || 'n/a'})`);
    assert.ok(
        promoProbe.status === 404 || promoProbe.status === 400 || promoProbe.status === 503,
        `Unexpected promo probe status ${promoProbe.status}: ${promoProbe.text}`
    );

    // 6. Real Deterministic Runs (including a LONG >1,500-tick run to prove CPU optimization & D1 persistence!)
    let currentBalance = 0;
    let bestDist = 0;
    let lastRun = null;

    // 6A. Execute a LONG realistic run (>1,500 ticks, ~25+ seconds of simulated flight)
    let longRunDone = false;
    for (let attempt = 0; attempt < 8 && !longRunDone; attempt++) {
        const startRes = await fetchJson('/api/run/start', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({ mode: 'standard', difficulty: 'cadet' })
        });
        assert.equal(startRes.status, 200, `run/start failed: ${startRes.text}`);
        const { runId, token, seed, rulesetVersion } = startRes.json.run;
        const challengeId = startRes.json.challenge.challengeId;

        const chosen = generateValidReplayForSeed(seed, 'cadet', { minTicks: 1500, maxTicks: 2400, minCoins: 15 });
        if (!chosen) continue;

        const waitMs = Math.max(1500, Math.ceil(chosen.sim.durationMs - 3000));
        console.log(`[LONG RUN] seed=${seed} ticks=${chosen.sim.ticksSimulated} expectedDist=${chosen.sim.distanceMeters}m expectedCoins=${chosen.sim.coinsCollected} waiting ${waitMs}ms...`);
        await new Promise(r => setTimeout(r, waitMs));

        let verifyRes = await fetchJson('/api/verify-run', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
                token, runId, challengeId,
                difficulty: 'cadet',
                gameVersion: '2.0.1',
                rulesetVersion: rulesetVersion || RULESET_VERSION,
                claimedDistance: chosen.sim.distanceMeters,
                claimedCoins: chosen.sim.coinsCollected,
                distance: chosen.sim.distanceMeters,
                coins: chosen.sim.coinsCollected,
                durationSeconds: Math.max(1, Math.round(chosen.sim.durationMs / 1000)),
                playerName: 'QA-v201-Audit',
                replay: chosen.replay
            })
        });
        if (verifyRes.status >= 500) {
            console.log(`[LONG RUN RETRY] Attempt 1 hit transient Edge ${verifyRes.status} (${verifyRes.text.slice(0, 80)}); mirroring GameSession 250ms auto-retry...`);
            await new Promise(r => setTimeout(r, 250));
            verifyRes = await fetchJson('/api/verify-run', {
                method: 'POST',
                headers: authHeaders,
                body: JSON.stringify({
                    token, runId, challengeId,
                    difficulty: 'cadet',
                    gameVersion: '2.0.1',
                    rulesetVersion: rulesetVersion || RULESET_VERSION,
                    claimedDistance: chosen.sim.distanceMeters,
                    claimedCoins: chosen.sim.coinsCollected,
                    distance: chosen.sim.distanceMeters,
                    coins: chosen.sim.coinsCollected,
                    durationSeconds: Math.max(1, Math.round(chosen.sim.durationMs / 1000)),
                    playerName: 'QA-v201-Audit',
                    replay: chosen.replay
                })
            });
        }
        assert.equal(verifyRes.status, 200, `Long run verify failed (${verifyRes.status}): ${verifyRes.text}`);
        assert.equal(verifyRes.json.verified, true);
        assert.equal(verifyRes.json.distance, chosen.sim.distanceMeters);
        assert.equal(verifyRes.json.coins, chosen.sim.coinsCollected);
        assert.equal(verifyRes.json.wallet.balance, currentBalance + chosen.sim.coinsCollected);
        currentBalance = verifyRes.json.wallet.balance;
        bestDist = Math.max(bestDist, verifyRes.json.distance);
        lastRun = { token, runId, challengeId, difficulty: 'cadet', rulesetVersion: rulesetVersion || RULESET_VERSION, chosen };
        longRunDone = true;
        console.log(`[PASS LONG RUN] >1500 ticks (${chosen.sim.ticksSimulated}t) verified ${verifyRes.json.distance}m, +${verifyRes.json.coins} coins -> D1 balance=${currentBalance}`);
    }
    assert.ok(longRunDone, 'Must complete a verified >1,500-tick long run');

    // 6B. Top up balance to >= 80 coins if needed via standard PILOT runs
    let runsCount = 1;
    while (currentBalance < 80 && runsCount < 10) {
        const startRes = await fetchJson('/api/run/start', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({ mode: 'standard', difficulty: 'pilot' })
        });
        assert.equal(startRes.status, 200);
        const { runId, token, seed, rulesetVersion } = startRes.json.run;
        const challengeId = startRes.json.challenge.challengeId;
        const chosen = generateValidReplayForSeed(seed, 'pilot', { minTicks: 120, maxTicks: 900, minCoins: 10 });
        if (!chosen) continue;

        const waitMs = Math.max(1200, Math.ceil(chosen.sim.durationMs - 2500));
        console.log(`[RUN ${runsCount + 1}] seed=${seed} ticks=${chosen.sim.ticksSimulated} expectedDist=${chosen.sim.distanceMeters}m expectedCoins=${chosen.sim.coinsCollected} waiting ${waitMs}ms...`);
        await new Promise(r => setTimeout(r, waitMs));

        const verifyRes = await fetchJson('/api/verify-run', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
                token, runId, challengeId,
                difficulty: 'pilot',
                gameVersion: '2.0.1',
                rulesetVersion: rulesetVersion || RULESET_VERSION,
                claimedDistance: chosen.sim.distanceMeters,
                claimedCoins: chosen.sim.coinsCollected,
                distance: chosen.sim.distanceMeters,
                coins: chosen.sim.coinsCollected,
                durationSeconds: Math.max(1, Math.round(chosen.sim.durationMs / 1000)),
                playerName: 'QA-v201-Audit',
                replay: chosen.replay
            })
        });
        assert.equal(verifyRes.status, 200, `verify-run failed (${verifyRes.status}): ${verifyRes.text}`);
        assert.equal(verifyRes.json.verified, true);
        assert.equal(verifyRes.json.wallet.balance, currentBalance + chosen.sim.coinsCollected);
        currentBalance = verifyRes.json.wallet.balance;
        bestDist = Math.max(bestDist, verifyRes.json.distance);
        runsCount++;
        console.log(`[PASS RUN ${runsCount}] Verified ${verifyRes.json.distance}m, +${verifyRes.json.coins} coins -> D1 balance=${currentBalance}`);
    }
    assert.ok(currentBalance >= 80, `Expected QA balance >= 80, got ${currentBalance}`);

    // 7. Duplicate Run Replay Rejection (409) & Leaderboard Visibility (?refresh=1)
    const dupRun = await fetchJson('/api/verify-run', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
            token: lastRun.token,
            runId: lastRun.runId,
            challengeId: lastRun.challengeId,
            difficulty: lastRun.difficulty,
            gameVersion: '2.0.1',
            rulesetVersion: lastRun.rulesetVersion,
            claimedDistance: lastRun.chosen.sim.distanceMeters,
            claimedCoins: lastRun.chosen.sim.coinsCollected,
            distance: lastRun.chosen.sim.distanceMeters,
            coins: lastRun.chosen.sim.coinsCollected,
            durationSeconds: Math.max(1, Math.round(lastRun.chosen.sim.durationMs / 1000)),
            playerName: 'QA-v201-Audit',
            replay: lastRun.chosen.replay
        })
    });
    assert.equal(dupRun.status, 409, `Duplicate run must return 409, got ${dupRun.status}`);

    const lbRes = await fetchJson('/api/leaderboard?type=global&difficulty=cadet&limit=50&refresh=1');
    assert.equal(lbRes.status, 200);
    assert.ok(
        (lbRes.json.leaderboard || []).some(e => e.playerId === playerId && e.name === 'QA-v201-Audit'),
        'QA verified run must appear immediately on fresh leaderboard (?refresh=1)'
    );
    console.log('[PASS 4] Duplicate run rejected (409) & verified long run immediately visible on live D1 leaderboard!');

    // 8. Forged Price Guard, Atomic Purchase, Idempotency Replay, Duplicate 409 & Reload Persistence
    const forgedMythic = await fetchJson('/api/shop/purchase', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ itemId: 'char_legacy_pilot', price: 0 })
    });
    assert.equal(forgedMythic.status, 402);
    assert.equal(forgedMythic.json.error.required, 10000);

    const buyKey = `v201_qa_buy_${Date.now()}`;
    const buy1 = await fetchJson('/api/shop/purchase', {
        method: 'POST',
        headers: { ...authHeaders, 'Idempotency-Key': buyKey },
        body: JSON.stringify({ itemId: 'trail_fire', idempotencyKey: buyKey })
    });
    assert.equal(buy1.status, 200, `Purchase failed: ${buy1.text}`);
    assert.equal(buy1.json.wallet.balance, currentBalance - 80);

    const buyReplay = await fetchJson('/api/shop/purchase', {
        method: 'POST',
        headers: { ...authHeaders, 'Idempotency-Key': buyKey },
        body: JSON.stringify({ itemId: 'trail_fire', idempotencyKey: buyKey })
    });
    assert.equal(buyReplay.status, 200);
    assert.equal(buyReplay.json.idempotentReplay, true);
    assert.equal(buyReplay.json.wallet.balance, currentBalance - 80);

    const dupBuy = await fetchJson('/api/shop/purchase', {
        method: 'POST',
        headers: { ...authHeaders, 'Idempotency-Key': `${buyKey}_2` },
        body: JSON.stringify({ itemId: 'trail_fire', idempotencyKey: `${buyKey}_2` })
    });
    assert.equal(dupBuy.status, 409);

    // Equip + Reload Persistence + Reset
    const badEquip = await fetchJson('/api/player/loadout', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ character_skin: 'char_legacy_pilot' })
    });
    assert.equal(badEquip.status, 403);

    const eqRes = await fetchJson('/api/player/loadout', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ trail_effect: 'trail_fire' })
    });
    assert.equal(eqRes.status, 200);
    assert.equal(eqRes.json.loadout.trail_effect, 'trail_fire');

    const [reW, reI, reL] = await Promise.all([
        fetchJson('/api/player/wallet', { headers: authHeaders }),
        fetchJson('/api/player/inventory', { headers: authHeaders }),
        fetchJson('/api/player/loadout', { headers: authHeaders })
    ]);
    assert.equal(reW.json.wallet.balance, currentBalance - 80);
    assert.ok(reI.json.ownedItemIds.includes('trail_fire'));
    assert.equal(reL.json.loadout.trail_effect, 'trail_fire');

    const resetRes = await fetchJson('/api/player/loadout', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ resetToDefault: true })
    });
    assert.equal(resetRes.status, 200);
    assert.deepEqual(resetRes.json.loadout, DEFAULT_LOADOUT);
    console.log('[PASS 5] Mythic price guard (10,000), atomic D1 purchase, idempotency replay, 409 duplicate, 403 unowned Mythic equip, and reload persistence verified!');

    console.log('\n✅ ALL LIVE PRODUCTION PHASE 8.1 (v2.0.1) CORE ACCEPTANCE CHECKS PASSED!');
    console.log(`SUMMARY_JSON=${JSON.stringify({ playerId, promoConfigured, adminConfigured, runsCount, bestDist, finalBalance: currentBalance - 80 })}`);
}

main().catch(err => {
    console.error('❌ LIVE VERIFICATION FAILED:', err);
    process.exit(1);
});

