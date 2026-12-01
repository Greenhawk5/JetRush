// Jet Rush v1.7.0 — Live Production End-to-End & Cloudflare D1 Verification Script
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { simulateRun, RULESET_VERSION } from '../src/shared/SimulationCore.js';
import { CONSTANTS } from '../src/client/config/constants.js';

const BASE_URL = 'https://jet-rush.alifaniani-w4asp.arvanedge.ir';

function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
}

async function apiJson(path, options = {}) {
    const t0 = performance.now();
    const resp = await fetch(`${BASE_URL}${path}`, {
        ...options,
        headers: {
            'Connection': 'close',
            ...(options.headers || {})
        }
    });
    const text = await resp.text();
    const latencyMs = Math.round(performance.now() - t0);
    let json = null;
    try { json = JSON.parse(text); } catch (e) {}
    return { status: resp.status, headers: resp.headers, json, text, latencyMs };
}

function findEdgeOrChrome() {
    const candidates = [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
    ];
    return candidates[0];
}

async function runHeadlessBrowserCheck() {
    const chromePath = findEdgeOrChrome();
    const userDataDir = `${process.env.TEMP}\\jr-v170-qa-${Date.now()}`;
    const proc = spawn(chromePath, [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--remote-debugging-port=9223',
        `--user-data-dir=${userDataDir}`,
        BASE_URL
    ], { stdio: 'ignore' });

    try {
        let targets = null;
        for (let i = 0; i < 20; i++) {
            await sleep(400);
            try {
                const r = await fetch('http://127.0.0.1:9223/json/list');
                if (r.ok) {
                    targets = await r.json();
                    if (targets && targets.length > 0) break;
                }
            } catch (e) {}
        }
        assert.ok(targets && targets.length > 0, 'Chrome CDP target must open');
        const wsUrl = targets[0].webSocketDebuggerUrl;
        const ws = new WebSocket(wsUrl);
        await new Promise((res, rej) => {
            ws.addEventListener('open', res, { once: true });
            ws.addEventListener('error', rej, { once: true });
        });

        let msgId = 1;
        const exceptions = [];
        const consoleErrors = [];
        const pending = new Map();
        ws.addEventListener('message', ev => {
            const msg = JSON.parse(ev.data);
            if (msg.id && pending.has(msg.id)) {
                pending.get(msg.id)(msg);
                pending.delete(msg.id);
            }
            if (msg.method === 'Runtime.exceptionThrown') {
                exceptions.push(msg.params.exceptionDetails.text || 'RuntimeException');
            }
            if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
                consoleErrors.push(JSON.stringify(msg.params.args));
            }
        });
        const sendCdp = (method, params = {}) => new Promise(resolve => {
            const id = msgId++;
            pending.set(id, resolve);
            ws.send(JSON.stringify({ id, method, params }));
        });

        await sendCdp('Runtime.enable');
        await sendCdp('Page.enable');
        await sleep(2500);

        const evalRes = await sendCdp('Runtime.evaluate', {
            expression: `JSON.stringify({
                readyState: document.readyState,
                title: document.title,
                hasCanvas: !!document.getElementById('gameCanvas'),
                versionMatch: document.documentElement.innerHTML.includes('${CONSTANTS.GAME_VERSION}')
            })`,
            returnByValue: true
        });
        const domInfo = JSON.parse(evalRes.result.result.value);
        assert.equal(domInfo.readyState, 'complete');
        assert.equal(domInfo.hasCanvas, true);
        assert.equal(domInfo.versionMatch, true);
        assert.equal(exceptions.length, 0, `Unexpected browser exceptions: ${exceptions.join('; ')}`);
        assert.equal(consoleErrors.length, 0, `Unexpected console errors: ${consoleErrors.join('; ')}`);
        ws.close();
        console.log('[QA] Live Headless Chrome E2E passed (0 exceptions, 0 console errors):', domInfo);
    } finally {
        try { proc.kill(); } catch (e) {}
    }
}

