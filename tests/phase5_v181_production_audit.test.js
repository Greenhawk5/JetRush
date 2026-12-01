import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { simulateRun, RULESET_VERSION } from '../src/shared/SimulationCore.js';
import { loadAiGatewayConfig } from '../src/server/challenges/AIUsageTracker.js';
import { ChallengeGenerator } from '../src/server/challenges/ChallengeGenerator.js';
import { ChallengeRepository } from '../src/server/challenges/ChallengeRepository.js';
import { DailyChallengeService } from '../src/server/challenges/DailyChallengeService.js';
import { handleRequest } from '../src/server/worker.js';
import { setValidationLogSilent } from '../src/server/security.js';

setValidationLogSilent(true);

const mockAudio = {
    init() {}, unlock() {}, stopAllGameplayLoops() {}, startThrust() {}, stopThrust() {},
    setMusicState() {}, playUiWhoosh() {}, playExplosion() {}, playZapperBuzz() {},
    playCoin() {}, playWallSmash() {}, playPlayerHurt() {}, playMachineGunShot() {},
    playMissileWarn() {}, playMissileLaunch() {}, playLaserCharge() {}, playLaserFire() {},
    playScientistPanic() {}, playScientistHit() {}, playNewRecord() {}
};
const mockParticles = {
    clear() {}, update() {}, spawn() {}, spawnExplosion() {}, spawnCoinPickup() {},
    spawnJetpackFlame() {}, spawnShellCasing() {}, spawnMuzzleFlash() {}, spawnFloorSpark() {},
    spawnBullets() {}, spawnBulletImpact() {}
};

test('Blocker #1 Regression: slow /api/run/start resolving AFTER IntroSequence locks session STILL attaches token and submits', async () => {
    const storeMap = new Map();
    globalThis.localStorage = {
        getItem: k => storeMap.get(k) || null,
        setItem: (k, v) => storeMap.set(k, String(v)),
        removeItem: k => storeMap.delete(k),
        clear: () => storeMap.clear()
    };

    let resolveStartResp = null;
    let verifyHeaders = null;
    let verifyBody = null;
    const origFetch = globalThis.fetch;

    try {
        globalThis.fetch = async (url, init = {}) => {
            const u = String(url);
            if (u.includes('/api/player/session')) {
                return {
                    ok: true,
                    json: async () => ({ success: true, playerId: 'p_reg_01', playerToken: 'p_reg_01.sig' })
                };
            }
            if (u.includes('/api/daily-challenge')) {
                return { ok: false, json: async () => ({}) };
            }
            if (u.includes('/api/leaderboard')) {
                return { ok: true, json: async () => ({ success: true, leaderboard: [], source: 'cloudflare_d1' }) };
            }
            if (u.includes('/api/run/start')) {
                // Deliberately resolve AFTER IntroSequence finishes!
                return new Promise(resolve => { resolveStartResp = resolve; });
            }
            if (u.includes('/api/verify-run')) {
                verifyHeaders = init.headers;
                verifyBody = JSON.parse(init.body);
                return {
                    ok: true,
                    json: async () => ({
                        success: true,
                        verified: true,
                        distance: verifyBody.claimedDistance,
                        coins: verifyBody.claimedCoins,
                        rank: 1
                    })
                };
            }
            return { ok: false, json: async () => ({}) };
        };

        const gs = new GameSession(mockAudio, mockParticles);
        const startPromise = gs.startRun({ skipIntro: false, mode: 'daily' });
        const expectedDaily = gs._computeLocalDailyChallengeMeta();

        // Advance through full IntroSequence BEFORE /api/run/start resolves
        const input = {
            isThrusting: false,
            consumePause() { return false; },
            consumeEscape() { return false; },
            consumeAllPresses() {},
            consumeJustPressed() { return false; },
            consumeKeyboardStart() { return false; }
        };
        let introTicks = 0;
        while (gs.state === SessionState.INTRO && introTicks < 200) {
            gs.update(1 / 60, input);
            introTicks++;
        }
        assert.equal(gs.state, SessionState.PLAYING);
        assert.equal(gs._runSessionLocked, true);
        assert.equal(gs.activeRunToken, null);

        // Now resolve /api/run/start with matching daily seed AFTER lock
        resolveStartResp({
            ok: true,
            json: async () => ({
                success: true,
                run: {
                    token: 'signed_slow_token',
                    runId: 'r_slow_01',
                    seed: expectedDaily.seed,
                    rulesetVersion: RULESET_VERSION
                },
                challenge: { challengeId: expectedDaily.id, seed: expectedDaily.seed }
            })
        });
        await startPromise;

        assert.equal(gs.activeRunToken, 'signed_slow_token', 'Slow /api/run/start must attach token when seed matches');
        assert.equal(gs.isPracticeMode, false);

        // Play until death and submit
        let playTicks = 0;
        while (gs.state === SessionState.PLAYING && playTicks < 3600) {
            input.isThrusting = (playTicks % 40) < 15;
            gs.update(1 / 60, input);
            playTicks++;
        }
        assert.equal(gs.state, SessionState.DEAD);
        await gs.verifyRunOnEdge();

        assert.ok(verifyBody, 'verify-run must be called');
        assert.equal(verifyBody.token, 'signed_slow_token');
        assert.equal(verifyHeaders['X-Player-Token'], 'p_reg_01.sig');
        assert.equal(gs.validationBadge.verified, true);
    } finally {
        globalThis.fetch = origFetch;
    }
});

