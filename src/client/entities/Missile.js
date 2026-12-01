import { CONSTANTS } from '../config/constants.js';
import { Collision } from '../engine/Collision.js';
import { spriteManager } from '../engine/SpriteManager.js';
import { RenderHelpers } from '../engine/RenderHelpers.js';

export const MissileState = {
    WARNING: 'WARNING',
    TRACKING: 'TRACKING',
    LOCKED: 'LOCKED',
    FLYING: 'FLYING',
    DETONATED: 'DETONATED'
};

export class Missile {
    constructor(targetY) {
        this.state = MissileState.WARNING;
        this.timer = 0;
        this.animTime = 0;
        this.warningDuration = 1.25; // 0.85s tracking + 0.40s locked
        this.y = targetY;
        this.targetY = targetY;
        this.x = CONSTANTS.VIEW_WIDTH + 80;
        this.speed = 0;
        this.radius = 14.0;
        this.warningFlash = 0;
        this.nearMissChecked = false;
        this.active = true;
    }

    update(dt, playerY, worldScrollSpeed, particleSystem, audioManager) {
        if (!this.active) return;
        this.timer += dt;
        this.animTime += dt;

        if (this.state === MissileState.WARNING || this.state === MissileState.TRACKING) {
            // Track player altitude with slight inertia
            this.targetY = Math.max(CONSTANTS.CEILING_Y + 30, Math.min(CONSTANTS.FLOOR_Y - 30, playerY));
            this.y += (this.targetY - this.y) * 0.15;

            if (this.timer >= 0.85) {
                this.state = MissileState.LOCKED;
                if (audioManager && audioManager.playMissileWarning) {
                    audioManager.playMissileWarning();
                }
            }
        } else if (this.state === MissileState.LOCKED) {
            this.warningFlash += dt * 25;
            if (this.timer >= this.warningDuration) {
                this.state = MissileState.FLYING;
                this.x = CONSTANTS.VIEW_WIDTH + 40;
                this.speed = worldScrollSpeed + 450.0; // Launches leftward faster than scroll
                if (audioManager && audioManager.playMissileLaunch) {
                    audioManager.playMissileLaunch();
                }
            }
        } else if (this.state === MissileState.FLYING) {
            this.x -= this.speed * dt;

            // Spawn smoke exhaust
            if (particleSystem && particleSystem.spawnSmoke) {
                particleSystem.spawnSmoke(this.x + 24, this.y);
            }

            // Check near miss
            if (!this.nearMissChecked && this.x < CONSTANTS.PLAYER_X + 20) {
                this.nearMissChecked = true;
            }

            // Off-screen cleanup
            if (this.x < -80) {
                this.active = false;
            }
        }
    }

    checkCollision(player) {
        if (this.state !== MissileState.FLYING || !this.active) return false;
        return Collision.circleVsAABB(
            this.x, this.y, this.radius,
            player.x, player.y, player.width, player.height
        );
    }

    render(ctx) {
        if (!this.active) return;

        ctx.save();
        const W = CONSTANTS.VIEW_WIDTH;

        if (this.state === MissileState.WARNING || this.state === MissileState.TRACKING || this.state === MissileState.LOCKED) {
            const isLocked = this.state === MissileState.LOCKED;
            const warnX = W - 46;
            const pulseScale = isLocked
                ? 1.05 + Math.sin(this.warningFlash * 1.4) * 0.14
                : 0.96 + Math.sin(this.animTime * 14) * 0.06;

            // Subtle horizontal lock-on laser sightline across corridor
            ctx.strokeStyle = isLocked ? 'rgba(255, 200, 45, 0.36)' : 'rgba(255, 45, 70, 0.22)';
            ctx.lineWidth = isLocked ? 2 : 1.2;
            ctx.setLineDash(isLocked ? [14, 8] : [6, 12]);
            ctx.lineDashOffset = this.animTime * 110;
            ctx.beginPath();
            ctx.moveTo(0, this.y);
            ctx.lineTo(warnX - 20, this.y);
            ctx.stroke();
            ctx.setLineDash([]);

            // Ambient radial beacon glow behind warning badge
            RenderHelpers.drawSoftGlow(
                ctx,
                warnX,
                this.y,
                isLocked ? 34 : 26,
                isLocked ? 'rgba(255, 204, 0, 0.42)' : 'rgba(255, 42, 68, 0.36)'
            );

            ctx.translate(warnX, this.y);
            ctx.scale(pulseScale, pulseScale);

            if (spriteManager.isAtlasReady()) {
                const row = isLocked ? 1 : 0;
                const col = Math.floor(this.animTime * (isLocked ? 16 : 10)) % 4;
                spriteManager.drawFrame(ctx, 'missile_warn', col, row, -22, -22, 44, 44, { smooth: false });
            } else {
                ctx.fillStyle = isLocked ? '#ffcc00' : '#ff2a44';
                ctx.beginPath();
                ctx.arc(0, 0, 17, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#0b101b';
                ctx.font = 'bold 20px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('!', 0, 1);
            }
        } else if (this.state === MissileState.FLYING) {
            ctx.translate(this.x, this.y);

            // Warm rocket exhaust illumination halo
            RenderHelpers.drawSoftGlow(ctx, 26, 0, 26, 'rgba(255, 145, 30, 0.48)');

            if (spriteManager.isAtlasReady()) {
                // Coaxial rotated thruster flame behind missile tail
                ctx.save();
                ctx.translate(18, 0);
                ctx.rotate(-Math.PI * 0.5);
                const flameCol = Math.floor(this.animTime * 32) % 4;
                spriteManager.drawFrame(ctx, 'jet_flame', flameCol, 0, -10, 0, 20, 32, { smooth: true, composite: 'lighter', alpha: 0.92 });
                ctx.restore();

                // Authentic spinning-fin red-nosed rocket sprite
                const mCol = Math.floor(this.animTime * 24) % 4;
                spriteManager.drawFrame(ctx, 'missile_rocket', mCol, 0, -24, -23, 46, 46, { smooth: false });
            } else {
                const flicker = Math.sin(this.animTime * 40) * 5;
                ctx.fillStyle = '#ff9900';
                ctx.beginPath();
                ctx.moveTo(16, -6);
                ctx.lineTo(36 + flicker, 0);
                ctx.lineTo(16, 6);
                ctx.closePath();
                ctx.fill();

                ctx.fillStyle = '#d4dde8';
                ctx.fillRect(-14, -7, 30, 14);
                ctx.fillStyle = '#e82e3f';
                ctx.beginPath();
                ctx.moveTo(-14, -7);
                ctx.lineTo(-26, 0);
                ctx.lineTo(-14, 7);
                ctx.closePath();
                ctx.fill();
            }
        }

        ctx.restore();
    }
}
