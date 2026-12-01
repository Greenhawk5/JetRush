import { CONSTANTS } from '../../config/constants.js';
import { VehicleId, VEHICLE_DEFS } from '../../../shared/GameplayDefinitions.js';

/**
 * Pure deterministic 60Hz vehicle kinematic solvers (Phase 10).
 * Every physics formula here is mirrored identically in SimulationCore.js.
 */
export class VehiclePhysics {
    static step(vehicle, dt, isThrusting, justPressed, tick = 0) {
        const events = {
            jumped: false,
            landed: false,
            stomped: false,
            flapped: false,
            goldShowerDue: false,
            hoverStarted: false,
            armJustRaised: false,
            breathActive: false
        };

        vehicle.animTime += dt;
        const floorLimit = CONSTANTS.FLOOR_Y - vehicle.height;
        const ceilLimit = CONSTANTS.CEILING_Y;

        if (vehicle.id === VehicleId.SAM) {
            const def = VEHICLE_DEFS[VehicleId.SAM];
            if (vehicle.y < floorLimit) {
                vehicle.vy = Math.min(820, vehicle.vy + def.gravity * dt);
                vehicle.y += vehicle.vy * dt;
                if (vehicle.y >= floorLimit) {
                    vehicle.y = floorLimit;
                    vehicle.vy = 0;
                    vehicle.grounded = true;
                    events.landed = true;
                }
            } else {
                vehicle.y = floorLimit;
                vehicle.vy = 0;
                vehicle.grounded = true;
            }
            const prevBlocking = vehicle.armRaised >= def.armBlockThreshold;
            if (isThrusting) {
                vehicle.armRaised = Math.min(1.0, vehicle.armRaised + def.armRaiseRate * dt);
            } else {
                vehicle.armRaised = Math.max(0.0, vehicle.armRaised - def.armLowerRate * dt);
            }
            if (!prevBlocking && vehicle.armRaised >= def.armBlockThreshold) {
                events.armJustRaised = true;
            }
            vehicle.runCycle += dt * 7.2;
            vehicle.rotation = 0;
            return events;
        }

        if (vehicle.id === VehicleId.BAD_AS_HOG) {
            const def = VEHICLE_DEFS[VehicleId.BAD_AS_HOG];
            const wasGrounded = vehicle.grounded;
            if (wasGrounded) {
                vehicle.coyoteTicks = def.coyoteTicks;
            } else if (vehicle.coyoteTicks > 0) {
                vehicle.coyoteTicks--;
            }

            if (justPressed && vehicle.coyoteTicks > 0) {
                vehicle.vy = def.jumpVelocity;
                vehicle.grounded = false;
                vehicle.coyoteTicks = 0;
                vehicle.suspensionCompress = 0;
                events.jumped = true;
            }

            if (!isThrusting && vehicle.vy < def.releaseDampVy) {
                vehicle.vy *= def.releaseDampFactor;
            }

            vehicle.vy = Math.min(def.maxDownVelocity, vehicle.vy + def.gravity * dt);
            vehicle.y += vehicle.vy * dt;

            if (vehicle.y >= floorLimit) {
                const impactVy = vehicle.vy;
                vehicle.y = floorLimit;
                vehicle.vy = 0;
                vehicle.grounded = true;
                if (!wasGrounded && impactVy > 120) {
                    vehicle.suspensionCompress = Math.min(1.0, impactVy / 650);
                    events.landed = true;
                }
            } else if (vehicle.y <= ceilLimit) {
                vehicle.y = ceilLimit;
                if (vehicle.vy < 0) vehicle.vy = 0;
                vehicle.grounded = false;
            } else {
                vehicle.grounded = false;
            }

            vehicle.suspensionCompress = Math.max(0, vehicle.suspensionCompress - dt * 5.5);
            vehicle.wheelSpin += dt * 22.0;
            vehicle.rotation = vehicle.grounded
                ? (isThrusting ? -0.10 : 0)
                : Math.max(-0.34, Math.min(0.24, vehicle.vy * 0.00048));
            return events;
        }

        if (vehicle.id === VehicleId.LIL_STOMPER) {
            const def = VEHICLE_DEFS[VehicleId.LIL_STOMPER];
            const wasGrounded = vehicle.grounded;
            const wasHovering = vehicle.isHovering;

            if (justPressed && wasGrounded) {
                vehicle.vy = def.jumpVelocity;
                vehicle.grounded = false;
                events.jumped = true;
            }

            if (isThrusting && !vehicle.grounded) {
                vehicle.isHovering = true;
                if (!wasHovering) events.hoverStarted = true;
                vehicle.vy = Math.max(
                    def.maxUpVelocity,
                    Math.min(def.maxDownVelocity, vehicle.vy + def.hoverThrust * dt)
                );
            } else {
                vehicle.isHovering = false;
                vehicle.vy = Math.min(def.maxDownVelocity, vehicle.vy + def.gravity * dt);
            }

            const prevVy = vehicle.vy;
            vehicle.y += vehicle.vy * dt;

            if (vehicle.y >= floorLimit) {
                vehicle.y = floorLimit;
                vehicle.vy = 0;
                vehicle.grounded = true;
                vehicle.isHovering = false;
                if (!wasGrounded) {
                    events.landed = true;
                    if (prevVy >= def.stompMinImpactVy) {
                        vehicle.stompShockTimer = 0.34;
                        events.stomped = true;
                    }
                }
            } else if (vehicle.y <= ceilLimit) {
                vehicle.y = ceilLimit;
                if (vehicle.vy < 0) vehicle.vy = 0;
                vehicle.grounded = false;
            } else {
                vehicle.grounded = false;
            }

            if (vehicle.stompShockTimer > 0) {
                vehicle.stompShockTimer = Math.max(0, vehicle.stompShockTimer - dt);
            }
            if (vehicle.grounded) {
                vehicle.runCycle += dt * 9.5;
            }
            vehicle.rotation = vehicle.grounded ? 0 : Math.max(-0.18, Math.min(0.18, vehicle.vy * 0.00025));
            return events;
        }

        if (vehicle.id === VehicleId.PROFIT_BIRD) {
            const def = VEHICLE_DEFS[VehicleId.PROFIT_BIRD];
            // Strict rising-edge tap-to-flap (APK BOOST_FRAME_COUNT=1): holding does NOT apply lift
            if (justPressed) {
                vehicle.vy = def.flapVelocity;
                vehicle.flapAnimTimer = 0.24;
                vehicle.flapCount++;
                events.flapped = true;
            }

            vehicle.vy = Math.max(
                def.maxUpVelocity,
                Math.min(def.maxDownVelocity, vehicle.vy + def.gravity * dt)
            );
            vehicle.y += vehicle.vy * dt;

            if (vehicle.y >= floorLimit) {
                vehicle.y = floorLimit;
                vehicle.vy = 0;
                vehicle.grounded = true;
            } else if (vehicle.y <= ceilLimit) {
                vehicle.y = ceilLimit;
                if (vehicle.vy < 0) vehicle.vy = 0;
                vehicle.grounded = false;
            } else {
                vehicle.grounded = false;
            }

            if (vehicle.flapAnimTimer > 0) {
                vehicle.flapAnimTimer = Math.max(0, vehicle.flapAnimTimer - dt);
            }
            if (vehicle.beakOpenTimer > 0) {
                vehicle.beakOpenTimer = Math.max(0, vehicle.beakOpenTimer - dt);
            }
            if (vehicle.goldShowerPulseTimer > 0) {
                vehicle.goldShowerPulseTimer = Math.max(0, vehicle.goldShowerPulseTimer - dt);
            }

            // Deterministic Golden Trail / Profit Shower cadence while VEHICLE_ACTIVE
            const activeTick = vehicle.activeTicks;
            if (activeTick >= def.goldShowerFirstTick &&
                (activeTick - def.goldShowerFirstTick) % def.goldShowerIntervalTicks === 0) {
                events.goldShowerDue = true;
            }

            vehicle.rotation = Math.max(-0.40, Math.min(0.42, vehicle.vy * 0.00082));
            return events;
        }

        if (vehicle.id === VehicleId.MR_CUDDLES) {
            const def = VEHICLE_DEFS[VehicleId.MR_CUDDLES];
            // Authentic APK BoneDragon controls (dragonInfo_1.json / scripts__BoneDragon.lua):
            //   HOLD    = dive downward & breathe continuous fire
            //   RELEASE = rise smoothly with sinusoidal serpent undulation
            if (!isThrusting && vehicle.vy > 120.0) {
                vehicle.vy *= def.turnFlareDamp;
            } else if (isThrusting && vehicle.vy < -120.0) {
                vehicle.vy *= def.turnFlareDamp;
            }
            const phase = vehicle.activeTicks * dt * def.sineWaveFreq;
            const ay = isThrusting
                ? def.diveAccel
                : (def.riseAccel + Math.sin(phase) * def.sineWaveAmp);

            vehicle.vy = Math.max(
                def.maxUpVelocity,
                Math.min(def.maxDownVelocity, vehicle.vy + ay * dt)
            );
            vehicle.y += vehicle.vy * dt;

            if (vehicle.y >= floorLimit) {
                vehicle.y = floorLimit;
                if (vehicle.vy > 0) vehicle.vy = 0;
                vehicle.grounded = true;
            } else if (vehicle.y <= ceilLimit) {
                vehicle.y = ceilLimit;
                if (vehicle.vy < 0) vehicle.vy = 0;
                vehicle.grounded = false;
            } else {
                vehicle.grounded = false;
            }

            vehicle.isBreathingFire = Boolean(isThrusting);
            events.breathActive = vehicle.isBreathingFire;
            if (isThrusting) {
                vehicle.jawOpen = Math.min(1.0, vehicle.jawOpen + def.jawOpenRate * dt);
            } else {
                vehicle.jawOpen = Math.max(0.0, vehicle.jawOpen - def.jawCloseRate * dt);
            }

            // 7-segment articulated serpent tail follow (purely deterministic)
            if (vehicle.tailY && vehicle.tailY.length > 0) {
                vehicle.tailY[0] += (vehicle.y - vehicle.tailY[0]) * 0.36;
                for (let s = 1; s < vehicle.tailY.length; s++) {
                    vehicle.tailY[s] += (vehicle.tailY[s - 1] - vehicle.tailY[s]) * 0.33;
                }
            }
            vehicle.rotation = Math.max(-0.32, Math.min(0.36, vehicle.vy * 0.00062));
            return events;
        }

        return events;
    }
}
