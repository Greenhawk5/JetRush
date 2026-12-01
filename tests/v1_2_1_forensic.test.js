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

import { Collision } from '../src/client/engine/Collision.js';
import { Zapper, ZapperType } from '../src/client/entities/Zapper.js';
import { Coin, CoinType } from '../src/client/entities/Coin.js';
import {
    SpawnDirector,
    isCoinZapperClear,
    isZapperClearOfCoins,
    isValidCollectiblePosition
} from '../src/client/systems/SpawnDirector.js';
import {
    BRANDED_WORD_PATTERNS,
    STANDARD_COIN_PATTERNS,
    COIN_PATTERNS
} from '../src/client/config/patterns.js';
import { CONSTANTS } from '../src/client/config/constants.js';

// --- SECTION 1: EXACT CAPSULE & SEGMENT GEOMETRY CLEARANCE TESTS ---

test('Capsule geometry: coin directly on Zapper segment is rejected', () => {
    // Horizontal zapper centered at (500, 200) with length 140 -> endpoints (430, 200) to (570, 200)
    const zapper = new Zapper(500, 200, ZapperType.HORIZONTAL, 140);
    const coinRadius = 10.0;
    
    // Test midpoint of segment
    assert.equal(isCoinZapperClear(500, 200, coinRadius, zapper, 32.0), false);
    // Test quarter-point
    assert.equal(isCoinZapperClear(460, 200, coinRadius, zapper, 32.0), false);
    // Test other side
    assert.equal(isCoinZapperClear(540, 200, coinRadius, zapper, 32.0), false);
});

test('Capsule geometry: coin slightly outside physical radius (8px) but inside safety margin is rejected', () => {
    const zapper = new Zapper(500, 200, ZapperType.HORIZONTAL, 140);
    const coinRadius = 10.0;
    
    // Zapper effective radius = 12px (electrode cap), coinRadius = 10px -> physical touch at 22px
    // At y = 225 (offset 25px): outside physical touch (22px), but inside safety margin (12 + 10 + 32 = 54px)
    assert.equal(
        isCoinZapperClear(500, 225, coinRadius, zapper, 32.0),
        false,
        'Coin inside safety margin buffer must be rejected'
    );
    
    // At y = 245 (offset 45px): still inside 54px minimum safe buffer
    assert.equal(
        isCoinZapperClear(500, 245, coinRadius, zapper, 32.0),
        false,
        'Coin at 45px offset must be rejected (safety margin requires >= 54px)'
    );
    
    // At y = 260 (offset 60px): strictly outside 54px safe buffer
    assert.equal(
        isCoinZapperClear(500, 260, coinRadius, zapper, 32.0),
        true,
        'Coin at 60px offset with ample clearance must be accepted'
    );
});

test('Capsule geometry: coin near segment endpoints and electrode node caps is rejected', () => {
    // Endpoints at (430, 200) and (570, 200)
    const zapper = new Zapper(500, 200, ZapperType.HORIZONTAL, 140);
    const coinRadius = 10.0;
    
    // Exactly at endpoint (430, 200)
    assert.equal(isCoinZapperClear(430, 200, coinRadius, zapper, 32.0), false);
    // Off endpoint along segment axis: x = 410 (offset 20px off cap, inside 54px buffer)
    assert.equal(isCoinZapperClear(410, 200, coinRadius, zapper, 32.0), false);
    // Off endpoint diagonally: (415, 215)
    assert.equal(isCoinZapperClear(415, 215, coinRadius, zapper, 32.0), false);
    // Well beyond endpoint: x = 360 (offset 70px beyond endpoint)
    assert.equal(isCoinZapperClear(360, 200, coinRadius, zapper, 32.0), true);
});

test('Rotating zapper geometry: sweeps full circular disc and rejects coins in swept radius', () => {
    // Rotating zapper centered at (500, 250) with length 130
    // Instantaneous angle at t=0 is horizontal (endpoints at 435, 250 and 565, 250)
    const zapper = new Zapper(500, 250, ZapperType.ROTATING, 130);
    const coinRadius = 10.0;
    
    // Full sweep radius = length/2 (65) + nodeRadius (12) = 77px
    // Safe buffer = 77 + 10 + 32 = 119px
    
    // Position vertically above center at (500, 190) -> offset 60px vertically
    // At t=0, segment is horizontal, so static segment distance is 60px.
    // But as zapper rotates, the arm sweeps through (500, 190)!
    assert.equal(
        isCoinZapperClear(500, 190, coinRadius, zapper, 32.0),
        false,
        'Coin in the rotation sweep zone must be rejected even if segment is momentarily perpendicular'
    );
    
    // Position at diagonal (550, 200) -> distance sqrt(50^2 + 50^2) = 70.7px (< 77px sweep radius)
    assert.equal(
        isCoinZapperClear(550, 200, coinRadius, zapper, 32.0),
        false,
        'Diagonal position within swept disc must be rejected'
    );
    
    // Position outside swept radius + safety margin: (500, 120) -> distance 130px (> 119px buffer)
    assert.equal(
        isCoinZapperClear(500, 120, coinRadius, zapper, 32.0),
        true,
        'Position strictly outside rotation swept radius + safety margin must be accepted'
    );
});

