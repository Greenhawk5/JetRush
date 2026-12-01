import { CONSTANTS } from '../config/constants.js';
import { COIN_PATTERNS, STANDARD_COIN_PATTERNS, BRANDED_WORD_PATTERNS } from '../config/patterns.js';
import { Difficulty, getDifficultyConfig } from '../config/difficulty.js';
import { PRNG } from '../engine/PRNG.js';
import { SpawnValidator } from './SpawnValidator.js';
import { Zapper, ZapperType } from '../entities/Zapper.js';
import { Missile } from '../entities/Missile.js';
import { Laser } from '../entities/Laser.js';
import { Coin, CoinType } from '../entities/Coin.js';
import { Scientist } from '../entities/Scientist.js';

/**
 * Backward-compatible re-exports delegating to the centralized SpawnValidator.
 */
export function isCoinZapperClear(cx, cy, coinRadius, zapper, safetyMargin = 42.0) {
    return SpawnValidator.isCircleClearOfZapper(cx, cy, coinRadius, zapper, safetyMargin);
}

export function isZapperClearOfCoins(zapper, coins, safetyMargin = 42.0) {
    if (!coins || coins.length === 0) return true;
    return SpawnValidator.isZapperClearOfWorld(zapper, { coins }, safetyMargin);
}

export function isValidCollectiblePosition(x, y, radius = 10, entities = null, safetyMargin = 42.0) {
    return SpawnValidator.isValidCollectiblePosition(x, y, radius, entities, safetyMargin);
}

export const OBSTACLE_PRNG_SALT = 0x4F425354;
export const COIN_PRNG_SALT = 0x434F494E;
export const MISSILE_PRNG_SALT = 0x4D495353;
export const LASER_PRNG_SALT = 0x4C415352;

export class SpawnDirector {
    constructor(seed = 123456789, difficulty = Difficulty.PILOT) {
        this.obstaclePrng = new PRNG((seed ^ OBSTACLE_PRNG_SALT) >>> 0);
        this.coinPrng = new PRNG((seed ^ COIN_PRNG_SALT) >>> 0);
        this.missilePrng = new PRNG((seed ^ MISSILE_PRNG_SALT) >>> 0);
        this.laserPrng = new PRNG((seed ^ LASER_PRNG_SALT) >>> 0);
        this.prng = this.obstaclePrng; // Backward-compatible alias
        this.isValidCollectiblePosition = isValidCollectiblePosition;
        this.isCoinZapperClear = isCoinZapperClear;
        this.isZapperClearOfCoins = isZapperClearOfCoins;
        
        // Debug telemetry and diagnostics
        this.debugMarkers = [];
        this.debugMarkersEnabled = Boolean(CONSTANTS.DEBUG_GEOMETRY);
        this.formationsSpawnedCount = 0;
        this.formationRejectionsCount = 0;
        this.wordFormationsSpawnedCount = 0;
        this.lastWordFormationDistance = -9999;
        this.lastObstacleKind = -1;
        this.lastStdPatternIdx = -1;
        
        this.reset(seed, difficulty);
    }
    
    reset(seed = null, difficulty = Difficulty.PILOT) {
        if (seed !== null && seed !== undefined) {
            const s = (seed >>> 0) || 1;
            this.obstaclePrng.setSeed(((s ^ OBSTACLE_PRNG_SALT) >>> 0) || 1);
            this.coinPrng.setSeed(((s ^ COIN_PRNG_SALT) >>> 0) || 1);
            this.missilePrng.setSeed(((s ^ MISSILE_PRNG_SALT) >>> 0) || 1);
            this.laserPrng.setSeed(((s ^ LASER_PRNG_SALT) >>> 0) || 1);
        }
        this.difficulty = difficulty || Difficulty.PILOT;
        this.diffConfig = getDifficultyConfig(this.difficulty);
        
        // Seed-driven initial pacing jitter prevents identical run openings while preserving average balance
        this.nextSpawnDistance = 300 + this.obstaclePrng.next() * 140;
        this.nextCoinDistance = 80 + this.coinPrng.next() * 110;
        this.nextScientistDistance = 150;
        this.nextMissileTimer = this.diffConfig.missileDelayBase + (this.missilePrng.next() * 2.4 - 1.0);
        this.nextLaserTimer = 15.0 + this.laserPrng.next() * 6.0;
        this.cooldownBuffer = 0;
        this.patternIndex = 0;
        this.lastObstacleKind = -1;
        this.lastStdPatternIdx = -1;
        
        this.lastWordFormationDistance = -9999;
        this.formationsSpawnedCount = 0;
        this.formationRejectionsCount = 0;
        this.wordFormationsSpawnedCount = 0;
        this.debugMarkers = [];
    }
    
