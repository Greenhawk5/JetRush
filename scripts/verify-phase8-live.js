// Jet Rush v2.0.0 REBORN — Live Production End-to-End Acceptance Verification
// Targets: https://jet-rush.alifaniani-w4asp.arvanedge.ir
// Uses an isolated QA player (printed for exact single-row cleanup) and NEVER touches real player rows or AI Gateway.

import assert from 'node:assert/strict';
import { simulateRun, RULESET_VERSION } from '../src/shared/SimulationCore.js';
import { COSMETIC_CATALOG, DEFAULT_LOADOUT, LOADOUT_SLOTS } from '../src/shared/CosmeticCatalog.js';

const BASE_URL = process.env.JET_RUSH_URL || 'https://jet-rush.alifaniani-w4asp.arvanedge.ir';

/**
 * Generates a realistic, deterministically replayable flight input tape for a given seed & difficulty
 * that flies smoothly through coins and terminates cleanly on an obstacle.
 */
function generateValidReplayForSeed(seed, difficulty = 'pilot') {
    let best = null;
    const patterns = [];
    for (const period of [16, 20, 24, 28, 34, 42]) {
        for (const ratio of [0.32, 0.44, 0.52, 0.62, 0.72]) {
            for (const initial of [true, false]) {
                patterns.push({
                    initial,
                    period,
                    duty: Math.max(4, Math.round(period * ratio)),
                    maxTicks: 860
                });
            }
        }
    }

    for (const pat of patterns) {
        const toggles = [];
        let thrust = pat.initial;
        for (let t = pat.duty; t < pat.maxTicks; ) {
            toggles.push(t);
            thrust = !thrust;
            t += thrust ? pat.duty : Math.max(3, pat.period - pat.duty);
        }
        const rawReplay = { version: 1, tickRate: 60, initialThrust: pat.initial, toggles, totalTicks: pat.maxTicks };
        const sim = simulateRun({ seed, difficulty, replay: rawReplay });
        if (sim.died && sim.deathTick >= 60 && sim.deathTick <= 840) {
            const trimmedToggles = toggles.filter(t => t < sim.deathTick);
            const finalReplay = {
                version: 1,
                tickRate: 60,
                initialThrust: pat.initial,
                toggles: trimmedToggles,
                totalTicks: sim.deathTick + 1
            };
            const verified = simulateRun({ seed, difficulty, replay: finalReplay });
            if (verified.died && verified.coinsCollected > 0 && (!best || verified.coinsCollected > best.sim.coinsCollected)) {
                best = { replay: finalReplay, sim: verified };
                if (verified.coinsCollected >= 45) break;
            }
        }
    }
    return best;
}

async function fetchJson(path, init = {}) {
    const res = await fetch(`${BASE_URL}${path}`, init);
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, headers: res.headers, json, text };
}

