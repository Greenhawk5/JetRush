import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = process.env.JET_RUSH_URL || 'https://jet-rush.alifaniani-w4asp.arvanedge.ir';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PROFILE_DIR = path.resolve('temp_chrome_v161_prod_verify');

function assert(cond, msg) {
    if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function runApiAndAssetChecks() {
    console.log(`\n=== 1. LIVE ARVAN EDGE ASSET, FAVICON & API VERIFICATION (${BASE_URL}) ===`);

    // 1. Root HTML + v1.6.1 jetpack geometry symbols + favicon links
    const rootResp = await fetch(`${BASE_URL}/`);
    assert(rootResp.status === 200, `GET / expected 200, got ${rootResp.status}`);
    const html = await rootResp.text();
    assert(html.includes('1.6.1'), 'Live HTML must contain v1.6.1');
    assert(html.includes('JETPACK_GEOMETRY'), 'Live bundle must include Player.JETPACK_GEOMETRY');
    assert(html.includes('getJetpackLocalLayout'), 'Live bundle must include getJetpackLocalLayout');
    assert(/DEBUG_GEOMETRY\s*:\s*false/.test(html), 'Live bundle must have DEBUG_GEOMETRY: false');
    assert(html.includes('href="/favicon.ico"'), 'Live HTML missing /favicon.ico link');
    assert(html.includes('href="/favicon-32x32.png"'), 'Live HTML missing /favicon-32x32.png link');
    assert(html.includes('href="/apple-touch-icon.png"'), 'Live HTML missing /apple-touch-icon.png link');
    assert(html.includes('href="/site.webmanifest"'), 'Live HTML missing /site.webmanifest link');
    assert(html.includes('content="/og-image.webp"'), 'Live HTML missing /og-image.webp meta');
    console.log(`  [OK] GET / -> 200 (${html.length.toLocaleString()} bytes, v1.6.1 + JETPACK_GEOMETRY + DEBUG_GEOMETRY:false)`);

    // 2. All 7 Edge brand & favicon binary routes
    const expectedRoutes = [
        ['/favicon.ico', 'image/x-icon'],
        ['/favicon-16x16.png', 'image/png'],
        ['/favicon-32x32.png', 'image/png'],
        ['/apple-touch-icon.png', 'image/png'],
        ['/icon-192.png', 'image/png'],
        ['/og-image.webp', 'image/webp'],
        ['/site.webmanifest', 'application/manifest+json']
    ];
    for (const [route, mime] of expectedRoutes) {
        const r = await fetch(`${BASE_URL}${route}`);
        assert(r.status === 200, `GET ${route} expected 200, got ${r.status}`);
        const ct = r.headers.get('content-type') || '';
        assert(ct.includes(mime), `GET ${route} expected MIME ${mime}, got ${ct}`);
        const cc = r.headers.get('cache-control') || '';
        assert(cc.includes('max-age=86400'), `GET ${route} expected Cache-Control max-age=86400, got ${cc}`);
        const buf = await r.arrayBuffer();
        assert(buf.byteLength > 100, `GET ${route} unexpectedly empty (${buf.byteLength}B)`);
        console.log(`  [OK] GET ${route.padEnd(24)} -> 200 (${buf.byteLength.toLocaleString()}B, ${ct})`);
    }

    // 3. Daily Challenge API
    const dcResp = await fetch(`${BASE_URL}/api/daily-challenge`);
    assert(dcResp.status === 200, `/api/daily-challenge status ${dcResp.status}`);
    const dcData = await dcResp.json();
    assert(dcData.success && dcData.challenge && dcData.challenge.seed, 'Invalid daily challenge response');
    console.log(`  [OK] GET /api/daily-challenge -> 200 (seed=${dcData.challenge.seed}, id=${dcData.challenge.id})`);

    // 4. Signed Run Start (must stamp v1.6.1)
    const startResp = await fetch(`${BASE_URL}/api/run/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId: dcData.challenge.id, difficulty: 'pilot' })
    });
    assert(startResp.status === 200, `/api/run/start status ${startResp.status}`);
    const startData = await startResp.json();
    assert(startData.success && startData.run && startData.run.token, 'Missing run token');
    const tokenParts = startData.run.token.split('.');
    const payloadPart = tokenParts.length === 3 ? tokenParts[1] : tokenParts[0];
    const decodedPayload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
    assert(decodedPayload.gameVersion === '1.6.1', `Expected token gameVersion=1.6.1, got ${decodedPayload.gameVersion}`);
    console.log(`  [OK] POST /api/run/start -> 200 (runId=${startData.run.runId}, gameVersion=${decodedPayload.gameVersion})`);

    // Wait realistic run duration so Edge wall-clock anti-cheat passes cleanly
    console.log('  ... waiting 3.2s for realistic run duration (wall-clock anti-cheat check)...');
    await new Promise(r => setTimeout(r, 3200));

    // 5. Verify Run + Anti-Replay (409)
    const verifyPayload = {
        token: startData.run.token,
        runId: startData.run.runId,
        challengeId: dcData.challenge.id,
        difficulty: 'pilot',
        distance: 118,
        coins: 9,
        durationSeconds: 3,
        playerName: 'QA-v161'
    };
    const verResp = await fetch(`${BASE_URL}/api/verify-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(verifyPayload)
    });
    assert(verResp.status === 200, `/api/verify-run status ${verResp.status}`);
    const verData = await verResp.json();
    assert(verData.success && verData.verified === true, 'Run verification did not succeed');
    console.log(`  [OK] POST /api/verify-run -> 200 (verified=true, rank=${verData.rank})`);

    const replayResp = await fetch(`${BASE_URL}/api/verify-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(verifyPayload)
    });
    assert(replayResp.status === 409, `Anti-replay expected 409, got ${replayResp.status}`);
    console.log(`  [OK] POST /api/verify-run (replay) -> 409 RUN_ALREADY_CONSUMED`);

    // 6. Leaderboard API
    const lbResp = await fetch(`${BASE_URL}/api/leaderboard?type=global&difficulty=pilot`);
    assert(lbResp.status === 200, `/api/leaderboard status ${lbResp.status}`);
    const lbData = await lbResp.json();
    assert(Array.isArray(lbData.leaderboard) && lbData.leaderboard.length > 0, 'Leaderboard empty');
    console.log(`  [OK] GET /api/leaderboard -> 200 (${lbData.leaderboard.length} rows, source=${lbData.source})`);
}

async function runLiveBrowserE2E() {
    console.log(`\n=== 2. LIVE PRODUCTION CHROMIUM E2E VERIFICATION (${BASE_URL}) ===`);

    const chromeProc = spawn(CHROME_PATH, [
        '--headless=new',
        '--remote-debugging-port=9229',
        `--user-data-dir=${PROFILE_DIR}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--window-size=1280,720',
        'about:blank'
    ]);

    let connected = false;
    for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 200));
        try {
            const r = await fetch('http://127.0.0.1:9229/json/version');
            if (r.ok) { connected = true; break; }
        } catch (e) {}
    }
    assert(connected, 'Failed to connect to Chrome CDP 9229');

    const targetRes = await fetch('http://127.0.0.1:9229/json/new?' + encodeURIComponent(BASE_URL), { method: 'PUT' });
    const target = await targetRes.json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);

    let nextId = 1;
    const pending = new Map();
    const jsErrors = [];

    ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.method === 'Runtime.exceptionThrown') {
            const ex = msg.params.exceptionDetails;
            jsErrors.push(`${ex.text} ${ex.exception ? ex.exception.description : ''}`);
        }
        if (msg.id && pending.has(msg.id)) {
            const { resolve, reject } = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.error) reject(new Error(msg.error.message));
            else resolve(msg.result);
        }
    };

    await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
    });

    const cdp = (method, params = {}) => new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
    });
    const evalJs = async (expression) => {
        const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
        return r.result?.value;
    };

    await cdp('Runtime.enable');
    await cdp('Page.enable');

    // Poll cleanly until canvas renders on live edge network
    let domInfo = null;
    for (let i = 0; i < 45; i++) {
        domInfo = await evalJs(`(function(){
            const c = document.getElementById('gameCanvas');
            if (!c || c.width < 100 || c.height < 100) return null;
            const icon = document.querySelector('link[rel="icon"]');
            const man = document.querySelector('link[rel="manifest"]');
            return {
                readyState: document.readyState,
                title: document.title,
                canvasW: c.width,
                canvasH: c.height,
                iconHref: icon ? icon.getAttribute('href') : null,
                manifestHref: man ? man.getAttribute('href') : null
            };
        })()`);
        if (domInfo && domInfo.readyState === 'complete') break;
        await new Promise(r => setTimeout(r, 300));
    }
    assert(domInfo, 'Live canvas failed to mount');
    assert(domInfo.iconHref === '/favicon.ico', `Unexpected icon href: ${domInfo.iconHref}`);
    assert(domInfo.manifestHref === '/site.webmanifest', `Unexpected manifest href: ${domInfo.manifestHref}`);
    console.log(`  [OK] Live DOM ready (${domInfo.canvasW}x${domInfo.canvasH}, icon=${domInfo.iconHref}, manifest=${domInfo.manifestHref})`);

    // Test Spacebar start (launches Wall-Breach Intro -> Gameplay) & live frame rendering
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await new Promise(r => setTimeout(r, 120));
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });

    // Wait 1.8s so intro finishes seamlessly into PLAYING, then fire a brief jetpack thrust
    await new Promise(r => setTimeout(r, 1800));
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await new Promise(r => setTimeout(r, 450));

    // Verify live debug flag is disabled in browser runtime and no debug globals are active
    const runtimeCheck = await evalJs(`(function(){
        return {
            debugGlobal: Boolean(window.__JET_RUSH_DEBUG__),
            versionTextInPage: document.documentElement.innerHTML.includes('1.6.1'),
            hasJetpackGeometryInBundle: document.documentElement.innerHTML.includes('JETPACK_GEOMETRY'),
            debugGeometryFalseInBundle: /DEBUG_GEOMETRY\\s*:\\s*false/.test(document.documentElement.innerHTML)
        };
    })()`);
    assert(runtimeCheck.debugGlobal === false, `Expected window.__JET_RUSH_DEBUG__ falsy, got ${runtimeCheck.debugGlobal}`);
    assert(runtimeCheck.versionTextInPage, 'Live page HTML missing 1.6.1');
    assert(runtimeCheck.hasJetpackGeometryInBundle, 'Live page missing JETPACK_GEOMETRY');
    assert(runtimeCheck.debugGeometryFalseInBundle, 'Live page missing DEBUG_GEOMETRY: false');
    console.log(`  [OK] Live runtime flags verified (v1.6.1, JETPACK_GEOMETRY present, DEBUG_GEOMETRY=false, __JET_RUSH_DEBUG__=false)`);

    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });

    // Confirm canvas is actively drawing non-blank colorful pixels
    const pixelStats = await evalJs(`(function(){
        const c = document.getElementById('gameCanvas');
        const ctx = c.getContext('2d');
        const img = ctx.getImageData(0, 0, c.width, c.height).data;
        let nonDark = 0;
        for (let i = 0; i < img.length; i += 64) {
            if (img[i] + img[i+1] + img[i+2] > 60) nonDark++;
        }
        return { nonDarkSamples: nonDark };
    })()`);
    assert(pixelStats.nonDarkSamples > 200, `Canvas appears blank (${pixelStats.nonDarkSamples})`);
    console.log(`  [OK] Live gameplay & intro sequence active (${pixelStats.nonDarkSamples} illuminated pixel samples)`);

    // Pause with Escape & verify zero exceptions
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await new Promise(r => setTimeout(r, 200));

    ws.close();
    chromeProc.kill();
    await new Promise(r => setTimeout(r, 400));
    try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch (e) {}

    assert(jsErrors.length === 0, `Live browser threw JS errors: ${jsErrors.join('; ')}`);
    console.log(`  [OK] Live Chromium E2E completed with 0 JavaScript exceptions!`);
}

(async () => {
    await runApiAndAssetChecks();
    await runLiveBrowserE2E();
    console.log('\n✅ ALL JET RUSH v1.6.1 LIVE PRODUCTION CHECKS PASSED!\n');
})().catch(err => {
    console.error('\n❌ VERIFICATION FAILED:', err);
    try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch (e) {}
    process.exit(1);
});
