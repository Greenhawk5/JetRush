import { CONSTANTS } from '../config/constants.js';
import { PRNG } from '../engine/PRNG.js';
import { Projectile } from '../entities/Projectile.js';
import { spriteManager } from '../engine/SpriteManager.js';
import { WeaponRegistry } from './WeaponRegistry.js';

// Object-pooled deterministic projectile system supporting all 10 jetpack weapons + vehicle weapons
export class ProjectileManager {
    constructor(maxPool = 140) {
        this.maxPool = maxPool;
        this.pool = [];
        for (let i = 0; i < maxPool; i++) {
            this.pool.push(new Projectile());
        }
        this.prng = new PRNG(98765);
        this.activeCount = 0;
        this.muzzleFlashTimer = 0;
        this.muzzleX = 0;
        this.muzzleY = 0;
        this.muzzleAngle = Math.PI * 0.5;
        this.muzzleColor = '#ffe082';
        this.groundSoundCooldown = 0;
        this.lastWeaponId = null;
        this.totalFired = 0;
        this.totalFloorHits = 0;
    }

    reset(seed = 98765) {
        for (let i = 0; i < this.maxPool; i++) {
            this.pool[i].active = false;
        }
        this.activeCount = 0;
        this.muzzleFlashTimer = 0;
        this.groundSoundCooldown = 0;
        this.lastWeaponId = null;
        this.totalFired = 0;
        this.totalFloorHits = 0;
        let numSeed = 98765;
        if (typeof seed === 'number') {
            numSeed = (seed ^ 0x51C3) >>> 0;
        } else if (typeof seed === 'string') {
            let h = 2166136261 >>> 0;
            for (let i = 0; i < seed.length; i++) {
                h ^= seed.charCodeAt(i);
                h = Math.imul(h, 16777619);
            }
            numSeed = (h ^ 0x51C3) >>> 0;
        }
        this.prng = new PRNG(numSeed || 98765);
    }

    _acquire() {
        for (let i = 0; i < this.maxPool; i++) {
            if (!this.pool[i].active) {
                this.activeCount++;
                return this.pool[i];
            }
        }
        return null;
    }

    /**
     * Spawn projectiles driven by a data-driven WeaponRegistry profile (all 10 jetpacks!).
     */
    spawnBurst(muzzleX, muzzleY, count = null, weaponTransform = null, weaponProfile = null) {
        const profile = weaponProfile || WeaponRegistry.getForJetpack(null);
        const burst = count !== null ? count : (profile.burstCount || 1);

        const baseAngle = (weaponTransform && typeof weaponTransform.fireAngle === 'number')
            ? weaponTransform.fireAngle
            : (Math.PI * 0.5 + 0.087266);
        const originX = (weaponTransform && typeof weaponTransform.muzzleX === 'number') ? weaponTransform.muzzleX : muzzleX;
        const originY = (weaponTransform && typeof weaponTransform.muzzleY === 'number') ? weaponTransform.muzzleY : muzzleY;

        this.muzzleX = originX;
        this.muzzleY = originY;
        this.muzzleAngle = baseAngle;
        this.muzzleColor = profile.muzzleColor || '#ffe082';
        this.muzzleFlashTimer = 0.055;
        this.lastWeaponId = profile.weaponId;

        for (let i = 0; i < burst; i++) {
            const p = this._acquire();
            if (!p) break;

            const spread = (this.prng.next() - 0.5) * (profile.spreadRad || 0.14);
            const angle = baseAngle + spread;
            const speed = (profile.speed || 920.0) + this.prng.next() * (profile.speedJitter || 100.0);
            const vx = Math.cos(angle) * speed;
            const vy = Math.sin(angle) * speed;
            const sx = originX + (burst > 1 ? (i - (burst - 1) * 0.5) * 3 : 0);

            p.reset(sx, originY, vx, vy, originX, originY, {
                radius: profile.radius,
                length: profile.length,
                maxLife: profile.maxLife,
                damage: profile.damage,
                sourceType: 'jetpack',
                projectileType: profile.projectileType,
                primaryColor: profile.primaryColor,
                coreColor: profile.coreColor,
                impactColor: profile.impactColor,
                impactShape: profile.impactShape,
                waveAmp: profile.waveAmp || 0,
                waveFreq: profile.waveFreq || 0,
                driftFactor: 0.35
            });
            this.totalFired++;
        }
    }

    /**
     * Bad As Hog — Real 4-pellet forward shotgun blast (isolated from jetpack weapons).
     */
    spawnVehicleShotgun(muzzleX, muzzleY) {
        this.muzzleX = muzzleX;
        this.muzzleY = muzzleY;
        this.muzzleAngle = 0;
        this.muzzleColor = '#fde047';
        this.muzzleFlashTimer = 0.075;
        const angles = [-0.14, -0.045, 0.045, 0.14];
        for (let i = 0; i < angles.length; i++) {
            const p = this._acquire();
            if (!p) break;
            const ang = angles[i] + (this.prng.next() - 0.5) * 0.04;
            const spd = 800.0 + this.prng.next() * 90.0;
            p.reset(muzzleX, muzzleY, Math.cos(ang) * spd, Math.sin(ang) * spd, muzzleX, muzzleY, {
                radius: 5.2,
                length: 16.0,
                maxLife: 0.55,
                damage: 2,
                sourceType: 'vehicle',
                projectileType: 'hog_shotgun',
                primaryColor: '#fb923c',
                coreColor: '#fffbeb',
                impactColor: '#fde047',
                impactShape: 'spark',
                driftFactor: 0.0
            });
            this.totalFired++;
        }
    }

