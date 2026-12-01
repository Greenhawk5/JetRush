import { Collision } from '../../engine/Collision.js';
import { RenderHelpers } from '../../engine/RenderHelpers.js';
import { VEHICLE_SPAWN_CONFIG } from '../../../shared/GameplayDefinitions.js';

export class VehiclePickup {
    constructor(x, y) {
        this.x = x;
        this.y = y;
        this.baseY = y;
        this.radius = VEHICLE_SPAWN_CONFIG.pickupRadius || 22.0;
        this.animTime = 0;
        this.active = true;
    }

    update(dt, stepDx) {
        if (!this.active) return;
        this.x -= stepDx;
        this.animTime += dt;
        if (this.x < -70) {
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
        const bobY = this.y + Math.sin(this.animTime * 4.2) * 5.0;
        const hueShift = (this.animTime * 110) % 360;

        ctx.save();
        ctx.translate(this.x, bobY);

        // Distinct prismatic radial beacon behind Vehicle Crate
        RenderHelpers.drawSoftGlow(ctx, 0, 0, this.radius + 18, `hsla(${hueShift.toFixed(0)}, 95%, 60%, 0.42)`, 'rgba(0,0,0,0)');

        // Orbiting holographic rings
        ctx.save();
        ctx.rotate(this.animTime * 2.2);
        ctx.strokeStyle = `hsl(${hueShift.toFixed(0)}, 95%, 65%)`;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([10, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, this.radius + 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Armored 40x40 vehicle crate body
        const s = 18;
        ctx.fillStyle = '#111c30';
        ctx.strokeStyle = '#ffd54f';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-s, -s, s * 2, s * 2, 6);
        else ctx.rect(-s, -s, s * 2, s * 2);
        ctx.fill();
        ctx.stroke();

        // Diagonal industrial caution bands
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(-s + 3, -s + 3, s * 2 - 6, 4.5);
        ctx.fillRect(-s + 3, s - 7.5, s * 2 - 6, 4.5);

        // Center glowing gear/vehicle emblem
        ctx.fillStyle = `hsl(${((hueShift + 180) % 360).toFixed(0)}, 95%, 68%)`;
        ctx.beginPath();
        ctx.arc(0, 0, 7.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#09101d';
        ctx.font = '900 10px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('V', 0, 0.8);

        ctx.restore();
    }
}

