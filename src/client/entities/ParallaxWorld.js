import { CONSTANTS } from '../config/constants.js';
import { DEFAULT_LOADOUT, getCatalogItem } from '../../shared/CosmeticCatalog.js';

// Multi-layer offscreen-cached industrial sci-fi corridor renderer (Jet Rush v2.0.0 REBORN)
// Supports 6 data-driven Environment Themes without altering gameplay geometry or collision bounds.
export class ParallaxWorld {
    constructor() {
        this.bgOffsetFar = 0;
        this.bgOffsetMid = 0;
        this.bgOffsetNear = 0;
        this.animTime = 0;
        this.themeId = DEFAULT_LOADOUT.environment_theme;
        this.theme = this._resolveTheme(this.themeId);

        this._farTile = null;
        this._midTile = null;
        this._nearFloorTile = null;
        this._nearCeilTile = null;
        this._cacheBuilt = false;
    }

    _resolveTheme(themeId) {
        const item = getCatalogItem(themeId) || getCatalogItem(DEFAULT_LOADOUT.environment_theme);
        return (item && item.visual) ? item.visual : {
            farTop: '#0a101d', farMid: '#111b2e', farBot: '#0c1525',
            panelFill: '#131f34', panelBorder: '#1e2e49',
            pillarDark: '#121a29', pillarLight: '#2b3c57',
            caution: '#f2b822', lightCone: 'rgba(130, 225, 255, 0.13)',
            beacon: '#ff3a4a', ledA: '#00e5ff', ledB: '#00ff88',
            floorTop: '#27354d', floorBot: '#0b101b', floorStrip: '#ffbe30', floorGlow: '#fff3b0',
            ceilTop: '#0d131f', ceilBot: '#233149', plaqueText: 'SECTOR 04'
        };
    }

    setTheme(themeId) {
        const nextId = themeId || DEFAULT_LOADOUT.environment_theme;
        if (nextId === this.themeId && this._cacheBuilt) return;
        this.themeId = nextId;
        this.theme = this._resolveTheme(nextId);
        this._cacheBuilt = false;
        this._farTile = null;
        this._midTile = null;
        this._nearFloorTile = null;
        this._nearCeilTile = null;
    }

    _makeCanvas(w, h) {
        if (typeof document === 'undefined' || !document.createElement) return null;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        return c;
    }