    /**
     * Mr. Cuddles — Real continuous dragon fire-breath projectile stream (isolated from jetpack weapons).
     */
    spawnVehicleDragonFire(muzzleX, muzzleY) {
        this.muzzleX = muzzleX;
        this.muzzleY = muzzleY;
        this.muzzleAngle = 0.12;
        this.muzzleColor = '#ff9800';
        this.muzzleFlashTimer = 0.06;
        for (let i = 0; i < 2; i++) {
            const p = this._acquire();
            if (!p) break;
            const ang = 0.06 + (this.prng.next() - 0.5) * 0.34;
            const spd = 500.0 + this.prng.next() * 140.0;
            p.reset(muzzleX, muzzleY, Math.cos(ang) * spd, Math.sin(ang) * spd, muzzleX, muzzleY, {
                radius: 10.0,
                length: 22.0,
                maxLife: 0.44,
                damage: 2,
                sourceType: 'vehicle',
                projectileType: 'dragon_fire',
                primaryColor: '#ff4500',
                coreColor: '#fef08a',
                impactColor: '#ff7043',
                impactShape: 'spark',
                driftFactor: 0.05
            });
            this.totalFired++;
        }
    }

    getActiveCount() {
        return this.activeCount;
    }

    getActiveProjectiles() {
        const list = [];
        for (let i = 0; i < this.maxPool; i++) {
            if (this.pool[i].active) list.push(this.pool[i]);
        }
        return list;
    }

    _spawnWeaponImpact(p, particleSystem) {
        if (!particleSystem) return;
        if (p.projectileType === 'bullet' || p.projectileType === 'legacy_bullet') {
            if (particleSystem.spawnGroundHit) particleSystem.spawnGroundHit(p.x, CONSTANTS.FLOOR_Y);
            return;
        }
        if (particleSystem.spawn) {
            const count = p.projectileType === 'plasma' || p.projectileType === 'quantum' ? 4 : 3;
            for (let k = 0; k < count; k++) {
                const vx = (k - 1) * 75;
                const vy = -55 - (k % 3) * 45;
                particleSystem.spawn(p.x, CONSTANTS.FLOOR_Y - 2, vx, vy, 0.24, p.radius * 0.65, p.impactColor, 360, p.impactShape);
            }
        }
    }

    update(dt, worldScrollSpeed, particleSystem, audioManager, weaponTransform = null) {
        if (this.muzzleFlashTimer > 0) {
            this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
        }
        if (weaponTransform && typeof weaponTransform.muzzleX === 'number' && typeof weaponTransform.muzzleY === 'number') {
            this.muzzleX = weaponTransform.muzzleX;
            this.muzzleY = weaponTransform.muzzleY;
            if (typeof weaponTransform.fireAngle === 'number') {
                this.muzzleAngle = weaponTransform.fireAngle;
            }
        }
        if (this.groundSoundCooldown > 0) {
            this.groundSoundCooldown = Math.max(0, this.groundSoundCooldown - dt);
        }

        let live = 0;
        for (let i = 0; i < this.maxPool; i++) {
            const p = this.pool[i];
            if (!p.active) continue;

            const result = p.update(dt, worldScrollSpeed);
            if (result === 'floor') {
                this.totalFloorHits++;
                this._spawnWeaponImpact(p, particleSystem);
                if (audioManager && audioManager.playBulletGroundHit) {
                    audioManager.playBulletGroundHit();
                }
                continue;
            }

            if (p.active) live++;
        }
        this.activeCount = live;
    }

