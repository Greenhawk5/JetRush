import { CONSTANTS } from '../config/constants.js';
import { Collision } from '../engine/Collision.js';
import { ZapperType } from '../entities/Zapper.js';

/**
 * Jet Rush v2.2.0 — Centralized Deterministic Spawn Validation Engine.
 *
 * Single source of truth for geometric clearance across ALL gameplay entities:
 *   - Coins & Coin Formations
 *   - Power-up Pickups
 *   - Vehicle Crates & Vehicle Entry Corridors
 *   - Zappers (Static Horizontal/Vertical/Diagonal + Rotating Swept Disc)
 *   - Lasers (Full Corridor Horizontal Beam Band across all active phases)
 *   - Missiles (Warning/Locked Lane & Active Leftward Flight Trajectory)
 *
 * Guarantees:
 *   - Bidirectional mutual clearance (hazards check collectibles/pickups AND collectibles/pickups check hazards).
 *   - Bounded deterministic candidate evaluation (never loops unbounded; never forces an unsafe spawn).
 *   - Zero hot-path heap allocations; mirrored identically in src/shared/SimulationCore.js.
 */
export class SpawnValidator {
    /**
     * Exact capsule (fixed zapper) or full circular swept-disc (rotating zapper) clearance check.
     */
    static isCircleClearOfZapper(cx, cy, radius, zapper, safetyMargin = 42.0) {
        if (!zapper || !zapper.active) return true;

        if (zapper.type === ZapperType.ROTATING) {
            const nodeRadius = 12.0;
            const sweepRadius = (zapper.length * 0.5) + nodeRadius;
            return Collision.isCircleClearOfRotatingDisc(
                cx, cy, radius,
                zapper.x, zapper.y,
                sweepRadius,
                safetyMargin
            );
        }

        const { x1, y1, x2, y2 } = zapper.getEndpoints();
        return Collision.isCircleClearOfCapsule(
            cx, cy, radius,
            x1, y1, x2, y2,
            zapper.radius, // 8.0px core collision radius
            12.0,          // 12.0px electrode cap node radius
            safetyMargin
        );
    }

    /**
     * Corridor-wide horizontal beam clearance across all active lasers (CHARGING, FIRING, DISSIPATING).
     */
    static isClearOfLasers(cy, radius, lasers, safetyMargin = 42.0) {
        if (!lasers || lasers.length === 0) return true;
        for (let i = 0; i < lasers.length; i++) {
            const l = lasers[i];
            if (!l || !l.active) continue;
            const halfBeam = (l.beamHeight || 26.0) * 0.5;
            if (Math.abs(cy - l.y) < halfBeam + radius + safetyMargin) {
                return false;
            }
        }
        return true;
    }

    /**
     * Trajectory-aware missile clearance check.
     * Protects BOTH the incoming firing lane of WARNING/TRACKING/LOCKED missiles
     * AND the entire forward leftward path of FLYING missiles.
     */
    static isClearOfMissiles(cx, cy, radius, missiles, safetyMargin = 42.0) {
        if (!missiles || missiles.length === 0) return true;
        for (let i = 0; i < missiles.length; i++) {
            const m = missiles[i];
            if (!m || !m.active) continue;
            const mRad = m.radius || 14.0;
            const yLim = mRad + radius + safetyMargin;
            if (Math.abs(cy - m.y) >= yLim) continue;

            if (m.state === 'FLYING') {
                // Protect entire forward path (left of missile) plus immediate wake behind it
                if (cx <= m.x + 120.0 && cx >= -60.0) {
                    return false;
                }
            } else {
                // WARNING / TRACKING / LOCKED will launch from right edge across the full corridor
                if (cx >= CONSTANTS.PLAYER_X - 40.0) {
                    return false;
                }
            }
        }
        return true;
    }