    _buildLayerCaches() {
        if (this._cacheBuilt) return;
        this._cacheBuilt = true;
        if (typeof document === 'undefined' || !document.createElement) return;

        const playTop = CONSTANTS.CEILING_Y;
        const playH = CONSTANTS.PLAYABLE_HEIGHT;
        const T = this.theme || this._resolveTheme(this.themeId);

        // 1. FAR LAYER TILE (480 x PLAYABLE_HEIGHT): Deep lab chamber + observation bay windows + silhouettes
        const farW = 480;
        const farC = this._makeCanvas(farW, playH);
        if (farC) {
            const g = farC.getContext('2d');
            // Deep atmospheric chamber gradient
            const bgGrad = g.createLinearGradient(0, 0, 0, playH);
            bgGrad.addColorStop(0, T.farTop || '#0a101d');
            bgGrad.addColorStop(0.45, T.farMid || '#111b2e');
            bgGrad.addColorStop(0.85, T.panelFill || '#132036');
            bgGrad.addColorStop(1, T.farBot || '#0c1525');
            g.fillStyle = bgGrad;
            g.fillRect(0, 0, farW, playH);

            if (T.starfield) {
                g.fillStyle = 'rgba(224, 231, 255, 0.72)';
                for (let si = 0; si < 42; si++) {
                    const sx = (si * 73 + 19) % farW;
                    const sy = 20 + ((si * 41) % 230);
                    const sz = (si % 4 === 0) ? 2.2 : 1.2;
                    g.fillRect(sx, sy, sz, sz);
                }
            }

            // Subtle horizontal architectural wall plating seams
            g.fillStyle = 'rgba(255, 255, 255, 0.025)';
            g.fillRect(0, 56, farW, 1);
            g.fillRect(0, 290, farW, 1);
            g.fillRect(0, 360, farW, 2);

            // Chamfered Observation Bay Window (left bay)
            this._drawObservationBay(g, 38, 66, 210, 178, true);
            // Secondary Glass Containment & Server Bay (right bay)
            this._drawServerBay(g, 286, 66, 156, 178);

            // Lower wainscoting brushed wall panels
            g.fillStyle = T.farBot || '#0e1728';
            g.fillRect(0, 268, farW, playH - 268);
            g.fillStyle = T.panelBorder || '#1b2840';
            g.fillRect(0, 268, farW, 4);
            for (let px = 12; px < farW; px += 120) {
                g.fillStyle = T.panelFill || '#131f34';
                g.fillRect(px, 282, 98, playH - 294);
                g.strokeStyle = T.panelBorder || '#1e2e49';
                g.lineWidth = 1;
                g.strokeRect(px, 282, 98, playH - 294);
                // Corner rivets
                g.fillStyle = T.pillarLight || '#2d4061';
                g.fillRect(px + 4, 286, 3, 3);
                g.fillRect(px + 91, 286, 3, 3);
                g.fillRect(px + 4, playH - 18, 3, 3);
                g.fillRect(px + 91, playH - 18, 3, 3);
            }

            // Recessed vertical steel bay dividers
            g.fillStyle = T.farTop || '#0c1322';
            g.fillRect(0, 0, 18, playH);
            g.fillRect(258, 0, 16, playH);
            g.fillStyle = T.panelBorder || '#1d2b44';
            g.fillRect(16, 0, 2, playH);
            g.fillRect(258, 0, 2, playH);

            this._farTile = farC;
        }

        // 2. MID LAYER TILE (360 x PLAYABLE_HEIGHT): Structural steel bulkhead ribs, conduits, lights & signage
        const midW = 360;
        const midC = this._makeCanvas(midW, playH);
        if (midC) {
            const g = midC.getContext('2d');

            // Overhead insulated conduit pipes & cable trays
            g.fillStyle = T.pillarDark || '#1a2538';
            g.fillRect(0, 10, midW, 12);
            g.fillStyle = T.pillarLight || '#2a3a55';
            g.fillRect(0, 10, midW, 3);
            g.fillStyle = T.farTop || '#121a28';
            g.fillRect(0, 26, midW, 7);
            g.fillStyle = T.caution || '#c49229'; // Clamp rings
            for (let cx = 24; cx < midW; cx += 90) {
                g.fillRect(cx, 8, 8, 27);
                g.fillStyle = T.floorGlow || '#f2c95c';
                g.fillRect(cx + 2, 9, 2, 25);
                g.fillStyle = T.caution || '#c49229';
            }

            // Main vertical structural steel rib pillar (chamfered industrial I-beam)
            const px = 12;
            const pw = 42;
            const pillarGrad = g.createLinearGradient(px, 0, px + pw, 0);
            pillarGrad.addColorStop(0, T.pillarDark || '#121a29');
            pillarGrad.addColorStop(0.25, T.pillarLight || '#25334a');
            pillarGrad.addColorStop(0.55, T.panelFill || '#1d293e');
            pillarGrad.addColorStop(0.85, T.pillarLight || '#2b3c57');
            pillarGrad.addColorStop(1, T.farTop || '#101724');
            g.fillStyle = pillarGrad;
            g.fillRect(px, 0, pw, playH);

            // Pillar bevel edges & diagonal caution plaque
            g.fillStyle = 'rgba(130, 185, 255, 0.14)';
            g.fillRect(px + 2, 0, 2, playH);
            g.fillStyle = 'rgba(0, 0, 0, 0.45)';
            g.fillRect(px + pw, 0, 8, playH); // Drop shadow onto far wall

            // Industrial caution band on pillar
            g.save();
            g.beginPath();
            g.rect(px + 4, playH - 86, pw - 8, 18);
            g.clip();
            g.fillStyle = T.caution || '#f2b822';
            g.fillRect(px + 4, playH - 86, pw - 8, 18);
            g.fillStyle = '#141923';
            for (let sx = -16; sx < pw + 16; sx += 12) {
                g.beginPath();
                g.moveTo(px + sx, playH - 86);
                g.lineTo(px + sx + 6, playH - 86);
                g.lineTo(px + sx - 4, playH - 68);
                g.lineTo(px + sx - 10, playH - 68);
                g.closePath();
                g.fill();
            }
            g.restore();

            // Rivets up the pillar
            g.fillStyle = T.panelBorder || '#405575';
            for (let ry = 46; ry < playH - 96; ry += 42) {
                g.fillRect(px + 7, ry, 3, 3);
                g.fillRect(px + pw - 10, ry, 3, 3);
            }

            // Sector Wall Plaque (mid-corridor)
            const sx = 178;
            const sy = 286;
            g.fillStyle = T.panelFill || '#182336';
            g.fillRect(sx, sy, 92, 54);
            g.strokeStyle = T.panelBorder || '#304361';
            g.lineWidth = 1.5;
            g.strokeRect(sx, sy, 92, 54);
            g.fillStyle = T.caution || '#f2b822';
            g.fillRect(sx, sy, 92, 6);
            g.fillStyle = '#9bb2d1';
            g.font = 'bold 9px monospace';
            g.fillText(T.plaqueText || 'SECTOR 04', sx + 10, sy + 24);
            g.fillStyle = T.ledA || '#00e5ff';
            g.fillRect(sx + 10, sy + 32, 46, 3);
            g.fillStyle = T.panelBorder || '#2d405e';
            g.fillRect(sx + 10, sy + 40, 68, 4);

            // Overhead recessed light fixture + soft volumetric light cone
            const lx = 176;
            g.fillStyle = T.pillarDark || '#1d293e';
            g.fillRect(lx - 6, 0, 74, 12);
            g.fillStyle = T.floorGlow || '#dff9ff';
            g.fillRect(lx + 4, 8, 54, 4);

            const coneGrad = g.createLinearGradient(0, 10, 0, 290);
            coneGrad.addColorStop(0, T.lightCone || 'rgba(130, 225, 255, 0.13)');
            coneGrad.addColorStop(1, 'rgba(80, 160, 220, 0)');
            g.fillStyle = coneGrad;
            g.beginPath();
            g.moveTo(lx + 2, 11);
            g.lineTo(lx + 60, 11);
            g.lineTo(lx + 118, 290);
            g.lineTo(lx - 56, 290);
            g.closePath();
            g.fill();

            this._midTile = midC;
        }

        // 3. NEAR CEILING TILE (240 x 64)
        const nearW = 240;
        const ceilC = this._makeCanvas(nearW, 64);
        if (ceilC) {
            const g = ceilC.getContext('2d');
            const cg = g.createLinearGradient(0, 0, 0, 64);
            cg.addColorStop(0, T.ceilTop || '#0d131f');
            cg.addColorStop(0.65, T.pillarDark || '#192336');
            cg.addColorStop(1, T.ceilBot || '#233149');
            g.fillStyle = cg;
            g.fillRect(0, 0, nearW, 64);

            // Heavy riveted girder truss cutouts
            for (let gx = 10; gx < nearW; gx += 60) {
                g.fillStyle = T.farTop || '#0e1522';
                g.fillRect(gx, 10, 44, 24);
                g.strokeStyle = T.panelBorder || '#2d3f5c';
                g.lineWidth = 1.5;
                g.strokeRect(gx, 10, 44, 24);
            }

            // Recessed ceiling accent strip
            g.fillStyle = T.farTop || '#101724';
            g.fillRect(0, 44, nearW, 10);
            g.fillStyle = T.caution || '#f2b822';
            for (let sx = 0; sx < nearW; sx += 30) {
                g.beginPath();
                g.moveTo(sx, 54);
                g.lineTo(sx + 14, 54);
                g.lineTo(sx + 6, 46);
                g.lineTo(sx - 8, 46);
                g.closePath();
                g.fill();
            }
            // Lower bevel rim right at CEILING_Y (y=64)
            g.fillStyle = T.pillarLight || '#334766';
            g.fillRect(0, 56, nearW, 5);
            g.fillStyle = T.farTop || '#0b101a';
            g.fillRect(0, 61, nearW, 3);
            this._nearCeilTile = ceilC;
        }

        // 4. NEAR REFLECTIVE FLOOR TILE (240 x 72)
        const floorC = this._makeCanvas(nearW, 72);
        if (floorC) {
            const g = floorC.getContext('2d');
            const fg = g.createLinearGradient(0, 0, 0, 72);
            fg.addColorStop(0, T.floorTop || '#27354d');
            fg.addColorStop(0.14, T.panelFill || '#1b2538');
            fg.addColorStop(0.55, T.farBot || '#131b2a');
            fg.addColorStop(1, T.floorBot || '#0b101b');
            g.fillStyle = fg;
            g.fillRect(0, 0, nearW, 72);

            // Crisp metallic floor top highlight line at FLOOR_Y (y=0)
            g.fillStyle = T.pillarLight || '#506a94';
            g.fillRect(0, 0, nearW, 2);
            g.fillStyle = 'rgba(130, 200, 255, 0.22)';
            g.fillRect(0, 2, nearW, 2);

            // Caution strip bevel rail
            g.fillStyle = T.farTop || '#121824';
            g.fillRect(0, 4, nearW, 8);
            g.fillStyle = T.caution || '#f2b822';
            for (let sx = 0; sx < nearW; sx += 30) {
                g.beginPath();
                g.moveTo(sx, 4);
                g.lineTo(sx + 14, 4);
                g.lineTo(sx + 22, 12);
                g.lineTo(sx + 8, 12);
                g.closePath();
                g.fill();
            }

            // Polished perspective floor plate seams
            g.strokeStyle = T.panelBorder || '#25354f';
            g.lineWidth = 1.5;
            for (let tx = 0; tx < nearW; tx += 60) {
                g.beginPath();
                g.moveTo(tx, 13);
                g.lineTo(tx - 16, 72);
                g.stroke();
            }

            // Embedded glowing floor guide strips matching active theme
            for (let gx = 16; gx < nearW; gx += 120) {
                g.fillStyle = T.floorStrip || '#ffbe30';
                g.globalAlpha = 0.22;
                g.fillRect(gx - 4, 24, 66, 12);
                g.globalAlpha = 1;
                g.fillStyle = T.floorStrip || '#ffbe30';
                g.fillRect(gx, 27, 58, 6);
                g.fillStyle = T.floorGlow || '#fff3b0';
                g.fillRect(gx + 4, 28.5, 50, 2.5);
            }

            // Secondary horizontal recess line
            g.fillStyle = T.floorBot || '#0c121e';
            g.fillRect(0, 46, nearW, 2);
            g.fillStyle = 'rgba(100, 150, 220, 0.10)';
            g.fillRect(0, 48, nearW, 1);

            this._nearFloorTile = floorC;
        }
    }