async function main() {
    console.log(`[QA] Verifying Jet Rush v${CONSTANTS.GAME_VERSION} at ${BASE_URL}...`);

    // 1. SPA HTML + brand routes + 404 API route
    const home = await apiJson('/');
    assert.equal(home.status, 200);
    assert.ok(home.text.includes(CONSTANTS.GAME_VERSION), 'Live HTML must contain v1.7.0');
    const manifest = await apiJson('/site.webmanifest');
    assert.equal(manifest.status, 200);
    const notFound = await apiJson('/api/nonexistent-endpoint');
    assert.equal(notFound.status, 404);
    console.log(`[QA] SPA & static routes OK (home ${home.latencyMs}ms)`);

    // 2. Player Session Creation & Auth Enforcement
    const unauthPatch = await apiJson('/api/player/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'ShouldFail' })
    });
    assert.equal(unauthPatch.status, 401);

    const qaName = `QA_v170_${Date.now().toString().slice(-4)}`;
    const sess = await apiJson('/api/player/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: qaName })
    });
    assert.equal(sess.status, 200);
    assert.equal(sess.json.success, true);
    assert.equal(sess.json.storage, 'cloudflare_d1', 'Player session must persist in Cloudflare D1');
    const { playerId, playerToken } = sess.json;
    console.log(`[QA] Player session created in D1: ${playerId} (${sess.latencyMs}ms)`);

    // 3. Authenticated Profile Rename
    const updatedName = `${qaName}_R`;
    const patchRes = await apiJson('/api/player/profile', {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            'X-Player-Token': playerToken
        },
        body: JSON.stringify({ displayName: updatedName })
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json.profile.displayName, updatedName);
    console.log(`[QA] Authenticated profile rename OK (${patchRes.latencyMs}ms)`);

    // 4. Daily Challenge Persistence
    const dcRes = await apiJson('/api/daily-challenge');
    assert.equal(dcRes.status, 200);
    assert.equal(dcRes.json.success, true);
    assert.ok(dcRes.json.challenge.seed > 0);
    console.log(`[QA] Daily challenge persisted: ${dcRes.json.challenge.id} (${dcRes.latencyMs}ms)`);

    // 5. Start Run -> Deterministic Replay -> Verify & Persist in D1
    const startRes = await apiJson('/api/run/start', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Player-Token': playerToken
        },
        body: JSON.stringify({ difficulty: 'pilot', mode: 'daily' })
    });
    assert.equal(startRes.status, 200);
    const run = startRes.json.run;

    // Simulate a short deterministic run (no thrust -> fast floor/hazard death)
    const sim = simulateRun({
        seed: run.seed,
        difficulty: 'pilot',
        replay: { version: 1, tickRate: 60, totalTicks: 3600, initialThrust: false, toggles: [12, 30] }
    });
    assert.equal(sim.died, true, 'Simulation must terminate in lethal collision');

    // Wait real wall-clock duration so server elapsed-time anti-speedhack check passes
    const waitMs = Math.max(0, sim.durationMs - startRes.latencyMs + 400);
    console.log(`[QA] Sim died at tick ${sim.deathTick} (${sim.distanceMeters}m, ${sim.durationMs}ms); waiting ${waitMs}ms...`);
    await sleep(waitMs);

    const verifyPayload = {
        token: run.token,
        runId: run.runId,
        challengeId: startRes.json.challenge.challengeId,
        difficulty: 'pilot',
        gameVersion: CONSTANTS.GAME_VERSION,
        rulesetVersion: RULESET_VERSION,
        claimedDistance: sim.distanceMeters,
        claimedCoins: sim.coinsCollected,
        playerName: updatedName,
        replay: {
            version: 1,
            tickRate: 60,
            totalTicks: sim.deathTick + 1,
            initialThrust: false,
            toggles: [12, 30]
        }
    };

    const verifyRes = await apiJson('/api/verify-run', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Player-Token': playerToken
        },
        body: JSON.stringify(verifyPayload)
    });
    assert.equal(verifyRes.status, 200, `Verify failed: ${verifyRes.text}`);
    assert.equal(verifyRes.json.verified, true);
    assert.equal(verifyRes.json.persistence.storage, 'cloudflare_d1');
    console.log(`[QA] Verified & persisted to D1! dist=${verifyRes.json.distance}m, rank=#${verifyRes.json.rank} (${verifyRes.latencyMs}ms)`);

    // 6. Duplicate submission -> 409 RUN_ALREADY_CONSUMED
    const dupRes = await apiJson('/api/verify-run', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Player-Token': playerToken
        },
        body: JSON.stringify(verifyPayload)
    });
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.json.error.code, 'RUN_ALREADY_CONSUMED');
    console.log(`[QA] Duplicate replay rejected with 409 RUN_ALREADY_CONSUMED (${dupRes.latencyMs}ms)`);

    // 7. Leaderboards (Global, Daily, Weekly) + Player Profile & Runs
    const lbLatencies = [];
    for (const lbType of ['global', 'daily', 'weekly']) {
        const lbRes = await apiJson(`/api/leaderboard?type=${lbType}&difficulty=pilot&limit=20`);
        assert.equal(lbRes.status, 200);
        assert.equal(lbRes.json.source, 'cloudflare_d1');
        assert.ok(lbRes.json.leaderboard.some(r => r.playerId === playerId), `${lbType} leaderboard must contain QA player`);
        lbLatencies.push(lbRes.latencyMs);
    }
    const profRes = await apiJson('/api/player/profile', {
        headers: { 'X-Player-Token': playerToken }
    });
    assert.equal(profRes.status, 200);
    assert.equal(profRes.json.profile.stats.verifiedRuns, 1);

    const runsRes = await apiJson('/api/player/runs', {
        headers: { 'X-Player-Token': playerToken }
    });
    assert.equal(runsRes.status, 200);
    assert.equal(runsRes.json.runs.length, 1);
    assert.equal(runsRes.json.runs[0].runId, run.runId);
    console.log(`[QA] Leaderboards (global/daily/weekly latencies: ${lbLatencies.join('/')}ms), profile & run history verified!`);

    // 8. Live Headless Chrome check
    await runHeadlessBrowserCheck();

    console.log(`QA_PLAYER_ID=${playerId}`);
    console.log('✅ ALL v1.7.0 LIVE PRODUCTION VERIFICATION CHECKS PASSED!');
}

main().catch(err => {
    console.error('❌ v1.7.0 LIVE VERIFICATION FAILED:', err);
    process.exit(1);
});

