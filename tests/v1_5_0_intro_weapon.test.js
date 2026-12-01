import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CONSTANTS } from '../src/client/config/constants.js';
import { Player, PlayerState } from '../src/client/entities/Player.js';
import { ParticleSystem } from '../src/client/engine/ParticleSystem.js';
import { ProjectileManager } from '../src/client/systems/ProjectileManager.js';
import { IntroSequence, IntroState } from '../src/client/systems/IntroSequence.js';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { AUDIO_ASSET_MANIFEST, decodeBase64ToArrayBuffer } from '../src/client/audio/AudioAssets.js';
import { SoundCueId, SOUND_REGISTRY } from '../src/client/audio/SoundRegistry.js';

const mockStore = new Map();
globalThis.localStorage = {
    getItem: (k) => (mockStore.has(k) ? mockStore.get(k) : null),
    setItem: (k, v) => mockStore.set(k, String(v)),
    removeItem: (k) => mockStore.delete(k),
    clear: () => mockStore.clear()
};
if (typeof globalThis.fetch === 'undefined') {
    globalThis.fetch = async () => ({ ok: false });
}

function createTrackingAudio() {
    const calls = { wallSmash: 0, explosion: 0, thrustStarts: 0, thrustStops: 0, musicStates: [] };
    return {
        calls,
        isMuted: false,
        init() {},
        unlock() {},
        startThrust() { calls.thrustStarts++; },
        stopThrust() { calls.thrustStops++; },
        stopAllGameplayLoops() { calls.thrustStops++; },
        setMusicState(s) { calls.musicStates.push(s); },
        playUiWhoosh() {},
        playUiClick() {},
        playUiBack() {},
        playUiPause() {},
        playWallSmash() { calls.wallSmash++; },
        playExplosion() { calls.explosion++; },
        playScientistPanic() {},
        playScientistHit() {},
        playScientistTrip() {},
        playScientistBounce() {},
        playBulletGroundHit() {},
        playCoin() {},
        playZapperBuzz() {},
        playMissileWarning() {},
        playMissileLaunch() {},
        playLaserCharge() {},
        playLaserStart() {},
        playLaserStop() {},
        playPlayerHurt() {},
        playPlayerSlide() {},
        playNewRecord() {}
    };
}

class TestInput {
    constructor() {
        this.isThrusting = false;
        this.justPressed = false;
        this.keyboardJustPressed = false;
        this.pauseRequested = false;
        this.escapeRequested = false;
        this.pointerDown = false;
        this.clickTarget = null;
    }
    consumeJustPressed() { const v = this.justPressed; this.justPressed = false; return v; }
    consumeKeyboardStart() { const v = this.keyboardJustPressed; this.keyboardJustPressed = false; return v; }
    consumePause() { const v = this.pauseRequested; this.pauseRequested = false; return v; }
    consumeEscape() { const v = this.escapeRequested; this.escapeRequested = false; return v; }
    consumeAllPresses() {
        this.justPressed = false;
        this.keyboardJustPressed = false;
        this.pauseRequested = false;
        this.escapeRequested = false;
        this.isThrusting = false;
        this.pointerDown = false;
        this.clickTarget = null;
    }
}

test('v2.4.0 Version sync, debug geometry disabled in production, and worker gameVersion updated', () => {
    assert.equal(CONSTANTS.GAME_VERSION, '2.4.0');
    assert.equal(CONSTANTS.DEBUG_GEOMETRY, false, 'DEBUG_GEOMETRY must remain disabled in production');
    const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
    assert.equal(pkg.version, '2.4.0');
    const workerSrc = fs.readFileSync(path.resolve('src/server/worker.js'), 'utf8');
    assert.ok(
        workerSrc.includes("gameVersion: '2.4.0'") || workerSrc.includes('gameVersion: CONSTANTS.GAME_VERSION'),
        'Worker run token payload must stamp v2.4.0 or CONSTANTS.GAME_VERSION'
    );
});