    recordDebugMarker(x, y, accepted, reason = '') {
        if (!this.debugMarkersEnabled && typeof window !== 'undefined' && !window.__JET_RUSH_DEBUG__) return;
        this.debugMarkers.push({
            x,
            y,
            accepted,
            reason,
            age: 0
        });
        if (this.debugMarkers.length > 60) {
            this.debugMarkers.shift();
        }
    }
    
    update(dt, distancePx, distanceMeters, worldScrollSpeed, entities) {
        // Age debug markers and scroll with world
        if (this.debugMarkers.length > 0) {
            for (let i = 0; i < this.debugMarkers.length; i++) {
                this.debugMarkers[i].x -= worldScrollSpeed * dt;
                this.debugMarkers[i].age += dt;
            }
            this.debugMarkers = this.debugMarkers.filter(m => m.x > -60 && m.age < 5.0);
        }
        
        // 1. Zapper & Obstacle Spawning (with Mutual Clearance against active coins)
        if (distancePx >= this.nextSpawnDistance && this.cooldownBuffer <= 0) {
            this.spawnObstacleGroup(distanceMeters, entities);
            
            // Interval scales down as distance increases according to difficulty config (+-12% jitter)
            const minGap = this.diffConfig.obstacleGapMin;
            const maxGap = this.diffConfig.obstacleGapMax;
            const progress = Math.min(1.0, distanceMeters / 3000);
            const baseGap = maxGap - progress * (maxGap - minGap);
            const gap = baseGap * (0.88 + this.obstaclePrng.next() * 0.24);
            this.nextSpawnDistance = distancePx + gap;
        }
        
        if (this.cooldownBuffer > 0) {
            this.cooldownBuffer -= worldScrollSpeed * dt;
        }
        
        // 2. Missile Spawner (Isolated missilePrng stream — validated clear of active power-up/vehicle pickups)
        if (distanceMeters >= this.diffConfig.missileStartDistance) {
            this.nextMissileTimer -= dt;
            if (this.nextMissileTimer <= 0) {
                const primaryY = 100 + this.missilePrng.next() * 320;
                const safeY = SpawnValidator.findSafeAltitude(
                    [primaryY, 130, 255, 380],
                    (cy) => SpawnValidator.isMissileTargetSafe(cy, entities, 44.0)
                );
                if (safeY !== null) {
                    const m = new Missile(safeY);
                    m.warningDuration = this.diffConfig.missileWarningTime;
                    entities.missiles.push(m);
                    const delay = Math.max(3.0, this.diffConfig.missileDelayBase - (distanceMeters / 3000) * 4.5);
                    this.nextMissileTimer = delay + this.missilePrng.next() * 1.8;
                } else {
                    // All lanes occupied by active pickups — defer cleanly (never force unsafe spawn!)
                    this.nextMissileTimer = 1.5;
                }
            }
        }
        
        // 3. Laser Spawner (Isolated laserPrng stream — strictly validated clear of pickups & active onscreen coins)
        if (distanceMeters >= this.diffConfig.laserStartDistance) {
            this.nextLaserTimer -= dt;
            if (this.nextLaserTimer <= 0) {
                const altitudes = [120, 260, 400];
                const startIdx = Math.floor(this.laserPrng.next() * altitudes.length);
                const candidates = [
                    altitudes[startIdx],
                    altitudes[(startIdx + 1) % 3],
                    altitudes[(startIdx + 2) % 3]
                ];
                const safeLaserY = SpawnValidator.findSafeAltitude(
                    candidates,
                    (cy) => SpawnValidator.isLaserAltitudeSafe(cy, 26, entities, 48.0)
                );
                if (safeLaserY !== null) {
                    entities.lasers.push(new Laser(safeLaserY, 26));
                    this.cooldownBuffer = this.diffConfig.laserCooldownBuffer;
                    this.nextLaserTimer = Math.max(12.0, 22.0 - (distanceMeters / 3000) * 8.0) + (this.laserPrng.next() * 2.0 - 1.0);
                } else {
                    // Defer cleanly if every lane has an active pickup or onscreen coin cluster
                    this.nextLaserTimer = 2.5;
                }
            }
        }
        
        // 4. Coin Pattern Spawning (Isolated coinPrng stream + Atomic Formation Validation)
        if (distancePx >= this.nextCoinDistance) {
            const placedWidthPx = this.spawnCoinPattern(entities, distanceMeters) || 0;
            const isStreak = this.coinPrng.next() < (this.diffConfig.coinStreakChance ?? 0.06);
            // Progressive distance spacing mirrors RE SPAWN-TABLES.json (welcoming early run, calmer high-speed corridor)
            const distSpacingFactor = 1.0 + Math.min(0.28, (distanceMeters / 3500) * 0.28);
            if (isStreak) {
                // Rare follow-up burst separated cleanly from the previous formation's trailing edge
                this.nextCoinDistance = distancePx + placedWidthPx + 620 + this.coinPrng.next() * 180;
            } else {
                const baseCooldown = (this.diffConfig.coinPatternCooldown || 1780) / (this.diffConfig.coinFrequencyMultiplier || 1.0);
                const jitterMax = this.diffConfig.coinPatternJitterMax ?? 460;
                this.nextCoinDistance = distancePx + placedWidthPx + (baseCooldown + this.coinPrng.next() * jitterMax) * distSpacingFactor;
            }
        }
        
        // 5. Legacy Scientist Spawner (handled by ScientistManager in v1.3.0 unless explicitly requested)
        if (entities && entities.useLegacyScientists && distancePx >= this.nextScientistDistance) {
            entities.scientists.push(new Scientist(CONSTANTS.VIEW_WIDTH + 40));
            this.nextScientistDistance = distancePx + 300 + this.prng.range(0, 500);
        }
    }
    
