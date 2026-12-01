import { CONSTANTS } from '../../config/constants.js';
import { RenderHelpers } from '../../engine/RenderHelpers.js';
import { VehicleId, VEHICLE_DEFS } from '../../../shared/GameplayDefinitions.js';

/**
 * High-contrast Jet Rush REBORN Canvas 2D renderer for all 5 confirmed vehicles.
 * Shared between live gameplay AND centered Shop/Hangar showcase previews.
 */
export class VehicleRenderer {
    static getPreviewVisualBounds(vehicleId, options = {}) {
        switch (vehicleId) {
            case VehicleId.SAM:
                return { x: -34, y: -48, w: 86, h: 92 };
            case VehicleId.BAD_AS_HOG:
                return { x: -38, y: -28, w: 80, h: 54 };
            case VehicleId.LIL_STOMPER:
                return { x: -32, y: -38, w: 66, h: 78 };
            case VehicleId.PROFIT_BIRD:
                return { x: -34, y: -32, w: 72, h: 56 };
            case VehicleId.MR_CUDDLES:
                // Compact card preview keeps serpent majestically legible; full inspector shows extended tail + flame
                if (options && options.compactCard) {
                    return { x: -72, y: -32, w: 148, h: 60 };
                }
                return { x: -94, y: -32, w: 186, h: 62 };
            default:
                return { x: -32, y: -32, w: 64, h: 64 };
        }
    }

    static render(ctx, vehicle, animTime = 0, options = {}) {
        if (!vehicle) return;
        const cx = vehicle.x + vehicle.width * 0.5;
        const cy = vehicle.y + vehicle.height * 0.5;
        const altitude = Math.max(0, CONSTANTS.FLOOR_Y - (vehicle.y + vehicle.height));

        // Ground contact shadow
        if (!options.isPreview) {
            RenderHelpers.drawContactShadow(ctx, cx, CONSTANTS.FLOOR_Y, vehicle.width * 0.52, altitude, 380);
        }

        ctx.save();
        if (options.alpha !== undefined) ctx.globalAlpha = options.alpha;
        ctx.translate(cx, cy);
        if (options.scalePulse && options.scalePulse !== 1.0) {
            ctx.scale(options.scalePulse, options.scalePulse);
        }
        ctx.rotate(vehicle.rotation || 0);
        if (options.flashWhite) {
            ctx.filter = 'brightness(1.85)';
        }

        switch (vehicle.id) {
            case VehicleId.SAM:
                this._drawSam(ctx, vehicle, animTime);
                break;
            case VehicleId.BAD_AS_HOG:
                this._drawBadAsHog(ctx, vehicle, animTime);
                break;
            case VehicleId.LIL_STOMPER:
                this._drawLilStomper(ctx, vehicle, animTime);
                break;
            case VehicleId.PROFIT_BIRD:
                this._drawProfitBird(ctx, vehicle, animTime);
                break;
            case VehicleId.MR_CUDDLES:
                this._drawMrCuddles(ctx, vehicle, animTime, options);
                break;
        }
        ctx.restore();
    }

    static renderPreview(ctx, vehicleId, rect, animTime = 0, options = {}) {
        const def = VEHICLE_DEFS[vehicleId];
        if (!def) return;
        const compactCard = Boolean(options && options.compactCard);
        const padRatio = (options && options.paddingRatio !== undefined) ? options.paddingRatio : 0.10;
        const vb = this.getPreviewVisualBounds(vehicleId, { compactCard });
        const padX = Math.max(6, rect.w * padRatio);
        const padY = Math.max(6, rect.h * padRatio);
        const availW = Math.max(12, rect.w - padX * 2);
        const availH = Math.max(12, rect.h - padY * 2);
        const scale = Math.min(availW / vb.w, availH / vb.h);
        const cx = rect.x + rect.w * 0.5;
        const cy = rect.y + rect.h * 0.5;
        const artCx = vb.x + vb.w * 0.5;
        const artCy = vb.y + vb.h * 0.5;

        const mock = {
            id: vehicleId,
            def,
            width: def.width,
            height: def.height,
            x: -def.width * 0.5,
            y: -def.height * 0.5,
            hp: def.maxHp,
            maxHp: def.maxHp,
            grounded: true,
            rotation: 0,
            animTime,
            runCycle: animTime * 8,
            armRaised: vehicleId === VehicleId.SAM ? (0.45 + Math.sin(animTime * 2.8) * 0.45) : 0,
            suspensionCompress: 0,
            wheelSpin: animTime * 18,
            isHovering: vehicleId === VehicleId.LIL_STOMPER && Math.sin(animTime * 3) > 0,
            stompShockTimer: 0,
            flapAnimTimer: vehicleId === VehicleId.PROFIT_BIRD ? (Math.abs(Math.sin(animTime * 6)) * 0.24) : 0,
            beakOpenTimer: vehicleId === VehicleId.PROFIT_BIRD ? (Math.sin(animTime * 5) > 0.35 ? 0.18 : 0) : 0,
            goldShowerPulseTimer: vehicleId === VehicleId.PROFIT_BIRD ? 0.5 : 0,
            jawOpen: vehicleId === VehicleId.MR_CUDDLES ? (0.52 + Math.sin(animTime * 4) * 0.35) : 0,
            isBreathingFire: vehicleId === VehicleId.MR_CUDDLES,
            tailY: [-19, -15, -22, -17, -21, -16, -20]
        };

        ctx.save();
        ctx.translate(cx - artCx * scale, cy - artCy * scale);
        ctx.scale(scale, scale);
        this.render(ctx, mock, animTime, { isPreview: true, compactCard });
        ctx.restore();
    }

