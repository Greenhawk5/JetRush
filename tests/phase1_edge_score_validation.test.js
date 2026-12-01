import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { CONSTANTS } from '../src/client/config/constants.js';
import { ParticleSystem } from '../src/client/engine/ParticleSystem.js';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import {
    RULESET_VERSION,
    REPLAY_LIMITS,
    ReplayRecorder,
    validateReplayPayload,
    simulateRun
} from '../src/shared/SimulationCore.js';
import {
    signRunToken,
    verifyRunToken,
    generateRandomHex,
    sessionStore,
    startRateLimiter,
    verifyRateLimiter,
    setValidationLogSilent,
    validationLogs,
    validateRunSubmission
} from '../src/server/security.js';
import { persistentStore } from '../src/server/database.js';
import { handleRequest } from '../src/server/worker.js';

setValidationLogSilent(true);

class MockAudioManager {
    constructor() { this.isMuted = false; }
    init() {}
    unlock() {}
    startThrust() {}
    stopThrust() {}
    stopAllGameplayLoops() {}
    setMusicState() {}
    playUiWhoosh() {}
    playUiClick() {}
    playUiPause() {}
    playCoin() {}
    playMissileWarning() {}
    playMissileLaunch() {}
    playZapperBuzz() {}
    playExplosion() {}
    playLaserCharge() {}
    playLaserStart() {}
    playLaserStop() {}
    playPlayerHurt() {}
    playPlayerLand() {}
    playFootstep() {}
    playWallSmash() {}
    playNewRecord() {}
}

class MockInputManager {
    constructor() {
        this.isThrusting = false;
        this.justPressed = false;
        this.keyboardJustPressed = false;
        this.pauseRequested = false;
        this.clickTarget = null;
    }
    consumeJustPressed() { const v = this.justPressed; this.justPressed = false; return v; }
    consumeKeyboardStart() { const v = this.keyboardJustPressed; this.keyboardJustPressed = false; return v; }
    consumePause() { const v = this.pauseRequested; this.pauseRequested = false; return v; }
    consumeClick() { const v = this.clickTarget; this.clickTarget = null; return v; }
    consumeAllPresses() { this.justPressed = false; this.keyboardJustPressed = false; this.isThrusting = false; this.clickTarget = null; }
}

function makeReq(pathname, method = 'GET', bodyObj = null, headers = {}) {
    const reqHeaders = { 'ar-real-ip': '10.0.0.1', ...headers };
    const init = { method, headers: reqHeaders };
    if (bodyObj !== null) {
        if (typeof bodyObj === 'string') {
            init.body = bodyObj;
        } else {
            reqHeaders['content-type'] = 'application/json';
            init.body = JSON.stringify(bodyObj);
        }
    }
    return new Request(`https://jet-rush.alifaniani-w4asp.arvanedge.ir${pathname}`, init);
}

/**
 * Generates a real deterministic run using the actual client GameSession (with skipIntro or full intro)
 * and a realistic thrust pattern until lethal collision.
 */
function playClientSessionToDeath({ seed, difficulty, withPause = false, thrustPattern = 'sine' }) {
    const audio = new MockAudioManager();
    const particles = new ParticleSystem(150);
    const session = new GameSession(audio, particles);
    session.difficulty = difficulty;
    session.diffConfig = session.diffConfig;
    session.setDifficulty(difficulty);
    session.dailyChallenge = { id: 'daily-parity', seed, rules: { description: 'parity' } };

    // Start synchronously without network wait by setting seed and calling startRun({ skipIntro: true })
    session.startRun({ skipIntro: true });
    session.spawnDirector.reset(seed, difficulty);
    session.powerUpManager.reset(seed, difficulty);
    session.vehicleManager.reset(seed, difficulty);
    session.replayRecorder.reset();

    const input = new MockInputManager();
    const dt = CONSTANTS.FIXED_DELTA;
    let tick = 0;

    while (session.state === SessionState.PLAYING && tick < 20000) {
        if (withPause && tick === 120) {
            input.pauseRequested = true;
            session.update(dt, input);
            assert.equal(session.state, SessionState.PAUSED);
            input.pauseRequested = true;
            session.update(dt, input);
            assert.equal(session.state, SessionState.PLAYING);
        }

        if (thrustPattern === 'sine') {
            input.isThrusting = (tick % 36) < 16;
        } else if (thrustPattern === 'low') {
            input.isThrusting = (tick % 60) < 12;
        } else {
            input.isThrusting = (tick % 24) < 18;
        }

        session.update(dt, input);
        tick++;
    }

    return {
        distanceMeters: session.distanceMeters,
        coinsCollected: session.coinsCollected,
        deathCause: session.lastDeathCause,
        replay: session.replayRecorder.exportPayload(),
        died: session.state === SessionState.DEAD || session.state === SessionState.GAMEOVER
    };
}

