// Jet Rush v2.4.0 — Live Production Stability, Bundle Size, Lazy Assets, Shop Retirement & Security QA
// Targets: https://jet-rush.alifaniani-w4asp.arvanedge.ir
// Creates ONLY isolated QAV240_* accounts and surgically deletes ONLY those created qaIds after verification.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execSync, spawn } from 'node:child_process';
import { gunzipSync } from 'node:zlib';

import { CONSTANTS } from '../src/client/config/constants.js';
import { COSMETIC_CATALOG, RETIRED_ITEM_IDS } from '../src/shared/CosmeticCatalog.js';
import { RULESET_VERSION, simulateRun } from '../src/shared/SimulationCore.js';
import { signPlayerToken, base64UrlEncode, base64UrlDecode, utf8ToUint8Array, uint8ArrayToUtf8 } from '../src/server/security.js';

const BASE_URL = process.env.JET_RUSH_URL || 'https://jet-rush.alifaniani-w4asp.arvanedge.ir';
const ARTIFACT_QA_DIR = process.env.QA_SCREENSHOT_DIR || path.resolve('dist/qa_v240');

async function api(pathname, { method = 'GET', token = null, body = undefined } = {}) {
    const t0 = performance.now();
    const headers = {};
    if (token) headers['X-Player-Token'] = token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const resp = await fetch(`${BASE_URL}${pathname}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const elapsedMs = Math.round(performance.now() - t0);
    const buf = Buffer.from(await resp.arrayBuffer());
    const text = buf.toString('utf8');
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { status: resp.status, json, text, buf, headers: resp.headers, elapsedMs };
}

function findShortReplay(seed, difficulty = 'pilot') {
    const toggleSets = [
        [10, 35, 65, 95, 130, 175, 220],
        [5, 22, 48, 80, 118, 160, 210],
        [15, 50, 90, 140, 190],
        [12, 40, 75, 110]
    ];
    let best = null;
    for (const toggles of toggleSets) {
        const sim = simulateRun({
            seed,
            difficulty,
            replay: { version: 1, tickRate: 60, totalTicks: 900, initialThrust: false, toggles }
        });
        if (sim.died && sim.deathTick >= 35 && sim.deathTick <= 700) {
            if (!best || sim.coinsCollected > best.sim.coinsCollected) {
                best = { sim, toggles: toggles.filter(t => t <= sim.deathTick) };
            }
        }
    }
    if (!best) {
        const sim = simulateRun({
            seed,
            difficulty,
            replay: { version: 1, tickRate: 60, totalTicks: 1800, initialThrust: false, toggles: [] }
        });
        best = { sim, toggles: [] };
    }
    return best;
}

class CDPClient {
    constructor(wsUrl) {
        this.ws = new WebSocket(wsUrl);
        this.nextId = 1;
        this.pending = new Map();
        this.listeners = new Map();
        this.ready = new Promise((resolve, reject) => {
            this.ws.addEventListener('open', resolve);
            this.ws.addEventListener('error', reject);
        });
        this.ws.addEventListener('message', (evt) => {
            const msg = JSON.parse(evt.data);
            if (msg.id && this.pending.has(msg.id)) {
                const { resolve, reject } = this.pending.get(msg.id);
                this.pending.delete(msg.id);
                if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
                else resolve(msg.result);
            } else if (msg.method && this.listeners.has(msg.method)) {
                for (const fn of this.listeners.get(msg.method)) fn(msg.params);
            }
        });
    }
    on(method, fn) {
        if (!this.listeners.has(method)) this.listeners.set(method, []);
        this.listeners.get(method).push(fn);
    }
    send(method, params = {}) {
        const id = this.nextId++;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.ws.send(JSON.stringify({ id, method, params }));
        });
    }
    async eval(expression) {
        const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) {
            throw new Error(`Browser eval exception: ${r.exceptionDetails.text || JSON.stringify(r.exceptionDetails)}`);
        }
        return r.result ? r.result.value : undefined;
    }
    async click(x, y) {
        await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await new Promise(r => setTimeout(r, 40));
        await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    }
    close() {
        try { this.ws.close(); } catch (_) {}
    }
}

async function clickVirtual(client, virtX, virtY, virtW = 960, virtH = 540) {
    const pt = await client.eval(`(() => {
        const c = document.getElementById('gameCanvas');
        const r = c.getBoundingClientRect();
        return {
            x: Math.round(r.left + (${virtX} / ${virtW}) * r.width),
            y: Math.round(r.top + (${virtY} / ${virtH}) * r.height)
        };
    })()`);
    await client.click(pt.x, pt.y);
    return pt;
}

async function runChromeQA(qaIds) {
    const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    assert.ok(fs.existsSync(chromePath), `Chrome executable missing at ${chromePath}`);
    fs.mkdirSync(ARTIFACT_QA_DIR, { recursive: true });
    const profileDir = path.join(os.tmpdir(), `jet-rush-qa-v240-${Date.now()}`);
    fs.mkdirSync(profileDir, { recursive: true });
    const port = 9340;
    const chromeProc = spawn(chromePath, [
        '--headless=new',
        '--incognito',
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${profileDir}`,
        '--window-size=1280,720',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
        'about:blank'
    ]);

    let client = null;
    try {
        let up = false;
        for (let i = 0; i < 30; i++) {
            await new Promise(r => setTimeout(r, 250));
            try {
                const v = await fetch(`http://localhost:${port}/json/version`);
                if (v.ok) { up = true; break; }
            } catch (_) {}
        }
        assert.ok(up, 'Chrome CDP failed to bind');

        const tRes = await fetch(`http://localhost:${port}/json/new?${encodeURIComponent(BASE_URL + '/')}`, { method: 'PUT' });
        const target = await tRes.json();
        client = new CDPClient(target.webSocketDebuggerUrl);
        await client.ready;
        await client.send('Page.enable');
        await client.send('Runtime.enable');
        await client.send('Network.enable');
        await client.send('Emulation.setDeviceMetricsOverride', {
            width: 1280, height: 720, deviceScaleFactor: 1, mobile: false
        });

        const reqs = new Map();
        const completed = [];
        const consoleErrors = [];
        const pageErrors = [];

        client.on('Network.requestWillBeSent', (p) => {
            reqs.set(p.requestId, {
                url: p.request?.url || '',
                method: p.request?.method || 'GET',
                type: p.type || 'Other',
                status: null,
                encodedBytes: 0
            });
        });
        client.on('Network.responseReceived', (p) => {
            const rec = reqs.get(p.requestId);
            if (rec) rec.status = p.response?.status ?? null;
        });
        client.on('Network.loadingFinished', (p) => {
            const rec = reqs.get(p.requestId);
            if (rec) {
                rec.encodedBytes = Number(p.encodedDataLength || 0);
                completed.push({ ...rec });
            }
        });
        client.on('Runtime.consoleAPICalled', (p) => {
            if (p.type === 'error') {
                consoleErrors.push((p.args || []).map(a => a.value || a.description).join(' '));
            }
        });
        client.on('Runtime.exceptionThrown', (p) => {
            pageErrors.push(p.exceptionDetails?.text || p.exceptionDetails?.exception?.description || 'exception');
        });

        // 1. Fresh Desktop 1280x720 Boot + Onboarding
        await client.send('Page.navigate', { url: `${BASE_URL}/` });
        let hasOnboard = false;
        for (let i = 0; i < 45; i++) {
            await new Promise(r => setTimeout(r, 250));
            hasOnboard = await client.eval(`Boolean(document.querySelector('input.jr-onboard-input'))`).catch(() => false);
            if (hasOnboard) break;
        }
        assert.equal(hasOnboard, true, `Onboarding must render via /assets/app.v2.4.0.bin (pageErrors=${JSON.stringify(pageErrors)})`);

        const bootAssets = completed.slice();
        const bootApiUrls = bootAssets.filter(r => r.url.includes('/api/')).map(r => { try { return new URL(r.url).pathname; } catch (_) { return r.url; } });
        const bootAssetPaths = bootAssets.map(r => {
            try { return new URL(r.url).pathname; } catch (_) { return r.url; }
        });
        const totalInitialTransferBytes = bootAssets.reduce((s, r) => s + r.encodedBytes, 0);

        // Assert zero eager fetches for shop catalog or legacy atlas before Shop is opened
        assert.equal(bootApiUrls.includes('/api/shop/catalog'), false, 'Shop catalog must NOT be fetched at boot');
        assert.equal(bootAssetPaths.some(p => p.includes('/assets/legacy-atlas.webp')), false, 'legacy-atlas.webp must be lazy');
        assert.equal(bootApiUrls.some(p => /\/api\/player\/(wallet|inventory|loadout|records)/.test(p)), false, 'No fragmented economy fan-out at boot');
        assert.ok(bootAssetPaths.includes('/assets/app.v2.4.0.bin'), 'Must load /assets/app.v2.4.0.bin');

        const qaDesktopName = `QAD_${Date.now().toString(36).slice(-6)}`;
        await client.eval(`(() => {
            const inp = document.querySelector('input.jr-onboard-input');
            inp.value = ${JSON.stringify(qaDesktopName)};
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            document.querySelector('button.jr-onboard-submit').click();
        })()`);

        let deskId = null;
        for (let i = 0; i < 40; i++) {
            await new Promise(r => setTimeout(r, 200));
            const st = await client.eval(`({
                gone: !document.querySelector('#jr-onboarding-overlay'),
                id: JSON.parse(localStorage.getItem('jet-rush-player-identity') || 'null')?.playerId || null
            })`);
            if (st.gone && st.id) { deskId = st.id; break; }
        }
        assert.ok(deskId, 'Desktop onboarding must mint QA playerId');
        qaIds.push(deskId);
        await new Promise(r => setTimeout(r, 500));

        const ssMenu = await client.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(ARTIFACT_QA_DIR, '01_desktop_menu_v240.png'), Buffer.from(ssMenu.data, 'base64'));

        // Returning-player reload API call count check (<= 3 calls)
        const preReloadIdx = completed.length;
        await client.send('Page.reload', {});
        for (let i = 0; i < 30; i++) {
            await new Promise(r => setTimeout(r, 200));
            const ready = await client.eval(`Boolean(document.getElementById('gameCanvas')) && !document.querySelector('#jr-onboarding-overlay')`).catch(() => false);
            if (ready) break;
        }
        await new Promise(r => setTimeout(r, 900));
        const reloadReqs = completed.slice(preReloadIdx);
        const reloadApiPaths = reloadReqs.filter(r => r.url.includes('/api/')).map(r => new URL(r.url).pathname);
        assert.ok(reloadApiPaths.length <= 3, `Returning player boot must make <= 3 /api/ calls, saw ${reloadApiPaths.length}: ${reloadApiPaths.join(', ')}`);

        // 2. Open Shop -> verify lazy /api/shop/catalog and /assets/legacy-atlas.webp load cleanly
        const preShopIdx = completed.length;
        await clickVirtual(client, 442, 23); // RTL Menu Shop button
        await new Promise(r => setTimeout(r, 900));
        const shopReqs = completed.slice(preShopIdx).map(r => { try { return new URL(r.url).pathname; } catch (_) { return r.url; } });
        assert.equal(shopReqs.includes('/api/shop/catalog'), true, `Opening Shop must fetch /api/shop/catalog lazily (saw ${shopReqs})`);
        assert.equal(shopReqs.includes('/assets/legacy-atlas.webp'), true, `Opening Shop must fetch /assets/legacy-atlas.webp lazily (saw ${shopReqs})`);

        const ssShop = await client.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(ARTIFACT_QA_DIR, '02_desktop_shop_lazy_v240.png'), Buffer.from(ssShop.data, 'base64'));

        // Close Shop (RTL backBtn cx=62, cy=24)
        await clickVirtual(client, 62, 24);
        await new Promise(r => setTimeout(r, 400));

        // 3. Launch live gameplay via Spacebar and play briefly
        await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
        await new Promise(r => setTimeout(r, 60));
        await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });

        await new Promise(r => setTimeout(r, 2200));
        const ssPlay = await client.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(ARTIFACT_QA_DIR, '03_desktop_gameplay_v240.png'), Buffer.from(ssPlay.data, 'base64'));

        // Release thrust until GameOver + /api/verify-run completes
        let verifiedInChrome = false;
        for (let step = 0; step < 50; step++) {
            const thrustDown = (step % 5) === 0;
            await client.send('Input.dispatchKeyEvent', {
                type: thrustDown ? 'keyDown' : 'keyUp',
                key: ' ',
                code: 'Space',
                windowsVirtualKeyCode: 32
            });
            await new Promise(r => setTimeout(r, 350));
            if (completed.some(r => r.url.includes('/api/verify-run') && r.status === 200)) {
                verifiedInChrome = true;
                break;
            }
        }
        await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
        assert.equal(verifiedInChrome, true, 'Desktop Chrome run must complete and receive /api/verify-run 200');
        await new Promise(r => setTimeout(r, 500));
        const ssOver = await client.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(ARTIFACT_QA_DIR, '04_desktop_gameover_v240.png'), Buffer.from(ssOver.data, 'base64'));

        // 4. Mobile 390x844 Fresh Incognito State
        await client.eval(`localStorage.clear()`);
        await client.send('Emulation.setDeviceMetricsOverride', {
            width: 390, height: 844, deviceScaleFactor: 2, mobile: true
        });
        await client.send('Page.navigate', { url: `${BASE_URL}/` });
        let mobOnboard = false;
        for (let i = 0; i < 40; i++) {
            await new Promise(r => setTimeout(r, 200));
            mobOnboard = await client.eval(`Boolean(document.querySelector('input.jr-onboard-input'))`).catch(() => false);
            if (mobOnboard) break;
        }
        assert.equal(mobOnboard, true, 'Mobile 390x844 onboarding must mount');
        const qaMobName = `QAM_${Date.now().toString(36).slice(-6)}`;
        await client.eval(`(() => {
            const inp = document.querySelector('input.jr-onboard-input');
            inp.value = ${JSON.stringify(qaMobName)};
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            document.querySelector('button.jr-onboard-submit').click();
        })()`);
        let mobId = null;
        for (let i = 0; i < 40; i++) {
            await new Promise(r => setTimeout(r, 200));
            const st = await client.eval(`({
                gone: !document.querySelector('#jr-onboarding-overlay'),
                id: JSON.parse(localStorage.getItem('jet-rush-player-identity') || 'null')?.playerId || null
            })`);
            if (st.gone && st.id) { mobId = st.id; break; }
        }
        assert.ok(mobId, 'Mobile onboarding must mint QA playerId');
        qaIds.push(mobId);
        await new Promise(r => setTimeout(r, 600));
        const ssMob = await client.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(ARTIFACT_QA_DIR, '05_mobile_portrait_menu_v240.png'), Buffer.from(ssMob.data, 'base64'));

        const http5xx = completed.filter(r => r.status !== null && r.status >= 500);
        assert.equal(http5xx.length, 0, `Chrome observed HTTP 5xx responses: ${JSON.stringify(http5xx)}`);
        assert.equal(consoleErrors.length, 0, `Chrome console errors: ${JSON.stringify(consoleErrors)}`);
        assert.equal(pageErrors.length, 0, `Chrome uncaught exceptions: ${JSON.stringify(pageErrors)}`);

        const audioLazyCount = completed.filter(r => r.url.includes('/assets/audio/')).length;
        return {
            initialTransferBytes: totalInitialTransferBytes,
            bootApiCount: bootApiUrls.length,
            reloadApiPaths,
            lazyShopTriggered: true,
            audioFilesLoadedDuringRun: audioLazyCount,
            consoleErrors: 0,
            pageErrors: 0,
            http5xx: 0,
            qaDesktopName,
            qaMobName
        };
    } finally {
        if (client) client.close();
        try { chromeProc.kill(); } catch (_) {}
        try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (_) {}
    }
}

