// Jet Rush v2.2.1 — P0 Security Hotfix: Mandatory Identity Isolation & Auth Test Suite (Tests A–J)
// Exercises the real Edge Worker handleRequest() + PersistentStore + EconomyRepository + PromoRepository pipeline.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    signPlayerToken,
    verifyPlayerToken,
    signRunToken,
    base64UrlEncode,
    base64UrlDecode,
    utf8ToUint8Array,
    uint8ArrayToUtf8,
    isUsingFallbackSecret,
    sessionStore,
    clearSessionRevocations,
    setValidationLogSilent
} from '../src/server/security.js';
import { persistentStore } from '../src/server/database.js';
import { handleRequest } from '../src/server/worker.js';
import { simulateRun, RULESET_VERSION } from '../src/shared/SimulationCore.js';
import { CONSTANTS } from '../src/client/config/constants.js';

setValidationLogSilent(true);

function resetTestState() {
    sessionStore.reset();
    clearSessionRevocations();
    persistentStore.localPlayers.clear();
    persistentStore.localLeaderboard.length = 0;
    persistentStore.localRuns.length = 0;
    persistentStore.playerAuthCache.clear();
    persistentStore.invalidateLeaderboardCache();
    persistentStore.economyRepository.localWallets.clear();
    persistentStore.economyRepository.localLedger.length = 0;
    persistentStore.economyRepository.localLedgerByKey.clear();
    persistentStore.economyRepository.localInventory.clear();
    persistentStore.economyRepository.localLoadouts.clear();
    persistentStore.promoRepository.localPromosByHash.clear();
    persistentStore.promoRepository.localRedemptions.clear();
}

let _testIpSeq = 1;
async function apiJson(pathname, { method = 'GET', token = null, body = undefined, headers = {}, ip = null } = {}) {
    const reqHeaders = { 'ar-real-ip': ip || `10.99.0.${(_testIpSeq++ % 240) + 1}`, ...headers };
    if (token) reqHeaders['X-Player-Token'] = token;
    if (body !== undefined) reqHeaders['Content-Type'] = 'application/json';
    const resp = await handleRequest(new Request(`https://jet-rush.test${pathname}`, {
        method,
        headers: reqHeaders,
        body: body !== undefined ? JSON.stringify(body) : undefined
    }), '');
    const json = await resp.json().catch(() => null);
    return { status: resp.status, json, headers: resp.headers };
}

function seedLocalWallet(playerId, balance) {
    persistentStore.economyRepository.localWallets.set(playerId, {
        player_id: playerId,
        balance,
        lifetime_earned: balance,
        lifetime_spent: 0,
        updated_at: new Date().toISOString()
    });
}

async function createDeterministicRunPayload(playerToken, difficulty = 'cadet') {
    const start = await apiJson('/api/run/start', {
        method: 'POST',
        token: playerToken,
        body: { difficulty, mode: 'daily' }
    });
    assert.equal(start.status, 200);
    const run = start.json.run;
    const toggles = [8, 25, 48, 72, 105];
    const sim = simulateRun({
        seed: run.seed,
        difficulty,
        replay: { version: 1, tickRate: 60, totalTicks: 2400, initialThrust: false, toggles }
    });
    assert.equal(sim.died, true);
    // Backdate token issuedAtMs locally? Instead issue a fresh run token backdated by 60s bound to same playerId!
    const nowSec = Math.floor(Date.now() / 1000);
    const vTok = await verifyPlayerToken(playerToken);
    const claims = {
        runId: `r_sec_${Math.random().toString(16).slice(2, 18)}`,
        nonce: `n_sec_${Math.random().toString(16).slice(2, 18)}`,
        issuedAt: nowSec - 60,
        issuedAtMs: Date.now() - 60000,
        expiresAt: nowSec + 840,
        challengeId: start.json.challenge.challengeId,
        challengeSeed: run.seed,
        seed: run.seed,
        difficulty,
        mode: 'daily',
        playerId: vTok.payload.playerId,
        gameVersion: CONSTANTS.GAME_VERSION,
        rulesetVersion: RULESET_VERSION,
        tokenVersion: 3
    };
    sessionStore.registerIssued(claims);
    const signedRunToken = await signRunToken(claims, 'v1');
    return {
        token: signedRunToken,
        runId: claims.runId,
        challengeId: claims.challengeId,
        difficulty,
        gameVersion: CONSTANTS.GAME_VERSION,
        rulesetVersion: RULESET_VERSION,
        claimedDistance: sim.distanceMeters,
        claimedCoins: sim.coinsCollected,
        replay: {
            version: 1,
            tickRate: 60,
            totalTicks: sim.deathTick + 1,
            initialThrust: false,
            toggles: toggles.filter(t => t <= sim.deathTick)
        }
    };
}