function findPlayableReplay({ seed, difficulty, minTicks = 120 }) {
    for (const pattern of ['sine', 'low', 'high']) {
        const res = playClientSessionToDeath({ seed, difficulty, thrustPattern: pattern });
        if (res.died && res.replay.totalTicks >= minTicks) {
            return res;
        }
    }
    return playClientSessionToDeath({ seed, difficulty, thrustPattern: 'sine' });
}

test('Phase 1 Parity: GameSession + ReplayRecorder matches SimulationCore.simulateRun bit-for-bit across difficulties and pause', () => {
    const cases = [
        { seed: 3515476515, difficulty: 'cadet', withPause: false, thrustPattern: 'sine' },
        { seed: 3515476515, difficulty: 'pilot', withPause: true, thrustPattern: 'sine' },
        { seed: 89417231, difficulty: 'ace', withPause: false, thrustPattern: 'low' },
        { seed: 42424242, difficulty: 'pilot', withPause: false, thrustPattern: 'high' }
    ];

    for (const c of cases) {
        const clientRun = playClientSessionToDeath(c);
        assert.equal(clientRun.died, true, `Client run must reach lethal collision for ${JSON.stringify(c)}`);

        const serverSim = simulateRun({
            seed: c.seed,
            difficulty: c.difficulty,
            replay: clientRun.replay
        });

        assert.equal(serverSim.died, true, 'Server simulation must detect identical death');
        assert.equal(serverSim.deathTick, clientRun.replay.totalTicks - 1, 'Death tick must match final recorded tick');
        assert.equal(serverSim.deathCause, clientRun.deathCause, 'Death cause must match');
        assert.equal(serverSim.distanceMeters, clientRun.distanceMeters, 'Distance meters must match bit-for-bit');
        assert.equal(serverSim.coinsCollected, clientRun.coinsCollected, 'Coins collected must match bit-for-bit');
    }
});

