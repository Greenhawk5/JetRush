import { CONSTANTS } from '../../config/constants.js';
import { PRNG } from '../../engine/PRNG.js';
import { SpawnValidator } from '../SpawnValidator.js';
import {
    POWERUP_PRNG_SALT,
    POWERUP_ORDER,
    POWERUP_SPAWN_CONFIG
} from '../../../shared/GameplayDefinitions.js';
import { PowerUpPickup } from './PowerUpPickup.js';

function _powerUpHashSeedUint32(seed) {
    if (typeof seed === 'string') {
        let h = 2166136261 >>> 0;
        for (let i = 0; i < seed.length; i++) {
            h ^= seed.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }
    return (seed >>> 0) || 1;
}

export class PowerUpSpawner {
    constructor(seed = 12345, difficulty = 'pilot') {
        this.reset(seed, difficulty);
    }

    reset(seed = 12345, difficulty = 'pilot') {
        const base = _powerUpHashSeedUint32(seed);
        this.prng = new PRNG(((base ^ POWERUP_PRNG_SALT) >>> 0) || 1);
        this.difficulty = (difficulty || 'pilot').toLowerCase();
        const diffMul = (POWERUP_SPAWN_CONFIG.difficultyGapMul && POWERUP_SPAWN_CONFIG.difficultyGapMul[this.difficulty]) || 1.0;
        this.nextSpawnDistance = POWERUP_SPAWN_CONFIG.firstSpawnPx * diffMul;
        this.lastTypeIndex = -1;
        this.lastSpawnDistancePx = -99999;
        this.spawnedCount = 0;
        this.deferredCount = 0;
    }

    /**
     * Weighted deterministic power-up selection avoiding immediate back-to-back repeats.
     */
    _selectWeightedIndex() {
        const weights = POWERUP_SPAWN_CONFIG.weights;
        const count = POWERUP_ORDER.length;
        let total = 0;
        for (let i = 0; i < count; i++) {
            if (i === this.lastTypeIndex && count > 1) continue;
            total += weights[i] || 25;
        }
        let roll = this.prng.next() * total;
        for (let i = 0; i < count; i++) {
            if (i === this.lastTypeIndex && count > 1) continue;
            roll -= weights[i] || 25;
            if (roll <= 0) return i;
        }
        return (this.lastTypeIndex + 1) % count;
    }

    _computeNextGap(distanceMeters) {
        const cfg = POWERUP_SPAWN_CONFIG;
        const diffMul = (cfg.difficultyGapMul && cfg.difficultyGapMul[this.difficulty]) || 1.0;
        const distFactor = 1.0 + Math.min(cfg.distanceScaleMax, (distanceMeters / cfg.distanceScaleRefMeters) * cfg.distanceScaleMax);
        return (cfg.minGapPx + this.prng.next() * cfg.gapRangePx) * diffMul * distFactor;
    }

    update(distancePx, entities, isInsideVehicle = false, { lastVehicleEventPx = -99999, distanceMeters = null } = {}) {
        if (distancePx < this.nextSpawnDistance) return null;

        const cfg = POWERUP_SPAWN_CONFIG;
        const existing = entities.powerUpPickups || [];
        // Never spawn while riding a vehicle, while another power-up orb is onscreen, or too close to a vehicle event
        if (isInsideVehicle ||
            existing.some(p => p.active) ||
            (distancePx - lastVehicleEventPx) < cfg.minVehicleSeparationPx) {
            this.nextSpawnDistance = distancePx + cfg.deferStepPx;
            this.deferredCount++;
            return null;
        }

        const spawnX = CONSTANTS.VIEW_WIDTH + cfg.spawnOffsetX;
        const r = cfg.pickupRadius;
        const safetyMargin = cfg.safetyMargin;

        const idx = this._selectWeightedIndex();
        const baseY = 135.0 + this.prng.next() * 230.0;
        const candidates = [baseY, 245.0, 150.0, 340.0, 195.0, 295.0];

        const safeY = SpawnValidator.findSafeAltitude(candidates, (cy) =>
            SpawnValidator.isValidCollectiblePosition(spawnX, cy, r, entities, safetyMargin, {
                corridorPad: 24.0,
                checkCoins: true,
                checkPowerUps: true,
                checkVehicles: true,
                coinMargin: 28.0,
                powerUpMargin: safetyMargin,
                vehicleMargin: safetyMargin + 6.0
            })
        );

        if (safeY !== null) {
            const typeId = POWERUP_ORDER[idx];
            const pickup = new PowerUpPickup(spawnX, safeY, typeId);
            existing.push(pickup);
            this.lastTypeIndex = idx;
            this.lastSpawnDistancePx = distancePx;
            this.spawnedCount++;
            const distM = distanceMeters !== null ? distanceMeters : Math.floor(distancePx / CONSTANTS.DISTANCE_DIVISOR);
            this.nextSpawnDistance = distancePx + this._computeNextGap(distM);
            return pickup;
        }

        // All bounded candidates blocked by hazards/collectibles: defer cleanly without forcing an unsafe spawn
        this.nextSpawnDistance = distancePx + cfg.deferStepPx;
        this.deferredCount++;
        return null;
    }
}