// ---------------------------------------------------------------------------
// Test A — Duplicate Display Names Rejected + Distinct Accounts Isolated
// ---------------------------------------------------------------------------
test('Test A — Duplicate Display Names: second Greenhawk registration rejected (409); distinct accounts receive unique 128-bit playerIds and zero shared state', async () => {
    resetTestState();
    const s1 = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'Greenhawk' } });
    const sDup = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'Greenhawk' } });
    const s2 = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'GreenhawkTwo' } });

    assert.equal(s1.status, 200);
    assert.equal(sDup.status, 409, 'v2.3.0 must reject duplicate display name with 409 USERNAME_TAKEN');
    assert.equal(sDup.json.error.code, 'USERNAME_TAKEN');
    assert.equal(s2.status, 200);
    assert.equal(s1.json.isNew, true);
    assert.equal(s2.json.isNew, true);
    assert.match(s1.json.playerId, /^p_[a-f0-9]{32}$/, 'New playerId must be 128-bit cryptographic hex');
    assert.match(s2.json.playerId, /^p_[a-f0-9]{32}$/);
    assert.notEqual(s1.json.playerId, s2.json.playerId, 'Accounts must NEVER share playerId');
    assert.notEqual(s1.json.playerToken, s2.json.playerToken);
    assert.equal(s1.json.profile.displayName, 'Greenhawk');
    assert.equal(s2.json.profile.displayName, 'GreenhawkTwo');

    // Verify v2 token structure with expiry, sv, jti
    const v1 = await verifyPlayerToken(s1.json.playerToken);
    const v2 = await verifyPlayerToken(s2.json.playerToken);
    assert.equal(v1.valid, true);
    assert.equal(v2.valid, true);
    assert.equal(v1.payload.tokenVersion, 2);
    assert.ok(v1.payload.expiresAt > v1.payload.issuedAt);
    assert.equal(v1.payload.sessionVersion, 1);
    assert.notEqual(v1.payload.jti, v2.payload.jti);
});

// ---------------------------------------------------------------------------
// Test B — Account Impersonation via Rename
// ---------------------------------------------------------------------------
test('Test B — Account Impersonation: attempting to rename Player B to Greenhawk is blocked (409) and grants ZERO access to Player A', async () => {
    resetTestState();
    const pA = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'Greenhawk' } });
    const pB = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'VanguardTwo' } });

    seedLocalWallet(pA.json.playerId, 15000);
    seedLocalWallet(pB.json.playerId, 500);

    // Player B attempts to rename displayName to 'Greenhawk' -> 409 USERNAME_TAKEN
    const rename = await apiJson('/api/player/profile', {
        method: 'PATCH',
        token: pB.json.playerToken,
        body: { displayName: 'Greenhawk' }
    });
    assert.equal(rename.status, 409);
    assert.equal(rename.json.error.code, 'USERNAME_TAKEN');

    // Re-calling /api/player/session with Player B's token still resolves ONLY to Player B
    const sessionB = await apiJson('/api/player/session', {
        method: 'POST',
        token: pB.json.playerToken,
        body: { displayName: 'Greenhawk' }
    });
    assert.equal(sessionB.status, 200);
    assert.equal(sessionB.json.playerId, pB.json.playerId);
    assert.notEqual(sessionB.json.playerId, pA.json.playerId);

    // Wallets remain strictly isolated
    const wA = await apiJson('/api/player/wallet', { token: pA.json.playerToken });
    const wB = await apiJson('/api/player/wallet', { token: pB.json.playerToken });
    assert.equal(wA.json.wallet.balance, 15000);
    assert.equal(wB.json.wallet.balance, 500);
});