test('Phase 1 E2E: /api/run/start -> deterministic play -> /api/verify-run returns authoritative server score (daily & standard)', async () => {
    startRateLimiter.reset();
    verifyRateLimiter.reset();

    for (const mode of ['daily', 'standard']) {
        const startRes = await handleRequest(makeReq('/api/run/start', 'POST', { difficulty: 'pilot', mode }, { 'ar-real-ip': '10.1.0.1' }), '');
        assert.equal(startRes.status, 200);
        const startJson = await startRes.json();
        assert.equal(startJson.success, true);
        assert.ok(startJson.run.token);
        assert.ok(Number.isInteger(startJson.run.seed));
        assert.equal(startJson.run.rulesetVersion, RULESET_VERSION);
        assert.equal(startJson.run.gameVersion, CONSTANTS.GAME_VERSION);

        // Generate a quick lethal replay (< 1.5s clock tolerance) or backdate a signed token for long runs
        const clientRun = findPlayableReplay({ seed: startJson.run.seed, difficulty: 'pilot', minTicks: 10 });
        // For fast unit test execution without sleeping 10s, issue a backdated v3 token with the same seed when totalTicks > 90
        let verifyToken = startJson.run.token;
        let verifyRunId = startJson.run.runId;
        let verifyChallengeId = startJson.challenge.challengeId;
        if (clientRun.replay.totalTicks > 80) {
            const nowSec = Math.floor(Date.now() / 1000);
            const issuedAtMs = Date.now() - 120000;
            verifyRunId = `r_${generateRandomHex(16)}`;
            const payload = {
                runId: verifyRunId,
                nonce: `n_${generateRandomHex(16)}`,
                issuedAt: nowSec - 120,
                issuedAtMs,
                expiresAt: nowSec + 780,
                challengeId: verifyChallengeId,
                challengeSeed: startJson.run.seed,
                seed: startJson.run.seed,
                difficulty: 'pilot',
                mode,
                gameVersion: CONSTANTS.GAME_VERSION,
                rulesetVersion: RULESET_VERSION,
                tokenVersion: 3
            };
            sessionStore.registerIssued(payload);
            verifyToken = await signRunToken(payload, 'v1');
        }

        const verifyRes = await handleRequest(makeReq('/api/verify-run', 'POST', {
            token: verifyToken,
            runId: verifyRunId,
            challengeId: verifyChallengeId,
            difficulty: 'pilot',
            gameVersion: CONSTANTS.GAME_VERSION,
            rulesetVersion: RULESET_VERSION,
            claimedDistance: clientRun.distanceMeters,
            claimedCoins: clientRun.coinsCollected,
            playerName: 'Phase1Tester',
            replay: clientRun.replay
        }, { 'ar-real-ip': '10.1.0.1' }), '');

        assert.equal(verifyRes.status, 200);
        const verJson = await verifyRes.json();
        assert.equal(verJson.verified, true);
        assert.equal(verJson.authoritative, true);
        assert.equal(verJson.distance, clientRun.distanceMeters);
        assert.equal(verJson.coins, clientRun.coinsCollected);
        assert.equal(verJson.validationDetails.deterministicReplayVerified, true);
    }
});

