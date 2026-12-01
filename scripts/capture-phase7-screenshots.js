import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'docs', 'phase-7', 'screenshots');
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
        remainingMs: 3600 * 1000 * 8,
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
        { rank: 1, playerId: 'p1', name: 'Pilot-1253', distance: 730, coins: 34 },
        { rank: 2, playerId: 'p2', name: 'Pilot-7995', distance: 586, coins: 17 },
        { rank: 3, playerId: 'p3', name: 'Pilot-7088', distance: 313, coins: 12 },
        { rank: 4, playerId: 'p4', name: 'Just a guy', distance: 227, coins: 3 },
        { rank: 5, playerId: 'p5', name: 'تاا', distance: 216, coins: 3 }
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
                res.end(JSON.stringify({ success: true, player: { playerId: 'qa-p1', displayName: 'QA-Pilot' } }));
                return;
            }
            if (url.pathname === '/api/run/start') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    success: true,
                    run: { runId: 'qa-run-1', token: 'qa-run-tok', seed: 123456, difficulty: 'pilot', mode: 'daily', gameVersion: '1.9.1', rulesetVersion: '1.9.0-r1' }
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
    close() { this.ws.close(); }
}

async function run() {
    const server = await startServer();
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}/`;
    const userDataDir = path.join(ROOT, '.tmp-chrome-p7-' + Date.now());

    const chrome = spawn(CHROME_PATH, [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--remote-debugging-port=9231',
        `--user-data-dir=${userDataDir}`,
        baseUrl
    ], { stdio: 'ignore' });

    try {
        let target = null;
        for (let i = 0; i < 30; i++) {
            await new Promise(r => setTimeout(r, 250));
            try {
                const list = await (await fetch('http://127.0.0.1:9231/json')).json();
                target = list.find(t => t.type === 'page');
                if (target) break;
            } catch (e) {}
        }
        if (!target) throw new Error('Chrome CDP target not ready');

        const cdp = new CDP(target.webSocketDebuggerUrl);
        await cdp.connect();
        await cdp.send('Page.enable');
        await cdp.send('Runtime.enable');
        await new Promise(r => setTimeout(r, 900));

        // Complete onboarding once via localStorage so we capture all 5 viewports cleanly
        await cdp.send('Runtime.evaluate', {
            expression: `localStorage.setItem('jet-rush-onboarding-complete','1'); localStorage.setItem('jet-rush-player-profile', JSON.stringify({displayName:'Greenhawk', createdAt:Date.now(), updatedAt:Date.now()})); location.reload();`
        });
        await new Promise(r => setTimeout(r, 1000));

        const snap = async (filename, width, height, mobile = false) => {
            await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
            await new Promise(r => setTimeout(r, 450));
            const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
            fs.writeFileSync(path.join(OUT_DIR, filename), Buffer.from(data, 'base64'));
            console.log('Captured:', filename);
        };

        await snap('portrait-360x800-menu-fa.png', 360, 800, true);
        await snap('portrait-390x844-menu-fa.png', 390, 844, true);
        await snap('portrait-430x932-menu-fa.png', 430, 932, true);
        await snap('landscape-844x390-menu-fa.png', 844, 390, true);
        await snap('desktop-1920x1080-menu-fa.png', 1920, 1080, false);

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

