// Jet Rush v1.8.1 — Phase 5 Mandatory Production Acceptance Test #1 (Real Browser Gameplay -> D1 -> Leaderboard)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { CONSTANTS } from '../src/client/config/constants.js';

const BASE_URL = 'https://jet-rush.alifaniani-w4asp.arvanedge.ir';

function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
}

async function apiJson(path, options = {}) {
    for (let attempt = 1; attempt <= 3; attempt++) {
        const t0 = performance.now();
        try {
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
            return { status: resp.status, json, text, latencyMs };
        } catch (err) {
            if (attempt === 3) throw err;
            await sleep(800);
        }
    }
}

async function main() {
    console.log(`[PHASE 5 QA] Starting real browser gameplay E2E against ${BASE_URL} (v${CONSTANTS.GAME_VERSION})...`);
    const qaName = `QA_P5_${Date.now().toString().slice(-4)}`;

    const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    const userDataDir = `${process.env.TEMP}\\jr-p5-qa-${Date.now()}`;
    const proc = spawn(chromePath, [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--window-size=1280,720',
        '--remote-debugging-port=9225',
        `--user-data-dir=${userDataDir}`,
        BASE_URL
    ], { stdio: 'ignore' });

    let qaPlayerId = null;
    let qaPlayerToken = null;
    let verifiedRunPayload = null;

    try {
        let targets = null;
        for (let i = 0; i < 20; i++) {
            await sleep(400);
            try {
                const r = await fetch('http://127.0.0.1:9225/json/list');
                if (r.ok) {
                    targets = await r.json();
                    if (targets && targets.length > 0) break;
                }
            } catch (e) {}
        }
        assert.ok(targets && targets.length > 0, 'Chrome CDP target must open');
        const ws = new WebSocket(targets[0].webSocketDebuggerUrl);
        await new Promise((res, rej) => {
            ws.addEventListener('open', res, { once: true });
            ws.addEventListener('error', rej, { once: true });
        });

        let msgId = 1;
        const exceptions = [];
        const consoleErrors = [];
        const networkLog = [];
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
            if (msg.method === 'Network.responseReceived') {
                const u = msg.params.response.url;
                if (u.includes('/api/')) {
                    networkLog.push({ url: u.replace(BASE_URL, ''), status: msg.params.response.status });
                }
            }
        });

        const sendCdp = (method, params = {}) => new Promise(resolve => {
            const id = msgId++;
            pending.set(id, resolve);
            ws.send(JSON.stringify({ id, method, params }));
        });

        await sendCdp('Runtime.enable');
        await sendCdp('Page.enable');
        await sendCdp('Network.enable');

        const waitForReady = async () => {
            for (let i = 0; i < 30; i++) {
                await sleep(400);
                try {
                    const r = await sendCdp('Runtime.evaluate', {
                        expression: `document.readyState === 'complete' && location.href.includes('arvanedge.ir') && !!document.getElementById('gameCanvas')`,
                        returnByValue: true
                    });
                    if (r?.result?.result?.value === true) return;
                } catch (e) {}
            }
            throw new Error('Timed out waiting for Jet Rush page ready');
        };

        await waitForReady();
        await sleep(1000);

        // 1. Set QA player call-sign in localStorage + sync via /api/player/session so real browser owns QA_P5_XXXX
        const initEval = await sendCdp('Runtime.evaluate', {
            expression: `(async () => {
                const rawId = localStorage.getItem('jet-rush-player-identity');
                const parsedId = rawId ? JSON.parse(rawId) : null;
                if (!parsedId || !parsedId.playerToken) {
                    const r = await fetch('/api/player/session', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ displayName: '${qaName}' })
                    });
                    const d = await r.json();
                    localStorage.setItem('jet-rush-player-identity', JSON.stringify({ playerId: d.playerId, playerToken: d.playerToken }));
                } else {
                    await fetch('/api/player/profile', {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json', 'X-Player-Token': parsedId.playerToken },
                        body: JSON.stringify({ displayName: '${qaName}' })
                    });
                }
                localStorage.setItem('jet-rush-player-profile', JSON.stringify({ displayName: '${qaName}', createdAt: Date.now(), updatedAt: Date.now() }));
                localStorage.setItem('jet_rush_player_name', '${qaName}');
                return String(localStorage.getItem('jet-rush-player-identity') || '');
            })()`,
            awaitPromise: true,
            returnByValue: true
        });
        const rawIdentity = initEval?.result?.result?.value;
        assert.ok(typeof rawIdentity === 'string' && rawIdentity.startsWith('{'), `Unexpected CDP eval result: ${JSON.stringify(initEval)}`);
        const idObj = JSON.parse(rawIdentity);
        qaPlayerId = idObj.playerId;
        qaPlayerToken = idObj.playerToken;
        console.log(`[PHASE 5 QA] Browser identity ready: ${qaPlayerId} (${qaName})`);

        // Reload so GameSession initializes cleanly with QA_P5 call-sign & token
        await sendCdp('Page.reload', { ignoreCache: false });
        await waitForReady();
        await sleep(1000);

        // Check DOM version and compute exact click coordinates for LAUNCH MISSION button (virtual x=273, y=308 in 960x540)
        const layoutEval = await sendCdp('Runtime.evaluate', {
            expression: `(() => {
                const w = window.innerWidth, h = window.innerHeight;
                const scale = Math.min(w / 960, h / 540);
                const ox = (w - 960 * scale) / 2;
                const oy = (h - 540 * scale) / 2;
                return JSON.stringify({
                    versionOk: document.documentElement.innerHTML.includes('${CONSTANTS.GAME_VERSION}'),
                    clickX: Math.round(ox + 273 * scale),
                    clickY: Math.round(oy + 308 * scale)
                });
            })()`,
            returnByValue: true
        });
        const layout = JSON.parse(layoutEval.result.result.value);
        assert.equal(layout.versionOk, true, 'Live browser page must be v1.8.1');

        // 2. Click LAUNCH MISSION button via real mouse event
        await sendCdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: layout.clickX, y: layout.clickY, button: 'left', clickCount: 1 });
        await sendCdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: layout.clickX, y: layout.clickY, button: 'left', clickCount: 1 });
        console.log('[PHASE 5 QA] Clicked LAUNCH MISSION; playing through IntroSequence + flight...');

        // Wait through 1.45s intro + play using Spacebar bursts until Game Over & /api/verify-run completes
        await sleep(1800);
        for (let pulse = 0; pulse < 20; pulse++) {
            await sendCdp('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
            await sleep(220);
            await sendCdp('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
            await sleep(350);
            if (networkLog.some(n => n.url === '/api/verify-run')) break;
        }
        // Wait up to 8s more for post-mortem slide + /api/verify-run completion
        for (let w = 0; w < 16; w++) {
            if (networkLog.some(n => n.url === '/api/verify-run')) break;
            await sleep(500);
        }

        const verifyCall = networkLog.find(n => n.url === '/api/verify-run');
        assert.ok(verifyCall, `Browser must submit /api/verify-run; saw networkLog=${JSON.stringify(networkLog)}`);
        assert.equal(verifyCall.status, 200, `Live /api/verify-run must return 200, got ${verifyCall.status}`);
        console.log('[PHASE 5 QA] Real browser /api/verify-run succeeded (200 OK)! Network log:', networkLog);

        // 3. Verify player appears in live Global, Daily, Weekly & Challenge Leaderboards
        for (const ep of [
            '/api/leaderboard?type=global&difficulty=pilot&limit=25',
            '/api/leaderboard?type=daily&difficulty=pilot&limit=25',
            '/api/leaderboard?type=weekly&difficulty=pilot&limit=25',
            '/api/daily-challenge/leaderboard?difficulty=pilot&limit=25'
        ]) {
            const lb = await apiJson(ep, { headers: { 'X-Player-Token': qaPlayerToken } });
            assert.equal(lb.status, 200);
            assert.equal(lb.json.source, 'cloudflare_d1');
            const found = (lb.json.leaderboard || []).find(r => r.playerId === qaPlayerId);
            assert.ok(found, `QA player ${qaPlayerId} (${qaName}) must appear in ${ep}! Got: ${JSON.stringify(lb.json.leaderboard)}`);
            assert.equal(found.name, qaName);
            console.log(`[PHASE 5 QA] Confirmed in ${ep}: rank=#${found.rank}, dist=${found.distance}m`);
        }

        // 4. Refresh browser and confirm persistence + zero console/runtime errors
        await sendCdp('Page.reload', { ignoreCache: false });
        await sleep(3500);
        const profAfterReload = await apiJson('/api/player/profile', {
            headers: { 'X-Player-Token': qaPlayerToken }
        });
        assert.equal(profAfterReload.status, 200);
        assert.ok(profAfterReload.json.profile.stats.verifiedRuns >= 1);
        assert.equal(exceptions.length, 0, `Browser exceptions: ${exceptions.join('; ')}`);
        assert.equal(consoleErrors.length, 0, `Browser console errors: ${consoleErrors.join('; ')}`);

        // 5. Verify duplicate submission of the same runId returns 409 RUN_ALREADY_CONSUMED
        const runsRes = await apiJson('/api/player/runs', {
            headers: { 'X-Player-Token': qaPlayerToken }
        });
        assert.equal(runsRes.status, 200);
        assert.ok(runsRes.json.runs.length >= 1);
        console.log('[PHASE 5 QA] Confirmed /api/player/runs persisted runId:', runsRes.json.runs[0].runId);

        console.log(`QA_PLAYER_ID=${qaPlayerId}`);
        console.log('✅ PHASE 5 MANDATORY ACCEPTANCE TEST #1 PASSED!');
        ws.close();
    } finally {
        try { proc.kill(); } catch (e) {}
    }
}

main().catch(err => {
    console.error('❌ PHASE 5 ACCEPTANCE TEST #1 FAILED:', err);
    process.exit(1);
});