    _drawObservationBay(g, x, y, w, h, hasTechSilhouette) {
        // Outer metallic frame
        g.fillStyle = '#182438';
        g.fillRect(x - 6, y - 6, w + 12, h + 12);
        g.strokeStyle = '#2f4463';
        g.lineWidth = 2;
        g.strokeRect(x - 6, y - 6, w + 12, h + 12);

        // Interior cyan-tinted laboratory room
        const winGrad = g.createLinearGradient(x, y, x, y + h);
        winGrad.addColorStop(0, '#0c1c2e');
        winGrad.addColorStop(0.55, '#112942');
        winGrad.addColorStop(1, '#0b1828');
        g.fillStyle = winGrad;
        g.fillRect(x, y, w, h);

        // Interior wall equipment & glowing telemetry monitors
        g.fillStyle = '#0d2034';
        g.fillRect(x + 12, y + 86, 64, 92);
        g.fillStyle = '#153452';
        g.fillRect(x + 18, y + 96, 52, 28);
        // Monitor telemetry waveform
        g.strokeStyle = 'rgba(0, 229, 255, 0.55)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(x + 22, y + 112);
        g.lineTo(x + 32, y + 112);
        g.lineTo(x + 37, y + 102);
        g.lineTo(x + 43, y + 118);
        g.lineTo(x + 49, y + 108);
        g.lineTo(x + 65, y + 108);
        g.stroke();

        // Distant silhouetted laboratory technician observing behind window
        if (hasTechSilhouette) {
            g.fillStyle = 'rgba(8, 16, 28, 0.72)';
            g.beginPath();
            g.arc(x + 148, y + 118, 9, 0, Math.PI * 2);
            g.fill();
            g.fillRect(x + 137, y + 128, 22, 48);
            // Tiny glowing tablet in hand
            g.fillStyle = 'rgba(0, 229, 255, 0.45)';
            g.fillRect(x + 129, y + 138, 8, 10);
        }

        // Glass mullion divider & crisp diagonal glass reflection streak
        g.fillStyle = 'rgba(180, 235, 255, 0.055)';
        g.beginPath();
        g.moveTo(x + 22, y);
        g.lineTo(x + 76, y);
        g.lineTo(x + 28, y + h);
        g.lineTo(x, y + h);
        g.closePath();
        g.fill();

        g.fillStyle = 'rgba(180, 235, 255, 0.035)';
        g.beginPath();
        g.moveTo(x + 122, y);
        g.lineTo(x + 150, y);
        g.lineTo(x + 102, y + h);
        g.lineTo(x + 74, y + h);
        g.closePath();
        g.fill();

        g.fillStyle = '#1b2b42';
        g.fillRect(x + w * 0.5 - 3, y, 6, h);
    }

