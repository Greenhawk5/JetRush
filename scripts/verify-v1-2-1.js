// Version 1.2.1 Live Production Verification Script
// Tests ArvanCloud Edge deployment for Jet Rush v1.2.1

async function verifyV121() {
    const base = "https://jet-rush.alifaniani-w4asp.arvanedge.ir";
    console.log(`=== VERIFYING JET RUSH v1.2.1 PRODUCTION DEPLOYMENT AT ${base} ===`);

    // 1. GET /
    const r1 = await fetch(`${base}/`);
    console.log(`1. GET / -> Status: ${r1.status} (Content-Type: ${r1.headers.get('content-type')})`);
    const html = await r1.text();
    const hasV121 = html.includes('1.2.1');
    console.log(`   HTML size: ${html.length} bytes | v1.2.1 bundle verified: ${hasV121}`);
    if (!hasV121) {
        console.warn('   [WARNING] v1.2.1 string not found in index HTML bundle, might be caching or pending deploy.');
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

    // Decode token payload to verify difficulty and tokenVersion 2, gameVersion 1.2.1
    try {
        const payloadBase64 = token.split('.')[0];
        const payloadJson = Buffer.from(payloadBase64, 'base64url').toString('utf8');
        const payload = JSON.parse(payloadJson);
        console.log(`   Token payload difficulty: ${payload.difficulty} (Token Version: ${payload.tokenVersion}, Game Version: ${payload.gameVersion})`);
        if (payload.gameVersion !== '1.2.1') {
            console.warn(`   [WARNING] Expected gameVersion 1.2.1 but got ${payload.gameVersion}`);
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
        distance: 120,
        coins: 10,
        durationSeconds: 2,
        playerName: "Pilot-121"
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

    console.log("=== ALL v1.2.1 PRODUCTION CHECKS COMPLETE ===");
}

verifyV121().catch(err => {
    console.error("Verification failed:", err);
    process.exit(1);
});

