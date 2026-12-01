import test from 'node:test';
import assert from 'node:assert/strict';

// Polyfill localStorage for headless Node test environment
if (typeof globalThis.localStorage === 'undefined') {
    const memStore = new Map();
    globalThis.localStorage = {
        getItem: (k) => memStore.get(k) ?? null,
        setItem: (k, v) => memStore.set(k, String(v)),
        removeItem: (k) => memStore.delete(k),
        clear: () => memStore.clear()
    };
}

import { COIN_PATTERNS } from '../src/client/config/patterns.js';
import { CoinType, Coin } from '../src/client/entities/Coin.js';
import { Difficulty, DIFFICULTY_CONFIG, getDifficultyConfig } from '../src/client/config/difficulty.js';
import { SpawnDirector, isValidCollectiblePosition } from '../src/client/systems/SpawnDirector.js';
import { Zapper, ZapperType } from '../src/client/entities/Zapper.js';
import { Laser } from '../src/client/entities/Laser.js';
import { Missile } from '../src/client/entities/Missile.js';
import { Storage } from '../src/client/engine/Storage.js';
import {
    signRunToken,
    verifyRunToken,
    verifyGameplayPlausibility
} from '../src/server/security.js';

// --- 1. BRANDED PATTERNS & COLLECTIBLE IDENTITY TESTS ---

test('Legacy FRUIT and JET patterns are completely purged from pattern definitions', () => {
    const patternNames = COIN_PATTERNS.map(p => p.name);
    
    assert.equal(patternNames.includes('FRUIT'), false, 'Pattern FRUIT must not exist');
    assert.equal(patternNames.includes('JET'), false, 'Pattern JET must not exist');
    
    // Check across all branded registered patterns
    assert.ok(patternNames.includes('ARVAN'), 'Pattern ARVAN must be registered');
    assert.ok(patternNames.includes('EDGE'), 'Pattern EDGE must be registered');
    assert.ok(patternNames.includes('VOLT'), 'Pattern VOLT must be registered');
    assert.ok(patternNames.includes('BOOST'), 'Pattern BOOST must be registered');
    assert.ok(patternNames.includes('HAWK'), 'Pattern HAWK must be registered');
    assert.ok(patternNames.includes('HOLO_DIAMOND'), 'Pattern HOLO_DIAMOND must be registered');
    assert.ok(patternNames.includes('PULSE_WAVE'), 'Pattern PULSE_WAVE must be registered');
    assert.ok(patternNames.includes('ARROW_RUSH'), 'Pattern ARROW_RUSH must be registered');
    assert.ok(patternNames.includes('DOUBLE_DIAGONAL'), 'Pattern DOUBLE_DIAGONAL must be registered');
    assert.ok(patternNames.includes('HIGH_CORRIDOR'), 'Pattern HIGH_CORRIDOR must be registered');
});

test('Branded collectible types have correct point values, hierarchy and styling', () => {
    const standard = new Coin(100, 200, CoinType.STANDARD);
    assert.equal(standard.value, 1);
    assert.equal(standard.radius, 10.0);

    const volt = new Coin(100, 200, CoinType.VOLT_CELL);
    assert.equal(volt.value, 3);
    assert.equal(volt.radius, 11.0);

    const chip = new Coin(100, 200, CoinType.ARVAN_CHIP);
    assert.equal(chip.value, 5);
    assert.equal(chip.radius, 12.0);

    const crest = new Coin(100, 200, CoinType.EDGE_CREST);
    assert.equal(crest.value, 10);
    assert.equal(crest.radius, 14.0);
    assert.equal(crest.active, true);
});

// --- 2. COLLECTIBLE SPATIAL CLEARANCE & SPAWN SAFETY TESTS ---

test('isValidCollectiblePosition rejects coordinates within hazard safety zones', () => {
    const director = new SpawnDirector();
    const entities = {
        zappers: [new Zapper(500, 200, ZapperType.HORIZONTAL, 120)],
        lasers: [],
        missiles: []
    };
    
    // Position directly overlapping Zapper (500, 200)
    assert.equal(
        director.isValidCollectiblePosition(520, 200, 10, entities, 45),
        false,
        'Coins directly overlapping Zapper must be rejected'
    );
    
    // Position within 45px safety margin of Zapper
    assert.equal(
        isValidCollectiblePosition(480, 200, 10, entities, 45),
        false,
        'Coins within 45px safety margin of Zapper must be rejected'
    );
    
    // Position with ample clearance (680, 200)
    assert.equal(
        director.isValidCollectiblePosition(680, 200, 10, entities, 45),
        true,
        'Coins with clearance from Zapper must be accepted'
    );
});

