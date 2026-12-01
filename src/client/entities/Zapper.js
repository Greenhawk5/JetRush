import { CONSTANTS } from '../config/constants.js';
import { Collision } from '../engine/Collision.js';
import { spriteManager } from '../engine/SpriteManager.js';
import { RenderHelpers } from '../engine/RenderHelpers.js';

export const ZapperType = {
    HORIZONTAL: 'HORIZONTAL',
    VERTICAL: 'VERTICAL',
    DIAGONAL: 'DIAGONAL',
    ROTATING: 'ROTATING'
};

export class Zapper {
    constructor(x, y, type = ZapperType.HORIZONTAL, length = 140) {
        this.x = x;
        this.y = y;
        this.type = type;
        this.length = length;
        this.angle = 0;
        this.angularVelocity = 1.2; // rad/s for rotating
        this.pulseTime = Math.random() * Math.PI * 2;
        this.radius = 8.0;
        this.active = true;
    }

    update(dt) {
        this.pulseTime += dt * 15;
        if (this.type === ZapperType.ROTATING) {
            this.angle += this.angularVelocity * dt;
        }
    }

    _getCurrentAngle() {
        if (this.type === ZapperType.HORIZONTAL) return 0;
        if (this.type === ZapperType.VERTICAL) return Math.PI / 2;
        if (this.type === ZapperType.DIAGONAL) return Math.PI / 4;
        if (this.type === ZapperType.ROTATING) return this.angle;
        return 0;
    }

    getEndpoints() {
        const halfLen = this.length / 2;
        const currentAngle = this._getCurrentAngle();
        const cos = Math.cos(currentAngle);
        const sin = Math.sin(currentAngle);
        return {
            x1: this.x - cos * halfLen,
            y1: this.y - sin * halfLen,
            x2: this.x + cos * halfLen,
            y2: this.y + sin * halfLen
        };
    }

    getCapsuleGeometry() {
        const { x1, y1, x2, y2 } = this.getEndpoints();
        const nodeRadius = 12.0;
        const isRotating = this.type === ZapperType.ROTATING;
        const sweepRadius = isRotating ? (this.length / 2 + nodeRadius) : 0;
        return {
            x1, y1, x2, y2,
            radius: this.radius,
            nodeRadius,
            isRotating,
            centerX: this.x,
            centerY: this.y,
            sweepRadius,
            length: this.length
        };
    }

    checkCollision(player) {
        if (!this.active) return false;
        const { x1, y1, x2, y2 } = this.getEndpoints();
        return Collision.capsuleVsBox(
            x1, y1, x2, y2,
            this.radius,
            player.x, player.y, player.width, player.height
        );
    }

    render(ctx) {
        if (!this.active) return;

        const isRotating = this.type === ZapperType.ROTATING;
        const angle = this._getCurrentAngle();
        const halfLen = this.length / 2;
        const primaryGlow = isRotating ? 'rgba(255, 105, 25, 0.34)' : 'rgba(255, 215, 45, 0.34)';
        const coreColor = isRotating ? '#ff6a1a' : '#ffcf24';
        const hotCore = '#fffbe0';

        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(angle);

        // 1. Ambient radial electrical aura around electrode orbs (no shadowBlur!)
        RenderHelpers.drawSoftGlow(ctx, -halfLen, 0, 26, primaryGlow);
        RenderHelpers.drawSoftGlow(ctx, halfLen, 0, 26, primaryGlow);

        // 2. Authentic animated crackling electric energy strip between nodes
        const beamRegion = isRotating ? 'zapper_beam_rot' : 'zapper_beam_gold';
        if (spriteManager.isAtlasReady()) {
            const reg = spriteManager.getRegion(beamRegion);
            if (reg) {
                const stripIdx = Math.floor(this.pulseTime * 0.9) % 4;
                const stripY = Math.min(reg.h - 26, stripIdx * 24);
                const flipArc = (Math.floor(this.pulseTime * 1.6) % 2) === 1;

                ctx.save();
                ctx.globalCompositeOperation = 'lighter';
                if (flipArc) ctx.scale(1, -1);
                spriteManager.drawRegionSubRect(
                    ctx,
                    beamRegion,
                    0,
                    stripY,
                    reg.w,
                    28,
                    -halfLen + 6,
                    -15,
                    Math.max(12, this.length - 12),
                    30,
                    true
                );
                ctx.restore();
            }
        }

        // High-contrast plasma spine + flickering lightning arcs matching exact capsule hitbox
        ctx.strokeStyle = primaryGlow;
        ctx.lineWidth = this.radius * 2 + 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-halfLen + 6, 0);
        ctx.lineTo(halfLen - 6, 0);
        ctx.stroke();

        ctx.strokeStyle = coreColor;
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        ctx.moveTo(-halfLen + 8, 0);
        ctx.lineTo(halfLen - 8, 0);
        ctx.stroke();

        const segs = Math.max(4, Math.floor(this.length / 22));
        ctx.strokeStyle = hotCore;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-halfLen + 8, 0);
        for (let i = 1; i < segs; i++) {
            const t = i / segs;
            const lx = -halfLen + 8 + t * (this.length - 16);
            const jitter = Math.sin(this.pulseTime * 2.1 + i * 2.7) * 5.2;
            ctx.lineTo(lx, jitter);
        }
        ctx.lineTo(halfLen - 8, 0);
        ctx.stroke();

        // 3. Authentic animated Zapper electrode orbs at exact endpoints (-halfLen, 0) & (+halfLen, 0)
        if (spriteManager.isAtlasReady()) {
            const orbFrame = 4 + (Math.floor(this.pulseTime * 0.65) % 4);
            const orbSize = 32;
            spriteManager.drawFrame(ctx, 'zapper_orbs', orbFrame, 0, -halfLen - orbSize * 0.5, -orbSize * 0.5, orbSize, orbSize, { smooth: false });
            spriteManager.drawFrame(ctx, 'zapper_orbs', ((orbFrame + 2) % 4) + 4, 0, halfLen - orbSize * 0.5, -orbSize * 0.5, orbSize, orbSize, { smooth: false });
        } else {
            this._drawNodeCapFallback(ctx, -halfLen, 0, coreColor);
            this._drawNodeCapFallback(ctx, halfLen, 0, coreColor);
        }

        // Rotating pivot hub indicator so players distinguish rotating zappers immediately
        if (isRotating) {
            ctx.fillStyle = '#1b2434';
            ctx.beginPath();
            ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#ff9838';
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.fillStyle = '#fff3c4';
            ctx.beginPath();
            ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
    }

    _drawNodeCapFallback(ctx, cx, cy, glowColor) {
        ctx.fillStyle = '#2c3547';
        ctx.beginPath();
        ctx.arc(cx, cy, 12.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#6c7c94';
        ctx.stroke();
        ctx.fillStyle = glowColor;
        ctx.beginPath();
        ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
        ctx.fill();
    }
}
