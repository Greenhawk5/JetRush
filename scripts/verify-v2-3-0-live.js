// Jet Rush v2.3.0 — Live Production Comprehensive Acceptance & Security Regression Verification
// Targets: https://jet-rush.alifaniani-w4asp.arvanedge.ir
// Uses ONLY isolated QA accounts (printed as QA_PLAYER_IDS for exact surgical D1 cleanup).
// NEVER modifies real player data, NEVER triggers AI Gateway spend.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import vm from 'node:vm';
import {
    signPlayerToken,
    base64UrlEncode,
    base64UrlDecode,
    utf8ToUint8Array,
    uint8ArrayToUtf8
} from '../src/server/security.js';
import { simulateRun, RULESET_VERSION } from '../src/shared/SimulationCore.js';
import { CONSTANTS } from '../src/client/config/constants.js';

const BASE_URL = process.env.JET_RUSH_URL || 'https://jet-rush.alifaniani-w4asp.arvanedge.ir';

async function api(pathname, { method = 'GET', token = null, body = undefined } = {}) {
    const headers = {};
    if (token) headers['X-Player-Token'] = token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const resp = await fetch(`${BASE_URL}${pathname}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await resp.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { status: resp.status, json, text, headers: resp.headers };
}

function findShortReplay(seed, difficulty = 'cadet') {
    const toggleSets = [
        [10, 35, 65, 95, 130, 175, 220],
        [5, 22, 48, 80, 118, 160, 210],
        [15, 50, 90, 140, 190],
        [12, 40, 75, 110]
    ];
    let best = null;
    for (const toggles of toggleSets) {
        const sim = simulateRun({
            seed,
            difficulty,
            replay: { version: 1, tickRate: 60, totalTicks: 900, initialThrust: false, toggles }
        });
        if (sim.died && sim.deathTick >= 30 && sim.deathTick <= 700) {
            if (!best || sim.coinsCollected > best.sim.coinsCollected) {
                best = { sim, toggles: toggles.filter(t => t <= sim.deathTick) };
            }
        }
    }
    if (!best) {
        const sim = simulateRun({
            seed,
            difficulty,
            replay: { version: 1, tickRate: 60, totalTicks: 1800, initialThrust: false, toggles: [] }
        });
        best = { sim, toggles: [] };
    }
    return best;
}

async function main() {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const qaNameA = `QA-v230-A-${suffix}`.slice(0, 16);
    const qaNameB = `QA-v230-B-${suffix}`.slice(0, 16);
    const qaNameRace = `QA-Race-${suffix}`.slice(0, 16);
    const qaIds = [];
    const results = {
        baseUrl: BASE_URL,
        version: CONSTANTS.GAME_VERSION,
        rulesetVersion: RULESET_VERSION,
        qaNames: { qaNameA, qaNameB, qaNameRace },
        qaPlayerIds: qaIds,
        gates: {}
    };

    console.log(`[v2.3.0-LIVE] Verifying Jet Rush v${CONSTANTS.GAME_VERSION} at ${BASE_URL}...`);

    // Gate 1: Live SPA serves v2.3.0, compiles cleanly, zero secret leaks
    const home = await api('/');
    assert.equal(home.status, 200, 'Live / must return 200');
    assert.ok(home.text.includes('2.3.0'), 'Live SPA must contain version 2.3.0');
    for (const secret of ['ARVAN_EDGE_SECRET', 'arvan_jet_rush_sec_', 'CF_D1_API_TOKEN', 'PROMO_CODE_PEPPER', 'PROMO_ADMIN_SECRET']) {
        assert.equal(home.text.includes(secret), false, `Live SPA must NEVER leak ${secret}`);
    }
    const scriptMatch = home.text.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch && scriptMatch[1].length > 50000, 'Live SPA must contain client script');
    vm.compileFunction(scriptMatch[1], [], { filename: 'live-spa-v230.js' });
    results.gates.gate1_spa = 'PASS';
    console.log('  [PASS 1/10] Live SPA v2.3.0 syntax valid & zero secret leaks');

    // Gate 2: v2.2.1 Security Regression - DEFAULT_SECRET forgery & tampered tokens rejected
    const forgedDefaultV2 = await signPlayerToken('p_50391699283702a2514609c1', 'anonymous', { kid: 'v1', tokenVersion: 2 });
    const forgedRes = await api('/api/leaderboard/rank?type=global&difficulty=cadet', { token: forgedDefaultV2 });
    assert.equal(forgedRes.status, 401, `Forged DEFAULT_SECRET token expected 401, got ${forgedRes.status}`);
    const malformedSess = await api('/api/player/session', { method: 'POST', token: 'malformed.token', body: { displayName: qaNameA } });
    assert.equal(malformedSess.status, 401, 'Malformed token on /api/player/session must return 401');
    results.gates.gate2_token_security = 'PASS';
    console.log('  [PASS 2/10] DEFAULT_SECRET forgery & malformed token rejected with 401');

    // Gate 3: Public Leaderboard Privacy (zero raw playerIds) & existing Top 5 intact
    const lb = await api('/api/leaderboard?type=global&difficulty=pilot&limit=5');
    assert.equal(lb.status, 200);
    assert.ok(Array.isArray(lb.json.leaderboard) && lb.json.leaderboard.length > 0 && lb.json.leaderboard.length <= 5);
    for (const row of lb.json.leaderboard) {
        assert.equal(row.playerId, undefined, 'Public /api/leaderboard must NEVER expose raw playerId');
        assert.equal(row.player_id, undefined, 'Public /api/leaderboard must NEVER expose raw player_id');
        assert.equal(row.isSelf, false);
    }
    assert.equal(/\bp_[0-9a-f]{16,}\b/i.test(lb.text), false, 'No p_* playerId leaked in leaderboard JSON');
    const dcPub = await api('/api/daily-challenge/leaderboard?difficulty=pilot&limit=5');
    assert.equal(dcPub.status, 200);
    for (const row of (dcPub.json.results || [])) {
        assert.equal(row.playerId, undefined, 'Public daily leaderboard must NEVER expose raw playerId');
    }
    results.gates.gate3_public_privacy = `PASS (${lb.json.leaderboard.length} rows)`;
    console.log(`  [PASS 3/10] Public leaderboards expose ZERO raw playerIds (${lb.json.leaderboard.length} pilot rows)`);

    // Gate 4: Unauthenticated personal rank returns 401
    const unauthRank = await api('/api/leaderboard/rank?type=global&difficulty=cadet');
    assert.equal(unauthRank.status, 401, `Unauthenticated rank expected 401, got ${unauthRank.status}`);
    results.gates.gate4_unauth_rank_401 = 'PASS';
    console.log('  [PASS 4/10] Unauthenticated /api/leaderboard/rank rejected with 401');

    // Gate 5: Case-insensitive username availability check protects existing live users
    const takenCheck = await api('/api/player/name-availability?name=GREENHAWK');
    assert.equal(takenCheck.status, 200);
    assert.equal(takenCheck.json.available, false, `Expected GREENHAWK unavailable: ${takenCheck.text}`);
    assert.equal(takenCheck.json.reason, 'TAKEN');
    assert.equal(takenCheck.json.playerId, undefined);
    const freeCheck = await api(`/api/player/name-availability?name=${encodeURIComponent(qaNameA)}`);
    assert.equal(freeCheck.status, 200);
    assert.equal(freeCheck.json.available, true, `Expected ${qaNameA} available: ${freeCheck.text}`);
    results.gates.gate5_name_availability = 'PASS';
    console.log('  [PASS 5/10] Case-insensitive /api/player/name-availability verified (GREENHAWK=TAKEN)');

    // Gate 6: Isolated QA Accounts A & B + Case-insensitive 409 USERNAME_TAKEN + Self-case 200 + Forged 403
    const sessA = await api('/api/player/session', { method: 'POST', body: { displayName: qaNameA } });
    assert.equal(sessA.status, 200, `QA A session failed: ${sessA.status} ${sessA.text}`);
    const idA = sessA.json.playerId;
    const tokA = sessA.json.playerToken;
    qaIds.push(idA);

    const dupReg = await api('/api/player/session', { method: 'POST', body: { displayName: qaNameA.toLowerCase() } });
    assert.equal(dupReg.status, 409, `Duplicate reg expected 409, got ${dupReg.status} ${dupReg.text}`);
    assert.equal(dupReg.json.error.code, 'USERNAME_TAKEN');

    const sessB = await api('/api/player/session', { method: 'POST', body: { displayName: qaNameB } });
    assert.equal(sessB.status, 200, `QA B session failed: ${sessB.status} ${sessB.text}`);
    const idB = sessB.json.playerId;
    const tokB = sessB.json.playerToken;
    qaIds.push(idB);

    // Concurrent race test (4 simultaneous requests claiming qaNameRace with mixed case)
    const raceResponses = await Promise.all([
        api('/api/player/session', { method: 'POST', body: { displayName: qaNameRace } }),
        api('/api/player/session', { method: 'POST', body: { displayName: qaNameRace.toLowerCase() } }),
        api('/api/player/session', { method: 'POST', body: { displayName: qaNameRace.toUpperCase() } }),
        api('/api/player/session', { method: 'POST', body: { displayName: `  ${qaNameRace.toLowerCase()}  ` } })
    ]);
    const raceWinners = raceResponses.filter(r => r.status === 200);
    const raceConflicts = raceResponses.filter(r => r.status === 409 && r.json && r.json.error && r.json.error.code === 'USERNAME_TAKEN');
    for (const w of raceWinners) qaIds.push(w.json.playerId);
    assert.equal(raceWinners.length, 1, `Expected 1 concurrent race winner, got ${raceWinners.length}`);
    assert.equal(raceConflicts.length, 3, `Expected 3 concurrent 409 conflicts, got ${raceConflicts.length}`);

    // Rename QA B to GREENHAWK or QA A's lowercase name -> 409 USERNAME_TAKEN
    const dupRename = await api('/api/player/profile', {
        method: 'PATCH',
        token: tokB,
        body: { displayName: qaNameA.toLowerCase() }
    });
    assert.equal(dupRename.status, 409, `Duplicate rename expected 409, got ${dupRename.status} ${dupRename.text}`);
    assert.equal(dupRename.json.error.code, 'USERNAME_TAKEN');

    // Self-case rename -> 200 OK
    const selfRename = await api('/api/player/profile', {
        method: 'PATCH',
        token: tokA,
        body: { displayName: qaNameA.toUpperCase() }
    });
    assert.equal(selfRename.status, 200, `Self-case rename expected 200, got ${selfRename.status} ${selfRename.text}`);
    assert.equal(selfRename.json.profile.displayName, qaNameA.toUpperCase());

    // Forged playerId checks across personal rank, wallet, inventory, loadout, profile
    const forgedChecks = [
        `/api/leaderboard/rank?type=global&difficulty=cadet&playerId=${idA}`,
        `/api/player/wallet?playerId=${idA}`,
        `/api/player/inventory?playerId=${idA}`,
        `/api/player/loadout?playerId=${idA}`,
        `/api/player/profile?playerId=${idA}`
    ];
    for (const ep of forgedChecks) {
        const r = await api(ep, { token: tokB });
        assert.equal(r.status, 403, `Forged ID on ${ep} expected 403, got ${r.status}`);
        assert.equal(r.json.error.code, 'IDENTITY_MISMATCH');
    }
    results.gates.gate6_uniqueness_race_and_auth = 'PASS';
    console.log(`  [PASS 6/10] Case-insensitive 409, concurrent race (1 win / 3 conflict), self-rename 200, & forged 403 verified`);

    // Gate 7: Token Tampering Check + Session Revocation
    const [b64P, b64S] = tokB.split('.');
    const pObj = JSON.parse(uint8ArrayToUtf8(base64UrlDecode(b64P)));
    pObj.playerId = idA;
    const tamperedTok = `${base64UrlEncode(utf8ToUint8Array(JSON.stringify(pObj)))}.${b64S}`;
    const rTamper = await api('/api/player/wallet', { token: tamperedTok });
    assert.equal(rTamper.status, 401);
    assert.equal(rTamper.json.error.code, 'INVALID_PLAYER_TOKEN');

    const revB = await api('/api/player/session/revoke', {
        method: 'POST',
        token: tokB,
        body: { issueNewToken: true }
    });
    assert.equal(revB.status, 200);
    assert.equal(revB.json.revoked, true);
    const oldBCheck = await api('/api/player/wallet', { token: tokB });
    assert.equal(oldBCheck.status, 401);
    assert.equal(oldBCheck.json.error.code, 'SESSION_REVOKED');
    const tokBRotated = revB.json.playerToken;
    results.gates.gate7_tamper_and_revoke = 'PASS';
    console.log('  [PASS 7/10] Token tampering (401) & live D1 session revocation (401 -> rotated sv=2) verified');

    // Gate 8: Personal Rank (Unranked -> Verified Standard Run -> Ranked outside Top 5) + Account/Wallet/Inventory/Run Isolation
    const beforeRank = await api('/api/leaderboard/rank?type=global&difficulty=cadet', { token: tokA });
    assert.equal(beforeRank.status, 200, `Before-run rank failed: ${beforeRank.status} ${beforeRank.text}`);
    assert.equal(beforeRank.json.ranked, false);
    assert.equal(beforeRank.json.rank, null);

    const startStd1 = await api('/api/run/start', {
        method: 'POST',
        token: tokA,
        body: { mode: 'standard', difficulty: 'cadet' }
    });
    assert.equal(startStd1.status, 200, `Standard run start failed: ${startStd1.status} ${startStd1.text}`);
    assert.equal(startStd1.json.run.mode, 'standard');

    const { sim, toggles } = findShortReplay(startStd1.json.run.seed, 'cadet');
    const waitMs = Math.max(0, Math.ceil((sim.deathTick + 1) / 60 * 1000) - 2500);
    if (waitMs > 0) await new Promise(r => setTimeout(r, waitMs));

    const runBody = {
        token: startStd1.json.run.token,
        runId: startStd1.json.run.runId,
        challengeId: startStd1.json.challenge ? startStd1.json.challenge.challengeId : null,
        difficulty: 'cadet',
        mode: 'standard',
        gameVersion: CONSTANTS.GAME_VERSION,
        rulesetVersion: RULESET_VERSION,
        claimedDistance: sim.distanceMeters,
        claimedCoins: sim.coinsCollected,
        replay: {
            version: 1,
            tickRate: 60,
            totalTicks: sim.deathTick + 1,
            initialThrust: false,
            toggles
        }
    };

    // Account B attempts to hijack Account A's run -> 403 RUN_OWNERSHIP_MISMATCH
    const hijackRun = await api('/api/verify-run', { method: 'POST', token: tokBRotated, body: runBody });
    assert.equal(hijackRun.status, 403, `Cross-account run hijack expected 403, got ${hijackRun.status}`);
    assert.equal(hijackRun.json.error.code, 'RUN_OWNERSHIP_MISMATCH');

    // Account A submits its own run -> 200
    const verifyRes = await api('/api/verify-run', { method: 'POST', token: tokA, body: runBody });
    assert.equal(verifyRes.status, 200, `Run verify failed: ${verifyRes.status} ${verifyRes.text}`);

    // Verify personal rank updated cleanly + wallet/inventory isolated between A and B
    const afterRank = await api('/api/leaderboard/rank?type=global&difficulty=cadet', { token: tokA });
    assert.equal(afterRank.status, 200);
    assert.equal(afterRank.json.ranked, true);
    assert.ok(Number.isInteger(afterRank.json.rank) && afterRank.json.rank >= 1 && afterRank.json.rank <= afterRank.json.totalPlayers);

    const lbWithRank = await api('/api/leaderboard?type=global&difficulty=cadet&limit=5', { token: tokA });
    assert.equal(lbWithRank.status, 200);
    assert.ok(lbWithRank.json.leaderboard.length <= 5, 'Top 5 list must never exceed 5 rows');
    assert.equal(lbWithRank.json.playerRank.rank, afterRank.json.rank);

    const wA = await api('/api/player/wallet', { token: tokA });
    const wB = await api('/api/player/wallet', { token: tokBRotated });
    assert.equal(wA.json.wallet.balance, sim.coinsCollected);
    assert.equal(wB.json.wallet.balance, 0);

    const invB = await api('/api/player/inventory', { token: tokBRotated });
    const buyB = await api('/api/shop/purchase', {
        method: 'POST',
        token: tokBRotated,
        body: { itemId: 'char_golden_aviator', idempotencyKey: `qa_v230_b_${suffix}` }
    });
    assert.equal(invB.status, 200);
    assert.equal(buyB.status, 402);
    assert.equal(buyB.json.error.code, 'INSUFFICIENT_FUNDS');
    results.gates.gate8_rank_and_isolation = `PASS (rank #${afterRank.json.rank}/${afterRank.json.totalPlayers}, coins A=${wA.json.wallet.balance}, B=${wB.json.wallet.balance})`;
    console.log(`  [PASS 8/10] Personal rank (#${afterRank.json.rank}/${afterRank.json.totalPlayers}), run hijack 403, & wallet/shop isolation verified`);

    // Gate 9: Normal Mode Random Seeds vs Daily Challenge Deterministic Shared Seed
    const startStd2 = await api('/api/run/start', {
        method: 'POST',
        token: tokA,
        body: { mode: 'standard', difficulty: 'cadet' }
    });
    assert.equal(startStd2.status, 200, `Second standard /api/run/start failed: ${startStd2.status} ${startStd2.text}`);
    assert.equal(startStd2.json.run.mode, 'standard');
    assert.notEqual(startStd1.json.run.seed, startStd2.json.run.seed, 'Standard runs MUST produce distinct seeds');

    const startDaily1 = await api('/api/run/start', {
        method: 'POST',
        token: tokA,
        body: { mode: 'daily', difficulty: 'cadet' }
    });
    const startDaily2 = await api('/api/run/start', {
        method: 'POST',
        token: tokBRotated,
        body: { mode: 'daily', difficulty: 'cadet' }
    });
    assert.equal(startDaily1.status, 200, `Daily #1 /api/run/start failed: ${startDaily1.status} ${startDaily1.text}`);
    assert.equal(startDaily2.status, 200, `Daily #2 /api/run/start failed: ${startDaily2.status} ${startDaily2.text}`);
    assert.equal(startDaily1.json.run.mode, 'daily');
    assert.equal(startDaily2.json.run.mode, 'daily');
    assert.equal(startDaily1.json.run.seed, startDaily2.json.run.seed, 'Daily runs MUST share deterministic UTC seed');
    results.gates.gate9_seed_separation = `PASS (std: ${startStd1.json.run.seed} != ${startStd2.json.run.seed}, daily: ${startDaily1.json.run.seed} == ${startDaily2.json.run.seed})`;
    console.log(`  [PASS 9/10] Seed separation verified (std ${startStd1.json.run.seed} != ${startStd2.json.run.seed}; daily ${startDaily1.json.run.seed} == ${startDaily2.json.run.seed})`);

    // Gate 10: Print exact QA_PLAYER_IDS for surgical D1 cleanup
    console.log(`QA_PLAYER_IDS=${qaIds.join(',')}`);
    results.gates.gate10_qa_ids_recorded = `PASS (${qaIds.length} isolated QA accounts)`;
    console.log('\n✅ ALL 10/10 LIVE PRODUCTION v2.3.0 GATES PASSED!');
    console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
    console.error('❌ LIVE v2.3.0 QA FAILED:', err && err.stack ? err.stack : err);
    process.exit(1);
});