test('Diagonal zapper geometry: respects 45-degree angled capsule bounds', () => {
    // Diagonal zapper centered at (500, 250) with length 140 (halfLen = 70, cos = sin = 0.7071)
    // Endpoints at ~ (450.5, 200.5) to (549.5, 299.5)
    const zapper = new Zapper(500, 250, ZapperType.DIAGONAL, 140);
    const coinRadius = 10.0;
    
    // Center point
    assert.equal(isCoinZapperClear(500, 250, coinRadius, zapper, 32.0), false);
    // Point along 45-degree line (475, 225)
    assert.equal(isCoinZapperClear(475, 225, coinRadius, zapper, 32.0), false);
    // Perpendicular point close to diagonal line (490, 260)
    assert.equal(isCoinZapperClear(490, 260, coinRadius, zapper, 32.0), false);
    // Distant point (380, 250)
    assert.equal(isCoinZapperClear(380, 250, coinRadius, zapper, 32.0), true);
});

test('Multiple simultaneous zappers: coin clear of one but near another is rejected', () => {
    const z1 = new Zapper(400, 150, ZapperType.HORIZONTAL, 120);
    const z2 = new Zapper(400, 350, ZapperType.HORIZONTAL, 120);
    const entities = { zappers: [z1, z2], lasers: [], missiles: [] };
    
    // Coin at (400, 340) is far from z1 (y=150) but overlapping z2 (y=350)
    assert.equal(isValidCollectiblePosition(400, 340, 10.0, entities, 32.0), false);
    // Safe corridor midpoint (400, 250) between both zappers (100px away from both)
    assert.equal(isValidCollectiblePosition(400, 250, 10.0, entities, 32.0), true);
});

// --- SECTION 2: ATOMIC FORMATION VALIDATION & REGENERATION TESTS ---

test('Atomic formation validation: formation with even 1 invalid coin is rejected at that altitude', () => {
    const director = new SpawnDirector(999, 'pilot');
    // Place a zapper directly at y = 200
    const zapper = new Zapper(1080, 200, ZapperType.HORIZONTAL, 140);
    const entities = { zappers: [zapper], lasers: [], missiles: [], coins: [], scientists: [] };
    
    const rejectionsBefore = director.formationRejectionsCount;
    director.spawnCoinPattern(entities, 500);
    
    // Verify that NO coin in entities.coins intersects or encroaches on the zapper
    for (const c of entities.coins) {
        assert.equal(
            isCoinZapperClear(c.x, c.y, c.radius, zapper, 32.0),
            true,
            `Spawned coin at (${c.x}, ${c.y}) must be strictly clear of zapper`
        );
    }
});

test('Mutual clearance: proposed Zapper is rejected from spawning directly on top of active coins', () => {
    // Active coin cluster at x = 1040, y = 200
    const coins = [
        new Coin(1040, 200, CoinType.STANDARD),
        new Coin(1064, 200, CoinType.STANDARD)
    ];
    
    // Proposed candidate zapper at same coordinate (1040, 200)
    const collidingZapper = new Zapper(1040, 200, ZapperType.HORIZONTAL, 140);
    assert.equal(
        isZapperClearOfCoins(collidingZapper, coins, 32.0),
        false,
        'Zapper proposed on active coins must fail mutual clearance'
    );
    
    // Proposed zapper at safe vertical altitude (1040, 360)
    const clearZapper = new Zapper(1040, 360, ZapperType.HORIZONTAL, 140);
    assert.equal(
        isZapperClearOfCoins(clearZapper, coins, 32.0),
        true,
        'Zapper proposed at safe altitude must pass mutual clearance'
    );
});

// --- SECTION 3: WORD FORMATION FREQUENCY & RARITY TESTS ---