    static _drawSam(ctx, v, animTime) {
        const ink = '#090e18';
        const stride = Math.sin(v.runCycle || 0) * 8;
        const bob = Math.abs(Math.sin(v.runCycle || 0)) * -2.5;
        const arm = v.armRaised || 0;

        ctx.strokeStyle = ink;
        ctx.lineWidth = 2;

        // Back articulated steel leg
        ctx.fillStyle = '#334155';
        ctx.fillRect(-16 - stride * 0.6, 12, 14, 28);
        ctx.strokeRect(-16 - stride * 0.6, 12, 14, 28);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(-20 - stride * 0.6, 33, 24, 8);
        ctx.strokeRect(-20 - stride * 0.6, 33, 24, 8);

        // Front heavy mechanical leg
        ctx.fillStyle = '#475569';
        ctx.fillRect(-2 + stride * 0.6, 12, 15, 28);
        ctx.strokeRect(-2 + stride * 0.6, 12, 15, 28);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(-5 + stride * 0.6, 33, 25, 8);
        ctx.strokeRect(-5 + stride * 0.6, 33, 25, 8);

        // Heavy armored torso cockpit
        ctx.save();
        ctx.translate(0, bob);
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-28, -32, 52, 48, 8);
        else ctx.rect(-28, -32, 52, 48);
        ctx.fill();
        ctx.stroke();

        // Gunmetal upper armor plating + caution stripes
        ctx.fillStyle = '#334155';
        ctx.fillRect(-26, -30, 48, 13);
        ctx.strokeRect(-26, -30, 48, 13);