    /**
     * Separation check between a candidate pickup/collectible and active coins, power-ups, or vehicles.
     */
    static isClearOfPickups(cx, cy, radius, entities, options = null) {
        if (!entities) return true;
        const checkCoins = options ? options.checkCoins !== false : true;
        const checkPowerUps = options ? options.checkPowerUps !== false : true;
        const checkVehicles = options ? options.checkVehicles !== false : true;
        const coinMargin = (options && options.coinMargin !== undefined) ? options.coinMargin : 26.0;
        const powerUpMargin = (options && options.powerUpMargin !== undefined) ? options.powerUpMargin : 48.0;
        const vehicleMargin = (options && options.vehicleMargin !== undefined) ? options.vehicleMargin : 54.0;

        if (checkCoins && entities.coins && entities.coins.length > 0) {
            const coins = entities.coins;
            for (let i = 0; i < coins.length; i++) {
                const c = coins[i];
                if (!c || !c.active) continue;
                const dx = cx - c.x;
                const dy = cy - c.y;
                const lim = radius + (c.radius || 10.0) + coinMargin;
                if (dx * dx + dy * dy < lim * lim) return false;
            }
        }

        if (checkPowerUps && entities.powerUpPickups && entities.powerUpPickups.length > 0) {
            const pps = entities.powerUpPickups;
            for (let i = 0; i < pps.length; i++) {
                const pp = pps[i];
                if (!pp || !pp.active) continue;
                const dx = cx - pp.x;
                const dy = cy - pp.y;
                const lim = radius + (pp.radius || 19.0) + powerUpMargin;
                if (dx * dx + dy * dy < lim * lim) return false;
            }
        }

        if (checkVehicles && entities.vehiclePickups && entities.vehiclePickups.length > 0) {
            const vps = entities.vehiclePickups;
            for (let i = 0; i < vps.length; i++) {
                const vp = vps[i];
                if (!vp || !vp.active) continue;
                const dx = cx - vp.x;
                const dy = cy - vp.y;
                const lim = radius + (vp.radius || 22.0) + vehicleMargin;
                if (dx * dx + dy * dy < lim * lim) return false;
            }
        }

        return true;
    }

    /**
     * Validates a candidate collectible (coin or power-up) against bounds, all hazards,
     * and (optionally) active pickups so entities never overlap or trap the player.
     */
    static isValidCollectiblePosition(x, y, radius = 10.0, entities = null, safetyMargin = 42.0, pickupOpts = null) {
        const padBound = (pickupOpts && pickupOpts.corridorPad !== undefined) ? pickupOpts.corridorPad : 18.0;
        if (y - radius < CONSTANTS.CEILING_Y + padBound || y + radius > CONSTANTS.FLOOR_Y - padBound) {
            return false;
        }
        if (!entities) return true;

        const zappers = entities.zappers;
        if (zappers && zappers.length > 0) {
            for (let i = 0; i < zappers.length; i++) {
                if (!this.isCircleClearOfZapper(x, y, radius, zappers[i], safetyMargin)) {
                    return false;
                }
            }
        }

        if (!this.isClearOfLasers(y, radius, entities.lasers, safetyMargin)) {
            return false;
        }

        if (!this.isClearOfMissiles(x, y, radius, entities.missiles, safetyMargin)) {
            return false;
        }

        if (pickupOpts) {
            if (!this.isClearOfPickups(x, y, radius, entities, pickupOpts)) {
                return false;
            }
        } else {
            // Default collectible check always keeps coins clear of active power-ups & vehicle crates
            if (!this.isClearOfPickups(x, y, radius, entities, {
                checkCoins: false,
                checkPowerUps: true,
                checkVehicles: true,
                powerUpMargin: 28.0,
                vehicleMargin: 32.0
            })) {
                return false;
            }
        }

        return true;
    }

    /**
     * Strict validation for Vehicle Crate spawns: validates BOTH the pickup orb AND
     * a wider horizontal/vertical safe entry corridor so boarding never traps the player.
     */
    static isValidVehicleSpawnPosition(x, y, radius = 22.0, entities = null, safetyMargin = 58.0, entryClearanceX = 110.0) {
        if (y - radius < CONSTANTS.CEILING_Y + 34.0 || y + radius > CONSTANTS.FLOOR_Y - 34.0) {
            return false;
        }
        if (!entities) return true;

        // Validate pickup center + left/right entry approach envelope against all zappers
        const zappers = entities.zappers;
        if (zappers && zappers.length > 0) {
            const halfStep = entryClearanceX * 0.55;
            for (let i = 0; i < zappers.length; i++) {
                const z = zappers[i];
                if (!this.isCircleClearOfZapper(x, y, radius, z, safetyMargin)) return false;
                if (!this.isCircleClearOfZapper(x - halfStep, y, radius + 8.0, z, safetyMargin * 0.7)) return false;
                if (!this.isCircleClearOfZapper(x + halfStep, y, radius + 8.0, z, safetyMargin * 0.7)) return false;
            }
        }

        if (!this.isClearOfLasers(y, radius + 12.0, entities.lasers, safetyMargin)) {
            return false;
        }

        if (!this.isClearOfMissiles(x, y, radius + 10.0, entities.missiles, safetyMargin)) {
            return false;
        }

        return this.isClearOfPickups(x, y, radius, entities, {
            checkCoins: true,
            checkPowerUps: true,
            checkVehicles: true,
            coinMargin: 32.0,
            powerUpMargin: safetyMargin,
            vehicleMargin: safetyMargin
        });
    }

