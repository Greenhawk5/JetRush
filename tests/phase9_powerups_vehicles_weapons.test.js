import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { decodeBase91 } from '../src/shared/Base91.js';

import { CONSTANTS } from '../src/client/config/constants.js';
import { Difficulty } from '../src/client/config/difficulty.js';
import {
    PowerUpId,
    POWERUP_ORDER,
    POWERUP_DEFS,
    VehicleId,
    VEHICLE_ORDER,
    VEHICLE_DEFS,
    VehicleLifecycleState,
    VEHICLE_LIFECYCLE_TICKS
} from '../src/shared/GameplayDefinitions.js';
import { RULESET_VERSION, simulateRun, validateReplayPayload } from '../src/shared/SimulationCore.js';
import { COSMETIC_CATALOG, CosmeticCategory } from '../src/shared/CosmeticCatalog.js';
import { PowerUpManager } from '../src/client/systems/powerups/PowerUpManager.js';
import { PowerUpRegistry } from '../src/client/systems/powerups/PowerUpRegistry.js';
import { PowerUpPickup } from '../src/client/systems/powerups/PowerUpPickup.js';
import { VehicleManager } from '../src/client/systems/vehicles/VehicleManager.js';
import { VehicleRegistry } from '../src/client/systems/vehicles/VehicleRegistry.js';
import { VehicleRenderer } from '../src/client/systems/vehicles/VehicleRenderer.js';
import { WeaponRegistry, JETPACK_WEAPONS } from '../src/client/systems/WeaponRegistry.js';
import { ProjectileManager } from '../src/client/systems/ProjectileManager.js';
import { Player } from '../src/client/entities/Player.js';
import { Coin, CoinType } from '../src/client/entities/Coin.js';
import { Missile, MissileState } from '../src/client/entities/Missile.js';
import { Zapper, ZapperType } from '../src/client/entities/Zapper.js';
import { Laser, LaserState } from '../src/client/entities/Laser.js';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { ShopScreen, SHOP_CATEGORIES } from '../src/client/ui/ShopScreen.js';
import { validateRunSubmission, signRunToken, verifyRunToken } from '../src/server/security.js';
import { handleRequest } from '../src/server/worker.js';

function createSilentAudio() {
    const calls = [];
    const noop = (name) => (...args) => calls.push({ name, args });
    return {
        calls,
        isMuted: false,
        init: noop('init'),
        unlock: noop('unlock'),
        startThrust: noop('startThrust'),
        stopThrust: noop('stopThrust'),
        stopAllGameplayLoops: noop('stopAllGameplayLoops'),
        setMusicState: noop('setMusicState'),
        playCoin: noop('playCoin'),
        playExplosion: noop('playExplosion'),
        playZapperBuzz: noop('playZapperBuzz'),
        playPlayerHurt: noop('playPlayerHurt'),
        playPlayerLand: noop('playPlayerLand'),
        playPlayerSlide: noop('playPlayerSlide'),
        playFootstep: noop('playFootstep'),
        playUiWhoosh: noop('playUiWhoosh'),
        playUiClick: noop('playUiClick'),
        playUiPause: noop('playUiPause'),
        playNewRecord: noop('playNewRecord'),
        playBulletGroundHit: noop('playBulletGroundHit'),
        playPowerUpActivate: noop('playPowerUpActivate'),
        playPowerUpExpire: noop('playPowerUpExpire'),
        playShieldActivate: noop('playShieldActivate'),
        playShieldHit: noop('playShieldHit'),
        playVehicleEnter: noop('playVehicleEnter'),
        playVehicleDestroy: noop('playVehicleDestroy'),
        playVehicleAction: noop('playVehicleAction'),
        playVehicleWeapon: noop('playVehicleWeapon'),
        playJetpackWeaponShot: noop('playJetpackWeaponShot')
    };
}

function createSilentParticles() {
    return {
        clear() {},
        update() {},
        render() {},
        spawn() { return {}; },
        spawnGroundHit() {},
        spawnCoinPickup() {},
        spawnExplosion() {},
        spawnSmoke() {},
        spawnShellCasing() {},
        spawnBullets() {}
    };
}

// =========================================================================
// 1. POWER-UPS SYSTEM TESTS (Phase B)
// =========================================================================

