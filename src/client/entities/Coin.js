import { Collision } from '../engine/Collision.js';
import { spriteManager } from '../engine/SpriteManager.js';

export const CoinType = {
    STANDARD: 'STANDARD',
    VOLT_CELL: 'VOLT_CELL',
    ARVAN_CHIP: 'ARVAN_CHIP',
    EDGE_CREST: 'EDGE_CREST'
};

const COIN_VISUAL_SPEC = {
    [CoinType.STANDARD]: {
        spriteRegion: 'coin_gold',
        frames: 8,
        animSpeed: 1.75,
        drawW: 20,
        drawH: 24,
        primaryColor: '#ffd700',
        borderColor: '#b8860b',
        highlightColor: '#fff6b0'
    },
    [CoinType.VOLT_CELL]: {
        spriteRegion: 'coin_volt',
        frames: 4,
        animSpeed: 1.4,
        drawW: 26,
        drawH: 26,
        primaryColor: '#00e5ff',
        borderColor: '#007799',
        highlightColor: '#e0ffff'
    },
    [CoinType.ARVAN_CHIP]: {
        spriteRegion: 'coin_chip',
        frames: 4,
        animSpeed: 1.25,
        drawW: 26,
        drawH: 26,
        primaryColor: '#ffcc00',
        borderColor: '#996600',
        highlightColor: '#fff8c4'
    },
    [CoinType.EDGE_CREST]: {
        spriteRegion: 'coin_crest',
        frames: 8,
        animSpeed: 1.4,
        drawW: 26,
        drawH: 26,
        primaryColor: '#00e5ff',
        borderColor: '#006e99',
        highlightColor: '#b8fbff'
    }
};

export class Coin {
    constructor(x, y, type = CoinType.STANDARD) {
        this.x = x;
        this.y = y;
        this.baseY = y;
        this.type = type;
        this.active = true;
        this.spinTimer = (x * 0.05 + y * 0.08) % (Math.PI * 2); // Deterministic phase based on position

        switch (type) {
            case CoinType.VOLT_CELL:
                this.radius = 11.0;
                this.value = 3;
                break;
            case CoinType.ARVAN_CHIP:
                this.radius = 12.0;
                this.value = 5;
                break;
            case CoinType.EDGE_CREST:
                this.radius = 14.0;
                this.value = 10;
                break;
            case CoinType.STANDARD:
            default:
                this.type = CoinType.STANDARD;
                this.radius = 10.0;
                this.value = 1;
                break;
        }
    }

    update(dt) {
        this.spinTimer += dt * 8;
    }

    checkCollision(player) {
        if (!this.active) return false;
        return Collision.circleVsAABB(
            this.x, this.y, this.radius,
            player.x, player.y, player.width, player.height
        );
    }

    render(ctx) {
        if (!this.active) return;

        const spec = COIN_VISUAL_SPEC[this.type] || COIN_VISUAL_SPEC[CoinType.STANDARD];
        const hoverY = this.y + Math.sin(this.spinTimer * 0.45) * 1.4;

        if (spriteManager.isAtlasReady()) {
            const frame = Math.floor(Math.abs(this.spinTimer) * spec.animSpeed) % spec.frames;

            // Subtle non-blurred ambient halo for high-value branded tiers
            if (this.type !== CoinType.STANDARD) {
                const pulse = 0.20 + 0.14 * Math.sin(this.spinTimer * 0.9);
                ctx.save();
                ctx.fillStyle = this.type === CoinType.ARVAN_CHIP
                    ? `rgba(255, 210, 60, ${pulse.toFixed(2)})`
                    : `rgba(0, 229, 255, ${pulse.toFixed(2)})`;
                ctx.beginPath();
                ctx.arc(this.x, hoverY, this.radius + 4, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }

            spriteManager.drawFrame(
                ctx,
                spec.spriteRegion,
                frame,
                0,
                this.x - spec.drawW * 0.5,
                hoverY - spec.drawH * 0.5,
                spec.drawW,
                spec.drawH,
                { smooth: false }
            );
            return;
        }

        // Crisp stylized fallback when atlas is not yet decoded or running headless
        const scaleX = Math.max(0.24, Math.abs(Math.cos(this.spinTimer)));
        ctx.save();
        ctx.translate(this.x, hoverY);
        ctx.scale(scaleX, 1.0);

        ctx.fillStyle = spec.primaryColor;
        ctx.beginPath();
        ctx.arc(0, 0, this.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = spec.borderColor;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = spec.highlightColor;
        ctx.beginPath();
        ctx.arc(-this.radius * 0.25, -this.radius * 0.25, this.radius * 0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}
