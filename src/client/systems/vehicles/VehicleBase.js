import { CONSTANTS } from '../../config/constants.js';
import { getVehicleDef } from '../../../shared/GameplayDefinitions.js';

export class VehicleBase {
    constructor(vehicleId, x = CONSTANTS.PLAYER_X, y = CONSTANTS.FLOOR_Y - 60) {
        this.id = vehicleId;
        this.def = getVehicleDef(vehicleId);
        this.width = this.def ? this.def.width : 56;
        this.height = this.def ? this.def.height : 48;
        this.x = x;
        this.y = Math.max(CONSTANTS.CEILING_Y, Math.min(CONSTANTS.FLOOR_Y - this.height, y));
        this.vy = 0;
        this.hp = this.def ? this.def.maxHp : 1;
        this.maxHp = this.hp;
        this.maxDurationTicks = (this.def && this.def.maxDurationTicks) ? this.def.maxDurationTicks : 900;
        this.durationTicksRemaining = this.maxDurationTicks;
        this.activeTicks = 0;
        this.grounded = (this.y >= CONSTANTS.FLOOR_Y - this.height - 0.5);
        this.rotation = 0;
        this.animTime = 0;
        this.runCycle = 0;
        this.weaponCooldown = 0;
        this.coyoteTicks = 0;

        // Vehicle-specific kinematic/animation fields (all deterministic scalars)
        this.armRaised = 0;            // S.A.M. deflection arm [0..1]
        this.suspensionCompress = 0;   // Bad As Hog landing squash
        this.wheelSpin = 0;            // Bad As Hog wheel phase
        this.isHovering = false;       // Lil' Stomper thruster active
        this.stompShockTimer = 0;      // Lil' Stomper landing wave
        this.flapAnimTimer = 0;        // Profit Bird wing stroke
        this.flapCount = 0;            // Profit Bird flap counter
        this.beakOpenTimer = 0;        // Profit Bird coin-chomping beak animation
        this.goldShowerPulseTimer = 0; // Profit Bird Golden Trail HUD/aura pulse
        this.goldShowersTriggered = 0; // Profit Bird deterministic Golden Trail count
        this.jawOpen = 0;              // Mr. Cuddles jaw opening [0..1]
        this.isBreathingFire = false;  // Mr. Cuddles flame stream
        this.tailY = [this.y, this.y, this.y, this.y, this.y, this.y, this.y];
    }

    /**
     * Core authoritative hazard collision bounding box (fair & readable).
     */
    getHitbox() {
        return {
            x: this.x,
            y: this.y,
            width: this.width,
            height: this.height
        };
    }

    /**
     * Generous coin pickup & magnet bounding box (grounded in APK dragonInfo_1.json & ProfitBird ratios).
     */
    getCoinPickupBox() {
        const ex = (this.def && this.def.coinBoxExpandX) || 0;
        const ey = (this.def && this.def.coinBoxExpandY) || 0;
        return {
            x: this.x - ex * 0.5,
            y: this.y - ey * 0.5,
            width: this.width + ex,
            height: this.height + ey
        };
    }

    getDeflectionBox() {
        return null;
    }

    getSpeedMultiplier() {
        return this.def ? (this.def.speedMultiplier || 1.0) : 1.0;
    }

    getDurationRatio() {
        if (this.maxDurationTicks <= 0) return 0;
        return Math.max(0, Math.min(1, this.durationTicksRemaining / this.maxDurationTicks));
    }

    getDurationSeconds() {
        return Math.max(0, this.durationTicksRemaining) * CONSTANTS.FIXED_DELTA;
    }

    getPilotSeatY() {
        return Math.max(
            CONSTANTS.CEILING_Y,
            Math.min(CONSTANTS.FLOOR_Y - CONSTANTS.PLAYER_HEIGHT, this.y + (this.height - CONSTANTS.PLAYER_HEIGHT) * 0.5)
        );
    }

    stepPhysics(/* dt, isThrusting, justPressed, tick */) {}

    stepWeapon(/* dt, isThrusting, justPressed, context */) {}
}
