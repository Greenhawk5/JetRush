import { CONSTANTS } from '../../config/constants.js';
import {
    VehicleLifecycleState,
    VEHICLE_LIFECYCLE_TICKS,
    isVehicleEnabled
} from '../../../shared/GameplayDefinitions.js';
import { VehicleRegistry } from './VehicleRegistry.js';
import { VehicleSpawner } from './VehicleSpawner.js';
import { VehicleCollision } from './VehicleCollision.js';
import { VehicleRenderer } from './VehicleRenderer.js';
// Ensure all vehicle factories are registered when VehicleManager loads
import './VehicleImplementations.js';

export class VehicleManager {
    constructor(audioManager = null, particleSystem = null) {
        this.audioManager = audioManager;
        this.particleSystem = particleSystem;
        this.spawner = new VehicleSpawner(12345, 'pilot');
        this.reset(12345, 'pilot');
    }

    reset(seed = 12345, difficulty = 'pilot') {
        this.spawner.reset(seed, difficulty);
        this.state = VehicleLifecycleState.NORMAL_FLIGHT;
        this.activeVehicle = null;
        this.stateTicks = 0;
        this.graceTicks = 0;
        this.cameraShakeTimer = 0;
        this.cameraShakeMag = 0;
        this.animTime = 0;
        this.exitReason = null;
        this.stats = {
            pickups: 0,
            destructions: 0,
            expirations: 0,
            missilesDeflected: 0,
            byVehicle: {}
        };
    }

    isInsideVehicle() {
        return this.state === VehicleLifecycleState.VEHICLE_ENTERING ||
            this.state === VehicleLifecycleState.VEHICLE_ACTIVE ||
            this.state === VehicleLifecycleState.VEHICLE_DAMAGED ||
            this.state === VehicleLifecycleState.VEHICLE_EXITING;
    }

    isActive() {
        return this.state === VehicleLifecycleState.VEHICLE_ACTIVE && Boolean(this.activeVehicle);
    }

    isInvulnerable() {
        return this.graceTicks > 0 ||
            this.state === VehicleLifecycleState.VEHICLE_ENTERING ||
            this.state === VehicleLifecycleState.VEHICLE_DAMAGED ||
            this.state === VehicleLifecycleState.VEHICLE_EXITING ||
            this.state === VehicleLifecycleState.NORMAL_FLIGHT_RESTORED;
    }

    getSpeedMultiplier() {
        if (this.state === VehicleLifecycleState.VEHICLE_ACTIVE && this.activeVehicle) {
            return this.activeVehicle.getSpeedMultiplier();
        }
        return 1.0;
    }

    /**
     * Core authoritative hazard collision box.
     */
    getActiveHitbox(player) {
        if (this.activeVehicle && this.isInsideVehicle()) {
            return this.activeVehicle.getHitbox();
        }
        return {
            x: player.x,
            y: player.y,
            width: player.width,
            height: player.height
        };
    }

    /**
     * Generous coin-collection & magnet hitbox for vehicles (e.g. Mr. Cuddles dragon sweep / Profit Bird beak).
     */
    getCoinPickupBox(player) {
        if (this.activeVehicle && this.isInsideVehicle()) {
            return this.activeVehicle.getCoinPickupBox();
        }
        return {
            x: player.x,
            y: player.y,
            width: player.width,
            height: player.height
        };
    }

    getDurationRatio() {
        return this.activeVehicle ? this.activeVehicle.getDurationRatio() : 0;
    }

    getDurationSeconds() {
        return this.activeVehicle ? this.activeVehicle.getDurationSeconds() : 0;
    }

    onCoinEaten() {
        if (this.activeVehicle && this.isActive()) {
            this.activeVehicle.beakOpenTimer = 0.18;
        }
    }

    getCameraShakeOffset() {
        if (this.cameraShakeTimer <= 0 || this.cameraShakeMag <= 0) return { x: 0, y: 0 };
        const decay = this.cameraShakeTimer / 0.30;
        const m = this.cameraShakeMag * Math.min(1, decay);
        return {
            x: Math.sin(this.animTime * 72) * m,
            y: Math.cos(this.animTime * 88) * m
        };
    }