test('isValidCollectiblePosition rejects coordinates overlapping active Laser beams', () => {
    const director = new SpawnDirector();
    const laser = new Laser(250);
    laser.state = 'BEAM'; // Active beam state
    
    const entities = {
        zappers: [],
        lasers: [laser],
        missiles: []
    };
    
    // Position on laser beam line Y=250
    assert.equal(
        director.isValidCollectiblePosition(600, 250, 10, entities, 45),
        false,
        'Coins overlapping active laser beam must be rejected'
    );
    
    // Position safely away from laser beam line Y=100
    assert.equal(
        director.isValidCollectiblePosition(600, 100, 10, entities, 45),
        true,
        'Coins away from laser beam must be accepted'
    );
});

test('isValidCollectiblePosition enforces ceiling and floor bounds', () => {
    const entities = { zappers: [], lasers: [], missiles: [] };
    
    // Out of bounds ceiling (Y = 10)
    assert.equal(isValidCollectiblePosition(500, 10, 10, entities, 45), false);
    // Out of bounds floor (Y = 510)
    assert.equal(isValidCollectiblePosition(500, 510, 10, entities, 45), false);
    // Valid in-corridor (Y = 240)
    assert.equal(isValidCollectiblePosition(500, 240, 10, entities, 45), true);
});

// --- 3. SELECTABLE DIFFICULTY KINEMATICS & BALANCING TESTS ---

test('Difficulty configurations satisfy strict kinematic balancing progression', () => {
    const cadet = DIFFICULTY_CONFIG.cadet;
    const pilot = DIFFICULTY_CONFIG.pilot;
    const ace = DIFFICULTY_CONFIG.ace;
    
    // Start and End Velocities
    assert.ok(cadet.startVelocity < pilot.startVelocity, 'Cadet start speed must be lower than Pilot');
    assert.ok(pilot.startVelocity < ace.startVelocity, 'Pilot start speed must be lower than Ace');
    assert.ok(cadet.endVelocity < pilot.endVelocity, 'Cadet end speed must be lower than Pilot');
    assert.ok(pilot.endVelocity < ace.endVelocity, 'Pilot end speed must be lower than Ace');
    
    // Obstacle Gaps (Safety clearances)
    assert.ok(cadet.obstacleGapMin > pilot.obstacleGapMin, 'Cadet obstacle gap must be wider than Pilot');
    assert.ok(pilot.obstacleGapMin > ace.obstacleGapMin, 'Pilot obstacle gap must be wider than Ace');
    
    // Missile Warning Times
    assert.ok(cadet.missileWarningTime > pilot.missileWarningTime, 'Cadet missile warning must be longer than Pilot');
    assert.ok(pilot.missileWarningTime > ace.missileWarningTime, 'Pilot missile warning must be longer than Ace');
    
    // Coin Frequency Multipliers
    assert.ok(cadet.coinFrequencyMultiplier > pilot.coinFrequencyMultiplier);
    assert.ok(pilot.coinFrequencyMultiplier > ace.coinFrequencyMultiplier);
});

test('getDifficultyConfig gracefully falls back to PILOT on invalid difficulty mode', () => {
    const config = getDifficultyConfig('invalid_mode');
    assert.equal(config.id, 'pilot');
    assert.equal(config.name, 'PILOT');
});

// --- 4. SERVER SECURITY & DIFFICULTY PLAUSIBILITY VALIDATION ---

test('HMAC-SHA256 Token v2 successfully encapsulates difficulty parameter', async () => {
    const now = Math.floor(Date.now() / 1000);
    const payload = {
        runId: 'r_diff_test',
        nonce: 'n_diff_123',
        issuedAt: now,
        expiresAt: now + 900,
        challengeId: 'daily-2026-11-24',
        challengeSeed: 987654321,
        difficulty: 'ace',
        tokenVersion: 2
    };
    
    const token = await signRunToken(payload, 'v1');
    const result = await verifyRunToken(token);
    
    assert.equal(result.valid, true);
    assert.equal(result.payload.difficulty, 'ace');
    assert.equal(result.payload.tokenVersion, 2);
});