// ---------------------------------------------------------------------------
// Test C — Forged Identity Rejection Across All Endpoints
// ---------------------------------------------------------------------------
test('Test C — Forged Identity: supplying another playerId in body or query is explicitly rejected with 403 IDENTITY_MISMATCH', async () => {
    resetTestState();
    const pA = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'Greenhawk' } });
    const pB = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'Attacker' } });
    const victimId = pA.json.playerId;
    const tokB = pB.json.playerToken;

    const forgedCases = [
        ['POST /api/player/session (auth B + body victim)', '/api/player/session', { method: 'POST', token: tokB, body: { playerId: victimId, displayName: 'Greenhawk' } }],
        ['POST /api/player/session (unauth + body victim)', '/api/player/session', { method: 'POST', body: { player_id: victimId, displayName: 'Greenhawk' } }],
        ['GET /api/player/profile?playerId=victim', `/api/player/profile?playerId=${victimId}`, { token: tokB }],
        ['PATCH /api/player/profile (body victim)', '/api/player/profile', { method: 'PATCH', token: tokB, body: { playerId: victimId, displayName: 'Pwned' } }],
        ['GET /api/player/runs?playerId=victim', `/api/player/runs?playerId=${victimId}`, { token: tokB }],
        ['GET /api/player/wallet?playerId=victim', `/api/player/wallet?playerId=${victimId}`, { token: tokB }],
        ['GET /api/player/inventory?player_id=victim', `/api/player/inventory?player_id=${victimId}`, { token: tokB }],
        ['GET /api/player/loadout?playerId=victim', `/api/player/loadout?playerId=${victimId}`, { token: tokB }],
        ['POST /api/player/loadout (body victim)', '/api/player/loadout', { method: 'POST', token: tokB, body: { playerId: victimId, resetToDefault: true } }],
        ['POST /api/shop/purchase (body victim)', '/api/shop/purchase', { method: 'POST', token: tokB, body: { playerId: victimId, itemId: 'char_arctic_engineer' } }],
        ['POST /api/promo/redeem (body victim)', '/api/promo/redeem', { method: 'POST', token: tokB, body: { playerId: victimId, code: 'JR-TEST-1234' } }],
        ['POST /api/run/start (body victim)', '/api/run/start', { method: 'POST', token: tokB, body: { playerId: victimId, difficulty: 'pilot' } }],
        ['GET /api/leaderboard?playerId=victim', `/api/leaderboard?type=global&difficulty=pilot&playerId=${victimId}`, { token: tokB }],
        ['POST /api/player/session/revoke (body victim)', '/api/player/session/revoke', { method: 'POST', token: tokB, body: { playerId: victimId } }]
    ];

    for (const [label, pathUrl, opts] of forgedCases) {
        const res = await apiJson(pathUrl, opts);
        assert.equal(res.status, 403, `${label} must return 403`);
        assert.equal(res.json.error.code, 'IDENTITY_MISMATCH', `${label} must return IDENTITY_MISMATCH`);
    }
});