test('Blocker #1 Parity: GameSession + IntroSequence matches SimulationCore.simulateRun across all 3 difficulties', async () => {
    const origFetch = globalThis.fetch;
    try {
        globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
        for (const diff of ['cadet', 'pilot', 'ace']) {
            const gs = new GameSession(mockAudio, mockParticles);
            gs.setDifficulty(diff);
            const expectedDaily = gs._computeLocalDailyChallengeMeta();
            await gs.startRun({ skipIntro: false, mode: 'daily' });

            const input = {
                isThrusting: false,
                consumePause() { return false; },
                consumeEscape() { return false; },
                consumeAllPresses() {},
                consumeJustPressed() { return false; },
                consumeKeyboardStart() { return false; }
            };
            let t = 0;
            while (gs.state === SessionState.INTRO && t < 200) { gs.update(1 / 60, input); t++; }
            while (gs.state === SessionState.PLAYING && t < 3600) {
                input.isThrusting = (t % 35) < 12;
                gs.update(1 / 60, input);
                t++;
            }
            const replay = gs.replayRecorder.exportPayload();
            const sim = simulateRun({ seed: expectedDaily.seed, difficulty: diff, replay });
            assert.equal(sim.died, true);
            assert.equal(sim.deathTick, replay.totalTicks - 1);
            assert.equal(sim.distanceMeters, gs.distanceMeters);
            assert.equal(sim.coinsCollected, gs.coinsCollected);
        }
    } finally {
        globalThis.fetch = origFetch;
    }
});

test('Blocker #2 Regression: AI_MAX_OUTPUT_TOKENS=1024 is honored and reasoning exhaustion is classified with 0 retries', async () => {
    const cfg = loadAiGatewayConfig({ apiKey: 'test-key', maxOutputTokens: 1024 });
    assert.equal(cfg.maxOutputTokens, 1024, '1024 token budget must NOT be clamped down to 300');

    const capped = loadAiGatewayConfig({ apiKey: 'test-key', maxOutputTokens: 9999 });
    assert.equal(capped.maxOutputTokens, 2048);

    let calls = 0;
    let sentMaxTokens = null;
    const gen = new ChallengeGenerator({
        config: cfg,
        fetchImpl: async (_url, init) => {
            calls++;
            sentMaxTokens = JSON.parse(init.body).max_tokens;
            return new Response(JSON.stringify({
                choices: [{
                    finish_reason: 'length',
                    message: { content: '', reasoning_content: 'Thinking too long...' }
                }],
                usage: { prompt_tokens: 130, completion_tokens: 1024, total_tokens: 1154 }
            }), { status: 200 });
        }
    });

    const res = await gen.generateNarrative('2026-11-26');
    assert.equal(calls, 1, 'Must never retry reasoning exhaustion');
    assert.equal(sentMaxTokens, 1024);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'AI_REASONING_TOKEN_EXHAUSTED');
});

test('Stage H Concurrency: 50x simultaneous daily challenge calls trigger at most 1 AI Gateway request', async () => {
    let aiCalls = 0;
    const repo = new ChallengeRepository(null);
    const generator = new ChallengeGenerator({
        config: loadAiGatewayConfig({ apiKey: 'mock-key', maxOutputTokens: 1024 }),
        fetchImpl: async () => {
            aiCalls++;
            await new Promise(r => setTimeout(r, 20));
            return new Response(JSON.stringify({
                model: 'DeepSeek-V4.1-Flash',
                choices: [{
                    finish_reason: 'stop',
                    message: {
                        content: JSON.stringify({
                            title: 'CONCURRENCY GUARD TEST',
                            description: 'Fifty simultaneous requests coalesce cleanly.',
                            flavor_text: 'Zero duplicate AI spend.'
                        })
                    }
                }],
                usage: { prompt_tokens: 120, completion_tokens: 60, total_tokens: 180 }
            }), { status: 200 });
        }
    });
    const service = new DailyChallengeService({ repository: repo, generator });

    const all50 = await Promise.all(
        Array.from({ length: 50 }, () => service.getTodayChallenge({ utcDate: '2026-11-28', bypassCache: true }))
    );
    assert.equal(aiCalls, 1);
    for (const ch of all50) {
        assert.equal(ch.title, 'CONCURRENCY GUARD TEST');
        assert.equal(ch.seed, all50[0].seed);
    }
});

test('Stage C/I Security & Release Integrity: SQLi inputs rejected safely, rollback bundles preserved, zero diagnostic routes', async () => {
    const sqliLb = await handleRequest(new Request("https://example.com/api/leaderboard?type=global&difficulty=pilot';DROP TABLE players;--"), '');
    assert.equal(sqliLb.status, 200);

    const auditRoute = await handleRequest(new Request('https://example.com/api/edge-runtime-audit'), '');
    assert.equal(auditRoute.status, 404, 'Diagnostic route must remain 404');

    for (const rel of ['dist/bundle.v1.6.1-release.js', 'dist/bundle.v1.7.0-release.js', 'dist/bundle.v1.8.0-release.js']) {
        assert.ok(fs.existsSync(path.resolve(rel)), `${rel} rollback artifact must remain preserved`);
    }
});

