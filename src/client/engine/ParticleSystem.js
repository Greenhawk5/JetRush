import { spriteManager } from './SpriteManager.js';

// Object-pooled particle & sprite-FX system (Jet Rush v1.6.0)
// Supports zero-GC sprite-sheet animations (explosions, shockwaves, coin sparkles, bullet impacts),
// dynamic scale interpolation, rotating casings, and smooth alpha decay.
export class ParticleSystem {
    constructor(maxParticles = 350) {
        this.maxParticles = maxParticles;
        this.pool = [];
        this.activeCount = 0;

        for (let i = 0; i < maxParticles; i++) {
            this.pool.push({
                active: false,
                x: 0,
                y: 0,
                vx: 0,
                vy: 0,
                life: 0,
                maxLife: 1,
                size: 2,
                sizeEnd: 2,
                color: '#fff',
                gravity: 0,
                shape: 'circle',
                rotation: 0,
                spin: 0,
                spriteRegion: null,
                spriteCols: 1,
                spriteRows: 1,
                additive: false
            });
        }
    }

    _acquire() {
        for (let i = 0; i < this.maxParticles; i++) {
            if (!this.pool[i].active) {
                const p = this.pool[i];
                p.active = true;
                this.activeCount++;
                return p;
            }
        }
        return null;
    }

    spawn(x, y, vx, vy, life, size, color, gravity = 0, shape = 'circle') {
        const p = this._acquire();
        if (!p) return null;
        p.x = x;
        p.y = y;
        p.vx = vx;
        p.vy = vy;
        p.life = life;
        p.maxLife = life;
        p.size = size;
        p.sizeEnd = shape === 'smoke' ? size * 2.1 : size * 0.45;
        p.color = color;
        p.gravity = gravity;
        p.shape = shape;
        p.rotation = 0;
        p.spin = 0;
        p.spriteRegion = null;
        p.spriteCols = 1;
        p.spriteRows = 1;
        p.additive = false;
        return p;
    }

    spawnSpriteFx(x, y, opts = {}) {
        const p = this._acquire();
        if (!p) return null;
        const life = opts.life || 0.35;
        p.x = x;
        p.y = y;
        p.vx = opts.vx || 0;
        p.vy = opts.vy || 0;
        p.life = life;
        p.maxLife = life;
        p.size = opts.size || 32;
        p.sizeEnd = opts.sizeEnd !== undefined ? opts.sizeEnd : p.size;
        p.color = opts.color || '#ffffff';
        p.gravity = opts.gravity || 0;
        p.shape = 'sprite';
        p.rotation = opts.rotation || 0;
        p.spin = opts.spin || 0;
        p.spriteRegion = opts.region || null;
        p.spriteCols = opts.cols || 4;
        p.spriteRows = opts.rows || 1;
        p.additive = !!opts.additive;
        return p;
    }

    // Machine gun bullet sparks & casings firing downward
    spawnBullets(x, y, count = 2) {
        for (let i = 0; i < count; i++) {
            const spreadX = (Math.random() - 0.5) * 30;
            const vy = 800 + Math.random() * 200;
            this.spawn(x, y, spreadX, vy, 0.35, 3, '#ffd700', 400, 'rect');
            this.spawnShellCasing(x - 6, y - 4);
        }
    }

    // Spark impacts when bullets hit the floor or ceiling
    spawnGroundHit(x, floorY) {
        if (spriteManager.isAtlasReady()) {
            this.spawnSpriteFx(x, floorY - 6, {
                region: 'bullet_hit_sparks',
                cols: 4,
                rows: 1,
                life: 0.16,
                size: 24,
                sizeEnd: 30,
                vx: -40,
                vy: -12,
                additive: true
            });
        }
        for (let i = 0; i < 3; i++) {
            const vx = (Math.random() - 0.5) * 180;
            const vy = -65 - Math.random() * 130;
            this.spawn(
                x + (Math.random() - 0.5) * 8,
                floorY - 1,
                vx,
                vy,
                0.22 + Math.random() * 0.1,
                2.2,
                i === 0 ? '#fff6b0' : '#ffaa22',
                640,
                'spark'
            );
        }
    }

