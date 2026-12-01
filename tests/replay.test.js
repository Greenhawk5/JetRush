import test from 'node:test';
import assert from 'node:assert/strict';

import {
    runTokenStore,
    verifyGameplayPlausibility
} from '../src/server/security.js';

test('Replay protection allows initial submission and blocks duplicate replay attempts', () => {
    const runId = 'r_unique_replay_test_' + Date.now();
    
    // First submission: should not be consumed
    assert.equal(runTokenStore.isConsumed(runId), false);
    
    // Consume run
    const firstConsume = runTokenStore.consume(runId, { distance: 1500, coins: 80 });
    assert.equal(firstConsume, true);
    
    // Second submission: must be marked consumed and rejected
    assert.equal(runTokenStore.isConsumed(runId), true);
    const duplicateConsume = runTokenStore.consume(runId, { distance: 1500, coins: 80 });
    assert.equal(duplicateConsume, false);
});

test('Gameplay plausibility checks validate legitimate run parameters', () => {
    const now = Math.floor(Date.now() / 1000);
    const tokenPayload = {
        runId: 'r_plausible_01',
        challengeId: 'daily-2026-11-23',
        issuedAt: now - 65,
        expiresAt: now + 835
    };
    
    const validData = {
        runId: 'r_plausible_01',
        challengeId: 'daily-2026-11-23',
        distance: 1800,
        coins: 95,
        durationSeconds: 60
    };
    
    const res = verifyGameplayPlausibility(validData, tokenPayload);
    assert.equal(res.valid, true);
});

test('Gameplay plausibility rejects impossible speeds exceeding physical maximums', () => {
    const now = Math.floor(Date.now() / 1000);
    const tokenPayload = {
        runId: 'r_speed_hack',
        challengeId: 'daily-2026-11-23',
        issuedAt: now - 30,
        expiresAt: now + 870
    };
    
    // 50,000 meters in 10 seconds (5000 m/s is impossible)
    const speedHackData = {
        runId: 'r_speed_hack',
        challengeId: 'daily-2026-11-23',
        distance: 50000,
        coins: 100,
        durationSeconds: 10
    };
    
    const res = verifyGameplayPlausibility(speedHackData, tokenPayload);
    assert.equal(res.valid, false);
    assert.equal(res.error, 'INVALID_SCORE');
});

test('Gameplay plausibility rejects impossible coin density', () => {
    const now = Math.floor(Date.now() / 1000);
    const tokenPayload = {
        runId: 'r_coin_hack',
        challengeId: 'daily-2026-11-23',
        issuedAt: now - 50,
        expiresAt: now + 850
    };
    
    // 500 meters but 99,999 coins collected
    const coinHackData = {
        runId: 'r_coin_hack',
        challengeId: 'daily-2026-11-23',
        distance: 500,
        coins: 99999,
        durationSeconds: 30
    };
    
    const res = verifyGameplayPlausibility(coinHackData, tokenPayload);
    assert.equal(res.valid, false);
    assert.equal(res.error, 'INVALID_SCORE');
    assert.match(res.message, /exceed physical maximum density/);
});

test('Gameplay plausibility rejects duration mismatch with server elapsed time', () => {
    const now = Math.floor(Date.now() / 1000);
    const tokenPayload = {
        runId: 'r_duration_hack',
        challengeId: 'daily-2026-11-23',
        issuedAt: now - 10, // Token was issued 10 seconds ago
        expiresAt: now + 890
    };
    
    // Player claims to have played for 300 seconds
    const durationHackData = {
        runId: 'r_duration_hack',
        challengeId: 'daily-2026-11-23',
        distance: 5000,
        coins: 200,
        durationSeconds: 300
    };
    
    const res = verifyGameplayPlausibility(durationHackData, tokenPayload);
    assert.equal(res.valid, false);
    assert.equal(res.error, 'INVALID_GAMEPLAY_DATA');
    assert.match(res.message, /exceeds elapsed server time/);
});