    /**
     * Spawns an obstacle group while checking mutual clearance against all currently active coins.
     * If a proposed zapper intersects an existing coin, tests alternative altitudes or defers slightly.
     */
    spawnObstacleGroup(distanceMeters, entities) {
        const spawnX = CONSTANTS.VIEW_WIDTH + 80;
        const roll = this.prng.next();
        const safetyMargin = 42.0;
        
        const lenScale = (this.diffConfig && this.diffConfig.zapperLengthScale) || 1.0;
        const tryPlaceZapper = (type, y, length) => {
            const scaledLen = Math.round(length * lenScale);
            const z = new Zapper(spawnX, y, type, scaledLen);
            if (SpawnValidator.isZapperClearOfWorld(z, entities, safetyMargin)) {
                entities.zappers.push(z);
                return true;
            }
            
            // Try bounded deterministic vertical offsets if primary altitude collides with coins or pickups
            const altOffsets = [y - 100, y + 100, 260];
            for (let i = 0; i < altOffsets.length; i++) {
                const altY = altOffsets[i];
                if (altY >= CONSTANTS.CEILING_Y + 70 && altY <= CONSTANTS.FLOOR_Y - 70) {
                    const altZ = new Zapper(spawnX, altY, type, scaledLen);
                    if (SpawnValidator.isZapperClearOfWorld(altZ, entities, safetyMargin)) {
                        entities.zappers.push(altZ);
                        return true;
                    }
                }
            }
            
            // If all altitudes collide with existing coins/pickups, defer zapper spawn cleanly
            this.nextSpawnDistance += 140;
            return false;
        };
        
        const pickKind = (rollVal) => {
            if (distanceMeters < 500) {
                if (rollVal < 0.42) return 0; // Horizontal
                if (rollVal < 0.80) return 1; // Vertical
                return 2;                     // Early mild Diagonal for variety
            } else if (distanceMeters < 1200) {
                if (rollVal < 0.36) return 2; // Diagonal
                if (rollVal < 0.64) return 3; // Safe vertical gap gate
                if (rollVal < 0.86) return 0; // Horizontal
                return 1;                     // Vertical
            } else {
                if (rollVal < 0.38) return 4; // Rotating
                if (rollVal < 0.68) return 5; // Staggered horizontals
                if (rollVal < 0.86) return 2; // Diagonal
                return 3;                     // Gap gate
            }
        };

        let kind = pickKind(roll);
        if (kind === this.lastObstacleKind) {
            // Single weighted re-roll reduces back-to-back repetition while preserving difficulty tier distribution
            kind = pickKind(this.obstaclePrng.next());
        }
        this.lastObstacleKind = kind;

        if (kind === 0) {
            const y = 120 + this.obstaclePrng.next() * 260;
            tryPlaceZapper(ZapperType.HORIZONTAL, y, distanceMeters < 500 ? 150 : 160);
        } else if (kind === 1) {
            const isCeiling = this.obstaclePrng.next() < 0.5;
            const y = isCeiling ? CONSTANTS.CEILING_Y + 80 : CONSTANTS.FLOOR_Y - 80;
            tryPlaceZapper(ZapperType.VERTICAL, y, 160);
        } else if (kind === 2) {
            const y = 140 + this.obstaclePrng.next() * 220;
            tryPlaceZapper(ZapperType.DIAGONAL, y, distanceMeters < 1200 ? 140 : 150);
        } else if (kind === 3) {
            // Safe gap gate: Top vertical and bottom vertical with >= 100px corridor
            const zTop = new Zapper(spawnX, CONSTANTS.CEILING_Y + 70, ZapperType.VERTICAL, 140);
            const zBot = new Zapper(spawnX, CONSTANTS.FLOOR_Y - 70, ZapperType.VERTICAL, 140);
            if (SpawnValidator.isZapperClearOfWorld(zTop, entities, safetyMargin) &&
                SpawnValidator.isZapperClearOfWorld(zBot, entities, safetyMargin)) {
                entities.zappers.push(zTop);
                entities.zappers.push(zBot);
            } else {
                this.nextSpawnDistance += 140;
            }
        } else if (kind === 4) {
            const y = 160 + this.obstaclePrng.next() * 180;
            tryPlaceZapper(ZapperType.ROTATING, y, 130);
        } else {
            // Staggered horizontal zappers with randomized lead altitude & safe >= 180px vertical corridor
            const highFirst = this.obstaclePrng.next() < 0.5;
            const yHigh = 115 + this.obstaclePrng.next() * 35;
            const yLow = 345 + this.obstaclePrng.next() * 35;
            const y1 = highFirst ? yHigh : yLow;
            const y2 = highFirst ? yLow : yHigh;
            const z1 = new Zapper(spawnX, y1, ZapperType.HORIZONTAL, 140);
            const z2 = new Zapper(spawnX + 220, y2, ZapperType.HORIZONTAL, 140);
            if (SpawnValidator.isZapperClearOfWorld(z1, entities, safetyMargin) &&
                SpawnValidator.isZapperClearOfWorld(z2, entities, safetyMargin)) {
                entities.zappers.push(z1);
                entities.zappers.push(z2);
            } else {
                this.nextSpawnDistance += 140;
            }
        }
    }
    
