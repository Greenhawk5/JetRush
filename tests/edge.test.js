import test from 'node:test';
import assert from 'node:assert/strict';

export function verifyRunPhysics(data) {
    if (!data || typeof data.distance !== 'number' || typeof data.durationSeconds !== 'number') {
        return { valid: false, reason: 'Invalid payload structure' };
    }
    if (data.distance < 0 || data.durationSeconds <= 0) {
        return { valid: false, reason: 'Negative values not permitted' };
    }
    
    // Max theoretical speed is 750 px/s = 62.5 m/s.
    // Adding 15% tolerance buffer for speed boosts/frame latency
    const maxPossibleMetersPerSecond = (750.0 / 12.0) * 1.15;
    const maxTheoreticalDistance = data.durationSeconds * maxPossibleMetersPerSecond;
    
    if (data.distance > maxTheoreticalDistance) {
        return {
            valid: false,
            reason: `Reported distance (${data.distance}m) exceeds physics ceiling for ${data.durationSeconds}s`
        };
    }
    
    return { valid: true };
}

test('Edge anti-cheat physics verification accepts valid runs', () => {
    // Legitimate run: 60 seconds, 1200 meters (average 20 m/s = 240 px/s)
    const validRun = verifyRunPhysics({ distance: 1200, coins: 50, durationSeconds: 60 });
    assert.equal(validRun.valid, true);
    
    // Very fast run at near top speed: 100 seconds, 5000 meters (50 m/s = 600 px/s)
    const fastRun = verifyRunPhysics({ distance: 5000, coins: 200, durationSeconds: 100 });
    assert.equal(fastRun.valid, true);
});

test('Edge anti-cheat physics verification rejects spoofed impossible runs', () => {
    // Impossible run: 5 seconds, 50,000 meters
    const cheatedRun = verifyRunPhysics({ distance: 50000, coins: 9999, durationSeconds: 5 });
    assert.equal(cheatedRun.valid, false);
    assert.match(cheatedRun.reason, /exceeds physics ceiling/);
    
    // Negative duration or distance
    assert.equal(verifyRunPhysics({ distance: -10, coins: 0, durationSeconds: 10 }).valid, false);
    assert.equal(verifyRunPhysics({ distance: 100, coins: 0, durationSeconds: 0 }).valid, false);
});