// ---------------------------------------------------------------------------
// Test D — Token Tampering & Cross-Type Substitution
// ---------------------------------------------------------------------------
test('Test D — Token Tampering: modifying payload claims, signature, or substituting run token is rejected with 401', async () => {
    resetTestState();
    const pA = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'Greenhawk' } });
    const pB = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'Tamperer' } });
    const [b64Payload, b64Sig] = pB.json.playerToken.split('.');

    // 1. Tamper playerId inside payload while keeping original signature
    const parsed = JSON.parse(uint8ArrayToUtf8(base64UrlDecode(b64Payload)));
    parsed.playerId = pA.json.playerId;
    const swappedPayloadTok = `${base64UrlEncode(utf8ToUint8Array(JSON.stringify(parsed)))}.${b64Sig}`;
    const r1 = await apiJson('/api/player/wallet', { token: swappedPayloadTok });
    assert.equal(r1.status, 401);
    assert.equal(r1.json.error.code, 'INVALID_PLAYER_TOKEN');

    // 2. Flip signature byte (mutate leading char so actual HMAC bits flip, never unused base64url tail padding bits)
    const flippedSig = `${b64Payload}.${b64Sig.startsWith('A') ? 'B' : 'A'}${b64Sig.slice(1)}`;
    const r2 = await apiJson('/api/player/wallet', { token: flippedSig });
    assert.equal(r2.status, 401);

    // 3. Tamper expiresAt / sv
    parsed.playerId = pB.json.playerId;
    parsed.expiresAt += 999999;
    parsed.sv = 99;
    const extendedTok = `${base64UrlEncode(utf8ToUint8Array(JSON.stringify(parsed)))}.${b64Sig}`;
    const r3 = await apiJson('/api/player/profile', { token: extendedTok });
    assert.equal(r3.status, 401);

    // 4. Attempt to use a signed run token as X-Player-Token (cross-type substitution)
    const runStart = await apiJson('/api/run/start', { method: 'POST', token: pA.json.playerToken, body: { difficulty: 'pilot' } });
    const r4 = await apiJson('/api/player/wallet', { token: runStart.json.run.token });
    assert.equal(r4.status, 401);
});

// ---------------------------------------------------------------------------
// Test E — Invalid, Expired, Malformed & Revoked Sessions
// ---------------------------------------------------------------------------
test('Test E — Invalid Sessions: missing, malformed, expired, future, revoked tokens rejected with 401 (no silent fallback)', async () => {
    resetTestState();
    const pA = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'Greenhawk' } });

    // 1. Missing token on protected route
    const rMissing = await apiJson('/api/player/wallet');
    assert.equal(rMissing.status, 401);
    assert.equal(rMissing.json.error.code, 'PLAYER_AUTH_REQUIRED');

    // 2. Malformed token on /api/player/session MUST return 401 (NEVER silently create a new account!)
    const rMalformedSess = await apiJson('/api/player/session', { method: 'POST', token: 'not.a.valid.token', body: { displayName: 'Greenhawk' } });
    assert.equal(rMalformedSess.status, 401);
    assert.equal(rMalformedSess.json.error.code, 'INVALID_PLAYER_TOKEN');

    // 3. Invalid token on optional-auth routes (/api/run/start, /api/leaderboard) MUST return 401
    const rBadStart = await apiJson('/api/run/start', { method: 'POST', token: 'badtoken.sig', body: { difficulty: 'pilot' } });
    assert.equal(rBadStart.status, 401);
    const rBadLb = await apiJson('/api/leaderboard?type=global&difficulty=pilot', { token: 'badtoken.sig' });
    assert.equal(rBadLb.status, 401);

    // 4. Expired v2 token
    const expiredTok = await signPlayerToken(pA.json.playerId, 'anonymous', {
        kid: 'v1',
        issuedAt: Math.floor(Date.now() / 1000) - 3600,
        ttlSeconds: 60
    });
    const rExpired = await apiJson('/api/player/profile', { token: expiredTok });
    assert.equal(rExpired.status, 401);
    assert.equal(rExpired.json.error.code, 'PLAYER_TOKEN_EXPIRED');

    // 5. Future issuedAt token
    const futureTok = await signPlayerToken(pA.json.playerId, 'anonymous', {
        kid: 'v1',
        issuedAt: Math.floor(Date.now() / 1000) + 600,
        ttlSeconds: 3600
    });
    const rFuture = await apiJson('/api/player/profile', { token: futureTok });
    assert.equal(rFuture.status, 401);

    // 6. Session revocation invalidates prior token immediately, while rotated token succeeds
    const rev = await apiJson('/api/player/session/revoke', {
        method: 'POST',
        token: pA.json.playerToken,
        body: { issueNewToken: true }
    });
    assert.equal(rev.status, 200);
    assert.equal(rev.json.revoked, true);
    assert.equal(rev.json.sessionVersion, 2);
    assert.ok(rev.json.playerToken);

    const rOldAfterRevoke = await apiJson('/api/player/wallet', { token: pA.json.playerToken });
    assert.equal(rOldAfterRevoke.status, 401);
    assert.equal(rOldAfterRevoke.json.error.code, 'SESSION_REVOKED');

    const rNewAfterRevoke = await apiJson('/api/player/wallet', { token: rev.json.playerToken });
    assert.equal(rNewAfterRevoke.status, 200);
});