test('Phase 9 B1-B5: All 4 Power-ups work deterministically with strict lifecycle, viewport bounds, shield single-hit & Time Dilation', () => {
    const audio = createSilentAudio();
    const particles = createSilentParticles();
    const mgr = new PowerUpManager(audio, particles);
    assert.equal(PowerUpRegistry.getAllIds().length, 4);
    assert.deepEqual(POWERUP_ORDER, ['coin_magnet', 'energy_shield', 'coin_rush', 'time_dilation']);

    // Guard: never activates in invalid state (paused / dead / gameover)
    assert.equal(mgr.activate(PowerUpId.COIN_MAGNET, { isPlaying: false }), false);
    assert.equal(mgr.isActive(), false);

    // B1: Coin Magnet pulls in-viewport coins smoothly, ignores off-viewport coins, stops immediately on expiry
    assert.equal(mgr.activate(PowerUpId.COIN_MAGNET, { isPlaying: true, originX: 200, originY: 200 }), true);
    const box = { x: 160, y: 220, width: 32, height: 48 };
    const inViewCoin = new Coin(320, 240, CoinType.STANDARD);
    const outViewCoin = new Coin(CONSTANTS.VIEW_WIDTH + 40, 240, CoinType.STANDARD);
    const startInX = inViewCoin.x;
    const startOutX = outViewCoin.x;
    mgr.applyCoinEffects([inViewCoin, outViewCoin], box, CONSTANTS.FIXED_DELTA);
    assert.ok(inViewCoin.x < startInX, 'In-viewport coin must move smoothly toward player');
    assert.equal(outViewCoin.x, startOutX, 'Out-of-viewport coin must NOT be attracted');

    // Expire magnet immediately after exact durationTicks
    const magTicks = POWERUP_DEFS[PowerUpId.COIN_MAGNET].durationTicks;
    for (let t = 0; t < magTicks; t++) {
        mgr.stepTick(CONSTANTS.FIXED_DELTA, 4, 500 + t * 4, { powerUpPickups: [], zappers: [], lasers: [], missiles: [], coins: [] }, box, { isPlaying: true });
    }
    assert.equal(mgr.isActive(), false, 'Coin Magnet must stop immediately when durationTicks expires');
    const postExpireX = inViewCoin.x;
    mgr.applyCoinEffects([inViewCoin], box, CONSTANTS.FIXED_DELTA);
    assert.equal(inViewCoin.x, postExpireX, 'Expired magnet must not attract coins');

    // B2: Energy Shield absorbs EXACTLY 1 fatal hit, dedupes within grace window, then ceases protecting
    mgr.activate(PowerUpId.ENERGY_SHIELD, { isPlaying: true });
    assert.equal(mgr.isActive(PowerUpId.ENERGY_SHIELD), true);
    assert.equal(mgr.tryAbsorbFatalHit(box), true, 'First fatal collision absorbed by Energy Shield');
    assert.equal(mgr.isActive(PowerUpId.ENERGY_SHIELD), false, 'Shield consumed immediately on first hit');
    assert.equal(mgr.hasShieldGrace(), true, 'Brief post-shatter grace active against multi-callback same-tick hit');
    assert.equal(mgr.tryAbsorbFatalHit(box), true, 'Same-tick secondary collision safely ignored during grace');
    // Advance past grace ticks
    const grace = POWERUP_DEFS[PowerUpId.ENERGY_SHIELD].postShatterGraceTicks;
    for (let t = 0; t < grace; t++) {
        mgr.stepTick(CONSTANTS.FIXED_DELTA, 4, 900 + t * 4, { powerUpPickups: [], zappers: [], lasers: [], missiles: [], coins: [] }, box, { isPlaying: true });
    }
    assert.equal(mgr.tryAbsorbFatalHit(box), false, 'After shield consumption + grace expiry, player is unprotected');

    // B3: Coin Rush exact configurable multiplier + replacement prevents unintended stacking
    mgr.activate(PowerUpId.COIN_RUSH, { isPlaying: true });
    assert.equal(mgr.getCoinMultiplier(), POWERUP_DEFS[PowerUpId.COIN_RUSH].coinMultiplier);
    mgr.activate(PowerUpId.COIN_RUSH, { isPlaying: true });
    assert.equal(mgr.getCoinMultiplier(), POWERUP_DEFS[PowerUpId.COIN_RUSH].coinMultiplier, 'Re-collecting Coin Rush resets duration without multiplying rewards exponentially');

    // B4: Time Dilation scales world time deterministically, stacks cleanly alongside Coin Rush (Phase 10), and restores immediately on expiry
    mgr.activate(PowerUpId.TIME_DILATION, { isPlaying: true });
    assert.equal(mgr.getWorldTimeScale(), POWERUP_DEFS[PowerUpId.TIME_DILATION].worldTimeScale);
    assert.equal(mgr.getCoinMultiplier(), POWERUP_DEFS[PowerUpId.COIN_RUSH].coinMultiplier, 'Phase 10: Time Dilation runs concurrently alongside Coin Rush');
    const tdTicks = POWERUP_DEFS[PowerUpId.TIME_DILATION].durationTicks;
    for (let t = 0; t < tdTicks; t++) {
        mgr.stepTick(CONSTANTS.FIXED_DELTA, 4, 1000 + t * 4, { powerUpPickups: [], zappers: [], lasers: [], missiles: [], coins: [] }, box, { isPlaying: true });
    }
    assert.equal(mgr.getWorldTimeScale(), 1.0, 'Time Dilation must restore 1.0 world speed immediately on expiration');
    // Finish remaining Coin Rush ticks so manager is clean before vehicle pickup check
    for (let t = 0; t < 100; t++) {
        mgr.stepTick(CONSTANTS.FIXED_DELTA, 4, 2800 + t * 4, { powerUpPickups: [], zappers: [], lasers: [], missiles: [], coins: [] }, box, { isPlaying: true });
    }
    assert.equal(mgr.isActive(), false);

    // B5: No power-up pickup collection while inside a vehicle
    const pickup = new PowerUpPickup(box.x + 10, box.y + 10, PowerUpId.COIN_RUSH);
    const ent = { powerUpPickups: [pickup], zappers: [], lasers: [], missiles: [], coins: [] };
    mgr.stepTick(CONSTANTS.FIXED_DELTA, 0, 100, ent, box, { isPlaying: true, isInsideVehicle: true });
    assert.equal(mgr.isActive(), false, 'Power-up pickup must NOT activate while player is inside a vehicle');
});

