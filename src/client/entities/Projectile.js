import { CONSTANTS } from '../config/constants.js';

// World-space projectile supporting all 10 data-driven jetpack weapon types + vehicle weapons
export class Projectile {
    constructor() {
        this.active = false;
        this.x = 0;
        this.y = 0;
        this.prevX = 0;
        this.prevY = 0;
        this.spawnX = 0;
        this.spawnY = 0;
        this.vx = 0;
        this.vy = 0;
        this.angle = Math.PI * 0.5;
        this.radius = 5.5;
        this.length = 22.0;
        this.life = 0;
        this.maxLife = 0.85;
        this.damage = 1;
        this.sourceType = 'jetpack'; // 'jetpack' | 'vehicle'
        this.projectileType = 'bullet';
        this.primaryColor = '#ffaa00';
        this.coreColor = '#ffffff';
        this.impactColor = '#ffaa22';
        this.impactShape = 'spark';
        this.waveAmp = 0;
        this.waveFreq = 0;
        this.driftFactor = 0.35;
    }

    reset(x, y, vx, vy, originX = x, originY = y, opts = null) {
        this.active = true;
        this.x = x;
        this.y = y;
        this.prevX = x;
        this.prevY = y;
        this.spawnX = originX;
        this.spawnY = originY;
        this.vx = vx;
        this.vy = vy;
        this.angle = Math.atan2(vy, vx);
        this.life = 0;

        if (opts) {
            this.radius = opts.radius ?? 5.5;
            this.length = opts.length ?? 22.0;
            this.maxLife = opts.maxLife ?? 0.85;
            this.damage = opts.damage ?? 1;
            this.sourceType = opts.sourceType || 'jetpack';
            this.projectileType = opts.projectileType || 'bullet';
            this.primaryColor = opts.primaryColor || '#ffaa00';
            this.coreColor = opts.coreColor || '#ffffff';
            this.impactColor = opts.impactColor || '#ffaa22';
            this.impactShape = opts.impactShape || 'spark';
            this.waveAmp = opts.waveAmp || 0;
            this.waveFreq = opts.waveFreq || 0;
            this.driftFactor = opts.driftFactor !== undefined ? opts.driftFactor : 0.35;
        } else {
            this.radius = 5.5;
            this.length = 22.0;
            this.maxLife = 0.85;
            this.damage = 1;
            this.sourceType = 'jetpack';
            this.projectileType = 'bullet';
            this.primaryColor = '#ffaa00';
            this.coreColor = '#ffffff';
            this.impactColor = '#ffaa22';
            this.impactShape = 'spark';
            this.waveAmp = 0;
            this.waveFreq = 0;
            this.driftFactor = 0.35;
        }
    }

    update(dt, worldScrollSpeed = 0) {
        if (!this.active) return null;

        this.prevX = this.x;
        this.prevY = this.y;
        this.life += dt;

        const waveVx = this.waveAmp ? Math.sin(this.life * this.waveFreq) * this.waveAmp : 0;
        const effVx = this.vx + waveVx - worldScrollSpeed * this.driftFactor;
        this.x += effVx * dt;
        this.y += this.vy * dt;
        this.angle = Math.atan2(this.vy, effVx);

        // Floor impact
        if (this.y >= CONSTANTS.FLOOR_Y) {
            this.y = CONSTANTS.FLOOR_Y;
            this.active = false;
            return 'floor';
        }

        // Ceiling or offscreen bounds cleanup
        if (this.x < -80 || this.x > CONSTANTS.VIEW_WIDTH + 90 || this.y < CONSTANTS.CEILING_Y - 20 || this.life >= this.maxLife) {
            this.active = false;
            return 'expired';
        }

        return null;
    }
}
