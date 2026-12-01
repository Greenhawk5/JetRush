import { CONSTANTS } from '../../config/constants.js';
import {
    PowerUpId,
    POWERUP_ORDER,
    POWERUP_DEFS
} from '../../../shared/GameplayDefinitions.js';
import { PowerUpRegistry } from './PowerUpRegistry.js';
import { PowerUpSpawner } from './PowerUpSpawner.js';
import { PowerUpBehaviors } from './PowerUpBehaviors.js';

/**
 * Modular registry for independent simultaneous active power-ups (Phase 10).
 *
 * Stacking rules:
 *   - Different power-up types run concurrently with completely independent tick timers.
 *   - Re-collecting the SAME power-up type refreshes its duration timer (NEVER stacks 4x coin rush,
 *     NEVER grants 2-hit shield, NEVER compounds Time Dilation).
 *   - Removing/expiring one effect never disturbs any other active effect.
 */
export class ActiveEffectsRegistry {
    constructor() {
        this._effects = new Map();
        this._orderSeq = 0;
    }

    clear() {
        const ids = Array.from(this._effects.keys());
        this._effects.clear();
        return ids;
    }

    has(typeId) {
        const entry = this._effects.get(typeId);
        return Boolean(entry && entry.ticksRemaining > 0);
    }

    get(typeId) {
        const entry = this._effects.get(typeId);
        return (entry && entry.ticksRemaining > 0) ? entry : null;
    }

    getCount() {
        return this._effects.size;
    }

    isEmpty() {
        return this._effects.size === 0;
    }

    /**
     * Activate or refresh a power-up effect. Returns { refreshed, entry }.
     */
    activate(def) {
        const existing = this._effects.get(def.id);
        if (existing) {
            existing.ticksRemaining = def.durationTicks;
            existing.maxDurationTicks = def.durationTicks;
            return { refreshed: true, entry: existing };
        }
        const entry = {
            id: def.id,
            def,
            ticksRemaining: def.durationTicks,
            maxDurationTicks: def.durationTicks,
            order: ++this._orderSeq
        };
        this._effects.set(def.id, entry);
        return { refreshed: false, entry };
    }

    remove(typeId) {
        return this._effects.delete(typeId);
    }

    /**
     * Decrement all active timers by 1 tick in deterministic POWERUP_ORDER.
     * Returns an array of expired typeIds (empty array if none expired).
     */
    tickAll() {
        const expired = [];
        for (let i = 0; i < POWERUP_ORDER.length; i++) {
            const id = POWERUP_ORDER[i];
            const entry = this._effects.get(id);
            if (!entry) continue;
            entry.ticksRemaining--;
            if (entry.ticksRemaining <= 0) {
                this._effects.delete(id);
                expired.push(id);
            }
        }
        return expired;
    }

    /**
     * Returns active effects in deterministic canonical order (POWERUP_ORDER) with HUD metrics.
     */
    getOrderedList() {
        const out = [];
        for (let i = 0; i < POWERUP_ORDER.length; i++) {
            const id = POWERUP_ORDER[i];
            const entry = this._effects.get(id);
            if (!entry || entry.ticksRemaining <= 0) continue;
            const ratio = entry.maxDurationTicks > 0
                ? Math.max(0, Math.min(1, entry.ticksRemaining / entry.maxDurationTicks))
                : 0;
            out.push({
                id: entry.id,
                def: entry.def,
                ticksRemaining: entry.ticksRemaining,
                maxDurationTicks: entry.maxDurationTicks,
                ratio,
                seconds: entry.ticksRemaining * CONSTANTS.FIXED_DELTA
            });
        }
        return out;
    }

    /**
     * Most recently activated active effect (backward compatibility for single-effect helpers).
     */
    getPrimary() {
        let best = null;
        for (const entry of this._effects.values()) {
            if (entry.ticksRemaining <= 0) continue;
            if (!best || entry.order > best.order) best = entry;
        }
        return best;
    }
}

export class PowerUpManager {
    constructor(audioManager = null, particleSystem = null) {
        this.audioManager = audioManager;
        this.particleSystem = particleSystem;
        this.spawner = new PowerUpSpawner(12345, 'pilot');
        this.activeEffects = new ActiveEffectsRegistry();
        this.reset(12345, 'pilot');
    }

    reset(seed = 12345, difficulty = 'pilot') {
        this.spawner.reset(seed, difficulty);
        this.activeEffects.clear();
        this.shieldGraceTicks = 0;
        this.animTime = 0;
        this.activationFlashTimer = 0;
        this.shatterFlashTimer = 0;
        this.stats = {
            collected: 0,
            shieldAbsorbs: 0,
            maxSimultaneous: 0,
            byType: {}
        };
    }

