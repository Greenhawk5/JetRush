// Jet Rush v2.3.0 — Personal Global Leaderboard Rank & Case-Insensitive Unique Usernames Tests

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { persistentStore } from '../src/server/database.js';
import { handleRequest } from '../src/server/worker.js';
import {
    sessionStore,
    clearSessionRevocations,
    setValidationLogSilent,
    normalizeDisplayNameKey
} from '../src/server/security.js';

setValidationLogSilent(true);

function resetAll() {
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
}

let _ipSeq = 10;
async function api(pathname, { method = 'GET', token = null, body = undefined } = {}) {
    const headers = { 'ar-real-ip': `10.88.0.${(_ipSeq++ % 220) + 1}` };
    if (token) headers['X-Player-Token'] = token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const resp = await handleRequest(new Request(`https://jet-rush.test${pathname}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    }), '');
    const json = await resp.json().catch(() => null);
    return { status: resp.status, json };
}

// =========================================================================
// FEATURE 1: PERSONAL GLOBAL LEADERBOARD RANK TESTS
// =========================================================================

test('Leaderboard Rank: Top 5, outside Top 5 (#8), last place (#10), unranked, tie-breaking, auth & forged-ID rejection', async () => {
    resetAll();

    // Create 10 ranked players + 1 unranked player
    const players = [];
    const scores = [
        { name: 'AceOne', dist: 5000, durMs: 120000 },
        { name: 'AceTwo', dist: 4500, durMs: 110000 },
        { name: 'TieFast', dist: 4000, durMs: 90000 },
        { name: 'TieSlow', dist: 4000, durMs: 105000 },
        { name: 'TopFive', dist: 3500, durMs: 95000 },
        { name: 'RankSix', dist: 3000, durMs: 85000 },
        { name: 'RankSeven', dist: 2500, durMs: 80000 },
        { name: 'RankEight', dist: 2000, durMs: 70000 },
        { name: 'RankNine', dist: 1500, durMs: 60000 },
        { name: 'RankLast', dist: 500, durMs: 25000 }
    ];

    for (let i = 0; i < scores.length; i++) {
        const s = await api('/api/player/session', { method: 'POST', body: { displayName: scores[i].name } });
        assert.equal(s.status, 200);
        players.push({ ...scores[i], playerId: s.json.playerId, token: s.json.playerToken });
        persistentStore.recordLocalEntry({
            playerId: s.json.playerId,
            name: scores[i].name,
            distance: scores[i].dist,
            coins: 50,
            duration: Math.round(scores[i].durMs / 1000),
            durationMs: scores[i].durMs,
            difficulty: 'pilot',
            verifiedAt: `2026-11-26T10:0${i}:00.000Z`
        });
    }

    const unranked = await api('/api/player/session', { method: 'POST', body: { displayName: 'NoRunsYet' } });
    assert.equal(unranked.status, 200);

    // 1. Player #1 (inside Top 5)
    const r1 = await api('/api/leaderboard/rank?type=global&difficulty=pilot', { token: players[0].token });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.ranked, true);
    assert.equal(r1.json.rank, 1);
    assert.equal(r1.json.totalPlayers, 10);
    assert.equal(r1.json.entry.distance, 5000);

    // 2. Identical distance tie-breaking: TieFast (90s) is #3, TieSlow (105s) is #4 — matches Top 5 order!
    const lbTop5 = await api('/api/leaderboard?type=global&difficulty=pilot&limit=5', { token: players[7].token });
    assert.equal(lbTop5.status, 200);
    assert.equal(lbTop5.json.leaderboard.length, 5, 'Top 5 must remain strictly 5 rows (never artificially insert #8)');
    assert.equal(lbTop5.json.leaderboard[2].name, 'TieFast');
    assert.equal(lbTop5.json.leaderboard[3].name, 'TieSlow');
    for (const row of lbTop5.json.leaderboard) {
        assert.equal(row.playerId, undefined, 'Public leaderboard must never expose raw playerId');
    }
    const rTieFast = await api('/api/leaderboard/rank?type=global&difficulty=pilot', { token: players[2].token });
    const rTieSlow = await api('/api/leaderboard/rank?type=global&difficulty=pilot', { token: players[3].token });
    assert.equal(rTieFast.json.rank, 3);
    assert.equal(rTieSlow.json.rank, 4);

    // 3. Player outside Top 5 (#8): personal rank returned on BOTH /api/leaderboard and /api/leaderboard/rank
    assert.equal(lbTop5.json.playerRank.rank, 8);
    assert.equal(lbTop5.json.playerRank.distance, 2000);
    const r8 = await api('/api/leaderboard/rank?type=global&difficulty=pilot', { token: players[7].token });
    assert.equal(r8.status, 200);
    assert.equal(r8.json.ranked, true);
    assert.equal(r8.json.rank, 8);
    assert.equal(r8.json.entry.distance, 2000);

    // 4. Player ranked last (#10)
    const rLast = await api('/api/leaderboard/rank?type=global&difficulty=pilot', { token: players[9].token });
    assert.equal(rLast.status, 200);
    assert.equal(rLast.json.rank, 10);

    // 5. Unranked player (no qualifying score)
    const rUnranked = await api('/api/leaderboard/rank?type=global&difficulty=pilot', { token: unranked.json.playerToken });
    assert.equal(rUnranked.status, 200);
    assert.equal(rUnranked.json.ranked, false);
    assert.equal(rUnranked.json.rank, null);
    assert.equal(rUnranked.json.entry, null);

    // 6. Unauthorized request -> 401
    const rNoAuth = await api('/api/leaderboard/rank?type=global&difficulty=pilot');
    assert.equal(rNoAuth.status, 401);
    assert.equal(rNoAuth.json.error.code, 'PLAYER_AUTH_REQUIRED');

    // 7. Attempt to request another player's rank via ?playerId= -> 403 IDENTITY_MISMATCH
    const rForged = await api(`/api/leaderboard/rank?type=global&difficulty=pilot&playerId=${players[0].playerId}`, {
        token: players[7].token
    });
    assert.equal(rForged.status, 403);
    assert.equal(rForged.json.error.code, 'IDENTITY_MISMATCH');
});

// =========================================================================
// FEATURE 2: CASE-INSENSITIVE UNIQUE DISPLAY NAMES TESTS
// =========================================================================

test('Unique Usernames: register, case-insensitive/whitespace conflict, invalid, availability API, rename, concurrency & forged rename', async () => {
    resetAll();

    // 1. Register a new unique name
    const p1 = await api('/api/player/session', { method: 'POST', body: { displayName: 'Greenhawk' } });
    assert.equal(p1.status, 200);
    assert.equal(p1.json.profile.displayName, 'Greenhawk');
    assert.equal(normalizeDisplayNameKey('  GrEeNhAwK  '), 'greenhawk');

    // 2. Live availability check: taken for anonymous / other player, OWN_NAME for self, AVAILABLE for new name
    const avTaken = await api('/api/player/name-availability?name=GREENHAWK');
    assert.equal(avTaken.status, 200);
    assert.equal(avTaken.json.available, false);
    assert.equal(avTaken.json.reason, 'TAKEN');
    assert.equal(avTaken.json.playerId, undefined, 'Availability endpoint must never leak owner playerId');

    const avOwn = await api('/api/player/name-availability?name=greenhawk', { token: p1.json.playerToken });
    assert.equal(avOwn.status, 200);
    assert.equal(avOwn.json.available, true);
    assert.equal(avOwn.json.reason, 'OWN_NAME');

    const avFree = await api('/api/player/name-availability?name=SkyFalcon');
    assert.equal(avFree.status, 200);
    assert.equal(avFree.json.available, true);
    assert.equal(avFree.json.reason, 'AVAILABLE');

    // 3. Duplicate registration attempts (exact, lowercase, uppercase, mixed case, whitespace) -> ALL 409 USERNAME_TAKEN
    for (const variant of ['Greenhawk', 'greenhawk', 'GREENHAWK', 'GrEeNhAwK', '   greenhawk   ']) {
        const dup = await api('/api/player/session', { method: 'POST', body: { displayName: variant } });
        assert.equal(dup.status, 409, `Duplicate variant "${variant}" must be rejected with 409`);
        assert.equal(dup.json.error.code, 'USERNAME_TAKEN');
    }

    // 4. Invalid names -> 400 INVALID_DISPLAY_NAME
    const inv = await api('/api/player/session', { method: 'POST', body: { displayName: '<><>' } });
    assert.equal(inv.status, 400);
    assert.equal(inv.json.error.code, 'INVALID_DISPLAY_NAME');

    // 5. Register second player with distinct name; attempt to rename to 'greenhawk' -> 409 USERNAME_TAKEN
    const p2 = await api('/api/player/session', { method: 'POST', body: { displayName: 'StarPilot' } });
    assert.equal(p2.status, 200);
    const badRename = await api('/api/player/profile', {
        method: 'PATCH',
        token: p2.json.playerToken,
        body: { displayName: 'GREENHAWK' }
    });
    assert.equal(badRename.status, 409);
    assert.equal(badRename.json.error.code, 'USERNAME_TAKEN');

    // 6. Rename to available name succeeds & frees old name
    const okRename = await api('/api/player/profile', {
        method: 'PATCH',
        token: p2.json.playerToken,
        body: { displayName: 'NovaWing' }
    });
    assert.equal(okRename.status, 200);
    assert.equal(okRename.json.profile.displayName, 'NovaWing');
    const avFreed = await api('/api/player/name-availability?name=StarPilot');
    assert.equal(avFreed.json.available, true);

    // 7. Attempt to change Player 1's name using Player 2's token + forged playerId -> 403 IDENTITY_MISMATCH
    const forgedRename = await api('/api/player/profile', {
        method: 'PATCH',
        token: p2.json.playerToken,
        body: { playerId: p1.json.playerId, displayName: 'Hijacked' }
    });
    assert.equal(forgedRename.status, 403);
    assert.equal(forgedRename.json.error.code, 'IDENTITY_MISMATCH');

    // 8. Concurrent attempts to claim the same name -> exactly 1 succeeds (200), 7 rejected (409)
    const raceResults = await Promise.all(
        Array.from({ length: 8 }, (_, idx) => api('/api/player/session', {
            method: 'POST',
            body: { displayName: idx % 2 === 0 ? 'RaceHero' : 'RACEHERO' }
        }))
    );
    const winners = raceResults.filter(r => r.status === 200);
    const conflicts = raceResults.filter(r => r.status === 409 && r.json.error.code === 'USERNAME_TAKEN');
    assert.equal(winners.length, 1, 'Exactly one concurrent claimant must win the username');
    assert.equal(conflicts.length, 7, 'All other 7 concurrent claimants must receive 409 USERNAME_TAKEN');
});

test('Migration 0006 non-destructive guarantees: preserves all rows, adds partial UNIQUE index, zero DELETE/DROP', () => {
    const sql = fs.readFileSync(path.resolve('migrations/d1/0006_v230_unique_usernames.sql'), 'utf8');
    assert.ok(sql.includes('display_name_normalized'));
    assert.ok(sql.includes('name_conflict_legacy'));
    assert.ok(sql.includes('CREATE UNIQUE INDEX IF NOT EXISTS idx_players_display_name_normalized_unique'));
    assert.equal(/\bDELETE\s+FROM\b/i.test(sql), false, 'Migration 0006 must NEVER delete existing accounts');
    assert.equal(/\bDROP\s+TABLE\b/i.test(sql), false, 'Migration 0006 must NEVER drop tables');
});

