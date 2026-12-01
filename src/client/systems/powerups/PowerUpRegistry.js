import {
    PowerUpId,
    POWERUP_ORDER,
    POWERUP_DEFS,
    getPowerUpDef
} from '../../../shared/GameplayDefinitions.js';

// Data-driven Power-up Registry (extensible without modifying simulation core)
const _customPowerUps = new Map();

export class PowerUpRegistry {
    static getAllIds() {
        return POWERUP_ORDER.concat(Array.from(_customPowerUps.keys()));
    }

    static get(id) {
        return getPowerUpDef(id) || _customPowerUps.get(id) || null;
    }

    static has(id) {
        return Boolean(this.get(id));
    }

    static register(def) {
        if (!def || !def.id || POWERUP_DEFS[def.id]) return false;
        _customPowerUps.set(def.id, Object.freeze({ ...def }));
        return true;
    }

    static list() {
        return this.getAllIds().map(id => this.get(id));
    }
}

export { PowerUpId, POWERUP_ORDER, POWERUP_DEFS };

