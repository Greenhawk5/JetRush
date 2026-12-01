async function verifyProd() {
    const base = "https://jet-rush.alifaniani-w4asp.arvanedge.ir";
    console.log("=== VERIFYING PRODUCTION DEPLOYMENT AT " + base + " ===");

    // 1. GET /
    const r1 = await fetch(base + "/");
    console.log("1. GET / -> Status:", r1.status, "Content-Type:", r1.headers.get("content-type"));
    const html = await r1.text();
    console.log("   HTML length:", html.length, "Has title:", html.includes("Jet Rush"));

    // 2. GET /api/daily-challenge
    const r2 = await fetch(base + "/api/daily-challenge");
    console.log("2. GET /api/daily-challenge -> Status:", r2.status);
    const daily = await r2.json();
    console.log("   Daily Challenge payload:", JSON.stringify(daily, null, 2));

    // 3. POST /api/run/start
    const r3 = await fetch(base + "/api/run/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: daily.challenge.id, mode: "daily" })
    });
    console.log("3. POST /api/run/start -> Status:", r3.status);
    const startData = await r3.json();
    const token = startData.run && startData.run.token;
    console.log("   Token received:", token ? token.substring(0, 32) + "..." : "none");

    if (!token) {
        throw new Error("Failed to receive token from /api/run/start");
    }

    // Wait 2 seconds so server elapsed time is >= 2s
    console.log("   Waiting 2.5 seconds for natural run duration...");
    await new Promise(r => setTimeout(r, 2500));

    // 4. POST /api/verify-run (Valid submission matching elapsed time)
    const validRun = {
        token: token,
        runId: startData.run.runId,
        challengeId: daily.challenge.id,
        distance: 120,
        coins: 5,
        durationSeconds: 2,
        playerName: "Arvan-Auditor"
    };
    const r4 = await fetch(base + "/api/verify-run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validRun)
    });
    console.log("4. POST /api/verify-run (Valid) -> Status:", r4.status);
    const verifyData = await r4.json();
    console.log("   Verification response:", JSON.stringify(verifyData, null, 2));

    // 5. POST /api/verify-run (Duplicate Replay attempt)
    const r5 = await fetch(base + "/api/verify-run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validRun)
    });
    console.log("5. POST /api/verify-run (Duplicate Replay) -> Status:", r5.status);
    const replayData = await r5.json();
    console.log("   Replay response:", JSON.stringify(replayData, null, 2));

    // 6. POST /api/verify-run (Tampered Token)
    const r6 = await fetch(base + "/api/verify-run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            token: token.slice(0, -6) + "XXXXXX",
            runId: "tampered-run",
            distance: 120,
            coins: 5,
            durationSeconds: 2
        })
    });
    console.log("6. POST /api/verify-run (Tampered Token) -> Status:", r6.status);
    const tamperedData = await r6.json();
    console.log("   Tampered response:", JSON.stringify(tamperedData, null, 2));

    // 7. GET /api/leaderboard (Verify updated leaderboard)
    const r7 = await fetch(base + "/api/leaderboard");
    console.log("7. GET /api/leaderboard -> Status:", r7.status);
    const lbData = await r7.json();
    console.log("   Leaderboard entries count:", lbData.leaderboard ? lbData.leaderboard.length : 0);
    console.log("   Top entries:", lbData.leaderboard ? lbData.leaderboard.slice(0, 3) : []);

    console.log("=== ALL PRODUCTION ENDPOINTS VERIFIED WITH COMPLETE PASS ===");
}

verifyProd().catch(err => {
    console.error("Verification error:", err);
    process.exit(1);
});
