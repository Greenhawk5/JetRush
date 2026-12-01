import { CONSTANTS } from '../../config/constants.js';
import { Coin, CoinType } from '../../entities/Coin.js';
import { SpawnValidator } from '../SpawnValidator.js';
import { VehicleId, VEHICLE_DEFS } from '../../../shared/GameplayDefinitions.js';
import { VehicleBase } from './VehicleBase.js';
import { VehiclePhysics } from './VehiclePhysics.js';
import { VehicleCollision } from './VehicleCollision.js';
import { VehicleRegistry } from './VehicleRegistry.js';

export class StrongArmMachine extends VehicleBase {
    constructor(x, y) {
        super(VehicleId.SAM, x, y);
    }
    getDeflectionBox() {
        return VehicleCollision.getSamDeflectionBox(this);
    }
    stepPhysics(dt, isThrusting, justPressed, tick) {
        return VehiclePhysics.step(this, dt, isThrusting, justPressed, tick);
    }
    stepWeapon(dt, isThrusting, justPressed, ctx) {
        if (ctx && ctx.events && ctx.events.armJustRaised && ctx.audioManager && ctx.audioManager.playVehicleAction) {
            ctx.audioManager.playVehicleAction(VehicleId.SAM, 'arm_raise');
        }
    }
}

export class BadAsHog extends VehicleBase {
    constructor(x, y) {
        super(VehicleId.BAD_AS_HOG, x, y);
    }
    stepPhysics(dt, isThrusting, justPressed, tick) {
        return VehiclePhysics.step(this, dt, isThrusting, justPressed, tick);
    }
    stepWeapon(dt, isThrusting, justPressed, ctx) {
        if (this.weaponCooldown > 0) this.weaponCooldown = Math.max(0, this.weaponCooldown - dt);
        const shouldFire = (justPressed || (isThrusting && this.grounded)) && this.weaponCooldown <= 0;
        if (shouldFire) {
            this.weaponCooldown = VEHICLE_DEFS[VehicleId.BAD_AS_HOG].shotgunCooldownSec;
            const muzzleX = this.x + this.width + 2;
            const muzzleY = this.y + this.height * 0.30;
            if (ctx && ctx.projectileManager && typeof ctx.projectileManager.spawnVehicleShotgun === 'function') {
                ctx.projectileManager.spawnVehicleShotgun(muzzleX, muzzleY);
            }
            if (ctx && ctx.audioManager && ctx.audioManager.playVehicleWeapon) {
                ctx.audioManager.playVehicleWeapon(VehicleId.BAD_AS_HOG);
            }
        }
        if (ctx && ctx.events && ctx.events.jumped && ctx.audioManager && ctx.audioManager.playVehicleAction) {
            ctx.audioManager.playVehicleAction(VehicleId.BAD_AS_HOG, 'jump');
        }
    }
}

export class LilStomper extends VehicleBase {
    constructor(x, y) {
        super(VehicleId.LIL_STOMPER, x, y);
    }
    stepPhysics(dt, isThrusting, justPressed, tick) {
        return VehiclePhysics.step(this, dt, isThrusting, justPressed, tick);
    }
    stepWeapon(dt, isThrusting, justPressed, ctx) {
        if (!ctx || !ctx.events) return;
        if (ctx.events.jumped && ctx.audioManager && ctx.audioManager.playVehicleAction) {
            ctx.audioManager.playVehicleAction(VehicleId.LIL_STOMPER, 'jump');
        }
        if (ctx.events.stomped) {
            if (ctx.audioManager && ctx.audioManager.playVehicleAction) {
                ctx.audioManager.playVehicleAction(VehicleId.LIL_STOMPER, 'stomp');
            }
            if (ctx.particleSystem && ctx.particleSystem.spawnGroundHit) {
                ctx.particleSystem.spawnGroundHit(this.x + this.width * 0.5, this.y + this.height);
                ctx.particleSystem.spawnGroundHit(this.x + 8, this.y + this.height);
                ctx.particleSystem.spawnGroundHit(this.x + this.width - 8, this.y + this.height);
            }
            if (ctx.scientistManager && Array.isArray(ctx.scientistManager.scientists)) {
                const sx = this.x + this.width * 0.5;
                for (let i = 0; i < ctx.scientistManager.scientists.length; i++) {
                    const sci = ctx.scientistManager.scientists[i];
                    if (sci && sci.active && Math.abs(sci.x - sx) < 220 && sci.state !== 'KNOCKED') {
                        sci.state = 'PANIC_FLEE';
                        sci.dir = sci.x >= sx ? 1 : -1;
                    }
                }
            }
        }
    }
}

export class ProfitBird extends VehicleBase {
    constructor(x, y) {
        super(VehicleId.PROFIT_BIRD, x, y);
    }
    stepPhysics(dt, isThrusting, justPressed, tick) {
        return VehiclePhysics.step(this, dt, isThrusting, justPressed, tick);
    }

