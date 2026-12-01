import { Collision } from '../../engine/Collision.js';
import {
    VehicleId,
    VEHICLE_DEFS,
    VEHICLE_LIFECYCLE_TICKS
} from '../../../shared/GameplayDefinitions.js';

export class VehicleCollision {
    static getSamDeflectionBox(vehicle) {
        if (!vehicle || vehicle.id !== VehicleId.SAM) return null;
        const def = VEHICLE_DEFS[VehicleId.SAM];
        if (vehicle.armRaised < def.armBlockThreshold) return null;
        return {
            x: vehicle.x + def.armBoxOffsetX,
            y: vehicle.y + def.armBoxOffsetY,
            width: def.armBoxWidth,
            height: def.armBoxHeight
        };
    }

    /**
     * Authoritative check for S.A.M. raised armored arm blocking incoming FLYING missiles.
     */
    static checkSamMissileDeflection(vehicle, missile) {
        if (!missile || !missile.active || missile.state !== 'FLYING') return false;
        const armBox = this.getSamDeflectionBox(vehicle);
        if (!armBox) return false;
        return Collision.circleVsAABB(
            missile.x, missile.y, missile.radius || 14.0,
            armBox.x, armBox.y, armBox.width, armBox.height
        );
    }

    /**
     * Fair entry transition: gently clears immediate overlapping hazards within ENTRY_HAZARD_CLEAR_PX
     * around the player when transforming into a vehicle (mirrored identically in SimulationCore.js).
     */
    static clearNearbyHazardsOnEntry(playerX, entities) {
        this._clearHazardsRadius(playerX, entities, VEHICLE_LIFECYCLE_TICKS.ENTRY_HAZARD_CLEAR_PX);
    }

    /**
     * Fair exit transition: clears immediate hazards within EXIT_HAZARD_CLEAR_PX around the player
     * when exiting/expiring a vehicle so the pilot never drops directly into an unavoidable hazard.
     */
    static clearNearbyHazardsOnExit(playerX, entities) {
        this._clearHazardsRadius(playerX, entities, VEHICLE_LIFECYCLE_TICKS.EXIT_HAZARD_CLEAR_PX);
    }

    static _clearHazardsRadius(playerX, entities, clearPx) {
        if (!entities) return;
        if (entities.zappers) {
            for (let i = entities.zappers.length - 1; i >= 0; i--) {
                const z = entities.zappers[i];
                if (Math.abs(z.x - playerX) <= clearPx) {
                    z.active = false;
                    entities.zappers.splice(i, 1);
                }
            }
        }
        if (entities.missiles) {
            for (let i = entities.missiles.length - 1; i >= 0; i--) {
                const m = entities.missiles[i];
                if (m.state === 'FLYING' && Math.abs(m.x - playerX) <= clearPx + 80) {
                    m.active = false;
                    entities.missiles.splice(i, 1);
                }
            }
        }
    }
}
