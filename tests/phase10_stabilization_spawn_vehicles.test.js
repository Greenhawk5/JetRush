import test from 'node:test';
import assert from 'node:assert/strict';

import { CONSTANTS } from '../src/client/config/constants.js';
import { Difficulty } from '../src/client/config/difficulty.js';
import {
    PowerUpId,
    POWERUP_ORDER,
    POWERUP_DEFS,
    POWERUP_SPAWN_CONFIG,
    VehicleId,
    VehicleAvailability,
    VEHICLE_ORDER,
    ENABLED_VEHICLE_ORDER,
    VEHICLE_DEFS,
    VEHICLE_LIFECYCLE_TICKS,
    VEHICLE_SPAWN_CONFIG,
    VehicleLifecycleState,
    isVehicleEnabled,
    getEnabledVehicles
} from '../src/shared/GameplayDefinitions.js';
import {
    CATALOG_VERSION,
    COSMETIC_CATALOG,
    CosmeticCategory,
    getCatalogItem
} from '../src/shared/CosmeticCatalog.js';
import { RULESET_VERSION, simulateRun, validateReplayPayload } from '../src/shared/SimulationCore.js';
import { SpawnValidator } from '../src/client/systems/SpawnValidator.js';
import { SpawnDirector } from '../src/client/systems/SpawnDirector.js';
import { PowerUpManager, ActiveEffectsRegistry } from '../src/client/systems/powerups/PowerUpManager.js';
import { PowerUpSpawner } from '../src/client/systems/powerups/PowerUpSpawner.js';
import { PowerUpPickup } from '../src/client/systems/powerups/PowerUpPickup.js';
import { VehicleManager } from '../src/client/systems/vehicles/VehicleManager.js';
import { VehicleSpawner } from '../src/client/systems/vehicles/VehicleSpawner.js';
import { VehiclePickup } from '../src/client/systems/vehicles/VehiclePickup.js';
import { ProjectileManager } from '../src/client/systems/ProjectileManager.js';
import { Scientist, ScientistState } from '../src/client/entities/Scientist.js';
import { Player } from '../src/client/entities/Player.js';
import { Coin, CoinType } from '../src/client/entities/Coin.js';
import { Zapper, ZapperType } from '../src/client/entities/Zapper.js';
import { Laser } from '../src/client/entities/Laser.js';
import { Missile, MissileState } from '../src/client/entities/Missile.js';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { ShopScreen } from '../src/client/ui/ShopScreen.js';
import { LEGACY_ATLAS_META, LEGACY_ATLAS_DATA_URI } from '../src/client/assets/LegacyAtlasData.js';
import { CHARACTER_ATTACHMENT_ANCHORS } from '../src/client/engine/CosmeticRenderer.js';
import { validateRunSubmission } from '../src/server/security.js';

function createSilentAudio() {
    const events = [];
    const fn = (name) => (...args) => events.push({ name, args });
    return {
        events,
        isMuted: false,
        init: fn('init'),
        unlock: fn('unlock'),
        startThrust: fn('startThrust'),
        stopThrust: fn('stopThrust'),
        stopAllGameplayLoops: fn('stopAllGameplayLoops'),
        setMusicState: fn('setMusicState'),
        playCoin: fn('playCoin'),
        playExplosion: fn('playExplosion'),
        playZapperBuzz: fn('playZapperBuzz'),
        playPlayerHurt: fn('playPlayerHurt'),
        playPlayerLand: fn('playPlayerLand'),
        playPlayerSlide: fn('playPlayerSlide'),
        playFootstep: fn('playFootstep'),
        playUiWhoosh: fn('playUiWhoosh'),
        playUiClick: fn('playUiClick'),
        playUiPause: fn('playUiPause'),
        playNewRecord: fn('playNewRecord'),
        playBulletGroundHit: fn('playBulletGroundHit'),
        playPowerUpActivate: fn('playPowerUpActivate'),
        playPowerUpExpire: fn('playPowerUpExpire'),
        playShieldActivate: fn('playShieldActivate'),
        playShieldHit: fn('playShieldHit'),
        playVehicleEnter: fn('playVehicleEnter'),
        playVehicleDestroy: fn('playVehicleDestroy'),
        playVehicleAction: fn('playVehicleAction'),
        playVehicleWeapon: fn('playVehicleWeapon'),
        playJetpackWeaponShot: fn('playJetpackWeaponShot')
    };
}

function createSilentParticles() {
    return {
        clear() {}, update() {}, render() {},
        spawn() { return {}; }, spawnGroundHit() {}, spawnCoinPickup() {},
        spawnExplosion() {}, spawnSmoke() {}, spawnShellCasing() {}, spawnBullets() {}
    };
}

// =========================================================================
// 10A. LEGACY SCIENTIST REMOVAL FROM PILOTS, BLACK SCIENTIST FIX & SHOP FRAMING
// =========================================================================

