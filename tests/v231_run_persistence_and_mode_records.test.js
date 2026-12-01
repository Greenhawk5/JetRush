// Jet Rush v2.3.1 — Run Persistence, Token Timing, Onboarding Recovery & Per-Mode All-Time Records Tests

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { CONSTANTS } from '../src/client/config/constants.js';
import {
    Storage,
    createEmptyModeRecords,
    normalizeModeRecords,
    normalizeRunMode,
    normalizeDifficultyMode
} from '../src/client/engine/Storage.js';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { Screens } from '../src/client/ui/Screens.js';
import { i18n } from '../src/client/i18n/I18n.js';
import { simulateRun, RULESET_VERSION } from '../src/shared/SimulationCore.js';
import { persistentStore } from '../src/server/database.js';
import { D1Repository } from '../src/server/database/D1Repository.js';
import { handleRequest } from '../src/server/worker.js';
import { sessionStore, clearSessionRevocations, setValidationLogSilent } from '../src/server/security.js';

setValidationLogSilent(true);

const mockAudio = {
    init() {}, unlock() {}, stopAllGameplayLoops() {}, startThrust() {}, stopThrust() {},
    setMusicState() {}, playUiWhoosh() {}, playUiClick() {}, playExplosion() {}, playZapperBuzz() {},
    playCoin() {}, playWallSmash() {}, playPlayerHurt() {}, playMachineGunShot() {},
    playMissileWarn() {}, playMissileLaunch() {}, playLaserCharge() {}, playLaserFire() {},
    playScientistPanic() {}, playScientistHit() {}, playNewRecord() {}, playPlayerLand() {},
    playFootstep() {}, playPlayerSlide() {}
};

const mockParticles = {
    clear() {}, update() {}, render() {}, spawn() {}, spawnExplosion() {}, spawnCoinPickup() {},
    spawnJetpackFlame() {}, spawnShellCasing() {}, spawnMuzzleFlash() {}, spawnFloorSpark() {},
    spawnBullets() {}, spawnBulletImpact() {}, spawnGroundHit() {}
};

function installMockStorage() {
    const store = new Map();
    const prev = globalThis.localStorage;
    globalThis.localStorage = {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: k => store.delete(k),
        clear: () => store.clear()
    };
    return {
        store,
        restore() {
            globalThis.localStorage = prev;
        }
    };
}