// =========================================================================
// 2. VEHICLES SYSTEM TESTS (Phase C — ALL 5 CONFIRMED VEHICLES)
// =========================================================================

test('Phase 9 C1-C5 (Phase 10 Updated): 2 active refined vehicles (Profit Bird, Mr. Cuddles) + 3 preserved COMING_SOON vehicles with strict gating', () => {
    assert.deepEqual(VEHICLE_ORDER, ['profit_bird', 'mr_cuddles', 'sam', 'bad_as_hog', 'lil_stomper']);
    const dt = CONSTANTS.FIXED_DELTA;

    function mountVehicle(vid) {
        const audio = createSilentAudio();
        const particles = createSilentParticles();
        const pm = new ProjectileManager(64);
        const vmgr = new VehicleManager(audio, particles);
        const player = new Player();
        const entities = { zappers: [], missiles: [], lasers: [], coins: [], vehiclePickups: [], powerUpPickups: [] };
        assert.equal(vmgr.state, VehicleLifecycleState.NORMAL_FLIGHT);
        assert.equal(vmgr.enterVehicle(vid, player, entities), true);
        assert.equal(vmgr.state, VehicleLifecycleState.VEHICLE_ENTERING);
        assert.equal(vmgr.enterVehicle(VehicleId.MR_CUDDLES, player, entities), false);
        for (let t = 0; t < VEHICLE_LIFECYCLE_TICKS.ENTERING; t++) {
            vmgr.stepMovement(dt, false, false, t, player, { projectileManager: pm, entities });
        }
        assert.equal(vmgr.state, VehicleLifecycleState.VEHICLE_ACTIVE);
        assert.equal(vmgr.activeVehicle.id, vid);
        return { vmgr, player, entities, pm, audio };
    }

    // Disabled COMING_SOON vehicles are preserved in VehicleRegistry but strictly blocked from activation
    {
        const vmgr = new VehicleManager(createSilentAudio(), createSilentParticles());
        const player = new Player();
        const entities = { zappers: [], missiles: [], lasers: [], coins: [], vehiclePickups: [], powerUpPickups: [] };
        for (const disabledId of [VehicleId.SAM, VehicleId.BAD_AS_HOG, VehicleId.LIL_STOMPER]) {
            assert.ok(VehicleRegistry.createInstance(disabledId, 160, 300), `${disabledId} implementation stays preserved`);
            assert.equal(vmgr.enterVehicle(disabledId, player, entities), false, `${disabledId} must be blocked as COMING_SOON`);
        }
    }

    // Profit Bird: STRICT tap-based flapping + deterministic collision-safe Golden Trail coin stream + 6-state destruction
    {
        const { vmgr, player, entities, pm } = mountVehicle(VehicleId.PROFIT_BIRD);
        vmgr.activeVehicle.y = 180;
        vmgr.activeVehicle.vy = 0;
        for (let t = 0; t < 20; t++) {
            vmgr.stepMovement(dt, true, false, 30 + t, player, { projectileManager: pm, entities });
        }
        assert.ok(vmgr.activeVehicle.y > 220, 'Profit Bird MUST fall under gravity when held without tapping');
        for (let f = 0; f < 4; f++) {
            vmgr.stepMovement(dt, true, true, 100 + f * 15, player, { projectileManager: pm, entities });
            assert.ok(vmgr.activeVehicle.vy < -300, 'Each rising-edge tap must impart upward flap velocity');
        }
        // Advance past goldShowerFirstTick (60) to verify real Golden Trail coin spawn
        for (let t = 0; t < 45; t++) {
            vmgr.stepMovement(dt, false, false, 200 + t, player, { projectileManager: pm, entities });
        }
        assert.ok(entities.coins.length >= 4, 'Profit Bird spawns collision-safe Golden Trail coins');

        // Single-HP destruction transitions cleanly through 6-state lifecycle back to NORMAL_FLIGHT
        assert.equal(vmgr.handleVehicleHit(player, entities, 1000), true);
        assert.equal(vmgr.state, VehicleLifecycleState.VEHICLE_DAMAGED);
        for (let t = 0; t < VEHICLE_LIFECYCLE_TICKS.DAMAGED; t++) vmgr.stepMovement(dt, false, false, 300 + t, player, { entities });
        assert.equal(vmgr.state, VehicleLifecycleState.VEHICLE_EXITING);
        for (let t = 0; t < VEHICLE_LIFECYCLE_TICKS.EXITING; t++) vmgr.stepMovement(dt, false, false, 320 + t, player, { entities });
        assert.equal(vmgr.state, VehicleLifecycleState.NORMAL_FLIGHT_RESTORED);
        assert.equal(vmgr.activeVehicle, null);
        for (let t = 0; t < VEHICLE_LIFECYCLE_TICKS.RESTORED_GRACE; t++) vmgr.stepMovement(dt, false, false, 350 + t, player, { entities });
        assert.equal(vmgr.state, VehicleLifecycleState.NORMAL_FLIGHT);
    }

    // Mr. Cuddles: Authentic APK mechanics — HOLD dives & opens jaw & breathes fire; RELEASE pulls up smoothly
    {
        const { vmgr, player, entities, pm } = mountVehicle(VehicleId.MR_CUDDLES);
        vmgr.activeVehicle.y = 180;
        vmgr.activeVehicle.vy = 0;
        for (let t = 0; t < 18; t++) {
            vmgr.stepMovement(dt, true, t === 0, 30 + t, player, { projectileManager: pm, entities });
        }
        assert.ok(vmgr.activeVehicle.y > 205, 'Mr. Cuddles dives downward while holding');
        assert.ok(vmgr.activeVehicle.jawOpen > 0.7, 'Mr. Cuddles jaw opens synchronously with fire breath');
        const flames = pm.getActiveProjectiles().filter(p => p.projectileType === 'dragon_fire');
        assert.ok(flames.length >= 2, 'Mr. Cuddles spawns real fire-breath projectiles');

        const afterDiveY = vmgr.activeVehicle.y;
        for (let t = 0; t < 30; t++) {
            vmgr.stepMovement(dt, false, false, 60 + t, player, { projectileManager: pm, entities });
        }
        assert.ok(vmgr.activeVehicle.y < afterDiveY - 15, 'Mr. Cuddles rises smoothly when released');
    }
});