// ---------------------------------------------------------------------------
// Test F — Wallet Isolation
// ---------------------------------------------------------------------------
test('Test F — Wallet Isolation: Player B (500 coins) cannot view or spend Player A (15,000 coins) funds', async () => {
    resetTestState();
    const pA = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'Greenhawk' } });
    const pB = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'FalconB' } });

    seedLocalWallet(pA.json.playerId, 15000);
    seedLocalWallet(pB.json.playerId, 500);

    // Player B attempts to purchase an item costing > 500 coins (char_golden_aviator costs 3200)
    const buyB = await apiJson('/api/shop/purchase', {
        method: 'POST',
        token: pB.json.playerToken,
        body: { itemId: 'char_golden_aviator', idempotencyKey: 'sec_test_f_b1' }
    });
    assert.equal(buyB.status, 402);
    assert.equal(buyB.json.error.code, 'INSUFFICIENT_FUNDS');
    assert.equal(buyB.json.error.balance, 500);

    // Player A's 15,000 balance is completely intact
    const wA = await apiJson('/api/player/wallet', { token: pA.json.playerToken });
    assert.equal(wA.status, 200);
    assert.equal(wA.json.wallet.balance, 15000);
});

// ---------------------------------------------------------------------------
// Test G — Shop & Inventory Isolation
// ---------------------------------------------------------------------------
test('Test G — Shop & Inventory Isolation: cosmetics bought/equipped by Player A are strictly inaccessible to Player B', async () => {
    resetTestState();
    const pA = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'Greenhawk' } });
    const pB = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'FalconShopB' } });
    seedLocalWallet(pA.json.playerId, 15000);
    seedLocalWallet(pB.json.playerId, 500);

    // Player A buys & equips char_arctic_engineer (900 coins)
    const buyA = await apiJson('/api/shop/purchase', {
        method: 'POST',
        token: pA.json.playerToken,
        body: { itemId: 'char_arctic_engineer', idempotencyKey: 'sec_test_g_a1' }
    });
    assert.equal(buyA.status, 200);
    const equipA = await apiJson('/api/player/loadout', {
        method: 'POST',
        token: pA.json.playerToken,
        body: { character_skin: 'char_arctic_engineer' }
    });
    assert.equal(equipA.status, 200);
    assert.equal(equipA.json.loadout.character_skin, 'char_arctic_engineer');

    // Player B does NOT own char_arctic_engineer and CANNOT equip it
    const invB = await apiJson('/api/player/inventory', { token: pB.json.playerToken });
    assert.equal(invB.status, 200);
    assert.equal(invB.json.ownedItemIds.includes('char_arctic_engineer'), false);

    const equipB = await apiJson('/api/player/loadout', {
        method: 'POST',
        token: pB.json.playerToken,
        body: { character_skin: 'char_arctic_engineer' }
    });
    assert.equal(equipB.status, 403);
    assert.equal(equipB.json.error.code, 'ITEM_NOT_OWNED');

    // Player B's loadout remains default while Player A's stays equipped
    const loadA = await apiJson('/api/player/loadout', { token: pA.json.playerToken });
    const loadB = await apiJson('/api/player/loadout', { token: pB.json.playerToken });
    assert.equal(loadA.json.loadout.character_skin, 'char_arctic_engineer');
    assert.equal(loadB.json.loadout.character_skin, 'char_vanguard_default');
});