    /**
     * Deterministically activate an ENABLED vehicle (strictly rejects COMING_SOON / disabled vehicles
     * and prevents double activation).
     */
    enterVehicle(vehicleId, player, entities, distancePx = null) {
        if (this.isInsideVehicle()) return false;
        const resolvedId = vehicleId || this.spawner.selectNextVehicleId();
        if (!resolvedId || !isVehicleEnabled(resolvedId)) return false;

        const def = VehicleRegistry.get(resolvedId);
        if (!def) return false;

        const startX = CONSTANTS.PLAYER_X - (def.width - CONSTANTS.PLAYER_WIDTH) * 0.35;
        const startY = Math.max(
            CONSTANTS.CEILING_Y,
            Math.min(CONSTANTS.FLOOR_Y - def.height, player.y + CONSTANTS.PLAYER_HEIGHT - def.height)
        );
        const vehicle = VehicleRegistry.createInstance(resolvedId, startX, startY);
        if (!vehicle) return false;

        this.activeVehicle = vehicle;
        this.state = VehicleLifecycleState.VEHICLE_ENTERING;
        this.stateTicks = VEHICLE_LIFECYCLE_TICKS.ENTERING;
        this.graceTicks = 0;
        this.exitReason = null;
        this.stats.pickups++;
        this.stats.byVehicle[resolvedId] = (this.stats.byVehicle[resolvedId] || 0) + 1;
        if (distancePx !== null) {
            this.spawner.lastVehicleEventPx = distancePx;
        }

        // Fair entry clearance (mirrored identically in SimulationCore.js)
        VehicleCollision.clearNearbyHazardsOnEntry(CONSTANTS.PLAYER_X, entities);

        if (this.audioManager) {
            if (this.audioManager.stopThrust) this.audioManager.stopThrust();
            if (this.audioManager.playVehicleEnter) this.audioManager.playVehicleEnter(resolvedId);
        }
        if (this.particleSystem && this.particleSystem.spawnExplosion) {
            this.particleSystem.spawnExplosion(vehicle.x + vehicle.width * 0.5, vehicle.y + vehicle.height * 0.5, 16);
        }
        return true;
    }

    tryDeflectMissile(missile) {
        if (this.state !== VehicleLifecycleState.VEHICLE_ACTIVE || !this.activeVehicle) return false;
        if (!VehicleCollision.checkSamMissileDeflection(this.activeVehicle, missile)) return false;

        missile.active = false;
        this.stats.missilesDeflected++;
        this.cameraShakeTimer = 0.14;
        this.cameraShakeMag = 4.5;
        if (this.particleSystem && this.particleSystem.spawnExplosion) {
            this.particleSystem.spawnExplosion(missile.x, missile.y, 18);
        }
        if (this.audioManager && this.audioManager.playVehicleAction) {
            this.audioManager.playVehicleAction('sam', 'deflect');
        }
        return true;
    }

    /**
     * Handles hazard impact while riding a vehicle.
     * Returns true if the vehicle absorbed the hit (player survives and exits cleanly!).
     */
    handleVehicleHit(player, entities = null, distancePx = null) {
        if (!this.isInsideVehicle() || !this.activeVehicle) return false;
        if (this.isInvulnerable()) return true;

        this.activeVehicle.hp--;
        if (this.activeVehicle.hp > 0) {
            this.graceTicks = VEHICLE_LIFECYCLE_TICKS.ARMOR_HIT_GRACE;
            this.cameraShakeTimer = 0.18;
            this.cameraShakeMag = 5.5;
            if (this.particleSystem && this.particleSystem.spawnExplosion) {
                this.particleSystem.spawnExplosion(
                    this.activeVehicle.x + this.activeVehicle.width * 0.5,
                    this.activeVehicle.y + this.activeVehicle.height * 0.5,
                    18
                );
            }
            if (this.audioManager && this.audioManager.playVehicleAction) {
                this.audioManager.playVehicleAction(this.activeVehicle.id, 'armor_hit');
            }
            return true;
        }

        this.state = VehicleLifecycleState.VEHICLE_DAMAGED;
        this.stateTicks = VEHICLE_LIFECYCLE_TICKS.DAMAGED;
        this.exitReason = 'destroyed';
        this.stats.destructions++;
        this.cameraShakeTimer = 0.28;
        this.cameraShakeMag = 8.0;

        if (entities) {
            VehicleCollision.clearNearbyHazardsOnExit(CONSTANTS.PLAYER_X, entities);
        }
        if (distancePx !== null) {
            this.spawner.onVehicleEnded(distancePx);
        }

        if (this.particleSystem && this.particleSystem.spawnExplosion) {
            this.particleSystem.spawnExplosion(
                this.activeVehicle.x + this.activeVehicle.width * 0.5,
                this.activeVehicle.y + this.activeVehicle.height * 0.5,
                32
            );
        }
        if (this.audioManager && this.audioManager.playVehicleDestroy) {
            this.audioManager.playVehicleDestroy(this.activeVehicle.id);
        }
        if (player) {
            player.y = this.activeVehicle.getPilotSeatY();
            player.vy = -180.0;
        }
        return true;
    }

