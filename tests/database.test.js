// Unit and Integration Tests for PersistentStore and Database Gateway
import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import { PersistentStore } from '../src/server/database.js';
import { LocalRunTokenStore } from '../src/server/security.js';

test('PersistentStore falls back gracefully to local isolate storage when unconfigured', async () => {
    const store = new PersistentStore();
    assert.strictEqual(store.isConfigured(), false);
    
    const runResult = await store.recordVerifiedRun({
        runId: 'r_test_fallback_01',
        challengeId: 'daily-2026-11-23',
        playerId: 'pilot-1',
        expiresAt: Math.floor(Date.now() / 1000) + 900,
        displayName: 'TestPilot',
        distance: 2500,
        coins: 120,
        durationMs: 70000,
        seed: 664642957,
        version: '1.0.0'
    });
    
    assert.strictEqual(runResult.success, true);
    assert.strictEqual(runResult.storage, 'edge_cache');
    assert.strictEqual(typeof runResult.rank, 'number');
});

test('PersistentStore rejects duplicate runId with RUN_ALREADY_CONSUMED', async () => {
    const store = new PersistentStore({ replayStore: new LocalRunTokenStore() });
    
    const runData = {
        runId: 'r_test_dup_01',
        challengeId: 'daily-2026-11-23',
        playerId: 'pilot-dup',
        expiresAt: Math.floor(Date.now() / 1000) + 900,
        displayName: 'DuplicatePilot',
        distance: 1800,
        coins: 90,
        durationMs: 50000
    };
    
    const firstResult = await store.recordVerifiedRun(runData);
    assert.strictEqual(firstResult.success, true);
    
    const secondResult = await store.recordVerifiedRun(runData);
    assert.strictEqual(secondResult.success, false);
    assert.strictEqual(secondResult.code, 'RUN_ALREADY_CONSUMED');
});

test('PersistentStore enforces deterministic multi-tier ranking order', async () => {
    const store = new PersistentStore();
    store.localLeaderboard = []; // Clear for deterministic check
    
    // Pilot A: 2000m, duration 60s
    await store.recordVerifiedRun({ runId: 'r_p1', displayName: 'PilotA', distance: 2000, durationMs: 60000 });
    // Pilot B: 2500m, duration 80s (higher distance -> rank 1)
    await store.recordVerifiedRun({ runId: 'r_p2', displayName: 'PilotB', distance: 2500, durationMs: 80000 });
    // Pilot C: 2000m, duration 45s (equal distance to Pilot A, but lower duration -> Pilot C ranks ahead of Pilot A)
    await store.recordVerifiedRun({ runId: 'r_p3', displayName: 'PilotC', distance: 2000, durationMs: 45000 });
    
    const lb = await store.getLeaderboard({ limit: 10 });
    assert.strictEqual(lb.leaderboard[0].name, 'PilotB'); // 2500m
    assert.strictEqual(lb.leaderboard[1].name, 'PilotC'); // 2000m, 45s
    assert.strictEqual(lb.leaderboard[2].name, 'PilotA'); // 2000m, 60s
});

test('PersistentStore connects to remote Database Gateway when configured and handles 409 rejection', async () => {
    const consumed = new Set();
    
    // Spin up ephemeral test mock gateway server
    const mockServer = http.createServer((req, res) => {
        if (req.url === '/gateway/record-run' && req.method === 'POST') {
            let body = '';
            req.on('data', chunk => { body += chunk; });
            req.on('end', () => {
                const data = JSON.parse(body);
                if (consumed.has(data.runId)) {
                    res.writeHead(409, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ success: false, code: 'RUN_ALREADY_CONSUMED' }));
                }
                consumed.add(data.runId);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ success: true, rank: 3 }));
            });
            return;
        }
        res.writeHead(404);
        res.end();
    });
    
    await new Promise(resolve => mockServer.listen(0, resolve));
    const port = mockServer.address().port;
    const gatewayUrl = `http://localhost:${port}`;
    
    try {
        const storePOP1 = new PersistentStore({ gatewayUrl, gatewayKey: 'test-secret' });
        assert.strictEqual(storePOP1.isConfigured(), true);
        
        const res1 = await storePOP1.recordVerifiedRun({
            runId: 'r_mock_remote_01',
            displayName: 'RemotePilot',
            distance: 3000,
            durationMs: 80000,
            expiresAt: Math.floor(Date.now() / 1000) + 900
        });
        assert.strictEqual(res1.success, true);
        assert.strictEqual(res1.persistent, true);
        assert.strictEqual(res1.storage, 'arvan_dbaas');
        
        // Simulated second Edge POP (independent isolate memory, shared persistent gateway)
        const storePOP2 = new PersistentStore({ gatewayUrl, gatewayKey: 'test-secret' });
        const res2 = await storePOP2.recordVerifiedRun({
            runId: 'r_mock_remote_01',
            displayName: 'RemotePilot',
            distance: 3000,
            durationMs: 80000,
            expiresAt: Math.floor(Date.now() / 1000) + 900
        });
        assert.strictEqual(res2.success, false);
        assert.strictEqual(res2.code, 'RUN_ALREADY_CONSUMED');
        assert.strictEqual(res2.persistent, true);
    } finally {
        await new Promise(resolve => mockServer.close(resolve));
    }
});

test('PersistentStore degrades gracefully to local storage when remote gateway is down', async () => {
    // Unreachable gateway port
    const store = new PersistentStore({ gatewayUrl: 'http://127.0.0.1:59999', timeoutMs: 200 });
    
    const res = await store.recordVerifiedRun({
        runId: 'r_degraded_01',
        displayName: 'DegradedPilot',
        distance: 1200,
        durationMs: 30000,
        expiresAt: Math.floor(Date.now() / 1000) + 900
    });
    
    // Must succeed without throwing an uncaught exception, falling back safely to local POP storage
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.degraded, true);
    assert.strictEqual(res.storage, 'edge_cache');
});
