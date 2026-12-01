import { Scientist, ScientistState } from '../entities/Scientist.js';
import { PRNG } from '../engine/PRNG.js';
import { CONSTANTS } from '../config/constants.js';

const HAIR_PALETTE = ['#3b2a1e', '#6f4e37', '#9aa3ad', '#b85328', '#222630'];
const COAT_PALETTE = ['#eef3f8', '#e5eef0', '#dfe7ef'];

// Authoritative World-Space Ground Scientist NPC Spawner & AI Coordinator (Stage 3)
export class ScientistManager {
    constructor() {
        this.scientists = [];
        this.prng = new PRNG(24681357);
        this.nextSpawnDistancePx = 220;
        this.maxConcurrent = 6;
        this.totalSpawned = 0;
        this.totalDefeated = 0;
        this.totalAlerted = 0;
    }

    reset(seed = 123456) {
        this.scientists = [];
        this.prng.setSeed(typeof seed === 'string' ? `${seed}_sci` : (seed + 4219));
        this.nextSpawnDistancePx = 180 + this.prng.range(0, 140);
        this.totalSpawned = 0;
        this.totalDefeated = 0;
        this.totalAlerted = 0;
    }

    _createVariedScientist(spawnX, distanceMeters) {
        const variant = this.prng.rangeInt(0, HAIR_PALETTE.length - 1);
        const hairColor = HAIR_PALETTE[variant];
        const coatColor = COAT_PALETTE[this.prng.rangeInt(0, COAT_PALETTE.length - 1)];
        const isBald = this.prng.boolean(0.22);
        const scale = this.prng.range(0.94, 1.06);

        // Grounded in WorkerInfo.xml probabilities: flee rises after 1000m, occasional trip or cower
        const fleeChance = distanceMeters >= 1000 ? 0.75 : 0.62;
        const preferCower = !this.prng.boolean(fleeChance) && this.prng.boolean(0.35);
        const willTrip = this.prng.boolean(0.28);

        return new Scientist(spawnX, {
            variant,
            hairColor,
            coatColor,
            isBald,
            scale,
            hasClipboard: this.prng.boolean(0.68),
            walkDir: this.prng.boolean(0.6) ? -1 : 1,
            walkSpeed: this.prng.range(32, 74),
            runSpeed: this.prng.range(155, 255),
            fleeDir: this.prng.boolean(0.58) ? 1 : -1,
            animPhase: this.prng.range(0, Math.PI * 2),
            preferCower,
            willTrip
        });
    }

    update(dt, distancePx, distanceMeters, worldScrollSpeed, player, isThrusting, entities, projectileManager, particleSystem, audioManager) {
        // 1. Deterministic Spawning Cadence (respecting screen density cap)
        if (distancePx >= this.nextSpawnDistancePx && this.scientists.length < this.maxConcurrent) {
            const count = this.prng.boolean(0.28) ? 2 : 1;
            for (let k = 0; k < count && this.scientists.length < this.maxConcurrent; k++) {
                const offsetX = k * this.prng.range(42, 85);
                const sci = this._createVariedScientist(CONSTANTS.VIEW_WIDTH + 35 + offsetX, distanceMeters);
                this.scientists.push(sci);
                this.totalSpawned++;
            }
            // Spawn gap 240..540 px (~20-45m between lab floor personnel clusters)
            this.nextSpawnDistancePx = distancePx + this.prng.range(240, 540);
        }

        const activeProjectiles = projectileManager ? projectileManager.getActiveProjectiles() : [];
        const hasMissileWarning = !!(entities && entities.missiles && entities.missiles.some(m => m.active));
        const hasLaser = !!(entities && entities.lasers && entities.lasers.some(l => l.active));
        const zappers = entities && entities.zappers ? entities.zappers : [];

        // 2. Update Scientists, Proximity Threats & Projectile Collisions
        for (let i = 0; i < this.scientists.length; i++) {
            const s = this.scientists[i];
            if (!s.active) continue;

            if (s.isAlive()) {
                // Check proximity threat with hysteresis (enter < 280px, exit > 430px handled inside Scientist)
                let threatNearby = false;
                let threatX = player.x;
                let missileAlert = false;

                const playerDx = Math.abs(s.x - player.x);
                if (isThrusting && playerDx < 275) {
                    threatNearby = true;
                }
                if (hasLaser && s.x > 120 && s.x < CONSTANTS.VIEW_WIDTH - 40) {
                    threatNearby = true;
                }
                if (hasMissileWarning && playerDx < 360) {
                    threatNearby = true;
                    missileAlert = true;
                }

                // Bullet stream proximity trigger
                if (!threatNearby && activeProjectiles.length > 0) {
                    for (let pIdx = 0; pIdx < activeProjectiles.length; pIdx++) {
                        const proj = activeProjectiles[pIdx];
                        if (Math.abs(proj.x - s.x) < 110 && proj.y > 260) {
                            threatNearby = true;
                            threatX = proj.x;
                            break;
                        }
                    }
                }

                // Avoid patrolling directly into low active Zappers
                for (let zIdx = 0; zIdx < zappers.length; zIdx++) {
                    const z = zappers[zIdx];
                    if (z.y > 395 && Math.abs(z.x - s.x) < 95) {
                        threatNearby = true;
                        threatX = z.x;
                        if (s.state === ScientistState.WALK) {
                            s.walkDir = s.x < z.x ? -1 : 1;
                        }
                        break;
                    }
                }

                if (threatNearby) {
                    if (s.triggerAlert(threatX, missileAlert, audioManager)) {
                        this.totalAlerted++;
                    }
                }

                // Machine-Gun Projectile Single-Hit Collision Check
                for (let pIdx = 0; pIdx < activeProjectiles.length; pIdx++) {
                    const proj = activeProjectiles[pIdx];
                    if (!proj.active) continue;
                    if (s.checkProjectileHit(proj)) {
                        proj.active = false;
                        const knockDir = (proj.vx - worldScrollSpeed * 0.35) >= 0 ? 1 : -1;
                        if (s.onProjectileHit(proj, knockDir, audioManager, particleSystem)) {
                            this.totalDefeated++;
                        }
                        break;
                    }
                }
            }

            s.update(dt, worldScrollSpeed, audioManager, particleSystem);
        }

        // Clean inactive entries
        this.scientists = this.scientists.filter(s => s.active);
    }

    render(ctx, npcPackId = null) {
        for (let i = 0; i < this.scientists.length; i++) {
            this.scientists[i].render(ctx, npcPackId);
        }
    }
}

