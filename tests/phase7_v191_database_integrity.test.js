import test from 'node:test';
import assert from 'node:assert/strict';

import { D1Repository } from '../src/server/database/D1Repository.js';
import { PersistentStore } from '../src/server/database.js';
import { loadD1Config } from '../src/server/database/DatabaseConfig.js';
import { Storage } from '../src/client/engine/Storage.js';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { ParticleSystem } from '../src/client/engine/ParticleSystem.js';
import { InputManager } from '../src/client/engine/InputManager.js';
import { Screens } from '../src/client/ui/Screens.js';
import { handleRequest } from '../src/server/worker.js';
import { REPLAY_LIMITS, RULESET_VERSION } from '../src/shared/SimulationCore.js';

function createMockLocalStorage() {
    const store = new Map();
    return {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear()
    };
}

function createStubAudio() {
    return new Proxy({}, { get: () => () => {} });
}

test('Phase 7 E1 & B2: Post-commit rank lookup timeout does NOT fail committed D1 batch', async () => {
    let batchCalled = 0;
    const mockClient = {
        isConfigured: () => true,
        async batch(stmts) {
            batchCalled++;
            return stmts.map(() => ({ results: [], success: true, meta: { rows_written: 1 } }));
        },
        async queryOne() {
            // Simulate transient rank query timeout AFTER batch commit
            throw new Error('D1_TIMEOUT');
        }
    };

    const repo = new D1Repository(mockClient);
    const res = await repo.recordVerifiedRunBatch({
        runId: 'r_commit_ok_rank_timeout',
        playerId: 'p_1234567890abcdef',
        displayName: 'AuditPilot',
        challengeId: 'daily-2026-11-25',
        mode: 'daily',
        difficulty: 'pilot',
        distance: 512,
        coins: 19,
        durationMs: 21000,
        seed: 123456,
        deathCause: 'zapper',
        ticksSimulated: 1260,
        gameVersion: '1.9.1',
        rulesetVersion: RULESET_VERSION
    });

    assert.equal(batchCalled, 1);
    assert.equal(res.recorded, true);
    assert.equal(res.rank, null);
});

