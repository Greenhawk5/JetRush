import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'docs', 'phase-6', 'screenshots');
fs.mkdirSync(OUT_DIR, { recursive: true });

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const HTML = fs.readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf8');

const MOCK_CHALLENGE = {
    success: true,
    challenge: {
        id: 'daily-2026-11-25',
        date: '2026-11-25',
        seed: 987654321,
        title: 'OPERATION NOVEMBER THRUST',
        titleFa: 'عملیات پیشرانش آبان',
        source: 'ai_generated',
        generationSource: 'ai',
        remainingMs: 3600 * 1000 * 9,
        rules: {
            mode: 'daily',
            difficulty: 'pilot',
            description: 'High-voltage containment arcs sweep Sector 7. Maintain steady altitude.',
            descriptionFa: 'قوس‌های ولتاژ بالا در بخش هفتم فعال‌اند. ارتفاع پرواز را ثابت نگه دارید.'
        }
    }
};

const MOCK_LEADERBOARD = {
    success: true,
    type: 'global',
    difficulty: 'pilot',
    source: 'cloudflare_d1',
    leaderboard: [
        { rank: 1, playerId: 'p1', name: 'Greenhawk', distance: 2840, coins: 142 },
        { rank: 2, playerId: 'p2', name: 'AryanJet', distance: 2190, coins: 98 },
        { rank: 3, playerId: 'p3', name: 'Pilot-7088', distance: 1650, coins: 71 },
        { rank: 4, playerId: 'p4', name: 'SkyFalcon', distance: 1210, coins: 54 },
        { rank: 5, playerId: 'p5', name: 'NovaWing', distance: 890, coins: 38 }
    ]
};

function startServer() {
    return new Promise((resolve) => {
        const srv = http.createServer((req, res) => {
            const url = new URL(req.url, 'http://127.0.0.1');
            if (url.pathname === '/api/daily-challenge') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(MOCK_CHALLENGE));
                return;
            }
            if (url.pathname.startsWith('/api/leaderboard') || url.pathname.startsWith('/api/daily-challenge/leaderboard')) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(MOCK_LEADERBOARD));
                return;
            }
            if (url.pathname === '/api/player/session') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, playerId: 'qa-p1', playerToken: 'qa-tok1', profile: { displayName: 'QA-Pilot' } }));
                return;
            }
            if (url.pathname === '/api/player/profile') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, player: { playerId: 'qa-p1', displayName: 'GreenhawkQA' } }));
                return;
            }
            if (url.pathname === '/api/run/start') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    run: { runId: 'qa-run-1', token: 'qa-run-tok', seed: 123456, difficulty: 'pilot', mode: 'standard', gameVersion: '1.9.0', rulesetVersion: '1.9.0-r1' }
                }));
                return;
            }
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(HTML);
        });
        srv.listen(0, '127.0.0.1', () => resolve(srv));
    });
}

class CDP {
    constructor(wsUrl) {
        this.ws = new WebSocket(wsUrl);
        this.id = 1;
        this.pending = new Map();
    }
    connect() {
        return new Promise((resolve, reject) => {
            this.ws.onopen = resolve;
            this.ws.onerror = reject;
            this.ws.onmessage = (ev) => {
                const msg = JSON.parse(ev.data);
                if (msg.id && this.pending.has(msg.id)) {
                    const { resolve: r, reject: j } = this.pending.get(msg.id);
                    this.pending.delete(msg.id);
                    if (msg.error) j(new Error(msg.error.message));
                    else r(msg.result);
                }
            };
        });
    }
    send(method, params = {}) {
        const id = this.id++;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.ws.send(JSON.stringify({ id, method, params }));
        });
    }
    close() {
        this.ws.close();
    }
}

async function run() {
    const server = await startServer();
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/`;
    const userDataDir = path.join(ROOT, '.tmp-chrome-qa-' + Date.now());

    const chrome = spawn(CHROME_PATH, [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--remote-debugging-port=9229',
        `--user-data-dir=${userDataDir}`,
        baseUrl
    ], { stdio: 'ignore' });

    try {
        let target = null;
        for (let i = 0; i < 30; i++) {
            await new Promise(r => setTimeout(r, 250));
            try {
                const list = await (await fetch('http://127.0.0.1:9229/json')).json();
                target = list.find(t => t.type === 'page');
                if (target) break;
            } catch (e) {}
        }
        if (!target) throw new Error('Chrome CDP target not ready');

        const cdp = new CDP(target.webSocketDebuggerUrl);
        await cdp.connect();
        await cdp.send('Page.enable');
        await cdp.send('Runtime.enable');
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
        await new Promise(r => setTimeout(r, 1200));

        const snap = async (filename) => {
            const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
            fs.writeFileSync(path.join(OUT_DIR, filename), Buffer.from(data, 'base64'));
            console.log('Captured:', filename);
        };

        // 1. Desktop 1920x1080 Onboarding (FA)
        await snap('desktop-1920x1080-onboarding-fa.png');

        // 2. Mobile Portrait 390x844 Onboarding (FA)
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        await new Promise(r => setTimeout(r, 350));
        await snap('mobile-portrait-390x844-onboarding-fa.png');

        // Complete onboarding via real DOM input + submit button
        await cdp.send('Runtime.evaluate', {
            expression: `(() => {
                const inp = document.getElementById('jr-callsign-input');
                inp.value = 'GreenhawkQA';
                inp.dispatchEvent(new Event('input', { bubbles: true }));
                document.getElementById('jr-onboard-submit').click();
            })()`
        });
        await new Promise(r => setTimeout(r, 900));

        // 3. Mobile Portrait 390x844 Menu (FA)
        await snap('mobile-portrait-390x844-menu-fa.png');

        // 4. Mobile Portrait 390x844 Gameplay (press Space to launch)
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
        await new Promise(r => setTimeout(r, 120));
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
        await new Promise(r => setTimeout(r, 2200));
        await snap('mobile-portrait-390x844-gameplay.png');

        // Return to menu for remaining menu captures
        await cdp.send('Runtime.evaluate', {
            expression: `localStorage.setItem('jet-rush-onboarding-complete','1'); location.reload();`
        });
        await new Promise(r => setTimeout(r, 1000));

        // 5. Desktop 1920x1080 Menu (FA)
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
        await new Promise(r => setTimeout(r, 500));
        await snap('desktop-1920x1080-menu-fa.png');

        // 6. Mobile Landscape 844x390 Menu (FA)
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
        await new Promise(r => setTimeout(r, 400));
        await snap('mobile-landscape-844x390-menu-fa.png');

        // Switch to English (en) for EN captures
        await cdp.send('Runtime.evaluate', {
            expression: `localStorage.setItem('jet-rush-settings', JSON.stringify({ version: 1, language: 'en', audio: { muted: false, masterVolume: 0.85, musicVolume: 0.55, sfxVolume: 0.90 } })); location.reload();`
        });
        await new Promise(r => setTimeout(r, 1000));

        // 7. Desktop 1366x768 Menu (EN)
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
        await new Promise(r => setTimeout(r, 400));
        await snap('desktop-1366x768-menu-en.png');

        // 8. Mobile Portrait 360x800 Menu (EN)
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 2, mobile: true });
        await new Promise(r => setTimeout(r, 400));
        await snap('mobile-portrait-360x800-menu-en.png');

        cdp.close();
    } finally {
        chrome.kill();
        server.close();
        try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (e) {}
    }
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});

