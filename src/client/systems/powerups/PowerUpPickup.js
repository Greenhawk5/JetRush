import { Collision } from '../../engine/Collision.js';
import { RenderHelpers } from '../../engine/RenderHelpers.js';
import { PowerUpRegistry, PowerUpId } from './PowerUpRegistry.js';

export class PowerUpPickup {
    constructor(x, y, typeId) {
        const def = PowerUpRegistry.get(typeId);
        this.typeId = def ? def.id : PowerUpId.COIN_MAGNET;
        this.def = def || PowerUpRegistry.get(PowerUpId.COIN_MAGNET);
        this.x = x;
        this.y = y;
        this.baseY = y;
        this.radius = this.def.pickupRadius || 19.0;
        this.animTime = 0;
        this.active = true;
    }

    update(dt, stepDx) {
        if (!this.active) return;
        this.x -= stepDx;
        this.animTime += dt;
        if (this.x < -60) {
            this.active = false;
        }
    }

    checkCollision(box) {
        if (!this.active || !box) return false;
        return Collision.circleVsAABB(
            this.x, this.y, this.radius,
            box.x, box.y, box.width, box.height
        );
    }

    render(ctx) {
        if (!this.active) return;
        const bobY = this.y + Math.sin(this.animTime * 4.5) * 4.0;
        const pulse = 1.0 + Math.sin(this.animTime * 6.0) * 0.06;
        const def = this.def;

        ctx.save();
        ctx.translate(this.x, bobY);

        // Ambient halo glow
        RenderHelpers.drawSoftGlow(ctx, 0, 0, this.radius + 14, def.glow, 'rgba(0,0,0,0)');

        // Rotating dashed containment ring
        ctx.save();
        ctx.rotate(this.animTime * 1.9);
        ctx.strokeStyle = def.accent;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, this.radius + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Hexagonal armored tech badge
        ctx.scale(pulse, pulse);
        ctx.fillStyle = '#0d1628';
        ctx.strokeStyle = def.color;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const ang = (Math.PI / 3) * i - Math.PI / 6;
            const px = Math.cos(ang) * this.radius;
            const py = Math.sin(ang) * this.radius;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Crisp inner icon per power-up type
        this._drawSymbol(ctx, this.typeId, def);
        ctx.restore();
    }

    _drawSymbol(ctx, typeId, def) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (typeId === PowerUpId.COIN_MAGNET) {
            // U-shaped horseshoe magnet
            ctx.strokeStyle = '#ff3850';
            ctx.lineWidth = 4.2;
            ctx.beginPath();
            ctx.arc(0, -1, 7.5, Math.PI, 0, false);
            ctx.lineTo(7.5, 7);
            ctx.moveTo(-7.5, -1);
            ctx.lineTo(-7.5, 7);
            ctx.stroke();
            ctx.fillStyle = '#e2e8f0';
            ctx.fillRect(-9.6, 5.2, 4.2, 3.6);
            ctx.fillRect(5.4, 5.2, 4.2, 3.6);
        } else if (typeId === PowerUpId.ENERGY_SHIELD) {
            // Energy shield crest
            ctx.fillStyle = 'rgba(56, 189, 248, 0.32)';
            ctx.strokeStyle = def.accent;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(0, -10.5);
            ctx.lineTo(9.5, -6.5);
            ctx.lineTo(8.5, 2.5);
            ctx.quadraticCurveTo(0, 11.5, 0, 11.5);
            ctx.quadraticCurveTo(0, 11.5, -8.5, 2.5);
            ctx.lineTo(-9.5, -6.5);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(-1.4, -5.5, 2.8, 10.5);
            ctx.fillRect(-5.2, -1.6, 10.4, 2.8);
        } else if (typeId === PowerUpId.COIN_RUSH) {
            // Bold 2X gold coin emblem
            ctx.fillStyle = '#ffd700';
            ctx.beginPath();
            ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#141206';
            ctx.font = '900 10px monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('2X', 0, 0.8);
        } else if (typeId === PowerUpId.TIME_DILATION) {
            // Chronometer / hourglass clock face
            ctx.strokeStyle = def.accent;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(0, -5.8);
            ctx.moveTo(0, 0);
            ctx.lineTo(4.8, 2.6);
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
}