test('Weapon Transform: localToWorld & getWeaponTransform remain barrel-aligned across all rotations and altitudes', () => {
    const player = new Player();
    const rotations = [0, -0.24, 0.18, 0.32];
    const altitudes = [CONSTANTS.CEILING_Y, 240, CONSTANTS.FLOOR_Y - player.height];

    for (const rot of rotations) {
        for (const py of altitudes) {
            player.x = 160;
            player.y = py;
            player.rotation = rot;

            const wt = player.getWeaponTransform();
            const len = Math.hypot(wt.muzzleX - wt.mountX, wt.muzzleY - wt.mountY);
            assert.ok(
                Math.abs(len - Player.WEAPON_BARREL_LENGTH) < 1e-6,
                `Barrel length mismatch (${len} !== ${Player.WEAPON_BARREL_LENGTH}) at rot=${rot}`
            );
            const dirLen = Math.hypot(wt.dirX, wt.dirY);
            assert.ok(Math.abs(dirLen - 1.0) < 1e-6, 'Direction unit vector must be normalized');

            // Verify muzzle stays behind center back line (Barry's jetpack side, never chest/head)
            const centerX = player.x + player.width / 2;
            const centerY = player.y + player.height / 2;
            assert.ok(wt.mountX < centerX, `Weapon mount (${wt.mountX}) must stay behind Barry's torso (${centerX})`);
            assert.ok(wt.muzzleY > centerY, `Weapon muzzle (${wt.muzzleY}) must exit below jetpack mount (${centerY})`);
        }
    }
});

test('Projectile Spawning: bullets originate cleanly from weapon muzzle along coaxial vector and clamp initial tail', () => {
    const player = new Player();
    player.x = 160;
    player.y = 210;
    player.rotation = -0.21;

    const pm = new ProjectileManager(32);
    const ps = new ParticleSystem(64);
    const audio = createTrackingAudio();
    const weapon = player.getWeaponTransform();

    pm.spawnBurst(weapon.muzzleX, weapon.muzzleY, 2, weapon);
    const spawned = pm.pool.filter(p => p.active);
    assert.equal(spawned.length, 2, 'Expected 2 pooled bullets spawned from burst');

    for (const p of spawned) {
        const distFromMuzzle = Math.hypot(p.spawnX - weapon.muzzleX, p.spawnY - weapon.muzzleY);
        assert.ok(distFromMuzzle <= 4.0, `Projectile spawn (${p.spawnX}, ${p.spawnY}) must track muzzle within 4px, got ${distFromMuzzle}`);
        assert.ok(p.vy > 800, 'Projectile velocity must propel downward at high speed');
    }

    // Step 1 frame -> projectile travels forward from spawn point (never inside chest)
    pm.update(1 / 60, 290, ps, audio, weapon);
    for (const p of spawned) {
        assert.ok(p.y > p.spawnY, 'Projectile must advance along downward barrel vector');
        assert.ok(pm.muzzleFlashTimer > 0, 'Muzzle flash timer must ignite on burst');
        assert.equal(pm.muzzleAngle, weapon.fireAngle, 'Muzzle flash orientation must lock to barrel vector');
    }
});

test('Audio Integration: wall_smash OGG payload and Cue Registry wiring are complete', () => {
    assert.ok(typeof AUDIO_ASSET_MANIFEST.wall_smash === 'string' && AUDIO_ASSET_MANIFEST.wall_smash.length > 100);
    const ab = decodeBase64ToArrayBuffer(AUDIO_ASSET_MANIFEST.wall_smash);
    assert.equal(Buffer.from(ab).subarray(0, 4).toString('ascii'), 'OggS', 'wall_smash must contain valid OggS stream');
    assert.equal(SoundCueId.WALL_SMASH, 'wall_smash');
    assert.ok(SOUND_REGISTRY[SoundCueId.WALL_SMASH], 'SOUND_REGISTRY must declare WALL_SMASH cue');
});

