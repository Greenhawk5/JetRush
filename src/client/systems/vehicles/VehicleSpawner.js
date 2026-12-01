import { CONSTANTS } from '../../config/constants.js';
import { PRNG } from '../../engine/PRNG.js';
import { SpawnValidator } from '../SpawnValidator.js';
import {
    VEHICLE_PRNG_SALT,
    ENABLED_VEHICLE_ORDER,
    VEHICLE_DEFS,
    VEHICLE_SPAWN_CONFIG
} from '../../../shared/GameplayDefinitions.js';
import { VehiclePickup } from './VehiclePickup.js';

function _vehicleHashSeedUint32(seed) {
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

/**
 * Dedicated Rare Vehicle Scheduler (Phase 10).
 *
 * Calibrated strictly to produce ~1-2 rare vehicle encounters per 2,000 meters:
 *   - Spawns ONLY from ENABLED_VEHICLE_ORDER (Profit Bird & Mr. Cuddles).
 *   - Enforces postExitExclusionPx (600m) cooldown after any vehicle exits so consecutive encounters never happen.
 *   - Uses SpawnValidator.isValidVehicleSpawnPosition for strict entry-corridor clearance.
 */
export class VehicleSpawner {
    constructor(seed = 12345, difficulty = 'pilot') {
        this.reset(seed, difficulty);
    }

    reset(seed = 12345, difficulty = 'pilot') {
        const base = _vehicleHashSeedUint32(seed);
        this.prng = new PRNG(((base ^ VEHICLE_PRNG_SALT) >>> 0) || 1);
        this.difficulty = (difficulty || 'pilot').toLowerCase();
        const cfg = VEHICLE_SPAWN_CONFIG;
        const diffMul = (cfg.difficultyGapMul && cfg.difficultyGapMul[this.difficulty]) || 1.0;
        this.nextSpawnDistance = (cfg.firstSpawnMinPx + this.prng.next() * cfg.firstSpawnRangePx) * diffMul;
        this.lastVehicleIndex = -1;
        this.lastVehicleEventPx = -99999;
        this.spawnedCount = 0;
        this.deferredCount = 0;
    }

    /**
     * Called when a vehicle exits (expiration or destruction) to enforce mandatory post-exit cooldown
     * so players NEVER experience back-to-back consecutive vehicle encounters.
     */
    onVehicleEnded(distancePx) {
        const cfg = VEHICLE_SPAWN_CONFIG;
        this.lastVehicleEventPx = distancePx;
        const minAllowed = distancePx + cfg.postExitExclusionPx;
        if (this.nextSpawnDistance < minAllowed) {
            this.nextSpawnDistance = minAllowed;
        }
    }

    /**
     * Deterministically selects strictly from ENABLED vehicles (Profit Bird, Mr. Cuddles),
     * honoring spawnWeight and preventing immediate back-to-back repeats when >= 2 are enabled.
     */
    selectNextVehicleId() {
        const pool = ENABLED_VEHICLE_ORDER;
        const count = pool.length;
        if (count === 0) return null;
        if (count === 1) {
            this.lastVehicleIndex = 0;
            return pool[0];
        }

        let total = 0;
        for (let i = 0; i < count; i++) {
            if (i === this.lastVehicleIndex) continue;
            const d = VEHICLE_DEFS[pool[i]];
            total += (d && d.spawnWeight > 0) ? d.spawnWeight : 50;
        }
        let roll = this.prng.next() * total;
        let chosen = (this.lastVehicleIndex + 1) % count;
        for (let i = 0; i < count; i++) {
            if (i === this.lastVehicleIndex) continue;
            const d = VEHICLE_DEFS[pool[i]];
            roll -= (d && d.spawnWeight > 0) ? d.spawnWeight : 50;
            if (roll <= 0) {
                chosen = i;
                break;
            }
        }
        this.lastVehicleIndex = chosen;
        return pool[chosen];
    }

    update(distancePx, entities, isInsideVehicle = false, { lastPowerUpSpawnPx = -99999 } = {}) {
        if (distancePx < this.nextSpawnDistance) return null;

        const cfg = VEHICLE_SPAWN_CONFIG;
        const existing = entities.vehiclePickups || [];
        if (isInsideVehicle ||
            existing.some(v => v.active) ||
            (distancePx - lastPowerUpSpawnPx) < cfg.minPowerUpSeparationPx) {
            this.nextSpawnDistance = distancePx + cfg.deferStepPx;
            this.deferredCount++;
            return null;
        }

        const spawnX = CONSTANTS.VIEW_WIDTH + cfg.spawnOffsetX;
        const r = cfg.pickupRadius;
        const safetyMargin = cfg.safetyMargin;

        const baseY = 145.0 + this.prng.next() * 210.0;
        const candidates = [baseY, 250.0, 165.0, 335.0, 205.0, 295.0];

        const safeY = SpawnValidator.findSafeAltitude(candidates, (cy) =>
            SpawnValidator.isValidVehicleSpawnPosition(spawnX, cy, r, entities, safetyMargin, cfg.entryClearanceX)
        );

        if (safeY !== null) {
            const pickup = new VehiclePickup(spawnX, safeY);
            existing.push(pickup);
            this.spawnedCount++;
            this.lastVehicleEventPx = distancePx;
            const diffMul = (cfg.difficultyGapMul && cfg.difficultyGapMul[this.difficulty]) || 1.0;
            this.nextSpawnDistance = distancePx + (cfg.minGapPx + this.prng.next() * cfg.gapRangePx) * diffMul;
            return pickup;
        }

        // All bounded candidates blocked: defer cleanly (never force an unsafe vehicle crate!)
        this.nextSpawnDistance = distancePx + cfg.deferStepPx;
        this.deferredCount++;
        return null;
    }
}
