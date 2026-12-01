/**
 * Zero-dependency vector Canvas 2D + DOM SVG icon renderer for Jet Rush.
 * Replaces all functional UI emojis across HUD, menus, settings, and overlays.
 */
export class IconRenderer {
    /**
     * Draw a crisp vector icon on a Canvas 2D context centered at (cx, cy).
     * @param {CanvasRenderingContext2D} ctx
     * @param {string} name
     * @param {number} cx
     * @param {number} cy
     * @param {number} size
     * @param {string} [color='#f8fafc']
     */
    static draw(ctx, name, cx, cy, size = 16, color = '#f8fafc') {
        const s = size / 24;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(s, s);
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        switch (name) {
            case 'play': {
                ctx.beginPath();
                ctx.moveTo(-6, -8);
                ctx.lineTo(8, 0);
                ctx.lineTo(-6, 8);
                ctx.closePath();
                ctx.fill();
                break;
            }
            case 'pause': {
                ctx.fillRect(-6.5, -7.5, 4.5, 15);
                ctx.fillRect(2, -7.5, 4.5, 15);
                break;
            }
            case 'volume_on': {
                ctx.beginPath();
                ctx.moveTo(-9, -4);
                ctx.lineTo(-4, -4);
                ctx.lineTo(1, -8.5);
                ctx.lineTo(1, 8.5);
                ctx.lineTo(-4, 4);
                ctx.lineTo(-9, 4);
                ctx.closePath();
                ctx.fill();
                ctx.beginPath();
                ctx.arc(2.5, 0, 4.5, -0.75, 0.75);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(2.5, 0, 8, -0.75, 0.75);
                ctx.stroke();
                break;
            }
            case 'volume_off': {
                ctx.beginPath();
                ctx.moveTo(-9, -4);
                ctx.lineTo(-4, -4);
                ctx.lineTo(1, -8.5);
                ctx.lineTo(1, 8.5);
                ctx.lineTo(-4, 4);
                ctx.lineTo(-9, 4);
                ctx.closePath();
                ctx.fill();
                ctx.beginPath();
                ctx.moveTo(4.5, -4);
                ctx.lineTo(10.5, 4);
                ctx.moveTo(10.5, -4);
                ctx.lineTo(4.5, 4);
                ctx.stroke();
                break;
            }
            case 'music_on': {
                ctx.beginPath();
                ctx.moveTo(-3, 6);
                ctx.lineTo(-3, -7);
                ctx.lineTo(7, -9);
                ctx.lineTo(7, 4);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(-5.5, 6, 2.8, 0, Math.PI * 2);
                ctx.arc(4.5, 4, 2.8, 0, Math.PI * 2);
                ctx.fill();
                break;
            }
            case 'music_off': {
                ctx.beginPath();
                ctx.moveTo(-3, 6);
                ctx.lineTo(-3, -7);
                ctx.lineTo(7, -9);
                ctx.lineTo(7, 4);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(-5.5, 6, 2.5, 0, Math.PI * 2);
                ctx.arc(4.5, 4, 2.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.beginPath();
                ctx.moveTo(-8, -8);
                ctx.lineTo(9, 8);
                ctx.stroke();
                break;
            }
            case 'settings': {
                ctx.beginPath();
                ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
                ctx.stroke();
                for (let i = 0; i < 8; i++) {
                    const a = (i * Math.PI) / 4;
                    ctx.beginPath();
                    ctx.moveTo(Math.cos(a) * 6.2, Math.sin(a) * 6.2);
                    ctx.lineTo(Math.cos(a) * 9.2, Math.sin(a) * 9.2);
                    ctx.stroke();
                }
                ctx.beginPath();
                ctx.arc(0, 0, 6.8, 0, Math.PI * 2);
                ctx.stroke();
                break;
            }
            case 'refresh': {
                ctx.beginPath();
                ctx.arc(0, 0, 7.5, 0.35, Math.PI * 1.85);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(4.2, -7.8);
                ctx.lineTo(8.2, -4.5);
                ctx.lineTo(4.0, -2.5);
                ctx.closePath();
                ctx.fill();
                break;
            }
            case 'restart': {
                ctx.beginPath();
                ctx.arc(0, 0, 7.5, -Math.PI * 0.85, Math.PI * 0.65);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(-8.2, -2.2);
                ctx.lineTo(-4.2, -6.8);
                ctx.lineTo(-2.5, -1.8);
                ctx.closePath();
                ctx.fill();
                break;
            }
            case 'menu': {
                ctx.beginPath();
                ctx.moveTo(-8, -5.5);
                ctx.lineTo(8, -5.5);
                ctx.moveTo(-8, 0);
                ctx.lineTo(8, 0);
                ctx.moveTo(-8, 5.5);
                ctx.lineTo(8, 5.5);
                ctx.stroke();
                break;
            }
            case 'back_ltr': {
                ctx.beginPath();
                ctx.moveTo(6, 0);
                ctx.lineTo(-6, 0);
                ctx.moveTo(-1.5, -5);
                ctx.lineTo(-6.5, 0);
                ctx.lineTo(-1.5, 5);
                ctx.stroke();
                break;
            }
            case 'back_rtl': {
                ctx.beginPath();
                ctx.moveTo(-6, 0);
                ctx.lineTo(6, 0);
                ctx.moveTo(1.5, -5);
                ctx.lineTo(6.5, 0);
                ctx.lineTo(1.5, 5);
                ctx.stroke();
                break;
            }
            case 'close': {
                ctx.beginPath();
                ctx.moveTo(-6, -6);
                ctx.lineTo(6, 6);
                ctx.moveTo(6, -6);
                ctx.lineTo(-6, 6);
                ctx.stroke();
                break;
            }
            case 'edit': {
                ctx.beginPath();
                ctx.moveTo(-7, 7);
                ctx.lineTo(-4, 7);
                ctx.lineTo(6.5, -3.5);
                ctx.lineTo(3.5, -6.5);
                ctx.lineTo(-7, 4);
                ctx.closePath();
                ctx.stroke();
                break;
            }
            case 'spark': {
                ctx.beginPath();
                ctx.moveTo(0, -9);
                ctx.lineTo(2.4, -2.4);
                ctx.lineTo(9, 0);
                ctx.lineTo(2.4, 2.4);
                ctx.lineTo(0, 9);
                ctx.lineTo(-2.4, 2.4);
                ctx.lineTo(-9, 0);
                ctx.lineTo(-2.4, -2.4);
                ctx.closePath();
                ctx.fill();
                break;
            }
            case 'trophy': {
                ctx.beginPath();
                ctx.moveTo(-5.5, -7);
                ctx.lineTo(5.5, -7);
                ctx.lineTo(4.2, 0.5);
                ctx.quadraticCurveTo(0, 4.2, -4.2, 0.5);
                ctx.closePath();
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(0, 2.5);
                ctx.lineTo(0, 7);
                ctx.moveTo(-4, 7);
                ctx.lineTo(4, 7);
                ctx.stroke();
                break;
            }
            case 'check': {
                ctx.beginPath();
                ctx.moveTo(-6.5, 0.5);
                ctx.lineTo(-1.8, 5.5);
                ctx.lineTo(7, -5);
                ctx.stroke();
                break;
            }
            case 'gamepad': {
                ctx.beginPath();
                ctx.roundRect(-9, -5.5, 18, 11, 5);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(-5.5, 0);
                ctx.lineTo(-2.5, 0);
                ctx.moveTo(-4, -1.5);
                ctx.lineTo(-4, 1.5);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(4.2, -1.2, 1.2, 0, Math.PI * 2);
                ctx.arc(6.4, 1.2, 1.2, 0, Math.PI * 2);
                ctx.fill();
                break;
            }
            case 'alert': {
                ctx.beginPath();
                ctx.moveTo(0, -8.5);
                ctx.lineTo(8.5, 7);
                ctx.lineTo(-8.5, 7);
                ctx.closePath();
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(0, -2.5);
                ctx.lineTo(0, 2.2);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(0, 4.6, 1, 0, Math.PI * 2);
                ctx.fill();
                break;
            }
            case 'shop': {
                ctx.beginPath();
                ctx.moveTo(-7.5, -3);
                ctx.lineTo(7.5, -3);
                ctx.lineTo(6.2, 8);
                ctx.lineTo(-6.2, 8);
                ctx.closePath();
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(0, -3, 4, Math.PI, Math.PI * 2);
                ctx.stroke();
                break;
            }
            case 'loadout': {
                ctx.beginPath();
                ctx.moveTo(0, -8.5);
                ctx.lineTo(7.5, -4);
                ctx.lineTo(7.5, 4);
                ctx.lineTo(0, 8.5);
                ctx.lineTo(-7.5, 4);
                ctx.lineTo(-7.5, -4);
                ctx.closePath();
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
                ctx.fill();
                break;
            }
            case 'lock': {
                ctx.beginPath();
                ctx.roundRect ? ctx.roundRect(-6.5, -1, 13, 9, 2) : ctx.rect(-6.5, -1, 13, 9);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(0, -1, 4, Math.PI, Math.PI * 2);
                ctx.stroke();
                break;
            }
            case 'crown': {
                ctx.beginPath();
                ctx.moveTo(-8, 6);
                ctx.lineTo(-9, -4);
                ctx.lineTo(-3.5, 1);
                ctx.lineTo(0, -7);
                ctx.lineTo(3.5, 1);
                ctx.lineTo(9, -4);
                ctx.lineTo(8, 6);
                ctx.closePath();
                ctx.stroke();
                break;
            }
            case 'star': {
                ctx.beginPath();
                for (let i = 0; i < 10; i++) {
                    const r = i % 2 === 0 ? 8.5 : 3.8;
                    const a = (i * Math.PI) / 5 - Math.PI / 2;
                    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
                    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
                }
                ctx.closePath();
                ctx.fill();
                break;
            }
            default:
                break;
        }
        ctx.restore();
    }

    /**
     * Return an inline SVG string for DOM overlays (e.g. OnboardingOverlay).
     * @param {string} name
     * @param {number} size
     * @param {string} [color='currentColor']
     * @returns {string}
     */
    static svg(name, size = 16, color = 'currentColor') {
        const common = `width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"`;
        switch (name) {
            case 'spark':
                return `<svg ${common}><path fill="${color}" stroke="none" d="M12 2L14.6 9.4L22 12L14.6 14.6L12 22L9.4 14.6L2 12L9.4 9.4Z"/></svg>`;
            case 'play':
                return `<svg ${common}><polygon fill="${color}" stroke="none" points="6,4 20,12 6,20"/></svg>`;
            case 'check':
                return `<svg ${common}><polyline points="5 12.5 10 17.5 19 6.5"/></svg>`;
            case 'alert':
                return `<svg ${common}><path d="M12 3L21 19H3Z"/><line x1="12" y1="9.5" x2="12" y2="14"/><circle cx="12" cy="16.8" r="0.9" fill="${color}" stroke="none"/></svg>`;
            case 'settings':
                return `<svg ${common}><circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="7.5" stroke-dasharray="2.5 3.4"/></svg>`;
            default:
                return `<svg ${common}><circle cx="12" cy="12" r="6"/></svg>`;
        }
    }
}

