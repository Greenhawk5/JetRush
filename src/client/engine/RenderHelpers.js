// Reusable stylized 2D sci-fi Canvas rendering helpers (Jet Rush v1.6.0)
// Keeps drawing crisp, consistent, and fast without expensive per-entity shadowBlur overhead.
export const RenderHelpers = {
    roundedRectPath(ctx, x, y, w, h, r = 6) {
        const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
        ctx.beginPath();
        ctx.moveTo(x + rad, y);
        ctx.lineTo(x + w - rad, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
        ctx.lineTo(x + w, y + h - rad);
        ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
        ctx.lineTo(x + rad, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
        ctx.lineTo(x, y + rad);
        ctx.quadraticCurveTo(x, y, x + rad, y);
        ctx.closePath();
    },

    chamferRectPath(ctx, x, y, w, h, cut = 8) {
        const c = Math.max(0, Math.min(cut, w * 0.4, h * 0.4));
        ctx.beginPath();
        ctx.moveTo(x + c, y);
        ctx.lineTo(x + w - c, y);
        ctx.lineTo(x + w, y + c);
        ctx.lineTo(x + w, y + h - c);
        ctx.lineTo(x + w - c, y + h);
        ctx.lineTo(x + c, y + h);
        ctx.lineTo(x, y + h - c);
        ctx.lineTo(x, y + c);
        ctx.closePath();
    },

    drawSciFiPanel(ctx, x, y, w, h, opts = {}) {
        const {
            fillTop = 'rgba(18, 26, 42, 0.92)',
            fillBottom = 'rgba(11, 16, 28, 0.96)',
            borderColor = '#2a3a56',
            accentColor = null,
            accentSide = 'left',
            radius = 8,
            borderWidth = 1.4,
            topGloss = true
        } = opts;

        ctx.save();
        this.roundedRectPath(ctx, x, y, w, h, radius);
        const grad = ctx.createLinearGradient(x, y, x, y + h);
        grad.addColorStop(0, fillTop);
        grad.addColorStop(1, fillBottom);
        ctx.fillStyle = grad;
        ctx.fill();

        if (topGloss) {
            ctx.save();
            ctx.clip();
            const gloss = ctx.createLinearGradient(x, y, x, y + Math.min(34, h * 0.45));
            gloss.addColorStop(0, 'rgba(255, 255, 255, 0.065)');
            gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = gloss;
            ctx.fillRect(x, y, w, Math.min(34, h * 0.45));

            if (accentColor) {
                ctx.fillStyle = accentColor;
                if (accentSide === 'top') {
                    ctx.fillRect(x, y, w, 3);
                } else if (accentSide === 'right') {
                    ctx.fillRect(x + w - 4, y, 4, h);
                } else {
                    ctx.fillRect(x, y, 4, h);
                }
            }
            ctx.restore();
        }

        this.roundedRectPath(ctx, x, y, w, h, radius);
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = borderWidth;
        ctx.stroke();
        ctx.restore();
    },

    drawActionButton(ctx, x, y, w, h, opts = {}) {
        const {
            topColor = '#2eeeff',
            bottomColor = '#00a8d6',
            borderColor = '#8ff6ff',
            radius = 8,
            glowColor = 'rgba(0, 229, 255, 0.25)'
        } = opts;

        ctx.save();
        if (glowColor) {
            ctx.fillStyle = glowColor;
            this.roundedRectPath(ctx, x - 3, y - 2, w + 6, h + 5, radius + 2);
            ctx.fill();
        }

        this.roundedRectPath(ctx, x, y, w, h, radius);
        const grad = ctx.createLinearGradient(x, y, x, y + h);
        grad.addColorStop(0, topColor);
        grad.addColorStop(1, bottomColor);
        ctx.fillStyle = grad;
        ctx.fill();

        // Crisp metallic upper highlight bevel
        ctx.save();
        ctx.clip();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.fillRect(x, y, w, Math.max(2, h * 0.36));
        ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
        ctx.fillRect(x, y + h - 3, w, 3);
        ctx.restore();

        this.roundedRectPath(ctx, x, y, w, h, radius);
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
    },

    drawContactShadow(ctx, cx, floorY, baseRadiusX, altitude = 0, maxAltitude = 360) {
        const norm = Math.max(0, Math.min(1, 1 - altitude / maxAltitude));
        const rx = Math.max(4, baseRadiusX * (0.45 + 0.55 * norm));
        const ry = Math.max(1.8, rx * 0.22);
        const alpha = 0.08 + 0.34 * norm * norm;
        ctx.save();
        ctx.fillStyle = `rgba(4, 7, 14, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(cx, floorY + 1, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    },

    drawSoftGlow(ctx, cx, cy, radius, innerColor, outerColor = 'rgba(0,0,0,0)') {
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
        grad.addColorStop(0, innerColor);
        grad.addColorStop(1, outerColor);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
    },

    /**
     * Wrap text into lines fitting within maxWidth using ctx.measureText().
     * Supports English, Persian RTL, and long single tokens safely.
     * @param {CanvasRenderingContext2D} ctx
     * @param {string} text
     * @param {number} maxWidth
     * @param {number} [maxLines=0] 0 = unlimited
     * @returns {string[]}
     */
    wrapTextLines(ctx, text, maxWidth, maxLines = 0) {
        const raw = String(text || '').replace(/\s+/g, ' ').trim();
        if (!raw) return [];
        const words = raw.split(' ');
        const lines = [];
        let current = '';

        for (const word of words) {
            const candidate = current ? `${current} ${word}` : word;
            if (ctx.measureText(candidate).width <= maxWidth) {
                current = candidate;
                continue;
            }
            if (current) {
                lines.push(current);
                if (maxLines > 0 && lines.length >= maxLines) return lines;
                current = '';
            }
            if (ctx.measureText(word).width <= maxWidth) {
                current = word;
            } else {
                // Break overly long token by code points
                let chunk = '';
                for (const ch of Array.from(word)) {
                    if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
                        lines.push(chunk);
                        if (maxLines > 0 && lines.length >= maxLines) return lines;
                        chunk = ch;
                    } else {
                        chunk += ch;
                    }
                }
                current = chunk;
            }
        }
        if (current && (maxLines <= 0 || lines.length < maxLines)) {
            lines.push(current);
        }
        return lines;
    }
};

