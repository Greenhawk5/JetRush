import { CONSTANTS } from '../../config/constants.js';
import { RenderHelpers } from '../../engine/RenderHelpers.js';
import { PowerUpId, POWERUP_DEFS } from '../../../shared/GameplayDefinitions.js';

/**
 * Modular individual Power-up behavior handlers.
 * Simulation-affecting methods are 100% deterministic and mirrored identically in SimulationCore.js.
 */
export const PowerUpBehaviors = {
    [PowerUpId.COIN_MAGNET]: {
        applyToCoins(coins, targetBox, dt, particleSystem = null, animTime = 0) {
            const def = POWERUP_DEFS[PowerUpId.COIN_MAGNET];
            const radius = def.magnetRadius;
            const radiusSq = radius * radius;
            const tx = targetBox.x + targetBox.width * 0.5;
            const ty = targetBox.y + targetBox.height * 0.5;

            for (let i = 0; i < coins.length; i++) {
                const c = coins[i];
                if (!c.active) continue;
                // Strictly bounded to active gameplay viewport
                if (c.x < 0 || c.x > CONSTANTS.VIEW_WIDTH || c.y < CONSTANTS.CEILING_Y || c.y > CONSTANTS.FLOOR_Y) {
                    continue;
                }
                const dx = tx - c.x;
                const dy = ty - c.y;
                const distSq = dx * dx + dy * dy;
                if (distSq > 0.0001 && distSq <= radiusSq) {
                    const dist = Math.sqrt(distSq);
                    const pullSpeed = def.pullBaseSpeed + (1.0 - dist / radius) * def.pullBonusSpeed;
                    const step = Math.min(dist, pullSpeed * dt);
                    c.x += (dx / dist) * step;
                    c.y += (dy / dist) * step;
                    // Subtle visual-only attraction sparkle
                    if (particleSystem && particleSystem.spawn && ((i + Math.floor(animTime * 60)) % 9 === 0)) {
                        particleSystem.spawn(c.x, c.y, (dx / dist) * 60, (dy / dist) * 60, 0.16, 2.0, '#7cf4ff', 0, 'spark');
                    }
                }
            }
        },
        renderAura(ctx, box, animTime, ratio) {
            const cx = box.x + box.width * 0.5;
            const cy = box.y + box.height * 0.5;
            ctx.save();
            // Expanding inward-pull magnetic ripples
            for (let i = 0; i < 2; i++) {
                const phase = (animTime * 1.8 + i * 0.5) % 1.0;
                const r = 68 * (1.0 - phase) + 18;
                ctx.strokeStyle = `rgba(0, 229, 255, ${(phase * 0.45 * Math.min(1, ratio * 3)).toFixed(3)})`;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.stroke();
            }
            ctx.restore();
        }
    },

    [PowerUpId.ENERGY_SHIELD]: {
        renderAura(ctx, box, animTime, ratio) {
            const cx = box.x + box.width * 0.5;
            const cy = box.y + box.height * 0.5;
            const r = Math.max(box.width, box.height) * 0.72 + 4;
            const blink = ratio < 0.2 ? (0.45 + 0.55 * Math.abs(Math.sin(animTime * 24))) : 1.0;

            ctx.save();
            ctx.globalAlpha = blink;
            RenderHelpers.drawSoftGlow(ctx, cx, cy, r + 14, 'rgba(56, 189, 248, 0.34)', 'rgba(56, 189, 248, 0)');

            // Translucent protective energy dome
            ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
            ctx.strokeStyle = '#7dd3fc';
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Rotating hexagonal energy facets
            ctx.translate(cx, cy);
            ctx.rotate(animTime * 1.4);
            ctx.strokeStyle = 'rgba(186, 230, 253, 0.65)';
            ctx.lineWidth = 1.4;
            ctx.setLineDash([8, 6]);
            ctx.beginPath();
            ctx.arc(0, 0, r - 4, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
        }
    },

    [PowerUpId.COIN_RUSH]: {
        getCoinMultiplier() {
            return POWERUP_DEFS[PowerUpId.COIN_RUSH].coinMultiplier;
        },
        renderAura(ctx, box, animTime, ratio, activeCount = 1) {
            const cx = box.x + box.width * 0.5;
            const cy = box.y + box.height * 0.5;
            const baseR = Math.max(box.width, box.height) * 0.62 + (activeCount > 1 ? 6 : 0);
            ctx.save();
            RenderHelpers.drawSoftGlow(ctx, cx, cy, baseR + 12, 'rgba(255, 215, 0, 0.24)', 'rgba(255, 215, 0, 0)');
            ctx.strokeStyle = `rgba(255, 215, 0, ${(0.62 * Math.min(1, ratio * 3)).toFixed(3)})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(cx, cy, baseR + Math.sin(animTime * 10) * 2.5, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }
    },

    [PowerUpId.TIME_DILATION]: {
        getWorldTimeScale() {
            return POWERUP_DEFS[PowerUpId.TIME_DILATION].worldTimeScale;
        },
        renderWorldOverlay(ctx, animTime, ratio) {
            const alpha = 0.14 * Math.min(1, ratio * 4);
            ctx.save();
            // Subtle chromatic chrono-vignette along corridor top/bottom edges
            const grad = ctx.createLinearGradient(0, CONSTANTS.CEILING_Y, 0, CONSTANTS.FLOOR_Y);
            grad.addColorStop(0, `rgba(139, 92, 246, ${(alpha * 1.3).toFixed(3)})`);
            grad.addColorStop(0.25, 'rgba(139, 92, 246, 0)');
            grad.addColorStop(0.75, 'rgba(139, 92, 246, 0)');
            grad.addColorStop(1, `rgba(168, 85, 247, ${(alpha * 1.3).toFixed(3)})`);
            ctx.fillStyle = grad;
            ctx.fillRect(0, CONSTANTS.CEILING_Y, CONSTANTS.VIEW_WIDTH, CONSTANTS.PLAYABLE_HEIGHT);
            ctx.restore();
        },
        renderAura(ctx, box, animTime, ratio, activeCount = 1) {
            const cx = box.x + box.width * 0.5;
            const cy = box.y + box.height * 0.5;
            const r = Math.max(box.width, box.height) * 0.72 + (activeCount > 1 ? 14 : 6);
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(-animTime * 2.2);
            ctx.strokeStyle = `rgba(192, 132, 252, ${(0.76 * Math.min(1, ratio * 3)).toFixed(3)})`;
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 6]);
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
        }
    }
};