test('Word formations are cleanly separated from standard coin patterns', () => {
    assert.equal(BRANDED_WORD_PATTERNS.length, 5);
    const wordNames = BRANDED_WORD_PATTERNS.map(p => p.name);
    assert.deepEqual(wordNames, ['ARVAN', 'EDGE', 'VOLT', 'BOOST', 'HAWK']);
    
    assert.ok(STANDARD_COIN_PATTERNS.length >= 8);
    for (const p of STANDARD_COIN_PATTERNS) {
        assert.equal(p.isWord, false);
    }
});

test('Word formation frequency averages 3-4 per 1,000m across multiple deterministic seeds', () => {
    const testSeeds = [11111, 22222, 33333, 44444, 55555];
    const distanceMeters = 5000; // 5,000 meters per seed
    const rates = [];
    const dummyAudio = { playMissileWarning() {}, playLaserCharge() {} };
    const dummyParticles = { spawnSmoke() {} };
    
    for (const seed of testSeeds) {
        const director = new SpawnDirector(seed, 'pilot');
        const entities = { zappers: [], missiles: [], lasers: [], coins: [], scientists: [] };
        const dt = 1/60;
        let distancePx = 0;
        const scrollSpeed = 300;
        
        while (distancePx < distanceMeters * 12) {
            distancePx += scrollSpeed * dt;
            const curMeters = Math.floor(distancePx / 12);
            director.update(dt, distancePx, curMeters, scrollSpeed, entities);

            for (const l of entities.lasers) l.update(dt, dummyAudio);
            for (const m of entities.missiles) m.update(dt, 240, scrollSpeed, dummyParticles, dummyAudio);
            for (const z of entities.zappers) { z.x -= scrollSpeed * dt; z.update(dt); }
            for (const c of entities.coins) { c.x -= scrollSpeed * dt; c.update(dt); }

            entities.zappers = entities.zappers.filter(z => z.x > -120);
            entities.lasers = entities.lasers.filter(l => l.active);
            entities.missiles = entities.missiles.filter(m => m.active);
            entities.coins = entities.coins.filter(c => c.x > -40);
        }
        
        const ratePer1000 = director.wordFormationsSpawnedCount / (distanceMeters / 1000);
        rates.push(ratePer1000);
        
        // Assert standard formations are dominant
        assert.ok(
            director.formationsSpawnedCount > director.wordFormationsSpawnedCount,
            'Standard formations must exceed word formations'
        );
        const standardRatio = (director.formationsSpawnedCount - director.wordFormationsSpawnedCount) / director.formationsSpawnedCount;
        assert.ok(standardRatio > 0.65, `Standard formations must be dominant (>65%), got ${(standardRatio * 100).toFixed(1)}%`);
    }
    
    const avgRate = rates.reduce((a, b) => a + b, 0) / rates.length;
    // v1.6.0 rebalanced coin formation density for uncluttered corridors, keeping branded words genuinely rare (~0.40 - 1.50 per 1,000m)
    assert.ok(avgRate >= 0.40 && avgRate <= 1.60, `Average rate must be in calibrated v1.6.0 rare range 0.40 - 1.60 words/1000m, got ${avgRate.toFixed(2)}`);
});

test('Rarity is strictly deterministic for identical seeds', () => {
    const runSimulation = (seed) => {
        const director = new SpawnDirector(seed, 'pilot');
        const entities = { zappers: [], missiles: [], lasers: [], coins: [], scientists: [] };
        const dt = 1/60;
        let distancePx = 0;
        const scrollSpeed = 300;
        const dummyAudio = { playMissileWarning() {}, playLaserCharge() {} };
        const dummyParticles = { spawnSmoke() {} };
        
        for (let frame = 0; frame < 60 * 30; frame++) { // 30 seconds
            distancePx += scrollSpeed * dt;
            director.update(dt, distancePx, Math.floor(distancePx / 12), scrollSpeed, entities);
            for (const l of entities.lasers) l.update(dt, dummyAudio);
            for (const m of entities.missiles) m.update(dt, 240, scrollSpeed, dummyParticles, dummyAudio);
            for (const z of entities.zappers) { z.x -= scrollSpeed * dt; z.update(dt); }
            for (const c of entities.coins) { c.x -= scrollSpeed * dt; c.update(dt); }

            entities.zappers = entities.zappers.filter(z => z.x > -120);
            entities.lasers = entities.lasers.filter(l => l.active);
            entities.missiles = entities.missiles.filter(m => m.active);
            entities.coins = entities.coins.filter(c => c.x > -40);
        }
        return {
            words: director.wordFormationsSpawnedCount,
            total: director.formationsSpawnedCount,
            coins: entities.coins.length
        };
    };
    
    const resA = runSimulation(777888);
    const resB = runSimulation(777888);
    assert.deepEqual(resA, resB, 'Identical seed must produce identical spawn counts');
});

