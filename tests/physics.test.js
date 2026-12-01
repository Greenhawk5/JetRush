import test from 'node:test';
import assert from 'node:assert/strict';

// Core verified physics constants
export const PHYSICS = {
    GRAVITY: 1300.0,
    THRUST: -1150.0,
    TERMINAL_UP: -550.0,
    TERMINAL_DOWN: 680.0,
    CEILING_Y: 40.0,
    FLOOR_Y: 480.0,
    DISTANCE_DIVISOR: 12.0,
    START_VELOCITY: 220.0,
    END_VELOCITY: 750.0,
    SPEED_MAX_DISTANCE: 3500.0,
    SPEED_EXPONENT: 0.75,
};

export function calculateScrollSpeed(distanceMeters) {
    if (distanceMeters <= 0) return PHYSICS.START_VELOCITY;
    if (distanceMeters >= PHYSICS.SPEED_MAX_DISTANCE) return PHYSICS.END_VELOCITY;
    const progress = Math.pow(distanceMeters / PHYSICS.SPEED_MAX_DISTANCE, PHYSICS.SPEED_EXPONENT);
    return PHYSICS.START_VELOCITY + progress * (PHYSICS.END_VELOCITY - PHYSICS.START_VELOCITY);
}

export function integratePlayerVelocity(currentVy, isThrusting, dt) {
    const ay = isThrusting ? PHYSICS.THRUST : PHYSICS.GRAVITY;
    const nextVy = currentVy + ay * dt;
    return Math.max(PHYSICS.TERMINAL_UP, Math.min(PHYSICS.TERMINAL_DOWN, nextVy));
}

export function integratePlayerPosition(currentY, currentVy, dt) {
    const nextY = currentY + currentVy * dt;
    if (nextY <= PHYSICS.CEILING_Y) {
        return { y: PHYSICS.CEILING_Y, vy: Math.max(0, currentVy), hitCeiling: true, hitFloor: false };
    }
    if (nextY >= PHYSICS.FLOOR_Y) {
        return { y: PHYSICS.FLOOR_Y, vy: Math.min(0, currentVy), hitCeiling: false, hitFloor: true };
    }
    return { y: nextY, vy: currentVy, hitCeiling: false, hitFloor: false };
}

test('Velocity scaling matches verified distance curve', () => {
    assert.equal(calculateScrollSpeed(0), 220.0);
    assert.equal(calculateScrollSpeed(3500), 750.0);
    assert.equal(calculateScrollSpeed(5000), 750.0);
    
    // Intermediate speeds must be strictly increasing
    const speed500 = calculateScrollSpeed(500);
    const speed1500 = calculateScrollSpeed(1500);
    assert.ok(speed500 > 220.0 && speed500 < 750.0);
    assert.ok(speed1500 > speed500);
});

test('Euler velocity integration applies thrust and clamps to terminal velocity', () => {
    const dt = 1 / 60;
    
    // Falling under gravity
    let vy = 0;
    vy = integratePlayerVelocity(vy, false, dt);
    assert.ok(vy > 0, 'Velocity should accelerate downward under gravity');
    
    // Rising under thrust
    vy = integratePlayerVelocity(0, true, dt);
    assert.ok(vy < 0, 'Velocity should accelerate upward under thrust');
    
    // Terminal downward clamp
    vy = integratePlayerVelocity(675, false, 1.0);
    assert.equal(vy, PHYSICS.TERMINAL_DOWN);
    
    // Terminal upward clamp
    vy = integratePlayerVelocity(-540, true, 1.0);
    assert.equal(vy, PHYSICS.TERMINAL_UP);
});

test('Boundary collision clamps player to ceiling and floor', () => {
    const dt = 1 / 60;
    
    // Reaching ceiling
    const ceilingHit = integratePlayerPosition(42, -500, dt);
    assert.equal(ceilingHit.y, PHYSICS.CEILING_Y);
    assert.equal(ceilingHit.hitCeiling, true);
    assert.ok(ceilingHit.vy >= 0);
    
    // Reaching floor
    const floorHit = integratePlayerPosition(475, 500, dt);
    assert.equal(floorHit.y, PHYSICS.FLOOR_Y);
    assert.equal(floorHit.hitFloor, true);
    assert.ok(floorHit.vy <= 0);
});

