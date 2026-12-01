// Jet Rush v2.3.0 — Procedural Randomness, Mode Separation & Run Diversity Statistical Tests

import test from 'node:test';
import assert from 'node:assert/strict';

import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { SpawnDirector } from '../src/client/systems/SpawnDirector.js';
import { SpawnValidator } from '../src/client/systems/SpawnValidator.js';
import { simulateRun, RULESET_VERSION } from '../src/shared/SimulationCore.js';
import { getAuthoritativeDailyChallenge, sessionStore, setValidationLogSilent } from '../src/server/security.js';
import { handleRequest } from '../src/server/worker.js';

setValidationLogSilent(true);

function createSilentProxy() {
    return new Proxy({}, { get: () => () => {} });
}

test('Normal Mode vs Daily Challenge: consecutive Normal runs get unique crypto seeds; Daily Challenge is deterministic per UTC date', async () => {
    sessionStore.reset();
    const dailyA = getAuthoritativeDailyChallenge('2026-11-26');
    const dailyB = getAuthoritativeDailyChallenge('2026-11-26');
    const dailyNext = getAuthoritativeDailyChallenge('2026-11-27');

    // 1. Daily Challenge deterministic for same date, distinct for different dates
    assert.equal(dailyA.seed, dailyB.seed);
    assert.notEqual(dailyA.seed, dailyNext.seed);

    // 2. Server /api/run/start: mode='standard' issues distinct random seeds; mode='daily' issues shared daily seed
    const stdSeeds = new Set();
    for (let i = 0; i < 6; i++) {
        const resp = await handleRequest(new Request('https://jet-rush.test/api/run/start', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'ar-real-ip': `10.77.0.${i + 1}` },
            body: JSON.stringify({ difficulty: 'pilot', mode: 'standard' })
        }), '');
        assert.equal(resp.status, 200);
        const j = await resp.json();
        assert.equal(j.run.mode, 'standard');
        assert.equal(j.run.rulesetVersion, RULESET_VERSION);
        stdSeeds.add(j.run.seed);
    }
    assert.equal(stdSeeds.size, 6, '6 consecutive Normal Mode starts must receive 6 distinct seeds');

    const d1 = await (await handleRequest(new Request('https://jet-rush.test/api/run/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ar-real-ip': '10.77.1.1' },
        body: JSON.stringify({ difficulty: 'pilot', mode: 'daily' })
    }), '')).json();
    const d2 = await (await handleRequest(new Request('https://jet-rush.test/api/run/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ar-real-ip': '10.77.1.2' },
        body: JSON.stringify({ difficulty: 'pilot', mode: 'daily' })
    }), '')).json();
    assert.equal(d1.run.seed, d2.run.seed, 'Daily Challenge must issue identical seed to all players on same UTC date');
    assert.equal(stdSeeds.has(d1.run.seed), false, 'Normal Mode must not reuse Daily Challenge seed');
});

test('GameSession.startRun: Normal Mode resets RNG with fresh seed on every restart; Daily Challenge uses shared daily seed', () => {
    const session = new GameSession(createSilentProxy(), createSilentProxy());
    const dailySeed = session._computeLocalDailyChallengeMeta().seed;

    const seenSeeds = new Set();
    for (let i = 0; i < 8; i++) {
        session.startRun({ skipIntro: true, mode: 'standard' });
        assert.equal(session.activeRunMode, 'standard');
        assert.notEqual(session.activeRunSeed, dailySeed, 'Normal Mode must never accidentally reuse Daily Challenge seed');
        seenSeeds.add(session.activeRunSeed);
    }
    assert.equal(seenSeeds.size, 8, '8 consecutive Normal Mode starts must generate 8 distinct seeds');

    // Explicit Daily Challenge mode uses deterministic daily seed
    session.startRun({ skipIntro: true, mode: 'daily' });
    assert.equal(session.activeRunMode, 'daily');
    assert.equal(session.activeRunSeed, dailySeed);
});

test('Client GameSession <-> Server SimulationCore bit-for-bit parity with 4 isolated PRNG streams (RULESET 2.3.0-r1)', () => {
    const testSeeds = [104729, 998244353, 2147483647, 42424242];
    const toggles = [15, 42, 78, 120, 165, 210, 260, 320, 390, 460];

    for (const seed of testSeeds) {
        const session = new GameSession(createSilentProxy(), createSilentProxy());
        session.setDifficulty('pilot');
        session.state = SessionState.PLAYING;
        session.distancePx = 0;
        session.distanceMeters = 0;
        session.coinsCollected = 0;
        session.sessionDuration = 0;
        session.player.reset();
        session.replayRecorder.reset();
        session.spawnDirector.reset(seed, 'pilot');
        session.powerUpManager.reset(seed, 'pilot');
        session.vehicleManager.reset(seed, 'pilot');
        session._prevThrusting = false;
        session._simTick = 0;
        session.entities.zappers = [];
        session.entities.missiles = [];
        session.entities.lasers = [];
        session.entities.coins = [];
        session.entities.powerUpPickups = [];
        session.entities.vehiclePickups = [];

        const toggleSet = new Set(toggles);
        let thrust = false;
        const inp = {
            isThrusting: false,
            consumePause() { return false; },
            consumeEscape() { return false; },
            consumeJustPressed() { return false; },
            consumeAllPresses() {}
        };
        for (let t = 0; t < 1500 && session.state === SessionState.PLAYING; t++) {
            if (toggleSet.has(t)) thrust = !thrust;
            inp.isThrusting = thrust;
            session.update(1 / 60, inp);
        }

        const replay = session.replayRecorder.exportPayload();
        const serverSim = simulateRun({ seed, difficulty: 'pilot', replay });
        assert.equal(serverSim.distanceMeters, session.distanceMeters, `Distance parity mismatch on seed ${seed}`);
        assert.equal(serverSim.coinsCollected, session.coinsCollected, `Coins parity mismatch on seed ${seed}`);
        assert.equal(serverSim.died, session.state !== SessionState.PLAYING, `Death parity mismatch on seed ${seed}`);

        // Replaying the same seed again must produce identical output
        const serverSim2 = simulateRun({ seed, difficulty: 'pilot', replay });
        assert.equal(serverSim2.distanceMeters, serverSim.distanceMeters);
        assert.equal(serverSim2.coinsCollected, serverSim.coinsCollected);
        assert.equal(serverSim2.deathTick, serverSim.deathTick);
    }
});