function resetServerState() {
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

let _ipCounter = 20;
async function workerApi(pathname, { method = 'GET', token = null, body = undefined } = {}) {
    const headers = { 'ar-real-ip': `10.99.0.${(_ipCounter++ % 220) + 1}` };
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

function createInputStub() {
    return {
        isThrusting: false,
        consumePause() { return false; },
        consumeEscape() { return false; },
        consumeAllPresses() {},
        consumeJustPressed() { return false; },
        consumeKeyboardStart() { return false; }
    };
}

function createMockCtx(drawnTexts = []) {
    return {
        save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
        beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, arcTo() {}, quadraticCurveTo() {},
        ellipse() {}, rect() {}, roundRect() {}, clip() {},
        fill() {}, stroke() {}, fillRect() {}, strokeRect() {},
        fillText(t) { drawnTexts.push(String(t)); },
        drawImage() {}, setLineDash() {},
        createLinearGradient() { return { addColorStop() {} }; },
        createRadialGradient() { return { addColorStop() {} }; },
        measureText(t) { return { width: String(t || '').length * 7 }; },
        font: '12px sans-serif', direction: 'ltr', textAlign: 'left', textBaseline: 'alphabetic',
        fillStyle: '#fff', strokeStyle: '#fff', lineWidth: 1, globalAlpha: 1,
        globalCompositeOperation: 'source-over', imageSmoothingEnabled: true
    };
}

function driveRunUntilDeath({ seed, difficulty = 'pilot', maxTicks = 3600 }) {
    // Generate a 100% deterministic valid replay matching simulateRun
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
    try {
        const gs = new GameSession(mockAudio, mockParticles);
        gs.setDifficulty(difficulty);
        gs.startRun({ skipIntro: true, mode: 'standard' });
        gs.activeRunSeed = seed;
        gs.spawnDirector.reset(seed, difficulty);
        gs.powerUpManager.reset(seed, difficulty);
        gs.vehicleManager.reset(seed, difficulty);
        gs.projectileManager.reset(seed);
        gs.scientistManager.reset(seed);
        gs.entities.scientists = gs.scientistManager.scientists;
        const input = createInputStub();
        let t = 0;
        while (gs.state === SessionState.PLAYING && t < maxTicks) {
            input.isThrusting = (t % 38) < 14;
            gs.update(1 / 60, input);
            t++;
        }
        const replay = gs.replayRecorder.exportPayload();
        const sim = simulateRun({ seed, difficulty, replay });
        assert.equal(sim.died, true);
        return {
            replay,
            distanceMeters: sim.distanceMeters,
            coinsCollected: sim.coinsCollected,
            durationSeconds: Math.max(1, Math.round(replay.totalTicks / 60))
        };
    } finally {
        globalThis.fetch = prevFetch;
    }
}

// =========================================================================
// 1. INCIDENT A — SLOW NORMAL MODE /api/run/start + ONBOARDING RECOVERY
// =========================================================================

test('Incident A: Normal Mode waits smoothly at HANDOFF so slow /api/run/start (>1.5s) attaches serverSeed + token before simTick=0', async () => {
    const ls = installMockStorage();
    const origFetch = globalThis.fetch;
    const origDateNow = Date.now;
    let fakeNow = origDateNow();
    Date.now = () => fakeNow;
    resetServerState();

    let resolveStart = null;
    let verifyPayload = null;
    let verifyStatus = null;

    try {
        // Real backend-backed fetch with controlled delayed /api/run/start
        globalThis.fetch = async (url, init = {}) => {
            const u = String(url);
            if (u.includes('/api/run/start')) {
                return new Promise(resolve => {
                    resolveStart = async () => {
                        const res = await workerApi('/api/run/start', {
                            method: 'POST',
                            token: init.headers && init.headers['X-Player-Token'],
                            body: JSON.parse(init.body)
                        });
                        resolve({
                            ok: res.status >= 200 && res.status < 300,
                            status: res.status,
                            json: async () => res.json
                        });
                    };
                });
            }
            const parsed = new URL(u, 'https://jet-rush.test');
            const headersObj = init.headers || {};
            const res = await handleRequest(new Request(`https://jet-rush.test${parsed.pathname}${parsed.search}`, {
                method: init.method || 'GET',
                headers: { 'ar-real-ip': '10.99.55.1', ...headersObj },
                body: init.body
            }), '');
            const text = await res.text();
            if (parsed.pathname === '/api/verify-run') {
                verifyPayload = JSON.parse(init.body);
                verifyStatus = res.status;
            }
            return {
                ok: res.ok,
                status: res.status,
                text: async () => text,
                json: async () => JSON.parse(text)
            };
        };

        const gs = new GameSession(mockAudio, mockParticles);
        const onboardRes = await gs.completeOnboarding('موز');
        assert.equal(onboardRes.success, true);
        assert.ok(gs.playerToken, 'Player token must exist after onboarding');

        // Enable real-browser HANDOFF await behavior in Node test harness
        gs._forceAwaitStartInTest = true;

        const startPromise = gs.startRun({ skipIntro: false, mode: 'standard' });
        const clientInitialSeed = gs.activeRunSeed;
        const input = createInputStub();

        // Advance well past IntroSequence completion (~1.44s = 87 ticks) up to 110 ticks BEFORE /api/run/start resolves
        for (let i = 0; i < 110; i++) {
            fakeNow += 1000 / 60;
            gs.update(1 / 60, input);
        }
        assert.equal(gs.state, SessionState.INTRO, 'Must hold cleanly at HANDOFF while Normal Mode /api/run/start is still in flight');
        assert.equal(gs._runSessionLocked, false, 'Simulation must not lock before serverSeed attaches');
        assert.equal(gs.activeRunToken, null);

        // Now resolve delayed /api/run/start (simulating >1.8s Arvan Edge latency)
        assert.ok(resolveStart, 'fetch(/api/run/start) must have been initiated');
        await resolveStart();
        await startPromise;

        assert.notEqual(gs.activeRunSeed, clientInitialSeed, 'Server random seed should replace pre-flight client seed before simTick=0');
        assert.ok(gs.activeRunToken, 'Signed Normal Mode run token must be attached');
        assert.equal(gs.isPracticeMode, false);

        // Next update transitions into PLAYING with _simTick=0
        fakeNow += 1000 / 60;
        gs.update(1 / 60, input);
        assert.equal(gs.state, SessionState.PLAYING);
        assert.equal(gs._runSessionLocked, true);

        // Play until death (advancing fake wall clock alongside 60Hz ticks to match real browser elapsed time)
        let ticks = 0;
        while (gs.state === SessionState.PLAYING && ticks < 3600) {
            input.isThrusting = (ticks % 40) < 14;
            fakeNow += 1000 / 60;
            gs.update(1 / 60, input);
            ticks++;
        }
        assert.equal(gs.state, SessionState.DEAD);
        fakeNow += 500;
        await gs.verifyRunOnEdge();

        assert.ok(verifyPayload, '/api/verify-run must be submitted after delayed start');
        assert.equal(verifyStatus, 200, '/api/verify-run must return 200 OK');
        assert.equal(gs.validationBadge.verified, true);
        assert.equal(gs.validationBadge.status, 'VERIFIED');
        assert.ok(gs.getModeBestDistance('standard', 'pilot') > 0, 'Standard/Pilot record must persist');
        assert.equal(gs.getModeBestDistance('daily', 'pilot'), 0, 'Daily/Pilot record must stay 0');

        const profileCheck = await workerApi('/api/player/records', { method: 'GET', token: gs.playerToken });
        assert.equal(profileCheck.status, 200);
        assert.equal(profileCheck.json.modeRecords.standard.pilot, gs.distanceMeters);
        assert.equal(profileCheck.json.modeRecords.daily.pilot, 0);
    } finally {
        Date.now = origDateNow;
        globalThis.fetch = origFetch;
        ls.restore();
    }
});

test('Incident A: Transient onboarding /api/player/session failure self-heals on first startRun() and recovers 401/503 start errors', async () => {
    const ls = installMockStorage();
    const origFetch = globalThis.fetch;
    resetServerState();

    let sessionFailuresRemaining = 5; // Constructor init (1+2 retries) + Onboarding's 2 retry attempts transiently fail with 503
    let start503Injected = false;

    try {
        globalThis.fetch = async (url, init = {}) => {
            const parsed = new URL(String(url), 'https://jet-rush.test');
            if (parsed.pathname === '/api/player/session' && sessionFailuresRemaining > 0) {
                sessionFailuresRemaining--;
                return {
                    ok: false,
                    status: 503,
                    json: async () => ({ success: false, error: { code: 'DB_BUSY' } })
                };
            }
            if (parsed.pathname === '/api/run/start' && !start503Injected) {
                start503Injected = true;
                return {
                    ok: false,
                    status: 503,
                    json: async () => ({ success: false, error: { code: 'EDGE_TRANSIENT' } })
                };
            }
            const res = await handleRequest(new Request(`https://jet-rush.test${parsed.pathname}${parsed.search}`, {
                method: init.method || 'GET',
                headers: { 'ar-real-ip': '10.99.55.2', ...(init.headers || {}) },
                body: init.body
            }), '');
            const text = await res.text();
            return {
                ok: res.ok,
                status: res.status,
                text: async () => text,
                json: async () => JSON.parse(text)
            };
        };

        const gs = new GameSession(mockAudio, mockParticles);
        const onboardRes = await gs.completeOnboarding('موزبازی');
        assert.equal(onboardRes.success, true);
        assert.equal(gs.playerToken, null, 'Token was null after transient onboarding 503s');

        gs._forceAwaitStartInTest = true;
        await gs.startRun({ skipIntro: true, mode: 'standard' });

        assert.ok(gs.playerToken, 'startRun must self-heal player session before requesting run token');
        assert.ok(gs.activeRunToken, 'startRun must recover after transient 503 and attach run token');
        assert.equal(gs.isPracticeMode, false);
    } finally {
        globalThis.fetch = origFetch;
        ls.restore();
    }
});

// =========================================================================
// 2. INCIDENT A SECURITY & IDEMPOTENCY + NO DISPLAY NAME OVERWRITE
// =========================================================================

test('Incident A Server: duplicate verify-run awards once, cross-account rejects 403, and verify-run never overwrites display_name', async () => {
    resetServerState();
    const origDateNow = Date.now;
    let fakeNow = origDateNow();
    Date.now = () => fakeNow;

    try {
        const pA = await workerApi('/api/player/session', { method: 'POST', body: { displayName: 'موزاصلی' } });
        const pB = await workerApi('/api/player/session', { method: 'POST', body: { displayName: 'PilotBravo' } });
        assert.equal(pA.status, 200);
        assert.equal(pB.status, 200);

        const startA = await workerApi('/api/run/start', {
            method: 'POST',
            token: pA.json.playerToken,
            body: { mode: 'standard', difficulty: 'pilot' }
        });
        assert.equal(startA.status, 200);
        const runData = driveRunUntilDeath({ seed: startA.json.run.seed, difficulty: 'pilot' });
        fakeNow += (runData.replay.totalTicks * 1000 / 60) + 500;

        // Cross-account hijack attempt using pB token must return 403 RUN_OWNERSHIP_MISMATCH without consuming token or rewarding
        const hijack = await workerApi('/api/verify-run', {
            method: 'POST',
            token: pB.json.playerToken,
            body: {
                token: startA.json.run.token,
                runId: startA.json.run.runId,
                challengeId: startA.json.challenge.challengeId,
                mode: 'standard',
                difficulty: 'pilot',
                gameVersion: CONSTANTS.GAME_VERSION,
                rulesetVersion: RULESET_VERSION,
                claimedDistance: runData.distanceMeters,
                claimedCoins: runData.coinsCollected,
                distance: runData.distanceMeters,
                coins: runData.coinsCollected,
                durationSeconds: runData.durationSeconds,
                replay: runData.replay
            }
        });
        assert.equal(hijack.status, 403);
        assert.equal(hijack.json.error.code, 'RUN_OWNERSHIP_MISMATCH');

        // Legitimate verification by pA (with forged/stale body.playerName attempt — must preserve original DB display_name!)
        const verify1 = await workerApi('/api/verify-run', {
            method: 'POST',
            token: pA.json.playerToken,
            body: {
                token: startA.json.run.token,
                runId: startA.json.run.runId,
                challengeId: startA.json.challenge.challengeId,
                mode: 'standard',
                difficulty: 'pilot',
                gameVersion: CONSTANTS.GAME_VERSION,
                rulesetVersion: RULESET_VERSION,
                claimedDistance: runData.distanceMeters,
                claimedCoins: runData.coinsCollected,
                distance: runData.distanceMeters,
                coins: runData.coinsCollected,
                durationSeconds: runData.durationSeconds,
                playerName: 'PilotBravo',
                replay: runData.replay
            }
        });
        assert.equal(verify1.status, 200);
        assert.equal(verify1.json.verified, true);
        const profAfter1 = await workerApi('/api/player/profile', { token: pA.json.playerToken });
        assert.equal(profAfter1.status, 200);
        assert.equal(profAfter1.json.profile.displayName, 'موزاصلی', 'Existing DB display_name must never be overwritten by verify-run payload');

        const walletAfter1 = verify1.json.wallet.balance;

        // Duplicate replay submission -> 409 RUN_ALREADY_CONSUMED and wallet untouched
        const verifyDup = await workerApi('/api/verify-run', {
            method: 'POST',
            token: pA.json.playerToken,
            body: {
                token: startA.json.run.token,
                runId: startA.json.run.runId,
                challengeId: startA.json.challenge.challengeId,
                mode: 'standard',
                difficulty: 'pilot',
                gameVersion: CONSTANTS.GAME_VERSION,
                rulesetVersion: RULESET_VERSION,
                claimedDistance: runData.distanceMeters,
                claimedCoins: runData.coinsCollected,
                distance: runData.distanceMeters,
                coins: runData.coinsCollected,
                durationSeconds: runData.durationSeconds,
                replay: runData.replay
            }
        });
        assert.equal(verifyDup.status, 409);
        assert.equal(verifyDup.json.error.code, 'RUN_ALREADY_CONSUMED');

        const wCheck = await workerApi('/api/player/wallet', { token: pA.json.playerToken });
        assert.equal(wCheck.json.wallet.balance, walletAfter1);
    } finally {
        Date.now = origDateNow;
    }
});

// =========================================================================
// 3. INCIDENT B — PER-MODE ALL-TIME RECORDS (STORAGE, SERVER, D1, UI)
// =========================================================================

test('Incident B Storage & Session: All-Time best distances remain strictly isolated per (mode, difficulty)', () => {
    const ls = installMockStorage();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });

    try {
        assert.equal(Storage.setBestDistance(2437, { mode: 'daily', difficulty: 'cadet' }), true);
        assert.equal(Storage.setBestDistance(3631, { mode: 'daily', difficulty: 'pilot' }), true);
        assert.equal(Storage.setBestDistance(1688, { mode: 'daily', difficulty: 'ace' }), true);

        // Normal Mode never had any run -> must remain 0 in every difficulty!
        assert.equal(Storage.getModeBestDistance('standard', 'cadet'), 0);
        assert.equal(Storage.getModeBestDistance('standard', 'pilot'), 0);
        assert.equal(Storage.getModeBestDistance('standard', 'ace'), 0);

        // Setting Normal Pilot = 520m must count as a new Normal Pilot record even when Daily Pilot = 3631m
        assert.equal(Storage.setBestDistance(520, { mode: 'standard', difficulty: 'pilot' }), true);
        assert.equal(Storage.getModeBestDistance('standard', 'pilot'), 520);
        assert.equal(Storage.getModeBestDistance('daily', 'pilot'), 3631);

        // Smaller score does not overwrite Normal Pilot record
        assert.equal(Storage.setBestDistance(300, { mode: 'standard', difficulty: 'pilot' }), false);
        assert.equal(Storage.getModeBestDistance('standard', 'pilot'), 520);

        // GameSession follows active (mode, difficulty) dynamically
        const gs = new GameSession(mockAudio, mockParticles);
        gs.setDifficulty('pilot');
        gs.setRunMode('standard');
        assert.equal(gs.bestDistance, 520);
        gs.setRunMode('daily');
        assert.equal(gs.bestDistance, 3631);
        gs.setDifficulty('ace');
        assert.equal(gs.bestDistance, 1688);
        gs.setRunMode('standard');
        assert.equal(gs.bestDistance, 0);

        // Clearing identity wipes local best records so another user never inherits them
        Storage.clearPlayerIdentity();
        assert.deepEqual(Storage.getModeRecords(), createEmptyModeRecords());
        assert.equal(Storage.getBestDistance(), 0);
    } finally {
        globalThis.fetch = origFetch;
        ls.restore();
    }
});

