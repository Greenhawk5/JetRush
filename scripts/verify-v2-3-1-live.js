// Jet Rush v2.3.1 — Live Production Acceptance, Race Reproduction & Security Regression Verification
// Targets: https://jet-rush.alifaniani-w4asp.arvanedge.ir
// Creates ONLY isolated QA-* accounts (collected & printed as qaPlayerIds for exact surgical D1 deletion).
// NEVER modifies real player data, NEVER triggers AI Gateway spend.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import {
    signPlayerToken,
    base64UrlEncode,
    base64UrlDecode,
    utf8ToUint8Array,
    uint8ArrayToUtf8
} from '../src/server/security.js';
import { simulateRun, RULESET_VERSION } from '../src/shared/SimulationCore.js';
import { CONSTANTS } from '../src/client/config/constants.js';

const BASE_URL = process.env.JET_RUSH_URL || 'https://jet-rush.alifaniani-w4asp.arvanedge.ir';
const ARTIFACT_QA_DIR = process.env.QA_SCREENSHOT_DIR || path.resolve('dist/qa_v231');

async function api(pathname, { method = 'GET', token = null, body = undefined } = {}) {
    const headers = {};
    if (token) headers['X-Player-Token'] = token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const resp = await fetch(`${BASE_URL}${pathname}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await resp.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { status: resp.status, json, text, headers: resp.headers };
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

async function runBrowserSlowStartQA(qaChromeName, qaIds) {
    const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    if (!fs.existsSync(chromePath)) {
        throw new Error(`Chrome not found at ${chromePath}`);
    }
    fs.mkdirSync(ARTIFACT_QA_DIR, { recursive: true });
    const profileDir = path.join(os.tmpdir(), `jet-rush-qa-v231-${Date.now()}`);
    fs.mkdirSync(profileDir, { recursive: true });
    const port = 9337;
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
        assert.ok(up, 'Chrome CDP did not start');

        const tRes = await fetch(`http://localhost:${port}/json/new?${encodeURIComponent(BASE_URL + '/')}`, { method: 'PUT' });
        const target = await tRes.json();
        client = new CDPClient(target.webSocketDebuggerUrl);
        await client.ready;
        await client.send('Page.enable');
        await client.send('Runtime.enable');
        await client.send('Emulation.setDeviceMetricsOverride', {
            width: 1280, height: 720, deviceScaleFactor: 1, mobile: false
        });

        // Inject +1,900ms latency strictly onto /api/run/start to force Normal Mode past the 1.44s Intro duration!
        await client.send('Page.addScriptToEvaluateOnNewDocument', {
            source: `
                window.__qaNetLog = [];
                const _origFetch = window.fetch.bind(window);
                window.fetch = async (input, init) => {
                    const url = typeof input === 'string' ? input : (input && input.url) || '';
                    const t0 = performance.now();
                    if (url.includes('/api/run/start')) {
                        await new Promise(r => setTimeout(r, 1900));
                    }
                    const resp = await _origFetch(input, init);
                    const durMs = Math.round(performance.now() - t0);
                    let cloneJson = null;
                    try { cloneJson = await resp.clone().json(); } catch (_) {}
                    if (url.includes('/api/')) {
                        window.__qaNetLog.push({ url, status: resp.status, durMs, body: cloneJson });
                    }
                    return resp;
                };
            `
        });

        const consoleErrors = [];
        client.on('Runtime.exceptionThrown', (p) => {
            consoleErrors.push(p && p.exceptionDetails && (p.exceptionDetails.text || (p.exceptionDetails.exception && p.exceptionDetails.exception.description)) || 'exception');
        });
        let hasInput = false;
        for (let navAttempt = 0; navAttempt < 4 && !hasInput; navAttempt++) {
            await client.send('Page.navigate', { url: `${BASE_URL}/` });
            for (let i = 0; i < 45; i++) {
                await new Promise(r => setTimeout(r, 300));
                const probe = await client.eval(`({
                    hasInp: Boolean(document.querySelector('input.jr-onboard-input')),
                    dropped: Boolean(document.body && document.body.innerText && document.body.innerText.includes('dropped response sender'))
                })`).catch(() => ({ hasInp: false, dropped: false }));
                if (probe.hasInp) { hasInput = true; break; }
                if (probe.dropped) {
                    console.log(`  [Chrome] Transient Edge 500 on GET / (attempt ${navAttempt + 1}), retrying...`);
                    break;
                }
            }
        }
        assert.equal(hasInput, true, `Onboarding input must appear on clean Incognito visit (consoleErrors=${JSON.stringify(consoleErrors)})`);

        // Enter QA callsign and submit via real DOM events
        await client.eval(`(() => {
            const inp = document.querySelector('input.jr-onboard-input');
            inp.value = ${JSON.stringify(qaChromeName)};
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            document.querySelector('button.jr-onboard-submit').click();
        })()`);

        // Wait until /api/player/session succeeds and overlay unmounts
        let sessionEntry = null;
        for (let i = 0; i < 40; i++) {
            await new Promise(r => setTimeout(r, 250));
            const state = await client.eval(`({
                overlayGone: !document.querySelector('#jr-onboarding-overlay'),
                identity: JSON.parse(localStorage.getItem('jet-rush-player-identity') || 'null'),
                sessLog: (window.__qaNetLog || []).filter(e => e.url.includes('/api/player/session'))
            })`);
            if (state.overlayGone && state.identity && state.identity.playerId) {
                sessionEntry = state;
                break;
            }
        }
        assert.ok(sessionEntry, 'Onboarding must register isolated QA player in Chrome');
        qaIds.push(sessionEntry.identity.playerId);

        // Give menu 400ms to render clean, then press Space to start Normal Mode (triggers >1.9s delayed /api/run/start)
        await new Promise(r => setTimeout(r, 400));
        await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
        await new Promise(r => setTimeout(r, 60));
        await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });

        // Hold Space intermittently during flight until collision + verify-run completes
        let verifiedLog = null;
        for (let step = 0; step < 90; step++) {
            const thrustDown = (step % 4) < 2;
            await client.send('Input.dispatchKeyEvent', {
                type: thrustDown ? 'keyDown' : 'keyUp',
                key: ' ',
                code: 'Space',
                windowsVirtualKeyCode: 32
            });
            await new Promise(r => setTimeout(r, 350));
            const logs = await client.eval(`window.__qaNetLog || []`);
            const vEntry = logs.find(e => e.url.includes('/api/verify-run'));
            if (vEntry) {
                verifiedLog = { vEntry, logs };
                break;
            }
        }
        await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });

        assert.ok(verifiedLog, 'Chrome slow-start Normal Mode run MUST submit /api/verify-run (Incident A fixed!)');
        assert.equal(verifiedLog.vEntry.status, 200, `Chrome /api/verify-run expected 200, got ${verifiedLog.vEntry.status}`);
        assert.equal(verifiedLog.vEntry.body.verified, true);
        assert.equal(verifiedLog.vEntry.body.mode, 'standard');

        const startEntry = verifiedLog.logs.find(e => e.url.includes('/api/run/start'));
        assert.ok(startEntry && startEntry.durMs >= 1800, `Expected slow /api/run/start >=1800ms, saw ${startEntry && startEntry.durMs}ms`);

        const afterStorage = await client.eval(`({
            modeRecords: JSON.parse(localStorage.getItem('jet_rush_mode_records_v1') || 'null'),
            coins: Number(localStorage.getItem('jet_rush_coins') || '0')
        })`);
        assert.ok(afterStorage.modeRecords.standard.pilot > 0, 'Standard Pilot localStorage record must be > 0');
        assert.equal(afterStorage.modeRecords.daily.pilot, 0, 'Daily Pilot localStorage record must stay 0');

        // Wait 600ms for GameOver badge + screenshot, then click Menu and toggle Daily Card!
        await new Promise(r => setTimeout(r, 600));
        const ssGameOver = await client.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(ARTIFACT_QA_DIR, '01_chrome_slow_start_gameover_verified.png'), Buffer.from(ssGameOver.data, 'base64'));

        // Return to Menu (RTL left button at cx=380, cy=413 -> screen 507, 551)
        await client.click(507, 551);
        await new Promise(r => setTimeout(r, 500));
        const ssNormalMenu = await client.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(ARTIFACT_QA_DIR, '02_chrome_menu_normal_record.png'), Buffer.from(ssNormalMenu.data, 'base64'));

        // Toggle Daily Mission Card in RTL (opsX=442..932, y=58..148 -> screen cx=916, cy=137)
        await client.click(916, 137);
        await new Promise(r => setTimeout(r, 350));
        const ssDailyMenu = await client.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(ARTIFACT_QA_DIR, '03_chrome_menu_daily_zero_record.png'), Buffer.from(ssDailyMenu.data, 'base64'));

        return {
            playerId: sessionEntry.identity.playerId,
            slowStartMs: startEntry.durMs,
            verifyStatus: verifiedLog.vEntry.status,
            verifiedDistance: verifiedLog.vEntry.body.distance,
            modeRecords: afterStorage.modeRecords,
            coins: afterStorage.coins
        };
    } finally {
        if (client) client.close();
        try { chromeProc.kill('SIGKILL'); } catch (_) {}
        await new Promise(r => setTimeout(r, 300));
        try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (_) {}
    }
}