// ---------------------------------------------------------------------------
// Test H — Run, Run-Token Ownership & Leaderboard Isolation
// ---------------------------------------------------------------------------
test('Test H — Run & Leaderboard Isolation: cross-account run hijack rejected, leaderboard hides raw playerId, rename isolated', async () => {
    resetTestState();
    const pA = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'Greenhawk' } });
    const pB = await apiJson('/api/player/session', { method: 'POST', body: { displayName: 'FalconRunB' } });

    const runPayloadA = await createDeterministicRunPayload(pA.json.playerToken, 'cadet');

    // 1. Player B attempts to submit Player A's signed run token -> 403 RUN_OWNERSHIP_MISMATCH!
    const hijack = await apiJson('/api/verify-run', {
        method: 'POST',
        token: pB.json.playerToken,
        body: { ...runPayloadA, playerName: 'FalconRunB' }
    });
    assert.equal(hijack.status, 403);
    assert.equal(hijack.json.error.code, 'RUN_OWNERSHIP_MISMATCH');

    // 2. Player A submits their own run (WITHOUT playerName -> must preserve 'Greenhawk', NOT overwrite with 'Pilot'!)
    const okA = await apiJson('/api/verify-run', {
        method: 'POST',
        token: pA.json.playerToken,
        body: runPayloadA
    });
    assert.equal(okA.status, 200);
    assert.equal(okA.json.playerId, pA.json.playerId);

    // 3. Player B submits their own independent run
    const runPayloadB = await createDeterministicRunPayload(pB.json.playerToken, 'cadet');
    const okB = await apiJson('/api/verify-run', {
        method: 'POST',
        token: pB.json.playerToken,
        body: { ...runPayloadB, playerName: 'FalconRunB' }
    });
    assert.equal(okB.status, 200);
    assert.equal(okB.json.playerId, pB.json.playerId);

    // 4. Public leaderboard NEVER leaks raw internal playerId, and computes isSelf accurately per caller
    const lbAnon = await apiJson('/api/leaderboard?type=global&difficulty=cadet&limit=10');
    assert.equal(lbAnon.status, 200);
    assert.equal(lbAnon.json.leaderboard.length, 2);
    for (const row of lbAnon.json.leaderboard) {
        assert.equal(row.playerId, undefined, 'Public leaderboard must NEVER expose raw playerId');
        assert.equal(row.isSelf, false);
    }

    const lbAsA = await apiJson('/api/leaderboard?type=global&difficulty=cadet&limit=10', { token: pA.json.playerToken });
    assert.equal(lbAsA.status, 200);
    assert.equal(lbAsA.json.leaderboard.filter(r => r.isSelf).length, 1);
    assert.equal(lbAsA.json.playerRank.playerId, pA.json.playerId);

    // 5. Renaming Player B updates ONLY Player B's entry; Player A remains 'Greenhawk'
    await apiJson('/api/player/profile', {
        method: 'PATCH',
        token: pB.json.playerToken,
        body: { displayName: 'RenamedB' }
    });
    const lbAfter = await apiJson('/api/leaderboard?type=global&difficulty=cadet&limit=10');
    const names = lbAfter.json.leaderboard.map(r => r.name).sort();
    assert.deepEqual(names, ['Greenhawk', 'RenamedB']);
});

// ---------------------------------------------------------------------------
// Test I — Concurrent Account Creation
// ---------------------------------------------------------------------------
test('Test I — Concurrent Account Creation: 10 simultaneous unique sessions produce 10 unique playerIds with zero collisions', async () => {
    resetTestState();
    const results = await Promise.all(
        Array.from({ length: 10 }, (_, idx) => apiJson('/api/player/session', {
            method: 'POST',
            body: { displayName: `Greenhawk_${idx}` }
        }))
    );

    const ids = new Set();
    const tokens = new Set();
    for (let i = 0; i < results.length; i++) {
        const r = results[i];
        assert.equal(r.status, 200);
        assert.equal(r.json.isNew, true);
        assert.equal(r.json.profile.displayName, `Greenhawk_${i}`);
        ids.add(r.json.playerId);
        tokens.add(r.json.playerToken);
    }
    assert.equal(ids.size, 10, 'All 10 concurrent sessions must receive unique playerIds');
    assert.equal(tokens.size, 10, 'All 10 concurrent sessions must receive unique tokens');
});

