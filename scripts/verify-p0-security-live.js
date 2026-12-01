// Jet Rush v2.2.1 — Live Production P0 Security Acceptance Verification
// Targets: https://jet-rush.alifaniani-w4asp.arvanedge.ir
// Uses ONLY two isolated QA accounts (printed as QA_PLAYER_IDS for exact surgical D1 cleanup).
// NEVER modifies real player data, NEVER triggers AI Gateway spend.

import assert from 'node:assert/strict';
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
    try { json = JSON.parse(text); } catch (e) {}
    return { status: resp.status, json, text, headers: resp.headers };
}

function findShortCoinReplay(seed, difficulty = 'cadet') {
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
    console.log(`[P0-LIVE] Verifying Jet Rush v${CONSTANTS.GAME_VERSION} at ${BASE_URL}...`);

    // 1. Live SPA HTML integrity, version, syntax & zero secret leaks
    const home = await api('/');
    assert.equal(home.status, 200, 'Live / must return 200');
    assert.ok(home.text.includes(CONSTANTS.GAME_VERSION), `Live SPA must contain v${CONSTANTS.GAME_VERSION}`);
    for (const secret of ['ARVAN_EDGE_SECRET', 'arvan_jet_rush_sec_', 'CF_D1_API_TOKEN', 'PROMO_CODE_PEPPER', 'PROMO_ADMIN_SECRET']) {
        assert.equal(home.text.includes(secret), false, `Live SPA must NEVER leak ${secret}`);
    }
    const scriptMatch = home.text.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch && scriptMatch[1].length > 50000, 'Live SPA must contain client script');
    vm.compileFunction(scriptMatch[1], [], { filename: 'live-spa-v221.js' });
    console.log('  [PASS 1/9] Live SPA v2.2.1 syntax valid & zero secret leaks');

    // 2. Live P0 ATO Regression Proof: DEFAULT_SECRET-forged token MUST be rejected with 401!
    const forgedDefaultToken = await signPlayerToken('p_000000000000000000000000', 'anonymous', { kid: 'v1', tokenVersion: 1 });
    const forgedV2DefaultToken = await signPlayerToken('p_000000000000000000000000', 'anonymous', { kid: 'v1', tokenVersion: 2 });
    const probeV1 = await api('/api/player/profile', { token: forgedDefaultToken });
    const probeV2 = await api('/api/player/profile', { token: forgedV2DefaultToken });
    assert.equal(probeV1.status, 401, `Forged DEFAULT_SECRET v1 token MUST return 401 (got ${probeV1.status})`);
    assert.equal(probeV2.status, 401, `Forged DEFAULT_SECRET v2 token MUST return 401 (got ${probeV2.status})`);
    console.log('  [PASS 2/9] Live DEFAULT_SECRET forgery ATO completely closed (401 on both v1 & v2)');

    // 3. Public Leaderboard Privacy Check (ZERO internal playerId exposure!)
    const lbPub = await api('/api/leaderboard?type=global&difficulty=pilot&limit=10');
    assert.equal(lbPub.status, 200);
    assert.ok(Array.isArray(lbPub.json.leaderboard) && lbPub.json.leaderboard.length > 0);
    for (const row of lbPub.json.leaderboard) {
        assert.equal(row.playerId, undefined, 'Public /api/leaderboard must NEVER expose raw playerId');
        assert.equal(row.isSelf, false);
    }
    const dcPub = await api('/api/daily-challenge/leaderboard?difficulty=pilot&limit=10');
    assert.equal(dcPub.status, 200);
    for (const row of (dcPub.json.results || [])) {
        assert.equal(row.playerId, undefined, 'Public /api/daily-challenge/leaderboard must NEVER expose raw playerId');
    }
    console.log(`  [PASS 3/9] Public leaderboards expose ZERO raw playerIds (${lbPub.json.leaderboard.length} rows audited)`);

    // 4. Two Independent Live QA Accounts Sharing Identical Display Name ('QA-Greenhawk-Sec')
    const sharedName = 'QA-Greenhawk-Sec';
    const sessA = await api('/api/player/session', { method: 'POST', body: { displayName: sharedName } });
    const sessB = await api('/api/player/session', { method: 'POST', body: { displayName: sharedName } });
    assert.equal(sessA.status, 200);
    assert.equal(sessB.status, 200);
    assert.equal(sessA.json.isNew, true);
    assert.equal(sessB.json.isNew, true);
    const idA = sessA.json.playerId;
    const idB = sessB.json.playerId;
    const tokA = sessA.json.playerToken;
    const tokB = sessB.json.playerToken;
    console.log(`QA_PLAYER_IDS=${idA},${idB}`);

    assert.match(idA, /^p_[a-f0-9]{32}$/, 'Account A must receive 128-bit playerId');
    assert.match(idB, /^p_[a-f0-9]{32}$/, 'Account B must receive 128-bit playerId');
    assert.notEqual(idA, idB, 'Identical display names MUST get distinct immutable playerIds');
    assert.equal(sessA.json.profile.displayName, sharedName);
    assert.equal(sessB.json.profile.displayName, sharedName);
    console.log(`  [PASS 4/9] Two live '${sharedName}' accounts isolated: ${idA} !== ${idB}`);

    // 5. Forged Identity Rejection Across Live Authenticated Endpoints
    const forgedChecks = [
        ['/api/player/profile?playerId=' + idA, { token: tokB }],
        ['/api/player/profile', { method: 'PATCH', token: tokB, body: { playerId: idA, displayName: 'QA-Hijack' } }],
        ['/api/player/wallet?playerId=' + idA, { token: tokB }],
        ['/api/player/inventory?player_id=' + idA, { token: tokB }],
        ['/api/player/loadout', { method: 'POST', token: tokB, body: { playerId: idA, resetToDefault: true } }],
        ['/api/shop/purchase', { method: 'POST', token: tokB, body: { playerId: idA, itemId: 'char_arctic_engineer' } }],
        ['/api/run/start', { method: 'POST', token: tokB, body: { playerId: idA, difficulty: 'cadet' } }],
        ['/api/player/session', { method: 'POST', token: tokB, body: { playerId: idA, displayName: sharedName } }]
    ];
    for (const [ep, opts] of forgedChecks) {
        const res = await api(ep, opts);
        assert.equal(res.status, 403, `Live forged identity on ${ep} must return 403 (got ${res.status})`);
        assert.equal(res.json.error.code, 'IDENTITY_MISMATCH');
    }
    console.log(`  [PASS 5/9] All ${forgedChecks.length} forged-playerId probes rejected with 403 IDENTITY_MISMATCH`);

    // 6. Token Tampering & Invalid Session Rejection (No Silent Fallback)
    const [b64P, b64S] = tokB.split('.');
    const pObj = JSON.parse(uint8ArrayToUtf8(base64UrlDecode(b64P)));
    assert.equal(pObj.v, 2, 'Live token must be v2');
    assert.ok(pObj.expiresAt > pObj.issuedAt, 'Live token must carry expiresAt');
    assert.equal(pObj.sv, 1, 'Initial sessionVersion must be 1');
    pObj.playerId = idA;
    const tamperedTok = `${base64UrlEncode(utf8ToUint8Array(JSON.stringify(pObj)))}.${b64S}`;
    const rTamper = await api('/api/player/wallet', { token: tamperedTok });
    assert.equal(rTamper.status, 401);
    assert.equal(rTamper.json.error.code, 'INVALID_PLAYER_TOKEN');
    const rBadSess = await api('/api/player/session', { method: 'POST', token: 'malformed.token', body: { displayName: sharedName } });
    assert.equal(rBadSess.status, 401, 'Malformed token on /api/player/session must return 401 (no silent mint)');
    console.log('  [PASS 6/9] Tampered & malformed tokens rejected with 401 (zero silent fallback)');

    // 7. Cross-Account Run Hijack Blocked + Authentic Run Isolation
    const startA = await api('/api/run/start', { method: 'POST', token: tokA, body: { difficulty: 'cadet', mode: 'standard' } });
    assert.equal(startA.status, 200);
    const { sim, toggles } = findShortCoinReplay(startA.json.run.seed, 'cadet');
    const waitMs = Math.max(0, Math.ceil((sim.deathTick + 1) / 60 * 1000) - 2500);
    if (waitMs > 0) await new Promise(r => setTimeout(r, waitMs));

    const runBody = {
        token: startA.json.run.token,
        runId: startA.json.run.runId,
        challengeId: startA.json.challenge.challengeId,
        difficulty: 'cadet',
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

    // Account B tries to hijack Account A's run token -> 403 RUN_OWNERSHIP_MISMATCH
    const hijack = await api('/api/verify-run', { method: 'POST', token: tokB, body: runBody });
    assert.equal(hijack.status, 403, `Cross-account run hijack must return 403 (got ${hijack.status})`);
    assert.equal(hijack.json.error.code, 'RUN_OWNERSHIP_MISMATCH');

    // Account A submits its own run (without playerName -> preserves 'QA-Greenhawk-Sec') -> 200!
    const okRunA = await api('/api/verify-run', { method: 'POST', token: tokA, body: runBody });
    assert.equal(okRunA.status, 200, `Account A own run must verify 200 (got ${okRunA.status}: ${okRunA.text})`);
    assert.equal(okRunA.json.playerId, idA);

    // Check Account A vs Account B wallets & profiles
    const wA = await api('/api/player/wallet', { token: tokA });
    const wB = await api('/api/player/wallet', { token: tokB });
    assert.equal(wA.json.wallet.balance, sim.coinsCollected);
    assert.equal(wB.json.wallet.balance, 0);
    const profA = await api('/api/player/profile', { token: tokA });
    assert.equal(profA.json.profile.displayName, sharedName, 'Omitting playerName on verify-run must preserve displayName');
    assert.equal(profA.json.profile.stats.totalRuns, 1);
    const profB = await api('/api/player/profile', { token: tokB });
    assert.equal(profB.json.profile.stats.totalRuns, 0);
    console.log(`  [PASS 7/9] Run hijack blocked (403); Account A verified (${sim.distanceMeters}m, ${sim.coinsCollected} coins), Account B isolated (0 runs, 0 coins)`);

    // 8. Rename Isolation
    const renB = await api('/api/player/profile', { method: 'PATCH', token: tokB, body: { displayName: 'QA-Renamed-Sec' } });
    assert.equal(renB.status, 200);
    const renB2 = await api('/api/player/profile', { method: 'PATCH', token: tokB, body: { displayName: sharedName } });
    assert.equal(renB2.status, 200);
    const profAAfter = await api('/api/player/profile', { token: tokA });
    assert.equal(profAAfter.json.profile.playerId, idA);
    assert.equal(profAAfter.json.profile.displayName, sharedName);
    console.log('  [PASS 8/9] Rename round-trip preserves strict ownership isolation');

    // 9. Live D1 Session Revocation & Rotation
    const revB = await api('/api/player/session/revoke', {
        method: 'POST',
        token: tokB,
        body: { issueNewToken: true }
    });
    assert.equal(revB.status, 200, `Live session revoke must succeed (got ${revB.status}: ${revB.text})`);
    assert.equal(revB.json.revoked, true);
    assert.equal(revB.json.sessionVersion, 2);
    assert.ok(revB.json.playerToken && revB.json.playerToken !== tokB);

    const oldBCheck = await api('/api/player/wallet', { token: tokB });
    assert.equal(oldBCheck.status, 401, `Revoked token must return 401 (got ${oldBCheck.status})`);
    assert.equal(oldBCheck.json.error.code, 'SESSION_REVOKED');

    const newBCheck = await api('/api/player/wallet', { token: revB.json.playerToken });
    assert.equal(newBCheck.status, 200, 'Rotated sv=2 token must succeed');
    console.log('  [PASS 9/9] Live D1 session revocation invalidated sv=1 token (401 SESSION_REVOKED) and rotated to sv=2 (200 OK)');

    console.log('\n✅ ALL 9/9 LIVE PRODUCTION P0 SECURITY ACCEPTANCE CHECKS PASSED!');
}

main().catch(err => {
    console.error('❌ LIVE P0 SECURITY ACCEPTANCE FAILED:', err);
    process.exit(1);
});