    /**
     * Deterministic selection of the next coin pattern (isolated coinPrng stream + anti-repetition).
     * Enforces rarity: targets ~3 to 4 word formations per 1,000 meters on average,
     * separated by a minimum distance of 200 meters. Standard formations remain dominant (>=85%).
     */
    selectNextCoinPattern(distanceMeters) {
        // Keep early run (<180m) classic geometric arcs, and enforce 420m separation between branded words
        const canSpawnWord = distanceMeters >= 180 && (distanceMeters - this.lastWordFormationDistance) >= 420;
        
        // Calibrated v1.6.0 rarity: ~0.55 to 0.85 word formations per 1,000m so standard patterns stay >= 84% dominant
        const roll = this.coinPrng.next();
        if (canSpawnWord && roll < 0.18) {
            const wordIdx = Math.floor(this.coinPrng.next() * BRANDED_WORD_PATTERNS.length);
            return BRANDED_WORD_PATTERNS[wordIdx];
        }
        
        // Standard geometric coin patterns are dominant (>=84%) with anti-repetition guard
        const stdLen = STANDARD_COIN_PATTERNS.length;
        let stdIdx = Math.floor(this.coinPrng.next() * stdLen);
        if (stdIdx === this.lastStdPatternIdx && stdLen > 1) {
            stdIdx = (stdIdx + 1 + Math.floor(this.coinPrng.next() * (stdLen - 1))) % stdLen;
        }
        this.lastStdPatternIdx = stdIdx;
        return STANDARD_COIN_PATTERNS[stdIdx];
    }
    