// =========================================================================
// 3. JETPACK-SPECIFIC WEAPON IDENTITY TESTS (Phase D — ALL 10 JETPACKS)
// =========================================================================

test('Phase 9 D: All 10 catalog jetpacks map to distinct data-driven weapons with zero cross-contamination', () => {
    const catalogJetpacks = COSMETIC_CATALOG.filter(i => i.category === CosmeticCategory.JETPACK);
    assert.equal(catalogJetpacks.length, 10);

    const seenWeaponIds = new Set();
    const seenProjTypes = new Set();
    for (const jp of catalogJetpacks) {
        const w = WeaponRegistry.getForJetpack(jp.itemId);
        assert.ok(w, `Missing weapon profile for ${jp.itemId}`);
        assert.equal(w.jetpackId, jp.itemId);
        assert.ok(!seenWeaponIds.has(w.weaponId), `Duplicate weaponId ${w.weaponId}`);
        seenWeaponIds.add(w.weaponId);
        seenProjTypes.add(w.projectileType);

        // Verify Player fires that exact weapon profile cleanly through ProjectileManager
        const player = new Player();
        const pm = new ProjectileManager(64);
        const audio = createSilentAudio();
        const particles = createSilentParticles();
        const loadout = { character_skin: 'char_vanguard_default', jetpack_skin: jp.itemId, trail_effect: 'trail_cyan_energy' };
        for (let tick = 0; tick < 10; tick++) {
            player.update(CONSTANTS.FIXED_DELTA, true, particles, audio, pm, loadout);
        }
        const active = pm.getActiveProjectiles();
        assert.ok(active.length > 0, `${jp.itemId} must spawn projectiles when thrusting`);
        assert.ok(active.every(p => p.sourceType === 'jetpack' && p.projectileType === w.projectileType),
            `${jp.itemId} projectiles must match ${w.projectileType}`);
    }
    assert.equal(seenProjTypes.size, 10, 'All 10 jetpacks have distinct projectile visual/behavior types');
});

