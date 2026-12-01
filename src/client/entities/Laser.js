import { CONSTANTS } from '../config/constants.js';
import { Collision } from '../engine/Collision.js';
import { spriteManager } from '../engine/SpriteManager.js';
import { RenderHelpers } from '../engine/RenderHelpers.js';

export const LaserState = {
    CHARGING: 'CHARGING',
    FIRING: 'FIRING',
    DISSIPATING: 'DISSIPATING',
    OFF: 'OFF'
};

export class Laser {
    constructor(y, beamHeight = 24) {
        this.y = y;
        this.beamHeight = beamHeight;
        this.state = LaserState.CHARGING;
        this.timer = 0;
        this.chargeDuration = 1.5;
        this.fireDuration = 2.2;
        this.fadeDuration = 0.3;
        this.active = true;
        this.pulse = 0;
        this.chargedSoundPlayed = false;
    }

    update(dt, audioManager) {
        if (!this.active) return;
        this.timer += dt;
        this.pulse += dt * 20;

        if (this.state === LaserState.CHARGING) {
            if (!this.chargedSoundPlayed) {
                this.chargedSoundPlayed = true;
                if (audioManager && audioManager.playLaserCharge) {
                    audioManager.playLaserCharge();
                }
            }
            if (this.timer >= this.chargeDuration) {
                this.state = LaserState.FIRING;
                this.timer = 0;
                if (audioManager && audioManager.playLaserStart) {
                    audioManager.playLaserStart();
                }
            }
        } else if (this.state === LaserState.FIRING) {
            if (this.timer >= this.fireDuration) {
                this.state = LaserState.DISSIPATING;
                this.timer = 0;
                if (audioManager && audioManager.playLaserStop) {
                    audioManager.playLaserStop();
                }
            }
        } else if (this.state === LaserState.DISSIPATING) {
            if (this.timer >= this.fadeDuration) {
                this.state = LaserState.OFF;
                this.active = false;
            }
        }
    }

    checkCollision(player) {
        if (this.state !== LaserState.FIRING || !this.active) return false;
        return Collision.AABBvsAABB(
            player.x, player.y, player.width, player.height,
            0, this.y - this.beamHeight / 2, CONSTANTS.VIEW_WIDTH, this.beamHeight
        );
    }

