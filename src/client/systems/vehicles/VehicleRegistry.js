import {
    VehicleId,
    VEHICLE_ORDER,
    VEHICLE_DEFS,
    getVehicleDef
} from '../../../shared/GameplayDefinitions.js';

const _customVehicles = new Map();
const _vehicleFactories = new Map();

export class VehicleRegistry {
    static getAllIds() {
        return VEHICLE_ORDER.concat(Array.from(_customVehicles.keys()));
    }

    static get(id) {
        return getVehicleDef(id) || _customVehicles.get(id) || null;
    }

    static has(id) {
        return Boolean(this.get(id));
    }

    static register(def, factoryFn = null) {
        if (!def || !def.id || VEHICLE_DEFS[def.id]) return false;
        _customVehicles.set(def.id, Object.freeze({ ...def }));
        if (typeof factoryFn === 'function') _vehicleFactories.set(def.id, factoryFn);
        return true;
    }

    static registerFactory(id, factoryFn) {
        if (id && typeof factoryFn === 'function') {
            _vehicleFactories.set(id, factoryFn);
        }
    }

    static createInstance(id, x, y) {
        const fn = _vehicleFactories.get(id);
        if (fn) return fn(x, y);
        return null;
    }

    static list() {
        return this.getAllIds().map(id => this.get(id));
    }
}

export { VehicleId, VEHICLE_ORDER, VEHICLE_DEFS };