    // Coin collection starburst (sprite sparkle + rising micro-glints)
    spawnCoinPickup(x, y, isCyan = false) {
        if (spriteManager.isAtlasReady()) {
            this.spawnSpriteFx(x, y, {
                region: isCyan ? 'sparkle_cyan' : 'sparkle_gold',
                cols: 4,
                rows: 1,
                life: 0.28,
                size: 26,
                sizeEnd: 38,
                vx: -30,
                vy: -28,
                additive: true
            });
        }
        const colors = isCyan ? ['#00e5ff', '#b8fbff', '#ffffff'] : ['#ffd700', '#fff4a8', '#ffae24'];
        for (let i = 0; i < 4; i++) {
            const ang = (Math.PI * 2 * i) / 4 + Math.random() * 0.6;
            const spd = 45 + Math.random() * 65;
            this.spawn(
                x,
                y,
                Math.cos(ang) * spd - 25,
                Math.sin(ang) * spd - 30,
                0.26,
                2.8,
                colors[i % colors.length],
                -40,
                'spark'
            );
        }
    }

    // Layered smoke puffs for missile exhaust and explosions
    spawnSmoke(x, y) {
        const vx = -45 - Math.random() * 45;
        const vy = (Math.random() - 0.5) * 28;
        const p = this.spawn(
            x,
            y,
            vx,
            vy,
            0.44,
            4.5 + Math.random() * 3.5,
            'rgba(190, 202, 218, 0.52)',
            -22,
            'smoke'
        );
        if (p) {
            p.sizeEnd = p.size * 2.25;
        }
    }

    // Spinning spent brass shell casing ejected from machine-gun breech
    spawnShellCasing(x, y) {
        const vx = -90 - Math.random() * 65;
        const vy = -115 - Math.random() * 75;
        const p = this.spawn(x, y, vx, vy, 0.42, 2.1, '#e6b842', 780, 'casing');
        if (p) {
            p.rotation = Math.random() * Math.PI * 2;
            p.spin = (Math.random() > 0.5 ? 1 : -1) * (10 + Math.random() * 8);
        }
    }

