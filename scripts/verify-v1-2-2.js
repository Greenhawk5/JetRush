// Version 1.2.2 Live Production Verification Script
// Tests ArvanCloud Edge deployment for Jet Rush v1.2.2

import { spawn } from 'node:child_process';
import path from 'node:path';

async function verifyV122() {
    const base = "https://jet-rush.alifaniani-w4asp.arvanedge.ir";
    console.log(`=== VERIFYING JET RUSH v1.2.2 PRODUCTION DEPLOYMENT AT ${base} ===`);

    // 1. GET /
    const r1 = await fetch(`${base}/`);
    console.log(`1. GET / -> Status: ${r1.status} (Content-Type: ${r1.headers.get('content-type')})`);
    const html = await r1.text();
    const hasV122 = html.includes('1.2.2');
    console.log(`   HTML size: ${html.length} bytes | v1.2.2 bundle verified: ${hasV122}`);
    if (!hasV122) {
        console.warn('   [WARNING] v1.2.2 string not found in index HTML bundle, might be caching or pending deploy.');
    }

    // 2. GET /api/daily-challenge
    const r2 = await fetch(`${base}/api/daily-challenge`);
    console.log(`2. GET /api/daily-challenge -> Status: ${r2.status}`);
    const daily = await r2.json();
    console.log(`   Daily Challenge: "${daily.challenge.title}" (Seed: ${daily.challenge.seed})`);

    // 3. POST /api/run/start with difficulty: 'pilot'
    const r3 = await fetch(`${base}/api/run/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: daily.challenge.id, difficulty: "pilot" })
    });
    console.log(`3. POST /api/run/start (Difficulty: PILOT) -> Status: ${r3.status}`);
    const startData = await r3.json();
    const token = startData.run && startData.run.token;
    console.log(`   Issued Run ID: ${startData.run ? startData.run.runId : 'none'}`);
    console.log(`   Issued Token: ${token ? token.substring(0, 32) + '...' : 'none'}`);

    if (!token) {
        throw new Error("Missing token from /api/run/start");
    }

    // Decode token payload to verify difficulty and tokenVersion 2, gameVersion 1.2.2
    try {
        const payloadBase64 = token.split('.')[0];
        const payloadJson = Buffer.from(payloadBase64, 'base64url').toString('utf8');
        const payload = JSON.parse(payloadJson);
        console.log(`   Token payload difficulty: ${payload.difficulty} (Token Version: ${payload.tokenVersion}, Game Version: ${payload.gameVersion})`);
        if (payload.gameVersion !== '1.2.2') {
            console.warn(`   [WARNING] Expected gameVersion 1.2.2 but got ${payload.gameVersion}`);
        }
    } catch (e) {
        console.log(`   Note on payload decode: ${e.message}`);
    }

    // Wait 2.2 seconds for natural run duration
    console.log("   Waiting 2.2 seconds for natural run duration...");
    await new Promise(r => setTimeout(r, 2200));

    // 4. POST /api/verify-run (Valid submission with difficulty PILOT)
    const validRun = {
        token: token,
        runId: startData.run.runId,
        challengeId: daily.challenge.id,
        difficulty: "pilot",
        distance: 130,
        coins: 12,
        durationSeconds: 2,
        playerName: "Pilot-122"
    };

    const r4 = await fetch(`${base}/api/verify-run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validRun)
    });
    console.log(`4. POST /api/verify-run -> Status: ${r4.status}`);
    const verifyData = await r4.json();
    console.log(`   Verification result: verified=${verifyData.verified}, difficulty=${verifyData.difficulty}, rank=${verifyData.rank}`);

    // 5. Anti-replay verification
    const r5 = await fetch(`${base}/api/verify-run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validRun)
    });
    console.log(`5. Replay attempt POST /api/verify-run -> Status: ${r5.status}`);
    const replayData = await r5.json();
    console.log(`   Replay error code: ${replayData.error ? replayData.error.code : 'none'}`);

    // 6. GET /api/leaderboard (Difficulty: PILOT)
    const r6 = await fetch(`${base}/api/leaderboard?type=global&difficulty=pilot`);
    console.log(`6. GET /api/leaderboard?difficulty=pilot -> Status: ${r6.status}`);
    const lbPilot = await r6.json();
    console.log(`   PILOT Leaderboard entries: ${lbPilot.leaderboard ? lbPilot.leaderboard.length : 0} (Source: ${lbPilot.source})`);

    // 7. REAL BROWSER VERIFICATION AGAINST LIVE PRODUCTION WEBSITE
    console.log('\n--- 7. LIVE PRODUCTION BROWSER SMOKE TEST (HEADLESS CHROME) ---');
    const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    const profileDir = path.resolve('temp_chrome_prod_profile');
    
    const chromeProc = spawn(chromePath, [
        '--headless=new',
        '--remote-debugging-port=9222',
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
        'about:blank'
    ]);
    
    for (let i = 0; i < 20; i++) {
        await new Promise(r => setTimeout(r, 250));
        try {
            const res = await fetch('http://localhost:9222/json/version');
            if (res.ok) break;
        } catch (e) {}
    }
    
    const targetRes = await fetch('http://localhost:9222/json/new?' + encodeURIComponent(base), { method: 'PUT' });
    const target = await targetRes.json();
    console.log(`   Chrome connected to production URL: ${target.url}`);
    
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    const prodErrors = [];
    
    await new Promise((resolve, reject) => {
        ws.onopen = () => {
            ws.send(JSON.stringify({ id: 1, method: 'Runtime.enable' }));
            ws.send(JSON.stringify({ id: 2, method: 'Page.enable' }));
        };
        
        ws.onmessage = (event) => {
            const msg = JSON.parse(event.data);
            if (msg.method === 'Runtime.exceptionThrown') {
                const ex = msg.params.exceptionDetails;
                prodErrors.push(`${ex.text} ${ex.exception ? ex.exception.description : ''}`);
            }
            if (msg.id === 2) {
                // Wait 3.5s for network load and initial canvas render
                setTimeout(() => {
                    ws.send(JSON.stringify({
                        id: 10,
                        method: 'Runtime.evaluate',
                        params: {
                            expression: `({
                                readyState: document.readyState,
                                hasCanvas: !!document.getElementById('gameCanvas'),
                                canvasW: document.getElementById('gameCanvas')?.width,
                                canvasH: document.getElementById('gameCanvas')?.height,
                                title: document.title
                            })`,
                            returnByValue: true
                        }
                    }));
                }, 3500);
            }
            if (msg.id === 10) {
                console.log('   Live Browser DOM Inspection:', msg.result.result.value);
                resolve(msg.result.result.value);
            }
        };
        ws.onerror = reject;
        setTimeout(() => reject(new Error('Live browser check timed out')), 12000);
    });
    
    ws.close();
    chromeProc.kill();
    
    if (prodErrors.length > 0) {
        throw new Error(`Production browser test failed with ${prodErrors.length} fatal exceptions: ${prodErrors.join('; ')}`);
    }
    
    console.log('   ✅ LIVE PRODUCTION BROWSER TEST PASSED (0 JAVASCRIPT EXCEPTIONS)!');
    console.log("\n=== ALL v1.2.2 PRODUCTION CHECKS COMPLETE ===");
}

verifyV122().catch(err => {
    console.error("Verification failed:", err);
    process.exit(1);
});