    _drawServerBay(g, x, y, w, h) {
        g.fillStyle = '#121c2e';
        g.fillRect(x, y, w, h);
        g.strokeStyle = '#243550';
        g.lineWidth = 1.5;
        g.strokeRect(x, y, w, h);

        // Dual server rack cabinets
        for (let r = 0; r < 2; r++) {
            const rx = x + 12 + r * 70;
            g.fillStyle = '#0b1220';
            g.fillRect(rx, y + 12, 58, h - 24);
            g.strokeStyle = '#1c2b44';
            g.strokeRect(rx, y + 12, 58, h - 24);
            for (let row = 0; row < 6; row++) {
                const ry = y + 20 + row * 24;
                g.fillStyle = '#152035';
                g.fillRect(rx + 5, ry, 48, 16);
                g.fillStyle = row % 2 === 0 ? '#00e5ff' : '#00ff88';
                g.fillRect(rx + 9, ry + 6, 4, 4);
                g.fillStyle = row === 2 ? '#ff3850' : '#2a4163';
                g.fillRect(rx + 17, ry + 6, 4, 4);
                g.fillStyle = '#253856';
                g.fillRect(rx + 28, ry + 6, 20, 4);
            }
        }
    }

    update(dt, worldScrollSpeed) {
        this.animTime += dt;
        this.bgOffsetFar = (this.bgOffsetFar + worldScrollSpeed * 0.18 * dt) % 480;
        this.bgOffsetMid = (this.bgOffsetMid + worldScrollSpeed * 0.48 * dt) % 360;
        this.bgOffsetNear = (this.bgOffsetNear + worldScrollSpeed * dt) % 240;
    }