        // Cockpit glass + pilot silhouette
        ctx.fillStyle = '#0ea5e9';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-2, -25, 22, 18, 5);
        else ctx.rect(-2, -25, 22, 18);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(2, -22, 12, 4);

        // Armor HP indicator pips (3 pips)
        for (let p = 0; p < (v.maxHp || 3); p++) {
            ctx.fillStyle = p < (v.hp || 0) ? '#22c55e' : '#1e293b';
            ctx.fillRect(-22 + p * 8, -11, 6, 4);
        }

        // Articulated Heavy Deflection Shield Arm (pivots from low carry to high missile-block guard!)
        ctx.save();
        ctx.translate(8, -2);
        const armAngle = 0.55 - arm * 1.48; // Low forward (+0.55 rad) -> High upright guard (-0.93 rad)
        ctx.rotate(armAngle);

        // Hydraulic forearm boom
        ctx.fillStyle = '#64748b';
        ctx.fillRect(0, -7, 26, 14);
        ctx.strokeRect(0, -7, 26, 14);

        // Massive riot-shield fist plate
        const isBlocking = arm >= 0.45;
        ctx.fillStyle = isBlocking ? '#fbbf24' : '#d97706';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(22, -16, 16, 36, 4);
        else ctx.rect(22, -16, 16, 36);
        ctx.fill();
        ctx.stroke();

        // Active cyan deflection energy rim when arm is raised!
        if (isBlocking) {
            RenderHelpers.drawSoftGlow(ctx, 34, 2, 26, 'rgba(0, 229, 255, 0.48)', 'rgba(0,0,0,0)');
            ctx.strokeStyle = '#00e5ff';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(39, -15);
            ctx.lineTo(39, 19);
            ctx.stroke();
        }
        ctx.restore();
        ctx.restore();
    }

    static _drawBadAsHog(ctx, v, animTime) {
        const ink = '#090e18';
        const squash = (v.suspensionCompress || 0) * 6;
        const spin = v.wheelSpin || 0;

        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.8;

        // Rear & Front Chopper Wheels
        for (const wx of [-22, 22]) {
            ctx.save();
            ctx.translate(wx, 12);
            ctx.fillStyle = '#111827';
            ctx.beginPath();
            ctx.arc(0, 0, 11.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#cbd5e1';
            ctx.beginPath();
            ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.rotate(spin);
            ctx.strokeStyle = '#64748b';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(-5, 0); ctx.lineTo(5, 0);
            ctx.moveTo(0, -5); ctx.lineTo(0, 5);
            ctx.stroke();
            ctx.restore();
        }

        // Sprung motorcycle chassis
        ctx.save();
        ctx.translate(0, squash);

        // Twin chrome exhaust pipes + blue-amber flame
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(-34, 4, 18, 5);
        ctx.strokeRect(-34, 4, 18, 5);
        const exhaustLen = 8 + Math.sin(animTime * 42) * 4;
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.moveTo(-34, 4.5);
        ctx.lineTo(-34 - exhaustLen, 6.5);
        ctx.lineTo(-34, 8.5);
        ctx.closePath();
        ctx.fill();

        // Crimson chopper frame & fuel tank
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.moveTo(-24, 6);
        ctx.lineTo(-10, -10);
        ctx.lineTo(14, -10);
        ctx.lineTo(24, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Front fork & headlamp
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(10, -14);
        ctx.lineTo(22, 12 - squash);
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(20, -8, 4.2, 0, Math.PI * 2);
        ctx.fill();

        // Pilot helmet + torso riding low
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.6;
        ctx.fillStyle = '#1e3a5f';
        ctx.fillRect(-10, -18, 14, 12);
        ctx.strokeRect(-10, -18, 14, 12);
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(-1, -22, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#00e5ff';
        ctx.fillRect(1, -24, 5, 3.5);

        // Forward-mounted double-barrel shotgun
        ctx.fillStyle = '#334155';
        ctx.fillRect(6, -15, 22, 5.5);
        ctx.strokeRect(6, -15, 22, 5.5);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(26, -14.5, 3, 4.5);
        ctx.restore();
    }

    static _drawLilStomper(ctx, v, animTime) {
        const ink = '#090e18';
        const stride = v.grounded ? Math.sin(v.runCycle || 0) * 7 : 4;
        const bob = v.grounded ? Math.abs(Math.sin(v.runCycle || 0)) * -2.2 : 0;

        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.8;

        // Expanding ground stomp shockwave ring
        if (v.stompShockTimer > 0) {
            const t = 1 - v.stompShockTimer / 0.34;
            ctx.save();
            ctx.strokeStyle = `rgba(134, 239, 172, ${(1 - t).toFixed(2)})`;
            ctx.lineWidth = 4 * (1 - t) + 1;
            ctx.beginPath();
            ctx.ellipse(0, 32, 22 + t * 58, 6 + t * 10, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }

        // Hover jetpack flame under mech chassis
        if (v.isHovering) {
            const flen = 22 + Math.sin(animTime * 45) * 6;
            RenderHelpers.drawSoftGlow(ctx, -4, 24, 24, 'rgba(34, 197, 94, 0.45)', 'rgba(0,0,0,0)');
            ctx.fillStyle = '#4ade80';
            ctx.beginPath();
            ctx.moveTo(-12, 16);
            ctx.lineTo(-4, 16 + flen);
            ctx.lineTo(4, 16);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.moveTo(-6, 16);
            ctx.lineTo(-4, 16 + flen * 0.55);
            ctx.lineTo(-2, 16);
            ctx.closePath();
            ctx.fill();
        }

        // Articulated heavy hydraulic legs
        ctx.fillStyle = '#15803d';
        ctx.fillRect(-14 - stride * 0.6, 10, 11, 22);
        ctx.strokeRect(-14 - stride * 0.6, 10, 11, 22);
        ctx.fillStyle = '#166534';
        ctx.fillRect(-17 - stride * 0.6, 27, 19, 7);
        ctx.strokeRect(-17 - stride * 0.6, 27, 19, 7);

        ctx.fillStyle = '#22c55e';
        ctx.fillRect(2 + stride * 0.6, 10, 11, 22);
        ctx.strokeRect(2 + stride * 0.6, 10, 11, 22);
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(0 + stride * 0.6, 27, 20, 7);
        ctx.strokeRect(0 + stride * 0.6, 27, 20, 7);

        // Armored bipedal torso + shoulder pod
        ctx.save();
        ctx.translate(0, bob);
        ctx.fillStyle = '#16a34a';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-22, -28, 44, 40, 8);
        else ctx.rect(-22, -28, 44, 40);
        ctx.fill();
        ctx.stroke();

        // Metallic dorsal armor + cockpit dome
        ctx.fillStyle = '#334155';
        ctx.fillRect(-20, -33, 18, 9);
        ctx.strokeRect(-20, -33, 18, 9);
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-2, -22, 20, 16, 5);
        else ctx.rect(-2, -22, 20, 16);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(2, -19, 11, 4);

        // Heavy hydraulic front clamp arm
        ctx.fillStyle = '#64748b';
        ctx.fillRect(10, -2, 16, 8);
        ctx.strokeRect(10, -2, 16, 8);
        ctx.restore();
    }

    static _drawRiderInSaddle(ctx, sx, sy, helmetColor = '#e2e8f0', visorColor = '#00e5ff') {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.strokeStyle = '#090e18';
        ctx.lineWidth = 1.5;
        // Seated torso jacket + harness strap
        ctx.fillStyle = '#1e3a5f';
        ctx.fillRect(-5, -6, 10, 10);
        ctx.strokeRect(-5, -6, 10, 10);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(-2, -6, 3, 10);
        // Pilot helmet + cyan flight visor
        ctx.fillStyle = helmetColor;
        ctx.beginPath();
        ctx.arc(0, -11, 5.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = visorColor;
        ctx.fillRect(1, -13, 4.8, 3.2);
        ctx.restore();
    }

    static _drawProfitBird(ctx, v, animTime) {
        const ink = '#090e18';
        const flapPhase = v.flapAnimTimer > 0
            ? Math.sin((v.flapAnimTimer / 0.24) * Math.PI)
            : Math.sin(animTime * 6) * 0.14;
        const beakOpen = v.beakOpenTimer > 0 ? Math.min(1, v.beakOpenTimer / 0.18) : 0;

        // Subtle golden shower aura shimmer when Golden Trail triggers
        if (v.goldShowerPulseTimer > 0) {
            RenderHelpers.drawSoftGlow(ctx, 2, 0, 38, 'rgba(251, 191, 36, 0.34)', 'rgba(251, 191, 36, 0)');
        }

        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.8;

        // Pilot seated in gilded back saddle (VehicleBirdData.xml seat position)
        this._drawRiderInSaddle(ctx, -6, -11, '#f8fafc', '#00e5ff');

        // Tail feathers
        ctx.fillStyle = '#059669';
        ctx.beginPath();
        ctx.moveTo(-19, -4);
        ctx.lineTo(-33, -11);
        ctx.lineTo(-27, 0);
        ctx.lineTo(-33, 9);
        ctx.lineTo(-19, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Gilded mechanical bird fuselage
        ctx.fillStyle = '#10b981';
        ctx.beginPath();
        ctx.ellipse(0, 0, 23, 17, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Golden coin-vault belly band & crest plume
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.ellipse(0, 6.5, 17.5, 9, 0, 0, Math.PI);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(4, -16);
        ctx.lineTo(12, -23);
        ctx.lineTo(14, -14);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Dollar / Coin crest emblem on flank
        ctx.fillStyle = '#fef08a';
        ctx.font = '900 11px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('$', -2, 2);

        // Articulated chomping golden beak (upper + lower jaw animate when eating coins!)
        ctx.save();
        ctx.translate(20, -2);
        ctx.rotate(-beakOpen * 0.28);
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(0, -5);
        ctx.lineTo(16, 0);
        ctx.lineTo(0, 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.translate(20, 2);
        ctx.rotate(beakOpen * 0.34);
        ctx.fillStyle = '#d97706';
        ctx.beginPath();
        ctx.moveTo(0, -1);
        ctx.lineTo(13, 1);
        ctx.lineTo(0, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // Cybernetic ruby eye
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(12, -6, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(13.5, -6, 2.1, 0, Math.PI * 2);
        ctx.fill();

        // Articulated flapping mechanical wing
        ctx.save();
        ctx.translate(-3, -1);
        ctx.rotate(-0.38 + flapPhase * 1.18);
        ctx.fillStyle = '#34d399';
        ctx.beginPath();
        ctx.moveTo(-14, -4);
        ctx.lineTo(9, -8);
        ctx.lineTo(5, 14);
        ctx.lineTo(-16, 10);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    static _drawMrCuddles(ctx, v, animTime, options = {}) {
        const ink = '#090e18';
        const jaw = v.jawOpen || 0;
        const compact = Boolean(options && options.compactCard);

        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.8;

        // 7-Segment Articulated Sinuous Serpent Body trailing behind head (compact 5 in narrow card art)
        const baseY = v.y || 0;
        const rawTail = v.tailY || [baseY, baseY, baseY, baseY, baseY, baseY, baseY];
        const segCount = compact ? Math.min(5, rawTail.length) : rawTail.length;
        const segSpacing = compact ? 10.2 : 10.6;
        for (let s = segCount - 1; s >= 0; s--) {
            const sx = -15 - (s + 1) * segSpacing;
            const sy = Math.max(-24, Math.min(24, (rawTail[s] - baseY) * 0.44 + Math.sin(animTime * 9.5 - s * 0.72) * 3.4));
            const r = Math.max(4.5, 11.8 - s * 1.05);
            ctx.fillStyle = s % 2 === 0 ? '#dc2626' : '#ea580c';
            ctx.beginPath();
            ctx.arc(sx, sy, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            // Dorsal gold energy spine
            ctx.fillStyle = '#fbbf24';
            ctx.beginPath();
            ctx.moveTo(sx - 3, sy - r);
            ctx.lineTo(sx + 1, sy - r - Math.max(3.5, 6.2 - s * 0.4));
            ctx.lineTo(sx + 5, sy - r);
            ctx.closePath();
            ctx.fill();
            // Glowing ember belly scale on front segments
            if (s < 3) {
                ctx.fillStyle = '#fde047';
                ctx.beginPath();
                ctx.arc(sx, sy + r * 0.48, r * 0.36, 0, Math.PI);
                ctx.fill();
            }
        }

        // Pilot seated on armored dragon saddle behind horns (APK dragonBodySaddle)
        this._drawRiderInSaddle(ctx, -10, -14, '#fef08a', '#00e5ff');

        // Continuous fire-breathing cone when holding to dive & scorch!
        if (v.isBreathingFire || jaw > 0.22) {
            const fLen = (compact ? 26 : 36) + jaw * (compact ? 20 : 32) + Math.sin(animTime * 48) * 6;
            ctx.save();
            ctx.translate(20, 4);
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = 'rgba(255, 75, 10, 0.76)';
            ctx.beginPath();
            ctx.moveTo(0, -4);
            ctx.lineTo(fLen, -14 - jaw * 6);
            ctx.lineTo(fLen + 9, 5);
            ctx.lineTo(fLen, 18 + jaw * 6);
            ctx.lineTo(0, 6);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = 'rgba(255, 232, 105, 0.92)';
            ctx.beginPath();
            ctx.moveTo(0, -2);
            ctx.lineTo(fLen * 0.68, -7);
            ctx.lineTo(fLen * 0.74, 8);
            ctx.lineTo(0, 4);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }

        // Armored cyber-dragon head + flared cheek crest
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-18, -15, 36, 21, 6);
        else ctx.rect(-18, -15, 36, 21);
        ctx.fill();
        ctx.stroke();

        // Swept golden twin horns
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(-6, -14);
        ctx.lineTo(-22, -26);
        ctx.lineTo(1, -14);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Hinged lower mechanical jaw (rotates open synchronously with dive fire breath!)
        ctx.save();
        ctx.translate(4, 4);
        ctx.rotate(jaw * 0.58);
        ctx.fillStyle = '#b91c1c';
        ctx.fillRect(-4, 0, 22, 8);
        ctx.strokeRect(-4, 0, 22, 8);
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(2, -3, 3, 3);
        ctx.fillRect(9, -3, 3, 3);
        ctx.fillRect(15, -3, 3, 3);
        ctx.restore();

        // Glowing nostril ember & fierce golden dragon eye
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.arc(15, -3, 1.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(7, -7, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#090e18';
        ctx.fillRect(8, -9, 2, 4);
    }
}