    /**
     * Clean authoritative duration expiration exit -> VEHICLE_EXITING -> NORMAL_FLIGHT_RESTORED.
     */
    _triggerDurationExpiration(player, entities, distancePx) {
        if (!this.activeVehicle) return;
        this.state = VehicleLifecycleState.VEHICLE_EXITING;
        this.stateTicks = VEHICLE_LIFECYCLE_TICKS.EXITING;
        this.exitReason = 'expired';
        this.stats.expirations++;
        this.cameraShakeTimer = 0.14;
        this.cameraShakeMag = 3.5;

        if (entities) {
            VehicleCollision.clearNearbyHazardsOnExit(CONSTANTS.PLAYER_X, entities);
        }
        if (distancePx !== null && distancePx !== undefined) {
            this.spawner.onVehicleEnded(distancePx);
        }

        if (this.particleSystem && this.particleSystem.spawnExplosion) {
            this.particleSystem.spawnExplosion(
                this.activeVehicle.x + this.activeVehicle.width * 0.5,
                this.activeVehicle.y + this.activeVehicle.height * 0.5,
                20
            );
        }
        if (this.audioManager && this.audioManager.playPowerUpExpire) {
            this.audioManager.playPowerUpExpire(this.activeVehicle.id);
        }
        if (player) {
            player.y = this.activeVehicle.getPilotSeatY();
            player.vy = -140.0;
        }
    }

    /**
     * Step 1 of fixed-step 60Hz tick: vehicle state machine, duration limit & physics.
     */
    stepMovement(dt, isThrusting, justPressed, tick, player, context = {}) {
        this.animTime += dt;
        if (this.cameraShakeTimer > 0) {
            this.cameraShakeTimer = Math.max(0, this.cameraShakeTimer - dt);
        }
        if (this.graceTicks > 0) {
            this.graceTicks--;
        }

        if (this.state === VehicleLifecycleState.VEHICLE_ENTERING) {
            this.stateTicks--;
            if (this.activeVehicle) {
                this.activeVehicle.animTime += dt;
                player.y = this.activeVehicle.getPilotSeatY();
                player.vy = 0;
            }
            if (this.stateTicks <= 0) {
                this.state = VehicleLifecycleState.VEHICLE_ACTIVE;
            }
        } else if (this.state === VehicleLifecycleState.VEHICLE_ACTIVE && this.activeVehicle) {
            this.activeVehicle.activeTicks++;
            this.activeVehicle.durationTicksRemaining--;

            const events = this.activeVehicle.stepPhysics(dt, isThrusting, justPressed, tick);
            if (events && events.stomped) {
                this.cameraShakeTimer = 0.22;
                this.cameraShakeMag = 6.5;
            }
            this.activeVehicle.stepWeapon(dt, isThrusting, justPressed, {
                ...context,
                events,
                audioManager: this.audioManager,
                particleSystem: this.particleSystem
            });
            player.y = this.activeVehicle.getPilotSeatY();
            player.vy = this.activeVehicle.vy;
            player.isFiring = false;

            // Enforce authoritative maximum vehicle duration (cleanly transitions to VEHICLE_EXITING)
            if (this.activeVehicle.durationTicksRemaining <= 0) {
                this._triggerDurationExpiration(player, context.entities || null, context.distancePx ?? null);
            }
        } else if (this.state === VehicleLifecycleState.VEHICLE_DAMAGED) {
            this.stateTicks--;
            if (this.stateTicks <= 0) {
                this.state = VehicleLifecycleState.VEHICLE_EXITING;
                this.stateTicks = VEHICLE_LIFECYCLE_TICKS.EXITING;
            }
        } else if (this.state === VehicleLifecycleState.VEHICLE_EXITING) {
            this.stateTicks--;
            if (this.stateTicks <= 0) {
                if (context.distancePx !== undefined && context.distancePx !== null) {
                    this.spawner.onVehicleEnded(context.distancePx);
                }
                this.activeVehicle = null;
                this.state = VehicleLifecycleState.NORMAL_FLIGHT_RESTORED;
                this.stateTicks = VEHICLE_LIFECYCLE_TICKS.RESTORED_GRACE;
                this.graceTicks = VEHICLE_LIFECYCLE_TICKS.RESTORED_GRACE;
            }
        } else if (this.state === VehicleLifecycleState.NORMAL_FLIGHT_RESTORED) {
            this.stateTicks--;
            if (this.stateTicks <= 0) {
                this.state = VehicleLifecycleState.NORMAL_FLIGHT;
                this.exitReason = null;
            }
        }

        return { bonusCoins: 0 };
    }

