import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { ParticleSystem } from '../src/client/engine/ParticleSystem.js';
import { CONSTANTS } from '../src/client/config/constants.js';

const BASE = 'https://jet-rush.alifaniani-w4asp.arvanedge.ir';

async function main() {
    // 1. Create isolated QA player
    const sessRes = await fetch(`${BASE}/api/player/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'QA-Phase7-Audit' })
    });
    const sess = await sessRes.json();
    if (!sessRes.ok || !sess.success) throw new Error('Session failed: ' + JSON.stringify(sess));
    const playerId = sess.playerId;
    const playerToken = sess.playerToken;

    const patchRes = await fetch(`${BASE}/api/player/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Player-Token': playerToken },
        body: JSON.stringify({ displayName: 'QA-Phase7-Audit' })
    });
    const patchData = await patchRes.json();
    if (!patchRes.ok || !patchData.success) throw new Error('Profile patch failed: ' + JSON.stringify(patchData));

    // 2. Start legitimate run on live Edge
    const startWallMs = Date.now();
    const startRes = await fetch(`${BASE}/api/run/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Player-Token': playerToken },
        body: JSON.stringify({ difficulty: 'pilot', mode: 'daily' })
    });
    const startData = await startRes.json();
    if (!startRes.ok || !startData.success) throw new Error('Run start failed: ' + JSON.stringify(startData));
    const { runId, token, seed, gameVersion, rulesetVersion } = startData.run;
    const challengeId = startData.challenge.challengeId;

    // 3. Execute real GameSession simulation locally using server seed
    const store = new Map();
    globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), clear: () => store.clear() };
    const stubAudio = new Proxy({}, { get: () => () => {} });

    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
    const gs = new GameSession(stubAudio, new ParticleSystem(64));
    gs.setDifficulty('pilot');
    gs.startRun({ skipIntro: true });
    gs.activeRunSeed = seed;
    gs.spawnDirector.reset(seed, 'pilot');
    const input = { isThrusting: false, consumeKeyboardStart: () => false, consumeJustPressed: () => false, consumePause: () => false, consumeEscape: () => false, consumeAllPresses: () => {} };
    let ticks = 0;
    while (gs.state === SessionState.PLAYING && ticks < 2000) {
        input.isThrusting = (Math.floor(ticks / 22) % 2) === 0;
        gs.update(CONSTANTS.FIXED_DELTA, input);
        ticks++;
    }
    globalThis.fetch = origFetch;

    const replay = gs.replayRecorder.exportPayload();
    const simDurationMs = Math.round((replay.totalTicks / 60) * 1000);
    const elapsedMs = Date.now() - startWallMs;
    if (simDurationMs + 500 > elapsedMs) {
        await new Promise(r => setTimeout(r, simDurationMs + 500 - elapsedMs));
    }

    // 4. Submit verified run
    const verifyRes = await fetch(`${BASE}/api/verify-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Player-Token': playerToken },
        body: JSON.stringify({
            token,
            runId,
            challengeId,
            difficulty: 'pilot',
            gameVersion,
            rulesetVersion,
            claimedDistance: gs.distanceMeters,
            claimedCoins: gs.coinsCollected,
            distance: gs.distanceMeters,
            coins: gs.coinsCollected,
            playerName: 'QA-Phase7-Audit',
            replay
        })
    });
    const verifyData = await verifyRes.json();
    if (!verifyRes.ok || !verifyData.verified) {
        throw new Error('Verify failed: ' + JSON.stringify(verifyData));
    }

    // 5. Duplicate submission check (must return 409 RUN_ALREADY_CONSUMED)
    const dupRes = await fetch(`${BASE}/api/verify-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Player-Token': playerToken },
        body: JSON.stringify({
            token,
            runId,
            challengeId,
            difficulty: 'pilot',
            gameVersion,
            rulesetVersion,
            claimedDistance: gs.distanceMeters,
            claimedCoins: gs.coinsCollected,
            replay
        })
    });
    const dupData = await dupRes.json();

    // 6. Fetch live leaderboards with ?refresh=1
    const lbRes = await fetch(`${BASE}/api/leaderboard?type=global&difficulty=pilot&limit=50&refresh=1`);
    const lbData = await lbRes.json();
    const foundLb = (lbData.leaderboard || []).find(r => r.playerId === playerId);

    const dcRes = await fetch(`${BASE}/api/daily-challenge/leaderboard?difficulty=pilot&limit=50&refresh=1`);
    const dcData = await dcRes.json();
    const foundDc = (dcData.results || []).find(r => r.playerId === playerId);

    console.log(JSON.stringify({
        playerId,
        runId,
        startCorrelationId: startData.correlationId,
        verifyCorrelationId: verifyData.correlationId,
        clientDistance: gs.distanceMeters,
        serverDistance: verifyData.distance,
        serverCoins: verifyData.coins,
        duplicateStatus: dupRes.status,
        duplicateCode: dupData?.error?.code,
        lbFound: foundLb ? { name: foundLb.name, distance: foundLb.distance, runId: foundLb.runId } : null,
        dcFound: foundDc ? { name: foundDc.name, distance: foundDc.distance, runId: foundDc.runId } : null
    }, null, 2));
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});