    render(ctx, corridorOffsetY = 0) {
        this._buildLayerCaches();

        const W = CONSTANTS.VIEW_WIDTH;
        const H = CONSTANTS.VIEW_HEIGHT;
        const topY = -corridorOffsetY;
        const bottomY = H + corridorOffsetY;
        const ceilY = CONSTANTS.CEILING_Y;
        const floorY = CONSTANTS.FLOOR_Y;
        const playH = CONSTANTS.PLAYABLE_HEIGHT;

        // 0. Base dark backdrop with ±24px camera-shake overdraw margin
        const T = this.theme || this._resolveTheme(this.themeId);
        ctx.fillStyle = T.farTop || '#0a0f1c';
        ctx.fillRect(-24, topY - 24, W + 48, bottomY - topY + 48);

        // 1. Layer 0: Far Observation Lab Chambers
        if (this._farTile) {
            const farW = this._farTile.width;
            const startFar = -(this.bgOffsetFar % farW) - 24;
            for (let x = startFar; x < W + 48; x += farW) {
                ctx.drawImage(this._farTile, Math.floor(x), ceilY);
            }
        } else {
            ctx.fillStyle = '#101726';
            ctx.fillRect(-24, ceilY, W + 48, playH);
        }

        // 2. Layer 1: Mid Industrial Bulkheads, Conduits & Volumetric Lighting
        if (this._midTile) {
            const midW = this._midTile.width;
            const startMid = -(this.bgOffsetMid % midW) - 24;
            const blinkOn = Math.sin(this.animTime * 4.2) > 0.1;
            const alarmGlow = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(this.animTime * 3.1));
            for (let x = startMid; x < W + 48; x += midW) {
                const dx = Math.floor(x);
                ctx.drawImage(this._midTile, dx, ceilY);
                // Live pulsing wall status indicator & subtle red corridor beacon
                if (blinkOn) {
                    ctx.fillStyle = '#00ff88';
                    ctx.fillRect(dx + 252, ceilY + 318, 4, 4);
                }
                ctx.fillStyle = `rgba(255, 58, 74, ${alarmGlow.toFixed(2)})`;
                ctx.fillRect(dx + 26, ceilY + 28, 12, 4);
            }
        }