    // Backward-compatible accessors reflecting the primary active effect
    get activeId() {
        const p = this.activeEffects.getPrimary();
        return p ? p.id : null;
    }

    get ticksRemaining() {
        const p = this.activeEffects.getPrimary();
        return p ? p.ticksRemaining : 0;
    }

    get maxDurationTicks() {
        const p = this.activeEffects.getPrimary();
        return p ? p.maxDurationTicks : 0;
    }

    isActive(typeId = null) {
        if (typeId) return this.activeEffects.has(typeId);
        return !this.activeEffects.isEmpty();
    }

    getActiveCount() {
        return this.activeEffects.getCount();
    }

    getActiveList() {
        return this.activeEffects.getOrderedList();
    }

    getActiveIds() {
        return this.activeEffects.getOrderedList().map(e => e.id);
    }

    getActiveDefinition(typeId = null) {
        if (typeId) {
            const e = this.activeEffects.get(typeId);
            return e ? e.def : null;
        }
        const p = this.activeEffects.getPrimary();
        return p ? p.def : null;
    }

    getRemainingRatio(typeId = null) {
        const entry = typeId ? this.activeEffects.get(typeId) : this.activeEffects.getPrimary();
        if (!entry || entry.maxDurationTicks <= 0) return 0;
        return Math.max(0, Math.min(1, entry.ticksRemaining / entry.maxDurationTicks));
    }

    getRemainingSeconds(typeId = null) {
        const entry = typeId ? this.activeEffects.get(typeId) : this.activeEffects.getPrimary();
        return entry ? entry.ticksRemaining * CONSTANTS.FIXED_DELTA : 0;
    }

    getRemainingTicks(typeId) {
        const entry = this.activeEffects.get(typeId);
        return entry ? entry.ticksRemaining : 0;
    }

    getWorldTimeScale() {
        if (this.isActive(PowerUpId.TIME_DILATION)) {
            return POWERUP_DEFS[PowerUpId.TIME_DILATION].worldTimeScale;
        }
        return 1.0;
    }

    getCoinMultiplier() {
        if (this.isActive(PowerUpId.COIN_RUSH)) {
            return POWERUP_DEFS[PowerUpId.COIN_RUSH].coinMultiplier;
        }
        return 1;
    }

    hasShieldGrace() {
        return this.shieldGraceTicks > 0;
    }

    /**
     * Activate a power-up concurrently alongside any other active power-ups.
     * Same-type re-collection refreshes duration cleanly without stacking multipliers or shield hits.
     */
    activate(typeId, { isPlaying = true, originX = null, originY = null } = {}) {
        if (!isPlaying) return false;
        const def = PowerUpRegistry.get(typeId);
        if (!def) return false;

        this.activeEffects.activate(def);
        this.activationFlashTimer = 0.25;
        this.stats.collected++;
        this.stats.byType[def.id] = (this.stats.byType[def.id] || 0) + 1;
        const concurrent = this.activeEffects.getCount();
        if (concurrent > this.stats.maxSimultaneous) {
            this.stats.maxSimultaneous = concurrent;
        }

        if (this.particleSystem && originX !== null && originY !== null) {
            this._spawnBurst(originX, originY, def.color, def.accent, 14);
        }
        if (this.audioManager) {
            if (def.id === PowerUpId.ENERGY_SHIELD && this.audioManager.playShieldActivate) {
                this.audioManager.playShieldActivate();
            } else if (this.audioManager.playPowerUpActivate) {
                this.audioManager.playPowerUpActivate(def.id);
            } else if (this.audioManager.playCoinPickup) {
                this.audioManager.playCoinPickup(10);
            }
        }
        return true;
    }

    /**
     * Energy Shield single-hit absorption.
     * Consumes ONLY Energy Shield while leaving all other concurrent active power-ups running!
     */
    tryAbsorbFatalHit(playerBox) {
        if (this.shieldGraceTicks > 0) return true;
        if (!this.isActive(PowerUpId.ENERGY_SHIELD)) return false;

        const def = POWERUP_DEFS[PowerUpId.ENERGY_SHIELD];
        this.activeEffects.remove(PowerUpId.ENERGY_SHIELD);
        this.shieldGraceTicks = def.postShatterGraceTicks;
        this.shatterFlashTimer = 0.28;
        this.stats.shieldAbsorbs++;

        if (this.particleSystem && playerBox) {
            const cx = playerBox.x + playerBox.width * 0.5;
            const cy = playerBox.y + playerBox.height * 0.5;
            this._spawnBurst(cx, cy, '#38bdf8', '#ffffff', 22);
        }
        if (this.audioManager && this.audioManager.playShieldHit) {
            this.audioManager.playShieldHit();
        }
        return true;
    }