// =========================================================================
// 4. SHOP VISUAL-BOUNDS FRAMING REGRESSION TESTS (Phase E — ALL 42 + 5 VEHICLES)
// =========================================================================

test('Phase 9 E: Every cosmetic (all 42) and all 5 vehicle previews are strictly centered and unclipped across desktop & portrait', () => {
    assert.ok(SHOP_CATEGORIES.some(c => c.id === 'vehicles'), 'Shop includes dedicated Vehicles showcase tab');
    const desktopArtRect = { x: 10, y: 10, w: 159, h: 96 };
    const portraitArtRect = { x: 10, y: 10, w: 177, h: 60 };

    for (const rect of [desktopArtRect, portraitArtRect]) {
        const expectedCx = rect.x + rect.w * 0.5;
        const expectedCy = rect.y + rect.h * 0.5;

        // Check all 42 cosmetics across all categories
        for (const item of COSMETIC_CATALOG) {
            const f = ShopScreen.getCardArtFraming(item, rect);
            assert.ok(f.scale > 0.35 && f.scale < 3.0, `${item.itemId} scale out of bounds: ${f.scale}`);
            assert.ok(Math.abs(f.visualCenterX - expectedCx) < 1.0, `${item.itemId} horizontally off-center`);
            assert.ok(Math.abs(f.visualCenterY - expectedCy) < 1.0, `${item.itemId} vertically off-center`);
            if (f.bounds) {
                const top = f.translateY + f.bounds.y * f.scale;
                const bot = f.translateY + (f.bounds.y + f.bounds.h) * f.scale;
                const left = f.translateX + f.bounds.x * f.scale;
                const right = f.translateX + (f.bounds.x + f.bounds.w) * f.scale;
                assert.ok(top >= rect.y - 0.5 && bot <= rect.y + rect.h + 0.5, `${item.itemId} vertically clipped (${top}..${bot} vs ${rect.y}..${rect.y + rect.h})`);
                assert.ok(left >= rect.x - 0.5 && right <= rect.x + rect.w + 0.5, `${item.itemId} horizontally clipped`);
            }
        }

        // Check all 5 vehicle previews
        const vehItems = ShopScreen.getFilteredItems('vehicles', new Set());
        assert.equal(vehItems.length, 5);
        for (const vItem of vehItems) {
            const f = ShopScreen.getCardArtFraming(vItem, rect);
            assert.ok(f.scale > 0.35 && f.scale < 3.0);
            assert.ok(Math.abs(f.visualCenterX - expectedCx) < 1.0);
            assert.ok(Math.abs(f.visualCenterY - expectedCy) < 1.0);
            const top = f.translateY + f.bounds.y * f.scale;
            const bot = f.translateY + (f.bounds.y + f.bounds.h) * f.scale;
            assert.ok(top >= rect.y - 0.5 && bot <= rect.y + rect.h + 0.5, `${vItem.itemId} clipped vertically`);
        }
    }

    // Verify active categories paginate cleanly in v2.4.0-c4 (Characters=7 -> 2 pages [6+1], Jetpacks=6 -> 1 page [6])
    const charItems = ShopScreen.getFilteredItems(CosmeticCategory.CHARACTER, new Set());
    assert.equal(charItems.length, 7);
    const cp0 = ShopScreen.getLayout(false, false, charItems.length, 0);
    const cp1 = ShopScreen.getLayout(false, false, charItems.length, 1);
    assert.equal(cp0.totalPages, 2);
    assert.equal(cp0.cards.length, 6);
    assert.equal(cp1.cards.length, 1);

    const jpItems = ShopScreen.getFilteredItems(CosmeticCategory.JETPACK, new Set());
    assert.equal(jpItems.length, 6);
    const jp0 = ShopScreen.getLayout(false, false, jpItems.length, 0);
    assert.equal(jp0.totalPages, 1);
    assert.equal(jp0.cards.length, 6);
});

// =========================================================================
// 5. DETERMINISTIC RANDOMIZED CLIENT <-> SERVER PARITY MATRIX (Phase F & H)
// =========================================================================