    /**
     * Step 2 of fixed-step 60Hz tick: rare vehicle crate spawning & pickup collection.
     */
    stepPickups(dt, stepDx, distancePx, player, entities, { lastPowerUpSpawnPx = -99999 } = {}) {
        this.spawner.update(distancePx, entities, this.isInsideVehicle(), { lastPowerUpSpawnPx });

        const pickups = entities.vehiclePickups || [];
        const box = this.getActiveHitbox(player);
        for (let i = pickups.length - 1; i >= 0; i--) {
            const vp = pickups[i];
            vp.update(dt, stepDx);
            if (!vp.active) {
                pickups.splice(i, 1);
                continue;
            }
            if (!this.isInsideVehicle() && vp.checkCollision(box)) {
                vp.active = false;
                pickups.splice(i, 1);
                const chosenId = this.spawner.selectNextVehicleId();
                this.enterVehicle(chosenId, player, entities, distancePx);
            }
        }
    }

    stepTick(dt, stepDx, distancePx, isThrusting, justPressed, tick, player, entities, context = {}) {
        const res = this.stepMovement(dt, isThrusting, justPressed, tick, player, { ...context, entities, distancePx });
        this.stepPickups(dt, stepDx, distancePx, player, entities, context);
        return res;
    }

    render(ctx, loadout = null) {
        if (!this.activeVehicle || !this.isInsideVehicle()) return;
        let alpha = 1.0;
        let flashWhite = false;
        let scalePulse = 1.0;
        if (this.state === VehicleLifecycleState.VEHICLE_ENTERING) {
            const prog = 1.0 - (this.stateTicks / VEHICLE_LIFECYCLE_TICKS.ENTERING);
            alpha = 0.45 + prog * 0.55;
            scalePulse = 0.84 + prog * 0.16;
            flashWhite = (this.stateTicks % 4) < 2;
        } else if (this.state === VehicleLifecycleState.VEHICLE_DAMAGED) {
            flashWhite = true;
        } else if (this.state === VehicleLifecycleState.VEHICLE_EXITING) {
            const rem = this.stateTicks / VEHICLE_LIFECYCLE_TICKS.EXITING;
            alpha = Math.max(0.18, rem);
            scalePulse = 0.86 + rem * 0.14;
            flashWhite = (this.stateTicks % 4) < 2;
        } else if (this.graceTicks > 0) {
            alpha = (this.graceTicks % 6) < 3 ? 0.55 : 1.0;
        } else if (this.activeVehicle.durationTicksRemaining <= 120) {
            // Subtle warning shimmer in final 2.0s before clean duration expiration
            alpha = (this.activeVehicle.durationTicksRemaining % 10) < 4 ? 0.72 : 1.0;
        }
        VehicleRenderer.render(ctx, this.activeVehicle, this.animTime, { alpha, flashWhite, scalePulse, loadout });
    }
}