// ---------------------------------------------------------------------------
// Test J — Legacy Compatibility & Production Secret Isolation
// ---------------------------------------------------------------------------
test('Test J — Legacy Compatibility & Prod Secret Hardening: valid v1 token upgrades cleanly; forged DEFAULT_SECRET token rejected in prod', async () => {
    resetTestState();
    // 1. Existing 24-hex legacy player ID (matches production D1 format)
    const legacyPlayerId = 'p_50391699283702a2514609c1';
    await persistentStore.ensurePlayer(legacyPlayerId, 'Greenhawk', 'anonymous');
    seedLocalWallet(legacyPlayerId, 3929);

    const legacyV1Token = await signPlayerToken(legacyPlayerId, 'anonymous', { kid: 'v1', tokenVersion: 1 });
    const vCheck = await verifyPlayerToken(legacyV1Token);
    assert.equal(vCheck.valid, true);
    assert.equal(vCheck.needsUpgrade, true);
    assert.equal(vCheck.payload.playerId, legacyPlayerId);

    // Calling /api/player/session with valid legacy v1 token preserves playerId AND upgrades token to v2
    const upgraded = await apiJson('/api/player/session', {
        method: 'POST',
        token: legacyV1Token,
        body: { displayName: 'Greenhawk' }
    });
    assert.equal(upgraded.status, 200);
    assert.equal(upgraded.json.isNew, false);
    assert.equal(upgraded.json.playerId, legacyPlayerId);
    assert.notEqual(upgraded.json.playerToken, legacyV1Token);
    const vUpgraded = await verifyPlayerToken(upgraded.json.playerToken);
    assert.equal(vUpgraded.valid, true);
    assert.equal(vUpgraded.payload.tokenVersion, 2);
    assert.equal(vUpgraded.payload.playerId, legacyPlayerId);

    // Wallet balance preserved 100%
    const wCheck = await apiJson('/api/player/wallet', { token: upgraded.json.playerToken });
    assert.equal(wCheck.status, 200);
    assert.equal(wCheck.json.wallet.balance, 3929);

    // Revoking sessions also immediately invalidates the legacy v1 token!
    const rev = await apiJson('/api/player/session/revoke', { method: 'POST', token: upgraded.json.playerToken, body: {} });
    assert.equal(rev.status, 200);
    const oldV1AfterRevoke = await apiJson('/api/player/wallet', { token: legacyV1Token });
    assert.equal(oldV1AfterRevoke.status, 401);
    assert.equal(oldV1AfterRevoke.json.error.code, 'SESSION_REVOKED');

    // 2. Production secret hardening: when prod env secret exists, DEFAULT_SECRET-forged tokens MUST fail with 401!
    const forgedWithDefault = await signPlayerToken(legacyPlayerId, 'anonymous', { kid: 'v1', tokenVersion: 1 });
    const prevPepper = process.env.PROMO_CODE_PEPPER;
    const prevEdgeSecret = process.env.ARVAN_EDGE_SECRET;
    try {
        delete process.env.ARVAN_EDGE_SECRET;
        process.env.PROMO_CODE_PEPPER = 'prod_test_pepper_high_entropy_0123456789abcdef';
        assert.equal(isUsingFallbackSecret(), false, 'Production env must NEVER report fallback secret');

        const forgedCheck = await apiJson('/api/player/profile', { token: forgedWithDefault });
        assert.equal(forgedCheck.status, 401, 'DEFAULT_SECRET-forged token must be REJECTED in production');
        assert.equal(forgedCheck.json.error.code, 'INVALID_PLAYER_TOKEN');

        // Also test Arvan encrypted-JSON wrapper for ARVAN_EDGE_SECRET
        process.env.ARVAN_EDGE_SECRET = JSON.stringify({ value: 'arvan_wrapped_secret_9876543210fedcba' });
        assert.equal(isUsingFallbackSecret(), false);
        const prodTok = await signPlayerToken(legacyPlayerId, 'anonymous', { kid: 'v1', sessionVersion: 2 });
        const prodVerify = await verifyPlayerToken(prodTok);
        assert.equal(prodVerify.valid, true);
        assert.equal(prodVerify.payload.playerId, legacyPlayerId);
    } finally {
        if (prevPepper === undefined) delete process.env.PROMO_CODE_PEPPER;
        else process.env.PROMO_CODE_PEPPER = prevPepper;
        if (prevEdgeSecret === undefined) delete process.env.ARVAN_EDGE_SECRET;
        else process.env.ARVAN_EDGE_SECRET = prevEdgeSecret;
    }
});