        // 3. Layer 2: Ceiling Girder Rail (extends cleanly upward in Portrait mode)
        if (ceilY - topY + 24 > 64) {
            ctx.fillStyle = '#0d131f';
            ctx.fillRect(-24, topY - 24, W + 48, (ceilY - 64) - (topY - 24) + 2);
        }
        if (this._nearCeilTile) {
            const nearW = this._nearCeilTile.width;
            const startNear = -(this.bgOffsetNear % nearW) - 24;
            for (let x = startNear; x < W + 48; x += nearW) {
                ctx.drawImage(this._nearCeilTile, Math.floor(x), ceilY - 64);
            }
        } else {
            ctx.fillStyle = '#1a2232';
            ctx.fillRect(-24, topY - 24, W + 48, ceilY - topY + 24);
        }

        // 4. Layer 2: Reflective Industrial Floor (extends cleanly downward in Portrait mode)
        if (this._nearFloorTile) {
            const nearW = this._nearFloorTile.width;
            const startNear = -(this.bgOffsetNear % nearW) - 24;
            for (let x = startNear; x < W + 48; x += nearW) {
                ctx.drawImage(this._nearFloorTile, Math.floor(x), floorY);
            }
            if (bottomY + 24 > floorY + 72) {
                ctx.fillStyle = '#0b101b';
                ctx.fillRect(-24, floorY + 70, W + 48, (bottomY + 24) - (floorY + 70));
            }
        } else {
            ctx.fillStyle = '#1a2232';
            ctx.fillRect(-24, floorY, W + 48, bottomY - floorY + 24);
        }
    }
}