test('Statistical Run Diversity & Collision Safety Census across 50 independent Normal Mode runs (100,000 m)', () => {
    const runCount = 50;
    const openingFingerprints = new Set();
    const obstacleTypeCounts = { horizontal: 0, vertical: 0, diagonal: 0, rotating: 0 };
    let totalZappers = 0;
    let totalCoinFormations = 0;
    let coinHazardOverlaps = 0;
    let backToBackSameObstacle = 0;
    let totalObstaclePairs = 0;

    for (let r = 0; r < runCount; r++) {
        const seed = ((r + 1) * 2654435761) >>> 0;
        const dir = new SpawnDirector(seed, 'pilot');
        const entities = { zappers: [], missiles: [], lasers: [], coins: [], powerUpPickups: [], vehiclePickups: [], scientists: [] };

        let distPx = 0;
        const dt = 1 / 60;
        const first3Types = [];
        let prevType = null;

        // Simulate 2,000m (24,000 px) per run
        while (distPx < 24000) {
            const distM = Math.floor(distPx / 12);
            const speed = 350 + Math.min(1, distM / 3000) * 350;
            const dx = speed * dt;
            distPx += dx;

            const prevZLen = entities.zappers.length;
            dir.update(dt, distPx, distM, speed, entities);

            // Track newly spawned zappers & verify collision safety against all active coins
            for (let z = prevZLen; z < entities.zappers.length; z++) {
                const zap = entities.zappers[z];
                totalZappers++;
                const tKey = String(zap.type || '').toLowerCase();
                obstacleTypeCounts[tKey] = (obstacleTypeCounts[tKey] || 0) + 1;
                if (first3Types.length < 3) first3Types.push(`${zap.type}@${Math.round(zap.y / 40)}`);
                if (prevType !== null) {
                    totalObstaclePairs++;
                    if (prevType === zap.type) backToBackSameObstacle++;
                }
                prevType = zap.type;
                for (let c = 0; c < entities.coins.length; c++) {
                    if (!SpawnValidator.isCircleClearOfZapper(entities.coins[c].x, entities.coins[c].y, entities.coins[c].radius || 10, zap, 24.0)) {
                        coinHazardOverlaps++;
                    }
                }
            }

            // Scroll & prune offscreen entities
            for (let i = entities.zappers.length - 1; i >= 0; i--) {
                entities.zappers[i].x -= dx;
                if (entities.zappers[i].x < -200) entities.zappers.splice(i, 1);
            }
            for (let i = entities.coins.length - 1; i >= 0; i--) {
                entities.coins[i].x -= dx;
                if (entities.coins[i].x < -80) entities.coins.splice(i, 1);
            }
            entities.missiles.length = 0;
            entities.lasers.length = 0;
        }

        totalCoinFormations += dir.formationsSpawnedCount;
        openingFingerprints.add(first3Types.join('|'));
    }

    // 1. High opening sequence diversity across 50 runs (>= 40 distinct 3-obstacle openings out of 50!)
    assert.ok(openingFingerprints.size >= 40, `Expected >= 40 unique opening sequences across 50 runs, got ${openingFingerprints.size}`);

    // 2. All 4 obstacle categories well-represented (no missing category)
    assert.ok(obstacleTypeCounts.horizontal > 100, 'Horizontal zappers must be well represented');
    assert.ok(obstacleTypeCounts.vertical > 100, 'Vertical zappers must be well represented');
    assert.ok(obstacleTypeCounts.diagonal > 100, 'Diagonal zappers must be well represented');
    assert.ok(obstacleTypeCounts.rotating > 50, 'Rotating zappers must be well represented');

    // 3. Anti-repetition check: consecutive identical obstacle type stays well below 50%
    const repeatRatio = backToBackSameObstacle / Math.max(1, totalObstaclePairs);
    assert.ok(repeatRatio < 0.45, `Consecutive obstacle repeat ratio (${(repeatRatio * 100).toFixed(1)}%) too high`);

    // 4. Zero coin-inside-obstacle overlaps across 100,000m
    assert.equal(coinHazardOverlaps, 0, 'Zero coins may overlap zappers across 100,000m');

    // 5. Balanced spawn density (avg zappers & coin formations per 2,000m run within healthy bounds)
    const avgZappersPerRun = totalZappers / runCount;
    const avgFormationsPerRun = totalCoinFormations / runCount;
    assert.ok(avgZappersPerRun >= 25 && avgZappersPerRun <= 95, `Avg zappers/2000m (${avgZappersPerRun.toFixed(1)}) out of balance range`);
    assert.ok(avgFormationsPerRun >= 6 && avgFormationsPerRun <= 25, `Avg coin formations/2000m (${avgFormationsPerRun.toFixed(1)}) out of balance range`);
});