test('Phase 1 Security: Rejects inflated scores, legacy score-only payloads, god-mode replays, and non-terminated runs', async () => {
    startRateLimiter.reset();
    verifyRateLimiter.reset();

    const seed = 3515476515;
    const validRun = findPlayableReplay({ seed, difficulty: 'pilot', minTicks: 100 });

    async function makeSessionToken(overrides = {}) {
        const nowSec = Math.floor(Date.now() / 1000);
        const runId = `r_${generateRandomHex(16)}`;
        const payload = {
            runId,
            nonce: `n_${generateRandomHex(16)}`,
            issuedAt: nowSec - 120,
            issuedAtMs: Date.now() - 120000,
            expiresAt: nowSec + 780,
            challengeId: 'daily-2026-11-25',
            challengeSeed: seed,
            seed,
            difficulty: 'pilot',
            mode: 'daily',
            gameVersion: CONSTANTS.GAME_VERSION,
            rulesetVersion: RULESET_VERSION,
            tokenVersion: 3,
            ...overrides
        };
        sessionStore.registerIssued(payload);
        const token = await signRunToken(payload, 'v1');
        return { token, payload };
    }

    // 1. Inflated claimedDistance -> 422 SCORE_MISMATCH
    {
        const { token, payload } = await makeSessionToken();
        const res = await handleRequest(makeReq('/api/verify-run', 'POST', {
            token,
            runId: payload.runId,
            challengeId: payload.challengeId,
            difficulty: 'pilot',
            gameVersion: CONSTANTS.GAME_VERSION,
            rulesetVersion: RULESET_VERSION,
            distance: validRun.distanceMeters + 5000,
            coins: validRun.coinsCollected,
            replay: validRun.replay
        }, { 'ar-real-ip': '10.2.0.1' }), '');
        assert.equal(res.status, 422);
        const j = await res.json();
        assert.equal(j.error.code, 'SCORE_MISMATCH');
    }

    // 2. Legacy score-only submission without replay -> 400 REPLAY_REQUIRED
    {
        const { token, payload } = await makeSessionToken();
        const res = await handleRequest(makeReq('/api/verify-run', 'POST', {
            token,
            runId: payload.runId,
            challengeId: payload.challengeId,
            difficulty: 'pilot',
            distance: 500,
            coins: 20,
            durationSeconds: 20
        }, { 'ar-real-ip': '10.2.0.2' }), '');
        assert.equal(res.status, 400);
        const j = await res.json();
        assert.equal(j.error.code, 'REPLAY_REQUIRED');
    }

    // 3. God-mode / collision-bypass replay with post-death ticks -> 422 IMPOSSIBLE_GAMEPLAY
    {
        const { token, payload } = await makeSessionToken();
        const godReplay = {
            ...validRun.replay,
            totalTicks: validRun.replay.totalTicks + 60
        };
        const res = await handleRequest(makeReq('/api/verify-run', 'POST', {
            token,
            runId: payload.runId,
            challengeId: payload.challengeId,
            difficulty: 'pilot',
            replay: godReplay
        }, { 'ar-real-ip': '10.2.0.3' }), '');
        assert.equal(res.status, 422);
        const j = await res.json();
        assert.equal(j.error.code, 'IMPOSSIBLE_GAMEPLAY');
    }

    // 4. Truncated non-death replay -> 422 IMPOSSIBLE_GAMEPLAY
    {
        const { token, payload } = await makeSessionToken();
        const truncReplay = {
            version: 1,
            tickRate: 60,
            totalTicks: Math.max(10, Math.floor(validRun.replay.totalTicks / 2)),
            initialThrust: validRun.replay.initialThrust,
            toggles: validRun.replay.toggles.filter(t => t < Math.floor(validRun.replay.totalTicks / 2))
        };
        const res = await handleRequest(makeReq('/api/verify-run', 'POST', {
            token,
            runId: payload.runId,
            challengeId: payload.challengeId,
            difficulty: 'pilot',
            replay: truncReplay
        }, { 'ar-real-ip': '10.2.0.4' }), '');
        assert.equal(res.status, 422);
        const j = await res.json();
        assert.equal(j.error.code, 'IMPOSSIBLE_GAMEPLAY');
    }

    // 5. Forged wall-clock duration (speed-hack / fast-forward) -> 400 TIMING_VIOLATION
    {
        const nowSec = Math.floor(Date.now() / 1000);
        const { token, payload } = await makeSessionToken({ issuedAt: nowSec, issuedAtMs: Date.now() });
        const longReplay = { version: 1, tickRate: 60, totalTicks: 600, initialThrust: false, toggles: [] }; // 10s
        const res = await handleRequest(makeReq('/api/verify-run', 'POST', {
            token,
            runId: payload.runId,
            challengeId: payload.challengeId,
            difficulty: 'pilot',
            replay: longReplay
        }, { 'ar-real-ip': '10.2.0.5' }), '');
        assert.equal(res.status, 400);
        const j = await res.json();
        assert.equal(j.error.code, 'TIMING_VIOLATION');
    }

    // 6. Out-of-order and duplicate toggle ticks -> 400 INVALID_REPLAY_EVENTS
    {
        const bad1 = validateReplayPayload({ version: 1, tickRate: 60, totalTicks: 100, initialThrust: false, toggles: [20, 10] });
        assert.equal(bad1.valid, false);
        assert.equal(bad1.error, 'INVALID_REPLAY_EVENTS');

        const bad2 = validateReplayPayload({ version: 1, tickRate: 60, totalTicks: 100, initialThrust: false, toggles: [20, 20] });
        assert.equal(bad2.valid, false);
        assert.equal(bad2.error, 'INVALID_REPLAY_EVENTS');

        const bad3 = validateReplayPayload({ version: 1, tickRate: 60, totalTicks: 100, initialThrust: false, toggles: [100] });
        assert.equal(bad3.valid, false);
        assert.equal(bad3.error, 'INVALID_REPLAY_EVENTS');
    }

    // 7. Unknown kid / downgraded tokenVersion / mismatched rulesetVersion -> rejected
    {
        const { payload } = await makeSessionToken({ tokenVersion: 2 });
        const oldToken = await signRunToken(payload, 'v1');
        const resOld = await handleRequest(makeReq('/api/verify-run', 'POST', {
            token: oldToken,
            runId: payload.runId,
            challengeId: payload.challengeId,
            replay: validRun.replay
        }, { 'ar-real-ip': '10.2.0.6' }), '');
        assert.equal(resOld.status, 401);

        const { token: validTok, payload: p2 } = await makeSessionToken();
        const [pB64, sB64] = validTok.split('.');
        const obj = JSON.parse(Buffer.from(pB64, 'base64url').toString('utf8'));
        obj.kid = 'v999';
        const badKidTok = `${Buffer.from(JSON.stringify(obj)).toString('base64url')}.${sB64}`;
        const resKid = await handleRequest(makeReq('/api/verify-run', 'POST', {
            token: badKidTok,
            runId: p2.runId,
            challengeId: p2.challengeId,
            replay: validRun.replay
        }, { 'ar-real-ip': '10.2.0.7' }), '');
        assert.equal(resKid.status, 401);
        const jKid = await resKid.json();
        assert.equal(jKid.error.code, 'INVALID_KEY_ID');
    }
});

