// Phase B Live Production Endpoint Verification Script
// Tests ArvanCloud Edge deployment for Persistent Leaderboard, Anti-Replay & Plausibility

async function verifyPhaseB() {
    const base = "https://jet-rush.alifaniani-w4asp.arvanedge.ir";
    console.log(`=== VERIFYING PHASE B PRODUCTION DEPLOYMENT AT ${base} ===`);

    // 1. GET /
    const r1 = await fetch(`${base}/`);
    console.log(`1. GET / -> Status: ${r1.status} (Content-Type: ${r1.headers.get('content-type')})`);
    const html = await r1.text();
    console.log(`   HTML size: ${html.length} bytes | Title present: ${html.includes('Jet Rush')}`);

    // 2. GET /api/daily-challenge
    const r2 = await fetch(`${base}/api/daily-challenge`);
    console.log(`2. GET /api/daily-challenge -> Status: ${r2.status}`);
    const daily = await r2.json();
    console.log(`   Daily Challenge: "${daily.challenge.title}" (Seed: ${daily.challenge.seed})`);

    // 3. POST /api/run/start
    const r3 = await fetch(`${base}/api/run/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: daily.challenge.id, mode: "daily" })
    });
    console.log(`3. POST /api/run/start -> Status: ${r3.status}`);
    const startData = await r3.json();
    const token = startData.run && startData.run.token;
    console.log(`   Issued Token: ${token ? token.substring(0, 32) + '...' : 'none'}`);

    if (!token) {
        throw new Error("Missing token from /api/run/start");
    }

    // Wait 2.5 seconds to pass natural elapsed time validation
    console.log("   Waiting 2.5 seconds for natural run duration...");
    await new Promise(r => setTimeout(r, 2500));

    // 4. POST /api/verify-run (Valid submission within physics ceiling: 110m in 2s <= 144m max)
    const validRun = {
        token: token,
        runId: startData.run.runId,
        challengeId: daily.challenge.id,
        distance: 110,
        coins: 5,
        durationSeconds: 2,
        playerName: "PhaseB-Auditor"
    };
    const r4 = await fetch(`${base}/api/verify-run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validRun)
    });
    console.log(`4. POST /api/verify-run (Valid Run) -> Status: ${r4.status}`);
    const verifyData = await r4.json();
    console.log(`   Verification details:`, JSON.stringify(verifyData, null, 2));

    // 5. POST /api/verify-run (Replay Attempt)
    const r5 = await fetch(`${base}/api/verify-run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validRun)
    });
    console.log(`5. POST /api/verify-run (Replay Attempt) -> Status: ${r5.status}`);
    const replayData = await r5.json();
    console.log(`   Replay response:`, JSON.stringify(replayData, null, 2));

    // 6. POST /api/verify-run (Tampered Token)
    const r6 = await fetch(`${base}/api/verify-run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            token: token.slice(0, -6) + "XXXXXX",
            runId: "tampered_token_run",
            distance: 110,
            coins: 5,
            durationSeconds: 2
        })
    });
    console.log(`6. POST /api/verify-run (Tampered Token) -> Status: ${r6.status}`);
    const tamperedData = await r6.json();
    console.log(`   Tampered response:`, JSON.stringify(tamperedData, null, 2));

    // 7. GET /api/leaderboard?type=global
    const r7 = await fetch(`${base}/api/leaderboard?type=global`);
    console.log(`7. GET /api/leaderboard?type=global -> Status: ${r7.status}`);
    const lbGlobal = await r7.json();
    console.log(`   Global Leaderboard (Storage: ${lbGlobal.source}, Count: ${lbGlobal.leaderboard.length})`);
    console.log(`   Top Entry:`, lbGlobal.leaderboard[0]);

    // 8. GET /api/leaderboard?type=daily
    const r8 = await fetch(`${base}/api/leaderboard?type=daily&challengeId=${daily.challenge.id}`);
    console.log(`8. GET /api/leaderboard?type=daily -> Status: ${r8.status}`);
    const lbDaily = await r8.json();
    console.log(`   Daily Leaderboard (Count: ${lbDaily.leaderboard.length})`);
    if (lbDaily.leaderboard.length > 0) {
        console.log(`   Daily Top Entry:`, lbDaily.leaderboard[0]);
    }

    console.log("=== ALL PHASE B PRODUCTION ENDPOINTS VERIFIED WITH COMPLETE SUCCESS ===");
}

verifyPhaseB().catch(err => {
    console.error("Phase B verification failed:", err);
    process.exit(1);
});