    /**
     * Spawns a coin formation using ATOMIC validation:
     * Validates every single coin in the candidate formation.
     * If ANY coin violates clearance against zappers, lasers, missiles, or bounds,
     * the formation is rejected and bounded retries are executed at alternative altitudes.
     * Only if 100% of coins are collision-safe is the formation placed.
     */
    spawnCoinPattern(entities, distanceMeters = 0) {
        const pattern = this.selectNextCoinPattern(distanceMeters);
        
        const startX = CONSTANTS.VIEW_WIDTH + 60;
        const cellStep = 24.0;
        const safetyMargin = 42.0; // Strict clearance margin
        
        // Determine token rarity profile for this formation
        const roll = this.coinPrng.next();
        let patternTheme = CoinType.STANDARD;
        if (roll > 0.98) {
            patternTheme = CoinType.EDGE_CREST;
        } else if (roll > 0.90) {
            patternTheme = CoinType.ARVAN_CHIP;
        } else if (roll > 0.75) {
            patternTheme = CoinType.VOLT_CELL;
        }
        
        // Candidate altitude test attempts: random base altitude plus fallback altitude bands
        const baseAltitudes = [
            160 + this.coinPrng.next() * 140,
            120,
            240,
            340
        ];
        
        let validFormation = null;
        
        for (let attempt = 0; attempt < baseAltitudes.length; attempt++) {
            const testBaseY = baseAltitudes[attempt];
            const candidateCoins = [];
            let formationClear = true;
            
            for (let row = 0; row < pattern.grid.length; row++) {
                const line = pattern.grid[row];
                for (let col = 0; col < line.length; col++) {
                    if (line[col] === '1') {
                        const cx = startX + col * cellStep;
                        const cy = testBaseY + row * cellStep;
                        
                        const isApex = (row === 0 || row === 2) && (col % 4 === 0) && patternTheme !== CoinType.STANDARD;
                        const type = isApex ? patternTheme : CoinType.STANDARD;
                        const radius = type === CoinType.EDGE_CREST ? 14.0 : 
                                      (type === CoinType.ARVAN_CHIP ? 12.0 : 
                                      (type === CoinType.VOLT_CELL ? 11.0 : 10.0));
                        
                        // Strict validation of EVERY single coin
                        if (!isValidCollectiblePosition(cx, cy, radius, entities, safetyMargin)) {
                            formationClear = false;
                            break;
                        }
                        
                        candidateCoins.push({ cx, cy, type });
                    }
                }
                if (!formationClear) break;
            }
            
            if (formationClear && candidateCoins.length > 0) {
                validFormation = candidateCoins;
                break; // Found fully safe altitude configuration!
            } else {
                this.formationRejectionsCount++;
                this.recordDebugMarker(startX, testBaseY, false, 'Zapper/Hazard Collision Rejected');
            }
        }
        
        if (validFormation) {
            // ATOMIC COMMIT: All coins in the formation are 100% collision-safe
            let maxX = startX;
            for (let i = 0; i < validFormation.length; i++) {
                const c = validFormation[i];
                if (c.cx > maxX) maxX = c.cx;
                entities.coins.push(new Coin(c.cx, c.cy, c.type));
            }
            this.formationsSpawnedCount++;
            if (pattern.isWord) {
                this.wordFormationsSpawnedCount++;
                this.lastWordFormationDistance = distanceMeters;
            }
            this.recordDebugMarker(startX, validFormation[0].cy, true, 'Formation Cleanly Placed');
            return Math.max(0, maxX - startX);
        } else {
            // All altitude attempts intersected: deterministic fallback to a compact safe horizontal dash
            return this.spawnFallbackSafeCoins(entities, startX, safetyMargin);
        }
    }
    
    /**
     * Fallback generation when full complex pattern cannot clear hazards.
     * Places a compact 6-coin horizontal run at a verified clear altitude.
     */
    spawnFallbackSafeCoins(entities, startX, safetyMargin) {
        const safeAltitudes = [240, 180, 320, 140, 380];
        for (let a = 0; a < safeAltitudes.length; a++) {
            const cy = safeAltitudes[a];
            const candidateDash = [];
            let allClear = true;
            for (let col = 0; col < 6; col++) {
                const cx = startX + col * 24.0;
                if (!isValidCollectiblePosition(cx, cy, 10.0, entities, safetyMargin)) {
                    allClear = false;
                    break;
                }
                candidateDash.push({ cx, cy });
            }
            if (allClear) {
                for (let i = 0; i < candidateDash.length; i++) {
                    entities.coins.push(new Coin(candidateDash[i].cx, candidateDash[i].cy, CoinType.STANDARD));
                }
                this.formationsSpawnedCount++;
                this.recordDebugMarker(startX, cy, true, 'Fallback Dash Placed');
                return 5 * 24.0;
            }
        }
        // If even fallback is blocked, defer coin spawning
        this.nextCoinDistance += 160;
        return 0;
    }
}