    // Layered arcade explosion: 16-frame sprite fireball + expanding shockwave ring + flying embers
    spawnExplosion(x, y, count = 25) {
        if (spriteManager.isAtlasReady()) {
            this.spawnSpriteFx(x, y, {
                region: 'shockwave',
                cols: 4,
                rows: 1,
                life: 0.34,
                size: 38,
                sizeEnd: 112,
                additive: true
            });
            this.spawnSpriteFx(x, y, {
                region: 'explosion_fire',
                cols: 4,
                rows: 4,
                life: 0.48,
                size: 56,
                sizeEnd: 92,
                additive: true
            });
        }

        const colors = ['#ff3814', '#ff941a', '#ffe347', '#fff8d0', '#5a6475'];
        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 90 + Math.random() * 290;
            const vx = Math.cos(angle) * speed;
            const vy = Math.sin(angle) * speed;
            const life = 0.28 + Math.random() * 0.46;
            const color = colors[Math.floor(Math.random() * colors.length)];
            const isSmoke = color === '#5a6475';
            this.spawn(
                x,
                y,
                vx,
                vy,
                life,
                isSmoke ? 5 + Math.random() * 4 : 2.5 + Math.random() * 4,
                color,
                isSmoke ? -40 : 320,
                isSmoke ? 'smoke' : 'spark'
            );
        }
    }

    update(dt) {
        for (let i = 0; i < this.maxParticles; i++) {
            const p = this.pool[i];
            if (!p.active) continue;

            p.life -= dt;
            if (p.life <= 0) {
                p.active = false;
                this.activeCount--;
                continue;
            }

            p.vy += p.gravity * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            if (p.spin) {
                p.rotation += p.spin * dt;
            }
        }
    }

    render(ctx) {
        for (let i = 0; i < this.maxParticles; i++) {
            const p = this.pool[i];
            if (!p.active) continue;

            const t = 1 - Math.max(0, p.life / p.maxLife); // 0 -> 1 over lifetime
            const alpha = Math.max(0, p.life / p.maxLife);
            const curSize = p.size + (p.sizeEnd - p.size) * t;

            if (p.shape === 'sprite' && p.spriteRegion && spriteManager.isAtlasReady()) {
                const totalFrames = p.spriteCols * p.spriteRows;
                const frameIdx = Math.min(totalFrames - 1, Math.floor(t * totalFrames));
                const col = frameIdx % p.spriteCols;
                const row = Math.floor(frameIdx / p.spriteCols);
                spriteManager.drawFrame(
                    ctx,
                    p.spriteRegion,
                    col,
                    row,
                    p.x - curSize * 0.5,
                    p.y - curSize * 0.5,
                    curSize,
                    curSize,
                    {
                        smooth: true,
                        alpha: Math.min(1, alpha * 1.25),
                        composite: p.additive ? 'lighter' : null
                    }
                );
                continue;
            }

            ctx.save();
            ctx.globalAlpha = p.shape === 'smoke' ? alpha * 0.65 : alpha;
            ctx.fillStyle = p.color;

            if (p.shape === 'casing') {
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rotation);
                ctx.fillRect(-curSize * 0.6, -curSize * 1.1, curSize * 1.2, curSize * 2.2);
                ctx.fillStyle = '#fff3b0';
                ctx.fillRect(-curSize * 0.3, -curSize * 0.9, curSize * 0.5, curSize * 1.2);
            } else if (p.shape === 'rect') {
                ctx.fillRect(p.x - curSize / 2, p.y - curSize / 2, curSize, curSize * 1.8);
            } else if (p.shape === 'diamond') {
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rotation || Math.PI * 0.25);
                const s = Math.max(1.2, curSize);
                ctx.fillRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4);
            } else if (p.shape === 'star') {
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rotation || 0);
                const r = Math.max(1.4, curSize);
                ctx.beginPath();
                ctx.moveTo(0, -r);
                ctx.lineTo(r * 0.35, -r * 0.35);
                ctx.lineTo(r, 0);
                ctx.lineTo(r * 0.35, r * 0.35);
                ctx.lineTo(0, r);
                ctx.lineTo(-r * 0.35, r * 0.35);
                ctx.lineTo(-r, 0);
                ctx.lineTo(-r * 0.35, -r * 0.35);
                ctx.closePath();
                ctx.fill();
            } else if (p.shape === 'bolt') {
                ctx.strokeStyle = p.color;
                ctx.lineWidth = Math.max(1.2, curSize * 0.45);
                ctx.beginPath();
                ctx.moveTo(p.x + 5, p.y - 3);
                ctx.lineTo(p.x, p.y + 1.5);
                ctx.lineTo(p.x - 5, p.y - 1.5);
                ctx.stroke();
            } else if (p.shape === 'ring') {
                ctx.strokeStyle = p.color;
                ctx.lineWidth = 1.6;
                ctx.beginPath();
                ctx.arc(p.x, p.y, Math.max(1.5, curSize * 1.15), 0, Math.PI * 2);
                ctx.stroke();
            } else if (p.shape === 'spark') {
                ctx.beginPath();
                ctx.arc(p.x, p.y, Math.max(1, curSize), 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.beginPath();
                ctx.arc(p.x, p.y, Math.max(1, curSize), 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }
    }

    clear() {
        for (let i = 0; i < this.maxParticles; i++) {
            this.pool[i].active = false;
        }
        this.activeCount = 0;
    }
}
