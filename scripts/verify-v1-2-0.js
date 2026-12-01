// Version 1.2.0 Live Production Verification Script
// Tests ArvanCloud Edge deployment for Jet Rush v1.2.0

async function verifyV120() {
    const base = "https://jet-rush.alifaniani-w4asp.arvanedge.ir";
    console.log(`=== VERIFYING JET RUSH v1.2.0 PRODUCTION DEPLOYMENT AT ${base} ===`);

    // 1. GET /
    const r1 = await fetch(`${base}/`);
    console.log(`1. GET / -> Status: ${r1.status} (Content-Type: ${r1.headers.get('content-type')})`);
    const html = await r1.text();
    const hasV120 = html.includes('1.2.0');
    console.log(`   HTML size: ${html.length} bytes | v1.2.0 bundle verified: ${hasV120}`);
    if (!hasV120) {
        console.warn('   [WARNING] v1.2.0 string not found in index HTML bundle, might be caching or pending deploy.');
    }

    // 2. GET /api/daily-challenge
    const r2 = await fetch(`${base}/api/daily-challenge`);
    console.log(`2. GET /api/daily-challenge -> Status: ${r2.status}`);
    const daily = await r2.json();
    console.log(`   Daily Challenge: "${daily.challenge.title}" (Seed: ${daily.challenge.seed})`);

    // 3. POST /api/run/start with difficulty: 'ace'
    const r3 = await fetch(`${base}/api/run/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: daily.challenge.id, difficulty: "ace" })
    });
    console.log(`3. POST /api/run/start (Difficulty: ACE) -> Status: ${r3.status}`);
    const startData = await r3.json();
    const token = startData.run && startData.run.token;
    console.log(`   Issued Run ID: ${startData.run ? startData.run.runId : 'none'}`);
    console.log(`   Issued Token: ${token ? token.substring(0, 32) + '...' : 'none'}`);

    if (!token) {
        throw new Error("Missing token from /api/run/start");
    }

    // Decode token payload to verify difficulty and tokenVersion 2
    try {
        const payloadBase64 = token.split('.')[0];
        const payloadJson = Buffer.from(payloadBase64, 'base64url').toString('utf8');
        const payload = JSON.parse(payloadJson);
        console.log(`   Token payload difficulty: ${payload.difficulty} (Token Version: ${payload.tokenVersion}, Game Version: ${payload.gameVersion})`);
    } catch (e) {
        console.log(`   Note on payload decode: ${e.message}`);
    }

    // Wait 2.2 seconds for natural run duration
    console.log("   Waiting 2.2 seconds for natural run duration...");
    await new Promise(r => setTimeout(r, 2200));

    // 4. POST /api/verify-run (Valid submission with difficulty ACE)
    const validRun = {
        token: token,
        runId: startData.run.runId,
        challengeId: daily.challenge.id,
        difficulty: "ace",
        distance: 140,
        coins: 8,
        durationSeconds: 2,
        playerName: "AcePilot-120"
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

    // 6. GET /api/leaderboard (Difficulty: ACE)
    const r6 = await fetch(`${base}/api/leaderboard?type=global&difficulty=ace`);
    console.log(`6. GET /api/leaderboard?difficulty=ace -> Status: ${r6.status}`);
    const lbAce = await r6.json();
    console.log(`   ACE Leaderboard entries: ${lbAce.leaderboard ? lbAce.leaderboard.length : 0} (Source: ${lbAce.source})`);

    // 7. GET /api/leaderboard (Difficulty: CADET)
    const r7 = await fetch(`${base}/api/leaderboard?type=global&difficulty=cadet`);
    console.log(`7. GET /api/leaderboard?difficulty=cadet -> Status: ${r7.status}`);
    const lbCadet = await r7.json();
    console.log(`   CADET Leaderboard entries: ${lbCadet.leaderboard ? lbCadet.leaderboard.length : 0} (Source: ${lbCadet.source})`);

    console.log("=== ALL v1.2.0 PRODUCTION CHECKS COMPLETE ===");
}

verifyV120().catch(err => {
    console.error("Verification error:", err);
    process.exit(1);
});