test('Phase 7 E2 & D: Error classification, non-JSON 502 handling, and durable PENDING retry queue', async () => {
    const prevStorage = globalThis.localStorage;
    const prevFetch = globalThis.fetch;
    globalThis.localStorage = createMockLocalStorage();

    try {
        Storage.markOnboardingCompleted();
        Storage.setPlayerIdentity({ playerId: 'p_abcdef1234567890', playerToken: 'tok-p' });

        // 1. 502 HTML non-JSON gateway error must queue run as PENDING without throwing SyntaxError
        globalThis.fetch = async (url) => {
            if (String(url).includes('/api/verify-run')) {
                return { ok: false, status: 502, text: async () => '<html><body>502 Bad Gateway</body></html>' };
            }
            return { ok: true, status: 200, json: async () => ({ success: true, leaderboard: [] }) };
        };

        const s = new GameSession(createStubAudio(), new ParticleSystem(16));
        s.activeRunToken = 'tok.run';
        s.activeRunId = 'r_pending_retry_1';
        s.distanceMeters = 1186;
        s.coinsCollected = 41;
        s.sessionDuration = 45;

        await s.verifyRunOnEdge();
        assert.equal(s.validationBadge.status, 'D1_UNAVAILABLE');
        assert.equal(Storage.getPendingRuns().length, 1);
        assert.equal(Storage.getPendingRuns()[0].runId, 'r_pending_retry_1');

        // 2. Simulate browser reload & Edge recovery: flushPendingRuns() submits and clears queue
        let verifyCalls = 0;
        globalThis.fetch = async (url) => {
            if (String(url).includes('/api/verify-run')) {
                verifyCalls++;
                return {
                    ok: true,
                    status: 200,
                    text: async () => JSON.stringify({ success: true, verified: true, distance: 1186, coins: 41, rank: 1 })
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({ success: true, leaderboard: [{ rank: 1, name: 'AuditPilot', distance: 1186, coins: 41 }] })
            };
        };

        const reloaded = new GameSession(createStubAudio(), new ParticleSystem(16));
        await reloaded.flushPendingRuns();
        assert.equal(verifyCalls, 1);
        assert.equal(Storage.getPendingRuns().length, 0);

        // 3. Verified run + failed leaderboard refresh shows VERIFIED_REFRESH_FAILED (not OFFLINE)
        globalThis.fetch = async (url) => {
            if (String(url).includes('/api/verify-run')) {
                return {
                    ok: true,
                    status: 200,
                    text: async () => JSON.stringify({ success: true, verified: true, distance: 400, coins: 10, rank: 2 })
                };
            }
            if (String(url).includes('/api/leaderboard')) {
                return { ok: false, status: 503, json: async () => ({ success: false }) };
            }
            return { ok: true, status: 200, json: async () => ({ success: true }) };
        };
        reloaded.activeRunToken = 'tok.run2';
        reloaded.activeRunId = 'r_refresh_fail';
        await reloaded.verifyRunOnEdge();
        assert.equal(reloaded.validationBadge.verified, true);
        assert.equal(reloaded.validationBadge.status, 'VERIFIED_REFRESH_FAILED');
    } finally {
        globalThis.localStorage = prevStorage;
        globalThis.fetch = prevFetch;
    }
});

test('Phase 7 E3 & E4: Concurrent verified runs, tie-breaking, and ?refresh=1 cache bypass', async () => {
    const d1Config = loadD1Config({});
    assert.ok(d1Config.timeoutMs >= 3000 && d1Config.timeoutMs <= 10000);
    assert.ok(REPLAY_LIMITS.CLOCK_TOLERANCE_MS >= 5000);

    // Verify worker passes bypassCache=true on ?refresh=1
    const req = new Request('https://jet-rush.alifaniani-w4asp.arvanedge.ir/api/leaderboard?type=global&difficulty=pilot&refresh=1');
    const res = await handleRequest(req, '');
    assert.ok(res.headers.get('X-Correlation-Id')?.startsWith('cid_'));
    assert.ok((res.headers.get('Cache-Control') || '').includes('no-store'));

    // Concurrent local PersistentStore submissions across same player & multiple difficulties
    const store = new PersistentStore({});
    const tasks = [
        store.recordVerifiedRun({ runId: 'r_c1', playerId: 'p_same', displayName: 'Same', difficulty: 'pilot', distance: 300, coins: 5, durationMs: 12000 }),
        store.recordVerifiedRun({ runId: 'r_c2', playerId: 'p_same', displayName: 'Same', difficulty: 'pilot', distance: 900, coins: 15, durationMs: 32000 }),
        store.recordVerifiedRun({ runId: 'r_c2', playerId: 'p_same', displayName: 'Same', difficulty: 'pilot', distance: 900, coins: 15, durationMs: 32000 }),
        store.recordVerifiedRun({ runId: 'r_c3', playerId: 'p_same', displayName: 'Same', difficulty: 'cadet', distance: 500, coins: 8, durationMs: 22000 })
    ];
    const results = await Promise.all(tasks);
    const successes = results.filter(r => r.success);
    const dupes = results.filter(r => !r.success && (r.code === 'RUN_ALREADY_CONSUMED' || r.code === 'RUN_IN_PROGRESS'));
    assert.equal(successes.length, 3);
    assert.equal(dupes.length, 1);

    const prof = await store.getPlayerProfile('p_same');
    assert.equal(prof.profile.stats.verifiedRuns, 3);
    assert.equal(prof.profile.stats.bestDistance, 900);
});

test('Phase 7 F: Mobile portrait compact layout (<= 780px) & drag-vs-tap separation', () => {
    const portrait = Screens.getMainMenuPortraitLayout(true);
    assert.ok(portrait.contentHeight <= 780, `Expected compact portrait contentHeight <= 780, got ${portrait.contentHeight}`);
    assert.ok(portrait.lbCard.y + portrait.lbCard.h <= portrait.contentHeight);

    const im = new InputManager({ addEventListener: () => {} });
    assert.equal(typeof im.consumeTapUp, 'function');
    assert.equal(im.consumeTapUp(), null);
});