async function main() {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const qaNameA = `QA-موز-${suffix}`.slice(0, 16);
    const qaNameB = `QA-Att-${suffix}`.slice(0, 16);
    const qaChromeName = `QA-Webموز-${suffix}`.slice(0, 16);
    const qaIds = [];
    const results = {
        baseUrl: BASE_URL,
        expectedVersion: CONSTANTS.GAME_VERSION,
        rulesetVersion: RULESET_VERSION,
        qaPlayerIds: qaIds,
        gates: {}
    };

    console.log(`[v2.3.1-LIVE] Verifying Jet Rush v${CONSTANTS.GAME_VERSION} at ${BASE_URL}...`);

    // Gate 1: Live SPA serves v2.3.1, mode records storage, compiles cleanly, zero secret leaks
    const home = await api('/');
    assert.equal(home.status, 200);
    assert.ok(home.text.includes('2.3.1'), 'Live SPA must include v2.3.1');
    assert.ok(home.text.includes('jet_rush_mode_records_v1'), 'Live SPA must include v2.3.1 per-mode storage');
    for (const secret of ['ARVAN_EDGE_SECRET', 'arvan_jet_rush_sec_', 'CF_D1_API_TOKEN', 'PROMO_CODE_PEPPER', 'PROMO_ADMIN_SECRET']) {
        assert.equal(home.text.includes(secret), false, `Secret leak check failed for ${secret}`);
    }
    const scriptMatch = home.text.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch && scriptMatch[1].length > 50000);
    vm.compileFunction(scriptMatch[1], [], { filename: 'live-spa-v231.js' });
    results.gates.gate1_spa = 'PASS';
    console.log('  [PASS 1/8] Live SPA v2.3.1 syntax valid & zero secret leaks');

    // Gate 2: Unauthenticated /api/player/records -> 401
    const unauthRec = await api('/api/player/records');
    assert.equal(unauthRec.status, 401, 'Unauthenticated /api/player/records must reject 401');
    results.gates.gate2_records_auth = 'PASS';
    console.log('  [PASS 2/8] Unauthenticated /api/player/records rejected (401)');

    // Gate 3: QA Scenario A — New Account (Persian name) First Normal/Pilot Run Persistence, Wallet & Rank
    const sA = await api('/api/player/session', { method: 'POST', body: { displayName: qaNameA } });
    assert.equal(sA.status, 200, `Session create A failed: ${sA.status} ${sA.text}`);
    const idA = sA.json.playerId;
    const tokA = sA.json.playerToken;
    qaIds.push(idA);
    assert.deepEqual(sA.json.profile.stats.modeRecords, {
        standard: { cadet: 0, pilot: 0, ace: 0 },
        daily: { cadet: 0, pilot: 0, ace: 0 }
    });

    const startStd1 = await api('/api/run/start', { method: 'POST', token: tokA, body: { mode: 'standard', difficulty: 'pilot' } });
    assert.equal(startStd1.status, 200);
    assert.equal(startStd1.json.run.mode, 'standard');
    const run1 = findShortReplay(startStd1.json.run.seed, 'pilot');
    const wait1 = Math.max(0, Math.ceil((run1.sim.deathTick + 1) / 60 * 1000) - 800);
    if (wait1 > 0) await new Promise(r => setTimeout(r, wait1));

    const bodyStd1 = {
        token: startStd1.json.run.token,
        runId: startStd1.json.run.runId,
        challengeId: startStd1.json.challenge.challengeId,
        difficulty: 'pilot',
        mode: 'standard',
        gameVersion: CONSTANTS.GAME_VERSION,
        rulesetVersion: RULESET_VERSION,
        claimedDistance: run1.sim.distanceMeters,
        claimedCoins: run1.sim.coinsCollected,
        playerName: 'SpoofedShouldNotOverwrite',
        replay: {
            version: 1,
            tickRate: 60,
            totalTicks: run1.sim.deathTick + 1,
            initialThrust: false,
            toggles: run1.toggles
        }
    };
    const verStd1 = await api('/api/verify-run', { method: 'POST', token: tokA, body: bodyStd1 });
    assert.equal(verStd1.status, 200, `Standard/Pilot verify failed: ${verStd1.status} ${verStd1.text}`);
    assert.equal(verStd1.json.verified, true);
    assert.equal(verStd1.json.mode, 'standard');
    assert.equal(verStd1.json.modeRecords.standard.pilot, run1.sim.distanceMeters);
    assert.equal(verStd1.json.modeRecords.daily.pilot, 0);

    const profA1 = await api('/api/player/profile', { token: tokA });
    assert.equal(profA1.json.profile.displayName, qaNameA, 'verify-run must NEVER overwrite DB display_name');
    assert.equal(profA1.json.profile.stats.verifiedRuns, 1);

    const walletA1 = await api('/api/player/wallet', { token: tokA });
    assert.equal(walletA1.json.wallet.balance, run1.sim.coinsCollected);
    results.gates.gate3_new_account_normal_run = `PASS (dist=${run1.sim.distanceMeters}, coins=${run1.sim.coinsCollected})`;
    console.log(`  [PASS 3/8] QA Scenario A: New account '${qaNameA}' first Normal/Pilot run persisted (${run1.sim.distanceMeters}m, ${run1.sim.coinsCollected} coins)`);

    // Gate 4: QA Scenarios B & C — Independent Mode Records (Daily/Ace vs Standard/Pilot) + Non-Overwrite
    const startDailyAce = await api('/api/run/start', { method: 'POST', token: tokA, body: { mode: 'daily', difficulty: 'ace' } });
    assert.equal(startDailyAce.status, 200);
    assert.equal(startDailyAce.json.run.mode, 'daily');
    const run2 = findShortReplay(startDailyAce.json.run.seed, 'ace');
    const wait2 = Math.max(0, Math.ceil((run2.sim.deathTick + 1) / 60 * 1000) - 800);
    if (wait2 > 0) await new Promise(r => setTimeout(r, wait2));

    const bodyDailyAce = {
        token: startDailyAce.json.run.token,
        runId: startDailyAce.json.run.runId,
        challengeId: startDailyAce.json.challenge.challengeId,
        difficulty: 'ace',
        mode: 'daily',
        gameVersion: CONSTANTS.GAME_VERSION,
        rulesetVersion: RULESET_VERSION,
        claimedDistance: run2.sim.distanceMeters,
        claimedCoins: run2.sim.coinsCollected,
        replay: {
            version: 1,
            tickRate: 60,
            totalTicks: run2.sim.deathTick + 1,
            initialThrust: false,
            toggles: run2.toggles
        }
    };
    const verDailyAce = await api('/api/verify-run', { method: 'POST', token: tokA, body: bodyDailyAce });
    assert.equal(verDailyAce.status, 200, `Daily/Ace verify failed: ${verDailyAce.status} ${verDailyAce.text}`);

    const recsAfter2 = await api('/api/player/records', { token: tokA });
    assert.equal(recsAfter2.status, 200);
    assert.deepEqual(recsAfter2.json.modeRecords, {
        standard: { cadet: 0, pilot: run1.sim.distanceMeters, ace: 0 },
        daily: { cadet: 0, pilot: 0, ace: run2.sim.distanceMeters }
    });
    results.gates.gate4_per_mode_isolation = `PASS (std.pilot=${run1.sim.distanceMeters}, daily.ace=${run2.sim.distanceMeters}, daily.pilot=0)`;
    console.log(`  [PASS 4/8] QA Scenarios B & C: Independent mode records verified (${JSON.stringify(recsAfter2.json.modeRecords)})`);

    // Gate 5: QA Scenario D — Duplicate Run Submission Idempotency (409 RUN_ALREADY_CONSUMED, zero double reward)
    const walletBeforeDup = (await api('/api/player/wallet', { token: tokA })).json.wallet.balance;
    const dupRes = await api('/api/verify-run', { method: 'POST', token: tokA, body: bodyDailyAce });
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.json.error.code, 'RUN_ALREADY_CONSUMED');
    const walletAfterDup = (await api('/api/player/wallet', { token: tokA })).json.wallet.balance;
    assert.equal(walletAfterDup, walletBeforeDup);
    results.gates.gate5_duplicate_idempotency = 'PASS';
    console.log('  [PASS 5/8] QA Scenario D: Duplicate /api/verify-run -> 409 RUN_ALREADY_CONSUMED, single reward');

    // Gate 6: QA Scenario E — Cross-Account Run Hijack (403 RUN_OWNERSHIP_MISMATCH) + Tampered Replay (422)
    const sB = await api('/api/player/session', { method: 'POST', body: { displayName: qaNameB } });
    assert.equal(sB.status, 200);
    const idB = sB.json.playerId;
    const tokB = sB.json.playerToken;
    qaIds.push(idB);

    const startStdForHijack = await api('/api/run/start', { method: 'POST', token: tokA, body: { mode: 'standard', difficulty: 'pilot' } });
    const runH = findShortReplay(startStdForHijack.json.run.seed, 'pilot');
    const waitH = Math.max(0, Math.ceil((runH.sim.deathTick + 1) / 60 * 1000) - 800);
    if (waitH > 0) await new Promise(r => setTimeout(r, waitH));

    const hijackTry = await api('/api/verify-run', {
        method: 'POST',
        token: tokB,
        body: {
            token: startStdForHijack.json.run.token,
            runId: startStdForHijack.json.run.runId,
            challengeId: startStdForHijack.json.challenge.challengeId,
            difficulty: 'pilot',
            mode: 'standard',
            gameVersion: CONSTANTS.GAME_VERSION,
            rulesetVersion: RULESET_VERSION,
            claimedDistance: runH.sim.distanceMeters,
            claimedCoins: runH.sim.coinsCollected,
            replay: { version: 1, tickRate: 60, totalTicks: runH.sim.deathTick + 1, initialThrust: false, toggles: runH.toggles }
        }
    });
    assert.equal(hijackTry.status, 403);
    assert.equal(hijackTry.json.error.code, 'RUN_OWNERSHIP_MISMATCH');

    const tamperTry = await api('/api/verify-run', {
        method: 'POST',
        token: tokA,
        body: {
            token: startStdForHijack.json.run.token,
            runId: startStdForHijack.json.run.runId,
            challengeId: startStdForHijack.json.challenge.challengeId,
            difficulty: 'pilot',
            mode: 'standard',
            gameVersion: CONSTANTS.GAME_VERSION,
            rulesetVersion: RULESET_VERSION,
            claimedDistance: runH.sim.distanceMeters + 50,
            claimedCoins: runH.sim.coinsCollected + 25,
            replay: { version: 1, tickRate: 60, totalTicks: runH.sim.deathTick + 1, initialThrust: false, toggles: runH.toggles }
        }
    });
    assert.ok(tamperTry.status === 422 || tamperTry.status === 400, `Expected 422/400 on tampered score, got ${tamperTry.status} ${tamperTry.text}`);
    assert.ok(tamperTry.json && tamperTry.json.error && /MISMATCH|IMPOSSIBLE|COIN/i.test(tamperTry.json.error.code));
    results.gates.gate6_hijack_and_tamper = 'PASS';
    console.log('  [PASS 6/8] QA Scenario E: Cross-account hijack (403) & tampered score (422) blocked');

    // Gate 7: v2.2.1 & v2.3.0 Security Regressions (Duplicate username 409, DEFAULT_SECRET 401, Public leaderboard zero playerId)
    const dupUser = await api('/api/player/session', { method: 'POST', body: { displayName: qaNameA.toUpperCase() } });
    assert.equal(dupUser.status, 409);
    assert.equal(dupUser.json.error.code, 'USERNAME_TAKEN');

    const [b64P, b64S] = tokB.split('.');
    const pObj = JSON.parse(uint8ArrayToUtf8(base64UrlDecode(b64P)));
    pObj.playerId = idA;
    const tamperedTok = `${base64UrlEncode(utf8ToUint8Array(JSON.stringify(pObj)))}.${b64S}`;
    const rTamper = await api('/api/player/records', { token: tamperedTok });
    assert.equal(rTamper.status, 401);

    const forgedDef = await signPlayerToken(idA, qaNameA, { kid: 'v1', sessionVersion: 1 }, 'jet_rush_dev_fallback_secret_only_for_tests_not_production');
    const rDef = await api('/api/player/records', { token: forgedDef });
    assert.equal(rDef.status, 401);

    const pubLb = await api('/api/leaderboard?type=global&difficulty=pilot&limit=5');
    assert.equal(pubLb.status, 200);
    for (const row of (pubLb.json.leaderboard || [])) {
        assert.equal(row.playerId, undefined, 'Public leaderboard must NEVER expose raw playerId');
    }
    results.gates.gate7_security_regressions = 'PASS';
    console.log('  [PASS 7/8] v2.2.1 & v2.3.0 regressions (409 username, 401 tamper/DEFAULT_SECRET, zero raw playerId) verified');

    // Gate 8: Live Incognito Headless Chrome CDP with forced +1,900ms slow /api/run/start
    const browserRes = await runBrowserSlowStartQA(qaChromeName, qaIds);
    results.gates.gate8_chrome_slow_start = browserRes;
    console.log(`  [PASS 8/8] Live Chrome Incognito slow /api/run/start (${browserRes.slowStartMs}ms) -> /api/verify-run 200 (${browserRes.verifiedDistance}m, coins=${browserRes.coins})`);

    console.log('\n[v2.3.1-LIVE_SUMMARY_JSON_START]');
    console.log(JSON.stringify(results, null, 2));
    console.log('[v2.3.1-LIVE_SUMMARY_JSON_END]');
}

main().catch(err => {
    console.error('[v2.3.1-LIVE FAILED]:', err);
    process.exit(1);
});