test('Incident B Server & Migration 0007: /api/player/records & D1Repository isolate per-mode records across modes and difficulties', async () => {
    resetServerState();
    const origDateNow = Date.now;
    let fakeNow = origDateNow();
    Date.now = () => fakeNow;

    try {
        // Verify 0007 migration exists and backfills strictly from verified_runs without inventing standard rows
        const mig0007 = fs.readFileSync(path.resolve('migrations/d1/0007_v231_per_mode_records.sql'), 'utf8');
        assert.match(mig0007, /CREATE TABLE IF NOT EXISTS player_mode_records/i);
        assert.match(mig0007, /INSERT\s+(?:OR\s+IGNORE\s+)?INTO\s+player_mode_records/i);
        assert.match(mig0007, /FROM verified_runs/i);
        assert.match(mig0007, /VALUES \('0007'/i);

        const sess = await workerApi('/api/player/session', { method: 'POST', body: { displayName: 'ModeSplitHero' } });
        assert.equal(sess.status, 200);
        const token = sess.json.playerToken;

        // 1. Play Normal / Pilot
        const s1 = await workerApi('/api/run/start', { method: 'POST', token, body: { mode: 'standard', difficulty: 'pilot' } });
        const d1 = driveRunUntilDeath({ seed: s1.json.run.seed, difficulty: 'pilot' });
        fakeNow += (d1.replay.totalTicks * 1000 / 60) + 500;
        const v1 = await workerApi('/api/verify-run', {
            method: 'POST',
            token,
            body: {
                token: s1.json.run.token,
                runId: s1.json.run.runId,
                challengeId: s1.json.challenge.challengeId,
                mode: 'standard',
                difficulty: 'pilot',
                gameVersion: CONSTANTS.GAME_VERSION,
                rulesetVersion: RULESET_VERSION,
                claimedDistance: d1.distanceMeters,
                claimedCoins: d1.coinsCollected,
                distance: d1.distanceMeters,
                coins: d1.coinsCollected,
                durationSeconds: d1.durationSeconds,
                replay: d1.replay
            }
        });
        assert.equal(v1.status, 200);
        assert.equal(v1.json.mode, 'standard');
        assert.equal(v1.json.modeRecords.standard.pilot, d1.distanceMeters);
        assert.equal(v1.json.modeRecords.daily.pilot, 0);

        // 2. Play Daily / Ace
        const s2 = await workerApi('/api/run/start', { method: 'POST', token, body: { mode: 'daily', difficulty: 'ace' } });
        const d2 = driveRunUntilDeath({ seed: s2.json.run.seed, difficulty: 'ace' });
        fakeNow += (d2.replay.totalTicks * 1000 / 60) + 500;
        const v2 = await workerApi('/api/verify-run', {
            method: 'POST',
            token,
            body: {
                token: s2.json.run.token,
                runId: s2.json.run.runId,
                challengeId: s2.json.challenge.challengeId,
                mode: 'daily',
                difficulty: 'ace',
                gameVersion: CONSTANTS.GAME_VERSION,
                rulesetVersion: RULESET_VERSION,
                claimedDistance: d2.distanceMeters,
                claimedCoins: d2.coinsCollected,
                distance: d2.distanceMeters,
                coins: d2.coinsCollected,
                durationSeconds: d2.durationSeconds,
                replay: d2.replay
            }
        });
        assert.equal(v2.status, 200);
        assert.equal(v2.json.mode, 'daily');

        const recsResp = await workerApi('/api/player/records', { method: 'GET', token });
        assert.equal(recsResp.status, 200);
        assert.deepEqual(recsResp.json.modeRecords, {
            standard: { cadet: 0, pilot: d1.distanceMeters, ace: 0 },
            daily: { cadet: 0, pilot: 0, ace: d2.distanceMeters }
        });
    } finally {
        Date.now = origDateNow;
    }

    // D1Repository unit check for getPlayerModeRecords + recordVerifiedRunBatch statements
    const calls = [];
    const mockClient = {
        async queryAll(sql, params) {
            calls.push({ kind: 'queryAll', sql, params });
            return [
                { mode: 'daily', difficulty: 'ace', best_distance: 1688 },
                { mode: 'daily', difficulty: 'pilot', best_distance: 3631 }
            ];
        },
        async query(sql, params) {
            return { results: await this.queryAll(sql, params) };
        },
        async queryOne() { return null; },
        async execute() { return { success: true }; },
        async batch(stmts) {
            calls.push({ kind: 'batch', stmts });
            return stmts.map((st, idx) => {
                if (idx === stmts.length - 1) {
                    return {
                        results: [
                            { mode: 'standard', difficulty: 'pilot', best_distance: 420 },
                            { mode: 'daily', difficulty: 'pilot', best_distance: 3631 }
                        ]
                    };
                }
                return { results: [], success: true };
            });
        }
    };
    const repo = new D1Repository(mockClient);
    const modeMap = await repo.getPlayerModeRecords('p_test');
    assert.deepEqual(modeMap, {
        standard: { cadet: 0, pilot: 0, ace: 0 },
        daily: { cadet: 0, pilot: 3631, ace: 1688 }
    });

    const batchRes = await repo.recordVerifiedRunBatch({
        runId: 'r_batch_1',
        playerId: 'p_test',
        displayName: 'NewAttemptedName',
        challengeId: 'std-2026-11-27',
        mode: 'standard',
        difficulty: 'pilot',
        distance: 420,
        coins: 5,
        durationMs: 25000,
        seed: 99,
        rulesetVersion: RULESET_VERSION,
        replayHash: 'abc123',
        verifiedAt: new Date().toISOString()
    });
    assert.equal(batchRes.modeRecords.standard.pilot, 420);
    assert.equal(batchRes.modeRecords.daily.pilot, 3631);
    const batchCall = calls.find(c => c.kind === 'batch');
    assert.ok(batchCall.stmts.some(s => /INSERT INTO player_mode_records/i.test(s.sql)));
    // Statement 1 must preserve existing non-empty player display_name
    assert.match(batchCall.stmts[0].sql, /display_name = CASE WHEN players\.display_name IS NULL OR TRIM\(players\.display_name\) = '' THEN excluded\.display_name ELSE players\.display_name END/i);
});

test('Incident B UI: Screens renders distinct mode records in HUD, Desktop/Portrait Menu, and GameOver (EN + FA RTL)', () => {
    const ls = installMockStorage();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
    const prevLang = i18n.getLanguage();

    try {
        Storage.setBestDistance(3631, { mode: 'daily', difficulty: 'pilot' });
        Storage.setBestDistance(420, { mode: 'standard', difficulty: 'pilot' });

        const gs = new GameSession(mockAudio, mockParticles);
        gs.setDifficulty('pilot');
        gs.playerDisplayName = 'Greenhawk';

        for (const lang of ['en', 'fa']) {
            i18n.setLanguage(lang);

            // Standard mode renders 420
            gs.setRunMode('standard');
            const textsStd = [];
            Screens.renderStartScreen(createMockCtx(textsStd), gs, false);
            Screens.renderStartScreen(createMockCtx(textsStd), gs, true);
            Screens.renderHUD(createMockCtx(textsStd), gs, false);
            Screens.renderGameOverScreen(createMockCtx(textsStd), gs);
            assert.ok(textsStd.some(t => t.includes(i18n.formatDistance(420))), `${lang} standard UI must render 420 record`);
            assert.ok(!textsStd.some(t => t.includes(i18n.formatDistance(3631))), `${lang} standard UI must NOT leak 3631 daily record`);

            // Daily mode renders 3,631
            gs.setRunMode('daily');
            const textsDaily = [];
            Screens.renderStartScreen(createMockCtx(textsDaily), gs, false);
            Screens.renderStartScreen(createMockCtx(textsDaily), gs, true);
            Screens.renderHUD(createMockCtx(textsDaily), gs, false);
            Screens.renderGameOverScreen(createMockCtx(textsDaily), gs);
            assert.ok(textsDaily.some(t => t.includes(i18n.formatDistance(3631))), `${lang} daily UI must render 3,631 record`);
        }

        // Helper normalizer coverage
        assert.equal(normalizeRunMode('DAILY'), 'daily');
        assert.equal(normalizeRunMode('unknown'), 'standard');
        assert.equal(normalizeDifficultyMode('ACE'), 'ace');
        assert.equal(normalizeDifficultyMode('bad'), 'pilot');
        assert.deepEqual(normalizeModeRecords({ daily: { pilot: 100.9 } }).daily.pilot, 100);
    } finally {
        i18n.setLanguage(prevLang);
        globalThis.fetch = origFetch;
        ls.restore();
    }
});

// =========================================================================
// 4. AUDIT REMEDIATION — 5000ms DELAY, FAIL-CLOSED ERROR & GHOST NAME GUARD
// =========================================================================

test('Audit P0: Controlled /api/run/start delays (0ms..5000ms) attach serverSeed + token before PLAYING; permanent failure returns explicit recoverable MENU error (never silent practice)', async () => {
    const ls = installMockStorage();
    const origFetch = globalThis.fetch;
    const origDateNow = Date.now;
    let fakeNow = origDateNow();
    Date.now = () => fakeNow;
    resetServerState();

    try {
        // Part A: Simulate 5,000ms wall-clock delay at HANDOFF — must NOT abort or enter Practice
        let resolveDelayed = null;
        globalThis.fetch = async (url, init = {}) => {
            const p = new URL(String(url), 'https://jet-rush.test');
            if (p.pathname === '/api/run/start') {
                return new Promise(resolve => {
                    resolveDelayed = async () => {
                        const res = await handleRequest(new Request(`https://jet-rush.test${p.pathname}`, {
                            method: 'POST',
                            headers: { 'ar-real-ip': '10.99.77.1', ...(init.headers || {}) },
                            body: init.body
                        }), '');
                        const t = await res.text();
                        resolve({ ok: res.ok, status: res.status, text: async () => t, json: async () => JSON.parse(t) });
                    };
                });
            }
            const res = await handleRequest(new Request(`https://jet-rush.test${p.pathname}${p.search}`, {
                method: init.method || 'GET',
                headers: { 'ar-real-ip': '10.99.77.1', ...(init.headers || {}) },
                body: init.body
            }), '');
            const t = await res.text();
            return { ok: res.ok, status: res.status, text: async () => t, json: async () => JSON.parse(t) };
        };

        const gs = new GameSession(mockAudio, mockParticles);
        const ob = await gs.completeOnboarding('AuditHero');
        assert.equal(ob.success, true);
        gs._forceAwaitStartInTest = true;

        const startP = gs.startRun({ skipIntro: false, mode: 'standard' });
        const initSeed = gs.activeRunSeed;
        const input = createInputStub();

        // Advance 5,000ms (300 frames at 60Hz) BEFORE /api/run/start responds — must still hold in INTRO!
        for (let i = 0; i < 300; i++) {
            fakeNow += 1000 / 60;
            gs.update(1 / 60, input);
        }
        assert.equal(gs.state, SessionState.INTRO, 'Must hold cleanly in INTRO through 5,000ms Edge start delay');
        assert.equal(gs._runSessionLocked, false);
        assert.equal(gs.activeRunToken, null);

        // Render syncing pill cleanly during hold
        const syncTexts = [];
        Screens.renderSyncingSessionPill(createMockCtx(syncTexts));
        assert.ok(syncTexts.length > 0);

        // Server responds at 5,000ms
        await resolveDelayed();
        await startP;
        assert.ok(gs.activeRunToken, 'Token must attach cleanly after 5,000ms wait');
        assert.notEqual(gs.activeRunSeed, initSeed);
        assert.equal(gs.isPracticeMode, false);

        fakeNow += 1000 / 60;
        gs.update(1 / 60, input);
        assert.equal(gs.state, SessionState.PLAYING);
        assert.equal(gs._runSessionLocked, true);
        assert.equal(gs.runStartError, null);

        // Part B: Permanent /api/run/start 503 failure must FAIL CLOSED back to MENU with explicit recoverable runStartError
        globalThis.fetch = async (url) => {
            if (String(url).includes('/api/run/start')) {
                return { ok: false, status: 503, json: async () => ({ success: false, error: { code: 'EDGE_DOWN' } }) };
            }
            return { ok: false, status: 503, json: async () => ({}) };
        };

        const failStartP = gs.startRun({ skipIntro: false, mode: 'standard' });
        await failStartP;
        for (let i = 0; i < 120; i++) {
            fakeNow += 1000 / 60;
            gs.update(1 / 60, input);
            if (gs.state === SessionState.MENU) break;
        }
        assert.equal(gs.state, SessionState.MENU, 'Must return to MENU instead of silently entering unrewarded PLAYING');
        assert.equal(gs.isPracticeMode, false, 'Must NOT silently downgrade to practice mode');
        assert.equal(gs.activeRunToken, null);
        assert.ok(gs.runStartError && gs.runStartError.code, 'Explicit recoverable runStartError must be populated');

        // Verify error modal renders in EN & FA without throwing and Close button clears it cleanly
        const errTexts = [];
        Screens.renderStartScreen(createMockCtx(errTexts), gs, false);
        Screens.renderStartScreen(createMockCtx(errTexts), gs, true);
        assert.ok(errTexts.some(t => t.includes('EDGE_DOWN')));
        const errL = Screens.getRunStartErrorLayout(false);
        gs.handleClick(errL.closeBtn.x + 10, errL.closeBtn.y + 10, input, false);
        assert.equal(gs.runStartError, null, 'Clicking Close on runStartError modal must clear error cleanly');
    } finally {
        Date.now = origDateNow;
        globalThis.fetch = origFetch;
        ls.restore();
    }
});

test('Audit P0: Unauthenticated 409 session conflict falls back to unique session & /api/verify-run blocks duplicate ghost display names', async () => {
    const ls = installMockStorage();
    const origFetch = globalThis.fetch;
    const origDateNow = Date.now;
    let fakeNow = origDateNow();
    Date.now = () => fakeNow;
    resetServerState();

    try {
        // Real Greenhawk account owns 'Greenhawk'
        const owner = await workerApi('/api/player/session', { method: 'POST', body: { displayName: 'Greenhawk' } });
        assert.equal(owner.status, 200);

        // Unauthenticated browser with cached 'Greenhawk' callsign hits 409 on initPlayerSession -> must mint isolated unique session
        globalThis.fetch = async (url, init = {}) => {
            const p = new URL(String(url), 'https://jet-rush.test');
            const res = await handleRequest(new Request(`https://jet-rush.test${p.pathname}${p.search}`, {
                method: init.method || 'GET',
                headers: { 'ar-real-ip': '10.99.88.2', ...(init.headers || {}) },
                body: init.body
            }), '');
            const t = await res.text();
            return { ok: res.ok, status: res.status, text: async () => t, json: async () => JSON.parse(t) };
        };
        Storage.setPlayerProfile('Greenhawk');
        const gs2 = new GameSession(mockAudio, mockParticles);
        await gs2._playerSessionPromise;
        assert.ok(gs2.playerToken, 'Client must recover from unauthenticated 409 into a valid isolated session token');
        assert.notEqual(gs2.playerId, owner.json.playerId);
        assert.notEqual(gs2.playerDisplayName.toLowerCase(), 'greenhawk', 'Fallback session must NOT claim taken username');

        // Direct unauthenticated /api/verify-run attempting to auto-provision with taken 'Greenhawk' name must fall back to Pilot-XXXX
        const unauthStart = await workerApi('/api/run/start', { method: 'POST', body: { mode: 'standard', difficulty: 'pilot' } });
        assert.equal(unauthStart.status, 200);
        const runData = driveRunUntilDeath({ seed: unauthStart.json.run.seed, difficulty: 'pilot' });
        fakeNow += (runData.replay.totalTicks * 1000 / 60) + 500;
        const unauthVer = await workerApi('/api/verify-run', {
            method: 'POST',
            body: {
                token: unauthStart.json.run.token,
                runId: unauthStart.json.run.runId,
                challengeId: unauthStart.json.challenge.challengeId,
                mode: 'standard',
                difficulty: 'pilot',
                gameVersion: CONSTANTS.GAME_VERSION,
                rulesetVersion: RULESET_VERSION,
                claimedDistance: runData.distanceMeters,
                claimedCoins: runData.coinsCollected,
                playerName: 'Greenhawk',
                replay: runData.replay
            }
        });
        assert.equal(unauthVer.status, 200);
        assert.ok(unauthVer.json.playerToken);
        const autoProf = await workerApi('/api/player/profile', { token: unauthVer.json.playerToken });
        assert.notEqual(autoProf.json.profile.displayName.toLowerCase(), 'greenhawk', 'Unauthenticated verify-run must NEVER create a duplicate ghost Greenhawk');
    } finally {
        Date.now = origDateNow;
        globalThis.fetch = origFetch;
        ls.restore();
    }
});

test('Audit P0: Delayed verifyRunOnEdge from Run 1 never clobbers Run 2 coins/distance & GAMEOVER background click does not auto-restart', async () => {
    const ls = installMockStorage();
    const origFetch = globalThis.fetch;
    let releaseRun1Verify = null;
    const run1Gate = new Promise(resolve => { releaseRun1Verify = resolve; });

    globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('/api/run/start')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    challenge: { challengeId: 'daily-2026-11-27', seed: 123456 },
                    run: { token: 'tok-live', runId: `run_${Date.now()}_${Math.random()}`, seed: 987654, mode: 'standard', difficulty: 'pilot', rulesetVersion: RULESET_VERSION }
                })
            };
        }
        if (u.includes('/api/verify-run')) {
            await run1Gate;
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    verified: true,
                    distance: 235,
                    coins: 4,
                    mode: 'standard',
                    difficulty: 'pilot',
                    rank: 12,
                    modeRecords: {
                        standard: { cadet: 0, pilot: 235, ace: 0 },
                        daily: { cadet: 0, pilot: 0, ace: 0 }
                    },
                    wallet: { balance: 4 }
                })
            };
        }
        return { ok: true, status: 200, json: async () => ({ success: true, leaderboard: [] }) };
    };

    try {
        const gs = new GameSession(mockAudio, mockParticles);
        gs.playerToken = 'ptok';
        gs.playerId = 'p_rapid';

        // 1. Background canvas click on GAMEOVER (justPressed=true, keyboardJustPressed=false) must NOT auto-restart!
        gs.state = SessionState.GAMEOVER;
        gs.gameOverDelayTimer = 0;
        let bgPressed = true;
        let kbPressed = false;
        const pointerInput = {
            isThrusting: false,
            consumeJustPressed() { const v = bgPressed; bgPressed = false; return v; },
            consumeKeyboardStart() { const v = kbPressed; kbPressed = false; return v; },
            consumePause: () => false,
            consumeEscape: () => false,
            consumeAllPresses() { bgPressed = false; kbPressed = false; }
        };
        gs.update(1 / 60, pointerInput);
        assert.equal(gs.state, SessionState.GAMEOVER, 'Clicking outside buttons on GAMEOVER must NOT restart a run');
        assert.equal(bgPressed, false, 'Stale pointer press must be consumed on GAMEOVER');

        // 2. Start Run 1, finish it, and kick off async verifyRunOnEdge() while delayed
        await gs.startRun({ skipIntro: true, mode: 'standard' });
        gs.distanceMeters = 235;
        gs.coinsCollected = 4;
        gs.state = SessionState.GAMEOVER;
        const verify1Promise = gs.verifyRunOnEdge();

        // 3. Player immediately clicks Play Again -> Run 2 begins before Run 1's /api/verify-run resolves!
        await gs.startRun({ skipIntro: true, mode: 'standard' });
        assert.equal(gs.state, SessionState.PLAYING);
        assert.equal(gs.coinsCollected, 0);
        assert.equal(gs.distanceMeters, 0);

        // 4. Now Run 1's delayed /api/verify-run resolves with { distance: 235, coins: 4, wallet: { balance: 4 } }
        releaseRun1Verify();
        await verify1Promise;

        // Run 2's active counters MUST remain untouched (preventing 422 SCORE_MISMATCH!), while durable wallet & bestDistance update cleanly!
        assert.equal(gs.state, SessionState.PLAYING);
        assert.equal(gs.coinsCollected, 0, 'Late Run 1 verify response must NEVER overwrite Run 2 coinsCollected!');
        assert.equal(gs.distanceMeters, 0, 'Late Run 1 verify response must NEVER overwrite Run 2 distanceMeters!');
        assert.equal(gs.validationBadge, null, 'Late Run 1 verify response must NEVER overwrite Run 2 validationBadge!');
        assert.equal(gs.walletBalance, 4, 'Durable wallet balance from Run 1 MUST still update');
        assert.equal(gs.bestDistance, 235, 'Durable mode record from Run 1 MUST still update HUD BEST');
    } finally {
        globalThis.fetch = origFetch;
        ls.restore();
    }
});
