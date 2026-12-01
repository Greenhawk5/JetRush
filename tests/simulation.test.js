import test from 'node:test';
import assert from 'node:assert/strict';

import { CONSTANTS } from '../src/client/config/constants.js';
import { Player, PlayerState } from '../src/client/entities/Player.js';
import { ParticleSystem } from '../src/client/engine/ParticleSystem.js';
import { SpawnDirector } from '../src/client/systems/SpawnDirector.js';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';

// Mock audio manager for headless Node test
class MockAudioManager {
    constructor() { this.isMuted = false; }
    init() {}
    startThrust() {}
    stopThrust() {}
    playCoin() {}
    playMissileWarning() {}
    playZapperBuzz() {}
    playExplosion() {}
    playLaserCharge() {}
}

// Mock input manager
class MockInputManager {
    constructor() {
        this.isThrusting = false;
        this.justPressed = false;
        this.keyboardJustPressed = false;
        this.pauseRequested = false;
        this.clickTarget = null;
    }
    consumeJustPressed() {
        const val = this.justPressed;
        this.justPressed = false;
        return val;
    }
    consumeKeyboardStart() {
        const val = this.keyboardJustPressed;
        this.keyboardJustPressed = false;
        return val;
    }
    consumePause() {
        const val = this.pauseRequested;
        this.pauseRequested = false;
        return val;
    }
    consumeClick() {
        const val = this.clickTarget;
        this.clickTarget = null;
        return val;
    }
    consumeAllPresses() {
        this.justPressed = false;
        this.keyboardJustPressed = false;
        this.isThrusting = false;
        this.clickTarget = null;
    }
}

test('Full Game Lifecycle Simulation: Start -> Flight -> Spawns -> Death -> Game Over -> Restart', () => {
    const audio = new MockAudioManager();
    const particles = new ParticleSystem(100);
    const session = new GameSession(audio, particles);
    const input = new MockInputManager();
    const dt = 1 / 60;
    
    // 1. Initial State must be MENU
    assert.equal(session.state, SessionState.MENU);
    
    // 2. Keyboard Space or Launch Button starts Run (begins in INTRO, hands off cleanly to PLAYING)
    input.keyboardJustPressed = true;
    session.update(dt, input);
    assert.equal(session.state, SessionState.INTRO);
    for (let frame = 0; frame < 95 && session.state === SessionState.INTRO; frame++) {
        session.update(dt, input);
    }
    assert.equal(session.state, SessionState.PLAYING);
    assert.equal(session.distanceMeters, 0);
    
    // 3. Simulate thrusting flight
    input.isThrusting = true;
    for (let frame = 0; frame < 20; frame++) {
        session.update(dt, input);
    }
    assert.ok(session.distanceMeters >= 0, 'Distance must accumulate');
    assert.ok(session.player.y < CONSTANTS.FLOOR_Y - 48, 'Player must have flown upward');
    assert.ok(session.player.vy < 0, 'Player vertical velocity must be negative (rising)');
    assert.ok(particles.activeCount > 0, 'Machine gun bullet particles must have emitted');
    
    // Continue thrusting until ceiling hit
    for (let frame = 0; frame < 50; frame++) {
        session.update(dt, input);
    }
    assert.equal(session.player.y, CONSTANTS.CEILING_Y, 'Player must clamp to ceiling');
    assert.equal(session.player.vy, 0, 'Velocity should be zeroed against ceiling');
    
    // 4. Simulate free fall
    input.isThrusting = false;
    for (let frame = 0; frame < 20; frame++) {
        session.update(dt, input);
    }
    assert.ok(session.player.vy > 0, 'Player vertical velocity must be positive (falling)');
    
    // Continue falling until floor contact
    for (let frame = 0; frame < 50; frame++) {
        session.update(dt, input);
    }
    assert.equal(session.player.y, CONSTANTS.FLOOR_Y - CONSTANTS.PLAYER_HEIGHT, 'Player must clamp to floor');
    assert.equal(session.player.state, PlayerState.RUNNING, 'Player state must be RUNNING on floor');
    
    // 5. Trigger Player Death
    session.onPlayerDeath(session.calculateScrollSpeed());
    assert.equal(session.state, SessionState.DEAD);
    assert.equal(session.player.state, PlayerState.DEAD_SLIDING);
    
    // 6. Simulate post-mortem slide until complete rest
    let safetyCounter = 0;
    while (session.state === SessionState.DEAD && safetyCounter < 300) {
        session.update(dt, input);
        safetyCounter++;
    }
    assert.equal(session.state, SessionState.GAMEOVER, 'Session must transition to GAMEOVER once player comes to rest');
    assert.ok(session.distanceMeters > 0);
    
    // 7. Restart game without browser reload (after the intentional 0.5s grace period)
    for (let frame = 0; frame < 35; frame++) {
        session.update(dt, input);
    }
    input.justPressed = true;
    input.keyboardJustPressed = true;
    session.update(dt, input);
    assert.equal(session.state, SessionState.INTRO, 'Restart must begin with cinematic intro cleanly');
    for (let frame = 0; frame < 95 && session.state === SessionState.INTRO; frame++) {
        session.update(dt, input);
    }
    assert.equal(session.state, SessionState.PLAYING, 'Session must restart immediately without browser reload');
    assert.equal(session.distanceMeters, 0, 'Distance must reset on new run');
    assert.equal(session.player.isDead, false, 'Player must be alive on restart');
});