    render(ctx) {
        ctx.save();

        // 1. Muzzle flash glow (tinted to equipped jetpack or active vehicle weapon)
        if (this.muzzleFlashTimer > 0) {
            const flashAlpha = Math.min(1, this.muzzleFlashTimer / 0.055);
            ctx.save();
            ctx.translate(this.muzzleX, this.muzzleY);
            ctx.rotate(this.muzzleAngle - Math.PI * 0.5);
            ctx.globalAlpha = flashAlpha;

            if (this.muzzleColor === '#ffe082' && spriteManager.isAtlasReady()) {
                spriteManager.drawFrame(ctx, 'muzzle_flash', 0, 0, -14, -2, 28, 30, {
                    smooth: true, composite: 'lighter', alpha: flashAlpha
                });
            } else {
                ctx.globalCompositeOperation = 'lighter';
                ctx.fillStyle = this.muzzleColor || '#ffe082';
                ctx.beginPath();
                ctx.ellipse(0, 8, 9, 14, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#ffffff';
                ctx.beginPath();
                ctx.ellipse(0, 5, 4.5, 8, 0, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }

        // 2. Active Projectiles rendered distinctly per weapon identity
        ctx.lineCap = 'round';
        for (let i = 0; i < this.maxPool; i++) {
            const p = this.pool[i];
            if (!p.active) continue;

            const t = p.projectileType;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.angle);

            if (t === 'flame' || t === 'dragon_fire') {
                const grow = 1.0 + p.life * 1.4;
                const r = p.radius * grow;
                ctx.globalCompositeOperation = 'lighter';
                ctx.fillStyle = p.primaryColor;
                ctx.globalAlpha = Math.max(0.2, 1.0 - p.life / p.maxLife);
                ctx.beginPath();
                ctx.ellipse(0, 0, r * 1.35, r * 0.9, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = p.coreColor;
                ctx.beginPath();
                ctx.ellipse(r * 0.25, 0, r * 0.65, r * 0.45, 0, 0, Math.PI * 2);
                ctx.fill();
            } else if (t === 'ice') {
                // Sharp crystalline diamond frost lance
                ctx.fillStyle = p.primaryColor;
                ctx.beginPath();
                ctx.moveTo(10, 0);
                ctx.lineTo(-2, -5.2);
                ctx.lineTo(-12, 0);
                ctx.lineTo(-2, 5.2);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = p.coreColor;
                ctx.beginPath();
                ctx.moveTo(7, 0);
                ctx.lineTo(-2, -2.4);
                ctx.lineTo(-8, 0);
                ctx.lineTo(-2, 2.4);
                ctx.closePath();
                ctx.fill();
            } else if (t === 'lightning') {
                // Jagged high-voltage Tesla bolt
                ctx.globalCompositeOperation = 'lighter';
                ctx.strokeStyle = p.primaryColor;
                ctx.lineWidth = 4.6;
                ctx.beginPath();
                ctx.moveTo(-p.length * 0.55, 0);
                ctx.lineTo(-4, -5);
                ctx.lineTo(4, 5);
                ctx.lineTo(p.length * 0.45, 0);
                ctx.stroke();
                ctx.strokeStyle = p.coreColor;
                ctx.lineWidth = 2.0;
                ctx.stroke();
            } else if (t === 'plasma') {
                // Glowing magenta ionized plasma orb
                ctx.globalCompositeOperation = 'lighter';
                ctx.fillStyle = p.primaryColor;
                ctx.beginPath();
                ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#f5d0fe';
                ctx.lineWidth = 1.6;
                ctx.stroke();
                ctx.fillStyle = p.coreColor;
                ctx.beginPath();
                ctx.arc(1.5, 0, p.radius * 0.48, 0, Math.PI * 2);
                ctx.fill();
            } else if (t === 'laser') {
                // Coherent emerald optical photon beam pulse
                ctx.globalCompositeOperation = 'lighter';
                ctx.fillStyle = 'rgba(16, 185, 129, 0.48)';
                ctx.fillRect(-p.length, -4.5, p.length + 4, 9);
                ctx.fillStyle = p.primaryColor;
                ctx.fillRect(-p.length, -2.4, p.length + 4, 4.8);
                ctx.fillStyle = p.coreColor;
                ctx.fillRect(-p.length * 0.85, -1.1, p.length * 0.85 + 3, 2.2);
            } else if (t === 'quantum') {
                // Iridescent phase ring + prismatic lance
                ctx.globalCompositeOperation = 'lighter';
                ctx.strokeStyle = p.primaryColor;
                ctx.lineWidth = 2.4;
                ctx.beginPath();
                ctx.ellipse(0, 0, 8.5, 5.2, 0, 0, Math.PI * 2);
                ctx.stroke();
                ctx.fillStyle = p.coreColor;
                ctx.beginPath();
                ctx.arc(2, 0, 3.6, 0, Math.PI * 2);
                ctx.fill();
            } else if (t === 'gold_flak' || t === 'heavy_flak' || t === 'hog_shotgun') {
                // Heavy high-contrast flak / shotgun tracer slug
                ctx.fillStyle = p.primaryColor;
                ctx.beginPath();
                ctx.ellipse(0, 0, p.length * 0.42, p.radius * 0.62, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = p.coreColor;
                ctx.beginPath();
                ctx.ellipse(3, 0, p.length * 0.24, p.radius * 0.34, 0, 0, Math.PI * 2);
                ctx.fill();
            } else {
                // Classic / Legacy brass tracer bullet
                ctx.strokeStyle = 'rgba(255, 165, 20, 0.55)';
                ctx.lineWidth = 5.4;
                ctx.beginPath();
                ctx.moveTo(-p.length, 0);
                ctx.lineTo(2, 0);
                ctx.stroke();

                ctx.strokeStyle = p.coreColor || '#fffbe0';
                ctx.lineWidth = 2.4;
                ctx.beginPath();
                ctx.moveTo(-p.length * 0.72, 0);
                ctx.lineTo(3, 0);
                ctx.stroke();
            }
            ctx.restore();
        }

        ctx.restore();
    }
}