test('Phase 9 F & H: Randomized multi-seed x 3-difficulty x varied-input client/server parity & anti-cheat verification', async () => {
    assert.equal(RULESET_VERSION, '2.3.0-r1');

    // Run 18 deterministic gameplay runs across multiple seeds, all 3 difficulties, and distinct input profiles
    // (including wave flight, rapid Profit Bird tapping, and long runs hitting power-ups & vehicles!)
    const seeds = [10101, 20202, 777777, 999001, 3141592, 8675309];
    const diffs = [Difficulty.CADET, Difficulty.PILOT, Difficulty.ACE];
    let totalPowerUpsSeen = 0;
    let totalVehiclesSeen = 0;
    let maxSimMs = 0;

    for (let si = 0; si < seeds.length; si++) {
        for (let di = 0; di < diffs.length; di++) {
            const seed = seeds[si];
            const diff = diffs[di];
            const audio = createSilentAudio();
            const particles = createSilentParticles();
            const session = new GameSession(audio, particles);
            session.difficulty = diff;
            session.diffConfig = session.spawnDirector.diffConfig;
            session.setDifficulty(diff);
            // Initialize deterministic PLAYING state directly (skipping async fetch & intro)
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

            const maxTicks = 1800;
            for (let t = 0; t < maxTicks; t++) {
                // Distinct deterministic input patterns per seed (mix of holds & rapid taps)
                if (si % 3 === 0) {
                    mockInput.isThrusting = (t % 28) < 14;
                } else if (si % 3 === 1) {
                    mockInput.isThrusting = (t % 12) < 3; // Rapid tapping (exercises Profit Bird & Hog!)
                } else {
                    mockInput.isThrusting = ((t + si * 7) % 42) < 22;
                }
                session.update(CONSTANTS.FIXED_DELTA, mockInput);
                if (session.state !== SessionState.PLAYING) break;
            }

            const replay = session.replayRecorder.exportPayload();
            assert.equal(validateReplayPayload(replay).valid, true);
            const sim = simulateRun({ seed, difficulty: diff, replay });

            assert.equal(sim.distanceMeters, session.distanceMeters, `Distance parity mismatch seed=${seed} diff=${diff}`);
            assert.equal(sim.coinsCollected, session.coinsCollected, `Coins parity mismatch seed=${seed} diff=${diff}`);
            assert.equal(sim.died, session.state !== SessionState.PLAYING, `Death state mismatch seed=${seed} diff=${diff}`);
            if (sim.died) {
                assert.equal(sim.deathCause, session.lastDeathCause, `Death cause mismatch seed=${seed} diff=${diff}`);
            }
            assert.equal(sim.powerUpsCollected, session.powerUpManager.stats.collected, `Power-up count mismatch seed=${seed} diff=${diff}`);
            assert.equal(sim.vehiclesCollected, session.vehicleManager.stats.pickups, `Vehicle pickup mismatch seed=${seed} diff=${diff}`);
            assert.equal(sim.vehiclesDestroyed, session.vehicleManager.stats.destructions, `Vehicle destruction mismatch seed=${seed} diff=${diff}`);

            totalPowerUpsSeen += sim.powerUpsCollected;
            totalVehiclesSeen += sim.vehiclesCollected;
            if (sim.simulationMs > maxSimMs) maxSimMs = sim.simulationMs;

            // Verify server security validation accepts exact run & rejects tampered claims
            if (sim.died && si === 0 && di === 1) {
                const nowSec = Math.floor(Date.now() / 1000);
                const tokPayload = {
                    runId: 'run_p9_parity_1',
                    nonce: 'n12345',
                    seed,
                    challengeSeed: seed,
                    challengeId: 'daily-2026-11-26',
                    difficulty: diff,
                    mode: 'daily',
                    gameVersion: CONSTANTS.GAME_VERSION,
                    rulesetVersion: RULESET_VERSION,
                    tokenVersion: 3,
                    issuedAt: nowSec - 60,
                    issuedAtMs: (nowSec - 60) * 1000,
                    expiresAt: nowSec + 900
                };
                const okRes = validateRunSubmission({
                    runId: tokPayload.runId,
                    challengeId: tokPayload.challengeId,
                    difficulty: diff,
                    gameVersion: CONSTANTS.GAME_VERSION,
                    rulesetVersion: RULESET_VERSION,
                    claimedDistance: session.distanceMeters,
                    claimedCoins: session.coinsCollected,
                    replay
                }, tokPayload);
                assert.equal(okRes.valid, true, `Valid Phase 9 run must pass server validation: ${okRes.message}`);

                // Forged coin claim (trying to claim fake Coin Rush coins) must be REJECTED
                const cheatCoins = validateRunSubmission({
                    runId: tokPayload.runId,
                    challengeId: tokPayload.challengeId,
                    difficulty: diff,
                    gameVersion: CONSTANTS.GAME_VERSION,
                    rulesetVersion: RULESET_VERSION,
                    claimedDistance: session.distanceMeters,
                    claimedCoins: session.coinsCollected + 50,
                    replay
                }, tokPayload);
                assert.equal(cheatCoins.valid, false);
                assert.equal(cheatCoins.error, 'SCORE_MISMATCH');

                // Post-death god-mode ticks must be REJECTED
                const forgedReplay = { ...replay, totalTicks: replay.totalTicks + 120 };
                const cheatGod = validateRunSubmission({
                    runId: tokPayload.runId,
                    challengeId: tokPayload.challengeId,
                    difficulty: diff,
                    gameVersion: CONSTANTS.GAME_VERSION,
                    rulesetVersion: RULESET_VERSION,
                    claimedDistance: session.distanceMeters,
                    claimedCoins: session.coinsCollected,
                    replay: forgedReplay
                }, tokPayload);
                assert.equal(cheatGod.valid, false);
                assert.equal(cheatGod.error, 'IMPOSSIBLE_GAMEPLAY');
            }
        }
    }

    assert.ok(maxSimMs < 25, `Server simulation must stay fast for Edge V8 (max=${maxSimMs}ms)`);
});