    clearActive(silent = true) {
        const cleared = this.activeEffects.clear();
        if (!silent && this.audioManager && this.audioManager.playPowerUpExpire) {
            for (let i = 0; i < cleared.length; i++) {
                this.audioManager.playPowerUpExpire(cleared[i]);
            }
        }
    }

    /**
     * Fixed-step 60Hz independent timer countdown, spawner update, and pickup collection.
     */
    stepTick(dt, stepDx, distancePx, entities, activeBox, {
        isPlaying = true,
        isInsideVehicle = false,
        lastVehicleEventPx = -99999,
        distanceMeters = null
    } = {}) {
        if (!isPlaying) return;
        this.animTime += dt;
        if (this.activationFlashTimer > 0) this.activationFlashTimer = Math.max(0, this.activationFlashTimer - dt);
        if (this.shatterFlashTimer > 0) this.shatterFlashTimer = Math.max(0, this.shatterFlashTimer - dt);

        if (this.shieldGraceTicks > 0) {
            this.shieldGraceTicks--;
        }

        const expired = this.activeEffects.tickAll();
        if (expired.length > 0 && this.audioManager && this.audioManager.playPowerUpExpire) {
            for (let i = 0; i < expired.length; i++) {
                this.audioManager.playPowerUpExpire(expired[i]);
            }
        }

        // Deterministic rebalanced spawn check
        this.spawner.update(distancePx, entities, isInsideVehicle, { lastVehicleEventPx, distanceMeters });

        // Update pickups & check collection (blocked while inside a vehicle)
        const pickups = entities.powerUpPickups || [];
        for (let i = pickups.length - 1; i >= 0; i--) {
            const p = pickups[i];
            p.update(dt, stepDx);
            if (!p.active) {
                pickups.splice(i, 1);
                continue;
            }
            if (!isInsideVehicle && activeBox && p.checkCollision(activeBox)) {
                p.active = false;
                pickups.splice(i, 1);
                this.activate(p.typeId, { isPlaying: true, originX: p.x, originY: p.y });
            }
        }
    }

    applyCoinEffects(coins, activeBox, dt) {
        if (this.isActive(PowerUpId.COIN_MAGNET) && activeBox) {
            PowerUpBehaviors[PowerUpId.COIN_MAGNET].applyToCoins(coins, activeBox, dt, this.particleSystem, this.animTime);
        }
    }

    renderWorldOverlay(ctx) {
        if (this.isActive(PowerUpId.TIME_DILATION)) {
            PowerUpBehaviors[PowerUpId.TIME_DILATION].renderWorldOverlay(
                ctx,
                this.animTime,
                this.getRemainingRatio(PowerUpId.TIME_DILATION)
            );
        }
        if (this.shatterFlashTimer > 0) {
            ctx.save();
            ctx.fillStyle = `rgba(125, 211, 252, ${(this.shatterFlashTimer * 0.9).toFixed(3)})`;
            ctx.fillRect(0, 0, CONSTANTS.VIEW_WIDTH, CONSTANTS.VIEW_HEIGHT);
            ctx.restore();
        }
    }

    /**
     * Renders crisp layered energy auras for ALL simultaneous active power-ups.
     * Ordered back-to-front so Shield, Magnet, Coin Rush, and Time Dilation stay legible together.
     */
    renderActiveAura(ctx, activeBox) {
        if (!activeBox || this.activeEffects.isEmpty()) return;
        const drawOrder = [
            PowerUpId.TIME_DILATION,
            PowerUpId.COIN_MAGNET,
            PowerUpId.COIN_RUSH,
            PowerUpId.ENERGY_SHIELD
        ];
        const activeCount = this.activeEffects.getCount();
        for (let i = 0; i < drawOrder.length; i++) {
            const id = drawOrder[i];
            const entry = this.activeEffects.get(id);
            if (!entry) continue;
            const beh = PowerUpBehaviors[id];
            if (beh && beh.renderAura) {
                const ratio = entry.maxDurationTicks > 0 ? (entry.ticksRemaining / entry.maxDurationTicks) : 0;
                beh.renderAura(ctx, activeBox, this.animTime, ratio, activeCount);
            }
        }
    }

    _spawnBurst(x, y, colA, colB, count) {
        if (!this.particleSystem || !this.particleSystem.spawn) return;
        for (let i = 0; i < count; i++) {
            const ang = (Math.PI * 2 * i) / count;
            const spd = 70 + (i % 4) * 48;
            this.particleSystem.spawn(
                x, y,
                Math.cos(ang) * spd, Math.sin(ang) * spd,
                0.34,
                3.2,
                i % 2 === 0 ? colA : colB,
                40,
                i % 3 === 0 ? 'ring' : 'spark'
            );
        }
    }
}