    render(ctx) {
        if (!this.active || this.state === LaserState.OFF) return;

        ctx.save();
        const W = CONSTANTS.VIEW_WIDTH;
        const halfH = this.beamHeight * 0.5;
        const animTime = this.pulse / 20;

        // 1. Beam Phase Visuals (drawn behind wall emitter pods)
        if (this.state === LaserState.CHARGING) {
            const prog = Math.min(1, this.timer / this.chargeDuration);
            if (prog < 0.65) {
                // Early sightline telegraph phase
                const alpha = 0.38 + 0.42 * Math.abs(Math.sin(this.pulse * 0.5));
                ctx.strokeStyle = `rgba(255, 50, 75, ${alpha.toFixed(2)})`;
                ctx.lineWidth = 2;
                ctx.setLineDash([12, 10]);
                ctx.lineDashOffset = -this.pulse * 5;
                ctx.beginPath();
                ctx.moveTo(30, this.y);
                ctx.lineTo(W - 30, this.y);
                ctx.stroke();
                ctx.setLineDash([]);
                RenderHelpers.drawSoftGlow(ctx, 28, this.y, 24, `rgba(255, 45, 70, ${(alpha * 0.45).toFixed(2)})`);
                RenderHelpers.drawSoftGlow(ctx, W - 28, this.y, 24, `rgba(255, 45, 70, ${(alpha * 0.45).toFixed(2)})`);
            } else {
                // Final high-energy charge lock-in phase
                const subProg = (prog - 0.65) / 0.35;
                const flicker = 0.72 + 0.28 * Math.sin(this.pulse * 2.8);
                ctx.strokeStyle = `rgba(255, 195, 50, ${(0.42 + 0.5 * subProg).toFixed(2)})`;
                ctx.lineWidth = 3 + subProg * 8;
                ctx.beginPath();
                ctx.moveTo(30, this.y);
                ctx.lineTo(W - 30, this.y);
                ctx.stroke();

                ctx.strokeStyle = `rgba(255, 255, 220, ${(0.88 * flicker).toFixed(2)})`;
                ctx.lineWidth = 2 + subProg * 2;
                ctx.beginPath();
                ctx.moveTo(30, this.y);
                ctx.lineTo(W - 30, this.y);
                ctx.stroke();

                const r = 34 * (1 - subProg * 0.42);
                RenderHelpers.drawSoftGlow(ctx, 30, this.y, r, 'rgba(255, 210, 80, 0.68)');
                RenderHelpers.drawSoftGlow(ctx, W - 30, this.y, r, 'rgba(255, 210, 80, 0.68)');
            }
        } else if (this.state === LaserState.FIRING) {
            const ripple = Math.sin(this.pulse * 2.8) * 2.5;
            const outerH = halfH * 2.2 + ripple;

            const bloomGrad = ctx.createLinearGradient(0, this.y - outerH, 0, this.y + outerH);
            bloomGrad.addColorStop(0, 'rgba(255, 20, 60, 0)');
            bloomGrad.addColorStop(0.28, 'rgba(255, 35, 70, 0.54)');
            bloomGrad.addColorStop(0.5, 'rgba(255, 110, 130, 0.94)');
            bloomGrad.addColorStop(0.72, 'rgba(255, 35, 70, 0.54)');
            bloomGrad.addColorStop(1, 'rgba(255, 20, 60, 0)');
            ctx.fillStyle = bloomGrad;
            ctx.fillRect(28, this.y - outerH, W - 56, outerH * 2);

            ctx.fillStyle = '#ff2442';
            ctx.fillRect(28, this.y - halfH, W - 56, this.beamHeight);

            const coreH = halfH * 0.72 + ripple * 0.4;
            ctx.fillStyle = '#fff5f7';
            ctx.fillRect(28, this.y - coreH * 0.5, W - 56, coreH);

            if (spriteManager.isAtlasReady()) {
                const blastFrame = Math.floor(animTime * 24) % 4;
                spriteManager.drawFrame(ctx, 'laser_blast', blastFrame, 0, 14, this.y - 26, 52, 52, { smooth: true, composite: 'lighter' });
                spriteManager.drawFrame(ctx, 'laser_blast', (blastFrame + 2) % 4, 0, W - 66, this.y - 26, 52, 52, { flipX: true, smooth: true, composite: 'lighter' });
            }
        } else if (this.state === LaserState.DISSIPATING) {
            const fade = Math.max(0, 1 - this.timer / this.fadeDuration);
            ctx.fillStyle = `rgba(255, 70, 90, ${(0.40 * fade).toFixed(2)})`;
            ctx.fillRect(28, this.y - halfH * 0.5 * fade, W - 56, halfH * fade);
        }

        // 2. Wall Emitter Pods (Authentic 3-phase animated sprites!)
        if (spriteManager.isAtlasReady()) {
            let emitterRow = 0;
            if (this.state === LaserState.CHARGING && this.timer > this.chargeDuration * 0.55) emitterRow = 1;
            else if (this.state === LaserState.FIRING) emitterRow = 2;
            const emitterCol = Math.floor(animTime * (this.state === LaserState.FIRING ? 18 : 10)) % 4;

            spriteManager.drawFrame(ctx, 'laser_emitters', emitterCol, emitterRow, -2, this.y - 20, 40, 40, { smooth: false });
            spriteManager.drawFrame(ctx, 'laser_emitters', emitterCol, emitterRow, W - 38, this.y - 20, 40, 40, { flipX: true, smooth: false });
        } else {
            ctx.fillStyle = '#313d54';
            ctx.fillRect(0, this.y - 16, 26, 32);
            ctx.fillRect(W - 26, this.y - 16, 26, 32);
            ctx.fillStyle = this.state === LaserState.FIRING ? '#ff2442' : '#ffaa00';
            ctx.fillRect(18, this.y - 8, 8, 16);
            ctx.fillRect(W - 26, this.y - 8, 8, 16);
        }

        ctx.restore();
    }
}