test('Phase 10A: Legacy Scientist moved out of Pilots into Crew; Legacy Atlas & Scientist pose animation verified; Shop framing & Coming Soon UI valid', () => {
    assert.equal(CATALOG_VERSION, '2.4.0-c4');
    assert.equal(COSMETIC_CATALOG.length, 42);

    const sciItem = getCatalogItem('char_legacy_scientist');
    assert.ok(sciItem, 'char_legacy_scientist remains in catalog for ownership preservation');
    assert.equal(sciItem.category, CosmeticCategory.NPC, 'Legacy Scientist must belong to Crew (npc_pack), NEVER Pilots');
    assert.equal(sciItem.isLegacy, true);

    const pilots = ShopScreen.getFilteredItems(CosmeticCategory.CHARACTER, new Set());
    assert.equal(pilots.length, 7, 'Pilots tab must contain 7 active playable pilots (no Legacy Scientist, 2 retired)');
    assert.equal(pilots.some(i => i.itemId === 'char_legacy_scientist'), false, 'Legacy Scientist must NEVER appear in Pilots');
    assert.equal(CHARACTER_ATTACHMENT_ANCHORS.char_legacy_scientist, undefined, 'Legacy Scientist removed from playable character anchors');

    const crew = ShopScreen.getFilteredItems(CosmeticCategory.NPC, new Set());
    assert.equal(crew.length, 4, 'Crew tab contains 4 active NPC packs including both Legacy Scientist entries');
    assert.equal(crew.some(i => i.itemId === 'char_legacy_scientist'), true);
    assert.equal(crew.some(i => i.itemId === 'npc_legacy_scientists'), true);

    // Authentic Legacy Atlas WebP integrity & exact 128x256 UV regions
    assert.equal(LEGACY_ATLAS_META.width, 256);
    assert.equal(LEGACY_ATLAS_META.height, 944);
    assert.deepEqual(LEGACY_ATLAS_META.regions.legacy_sci_body2, { x: 0, y: 688, w: 128, h: 256, fw: 32, fh: 32, cols: 4, rows: 8 });
    assert.deepEqual(LEGACY_ATLAS_META.regions.legacy_sci_head2, { x: 128, y: 688, w: 128, h: 256, fw: 32, fh: 32, cols: 4, rows: 8 });
    const raw = Buffer.from(LEGACY_ATLAS_DATA_URI.split(',', 2)[1], 'base64');
    assert.equal(raw.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(raw.subarray(8, 12).toString('ascii'), 'WEBP');

    // Scientist sprite pose frame mapping matches authentic worker1Body.xml layout
    const sci = new Scientist(400);
    sci.state = ScientistState.WALK;
    assert.equal(sci._getSpritePose().bodyRow, 0);
    sci.state = ScientistState.PANIC_FLEE;
    assert.equal(sci._getSpritePose().bodyRow, 1);
    sci.state = ScientistState.COWER;
    assert.deepEqual({ r: sci._getSpritePose().bodyRow, c: sci._getSpritePose().col }, { r: 4, c: 0 });
    sci.state = ScientistState.TRIP;
    assert.deepEqual({ r: sci._getSpritePose().bodyRow, c: sci._getSpritePose().col }, { r: 4, c: 1 });
    sci.state = ScientistState.ALERT;
    assert.equal(sci._getSpritePose().bodyRow, 4);
    assert.ok(sci._getSpritePose().col === 2 || sci._getSpritePose().col === 3);

    // Shop visual-bounds framing: dual Legacy Scientist card & optically centered Jetpacks & Vehicles Coming Soon ordering
    const rect = { x: 8, y: 10, w: 159, h: 96 };
    const dualFraming = ShopScreen.getCardArtFraming(getCatalogItem('npc_legacy_scientists'), rect);
    assert.equal(dualFraming.isDualLegacy, true, 'Legacy Scientist Pack card renders both Hazmat and Black Scientists side-by-side');
    assert.ok(dualFraming.bounds.w >= 60 && dualFraming.safeRect);

    const vehCards = ShopScreen.getFilteredItems('vehicles', new Set());
    assert.equal(vehCards.length, 5);
    assert.equal(vehCards[0].vehicleId, VehicleId.PROFIT_BIRD);
    assert.equal(vehCards[1].vehicleId, VehicleId.MR_CUDDLES);
    assert.equal(vehCards[0].isComingSoon, false);
    assert.equal(vehCards[1].isComingSoon, false);
    for (let i = 2; i < 5; i++) {
        assert.equal(vehCards[i].isComingSoon, true, `${vehCards[i].vehicleId} must show COMING SOON`);
        assert.equal(vehCards[i].available, false);
    }
});

// =========================================================================
// 10B. CENTRALIZED SPAWN VALIDATION & RARITY CALIBRATION (1-2 VEHICLES / 2,000M)
// =========================================================================

test('Phase 10B: SpawnValidator enforces bidirectional clearance against Lasers, Static/Rotating Zappers, Missiles & Pickups with bounded attempts', () => {
    const baseEntities = () => ({
        zappers: [],
        lasers: [],
        missiles: [],
        coins: [],
        powerUpPickups: [],
        vehiclePickups: []
    });

    // 1. Laser beam clearance (both CHARGING and FIRING block collectibles/powerups/vehicles)
    {
        const e = baseEntities();
        e.lasers.push(new Laser(260, 26));
        assert.equal(SpawnValidator.isValidCollectiblePosition(900, 260, 19, e, 52), false, 'Power-up inside laser lane must be rejected');
        assert.equal(SpawnValidator.isValidVehicleSpawnPosition(900, 260, 22, e, 58), false, 'Vehicle inside laser lane must be rejected');
        assert.equal(SpawnValidator.isValidCollectiblePosition(900, 130, 19, e, 52), true, 'Power-up far from laser lane must pass');
    }

    // 2. Rotating Zapper full swept-disc clearance
    {
        const e = baseEntities();
        const rotZ = new Zapper(900, 250, ZapperType.ROTATING, 140);
        e.zappers.push(rotZ);
        // Even at vertical offset where current horizontal bar wouldn't touch, swept disc MUST reject!
        assert.equal(SpawnValidator.isValidCollectiblePosition(900, 175, 19, e, 52), false, 'Rotating zapper swept disc must block power-up');
        assert.equal(SpawnValidator.isValidVehicleSpawnPosition(900, 175, 22, e, 58), false, 'Rotating zapper swept disc must block vehicle');
        assert.equal(SpawnValidator.isValidCollectiblePosition(900, 415, 19, e, 52), true, 'Clear altitude below swept disc passes');
    }

    // 3. Missile trajectory corridor clearance (both LOCKED warning lane and FLYING missile forward path)
    {
        const e = baseEntities();
        const mWarn = new Missile(220);
        mWarn.state = MissileState.LOCKED;
        e.missiles.push(mWarn);
        assert.equal(SpawnValidator.isValidCollectiblePosition(800, 220, 19, e, 52), false, 'Locked missile lane rejects power-up');

        const e2 = baseEntities();
        const mFly = new Missile(310);
        mFly.state = MissileState.FLYING;
        mFly.x = 760;
        e2.missiles.push(mFly);
        assert.equal(SpawnValidator.isValidCollectiblePosition(450, 310, 19, e2, 52), false, 'Flying missile forward corridor rejects collectible');
        assert.equal(SpawnValidator.isValidCollectiblePosition(950, 310, 19, e2, 52), true, 'Far behind flying missile passes');
    }

    // 4. Bidirectional reverse checks: Zappers, Lasers, Missiles must NOT spawn on top of active pickups!
    {
        const e = baseEntities();
        e.powerUpPickups.push(new PowerUpPickup(1020, 260, PowerUpId.COIN_MAGNET));
        e.vehiclePickups.push(new VehiclePickup(980, 120));

        const badZ = new Zapper(1040, 260, ZapperType.HORIZONTAL, 150);
        assert.equal(SpawnValidator.isZapperClearOfWorld(badZ, e, 42), false, 'Zapper cannot spawn on top of Power-up pickup');
        const badZ2 = new Zapper(1010, 120, ZapperType.HORIZONTAL, 150);
        assert.equal(SpawnValidator.isZapperClearOfWorld(badZ2, e, 42), false, 'Zapper cannot spawn on top of Vehicle crate');

        assert.equal(SpawnValidator.isLaserAltitudeSafe(260, 26, e, 48), false, 'Laser cannot spawn across Power-up lane');
        assert.equal(SpawnValidator.isLaserAltitudeSafe(120, 26, e, 48), false, 'Laser cannot spawn across Vehicle crate lane');
        assert.equal(SpawnValidator.isLaserAltitudeSafe(400, 26, e, 48), true, 'Clear bottom laser lane passes');

        assert.equal(SpawnValidator.isMissileTargetSafe(260, e, 44), false, 'Missile warning avoids active Power-up lane');
        assert.equal(SpawnValidator.isMissileTargetSafe(400, e, 44), true, 'Clear missile altitude passes');
    }

    // 5. Bounded candidate check: if EVERY lane is blocked by lasers, spawners defer cleanly and NEVER force an unsafe spawn!
    {
        const e = baseEntities();
        e.lasers.push(new Laser(120, 26), new Laser(260, 26), new Laser(400, 26));
        const puSp = new PowerUpSpawner(42, 'pilot');
        puSp.nextSpawnDistance = 100;
        const pRes = puSp.update(1000, e, false);
        assert.equal(pRes, null, 'PowerUpSpawner must NEVER force an unsafe spawn');
        assert.ok(puSp.nextSpawnDistance > 1000, 'Blocked PowerUpSpawner must defer cleanly');

        const vSp = new VehicleSpawner(42, 'pilot');
        vSp.nextSpawnDistance = 100;
        const vRes = vSp.update(1000, e, false);
        assert.equal(vRes, null, 'VehicleSpawner must NEVER force an unsafe spawn');
        assert.ok(vSp.nextSpawnDistance > 1000, 'Blocked VehicleSpawner must defer cleanly');

        const sd = new SpawnDirector(42, Difficulty.PILOT);
        sd.nextLaserTimer = 0;
        e.powerUpPickups.push(new PowerUpPickup(500, 120, PowerUpId.COIN_MAGNET));
        e.powerUpPickups.push(new PowerUpPickup(600, 260, PowerUpId.COIN_RUSH));
        e.vehiclePickups.push(new VehiclePickup(700, 400));
        const beforeLasers = e.lasers.length;
        sd.update(CONSTANTS.FIXED_DELTA, 50000, 2000, 450, e);
        assert.equal(e.lasers.length, beforeLasers, 'SpawnDirector must defer laser when all 3 lanes contain active pickups');
        assert.ok(sd.nextLaserTimer >= 2.0);
    }
});

test('Phase 10B: Long-run rarity distribution across 50 seeds x 2,000m (100,000m total) achieves 1-2 vehicles/2,000m, reduced power-ups & zero unsafe overlaps', () => {
    const seedsCount = 50;
    const targetDistancePx = 2000 * CONSTANTS.DISTANCE_DIVISOR; // 24,000 px = 2,000 m
    let totalVehicles = 0;
    let totalPowerUps = 0;
    let disabledVehiclesPicked = 0;
    let consecutiveVehicleViolations = 0;
    let overlapViolations = 0;

    for (let s = 1; s <= seedsCount; s++) {
        const seed = 50000 + s * 997;
        const puSp = new PowerUpSpawner(seed, 'pilot');
        const vSp = new VehicleSpawner(seed, 'pilot');
        const sd = new SpawnDirector(seed, Difficulty.PILOT);
        const entities = { zappers: [], lasers: [], missiles: [], coins: [], powerUpPickups: [], vehiclePickups: [] };

        let distPx = 0;
        let lastVehDistPx = -99999;
        let seedVehCount = 0;
        const stepPx = 18.0; // deterministic scroll step (~400 px/s * 0.045s)

        while (distPx < targetDistancePx) {
            distPx += stepPx;
            const distM = Math.floor(distPx / CONSTANTS.DISTANCE_DIVISOR);

            // Scroll existing entities
            for (const z of entities.zappers) z.x -= stepPx;
            for (const c of entities.coins) c.x -= stepPx;
            for (const p of entities.powerUpPickups) p.x -= stepPx;
            for (const v of entities.vehiclePickups) v.x -= stepPx;
            entities.zappers = entities.zappers.filter(z => z.x > -120);
            entities.coins = entities.coins.filter(c => c.x > -40);
            entities.powerUpPickups = entities.powerUpPickups.filter(p => p.x > -60);
            entities.vehiclePickups = entities.vehiclePickups.filter(v => v.x > -70);

            sd.update(stepPx / 420.0, distPx, distM, 420.0, entities);

            const vp = vSp.update(distPx, entities, false, { lastPowerUpSpawnPx: puSp.lastSpawnDistancePx });
            if (vp) {
                seedVehCount++;
                totalVehicles++;
                // Verify spawned vehicle pickup clears all zappers & lasers
                for (const z of entities.zappers) {
                    if (!SpawnValidator.isCircleClearOfZapper(vp.x, vp.y, vp.radius, z, 50.0)) overlapViolations++;
                }
                if (!SpawnValidator.isClearOfLasers(vp.y, vp.radius, entities.lasers, 50.0)) overlapViolations++;
                if (lastVehDistPx >= 0 && (distPx - lastVehDistPx) < VEHICLE_SPAWN_CONFIG.postExitExclusionPx) {
                    consecutiveVehicleViolations++;
                }
                lastVehDistPx = distPx;
                const chosen = vSp.selectNextVehicleId();
                if (!isVehicleEnabled(chosen)) disabledVehiclesPicked++;
                // Simulate player riding for 500m and exiting -> enforces postExitExclusionPx
                vSp.onVehicleEnded(distPx + 4000);
            }

            const pp = puSp.update(distPx, entities, false, { lastVehicleEventPx: vSp.lastVehicleEventPx, distanceMeters: distM });
            if (pp) {
                totalPowerUps++;
                for (const z of entities.zappers) {
                    if (!SpawnValidator.isCircleClearOfZapper(pp.x, pp.y, pp.radius, z, 48.0)) overlapViolations++;
                }
                if (!SpawnValidator.isClearOfLasers(pp.y, pp.radius, entities.lasers, 48.0)) overlapViolations++;
            }
        }
        assert.ok(seedVehCount >= 1 && seedVehCount <= 2, `Seed ${seed} spawned ${seedVehCount} vehicles in 2,000m (expected 1-2)`);
    }

    const avgVehiclesPer2k = totalVehicles / seedsCount;
    const avgPowerUpsPer2k = totalPowerUps / seedsCount;
    assert.ok(avgVehiclesPer2k >= 1.1 && avgVehiclesPer2k <= 2.0, `Average vehicles/2,000m=${avgVehiclesPer2k.toFixed(2)} must be in [1.1, 2.0]`);
    assert.ok(avgPowerUpsPer2k >= 2.2 && avgPowerUpsPer2k <= 4.6, `Average power-ups/2,000m=${avgPowerUpsPer2k.toFixed(2)} must be significantly reduced from Phase 9 (~7.3)`);
    assert.equal(disabledVehiclesPicked, 0, 'Disabled vehicles must NEVER be selected');
    assert.equal(consecutiveVehicleViolations, 0, 'Zero consecutive vehicle encounters allowed');
    assert.equal(overlapViolations, 0, 'Zero spawn hazard overlaps allowed across 100,000m');
});

// =========================================================================
// 10C. CONCURRENT MULTI-POWER-UP STACKING ARCHITECTURE
// =========================================================================

test('Phase 10C: ActiveEffectsRegistry & PowerUpManager support 2, 3, and 4 simultaneous power-ups with independent timers & safe shield shatter', () => {
    const audio = createSilentAudio();
    const mgr = new PowerUpManager(audio, createSilentParticles());
    assert.ok(mgr.activeEffects instanceof ActiveEffectsRegistry);

    const box = { x: 160, y: 220, width: 32, height: 48 };
    const emptyEnt = { powerUpPickups: [], zappers: [], lasers: [], missiles: [], coins: [] };

    // Activate all 4 distinct power-ups concurrently!
    assert.equal(mgr.activate(PowerUpId.COIN_MAGNET, { isPlaying: true }), true);
    assert.equal(mgr.activate(PowerUpId.ENERGY_SHIELD, { isPlaying: true }), true);
    assert.equal(mgr.activate(PowerUpId.COIN_RUSH, { isPlaying: true }), true);
    assert.equal(mgr.activate(PowerUpId.TIME_DILATION, { isPlaying: true }), true);

    assert.equal(mgr.getActiveCount(), 4, 'All 4 compatible power-ups must be active simultaneously');
    assert.equal(mgr.stats.maxSimultaneous, 4);
    assert.equal(mgr.getCoinMultiplier(), 2);
    assert.equal(mgr.getWorldTimeScale(), 0.55);

    // Re-collecting Coin Rush refreshes timer ONLY — NEVER stacks to 4x!
    for (let t = 0; t < 100; t++) mgr.stepTick(CONSTANTS.FIXED_DELTA, 4, t * 4, emptyEnt, box, { isPlaying: true });
    assert.equal(mgr.getRemainingTicks(PowerUpId.COIN_RUSH), 380);
    mgr.activate(PowerUpId.COIN_RUSH, { isPlaying: true });
    assert.equal(mgr.getRemainingTicks(PowerUpId.COIN_RUSH), 480, 'Same-type re-collection refreshes duration cleanly');
    assert.equal(mgr.getCoinMultiplier(), 2, 'Coin Rush must NEVER stack to 4x');
    assert.equal(mgr.getRemainingTicks(PowerUpId.TIME_DILATION), 320, 'Other active timers must NOT be altered when refreshing Coin Rush');

    // Energy Shield shatter removes ONLY Energy Shield while leaving Magnet, Coin Rush, and Time Dilation active!
    assert.equal(mgr.tryAbsorbFatalHit(box), true);
    assert.equal(mgr.isActive(PowerUpId.ENERGY_SHIELD), false, 'Shield consumed');
    assert.equal(mgr.isActive(PowerUpId.COIN_MAGNET), true, 'Coin Magnet preserved after shield shatter');
    assert.equal(mgr.isActive(PowerUpId.COIN_RUSH), true, 'Coin Rush preserved after shield shatter');
    assert.equal(mgr.isActive(PowerUpId.TIME_DILATION), true, 'Time Dilation preserved after shield shatter');
    assert.equal(mgr.getActiveCount(), 3);

    // Pause guard: ticks must NOT decrement while isPlaying=false
    const tdBeforePause = mgr.getRemainingTicks(PowerUpId.TIME_DILATION);
    mgr.stepTick(CONSTANTS.FIXED_DELTA, 0, 500, emptyEnt, box, { isPlaying: false });
    assert.equal(mgr.getRemainingTicks(PowerUpId.TIME_DILATION), tdBeforePause);

    // Advance 320 ticks -> Time Dilation expires independently while Magnet (60 ticks left) and Coin Rush (160 ticks left) keep running!
    for (let t = 0; t < 320; t++) mgr.stepTick(CONSTANTS.FIXED_DELTA, 4, 500 + t * 4, emptyEnt, box, { isPlaying: true });
    assert.equal(mgr.isActive(PowerUpId.TIME_DILATION), false, 'Time Dilation expired independently at tick 420');
    assert.equal(mgr.getWorldTimeScale(), 1.0);
    assert.equal(mgr.isActive(PowerUpId.COIN_MAGNET), true, 'Coin Magnet still active with 60 ticks left');
    assert.equal(mgr.isActive(PowerUpId.COIN_RUSH), true, 'Coin Rush still active with 160 ticks left');

    // Advance 60 ticks -> Coin Magnet expires while Coin Rush stays active for 100 more ticks!
    for (let t = 0; t < 60; t++) mgr.stepTick(CONSTANTS.FIXED_DELTA, 4, 2000 + t * 4, emptyEnt, box, { isPlaying: true });
    assert.equal(mgr.isActive(PowerUpId.COIN_MAGNET), false);
    assert.equal(mgr.isActive(PowerUpId.COIN_RUSH), true);
    assert.equal(mgr.getCoinMultiplier(), 2);

    // Advance 100 ticks -> Coin Rush expires, all effects cleanly cleared!
    for (let t = 0; t < 100; t++) mgr.stepTick(CONSTANTS.FIXED_DELTA, 4, 2400 + t * 4, emptyEnt, box, { isPlaying: true });
    assert.equal(mgr.isActive(), false);
    assert.equal(mgr.getActiveCount(), 0);
    assert.equal(mgr.getCoinMultiplier(), 1);
});

// =========================================================================
// 10D & 10E. VEHICLE DISABLING, PROFIT BIRD GOLDEN TRAIL & MR. CUDDLES REFINEMENT
// =========================================================================

test('Phase 10D & 10E: 3 vehicles strictly COMING_SOON; Profit Bird & Mr. Cuddles enforce max duration, safe exit, Golden Trail & authentic APK dragon controls', () => {
    assert.deepEqual(ENABLED_VEHICLE_ORDER, [VehicleId.PROFIT_BIRD, VehicleId.MR_CUDDLES]);
    assert.equal(getEnabledVehicles().length, 2);

    for (const id of [VehicleId.SAM, VehicleId.BAD_AS_HOG, VehicleId.LIL_STOMPER]) {
        assert.equal(isVehicleEnabled(id), false);
        assert.equal(VEHICLE_DEFS[id].availability, VehicleAvailability.COMING_SOON);
        assert.equal(VEHICLE_DEFS[id].spawnWeight, 0);
    }

    // 500 spawner selections never return a disabled vehicle
    const sp = new VehicleSpawner(777, 'pilot');
    for (let i = 0; i < 500; i++) {
        const picked = sp.selectNextVehicleId();
        assert.ok(picked === VehicleId.PROFIT_BIRD || picked === VehicleId.MR_CUDDLES, `Unexpected vehicle: ${picked}`);
    }

    const dt = CONSTANTS.FIXED_DELTA;

    // Profit Bird full duration lifecycle (900 ticks = 15s) + Golden Trail spawning + stops immediately on exit + postExitExclusionPx
    {
        const vmgr = new VehicleManager(createSilentAudio(), createSilentParticles());
        const player = new Player();
        const entities = { zappers: [], missiles: [], lasers: [], coins: [], vehiclePickups: [], powerUpPickups: [] };
        assert.equal(vmgr.enterVehicle(VehicleId.PROFIT_BIRD, player, entities, 6000), true);
        for (let t = 0; t < VEHICLE_LIFECYCLE_TICKS.ENTERING; t++) {
            vmgr.stepMovement(dt, false, false, t, player, { entities, distancePx: 6000 });
        }
        assert.equal(vmgr.state, VehicleLifecycleState.VEHICLE_ACTIVE);

        // Place a close zapper right before expiration to verify safe exit clearance!
        const dur = VEHICLE_DEFS[VehicleId.PROFIT_BIRD].maxDurationTicks;
        assert.equal(dur, 900);
        for (let t = 0; t < dur - 1; t++) {
            vmgr.stepMovement(dt, (t % 18) === 0, (t % 18) === 0, 100 + t, player, { entities, distancePx: 6000 + t * 6 });
        }
        assert.equal(vmgr.state, VehicleLifecycleState.VEHICLE_ACTIVE);
        assert.ok(vmgr.activeVehicle.goldShowersTriggered >= 8, `Expected multiple Golden Trail showers during 15s run, got ${vmgr.activeVehicle.goldShowersTriggered}`);
        const coinsBeforeExit = entities.coins.length;

        // Add hazardous zapper right on top of player right before exit tick
        entities.zappers.push(new Zapper(CONSTANTS.PLAYER_X + 60, 240, ZapperType.HORIZONTAL, 140));

        // Final tick triggers clean duration expiration -> VEHICLE_EXITING!
        vmgr.stepMovement(dt, false, false, 1100, player, { entities, distancePx: 12000 });
        assert.equal(vmgr.state, VehicleLifecycleState.VEHICLE_EXITING, 'Profit Bird must auto-exit cleanly at maxDurationTicks');
        assert.equal(vmgr.exitReason, 'expired');
        assert.equal(entities.zappers.length, 0, 'Safe exit clearance must remove immediate hazard on vehicle expiration');
        assert.ok(vmgr.spawner.nextSpawnDistance >= 12000 + VEHICLE_SPAWN_CONFIG.postExitExclusionPx, 'Post-exit exclusion cooldown enforced');

        // Complete exiting -> NORMAL_FLIGHT_RESTORED -> NORMAL_FLIGHT; verify NO further Golden Trail coins spawn after exit!
        for (let t = 0; t < VEHICLE_LIFECYCLE_TICKS.EXITING + VEHICLE_LIFECYCLE_TICKS.RESTORED_GRACE + 5; t++) {
            vmgr.stepMovement(dt, false, false, 1200 + t, player, { entities, distancePx: 12000 + t * 6 });
        }
        assert.equal(vmgr.state, VehicleLifecycleState.NORMAL_FLIGHT);
        assert.equal(vmgr.activeVehicle, null);
        assert.equal(entities.coins.length, coinsBeforeExit, 'Golden Trail MUST cease immediately after vehicle exits');
    }

    // Mr. Cuddles full authentic APK mechanics + generous coin box + 1080-tick (18s) max duration
    {
        const vmgr = new VehicleManager(createSilentAudio(), createSilentParticles());
        const pm = new ProjectileManager(64);
        const player = new Player();
        const entities = { zappers: [], missiles: [], lasers: [], coins: [], vehiclePickups: [], powerUpPickups: [] };
        assert.equal(vmgr.enterVehicle(VehicleId.MR_CUDDLES, player, entities, 8000), true);
        for (let t = 0; t < VEHICLE_LIFECYCLE_TICKS.ENTERING; t++) {
            vmgr.stepMovement(dt, false, false, t, player, { projectileManager: pm, entities, distancePx: 8000 });
        }

        const hazardBox = vmgr.getActiveHitbox(player);
        const coinBox = vmgr.getCoinPickupBox(player);
        assert.ok(coinBox.width > hazardBox.width && coinBox.height > hazardBox.height, 'Mr. Cuddles coin pickup box is generously larger than core hazard hitbox');
        assert.equal(vmgr.activeVehicle.tailY.length, 7, 'Mr. Cuddles maintains 7 articulated tail segments');

        // Verify HOLD dives downward & breathes fire; RELEASE rises smoothly
        vmgr.activeVehicle.y = 160;
        vmgr.activeVehicle.vy = 0;
        for (let t = 0; t < 16; t++) {
            vmgr.stepMovement(dt, true, t === 0, 50 + t, player, { projectileManager: pm, entities, distancePx: 8200 });
        }
        assert.ok(vmgr.activeVehicle.y > 180, 'HOLD dives Mr. Cuddles downward');
        assert.equal(vmgr.activeVehicle.isBreathingFire, true);
        assert.ok(pm.getActiveProjectiles().some(p => p.projectileType === 'dragon_fire'));

        const yAfterDive = vmgr.activeVehicle.y;
        for (let t = 0; t < 26; t++) {
            vmgr.stepMovement(dt, false, false, 80 + t, player, { projectileManager: pm, entities, distancePx: 8400 });
        }
        assert.ok(vmgr.activeVehicle.y < yAfterDive - 10, 'RELEASE pulls Mr. Cuddles upward');

        // Run remaining ticks to exact 1080-tick max duration expiration
        const rem = vmgr.activeVehicle.durationTicksRemaining;
        for (let t = 0; t < rem; t++) {
            vmgr.stepMovement(dt, (t % 40) < 16, false, 200 + t, player, { projectileManager: pm, entities, distancePx: 9000 + t * 6 });
        }
        assert.equal(vmgr.state, VehicleLifecycleState.VEHICLE_EXITING, 'Mr. Cuddles auto-exits cleanly at 1080 ticks (18.0s)');
        assert.equal(vmgr.stats.expirations, 1);
    }
});

// =========================================================================
// 10F. BIT-FOR-BIT CLIENT <-> SERVER PARITY ACROSS MULTI-POWERUPS, GOLDEN TRAIL & VEHICLES
// =========================================================================

test('Phase 10F: Bit-for-bit Client <-> Server parity across Profit Bird Golden Trail, Mr. Cuddles, Vehicle Expiration/Destruction & Multi-Power-Up runs', () => {
    assert.equal(RULESET_VERSION, '2.3.0-r1');

    let sawProfitBird = false;
    let sawMrCuddles = false;
    let sawGoldShower = false;
    let sawVehicleExpire = false;
    let sawVehicleDestroy = false;
    let sawMultiPowerUp = false;
    let maxSimMs = 0;

    for (let seed = 7001; seed <= 16000 && !(sawProfitBird && sawMrCuddles && sawGoldShower && (sawVehicleExpire || sawVehicleDestroy)); seed += 31) {
        const diff = Difficulty.CADET;
        const session = new GameSession(createSilentAudio(), createSilentParticles());
        session.setDifficulty(diff);
        session.state = SessionState.PLAYING;
        session.distancePx = 0;
        session.distanceMeters = 0;
        session.coinsCollected = 0;
        session.sessionDuration = 0;
        session.player.reset();
        session.replayRecorder.reset();
        session.spawnDirector.reset(seed, diff);
        session.powerUpManager.reset(seed, diff);
        session.vehicleManager.reset(seed, diff);
        session._prevThrusting = false;
        session._simTick = 0;
        session.entities.zappers = [];
        session.entities.missiles = [];
        session.entities.lasers = [];
        session.entities.coins = [];
        session.entities.powerUpPickups = [];
        session.entities.vehiclePickups = [];

        const mockInput = {
            isThrusting: false,
            consumePause() { return false; },
            consumeEscape() { return false; },
            consumeJustPressed() { return false; },
            consumeAllPresses() {}
        };

        for (let t = 0; t < 5400; t++) {
            const box = session.vehicleManager.getActiveHitbox(session.player);
            const py = box.y + box.height * 0.5;
            let wantThrust = py > 255;

            let targetY = null;
            for (const vp of session.entities.vehiclePickups) {
                if (vp.active && vp.x >= box.x - 10 && vp.x <= box.x + 420) { targetY = vp.y; break; }
            }
            if (targetY === null) {
                for (const pp of session.entities.powerUpPickups) {
                    if (pp.active && pp.x >= box.x - 10 && pp.x <= box.x + 420) { targetY = pp.y; break; }
                }
            }

            const av = session.vehicleManager.activeVehicle;
            if (av && av.id === VehicleId.PROFIT_BIRD) {
                sawProfitBird = true;
                wantThrust = (t % 12) < 2 && py > 200;
            } else if (av && av.id === VehicleId.MR_CUDDLES) {
                sawMrCuddles = true;
                // Dodge obvious zappers with inverted Mr. Cuddles controls (hold=dive, release=rise)
                let dangerY = null;
                for (const z of session.entities.zappers) {
                    if (z.x > box.x - 10 && z.x < box.x + 220) { dangerY = z.y; break; }
                }
                wantThrust = dangerY !== null ? (dangerY < 260) : (py < 240);
            } else if (targetY !== null) {
                wantThrust = py > targetY + 4;
            } else {
                let dangerY = null;
                for (const z of session.entities.zappers) {
                    if (z.x > box.x - 20 && z.x < box.x + 220) { dangerY = z.y; break; }
                }
                wantThrust = dangerY !== null ? (dangerY > 260) : (py > 260);
            }

            mockInput.isThrusting = wantThrust;
            session.update(CONSTANTS.FIXED_DELTA, mockInput);
            if (session.state !== SessionState.PLAYING) break;
        }

        const replay = session.replayRecorder.exportPayload();
        assert.equal(validateReplayPayload(replay).valid, true);
        const sim = simulateRun({ seed, difficulty: diff, replay });

        assert.equal(sim.distanceMeters, session.distanceMeters, `Phase 10 distance parity mismatch seed=${seed}`);
        assert.equal(sim.coinsCollected, session.coinsCollected, `Phase 10 coins parity mismatch seed=${seed}`);
        assert.equal(sim.died, session.state !== SessionState.PLAYING, `Phase 10 death parity mismatch seed=${seed}`);
        if (sim.died) assert.equal(sim.deathCause, session.lastDeathCause, `Phase 10 deathCause mismatch seed=${seed}`);
        assert.equal(sim.powerUpsCollected, session.powerUpManager.stats.collected, `Phase 10 powerUpsCollected mismatch seed=${seed}`);
        assert.equal(sim.maxSimultaneousPowerUps, session.powerUpManager.stats.maxSimultaneous, `Phase 10 maxSimultaneous mismatch seed=${seed}`);
        assert.equal(sim.shieldAbsorbs, session.powerUpManager.stats.shieldAbsorbs, `Phase 10 shieldAbsorbs mismatch seed=${seed}`);
        assert.equal(sim.vehiclesCollected, session.vehicleManager.stats.pickups, `Phase 10 vehiclesCollected mismatch seed=${seed}`);
        assert.equal(sim.vehiclesDestroyed, session.vehicleManager.stats.destructions, `Phase 10 vehiclesDestroyed mismatch seed=${seed}`);
        assert.equal(sim.vehiclesExpired, session.vehicleManager.stats.expirations, `Phase 10 vehiclesExpired mismatch seed=${seed}`);

        // Verify disabled vehicles were NEVER spawned
        assert.equal(session.vehicleManager.stats.byVehicle[VehicleId.SAM] || 0, 0);
        assert.equal(session.vehicleManager.stats.byVehicle[VehicleId.BAD_AS_HOG] || 0, 0);
        assert.equal(session.vehicleManager.stats.byVehicle[VehicleId.LIL_STOMPER] || 0, 0);

        if (sim.goldShowersSpawned > 0) sawGoldShower = true;
        if (sim.vehiclesExpired > 0) sawVehicleExpire = true;
        if (sim.vehiclesDestroyed > 0) sawVehicleDestroy = true;
        if (sim.maxSimultaneousPowerUps >= 2) sawMultiPowerUp = true;
        if (sim.simulationMs > maxSimMs) maxSimMs = sim.simulationMs;

        // Validate server anti-cheat accepts real run and rejects coin tampering
        if (sim.died && sim.vehiclesCollected > 0 && seed < 10000) {
            const nowSec = Math.floor(Date.now() / 1000);
            const tok = {
                runId: `run_p10_${seed}`,
                nonce: 'p10nonce',
                seed,
                challengeSeed: seed,
                challengeId: 'daily-2026-11-26',
                difficulty: diff,
                mode: 'daily',
                gameVersion: CONSTANTS.GAME_VERSION,
                rulesetVersion: RULESET_VERSION,
                tokenVersion: 3,
                issuedAt: nowSec - 120,
                issuedAtMs: (nowSec - 120) * 1000,
                expiresAt: nowSec + 900
            };
            const ok = validateRunSubmission({
                runId: tok.runId,
                challengeId: tok.challengeId,
                difficulty: diff,
                gameVersion: CONSTANTS.GAME_VERSION,
                rulesetVersion: RULESET_VERSION,
                claimedDistance: session.distanceMeters,
                claimedCoins: session.coinsCollected,
                replay
            }, tok);
            assert.equal(ok.valid, true, `Valid Phase 10 run must pass server validation: ${ok.message}`);

            const tampered = validateRunSubmission({
                runId: tok.runId,
                challengeId: tok.challengeId,
                difficulty: diff,
                gameVersion: CONSTANTS.GAME_VERSION,
                rulesetVersion: RULESET_VERSION,
                claimedDistance: session.distanceMeters,
                claimedCoins: session.coinsCollected + 25,
                replay
            }, tok);
            assert.equal(tampered.valid, false);
            assert.equal(tampered.error, 'SCORE_MISMATCH');
        }
    }

    assert.equal(sawProfitBird, true, 'Must exercise Profit Bird in full client/server parity runs');
    assert.equal(sawMrCuddles, true, 'Must exercise Mr. Cuddles in full client/server parity runs');
    assert.equal(sawGoldShower, true, 'Must exercise Profit Bird Golden Trail coin spawning in full parity runs');
    assert.ok(sawVehicleExpire || sawVehicleDestroy, 'Must exercise vehicle exit lifecycle in full parity runs');
    assert.ok(maxSimMs < 35, `Worst-case 5,400-tick Phase 10 sim must stay fast (max=${maxSimMs}ms)`);
});