// =========================================================================
// 6. PRODUCTION EDGE HTML UNPACK & HYDRATION INTEGRITY + PERFORMANCE
// =========================================================================

test('Phase 9 F & I: Live Edge HTML serves compact loader, /assets/app.v2.4.0.bin unpacks & compiles with 0 SyntaxErrors', async () => {
    const bundleTxt = fs.readFileSync(path.resolve('bundle.js'), 'utf8');
    const match = bundleTxt.match(/const INLINED_CLIENT_JS = (`[\s\S]*?`);\r?\n\r?\naddEventListener/);
    assert.ok(match, 'bundle.js must contain INLINED_CLIENT_JS');
    const inlinedClientJs = vm.runInNewContext(match[1]);

    const resp = await handleRequest(new Request('https://jet-rush.alifaniani-w4asp.arvanedge.ir/'), inlinedClientJs);
    assert.equal(resp.status, 200);
    const html = await resp.text();
    let servedJs = '';
    if (inlinedClientJs.startsWith('~GZB91:')) {
        assert.ok(Buffer.byteLength(html, 'utf8') < 12 * 1024, 'Initial HTML shell must be compact (< 12 KB)');
        assert.ok(html.includes(`/assets/app.v${CONSTANTS.GAME_VERSION}.bin`), 'HTML loader must reference versioned app binary');
        const binResp = await handleRequest(
            new Request(`https://jet-rush.alifaniani-w4asp.arvanedge.ir/assets/app.v${CONSTANTS.GAME_VERSION}.bin`),
            inlinedClientJs
        );
        assert.equal(binResp.status, 200);
        assert.ok((binResp.headers.get('cache-control') || '').includes('immutable'));
        const gzBytes = Buffer.from(await binResp.arrayBuffer());
        servedJs = gunzipSync(gzBytes).toString('utf8');
    } else {
        const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
        assert.ok(scriptMatch, 'Served HTML must contain inline <script>');
        servedJs = scriptMatch[1];
    }

    // Zero unexpanded Edge placeholders
    for (const ph of ['__EDGE_OG_IMAGE_DATA_URI__', '__EDGE_FAVICON32_DATA_URI__', '__EDGE_PATTERNS_STD_JSON__', '__EDGE_POWERUP_DEFS_JSON__', '__EDGE_POWERUP_SPAWN_JSON__', '__EDGE_VEHICLE_DEFS_JSON__', '__EDGE_VEHICLE_SPAWN_JSON__', '__EDGE_CATALOG_META_JSON__', '/*~PACK2', '<<~EDGE_ASSETS~>>', '<<~A~>>']) {
        assert.equal(servedJs.includes(ph), false, `Unexpanded placeholder ${ph} found in served JS`);
    }
    // Served JS compiles cleanly with zero SyntaxError
    assert.doesNotThrow(() => {
        vm.compileFunction(servedJs, [], { filename: 'servedClient.js' });
    });

    // Long-run performance benchmark (2,500 ticks)
    const longReplay = { version: 1, tickRate: 60, totalTicks: 2500, initialThrust: true, toggles: [] };
    for (let t = 25; t < 2500; t += 25) longReplay.toggles.push(t);
    const t0 = performance.now();
    const longSim = simulateRun({ seed: 20261126, difficulty: Difficulty.PILOT, replay: longReplay });
    const elapsedMs = performance.now() - t0;
    assert.ok(elapsedMs < 20, `Long 2,500-tick simulation took ${elapsedMs.toFixed(2)}ms (must be < 20ms)`);
    assert.ok(Buffer.byteLength(JSON.stringify(longReplay), 'utf8') < 4096, 'Replay payload remains ultra-compact');
    assert.ok(longSim.ticksSimulated > 0);
});

// =========================================================================
// 7. EXHAUSTIVE PER-POWERUP & PER-VEHICLE CLIENT/SERVER PARITY PROOF
// =========================================================================