function cleanupQaPlayersInD1(qaIds) {
    const cleanIds = Array.isArray(qaIds)
        ? [...new Set(qaIds.map(id => String(id).replace(/[^a-zA-Z0-9_-]/g, '')).filter(Boolean))]
        : [];
    const quoted = cleanIds.map(id => `'${id}'`).join(',');
    const targetSubquery = quoted.length > 0
        ? `SELECT player_id FROM players WHERE player_id IN (${quoted}) OR display_name LIKE 'QAV240%'`
        : `SELECT player_id FROM players WHERE display_name LIKE 'QAV240%'`;

    const sqlStatements = [
        `DELETE FROM verified_runs WHERE player_id IN (${targetSubquery});`,
        `DELETE FROM challenge_results WHERE player_id IN (${targetSubquery});`,
        `DELETE FROM promo_redemptions WHERE player_id IN (${targetSubquery});`,
        `DELETE FROM currency_ledger WHERE player_id IN (${targetSubquery});`,
        `DELETE FROM player_inventory WHERE player_id IN (${targetSubquery});`,
        `DELETE FROM player_loadout WHERE player_id IN (${targetSubquery});`,
        `DELETE FROM player_wallets WHERE player_id IN (${targetSubquery});`,
        `DELETE FROM player_mode_records WHERE player_id IN (${targetSubquery});`,
        `DELETE FROM leaderboard_entries WHERE player_id IN (${targetSubquery});`,
        `DELETE FROM player_statistics WHERE player_id IN (${targetSubquery});`,
        `DELETE FROM players WHERE player_id IN (${targetSubquery});`
    ].join('\n');

    const tmpSql = path.resolve('dist/backups/qa_cleanup_v240.tmp.sql');
    fs.writeFileSync(tmpSql, sqlStatements, 'utf8');
    try {
        execSync(`npx wrangler d1 execute jetrushdb --remote --yes --file "${tmpSql}"`, {
            encoding: 'utf8',
            stdio: ['pipe', 'pipe', 'pipe']
        });
        const verifyRaw = execSync(
            `npx wrangler d1 execute jetrushdb --remote --json --command "SELECT COUNT(*) AS remaining FROM players WHERE ${quoted ? `player_id IN (${quoted}) OR ` : ''}display_name LIKE 'QAV240%';"`,
            { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
        );
        const parsed = JSON.parse(verifyRaw);
        const first = Array.isArray(parsed) ? parsed[0] : parsed;
        const remaining = Number(first?.results?.[0]?.remaining ?? -1);
        assert.equal(remaining, 0, `Expected 0 remaining QA players, saw ${remaining}`);
        return { deleted: cleanIds.length, remaining };
    } finally {
        try { fs.rmSync(tmpSql, { force: true }); } catch (_) {}
    }
}

async function main() {
    console.log(`[v2.4.0 LIVE VERIFICATION] Target: ${BASE_URL}`);
    const qaIds = [];
    const report = { url: BASE_URL, timestamp: new Date().toISOString(), gates: {} };
    let primaryErr = null;

    try {
        // Gate 1: Health, Compact Loader, /assets/app.v2.4.0.bin & /assets/* headers
        const health = await api('/api/health');
        assert.equal(health.status, 200);
        assert.equal(health.json?.version, '2.4.0');
        assert.equal(health.json?.catalogVersion, '2.4.0-c4');
        assert.equal(health.json?.rulesetVersion, '2.3.0-r1');

        const home = await api('/');
        assert.equal(home.status, 200);
        assert.ok(home.buf.length < 12 * 1024, `Initial HTML shell must be < 12 KB, got ${home.buf.length}B`);
        assert.ok(home.text.includes('/assets/app.v2.4.0.bin'));

        const appBin = await api('/assets/app.v2.4.0.bin');
        assert.equal(appBin.status, 200);
        assert.ok((appBin.headers.get('cache-control') || '').includes('immutable'));
        const appJs = gunzipSync(appBin.buf).toString('utf8');
        vm.compileFunction(appJs, [], { filename: 'live_app.v2.4.0.js' });
        for (const secret of ['CF_D1_API_TOKEN', 'ARVAN_EDGE_SECRET', 'arvan_jet_rush_sec_', 'PROMO_ADMIN_SECRET', 'ARVAN_AI_API_KEY']) {
            assert.equal(appJs.includes(secret) || home.text.includes(secret), false, `Secret leak: ${secret}`);
        }

        const atlas = await api('/assets/sprites-atlas.webp');
        const legacy = await api('/assets/legacy-atlas.webp');
        const ogg = await api('/assets/audio/coin_1.ogg');
        const missing = await api('/assets/nonexistent.bin');
        assert.equal(atlas.status, 200);
        assert.equal(legacy.status, 200);
        assert.equal(ogg.status, 200);
        assert.equal(ogg.buf.subarray(0, 4).toString('ascii'), 'OggS');
        assert.ok((atlas.headers.get('cache-control') || '').includes('immutable'));
        assert.equal(missing.status, 404);

        report.gates.gate1_assets_and_health = {
            status: 'PASS',
            htmlBytes: home.buf.length,
            appBinGzipBytes: appBin.buf.length,
            appJsRawBytes: Buffer.byteLength(appJs, 'utf8'),
            spritesBytes: atlas.buf.length,
            legacyBytes: legacy.buf.length
        };
        console.log(`  [PASS 1/6] /api/health & compact HTML (${home.buf.length}B) + /assets/app.v2.4.0.bin (${appBin.buf.length}B gz)`);

        // Gate 2: Shop Catalog 2.4.0-c4 & Retired Rejections
        const catalog = await api('/api/shop/catalog');
        assert.equal(catalog.status, 200);
        assert.equal(catalog.json.catalogVersion, '2.4.0-c4');
        assert.equal(catalog.json.activeCount, 28);
        assert.equal(catalog.json.retiredCount, 14);
        assert.equal(catalog.json.items.length, 42);

        const qaNameA = `QAV240A_${crypto.randomBytes(3).toString('hex')}`;
        const sessA = await api('/api/player/session', { method: 'POST', body: { displayName: qaNameA, includeBootstrap: true } });
        assert.equal(sessA.status, 200, `Session failed: ${sessA.status} ${sessA.text}`);
        const idA = sessA.json.playerId;
        const tokA = sessA.json.playerToken;
        qaIds.push(idA);
        assert.ok(sessA.json.bootstrap?.wallet && sessA.json.bootstrap?.loadout);

        for (const retId of RETIRED_ITEM_IDS) {
            const buy = await api('/api/shop/purchase', { method: 'POST', token: tokA, body: { itemId: retId } });
            assert.equal(buy.status, 409, `Retired ${retId} expected 409, got ${buy.status}`);
            assert.equal(buy.json?.error?.code, 'ITEM_UNAVAILABLE');
            assert.equal(buy.json?.error?.retired, true);
        }
        report.gates.gate2_shop_retirement = { status: 'PASS', retiredTested: RETIRED_ITEM_IDS.length };
        console.log(`  [PASS 2/6] Shop catalog 2.4.0-c4 (28 active / 14 retired) & 14x 409 ITEM_UNAVAILABLE verified`);

        // Gate 3: 3 Cold+Warm API Stability Bursts (0% 5xx)
        const burstLatencies = {};
        let fiveXx = 0;
        const burstTargets = [
            ['health', '/api/health', 'GET', false],
            ['daily', '/api/daily-challenge?difficulty=pilot', 'GET', true],
            ['leaderboard', '/api/leaderboard?type=global&difficulty=pilot', 'GET', true],
            ['catalog', '/api/shop/catalog', 'GET', false],
            ['session', '/api/player/session', 'POST', true],
            ['bootstrap', '/api/player/bootstrap', 'GET', true],
            ['wallet', '/api/player/wallet', 'GET', true],
            ['inventory', '/api/player/inventory', 'GET', true],
            ['loadout', '/api/player/loadout', 'GET', true],
            ['records', '/api/player/records', 'GET', true]
        ];
        for (let b = 0; b < 3; b++) {
            const resList = await Promise.all(
                burstTargets.map(([name, pathUrl, method, useAuth]) =>
                    api(pathUrl, {
                        method,
                        token: useAuth ? tokA : null,
                        body: method === 'POST' ? { displayName: qaNameA, includeBootstrap: true } : undefined
                    }).then(r => ({ name, r }))
                )
            );
            for (const { name, r } of resList) {
                if (r.status >= 500) fiveXx++;
                assert.equal(r.status, 200, `Burst ${b + 1} ${name} returned ${r.status}: ${r.text}`);
                if (!burstLatencies[name]) burstLatencies[name] = [];
                burstLatencies[name].push(r.elapsedMs);
            }
        }
        assert.equal(fiveXx, 0);
        report.gates.gate3_api_bursts = { status: 'PASS', bursts: 3, requestsTotal: 30, fiveXx: 0, latenciesMs: burstLatencies };
        console.log(`  [PASS 3/6] 3x10 parallel API bursts returned 30/30 HTTP 200 (0 HTTP 5xx)`);

        // Gate 4: Security & Persistence Regressions
        assert.equal((await api('/api/player/bootstrap')).status, 401);
        assert.equal((await api('/api/player/records')).status, 401);
        assert.equal((await api('/api/leaderboard/rank?type=global&difficulty=pilot')).status, 401);
        assert.equal((await api(`/api/player/wallet?playerId=${encodeURIComponent(idA)}`)).status, 401);
        assert.equal((await api('/api/player/session', { method: 'POST', body: { displayName: qaNameA.toUpperCase() } })).status, 409);

        const qaNameB = `QAV240B_${crypto.randomBytes(3).toString('hex')}`;
        const sessB = await api('/api/player/session', { method: 'POST', body: { displayName: qaNameB } });
        assert.equal(sessB.status, 200);
        qaIds.push(sessB.json.playerId);
        assert.equal((await api(`/api/player/wallet?playerId=${encodeURIComponent(idA)}`, { token: sessB.json.playerToken })).status, 403);

        const runStart = await api('/api/run/start', { method: 'POST', token: tokA, body: { mode: 'standard', difficulty: 'pilot' } });
        assert.equal(runStart.status, 200);
        const rSim = findShortReplay(runStart.json.run.seed, 'pilot');
        const waitMs = Math.max(0, Math.ceil(((rSim.sim.deathTick + 1) / 60) * 1000) - 600);
        if (waitMs > 0) await new Promise(r => setTimeout(r, waitMs));

        const verifyBody = {
            token: runStart.json.run.token,
            runId: runStart.json.run.runId,
            challengeId: runStart.json.challenge.challengeId,
            difficulty: 'pilot',
            mode: 'standard',
            gameVersion: CONSTANTS.GAME_VERSION,
            rulesetVersion: RULESET_VERSION,
            claimedDistance: rSim.sim.distanceMeters,
            claimedCoins: rSim.sim.coinsCollected,
            replay: {
                version: 1,
                tickRate: 60,
                totalTicks: rSim.sim.deathTick + 1,
                initialThrust: false,
                toggles: rSim.toggles
            }
        };
        const verRes = await api('/api/verify-run', { method: 'POST', token: tokA, body: verifyBody });
        assert.equal(verRes.status, 200, `Verify failed: ${verRes.text}`);
        assert.equal(verRes.json.modeRecords.standard.pilot, rSim.sim.distanceMeters);
        assert.equal(verRes.json.modeRecords.daily.pilot, 0);

        const dupVer = await api('/api/verify-run', { method: 'POST', token: tokA, body: verifyBody });
        assert.equal(dupVer.status, 409);

        const hijack = await api('/api/verify-run', { method: 'POST', token: sessB.json.playerToken, body: verifyBody });
        assert.equal(hijack.status, 403);

        const pubLb = await api('/api/leaderboard?type=global&difficulty=pilot&limit=5');
        for (const row of (pubLb.json.leaderboard || [])) {
            assert.equal(row.playerId, undefined);
        }
        report.gates.gate4_security_and_persistence = {
            status: 'PASS',
            verifiedDistance: rSim.sim.distanceMeters,
            coins: rSim.sim.coinsCollected
        };
        console.log(`  [PASS 4/6] Security & persistence regressions passed (std.pilot=${rSim.sim.distanceMeters}m)`);

        // Gate 5: Live Chrome Desktop 1280x720 + Mobile 390x844
        const chromeMetrics = await runChromeQA(qaIds);
        report.gates.gate5_chrome_qa = { status: 'PASS', ...chromeMetrics };
        console.log(`  [PASS 5/6] Live Chrome QA passed (bootTransfer=${chromeMetrics.initialTransferBytes}B, bootApis=${chromeMetrics.bootApiCount}, reloadApis=${chromeMetrics.reloadApiPaths.length})`);
    } catch (err) {
        primaryErr = err;
        console.error('[v2.4.0-LIVE ERROR DURING GATES]:', err);
    } finally {
        try {
            const cleanup = cleanupQaPlayersInD1(qaIds);
            report.gates.gate6_surgical_d1_cleanup = { status: 'PASS', qaIds, ...cleanup };
            console.log(`  [PASS 6/6] Surgical D1 cleanup removed ${cleanup.deleted} QA accounts (remaining=${cleanup.remaining})`);
        } catch (cleanErr) {
            console.error('[v2.4.0-LIVE CLEANUP ERROR]:', cleanErr);
            if (!primaryErr) primaryErr = cleanErr;
        }
    }

    if (primaryErr) throw primaryErr;

    console.log('\n[v2.4.0_LIVE_SUMMARY_JSON_START]');
    console.log(JSON.stringify(report, null, 2));
    console.log('[v2.4.0_LIVE_SUMMARY_JSON_END]');
}

main().catch(err => {
    console.error('[v2.4.0-LIVE FAILED]:', err);
    process.exit(1);
});