    /**
     * Reverse hazard check for Zappers: ensures a proposed Zapper clears ALL active coins,
     * power-up pickups, and vehicle crates (bidirectional clearance!).
     */
    static isZapperClearOfWorld(zapper, entities, safetyMargin = 42.0) {
        if (!zapper || !entities) return true;

        const coins = entities.coins;
        if (coins && coins.length > 0) {
            for (let i = 0; i < coins.length; i++) {
                const c = coins[i];
                if (!c || !c.active) continue;
                if (!this.isCircleClearOfZapper(c.x, c.y, c.radius || 10.0, zapper, safetyMargin)) {
                    return false;
                }
            }
        }

        const pps = entities.powerUpPickups;
        if (pps && pps.length > 0) {
            const puMargin = safetyMargin + 10.0;
            for (let i = 0; i < pps.length; i++) {
                const pp = pps[i];
                if (!pp || !pp.active) continue;
                if (!this.isCircleClearOfZapper(pp.x, pp.y, pp.radius || 19.0, zapper, puMargin)) {
                    return false;
                }
            }
        }

        const vps = entities.vehiclePickups;
        if (vps && vps.length > 0) {
            const vMargin = safetyMargin + 16.0;
            for (let i = 0; i < vps.length; i++) {
                const vp = vps[i];
                if (!vp || !vp.active) continue;
                if (!this.isCircleClearOfZapper(vp.x, vp.y, vp.radius || 22.0, zapper, vMargin)) {
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * Reverse hazard check for Lasers: ensures a proposed horizontal laser altitude does NOT
     * cut directly through any active power-up pickup, vehicle crate, or onscreen coin cluster.
     */
    static isLaserAltitudeSafe(laserY, beamHeight = 26.0, entities = null, safetyMargin = 48.0) {
        if (!entities) return true;
        const halfBeam = beamHeight * 0.5;

        const pps = entities.powerUpPickups;
        if (pps && pps.length > 0) {
            for (let i = 0; i < pps.length; i++) {
                const pp = pps[i];
                if (!pp || !pp.active || pp.x < -20.0) continue;
                if (Math.abs(pp.y - laserY) < halfBeam + (pp.radius || 19.0) + safetyMargin) {
                    return false;
                }
            }
        }

        const vps = entities.vehiclePickups;
        if (vps && vps.length > 0) {
            for (let i = 0; i < vps.length; i++) {
                const vp = vps[i];
                if (!vp || !vp.active || vp.x < -20.0) continue;
                if (Math.abs(vp.y - laserY) < halfBeam + (vp.radius || 22.0) + safetyMargin + 8.0) {
                    return false;
                }
            }
        }

        const coins = entities.coins;
        if (coins && coins.length > 0) {
            for (let i = 0; i < coins.length; i++) {
                const c = coins[i];
                if (!c || !c.active) continue;
                // Protect active onscreen & near-entering coins from sudden laser beam overlap
                if (c.x < CONSTANTS.PLAYER_X - 20.0 || c.x > CONSTANTS.VIEW_WIDTH + 160.0) continue;
                if (Math.abs(c.y - laserY) < halfBeam + (c.radius || 10.0) + 34.0) {
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * Reverse hazard check for newly spawned Missile warning lanes:
     * keeps initial warning altitude clear of onscreen power-ups and vehicle crates.
     */
    static isMissileTargetSafe(targetY, entities = null, safetyMargin = 44.0) {
        if (!entities) return true;
        const mRad = 14.0;

        const pps = entities.powerUpPickups;
        if (pps && pps.length > 0) {
            for (let i = 0; i < pps.length; i++) {
                const pp = pps[i];
                if (!pp || !pp.active || pp.x < CONSTANTS.PLAYER_X - 20.0) continue;
                if (Math.abs(pp.y - targetY) < mRad + (pp.radius || 19.0) + safetyMargin) {
                    return false;
                }
            }
        }

        const vps = entities.vehiclePickups;
        if (vps && vps.length > 0) {
            for (let i = 0; i < vps.length; i++) {
                const vp = vps[i];
                if (!vp || !vp.active || vp.x < CONSTANTS.PLAYER_X - 20.0) continue;
                if (Math.abs(vp.y - targetY) < mRad + (vp.radius || 22.0) + safetyMargin + 6.0) {
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * Bounded deterministic candidate evaluation helper (max 6 attempts, never forces unsafe spawn).
     */
    static findSafeAltitude(candidates, predicateFn) {
        const limit = Math.min(candidates.length, 6);
        for (let i = 0; i < limit; i++) {
            const cy = candidates[i];
            if (predicateFn(cy)) return cy;
        }
        return null;
    }
}