test('Phase 1 Replay & Concurrency: Blocks duplicate, expired, re-probed, and 10x concurrent submissions', async () => {
    startRateLimiter.reset();
    verifyRateLimiter.reset();

    const seed = 3515476515;
    const validRun = findPlayableReplay({ seed, difficulty: 'pilot', minTicks: 100 });
    const nowSec = Math.floor(Date.now() / 1000);
    const runId = `r_${generateRandomHex(16)}`;
    const payload = {
        runId,
        nonce: `n_${generateRandomHex(16)}`,
        issuedAt: nowSec - 120,
        issuedAtMs: Date.now() - 120000,
        expiresAt: nowSec + 780,
        challengeId: 'daily-2026-11-25',
        challengeSeed: seed,
        seed,
        difficulty: 'pilot',
        mode: 'daily',
        gameVersion: CONSTANTS.GAME_VERSION,
        rulesetVersion: RULESET_VERSION,
        tokenVersion: 3
    };
    sessionStore.registerIssued(payload);
    const token = await signRunToken(payload, 'v1');

    // 10 concurrent submissions for the exact same session
    const requests = Array.from({ length: 10 }, (_, idx) =>
        handleRequest(makeReq('/api/verify-run', 'POST', {
            token,
            runId,
            challengeId: payload.challengeId,
            difficulty: 'pilot',
            gameVersion: CONSTANTS.GAME_VERSION,
            rulesetVersion: RULESET_VERSION,
            playerName: `Concurrent${idx}`,
            replay: validRun.replay
        }, { 'ar-real-ip': `10.3.0.${idx + 1}` }), '')
    );
    const responses = await Promise.all(requests);
    const statuses = responses.map(r => r.status).sort((a, b) => a - b);
    assert.equal(statuses.filter(s => s === 200).length, 1, `Exactly 1 concurrent submission must succeed, got ${statuses}`);
    assert.equal(statuses.filter(s => s === 409).length, 9, `All 9 duplicate concurrent submissions must return 409, got ${statuses}`);

    // Re-probing a rejected session is permanently blocked with 409 RUN_ALREADY_REJECTED
    const badRunId = `r_${generateRandomHex(16)}`;
    const badPayload = { ...payload, runId: badRunId, nonce: `n_${generateRandomHex(16)}` };
    sessionStore.registerIssued(badPayload);
    const badToken = await signRunToken(badPayload, 'v1');

    const r1 = await handleRequest(makeReq('/api/verify-run', 'POST', {
        token: badToken,
        runId: badRunId,
        challengeId: badPayload.challengeId,
        difficulty: 'pilot',
        distance: 999999,
        replay: validRun.replay
    }, { 'ar-real-ip': '10.3.1.1' }), '');
    assert.equal(r1.status, 422);

    const r2 = await handleRequest(makeReq('/api/verify-run', 'POST', {
        token: badToken,
        runId: badRunId,
        challengeId: badPayload.challengeId,
        difficulty: 'pilot',
        replay: validRun.replay
    }, { 'ar-real-ip': '10.3.1.2' }), '');
    assert.equal(r2.status, 409);
    const j2 = await r2.json();
    assert.equal(j2.error.code, 'RUN_ALREADY_REJECTED');

    // Expired session -> 403 RUN_TOKEN_EXPIRED
    const expPayload = { ...payload, runId: `r_${generateRandomHex(16)}`, issuedAt: nowSec - 2000, issuedAtMs: Date.now() - 2000000, expiresAt: nowSec - 10 };
    const expToken = await signRunToken(expPayload, 'v1');
    const rExp = await handleRequest(makeReq('/api/verify-run', 'POST', {
        token: expToken,
        runId: expPayload.runId,
        challengeId: expPayload.challengeId,
        replay: validRun.replay
    }, { 'ar-real-ip': '10.3.1.3' }), '');
    assert.equal(rExp.status, 403);
    const jExp = await rExp.json();
    assert.equal(jExp.error.code, 'RUN_TOKEN_EXPIRED');
});