async function main() {
    console.log(`\n=== JET RUSH v2.0.0 LIVE PRODUCTION VERIFICATION (${BASE_URL}) ===\n`);

    // 1. SPA + Static Brand Assets
    const home = await fetch(`${BASE_URL}/`);
    assert.equal(home.status, 200, 'Homepage must return 200');
    const html = await home.text();
    assert.ok(html.includes('2.0.0'), 'Production SPA must serve v2.0.0');
    assert.ok(html.includes('original_v200_reborn'), 'Production SPA must serve original v2.0.0 visual atlas');
    assert.ok(html.includes('original_v200_synth'), 'Production SPA must serve original v2.0.0 audio engine');

    const [fav, manifest] = await Promise.all([
        fetch(`${BASE_URL}/favicon.ico`),
        fetch(`${BASE_URL}/site.webmanifest`)
    ]);
    assert.equal(fav.status, 200, '/favicon.ico must return 200');
    assert.equal(manifest.status, 200, '/site.webmanifest must return 200');
    console.log('[PASS 1] Live SPA v2.0.0 + original asset/audio origins + favicons/manifest verified');

    // 2. Public Cosmetic Catalog API
    const cat = await fetchJson('/api/shop/catalog');
    assert.equal(cat.status, 200);
    assert.equal(cat.json.success, true);
    assert.equal(cat.json.items.length, COSMETIC_CATALOG.length);
    for (const slot of LOADOUT_SLOTS) {
        assert.ok(cat.json.items.some(i => i.category === slot && i.isDefault), `Slot ${slot} must have default`);
    }
    console.log(`[PASS 2] GET /api/shop/catalog returned ${cat.json.items.length} canonical items (version ${cat.json.catalogVersion})`);

    // 3. Unauthenticated Auth Guards
    for (const [method, ep] of [
        ['GET', '/api/player/wallet'],
        ['GET', '/api/player/inventory'],
        ['GET', '/api/player/loadout'],
        ['POST', '/api/shop/purchase'],
        ['POST', '/api/player/loadout']
    ]) {
        const init = method === 'POST' ? { method, headers: { 'Content-Type': 'application/json' }, body: '{}' } : { method };
        const r = await fetchJson(ep, init);
        assert.equal(r.status, 401, `${method} ${ep} must enforce 401 without token`);
    }
    console.log('[PASS 3] All 5 authenticated economy & loadout routes reject missing auth with 401');

    // 4. Create Isolated QA Player Session
    const sess = await fetchJson('/api/player/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'QA-v200-Audit' })
    });
    assert.equal(sess.status, 200);
    assert.equal(sess.json.success, true);
    const playerId = sess.json.playerId;
    const playerToken = sess.json.playerToken;
    assert.ok(playerId && playerToken);
    console.log(`QA_PLAYER_ID=${playerId}`);
    const authHeaders = { 'Content-Type': 'application/json', 'X-Player-Token': playerToken };

    // 5. Initial Wallet, Loadout, and Forged Price Attack Rejection
    const initWallet = await fetchJson('/api/player/wallet', { headers: authHeaders });
    assert.equal(initWallet.status, 200);
    assert.equal(initWallet.json.wallet.balance, 0);

    const initLoadout = await fetchJson('/api/player/loadout', { headers: authHeaders });
    assert.equal(initLoadout.status, 200);
    assert.deepEqual(initLoadout.json.loadout, DEFAULT_LOADOUT);

    const forged = await fetchJson('/api/shop/purchase', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ itemId: 'trail_fire', price: 0, balance: 999999 })
    });
    assert.equal(forged.status, 402);
    assert.equal(forged.json.error.code, 'INSUFFICIENT_FUNDS');
    assert.equal(forged.json.error.required, 80);
    console.log('[PASS 4] Fresh QA wallet=0, canonical default loadout, forged price=0 rejected (402, required=80)');

    // 6. Execute Real Deterministic Verified Runs to Earn >= 80 Coins in Live Cloudflare D1
    let currentBalance = 0;
    let totalRunsDone = 0;
    let lastRunId = null;

    while (currentBalance < 80 && totalRunsDone < 14) {
        const startRes = await fetchJson('/api/run/start', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({ mode: 'standard', difficulty: 'pilot' })
        });
        assert.equal(startRes.status, 200, `run/start failed: ${startRes.text}`);
        assert.equal(startRes.json.success, true);
        const { runId, token, seed, rulesetVersion } = startRes.json.run;
        const challengeId = startRes.json.challenge.challengeId;

        const chosen = generateValidReplayForSeed(seed, 'pilot');
        if (!chosen || chosen.sim.coinsCollected < 8) {
            console.log(`[SKIP] seed=${seed} yielded <8 coins <= 1100 ticks; requesting fresh seed...`);
            continue;
        }

        // Respect server minimum elapsed wall-clock plausibility (CLOCK_TOLERANCE_MS = 5000)
        const waitMs = Math.max(1200, Math.ceil(chosen.sim.durationMs - 2000));
        console.log(`[RUN ${totalRunsDone + 1}] seed=${seed} expectedDist=${chosen.sim.distanceMeters}m expectedCoins=${chosen.sim.coinsCollected} ticks=${chosen.sim.ticksSimulated} waiting ${waitMs}ms...`);
        await new Promise(r => setTimeout(r, waitMs));

        const verifyRes = await fetchJson('/api/verify-run', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
                token,
                runId,
                challengeId,
                difficulty: 'pilot',
                gameVersion: '2.0.0',
                rulesetVersion: rulesetVersion || RULESET_VERSION,
                claimedDistance: chosen.sim.distanceMeters,
                claimedCoins: chosen.sim.coinsCollected,
                distance: chosen.sim.distanceMeters,
                coins: chosen.sim.coinsCollected,
                durationSeconds: Math.max(1, Math.round(chosen.sim.durationMs / 1000)),
                playerName: 'QA-v200-Audit',
                replay: chosen.replay
            })
        });
        assert.equal(verifyRes.status, 200, `verify-run failed (${verifyRes.status}): ${verifyRes.text}`);
        assert.equal(verifyRes.json.verified, true);
        assert.equal(verifyRes.json.coins, chosen.sim.coinsCollected);
        assert.ok(verifyRes.json.wallet && typeof verifyRes.json.wallet.balance === 'number');
        assert.equal(verifyRes.json.wallet.balance, currentBalance + chosen.sim.coinsCollected);
        currentBalance = verifyRes.json.wallet.balance;
        lastRunId = runId;
        totalRunsDone++;
        console.log(`[PASS RUN ${totalRunsDone}] Verified ${verifyRes.json.distance}m, +${verifyRes.json.coins} coins -> D1 wallet balance=${currentBalance}`);
    }

    assert.ok(currentBalance >= 80, `Expected QA balance >= 80 after ${totalRunsDone} runs, got ${currentBalance}`);

    // Verify ledger contains RUN_REWARD
    const postRunWallet = await fetchJson('/api/player/wallet', { headers: authHeaders });
    assert.equal(postRunWallet.status, 200);
    assert.equal(postRunWallet.json.wallet.balance, currentBalance);
    assert.ok(postRunWallet.json.recentTransactions.some(t => t.type === 'RUN_REWARD' && t.refId === lastRunId));
    console.log(`[PASS 5] Live D1 wallet & currency_ledger verified (balance=${currentBalance}, RUN_REWARD recorded)`);

    // 7. Overspend Protection -> Legitimate Purchase -> Idempotent Replay -> Duplicate Rejection
    const tooExp = await fetchJson('/api/shop/purchase', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ itemId: 'char_golden_aviator' })
    });
    assert.equal(tooExp.status, 402);
    assert.equal(tooExp.json.error.code, 'INSUFFICIENT_FUNDS');

    const buyKey = `live_qa_buy_${Date.now()}`;
    const buy1 = await fetchJson('/api/shop/purchase', {
        method: 'POST',
        headers: { ...authHeaders, 'Idempotency-Key': buyKey },
        body: JSON.stringify({ itemId: 'trail_fire', idempotencyKey: buyKey })
    });
    assert.equal(buy1.status, 200, `Purchase failed: ${buy1.text}`);
    assert.equal(buy1.json.success, true);
    assert.equal(buy1.json.idempotentReplay, false);
    assert.equal(buy1.json.receipt.pricePaid, 80);
    assert.equal(buy1.json.wallet.balance, currentBalance - 80);
    assert.ok(buy1.json.inventory.ownedItemIds.includes('trail_fire'));
    const expectedPostBuyBalance = currentBalance - 80;

    // Idempotency Replay -> MUST return same txId and zero double charge
    const buyReplay = await fetchJson('/api/shop/purchase', {
        method: 'POST',
        headers: { ...authHeaders, 'Idempotency-Key': buyKey },
        body: JSON.stringify({ itemId: 'trail_fire', idempotencyKey: buyKey })
    });
    assert.equal(buyReplay.status, 200);
    assert.equal(buyReplay.json.idempotentReplay, true);
    assert.equal(buyReplay.json.receipt.txId, buy1.json.receipt.txId);
    assert.equal(buyReplay.json.wallet.balance, expectedPostBuyBalance);

    // Duplicate Purchase with NEW idempotency key -> MUST reject 409 ALREADY_OWNED
    const dupBuy = await fetchJson('/api/shop/purchase', {
        method: 'POST',
        headers: { ...authHeaders, 'Idempotency-Key': `${buyKey}_new` },
        body: JSON.stringify({ itemId: 'trail_fire', idempotencyKey: `${buyKey}_new` })
    });
    assert.equal(dupBuy.status, 409);
    assert.equal(dupBuy.json.error.code, 'ALREADY_OWNED');
    console.log(`[PASS 6] Live atomic D1 purchase (tx=${buy1.json.receipt.txId}), idempotency replay, and 409 ALREADY_OWNED verified!`);

    // 8. Concurrent Overspend Race Test (two simultaneous expensive/duplicate calls -> zero negative balance!)
    const [rA, rB] = await Promise.all([
        fetchJson('/api/shop/purchase', {
            method: 'POST',
            headers: { ...authHeaders, 'Idempotency-Key': `raceA_${Date.now()}` },
            body: JSON.stringify({ itemId: 'npc_industrial_crew' }) // 90 coins
        }),
        fetchJson('/api/shop/purchase', {
            method: 'POST',
            headers: { ...authHeaders, 'Idempotency-Key': `raceB_${Date.now()}` },
            body: JSON.stringify({ itemId: 'char_arctic_engineer' }) // 110 coins
        })
    ]);
    const afterRaceWallet = await fetchJson('/api/player/wallet', { headers: authHeaders });
    assert.ok(afterRaceWallet.json.wallet.balance >= 0, 'Live D1 wallet must NEVER go negative under concurrency');
    console.log(`[PASS 7] Concurrent live purchase check: statuses=[${rA.status}, ${rB.status}], balance=${afterRaceWallet.json.wallet.balance} >= 0`);

    // 9. Loadout Authorization, Equip, Cross-Session Reload Persistence & Reset
    const badEquip = await fetchJson('/api/player/loadout', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ character_skin: 'char_golden_aviator' })
    });
    assert.equal(badEquip.status, 403);
    assert.equal(badEquip.json.error.code, 'ITEM_NOT_OWNED');

    const okEquip = await fetchJson('/api/player/loadout', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ trail_effect: 'trail_fire' })
    });
    assert.equal(okEquip.status, 200);
    assert.equal(okEquip.json.loadout.trail_effect, 'trail_fire');

    // Cross-device reload simulation (fresh GET calls)
    const [reloadW, reloadI, reloadL] = await Promise.all([
        fetchJson('/api/player/wallet', { headers: authHeaders }),
        fetchJson('/api/player/inventory', { headers: authHeaders }),
        fetchJson('/api/player/loadout', { headers: authHeaders })
    ]);
    assert.ok(reloadW.json.wallet.balance >= 0);
    assert.ok(reloadI.json.ownedItemIds.includes('trail_fire'));
    assert.equal(reloadL.json.loadout.trail_effect, 'trail_fire');

    // Reset to default
    const resetRes = await fetchJson('/api/player/loadout', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ resetToDefault: true })
    });
    assert.equal(resetRes.status, 200);
    assert.deepEqual(resetRes.json.loadout, DEFAULT_LOADOUT);
    console.log('[PASS 8] Loadout 403 unowned guard, equip persistence across reload, and reset-to-default verified!');

    console.log('\n✅ ALL LIVE PRODUCTION PHASE 8 (v2.0.0) ACCEPTANCE CHECKS PASSED!');
    console.log(`REMINDER: Clean up ONLY QA_PLAYER_ID=${playerId} in remote jetrushdb.`);
}

main().catch(err => {
    console.error('❌ LIVE VERIFICATION FAILED:', err);
    process.exit(1);
});