    /**
     * Spawns a deterministic, collision-validated Golden Trail / Profit Shower coin stream
     * strictly ahead of Profit Bird. Mirrored identically in SimulationCore.js.
     */
    _spawnGoldenTrail(entities) {
        if (!entities || !Array.isArray(entities.coins)) return false;
        const def = VEHICLE_DEFS[VehicleId.PROFIT_BIRD];
        const startX = CONSTANTS.VIEW_WIDTH + def.goldShowerSpawnOffsetX;
        const count = def.goldShowerCount;
        const stepX = def.goldShowerSpacingPx;
        const centerY = Math.max(CONSTANTS.CEILING_Y + 62.0, Math.min(CONSTANTS.FLOOR_Y - 62.0, this.y + this.height * 0.5));
        const candidates = [centerY, 240.0, 155.0, 335.0];
        const arcOffsets = [0.0, -10.0, -10.0, 0.0];

        for (let a = 0; a < candidates.length; a++) {
            const baseY = candidates[a];
            let allSafe = true;
            for (let k = 0; k < count; k++) {
                const cx = startX + k * stepX;
                const cy = baseY + (arcOffsets[k] || 0.0);
                if (!SpawnValidator.isValidCollectiblePosition(cx, cy, 10.0, entities, 42.0)) {
                    allSafe = false;
                    break;
                }
            }
            if (allSafe) {
                for (let k = 0; k < count; k++) {
                    const cx = startX + k * stepX;
                    const cy = baseY + (arcOffsets[k] || 0.0);
                    entities.coins.push(new Coin(cx, cy, CoinType.STANDARD));
                }
                this.goldShowersTriggered++;
                this.goldShowerPulseTimer = 0.9;
                this.beakOpenTimer = 0.25;
                return true;
            }
        }
        return false;
    }

    stepWeapon(dt, isThrusting, justPressed, ctx) {
        if (!ctx || !ctx.events) return;
        if (ctx.events.flapped) {
            if (ctx.audioManager && ctx.audioManager.playVehicleAction) {
                ctx.audioManager.playVehicleAction(VehicleId.PROFIT_BIRD, 'flap');
            }
            if (ctx.particleSystem && ctx.particleSystem.spawn) {
                // Authentic fluttering banknote & gold shimmer trail on flap
                for (let i = 0; i < 4; i++) {
                    ctx.particleSystem.spawn(
                        this.x + 4,
                        this.y + this.height * 0.5 + (i - 1.5) * 4,
                        -145 - i * 26,
                        35 + (i % 2 === 0 ? -32 : 32),
                        0.44,
                        3.8,
                        i % 2 === 0 ? '#10b981' : '#fbbf24',
                        140,
                        'rect'
                    );
                }
            }
        }

        if (ctx.events.goldShowerDue && ctx.entities) {
            const spawned = this._spawnGoldenTrail(ctx.entities);
            if (spawned && ctx.particleSystem && ctx.particleSystem.spawn) {
                for (let i = 0; i < 6; i++) {
                    ctx.particleSystem.spawn(
                        this.x + this.width * 0.65,
                        this.y + this.height * 0.45,
                        110 + i * 24,
                        (i - 2.5) * 28,
                        0.32,
                        3.2,
                        '#fde047',
                        40,
                        'spark'
                    );
                }
            }
        }
    }
}

export class MrCuddles extends VehicleBase {
    constructor(x, y) {
        super(VehicleId.MR_CUDDLES, x, y);
    }
    stepPhysics(dt, isThrusting, justPressed, tick) {
        return VehiclePhysics.step(this, dt, isThrusting, justPressed, tick);
    }
    stepWeapon(dt, isThrusting, justPressed, ctx) {
        if (this.weaponCooldown > 0) this.weaponCooldown = Math.max(0, this.weaponCooldown - dt);
        if (this.isBreathingFire && this.weaponCooldown <= 0) {
            this.weaponCooldown = VEHICLE_DEFS[VehicleId.MR_CUDDLES].fireBreathCadenceSec;
            const muzzleX = this.x + this.width - 2;
            const muzzleY = this.y + this.height * 0.58;
            if (ctx && ctx.projectileManager && typeof ctx.projectileManager.spawnVehicleDragonFire === 'function') {
                ctx.projectileManager.spawnVehicleDragonFire(muzzleX, muzzleY);
            }
            if (ctx && ctx.audioManager && ctx.audioManager.playVehicleWeapon) {
                ctx.audioManager.playVehicleWeapon(VehicleId.MR_CUDDLES);
            }
        }
    }
}

// Preserve all 5 vehicle factories cleanly (3 marked COMING_SOON remain blocked by VehicleManager/Spawner)
VehicleRegistry.registerFactory(VehicleId.SAM, (x, y) => new StrongArmMachine(x, y));
VehicleRegistry.registerFactory(VehicleId.BAD_AS_HOG, (x, y) => new BadAsHog(x, y));
VehicleRegistry.registerFactory(VehicleId.LIL_STOMPER, (x, y) => new LilStomper(x, y));
VehicleRegistry.registerFactory(VehicleId.PROFIT_BIRD, (x, y) => new ProfitBird(x, y));
VehicleRegistry.registerFactory(VehicleId.MR_CUDDLES, (x, y) => new MrCuddles(x, y));