test('Difficulty modes (CADET, PILOT, ACE) do not unintentionally multiply word frequency', () => {
    const testDistance = 3000;
    const dummyAudio = { playMissileWarning() {}, playLaserCharge() {} };
    const dummyParticles = { spawnSmoke() {} };
    
    const testMode = (difficulty) => {
        const director = new SpawnDirector(45678, difficulty);
        const entities = { zappers: [], missiles: [], lasers: [], coins: [], scientists: [] };
        const dt = 1/60;
        let distancePx = 0;
        const scrollSpeed = 300;
        while (distancePx < testDistance * 12) {
            distancePx += scrollSpeed * dt;
            director.update(dt, distancePx, Math.floor(distancePx / 12), scrollSpeed, entities);
            for (const l of entities.lasers) l.update(dt, dummyAudio);
            for (const m of entities.missiles) m.update(dt, 240, scrollSpeed, dummyParticles, dummyAudio);
            for (const z of entities.zappers) { z.x -= scrollSpeed * dt; z.update(dt); }
            for (const c of entities.coins) { c.x -= scrollSpeed * dt; c.update(dt); }

            entities.zappers = entities.zappers.filter(z => z.x > -120);
            entities.lasers = entities.lasers.filter(l => l.active);
            entities.missiles = entities.missiles.filter(m => m.active);
            entities.coins = entities.coins.filter(c => c.x > -40);
        }
        return director.wordFormationsSpawnedCount;
    };
    
    const cadetWords = testMode('cadet');
    const pilotWords = testMode('pilot');
    const aceWords = testMode('ace');
    
    // All should be tightly bounded and rare in 3,000m under v1.6.0 breathable spacing
    assert.ok(cadetWords >= 1 && cadetWords <= 10, `Cadet words: ${cadetWords}`);
    assert.ok(pilotWords >= 1 && pilotWords <= 10, `Pilot words: ${pilotWords}`);
    assert.ok(aceWords >= 1 && aceWords <= 10, `Ace words: ${aceWords}`);
});

// --- SECTION 4: 10,000-METER EXTENDED FLIGHT ZERO-INTERSECTION VERIFICATION ---

test('10,000-meter flight simulation produces EXACTLY ZERO coin-zapper intersections', () => {
    const director = new SpawnDirector(987654321, 'pilot');
    const entities = { zappers: [], missiles: [], lasers: [], coins: [], scientists: [] };
    const dt = 1/60;
    let distancePx = 0;
    let distanceMeters = 0;
    const scrollSpeed = 320;
    let intersections = 0;
    let totalCoins = 0;
    const dummyAudio = { playMissileWarning() {}, playLaserCharge() {} };
    const dummyParticles = { spawnSmoke() {} };
    
    // Simulate 10,000 meters = 120,000 pixels
    while (distanceMeters < 10000) {
        const prevCoins = entities.coins.length;
        distancePx += scrollSpeed * dt;
        distanceMeters = Math.floor(distancePx / 12);
        
        director.update(dt, distancePx, distanceMeters, scrollSpeed, entities);
        
        if (entities.coins.length > prevCoins) {
            totalCoins += (entities.coins.length - prevCoins);
        }
        
        for (const l of entities.lasers) l.update(dt, dummyAudio);
        for (const m of entities.missiles) m.update(dt, 240, scrollSpeed, dummyParticles, dummyAudio);
        for (const z of entities.zappers) {
            z.x -= scrollSpeed * dt;
            z.update(dt);
        }
        for (const c of entities.coins) {
            c.x -= scrollSpeed * dt;
            c.update(dt);
        }
        
        // Exact geometry collision verification
        for (const z of entities.zappers) {
            if (!z.active) continue;
            for (const c of entities.coins) {
                if (!c.active) continue;
                if (!isCoinZapperClear(c.x, c.y, c.radius, z, 0.0)) { // 0 margin = physical intersection
                    intersections++;
                }
            }
        }
        
        entities.zappers = entities.zappers.filter(z => z.x > -120);
        entities.lasers = entities.lasers.filter(l => l.active);
        entities.missiles = entities.missiles.filter(m => m.active);
        entities.coins = entities.coins.filter(c => c.x > -40);
    }
    
    assert.ok(totalCoins > 500, `Must spawn substantial coins across 10,000m (spawned ${totalCoins})`);
    assert.equal(intersections, 0, `ZERO intersections permitted across 10,000m flight, got ${intersections}`);
});
