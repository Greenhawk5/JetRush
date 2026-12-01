import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { Difficulty, getDifficultyConfig } from '../src/client/config/difficulty.js';
import { Collision } from '../src/client/engine/Collision.js';

const noopAudio = {
    init() {}, unlock() {}, playZapperBuzz() {}, playExplosion() {}, playCoin() {},
    playMissileWarning() {}, playMissileLaunch() {}, playLaserCharge() {}, playLaserStart() {},
    playLaserStop() {}, stopThrust() {}, startThrust() {}, stopAllGameplayLoops() {},
    setMusicState() {}, playUiClick() {}, playUiBack() {}, playUiPause() {}, playUiWhoosh() {},
    playPlayerHurt() {}, playPlayerSlide() {}, playPlayerLand() {}, playFootstep() {},
    playBulletGroundHit() {}, playScientistPanic() {}, playScientistTrip() {},
    playScientistHit() {}, playScientistBounce() {}, playNewRecord() {}, setMuted() {}, isMuted: false
};
const noopParticles = {
    spawn() {}, spawnExplosion() {}, spawnSmoke() {}, spawnGroundHit() {},
    spawnBullets() {}, clear() {}, update() {}, render() {}
};

function simulateDensity(difficulty, seeds, targetMeters = 3000) {
    let totalFormations = 0;
    let totalWords = 0;
    let totalCoins = 0;
    let minWordDist = 99999;
    let overlaps = 0;
    let safetyViolations = 0;

    for (const seed of seeds) {
        const session = new GameSession(noopAudio, noopParticles);
        session.difficulty = difficulty;
        session.diffConfig = getDifficultyConfig(difficulty);
        session.spawnDirector.reset(seed, difficulty);
        session.projectileManager.reset(seed);
        session.scientistManager.reset(seed);
        session.state = SessionState.PLAYING;
        session.onPlayerDeath = () => {};

        const dt = 1 / 60;
        let prevWordCount = 0;
        let lastWordAt = -9999;

        while (session.distanceMeters < targetMeters) {
            session.player.x = -9999; // Keep player off corridor during geometric sweep
            session.update(dt, {
                isThrusting: false,
                consumeJustPressed: () => false,
                consumeKeyboardStart: () => false,
                consumePause: () => false
            });

            if (session.spawnDirector.wordFormationsSpawnedCount > prevWordCount) {
                prevWordCount = session.spawnDirector.wordFormationsSpawnedCount;
                if (session.distanceMeters < 160) {
                    assert.fail(`Word spawned too early at ${session.distanceMeters}m (<160m warmup guard)`);
                }
                if (lastWordAt > 0) {
                    minWordDist = Math.min(minWordDist, session.distanceMeters - lastWordAt);
                }
                lastWordAt = session.distanceMeters;
            }

            for (const c of session.entities.coins) {
                if (!c._seen) { c._seen = true; totalCoins++; }
                if (!c.active) continue;
                for (const z of session.entities.zappers) {
                    if (!z.active) continue;
                    const { x1, y1, x2, y2 } = z.getEndpoints();
                    const d = Math.sqrt(Collision.pointToSegmentDistanceSquared(c.x, c.y, x1, y1, x2, y2));
                    if (d < 22) overlaps++;
                    if (d < 42) safetyViolations++;
                }
            }
        }
        totalFormations += session.spawnDirector.formationsSpawnedCount;
        totalWords += session.spawnDirector.wordFormationsSpawnedCount;
    }

    const totalKm = (seeds.length * targetMeters) / 1000;
    return {
        formationsPerKm: totalFormations / totalKm,
        coinsPerKm: totalCoins / totalKm,
        wordsPerKm: totalWords / totalKm,
        stdShare: (totalFormations - totalWords) / Math.max(1, totalFormations),
        minWordDist,
        overlaps,
        safetyViolations
    };
}

test('Phase A: v1.3.0 collectible spawn density scales cleanly by difficulty and reduces saturation vs v1.2.2', () => {
    const seeds = [101, 202, 303, 404, 505, 606, 707, 808];
    const cadet = simulateDensity(Difficulty.CADET, seeds, 3000);
    const pilot = simulateDensity(Difficulty.PILOT, seeds, 3000);
    const ace = simulateDensity(Difficulty.ACE, seeds, 3000);

    // Difficulty ordering preserved cleanly
    assert.ok(cadet.formationsPerKm > pilot.formationsPerKm, 'CADET must spawn more coin waves than PILOT');
    assert.ok(pilot.formationsPerKm > ace.formationsPerKm, 'PILOT must spawn more coin waves than ACE');

    // Calibrated v1.6.0 breathable reduction targets (~43-48% less visual saturation vs v1.5.0)
    assert.ok(cadet.formationsPerKm >= 4.8 && cadet.formationsPerKm <= 7.2, `CADET formations/km expected ~5.8, got ${cadet.formationsPerKm.toFixed(2)}`);
    assert.ok(pilot.formationsPerKm >= 3.8 && pilot.formationsPerKm <= 5.8, `PILOT formations/km expected ~4.6, got ${pilot.formationsPerKm.toFixed(2)}`);
    assert.ok(ace.formationsPerKm >= 2.8 && ace.formationsPerKm <= 4.6, `ACE formations/km expected ~3.7, got ${ace.formationsPerKm.toFixed(2)}`);

    assert.ok(pilot.coinsPerKm >= 72 && pilot.coinsPerKm <= 120, `PILOT coins/km expected ~95 (down from ~170), got ${pilot.coinsPerKm.toFixed(1)}`);

    // Standard dominance >= 82% & rare word spacing >= 420m
    assert.ok(cadet.stdShare >= 0.82 && pilot.stdShare >= 0.82 && ace.stdShare >= 0.80, 'Standard coin formations must stay >=80% dominant');
    assert.ok(pilot.minWordDist >= 420, `Word formations must be separated by >=420m (got ${pilot.minWordDist}m)`);

    // Zero overlaps invariant
    assert.equal(cadet.overlaps + pilot.overlaps + ace.overlaps, 0, 'Must have ZERO overlaps');
    assert.equal(cadet.safetyViolations + pilot.safetyViolations + ace.safetyViolations, 0, 'Must have ZERO <42px safety violations');
});

test('Phase A: Daily challenge deterministic seeding remains exact across separate runs', () => {
    const a = simulateDensity(Difficulty.PILOT, ['2026-11-24'], 1500);
    const b = simulateDensity(Difficulty.PILOT, ['2026-11-24'], 1500);
    assert.deepEqual(a, b, 'Identical date seeds must yield bit-for-bit identical collectible density stats');
});

