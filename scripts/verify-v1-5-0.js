// Version 1.5.0 Live Production Verification Script
// Validates ArvanCloud Edge deployment, v1.5.0 bundle integrity, security APIs, and live Chrome intro/weapon execution

import { spawn } from 'node:child_process';
import path from 'node:path';
import assert from 'node:assert/strict';

async function verifyV150() {
    const base = 'https://jet-rush.alifaniani-w4asp.arvanedge.ir';
    console.log(`=== VERIFYING JET RUSH v1.5.0 PRODUCTION DEPLOYMENT AT ${base} ===`);

    // 1. GET /
    const r1 = await fetch(`${base}/`);
    console.log(`1. GET / -> Status: ${r1.status} (${r1.headers.get('content-type')})`);
    assert.equal(r1.status, 200);
    const html = await r1.text();
    const hasV150 = html.includes('1.5.0');
    const hasIntroAndWeapon = html.includes('IntroSequence') && html.includes('getWeaponTransform') && html.includes('wall_smash');
    const hasI18nSettings = html.includes('TRANSLATIONS') && html.includes('I18nManager') && html.includes('renderSettingsScreen');
    console.log(`   HTML size: ${html.length} bytes | v1.5.0: ${hasV150} | Intro+Weapon: ${hasIntroAndWeapon} | Settings+i18n: ${hasI18nSettings}`);
    assert.ok(hasV150 && hasIntroAndWeapon && hasI18nSettings, 'Served HTML must contain v1.5.0 Intro, Weapon alignment, and Settings+i18n systems');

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
    assert.equal(payload.gameVersion, '1.5.0');

    console.log('   Waiting 3.2 seconds for realistic run duration...');
    await new Promise(r => setTimeout(r, 3200));

    // 4. POST /api/verify-run
    const validRun = {
        token,
        runId: startData.run.runId,
        challengeId: daily.challenge.id,
        difficulty: 'pilot',
        distance: 118,
        coins: 9,
        durationSeconds: 3,
        playerName: 'Pilot-150'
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

    // 7. Live Production Headless Chrome E2E (Intro Breach + Weapon Flight + EN/FA Settings + 0 Exceptions)
    console.log('\n--- 7. LIVE PRODUCTION CHROME E2E AUDIT ---');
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
        '--window-size=1280,720',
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

    const waitForCanvas = async () => {
        for (let i = 0; i < 40; i++) {
            const check = await send('Runtime.evaluate', {
                expression: `Boolean(document.getElementById('gameCanvas') && document.readyState === 'complete')`,
                returnByValue: true
            });
            if (check?.result?.value) {
                await new Promise(r => setTimeout(r, 400));
                return;
            }
            await new Promise(r => setTimeout(r, 250));
        }
        throw new Error('Timed out waiting for #gameCanvas on live production page');
    };

    await waitForCanvas();

    const click = async (vx, vy) => {
        const pt = await send('Runtime.evaluate', {
            expression: `(() => {
                const c = document.getElementById('gameCanvas');
                if (!c) return null;
                const r = c.getBoundingClientRect();
                const s = Math.min(r.width / 960, r.height / 540);
                const ox = r.left + (r.width - 960 * s) / 2;
                const oy = r.top + (r.height - 540 * s) / 2;
                return { sx: ox + ${vx} * s, sy: oy + ${vy} * s };
            })()`,
            returnByValue: true
        });
        assert.ok(pt?.result?.value, `Canvas click coordinate evaluation failed for (${vx}, ${vy})`);
        const { sx, sy } = pt.result.value;
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sx, y: sy, button: 'left', clickCount: 1 });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: sx, y: sy, button: 'left', clickCount: 1 });
    };

    // Trigger Launch Mission -> Wall Breach Intro -> Flight
    await click(273, 308);
    await new Promise(r => setTimeout(r, 1750));
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Space', key: ' ', windowsVirtualKeyCode: 32 });
    await new Promise(r => setTimeout(r, 450));
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Space', key: ' ', windowsVirtualKeyCode: 32 });

    // Reload cleanly, switch Settings -> Persian RTL and assert persistence
    await send('Page.reload');
    await waitForCanvas();
    await click(632, 23);
    await new Promise(r => setTimeout(r, 350));
    await click(700, 285);
    await new Promise(r => setTimeout(r, 350));
    await send('Page.reload');
    await waitForCanvas();

    const rtlState = await send('Runtime.evaluate', {
        expression: `({ lang: document.documentElement.lang, dir: document.documentElement.dir, title: document.title, hasCanvas: !!document.getElementById('gameCanvas') })`,
        returnByValue: true
    });
    console.log('   Live Browser Persian Persistence + Canvas Check:', rtlState.result.value);
    assert.equal(rtlState.result.value.hasCanvas, true);
    assert.equal(rtlState.result.value.lang, 'fa');
    assert.equal(rtlState.result.value.dir, 'rtl');

    ws.close();
    chromeProc.kill();

    assert.equal(prodErrors.length, 0, `Production browser test failed: ${prodErrors.join('; ')}`);
    console.log('   ✅ LIVE PRODUCTION BROWSER INTRO + WEAPON + BILINGUAL TEST PASSED (0 EXCEPTIONS)!');
    console.log('\n=== ALL v1.5.0 PRODUCTION CHECKS COMPLETE ===');
}

verifyV150().catch(err => {
    console.error('Verification failed:', err);
    process.exit(1);
});