test('IntroSequence & GameSession: complete breach timeline, SFX/music delay, input lock, scientist scare & clean PLAYING handoff', () => {
    const audio = createTrackingAudio();
    const ps = new ParticleSystem(250);
    const session = new GameSession(audio, ps);
    const input = new TestInput();
    const dt = 1 / 60;

    session.startRun();
    assert.equal(session.state, SessionState.INTRO);
    assert.equal(session.introSequence.state, IntroState.PREPARING);
    assert.equal(session.distanceMeters, 0);
    assert.equal(session.sessionDuration, 0);
    assert.equal(audio.calls.musicStates[audio.calls.musicStates.length - 1], 'silent');

    // Attempt premature input, pause click, and space press during early INTRO
    input.isThrusting = true;
    input.justPressed = true;
    input.pauseRequested = true;
    session.handleClick(CONSTANTS.VIEW_WIDTH - 65, 25, input); // HUD Pause coordinate

    // Step 15 frames (0.25s) -> crosses PREPARING (0.18s) into WALL_BREACH detonation!
    for (let f = 0; f < 15; f++) {
        input.isThrusting = true;
        session.update(dt, input);
    }

    assert.equal(session.state, SessionState.INTRO, 'Pause or click must NOT interrupt INTRO');
    assert.equal(session.introSequence.wallBreached, true, 'Wall must breach at ~0.18s');
    assert.equal(session.introSequence.fragments.length, 22, '22 physics WallFrags must spawn on breach');
    assert.ok(session.introSequence.shakeMagnitude >= 10, 'Camera shake must ignite on detonation');
    assert.ok(session.introSequence.flashTimer > 0, 'Warm screen flash must ignite on detonation');
    assert.equal(audio.calls.wallSmash, 1, 'wall_smash SFX must trigger once at detonation');
    assert.equal(audio.calls.explosion, 1, 'explosion SFX must trigger once at detonation');
    assert.equal(session.distanceMeters, 0, 'Distance score must stay 0 during intro');
    assert.equal(session.sessionDuration, 0, 'Playable sessionDuration must stay 0 during intro');
    assert.equal(session.entities.zappers.length, 0, 'No hazards may spawn during intro');
    assert.equal(session.entities.coins.length, 0, 'No coins may spawn during intro');

    // Advance past song_start_delay (0.70s after 0.18s = 0.88s, ~56 frames total) -> gameplay music fades in!
    for (let f = 0; f < 45; f++) {
        session.update(dt, input);
    }
    assert.ok(audio.calls.musicStates.includes('gameplay'), 'Gameplay music must start after 0.70s delay post-breach');
    assert.ok(
        session.introSequence.corridorScientists.some(s => s.state !== 'WALK'),
        'Corridor scientists must panic on wall explosion'
    );

    // Finish remaining frames until clean HANDOFF -> PLAYING (~1.44s total)
    let safety = 0;
    while (session.state === SessionState.INTRO && safety < 60) {
        session.update(dt, input);
        safety++;
    }
    assert.equal(session.state, SessionState.PLAYING, 'Intro must transition deterministically into PLAYING');
    assert.equal(session.introSequence.state, IntroState.COMPLETED);
    assert.equal(session.player.x, CONSTANTS.PLAYER_X, 'Barry must arrive at exact canonical PLAYER_X');
    assert.equal(session.player.y, CONSTANTS.FLOOR_Y - session.player.height, 'Barry must land cleanly on FLOOR_Y');
    assert.equal(session.player.vy, 0);
    assert.equal(session.player.rotation, 0);
    assert.equal(session.player.state, PlayerState.RUNNING);
    assert.equal(session.sessionDuration, 0, 'Playable timer must start fresh at handoff frame');
    assert.equal(session.distanceMeters, 0, 'Distance meter must start at 0m on handoff frame');
    assert.ok(session.scientistManager.scientists.length > 0, 'Panicked corridor scientists must seamlessly hand off');
});

test('IntroSequence Abort Safety: returnToMenu() mid-intro resets timers, debris, shake, and loops cleanly', () => {
    const audio = createTrackingAudio();
    const ps = new ParticleSystem(150);
    const session = new GameSession(audio, ps);
    const input = new TestInput();

    session.startRun();
    for (let f = 0; f < 20; f++) {
        session.update(1 / 60, input);
    }
    assert.equal(session.state, SessionState.INTRO);
    assert.ok(session.introSequence.fragments.length > 0);

    session.returnToMenu();
    assert.equal(session.state, SessionState.MENU);
    assert.equal(session.introSequence.state, IntroState.IDLE);
    assert.equal(session.introSequence.fragments.length, 0);
    assert.equal(session.introSequence.shakeTimer, 0);
    assert.equal(session.introSequence.flashTimer, 0);
    assert.equal(session.distanceMeters, 0);
});
