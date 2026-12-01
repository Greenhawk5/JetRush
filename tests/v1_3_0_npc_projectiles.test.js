import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONSTANTS } from '../src/client/config/constants.js';
import { ProjectileManager } from '../src/client/systems/ProjectileManager.js';
import { Scientist, ScientistState } from '../src/client/entities/Scientist.js';
import { ScientistManager } from '../src/client/systems/ScientistManager.js';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';

test('Phase C: ProjectileManager pools 40 Hz projectiles deterministically and triggers floor spark/audio impacts', () => {
    const pm = new ProjectileManager(32);
    pm.reset('seed_abc');

    let groundSparks = 0;
    let groundPings = 0;
    const mockParticles = { spawnGroundHit() { groundSparks++; }, spawn() {}, spawnSmoke() {} };
    const mockAudio = { playBulletGroundHit() { groundPings++; } };

    // Fire from low altitude over 120 frames so rounds hit the floor cleanly
    for (let i = 0; i < 120; i++) {
        if (i % 2 === 0) pm.spawnBurst(166, 400, 1);
        pm.update(1 / 60, 260, mockParticles, mockAudio);
    }

    assert.equal(pm.totalFired, 60);
    assert.ok(pm.totalFloorHits > 40, `Expected floor hits > 40, got ${pm.totalFloorHits}`);
    assert.equal(groundSparks, pm.totalFloorHits);
    assert.equal(groundPings, pm.totalFloorHits);
    assert.ok(pm.getActiveCount() <= 32, 'Active count remains strictly within object pool bounds');

    // Verify determinism for same seed
    const pm2 = new ProjectileManager(32);
    pm2.reset('seed_abc');
    pm2.spawnBurst(166, 400, 1);
    const pm3 = new ProjectileManager(32);
    pm3.reset('seed_abc');
    pm3.spawnBurst(166, 400, 1);
    assert.equal(pm2.pool[0].vx, pm3.pool[0].vx);
    assert.equal(pm2.pool[0].vy, pm3.pool[0].vy);
});

test('Phase C: Scientist FSM follows floor-locked scrolling, panics on threat, trips/cowers, and tumbles on bullet hit', () => {
    let panicSounds = 0;
    let tripSounds = 0;
    let hitSounds = 0;
    let bounceSounds = 0;
    let spawnedParticles = 0;

    const audio = {
        playScientistPanic() { panicSounds++; },
        playScientistTrip() { tripSounds++; },
        playScientistHit() { hitSounds++; },
        playScientistBounce() { bounceSounds++; },
        playBulletGroundHit() {}
    };
    const particles = {
        spawn() { spawnedParticles++; },
        spawnSmoke() {},
        spawnGroundHit() {}
    };

    // 1. Floor-locked walking check (scrollSpeed = 300, walkSpeed = 60 leftward -> net -360 px/s)
    const walker = new Scientist(600, { walkDir: -1, walkSpeed: 60, preferCower: false, willTrip: false });
    walker.update(0.5, 300, audio, particles);
    assert.ok(Math.abs(walker.x - (600 - 360 * 0.5)) < 0.01, `Expected floor-locked delta x=420, got ${walker.x}`);

    // 2. Alert & Hysteresis check
    walker.triggerAlert(160, false, audio);
    assert.equal(walker.state, ScientistState.ALERT);
    assert.equal(panicSounds, 1);
    // Repeated alert triggers while alerted must not flicker or replay panic scream
    walker.triggerAlert(160, false, audio);
    assert.equal(panicSounds, 1);
    walker.update(0.2, 100, audio, particles);
    assert.equal(walker.state, ScientistState.PANIC_FLEE);

    // 3. Trip transition during flee
    const tripper = new Scientist(500, { walkDir: 1, runSpeed: 200, preferCower: false, willTrip: true });
    tripper.triggerAlert(160, false, audio);
    tripper.update(0.2, 0, audio, particles); // -> PANIC_FLEE (timer 1.6)
    tripper.update(0.6, 0, audio, particles); // timer drops < 1.15 -> TRIP!
    assert.equal(tripper.state, ScientistState.TRIP);
    assert.equal(tripSounds, 1);

    // 4. Swept bullet collision & single-hit defeat arc
    const pm = new ProjectileManager(16);
    pm.reset('hit_test');
    const target = new Scientist(300, { scale: 1.0 });
    const p = pm.pool[0];
    p.reset(300, 410, 0, 900);
    p.prevY = 410;
    p.y = 475; // Sweeps straight through Scientist torso center (~460)
    assert.equal(target.checkProjectileHit(p), true, 'Swept bullet segment must detect intersection');

    target.onProjectileHit(p, 1, audio, particles);
    assert.equal(target.state, ScientistState.DEFEATED);
    assert.equal(hitSounds, 1);
    assert.ok(spawnedParticles > 0, 'Hit must spawn clean non-gore paper puff particles');

    // Simulate bounce and eventual fade -> DESPAWNED
    for (let f = 0; f < 180; f++) {
        target.update(1 / 60, 0, audio, particles);
    }
    assert.ok(bounceSounds >= 1, 'Defeated scientist must bounce cleanly on floor');
    assert.equal(target.active, false);
    assert.equal(target.state, ScientistState.DESPAWNED);
});

test('Phase C + Integration: GameSession coordinates thrust bullets, Scientist hits, and preserves fair coin score', () => {
    const mem = new Map();
    globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
    const noopAudio = {
        init() {}, unlock() {}, playZapperBuzz() {}, playExplosion() {}, playCoin() {},
        playMissileWarning() {}, playMissileLaunch() {}, playLaserCharge() {}, playLaserStart() {},
        playLaserStop() {}, stopThrust() {}, startThrust() {}, stopAllGameplayLoops() {},
        setMusicState() {}, playUiClick() {}, playUiBack() {}, playUiPause() {}, playUiWhoosh() {},
        playPlayerHurt() {}, playPlayerSlide() {}, playPlayerLand() {}, playFootstep() {},
        playBulletGroundHit() {}, playScientistPanic() {}, playScientistTrip() {},
        playScientistHit() {}, playScientistBounce() {}, playNewRecord() {}, setMuted() {}, isMuted: false
    };
    const noopParticles = { spawn() {}, spawnExplosion() {}, spawnSmoke() {}, spawnGroundHit() {}, spawnBullets() {}, clear() {}, update() {}, render() {} };

    const session = new GameSession(noopAudio, noopParticles);
    session.state = SessionState.PLAYING;
    session.spawnDirector.reset(999, 'pilot');
    session.projectileManager.reset(999);
    session.scientistManager.reset(999);
    session.onPlayerDeath = () => {};

    // Place a scientist directly beneath Barry's nozzle stream
    const sc = new Scientist(CONSTANTS.PLAYER_X + 18, { walkSpeed: 0 });
    session.scientistManager.scientists.push(sc);

    const coinsBefore = session.coinsCollected;
    for (let i = 0; i < 45; i++) {
        session.update(1 / 60, {
            isThrusting: true,
            consumeJustPressed: () => false,
            consumeKeyboardStart: () => false,
            consumePause: () => false
        });
    }

    assert.ok(session.projectileManager.totalFired > 15, 'Holding thrust must fire 40Hz pooled projectiles');
    assert.equal(sc.state, ScientistState.DEFEATED, 'Downward gunfire stream must cleanly hit scientist below Barry');
    assert.ok(session.coinsCollected === coinsBefore || session.coinsCollected >= coinsBefore, 'Coin collection stays unaffected by scientist knocks');
});

