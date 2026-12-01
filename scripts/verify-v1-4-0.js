// Version 1.4.0 Live Production Verification Script
// Validates ArvanCloud Edge deployment, security APIs, Settings/i18n bundle integration, and live Chrome E2E

import { spawn } from 'node:child_process';
import path from 'node:path';
import assert from 'node:assert/strict';

async function verifyV140() {
    const base = 'https://jet-rush.alifaniani-w4asp.arvanedge.ir';
    console.log(`=== VERIFYING JET RUSH v1.4.0 PRODUCTION DEPLOYMENT AT ${base} ===`);

    // 1. GET /
    const r1 = await fetch(`${base}/`);
    console.log(`1. GET / -> Status: ${r1.status} (${r1.headers.get('content-type')})`);
    assert.equal(r1.status, 200);
    const html = await r1.text();
    const hasV140 = html.includes('1.4.0');
    const hasI18nSettings = html.includes('TRANSLATIONS') && html.includes('I18nManager') && html.includes('renderSettingsScreen');
    console.log(`   HTML size: ${html.length} bytes | v1.4.0: ${hasV140} | Settings+i18n systems present: ${hasI18nSettings}`);
    assert.ok(hasV140 && hasI18nSettings, 'Served HTML must contain v1.4.0 Settings + i18n systems');

    // 2. GET /api/daily-challenge
    const r2 = await fetch(`${base}/api/daily-challenge`);
    console.log(`2. GET /api/daily-challenge -> Status: ${r2.status}`);
    assert.equal(r2.status, 200);
    const daily = await r2.json();
    console.log(`   Daily Challenge: "${daily.challenge.title}" (Seed: ${daily.challenge.seed})`);

    // 3. POST /api/run/start
    const r3 = await fetch(`${base}/api/run/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId: daily.challenge.id, difficulty: 'pilot' })
    });
    console.log(`3. POST /api/run/start (PILOT) -> Status: ${r3.status}`);
    assert.equal(r3.status, 200);
    const startData = await r3.json();
    const token = startData.run && startData.run.token;
    assert.ok(token, 'Missing token from /api/run/start');

    const payloadJson = Buffer.from(token.split('.')[0], 'base64url').toString('utf8');
    const payload = JSON.parse(payloadJson);
    console.log(`   Token gameVersion=${payload.gameVersion}, difficulty=${payload.difficulty}, tokenVersion=${payload.tokenVersion}`);
    assert.equal(payload.gameVersion, '1.4.0');

    console.log('   Waiting 3.2 seconds for realistic run duration...');
    await new Promise(r => setTimeout(r, 3200));

    // 4. POST /api/verify-run
    const validRun = {
        token,
        runId: startData.run.runId,
        challengeId: daily.challenge.id,
        difficulty: 'pilot',
        distance: 112,
        coins: 8,
        durationSeconds: 3,
        playerName: 'Pilot-140'
    };

    const r4 = await fetch(`${base}/api/verify-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validRun)
    });
    const verifyBody = await r4.text();
    console.log(`4. POST /api/verify-run -> Status: ${r4.status} | Body: ${verifyBody}`);
    assert.equal(r4.status, 200);
    const verifyData = JSON.parse(verifyBody);
    assert.equal(verifyData.verified, true);

    // 5. Anti-replay verification
    const r5 = await fetch(`${base}/api/verify-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validRun)
    });
    console.log(`5. Replay attempt -> Status: ${r5.status}`);
    assert.equal(r5.status, 409);

    // 6. GET /api/leaderboard
    const r6 = await fetch(`${base}/api/leaderboard?type=global&difficulty=pilot`);
    console.log(`6. GET /api/leaderboard?difficulty=pilot -> Status: ${r6.status}`);
    assert.equal(r6.status, 200);

    // 7. Live Production Headless Chrome Settings + Bilingual + Persistence Audit
    console.log('\n--- 7. LIVE PRODUCTION BROWSER SETTINGS & BILINGUAL AUDIT (HEADLESS CHROME) ---');
    const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    const profileDir = path.resolve('temp_chrome_prod_profile');

    const chromeProc = spawn(chromePath, [
        '--headless=new',
        '--remote-debugging-port=9222',
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
        '--autoplay-policy=no-user-gesture-required',
        'about:blank'
    ]);

    for (let i = 0; i < 20; i++) {
        await new Promise(r => setTimeout(r, 250));
        try {
            if ((await fetch('http://localhost:9222/json/version')).ok) break;
        } catch (e) {}
    }

    const targetRes = await fetch('http://localhost:9222/json/new?' + encodeURIComponent(base), { method: 'PUT' });
    const target = await targetRes.json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    const prodErrors = [];

    let nextId = 1;
    const inflight = new Map();
    const send = (method, params = {}) => new Promise((res, rej) => {
        const id = nextId++;
        inflight.set(id, { res, rej });
        ws.send(JSON.stringify({ id, method, params }));
    });

    ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id && inflight.has(msg.id)) {
            const { res, rej } = inflight.get(msg.id);
            inflight.delete(msg.id);
            if (msg.error) rej(new Error(JSON.stringify(msg.error)));
            else res(msg.result);
        } else if (msg.method === 'Runtime.exceptionThrown') {
            const ex = msg.params.exceptionDetails;
            prodErrors.push(`${ex.text} ${ex.exception ? ex.exception.description : ''}`);
        }
    };

    await new Promise(r => { ws.onopen = r; });
    await send('Runtime.enable');
    await send('Page.enable');
    await new Promise(r => setTimeout(r, 2800));

    // Click Settings in Header (LTR: 632, 23), switch to FA (700, 285), verify dir=rtl persisted across reload
    const click = async (vx, vy) => {
        const pt = await send('Runtime.evaluate', {
            expression: `(() => {
                const c = document.getElementById('gameCanvas');
                const r = c.getBoundingClientRect();
                const s = Math.min(r.width / 960, r.height / 540);
                const ox = r.left + (r.width - 960 * s) / 2;
                const oy = r.top + (r.height - 540 * s) / 2;
                return { sx: ox + ${vx} * s, sy: oy + ${vy} * s };
            })()`,
            returnByValue: true
        });
        const { sx, sy } = pt.result.value;
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sx, y: sy, button: 'left', clickCount: 1 });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: sx, y: sy, button: 'left', clickCount: 1 });
    };

    await click(632, 23);
    await new Promise(r => setTimeout(r, 300));
    await click(700, 285);
    await new Promise(r => setTimeout(r, 300));
    await send('Page.reload');
    await new Promise(r => setTimeout(r, 2500));

    const rtlState = await send('Runtime.evaluate', {
        expression: `({ lang: document.documentElement.lang, dir: document.documentElement.dir, title: document.title, hasCanvas: !!document.getElementById('gameCanvas') })`,
        returnByValue: true
    });
    console.log('   Live Browser Persian Persistence:', rtlState.result.value);
    assert.equal(rtlState.result.value.hasCanvas, true);
    assert.equal(rtlState.result.value.lang, 'fa');
    assert.equal(rtlState.result.value.dir, 'rtl');

    ws.close();
    chromeProc.kill();

    assert.equal(prodErrors.length, 0, `Production browser test failed: ${prodErrors.join('; ')}`);
    console.log('   ✅ LIVE PRODUCTION BROWSER SETTINGS & BILINGUAL TEST PASSED (0 EXCEPTIONS)!');
    console.log('\n=== ALL v1.4.0 PRODUCTION CHECKS COMPLETE ===');
}

verifyV140().catch(err => {
    console.error('Verification failed:', err);
    process.exit(1);
});

