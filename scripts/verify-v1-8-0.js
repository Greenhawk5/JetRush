// Jet Rush v1.8.0 — Live Production Phase 4 Verification Script
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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

async function runHeadlessBrowserCheck() {
    const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    const userDataDir = `${process.env.TEMP}\\jr-v180-qa-${Date.now()}`;
    const proc = spawn(chromePath, [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--remote-debugging-port=9224',
        `--user-data-dir=${userDataDir}`,
        BASE_URL
    ], { stdio: 'ignore' });

    try {
        let targets = null;
        for (let i = 0; i < 20; i++) {
            await sleep(400);
            try {
                const r = await fetch('http://127.0.0.1:9224/json/list');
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
        assert.equal(exceptions.length, 0, `Unexpected exceptions: ${exceptions.join('; ')}`);
        assert.equal(consoleErrors.length, 0, `Unexpected console errors: ${consoleErrors.join('; ')}`);
        ws.close();
        console.log('[QA] Live Headless Chrome E2E passed (0 exceptions, 0 console errors):', domInfo);
    } finally {
        try { proc.kill(); } catch (e) {}
    }
}

async function main() {
    console.log(`[QA] Verifying Jet Rush v${CONSTANTS.GAME_VERSION} at ${BASE_URL}...`);

    const home = await apiJson('/');
    assert.equal(home.status, 200);
    assert.ok(home.text.includes(CONSTANTS.GAME_VERSION), 'Live HTML must contain v1.8.0');
    console.log(`[QA] Live SPA v1.8.0 OK (${home.latencyMs}ms)`);

    // 1. Canonical Daily Challenge + 5x concurrent requests
    const dcCalls = await Promise.all(Array.from({ length: 5 }, () => apiJson('/api/daily-challenge')));
    for (const r of dcCalls) {
        assert.equal(r.status, 200);
        assert.equal(r.json.success, true);
        assert.ok(r.json.challenge.id);
        assert.ok(r.json.challenge.seed > 0);
        assert.ok(r.json.challenge.expiresAt);
        assert.equal(typeof r.json.challenge.remainingMs, 'number');
        assert.equal(r.json.challenge.id, dcCalls[0].json.challenge.id);
        assert.equal(r.json.challenge.seed, dcCalls[0].json.challenge.seed);
        assert.equal(r.json.challenge.title, dcCalls[0].json.challenge.title);
        assert.equal(r.text.includes('estimated_cost'), false);
        assert.equal(r.text.includes('input_tokens'), false);
    }
    console.log('[QA] 5x concurrent /api/daily-challenge identical:', {
        id: dcCalls[0].json.challenge.id,
        title: dcCalls[0].json.challenge.title,
        source: dcCalls[0].json.challenge.source,
        generationSource: dcCalls[0].json.challenge.generationSource,
        fallbackReason: dcCalls[0].json.challenge.fallbackReason
    });

    // 2. Daily Challenge Leaderboard & History
    const dclb = await apiJson('/api/daily-challenge/leaderboard?difficulty=pilot&limit=10');
    assert.equal(dclb.status, 200);
    assert.equal(dclb.json.success, true);
    assert.equal(dclb.json.source, 'cloudflare_d1');

    const hist = await apiJson('/api/daily-challenge/history?limit=10');
    assert.equal(hist.status, 200);
    assert.equal(hist.json.success, true);
    assert.ok(hist.json.challenges.length >= 1);
    assert.equal(hist.text.includes('estimatedCostUsd'), false);

    // 3. Global & Weekly Leaderboards remain operational
    for (const t of ['global', 'weekly']) {
        const lb = await apiJson(`/api/leaderboard?type=${t}&difficulty=pilot&limit=5`);
        assert.equal(lb.status, 200);
        assert.equal(lb.json.source, 'cloudflare_d1');
    }
    console.log('[QA] Daily challenge leaderboard, history, and global/weekly leaderboards OK');

    // 4. Live Headless Chrome E2E
    await runHeadlessBrowserCheck();
    console.log('✅ ALL v1.8.0 LIVE PRODUCTION VERIFICATION CHECKS PASSED!');
}

main().catch(err => {
    console.error('❌ v1.8.0 LIVE VERIFICATION FAILED:', err);
    process.exit(1);
});