test('Phase 1 Runtime, Rate Limit, HTTP Hygiene & Zero Client Secret Leakage', async () => {
    startRateLimiter.reset();
    verifyRateLimiter.reset();

    // Malformed JSON -> 400
    const rBadJson = await handleRequest(makeReq('/api/verify-run', 'POST', '{not-json', { 'ar-real-ip': '10.4.0.1' }), '');
    assert.equal(rBadJson.status, 400);

    // Oversized body > 64KB without Content-Length -> 413
    const hugeBody = JSON.stringify({ pad: 'x'.repeat(70000) });
    const rHuge = await handleRequest(makeReq('/api/verify-run', 'POST', hugeBody, { 'ar-real-ip': '10.4.0.2' }), '');
    assert.equal(rHuge.status, 413);

    // Wrong HTTP method -> 405
    const rMethod = await handleRequest(makeReq('/api/verify-run', 'GET', null, { 'ar-real-ip': '10.4.0.3' }), '');
    assert.equal(rMethod.status, 405);

    // Unknown /api/* -> 404 JSON
    const rNotFound = await handleRequest(makeReq('/api/nonexistent', 'GET', null, { 'ar-real-ip': '10.4.0.4' }), '');
    assert.equal(rNotFound.status, 404);

    // /api/edge-runtime-audit disabled in production -> 404
    const rAudit = await handleRequest(makeReq('/api/edge-runtime-audit', 'GET', null, { 'ar-real-ip': '10.4.0.5' }), '');
    assert.equal(rAudit.status, 404);

    // Rate limiting on /api/verify-run -> 21st request returns 429 + Retry-After
    for (let i = 0; i < 20; i++) {
        const r = await handleRequest(makeReq('/api/verify-run', 'POST', {}, { 'ar-real-ip': '10.4.9.9' }), '');
        assert.notEqual(r.status, 429);
    }
    const rLimited = await handleRequest(makeReq('/api/verify-run', 'POST', {}, { 'ar-real-ip': '10.4.9.9' }), '');
    assert.equal(rLimited.status, 429);
    assert.ok(parseInt(rLimited.headers.get('Retry-After'), 10) >= 1);

    // Client HTML & INLINED_CLIENT_JS must never contain server signing secrets
    const distHtml = fs.readFileSync(path.resolve('dist/index.html'), 'utf8');
    assert.equal(distHtml.includes('arvan_jet_rush_sec_'), false, 'dist/index.html must not contain server secret');
    assert.equal(distHtml.includes('ARVAN_EDGE_SECRET'), false, 'dist/index.html must not reference server secret');
});

test('Phase 1 Performance Benchmark: 60Hz deterministic replay executes well within Edge CPU budget', () => {
    const benchmarks = [];
    for (const ticks of [600, 3600, 10800, 36000]) {
        const toggles = [];
        for (let t = 15; t < ticks; t += 20) toggles.push(t);
        const res = simulateRun({
            seed: 3515476515,
            difficulty: 'pilot',
            replay: { version: 1, tickRate: 60, totalTicks: ticks, initialThrust: false, toggles }
        });
        benchmarks.push({ ticks, ticksSimulated: res.ticksSimulated, simulationMs: res.simulationMs });
        assert.ok(res.simulationMs < 200, `Replay of ${ticks} ticks took ${res.simulationMs}ms (>200ms limit)`);
    }
    console.log('[PHASE 1 BENCHMARK]', JSON.stringify(benchmarks));
});