test('Phase 9 H (Phase 10 Updated): Guided deterministic bot collects ALL 4 power-ups and BOTH enabled vehicles (0 disabled) with 100% parity', () => {
    const seenPowerUps = new Set();
    const seenVehicles = new Set();
    let totalShieldAbsorbs = 0;
    let totalVehicleDestructions = 0;
    let verifiedRuns = 0;

    for (let seed = 1001; seed <= 3500 && (seenPowerUps.size < 4 || seenVehicles.size < 2 || totalVehicleDestructions === 0); seed += 7) {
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

        const runPowerUps = new Set();
        const runVehicles = new Set();

        for (let t = 0; t < 4800; t++) {
            const pBox = session.vehicleManager.getActiveHitbox(session.player);
            const py = pBox.y + pBox.height * 0.5;
            let wantThrust = py > 260;

            let targetY = null;
            for (const vp of session.entities.vehiclePickups) {
                if (vp.active && vp.x >= pBox.x - 10 && vp.x <= pBox.x + 420) {
                    targetY = vp.y;
                    break;
                }
            }
            if (targetY === null) {
                for (const pp of session.entities.powerUpPickups) {
                    if (pp.active && pp.x >= pBox.x - 10 && pp.x <= pBox.x + 420) {
                        targetY = pp.y;
                        break;
                    }
                }
            }

            if (session.vehicleManager.activeVehicle && session.vehicleManager.activeVehicle.id === VehicleId.PROFIT_BIRD) {
                wantThrust = (t % 10) < 2 && py > 180;
            } else if (session.vehicleManager.activeVehicle && session.vehicleManager.activeVehicle.id === VehicleId.MR_CUDDLES) {
                // Mr. Cuddles: HOLD = dive down, RELEASE = rise up
                wantThrust = py < 220;
            } else if (targetY !== null) {
                wantThrust = py > targetY + 4;
            } else {
                let dangerY = null;
                for (const z of session.entities.zappers) {
                    if (z.x > pBox.x - 20 && z.x < pBox.x + 220) {
                        dangerY = z.y;
                        break;
                    }
                }
                if (dangerY !== null) {
                    wantThrust = dangerY > 260;
                } else {
                    wantThrust = py > 270;
                }
            }

            mockInput.isThrusting = wantThrust;
            session.update(CONSTANTS.FIXED_DELTA, mockInput);

            for (const pid of session.powerUpManager.getActiveIds()) {
                runPowerUps.add(pid);
            }
            if (session.vehicleManager.activeVehicle) {
                runVehicles.add(session.vehicleManager.activeVehicle.id);
            }
            if (session.state !== SessionState.PLAYING) break;
        }

        if (runPowerUps.size > 0 || runVehicles.size > 0) {
            const replay = session.replayRecorder.exportPayload();
            const sim = simulateRun({ seed, difficulty: diff, replay });

            assert.equal(sim.distanceMeters, session.distanceMeters, `Guided run distance mismatch seed=${seed} (p=${[...runPowerUps]}, v=${[...runVehicles]})`);
            assert.equal(sim.coinsCollected, session.coinsCollected, `Guided run coins mismatch seed=${seed} (p=${[...runPowerUps]}, v=${[...runVehicles]})`);
            assert.equal(sim.died, session.state !== SessionState.PLAYING, `Guided run death mismatch seed=${seed}`);
            if (sim.died) {
                assert.equal(sim.deathCause, session.lastDeathCause, `Guided run deathCause mismatch seed=${seed}`);
            }
            assert.equal(sim.powerUpsCollected, session.powerUpManager.stats.collected, `Guided run powerUpsCollected mismatch seed=${seed}`);
            assert.equal(sim.vehiclesCollected, session.vehicleManager.stats.pickups, `Guided run vehiclesCollected mismatch seed=${seed}`);
            assert.equal(sim.vehiclesDestroyed, session.vehicleManager.stats.destructions, `Guided run vehiclesDestroyed mismatch seed=${seed}`);
            assert.equal(sim.vehiclesExpired, session.vehicleManager.stats.expirations, `Guided run vehiclesExpired mismatch seed=${seed}`);
            assert.equal(sim.shieldAbsorbs, session.powerUpManager.stats.shieldAbsorbs, `Guided run shieldAbsorbs mismatch seed=${seed}`);

            for (const p of runPowerUps) seenPowerUps.add(p);
            for (const v of runVehicles) seenVehicles.add(v);
            totalShieldAbsorbs += sim.shieldAbsorbs;
            totalVehicleDestructions += sim.vehiclesDestroyed;
            verifiedRuns++;
        }
    }

    assert.equal(seenPowerUps.size, 4, `Expected all 4 power-ups exercised in guided parity runs, saw: ${[...seenPowerUps].join(', ')}`);
    assert.deepEqual([...seenVehicles].sort(), ['mr_cuddles', 'profit_bird'], `Expected ONLY Profit Bird & Mr. Cuddles, saw: ${[...seenVehicles].join(', ')}`);
    assert.ok(verifiedRuns >= 5, `Expected multiple verified guided parity runs (got ${verifiedRuns})`);
});