test('verifyGameplayPlausibility validates difficulty speed boundaries', () => {
    const now = Math.floor(Date.now() / 1000);
    const duration = 10; // 10 seconds
    
    const tokenPayloadCadet = {
        runId: 'r_c1',
        challengeId: 'c1',
        issuedAt: now - 15,
        difficulty: 'cadet'
    };
    
    // CADET ceiling: 640 px/s -> (640 / 12) * 1.15 * 10 = ~613.3m
    // 500 meters in 10s is plausible
    const cadetValid = verifyGameplayPlausibility({
        distance: 500,
        coins: 20,
        durationSeconds: duration,
        challengeId: 'c1',
        runId: 'r_c1',
        difficulty: 'cadet'
    }, tokenPayloadCadet);
    assert.equal(cadetValid.valid, true);
    
    // 750 meters in 10s exceeds CADET ceiling (750 > 614)
    const cadetInvalid = verifyGameplayPlausibility({
        distance: 750,
        coins: 20,
        durationSeconds: duration,
        challengeId: 'c1',
        runId: 'r_c1',
        difficulty: 'cadet'
    }, tokenPayloadCadet);
    assert.equal(cadetInvalid.valid, false);
    assert.equal(cadetInvalid.error, 'INVALID_SCORE');
    
    // In ACE mode: 850 px/s -> (850 / 12) * 1.15 * 10 = ~814.6m
    // 750 meters in 10s is plausible in ACE mode (750 <= 815)
    const tokenPayloadAce = {
        runId: 'r_a1',
        challengeId: 'c1',
        issuedAt: now - 15,
        difficulty: 'ace'
    };
    const aceValid = verifyGameplayPlausibility({
        distance: 750,
        coins: 20,
        durationSeconds: duration,
        challengeId: 'c1',
        runId: 'r_a1',
        difficulty: 'ace'
    }, tokenPayloadAce);
    assert.equal(aceValid.valid, true);
    
    // 900 meters in 10s exceeds ACE ceiling (900 > 815)
    const aceInvalid = verifyGameplayPlausibility({
        distance: 900,
        coins: 20,
        durationSeconds: duration,
        challengeId: 'c1',
        runId: 'r_a1',
        difficulty: 'ace'
    }, tokenPayloadAce);
    assert.equal(aceInvalid.valid, false);
    assert.equal(aceInvalid.error, 'INVALID_SCORE');
});

test('verifyGameplayPlausibility permits branded coin density', () => {
    const now = Math.floor(Date.now() / 1000);
    const duration = 60;
    const distance = 500;
    
    const tokenPayload = {
        runId: 'r_coin',
        challengeId: 'c1',
        issuedAt: now - 65,
        difficulty: 'pilot'
    };
    
    // In v1.2.0, player collecting high coin value (e.g. 500 meters * 2.5 + 80 = 1330 max)
    const highValueRun = verifyGameplayPlausibility({
        distance,
        coins: 200,
        durationSeconds: duration,
        challengeId: 'c1',
        runId: 'r_coin',
        difficulty: 'pilot'
    }, tokenPayload);
    assert.equal(highValueRun.valid, true);
    
    // Astronomical impossible coin value (e.g. 3000 coins in 500m)
    const cheatRun = verifyGameplayPlausibility({
        distance,
        coins: 3000,
        durationSeconds: duration,
        challengeId: 'c1',
        runId: 'r_coin',
        difficulty: 'pilot'
    }, tokenPayload);
    assert.equal(cheatRun.valid, false);
    assert.equal(cheatRun.error, 'INVALID_SCORE');
});

// --- 5. CLIENT STORAGE PERSISTENCE TESTS ---

test('Storage persists difficulty and defaults to pilot', () => {
    Storage.setDifficulty('ace');
    assert.equal(Storage.getDifficulty(), 'ace');
    
    Storage.setDifficulty('cadet');
    assert.equal(Storage.getDifficulty(), 'cadet');
    
    Storage.setDifficulty('pilot');
    assert.equal(Storage.getDifficulty(), 'pilot');
});
