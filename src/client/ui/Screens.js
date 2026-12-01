import { CONSTANTS } from '../config/constants.js';
import { Storage } from '../engine/Storage.js';
import { i18n } from '../i18n/I18n.js';
import { spriteManager } from '../engine/SpriteManager.js';
import { RenderHelpers } from '../engine/RenderHelpers.js';
import { CosmeticRenderer } from '../engine/CosmeticRenderer.js';
import { DEFAULT_LOADOUT, getCatalogItem } from '../../shared/CosmeticCatalog.js';
import { IconRenderer } from './IconRenderer.js';

export class Screens {
    static _getMenuGradients(ctx, W, H) {
        if (!this._menuGradCache) this._menuGradCache = new WeakMap();
        let cached = this._menuGradCache.get(ctx);
        if (cached && cached.W === W && cached.H === H) return cached;

        const grad = ctx.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, 'rgba(7, 11, 20, 0.78)');
        grad.addColorStop(0.5, 'rgba(9, 14, 26, 0.80)');
        grad.addColorStop(1, 'rgba(7, 11, 20, 0.94)');

        const hdrGrad = ctx.createLinearGradient(0, 0, 0, 48);
        hdrGrad.addColorStop(0, '#101828');
        hdrGrad.addColorStop(1, '#0b111e');

        const lineGrad = ctx.createLinearGradient(0, 47, W, 47);
        lineGrad.addColorStop(0, 'rgba(255, 204, 0, 0.55)');
        lineGrad.addColorStop(0.5, 'rgba(0, 229, 255, 0.55)');
        lineGrad.addColorStop(1, 'rgba(35, 52, 78, 0.7)');

        cached = { W, H, grad, hdrGrad, lineGrad };
        this._menuGradCache.set(ctx, cached);
        return cached;
    }

    static hitTest(rect, x, y) {
        return !!rect && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
    }

    static computeSliderValueFromX(slider, virtX, isRtl) {
        const raw = isRtl
            ? (slider.trackX + slider.trackW - virtX) / slider.trackW
            : (virtX - slider.trackX) / slider.trackW;
        return Math.max(0, Math.min(1, Math.round(raw * 100) / 100));
    }

    static _setTextCtx(ctx, sizePx, weight = 'normal', align = null, useMono = false) {
        const isRtl = i18n.isRtl();
        ctx.direction = isRtl ? 'rtl' : 'ltr';
        ctx.font = i18n.font(sizePx, weight, useMono);
        if (align) {
            ctx.textAlign = align;
        } else {
            ctx.textAlign = isRtl ? 'right' : 'left';
        }
    }

    static _drawCoinIcon(ctx, cx, cy, size = 18) {
        if (spriteManager.isAtlasReady()) {
            const frame = Math.floor(((typeof performance !== 'undefined' ? performance.now() : Date.now()) / 110)) % 8;
            spriteManager.drawFrame(
                ctx,
                'coin_gold',
                frame,
                0,
                cx - size * 0.44,
                cy - size * 0.52,
                size * 0.88,
                size * 1.06,
                { smooth: false }
            );
            return;
        }
        ctx.save();
        ctx.fillStyle = '#ffd700';
        ctx.beginPath();
        ctx.arc(cx, cy, size * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#b8860b';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
    }

    // --- SHARED SINGLE-SOURCE LAYOUT GEOMETRIES (LTR & RTL) ---

    static getMainMenuPortraitLayout(isRtl = i18n.isRtl()) {
        const W = 420;
        const pad = 12;
        const innerW = W - pad * 2; // 396

        const settingsBtn = isRtl
            ? { x: pad, y: 8, w: 92, h: 28 }
            : { x: W - pad - 92, y: 8, w: 92, h: 28 };
        const profileBox = isRtl
            ? { x: pad + 100, y: 8, w: 164, h: 28 }
            : { x: W - pad - 92 - 8 - 164, y: 8, w: 164, h: 28 };

        const missionCard = { x: pad, y: 50, w: innerW, h: 102 };

        const diffY = 160;
        const diffGap = 8;
        const diffCardW = Math.floor((innerW - diffGap * 2) / 3); // 126
        const diffCardH = 58;
        const diffDefs = [
            { id: 'cadet', color: '#00e5ff' },
            { id: 'pilot', color: '#ffcc00' },
            { id: 'ace', color: '#ff3344' }
        ];
        const diffCards = diffDefs.map((d, i) => ({
            id: d.id,
            color: d.color,
            x: isRtl ? (pad + innerW - diffCardW - i * (diffCardW + diffGap)) : (pad + i * (diffCardW + diffGap)),
            y: diffY,
            w: diffCardW,
            h: diffCardH
        }));

        const playBtn = isRtl
            ? { x: pad + 140, y: 226, w: innerW - 140, h: 52 }
            : { x: pad, y: 226, w: innerW - 140, h: 52 };
        const shopBtn = isRtl
            ? { x: pad, y: 226, w: 132, h: 52 }
            : { x: pad + innerW - 132, y: 226, w: 132, h: 52 };
        const statsCard = { x: pad, y: 286, w: innerW, h: 34 };
        const lbCard = { x: pad, y: 328, w: innerW, h: 374 };

        const tabY = lbCard.y + 38;
        const tabH = 26;
        const tabGlobal = isRtl
            ? { x: lbCard.x + lbCard.w - 10 - 64, y: tabY, w: 64, h: tabH }
            : { x: lbCard.x + 10, y: tabY, w: 64, h: tabH };
        const tabDaily = isRtl
            ? { x: lbCard.x + lbCard.w - 80 - 60, y: tabY, w: 60, h: tabH }
            : { x: lbCard.x + 80, y: tabY, w: 60, h: tabH };
        const tabWeekly = isRtl
            ? { x: lbCard.x + lbCard.w - 146 - 64, y: tabY, w: 64, h: tabH }
            : { x: lbCard.x + 146, y: tabY, w: 64, h: tabH };
        const modeFilterPill = isRtl
            ? { x: lbCard.x + 10, y: tabY, w: 140, h: tabH }
            : { x: lbCard.x + lbCard.w - 150, y: tabY, w: 140, h: tabH };
        const lbRefreshBtn = isRtl
            ? { x: lbCard.x + 10, y: lbCard.y + 8, w: 26, h: 24 }
            : { x: lbCard.x + lbCard.w - 36, y: lbCard.y + 8, w: 26, h: 24 };
        const lbRetryBtn = { x: lbCard.x + lbCard.w / 2 - 64, y: lbCard.y + 190, w: 128, h: 30 };

        return {
            isPortrait: true,
            contentHeight: 748,
            settingsBtn,
            profileBox,
            missionCard,
            diffCards,
            playBtn,
            shopBtn,
            statsCard,
            lbCard,
            tabGlobal,
            tabDaily,
            tabWeekly,
            modeFilterPill,
            lbRefreshBtn,
            lbRetryBtn
        };
    }

    static getMainMenuLayout(isRtl = i18n.isRtl(), isPortrait = false) {
        if (isPortrait) {
            return this.getMainMenuPortraitLayout(isRtl);
        }
        const W = CONSTANTS.VIEW_WIDTH;
        const opsW = 490;
        const lbW = 392;
        const opsX = isRtl ? (W - 28 - opsW) : 28;
        const lbX = isRtl ? 28 : 540;

        const profileBox = isRtl
            ? { x: 28, y: 10, w: 204, h: 26 }
            : { x: W - 204 - 28, y: 10, w: 204, h: 26 };
        const settingsBtn = isRtl
            ? { x: 240, y: 10, w: 118, h: 26 }
            : { x: W - 204 - 28 - 8 - 118, y: 10, w: 118, h: 26 };
        const shopBtn = isRtl
            ? { x: 366, y: 10, w: 152, h: 26 }
            : { x: W - 204 - 28 - 8 - 118 - 8 - 152, y: 10, w: 152, h: 26 };

        const diffY = 160;
        const diffCardW = 158;
        const diffCardH = 104;
        const diffDefs = [
            { id: 'cadet', color: '#00e5ff' },
            { id: 'pilot', color: '#ffcc00' },
            { id: 'ace', color: '#ff3344' }
        ];
        const diffCards = diffDefs.map((d, i) => ({
            id: d.id,
            color: d.color,
            x: isRtl ? (opsX + opsW - diffCardW - i * (diffCardW + 8)) : (opsX + i * (diffCardW + 8)),
            y: diffY,
            w: diffCardW,
            h: diffCardH
        }));

        const tabY = 94;
        const tabH = 26;
        const modeW = 144;
        const tabGlobal = isRtl
            ? { x: lbX + lbW - 16 - 68, y: tabY, w: 68, h: tabH }
            : { x: lbX + 16, y: tabY, w: 68, h: tabH };
        const tabDaily = isRtl
            ? { x: lbX + lbW - 90 - 62, y: tabY, w: 62, h: tabH }
            : { x: lbX + 90, y: tabY, w: 62, h: tabH };
        const tabWeekly = isRtl
            ? { x: lbX + lbW - 158 - 68, y: tabY, w: 68, h: tabH }
            : { x: lbX + 158, y: tabY, w: 68, h: tabH };
        const modeFilterPill = isRtl
            ? { x: lbX + 16, y: tabY, w: modeW, h: tabH }
            : { x: lbX + 232, y: tabY, w: modeW, h: tabH };
        const lbRefreshBtn = isRtl
            ? { x: lbX + 12, y: 58 + 10, w: 26, h: 22 }
            : { x: lbX + lbW - 38, y: 58 + 10, w: 26, h: 22 };
        const lbRetryBtn = { x: lbX + lbW / 2 - 64, y: 58 + 216, w: 128, h: 30 };

        return {
            isPortrait: false,
            opsX,
            opsW,
            lbX,
            lbW,
            settingsBtn,
            shopBtn,
            profileBox,
            missionCard: { x: opsX, y: 58, w: opsW, h: 90 },
            diffCards,
            playBtn: { x: opsX, y: 276, w: opsW, h: 64 },
            controlsCard: { x: opsX, y: 352, w: opsW, h: 44 },
            statsCard: { x: opsX, y: 408, w: opsW, h: 42 },
            lbCard: { x: lbX, y: 58, w: lbW, h: 392 },
            tabGlobal,
            tabDaily,
            tabWeekly,
            modeFilterPill,
            lbRefreshBtn,
            lbRetryBtn
        };
    }

    static getPauseLayout(viewW = CONSTANTS.VIEW_WIDTH) {
        const W = viewW;
        const modalW = Math.min(340, W - 40);
        const modalH = 304;
        const modalX = W / 2 - modalW / 2;
        const modalY = 112;
        const btnW = Math.min(248, modalW - 44);
        const btnH = 38;
        const btnX = W / 2 - btnW / 2;

        return {
            modal: { x: modalX, y: modalY, w: modalW, h: modalH },
            resumeBtn: { x: btnX, y: 174, w: btnW, h: btnH },
            restartBtn: { x: btnX, y: 222, w: btnW, h: btnH },
            settingsBtn: { x: btnX, y: 270, w: btnW, h: btnH },
            menuBtn: { x: btnX, y: 318, w: btnW, h: btnH }
        };
    }

    static getGameOverLayout(isRtl = i18n.isRtl(), viewW = CONSTANTS.VIEW_WIDTH) {
        const W = viewW;
        const btnW = W < 700 ? 160 : 180;
        const gap = W < 700 ? 16 : 20;
        const leftX = W / 2 - btnW - gap / 2;
        const rightX = W / 2 + gap / 2;
        const btnH = 46;
        const btnY = 390;
        return {
            playAgainBtn: isRtl
                ? { x: rightX, y: btnY, w: btnW, h: btnH }
                : { x: leftX, y: btnY, w: btnW, h: btnH },
            menuBtn: isRtl
                ? { x: leftX, y: btnY, w: btnW, h: btnH }
                : { x: rightX, y: btnY, w: btnW, h: btnH }
        };
    }

    static getSettingsLayout(isRtl = i18n.isRtl(), isPortrait = false) {
        const W = isPortrait ? 420 : CONSTANTS.VIEW_WIDTH;
        if (isPortrait) {
            // Dedicated stacked vertical layout for 420-wide Mobile Portrait screens
            const cardW = 392;
            const cardX = 14;
            const trackX = cardX + 20;
            const trackW = cardW - 40;
            const audioY = 66;
            const langY = 376;

            return {
                isPortrait: true,
                viewW: W,
                headerY: 0,
                backHeaderBtn: isRtl
                    ? { x: 14, y: 12, w: 96, h: 32 }
                    : { x: W - 110, y: 12, w: 96, h: 32 },
                audioCard: { x: cardX, y: audioY, w: cardW, h: 294 },
                langCard: { x: cardX, y: langY, w: cardW, h: 276 },
                muteBtn: isRtl
                    ? { x: cardX + 16, y: audioY + 14, w: 118, h: 28 }
                    : { x: cardX + cardW - 134, y: audioY + 14, w: 118, h: 28 },
                sliders: [
                    { key: 'master', labelKey: 'settings.masterVolume', trackX, trackY: audioY + 92, trackW, hit: { x: trackX - 10, y: audioY + 70, w: trackW + 20, h: 44 } },
                    { key: 'music', labelKey: 'settings.musicVolume', trackX, trackY: audioY + 152, trackW, hit: { x: trackX - 10, y: audioY + 130, w: trackW + 20, h: 44 } },
                    { key: 'sfx', labelKey: 'settings.sfxVolume', trackX, trackY: audioY + 212, trackW, hit: { x: trackX - 10, y: audioY + 190, w: trackW + 20, h: 44 } }
                ],
                previewBtn: { x: trackX, y: audioY + 244, w: trackW, h: 36 },
                enBtn: { x: trackX, y: langY + 66, w: trackW, h: 58 },
                faBtn: { x: trackX, y: langY + 134, w: trackW, h: 58 },
                resetBtn: { x: trackX, y: langY + 224, w: trackW, h: 38 },
                backFooterBtn: { x: W / 2 - 120, y: 668, w: 240, h: 46 }
            };
        }

        const audioW = 468;
        const langW = 412;
        const cardH = 382;
        const cardY = 66;
        const audioX = isRtl ? (W - 28 - audioW) : 28;
        const langX = isRtl ? 28 : (W - 28 - langW);

        const trackX = audioX + 28;
        const trackW = 412;

        return {
            isPortrait: false,
            headerY: 0,
            backHeaderBtn: isRtl
                ? { x: 28, y: 10, w: 106, h: 28 }
                : { x: W - 134, y: 10, w: 106, h: 28 },
            audioCard: { x: audioX, y: cardY, w: audioW, h: cardH },
            langCard: { x: langX, y: cardY, w: langW, h: cardH },
            muteBtn: isRtl
                ? { x: audioX + 24, y: 82, w: 138, h: 28 }
                : { x: audioX + audioW - 24 - 138, y: 82, w: 138, h: 28 },
            sliders: [
                { key: 'master', labelKey: 'settings.masterVolume', trackX, trackY: 176, trackW, hit: { x: trackX - 12, y: 152, w: trackW + 24, h: 46 } },
                { key: 'music', labelKey: 'settings.musicVolume', trackX, trackY: 252, trackW, hit: { x: trackX - 12, y: 228, w: trackW + 24, h: 46 } },
                { key: 'sfx', labelKey: 'settings.sfxVolume', trackX, trackY: 328, trackW, hit: { x: trackX - 12, y: 304, w: trackW + 24, h: 46 } }
            ],
            previewBtn: { x: audioX + 28, y: 396, w: 412, h: 36 },
            enBtn: { x: langX + 24, y: 160, w: 364, h: 74 },
            faBtn: { x: langX + 24, y: 248, w: 364, h: 74 },
            resetBtn: { x: langX + 24, y: 396, w: 364, h: 36 },
            backFooterBtn: { x: W / 2 - 110, y: 468, w: 220, h: 42 }
        };
    }

    static getOrientationLayout() {
        const W = CONSTANTS.VIEW_WIDTH;
        const H = CONSTANTS.VIEW_HEIGHT;
        const boxW = 380;
        const boxH = 240;
        const boxX = W / 2 - boxW / 2;
        const boxY = H / 2 - boxH / 2;
        return {
            box: { x: boxX, y: boxY, w: boxW, h: boxH },
            continueBtn: { x: W / 2 - 130, y: boxY + 165, w: 260, h: 42 }
        };
    }

    // --- HUD RENDERING ---

    static _getActiveModeBest(session) {
        if (!session) return 0;
        if (typeof session.getActiveModeBestDistance === 'function') {
            return session.getActiveModeBestDistance();
        }
        return Number(session.bestDistance || 0);
    }

    static _getModeBadgeLabel(session) {
        const modeKey = session && session.activeRunMode === 'daily'
            ? 'menu.modeBadgeDaily'
            : 'menu.modeBadgeNormal';
        const diffLabel = i18n.getDifficultyLabel((session && session.difficulty) || 'pilot');
        return i18n.t(modeKey, { diff: diffLabel });
    }

    static renderHUD(ctx, session, isMuted, viewW = CONSTANTS.VIEW_WIDTH) {
        ctx.save();
        const isRtl = i18n.isRtl();
        const W = viewW;
        const diffId = (session.difficulty || 'pilot').toLowerCase();
        const isDailyMode = session.activeRunMode === 'daily';
        let diffColor = '#ffcc00';
        if (diffId === 'cadet') diffColor = '#00e5ff';
        else if (diffId === 'ace') diffColor = '#ff3344';

        // Translucent beveled telemetry pill behind Top-Left Distance + Best + Difficulty
        RenderHelpers.drawSciFiPanel(ctx, 14, 10, 224, 48, {
            fillTop: 'rgba(13, 20, 34, 0.78)',
            fillBottom: 'rgba(8, 12, 22, 0.86)',
            borderColor: isDailyMode ? 'rgba(0, 229, 255, 0.55)' : 'rgba(70, 100, 140, 0.45)',
            accentColor: diffColor,
            accentSide: 'left',
            radius: 7,
            borderWidth: 1
        });

        ctx.fillStyle = CONSTANTS.COLORS.HAZARD_YELLOW;
        this._setTextCtx(ctx, 21, 'bold', 'left', false);
        const distText = i18n.formatDistance(session.distanceMeters);
        ctx.fillText(distText, 26, 33);

        this._setTextCtx(ctx, 11, 'bold', 'left', false);
        ctx.fillStyle = '#92a8c2';
        const activeBest = this._getActiveModeBest(session);
        const bestText = i18n.t('hud.bestPrefix', {
            distance: i18n.formatDistance(Math.max(activeBest, session.distanceMeters))
        });
        ctx.fillText(bestText, 26, 51);

        // Difficulty pill inside telemetry bar
        const badgeX = isRtl ? 156 : 154;
        RenderHelpers.drawSciFiPanel(ctx, badgeX, 16, 74, 22, {
            fillTop: 'rgba(24, 34, 54, 0.92)',
            fillBottom: 'rgba(14, 20, 34, 0.95)',
            borderColor: diffColor,
            radius: 5,
            borderWidth: 1,
            topGloss: false
        });
        this._setTextCtx(ctx, 10, 'bold', 'center', !isRtl);
        ctx.fillStyle = diffColor;
        ctx.fillText(i18n.getDifficultyLabel(diffId), badgeX + 37, 30);

        // Compact active mode / practice badge below difficulty pill (zero overlap with BEST)
        const modeShortLabel = session.isPracticeMode
            ? i18n.t('menu.practiceTag')
            : (isDailyMode
                ? i18n.t('menu.modeBadgeDaily', { diff: '' }).split('·')[0].trim()
                : i18n.t('menu.modeBadgeNormal', { diff: '' }).split('·')[0].trim());
        this._setTextCtx(ctx, 8.5, 'bold', 'center', !isRtl);
        ctx.fillStyle = session.isPracticeMode ? '#ffaa44' : (isDailyMode ? '#00ffcc' : '#7e93ab');
        ctx.fillText(modeShortLabel, badgeX + 37, 51);

        // Top-Right Coin Counter Pill with live spinning gold coin sprite
        RenderHelpers.drawSciFiPanel(ctx, W - 208, 12, 118, 32, {
            fillTop: 'rgba(13, 20, 34, 0.78)',
            fillBottom: 'rgba(8, 12, 22, 0.86)',
            borderColor: 'rgba(255, 215, 0, 0.35)',
            radius: 7,
            borderWidth: 1,
            topGloss: false
        });
        this._drawCoinIcon(ctx, W - 190, 28, 18);
        this._setTextCtx(ctx, 19, 'bold', 'right', false);
        ctx.fillStyle = CONSTANTS.COLORS.COIN_GOLD;
        ctx.fillText(i18n.formatNumber(session.coinsCollected), W - 100, 34);

        // Pause Button (exact hitbox preserved: W - 84 to W - 50, Y: 14 to 42)
        const pauseBtnX = W - 84;
        const btnY = 14;
        RenderHelpers.drawSciFiPanel(ctx, pauseBtnX, btnY, 34, 28, {
            fillTop: '#243149',
            fillBottom: '#162033',
            borderColor: '#415578',
            radius: 6,
            borderWidth: 1.2
        });
        IconRenderer.draw(ctx, 'pause', pauseBtnX + 17, btnY + 14, 15, '#ffffff');

        // Mute / Sound Button (exact hitbox preserved: W - 44 to W - 12, Y: 14 to 42)
        const btnX = W - 44;
        RenderHelpers.drawSciFiPanel(ctx, btnX, btnY, 32, 28, {
            fillTop: isMuted ? '#381a24' : '#243149',
            fillBottom: isMuted ? '#241018' : '#162033',
            borderColor: isMuted ? '#ff5566' : '#415578',
            radius: 6,
            borderWidth: 1.2
        });
        IconRenderer.draw(ctx, isMuted ? 'volume_off' : 'volume_on', btnX + 16, btnY + 14, 15, isMuted ? '#ff7a8a' : '#f8fafc');

        // Phase 10 Concurrent Multi-Power-Up Stack + Active Vehicle Duration/Event Pill (Desktop & Mobile EN/FA RTL safe zone)
        const isFa = i18n.getLanguage() === 'fa';
        const isCompactHud = W < 700;
        const puMgr = session.powerUpManager;
        const vehMgr = session.vehicleManager;
        const activePowerUps = (puMgr && typeof puMgr.getActiveList === 'function')
            ? puMgr.getActiveList()
            : ((puMgr && puMgr.isActive && puMgr.isActive()) ? [{
                id: puMgr.activeId,
                def: puMgr.getActiveDefinition(),
                ratio: puMgr.getRemainingRatio(),
                seconds: puMgr.getRemainingSeconds()
            }] : []);
        const hasVehicle = Boolean(vehMgr && vehMgr.isInsideVehicle && vehMgr.isInsideVehicle() && vehMgr.activeVehicle);

        if (hasVehicle) {
            const v = vehMgr.activeVehicle;
            const vd = v.def || {};
            const pillW = isCompactHud ? 232 : 306;
            const pillH = isCompactHud ? 44 : 48;
            const pillX = W * 0.5 - pillW * 0.5;
            const pillY = isCompactHud ? 62 : 8;
            RenderHelpers.drawSciFiPanel(ctx, pillX, pillY, pillW, pillH, {
                fillTop: 'rgba(14, 22, 38, 0.88)',
                fillBottom: 'rgba(9, 14, 26, 0.94)',
                borderColor: vd.color || '#f59e0b',
                accentColor: vd.color || '#f59e0b',
                accentSide: 'top',
                radius: 7,
                borderWidth: 1.3
            });
            const vName = isFa ? (vd.nameFa || vd.nameEn || v.id) : (vd.nameEn || v.id);
            const vHint = isFa ? (vd.hintFa || '') : (vd.hintEn || '');
            const durRatio = typeof vehMgr.getDurationRatio === 'function' ? vehMgr.getDurationRatio() : 1.0;
            const durSec = (typeof vehMgr.getDurationSeconds === 'function' ? vehMgr.getDurationSeconds() : 0).toFixed(1);

            this._setTextCtx(ctx, isCompactHud ? 10 : 11, '900', isRtl ? 'right' : 'left');
            ctx.fillStyle = vd.accent || '#fde047';
            ctx.fillText(vName, isRtl ? (pillX + pillW - 10) : (pillX + 10), pillY + 15);

            // Remaining duration readout + Armor HP pips on opposite side
            const durStr = i18n.t('hud.secondsUnit', { sec: i18n.formatDigits(durSec) });
            this._setTextCtx(ctx, 9.5, 'bold', isRtl ? 'left' : 'right', true);
            ctx.fillStyle = durRatio < 0.2 ? '#fca5a5' : '#f8fafc';
            ctx.fillText(durStr, isRtl ? (pillX + 10) : (pillX + pillW - 10), pillY + 15);

            // Active special-event highlight tag (GOLD SHOWER / DRAGON FIRE)
            const eventTag = (v.goldShowerPulseTimer > 0)
                ? i18n.t('hud.profitShowerTag')
                : (v.isBreathingFire ? i18n.t('hud.dragonFireTag') : null);
            if (eventTag) {
                this._setTextCtx(ctx, 8.5, '900', 'center');
                ctx.fillStyle = v.isBreathingFire ? '#fb923c' : '#fde047';
                ctx.fillText(eventTag, pillX + pillW * 0.5, pillY + 15);
            }

            // Duration bar
            const barX = pillX + 10;
            const barW = pillW - 20;
            const barY = pillY + 21;
            ctx.fillStyle = '#090e18';
            ctx.fillRect(barX, barY, barW, 5);
            ctx.fillStyle = durRatio < 0.2 ? '#ef4444' : (vd.color || '#10b981');
            const fillW = Math.max(2, barW * durRatio);
            ctx.fillRect(isRtl ? (barX + barW - fillW) : barX, barY, fillW, 5);

            if (vHint) {
                this._setTextCtx(ctx, isCompactHud ? 7.5 : 8.2, 'bold', 'center');
                ctx.fillStyle = '#cbd5e1';
                ctx.fillText(vHint, pillX + pillW * 0.5, pillY + pillH - 6);
            }
        }

        if (activePowerUps.length > 0) {
            const pW = isCompactHud ? 156 : 182;
            const pH = 28;
            const pGap = 4;
            // Anchor stacked power-up meters cleanly on the side away from the centered Vehicle bar
            const baseX = isRtl ? (W - 14 - pW) : 14;
            const baseY = isCompactHud ? (hasVehicle ? 114 : 62) : 64;

            for (let i = 0; i < activePowerUps.length; i++) {
                const entry = activePowerUps[i];
                const pDef = entry.def;
                if (!pDef) continue;
                const pY = baseY + i * (pH + pGap);
                const ratio = Math.max(0, Math.min(1, entry.ratio || 0));
                const secs = (entry.seconds || 0).toFixed(1);

                RenderHelpers.drawSciFiPanel(ctx, baseX, pY, pW, pH, {
                    fillTop: 'rgba(13, 20, 34, 0.86)',
                    fillBottom: 'rgba(8, 13, 24, 0.92)',
                    borderColor: pDef.color,
                    radius: 5,
                    borderWidth: 1.15,
                    topGloss: false
                });
                const pName = isFa ? (pDef.nameFa || pDef.nameEn) : (isCompactHud ? (pDef.shortEn || pDef.nameEn) : pDef.nameEn);
                this._setTextCtx(ctx, isCompactHud ? 9 : 9.5, '900', isRtl ? 'right' : 'left');
                ctx.fillStyle = pDef.accent || pDef.color;
                ctx.fillText(pName, isRtl ? (baseX + pW - 8) : (baseX + 8), pY + 12.5);

                this._setTextCtx(ctx, 9, 'bold', isRtl ? 'left' : 'right', true);
                ctx.fillStyle = '#f8fafc';
                ctx.fillText(i18n.t('hud.secondsUnit', { sec: i18n.formatDigits(secs) }), isRtl ? (baseX + 8) : (baseX + pW - 8), pY + 12.5);

                const barX = baseX + 8;
                const barW = pW - 16;
                const barY = pY + 18;
                ctx.fillStyle = '#0a101d';
                ctx.fillRect(barX, barY, barW, 5);
                ctx.fillStyle = pDef.color;
                const fillW = Math.max(2, barW * ratio);
                ctx.fillRect(isRtl ? (barX + barW - fillW) : barX, barY, fillW, 5);
            }
        }

        ctx.restore();
    }

    // --- MAIN MENU ---

    static renderStartScreen(ctx, session, isPortrait = false) {
        if (isPortrait) {
            return this.renderStartScreenPortrait(ctx, session);
        }
        ctx.save();
        const W = CONSTANTS.VIEW_WIDTH;
        const H = CONSTANTS.VIEW_HEIGHT;
        const isRtl = i18n.isRtl();
        const layout = this.getMainMenuLayout(isRtl, false);

        // 1. Atmospheric Key-Art Backdrop (extends vertically for seamless Mobile Portrait!)
        ctx.fillStyle = '#080c15';
        ctx.fillRect(-40, -1000, W + 80, 2600);

        const bannerImg = spriteManager.getImage('heroBanner');
        if (bannerImg) {
            ctx.save();
            ctx.globalAlpha = 0.24;
            // Maintain exact 2:1 aspect ratio covering 960x540 -> 1080x540 centered horizontally
            const drawH = H;
            const drawW = drawH * (bannerImg.naturalWidth / bannerImg.naturalHeight);
            const drawX = (W - drawW) * 0.5;
            ctx.drawImage(bannerImg, drawX, 0, drawW, drawH);
            ctx.restore();
        }

        // Rich dark sci-fi vignette preserving high contrast behind cards (cached per canvas ctx)
        const menuGrads = this._getMenuGradients(ctx, W, H);
        ctx.fillStyle = menuGrads.grad;
        ctx.fillRect(-40, -1000, W + 80, 2600);

        // 2. Top Branding Header Bar
        ctx.fillStyle = menuGrads.hdrGrad;
        ctx.fillRect(0, 0, W, 48);

        // Metallic cyan-gold header hairline
        ctx.fillStyle = menuGrads.lineGrad;
        ctx.fillRect(0, 46, W, 1.5);

        // Official Transparent Jet Rush Long Logo (exact 3:1 ratio: 120x40, never stretched!)
        const logoImg = spriteManager.getImage('logoLong');
        if (logoImg) {
            const logoH = 40;
            const logoW = Math.round(logoH * (logoImg.naturalWidth / logoImg.naturalHeight)); // 120px exact
            if (isRtl) {
                const lx = W - 26 - logoW;
                ctx.drawImage(logoImg, lx, 3, logoW, logoH);
                this._setTextCtx(ctx, 11, 'bold', 'right', false);
                ctx.fillStyle = '#5ee8ff';
                ctx.fillText(i18n.t('app.subtitle'), lx - 10, 29);
            } else {
                const lx = 26;
                ctx.drawImage(logoImg, lx, 3, logoW, logoH);
                this._setTextCtx(ctx, 11, 'bold', 'left', false);
                ctx.fillStyle = '#5ee8ff';
                ctx.fillText(i18n.t('app.subtitle'), lx + logoW + 10, 29);
            }
        } else {
            // Crisp fallback title before async WebP finishes decoding
            if (isRtl) {
                this._setTextCtx(ctx, 20, '900', 'right', false);
                ctx.fillStyle = '#ffffff';
                ctx.fillText(i18n.t('app.title'), W - 28, 30);
                this._setTextCtx(ctx, 11, 'bold', 'right', false);
                ctx.fillStyle = '#00e5ff';
                ctx.fillText(i18n.t('app.subtitle'), W - 115, 30);
            } else {
                this._setTextCtx(ctx, 20, '900', 'left', false);
                ctx.fillStyle = '#ffffff';
                ctx.fillText(i18n.t('app.title'), 28, 30);
                this._setTextCtx(ctx, 11, 'bold', 'left', false);
                ctx.fillStyle = '#00e5ff';
                ctx.fillText(i18n.t('app.subtitle'), 135, 30);
            }
        }

        // Header Shop Entry Button with live coin balance
        const shb = layout.shopBtn;
        if (shb) {
            const coinBal = Number(session.walletBalance !== null && session.walletBalance !== undefined ? session.walletBalance : Storage.getTotalCoins());
            RenderHelpers.drawSciFiPanel(ctx, shb.x, shb.y, shb.w, shb.h, {
                fillTop: '#2b2414',
                fillBottom: '#1a150b',
                borderColor: '#ffd54f',
                radius: 6,
                borderWidth: 1.3
            });
            IconRenderer.draw(ctx, 'shop', isRtl ? (shb.x + shb.w - 16) : (shb.x + 16), shb.y + 13, 13, '#ffd54f');
            this._setTextCtx(ctx, 10.5, 'bold', isRtl ? 'right' : 'left');
            ctx.fillStyle = '#ffd54f';
            ctx.fillText(i18n.t('header.shopBtn'), isRtl ? (shb.x + shb.w - 30) : (shb.x + 30), shb.y + 17);
            this._setTextCtx(ctx, 10.5, 'bold', isRtl ? 'left' : 'right', true);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(i18n.formatNumber(coinBal), isRtl ? (shb.x + 10) : (shb.x + shb.w - 10), shb.y + 17);
        }

        // Header Settings Button
        const sb = layout.settingsBtn;
        RenderHelpers.drawSciFiPanel(ctx, sb.x, sb.y, sb.w, sb.h, {
            fillTop: '#1b2b42',
            fillBottom: '#121d2e',
            borderColor: '#00e5ff',
            radius: 6,
            borderWidth: 1.2
        });
        IconRenderer.draw(ctx, 'settings', isRtl ? (sb.x + sb.w - 18) : (sb.x + 18), sb.y + 13, 13, '#6cf2ff');
        this._setTextCtx(ctx, 11, 'bold', 'center', false);
        ctx.fillStyle = '#6cf2ff';
        ctx.fillText(i18n.t('header.settingsBtn'), sb.x + sb.w / 2 + (isRtl ? -7 : 7), sb.y + 17);

        // Header Pilot Profile Box
        const pb = layout.profileBox;
        RenderHelpers.drawSciFiPanel(ctx, pb.x, pb.y, pb.w, pb.h, {
            fillTop: '#182336',
            fillBottom: '#111827',
            borderColor: '#2f4363',
            radius: 6,
            borderWidth: 1
        });

        const rawName = session.playerDisplayName || i18n.t('app.defaultPilotName');
        const shortName = rawName.length > 10 ? rawName.slice(0, 9) + '…' : rawName;
        if (isRtl) {
            this._setTextCtx(ctx, 11, 'normal', 'right', false);
            ctx.fillStyle = '#8fa3be';
            ctx.fillText(i18n.t('header.pilotPrefix'), pb.x + pb.w - 10, 27);
            this._setTextCtx(ctx, 12, 'bold', 'right', false);
            ctx.fillStyle = '#00e5ff';
            ctx.fillText(i18n.isolate(shortName), pb.x + pb.w - 58, 27);
            this._setTextCtx(ctx, 10, 'bold', 'left', false);
            ctx.fillStyle = '#ffcc00';
            ctx.fillText(i18n.t('header.editBtn'), pb.x + 10, 27);
        } else {
            this._setTextCtx(ctx, 11, 'normal', 'left', false);
            ctx.fillStyle = '#8fa3be';
            ctx.fillText(i18n.t('header.pilotPrefix'), pb.x + 10, 27);
            this._setTextCtx(ctx, 12, 'bold', 'left', false);
            ctx.fillStyle = '#00e5ff';
            ctx.fillText(shortName, pb.x + 54, 27);
            this._setTextCtx(ctx, 10, 'bold', 'right', false);
            ctx.fillStyle = '#ffcc00';
            ctx.fillText(i18n.t('header.editBtn'), pb.x + pb.w - 10, 27);
        }

        // === OPERATIONS COLUMN ===
        const mc = layout.missionCard;
        const isDailySelected = session.activeRunMode === 'daily';
        const isDailyUnavailable = Boolean(session.dailyChallengeError && !session.dailyChallenge);
        RenderHelpers.drawSciFiPanel(ctx, mc.x, mc.y, mc.w, mc.h, {
            fillTop: isDailySelected ? 'rgba(14, 38, 56, 0.94)' : 'rgba(20, 29, 46, 0.90)',
            fillBottom: isDailySelected ? 'rgba(9, 22, 36, 0.96)' : 'rgba(13, 19, 32, 0.95)',
            borderColor: isDailyUnavailable ? '#ff6e6e' : (isDailySelected ? '#00e5ff' : '#2d3f5e'),
            accentColor: isDailyUnavailable ? '#ff6e6e' : (isDailySelected ? '#00ffcc' : '#ffcc00'),
            accentSide: isRtl ? 'right' : 'left',
            radius: 8,
            borderWidth: isDailySelected ? 2 : 1.4
        });

        const ch = i18n.localizeChallenge(session.dailyChallenge);
        const textPadX = isRtl ? (mc.x + mc.w - 16) : (mc.x + 16);
        const badgePadX = isRtl ? (mc.x + 16) : (mc.x + mc.w - 16);

        // AI vs Standard Briefing / Active Daily / Unavailable badge
        const badgeLabel = isDailyUnavailable
            ? i18n.t('daily.unavailableBadge')
            : (isDailySelected
                ? i18n.t('menu.dailyActiveBadge')
                : (ch.isAi ? i18n.t('daily.aiBadge') : i18n.t('daily.standardBadge')));
        const badgeText = `[ ${badgeLabel} ]`;
        const badgeColor = isDailyUnavailable ? '#ff8a80' : ((isDailySelected || ch.isAi) ? '#00ffcc' : '#7e93ab');
        this._setTextCtx(ctx, 9, 'bold', isRtl ? 'left' : 'right', true);
        ctx.fillStyle = badgeColor;
        ctx.fillText(badgeText, badgePadX, mc.y + 22);
        const badgeW = ctx.measureText(badgeText).width;
        IconRenderer.draw(ctx, 'spark', isRtl ? (badgePadX + badgeW + 10) : (badgePadX - badgeW - 10), mc.y + 19, 10, badgeColor);

        // Title constrained away from badge
        const cardTitle = isDailyUnavailable ? i18n.t('daily.unavailableTitle') : ch.title;
        this._setTextCtx(ctx, 12.5, 'bold');
        ctx.fillStyle = isDailyUnavailable ? '#ff9e80' : '#ffd54f';
        const titleMaxW = mc.w - 160;
        const titleLines = RenderHelpers.wrapTextLines(ctx, cardTitle, titleMaxW, 1);
        ctx.fillText(titleLines[0] || cardTitle, textPadX, mc.y + 22);

        // Multi-line wrapped description (up to 2 lines cleanly inside 90px card)
        const cardDesc = (session.dailyChallengeLoading && !session.dailyChallenge)
            ? i18n.t('daily.loading')
            : (isDailyUnavailable ? i18n.t('daily.unavailableDesc') : ch.desc);
        this._setTextCtx(ctx, 10.5, 'normal');
        ctx.fillStyle = isDailyUnavailable ? '#ffcab8' : '#a8bdd4';
        if (session.dailyChallengeLoading && !session.dailyChallenge) {
            ctx.fillText(i18n.t('daily.loading'), textPadX, mc.y + 42);
        } else {
            const descLines = RenderHelpers.wrapTextLines(ctx, cardDesc, mc.w - 32, 2);
            for (let li = 0; li < descLines.length; li++) {
                ctx.fillText(descLines[li], textPadX, mc.y + 41 + li * 14);
            }
        }

        // Bottom row: UTC Reset Countdown + Player's Daily Best (or Sync Date)
        let remMs = 0;
        if (session.dailyChallenge && typeof session.dailyChallenge.remainingMs === 'number') {
            const elapsed = session.dailyChallengeFetchedAtMs ? (Date.now() - session.dailyChallengeFetchedAtMs) : 0;
            remMs = Math.max(0, session.dailyChallenge.remainingMs - elapsed);
        } else {
            const now = new Date();
            const endUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999);
            remMs = Math.max(0, endUtc - now.getTime());
        }
        const countdownStr = i18n.t('daily.resetsIn', { time: i18n.isolate(i18n.formatCountdown(remMs)) });

        this._setTextCtx(ctx, 10, 'bold', null, true);
        ctx.fillStyle = '#3deaff';
        ctx.fillText(countdownStr, textPadX, mc.y + 74);

        if (session.playerChallengeResult && typeof session.playerChallengeResult.distance === 'number') {
            this._setTextCtx(ctx, 10, 'bold', isRtl ? 'left' : 'right', true);
            ctx.fillStyle = '#00ffcc';
            ctx.fillText(
                i18n.t('daily.yourBest', { distance: i18n.formatDistance(session.playerChallengeResult.distance) }),
                badgePadX,
                mc.y + 74
            );
        } else {
            this._setTextCtx(ctx, 10, 'bold', isRtl ? 'left' : 'right', true);
            ctx.fillStyle = '#6f87a3';
            ctx.fillText(i18n.isolate(ch.date), badgePadX, mc.y + 74);
        }

        // 2. Difficulty Cards
        const activeDiff = (session.difficulty || 'pilot').toLowerCase();
        for (let i = 0; i < layout.diffCards.length; i++) {
            const dc = layout.diffCards[i];
            const isSelected = activeDiff === dc.id;

            RenderHelpers.drawSciFiPanel(ctx, dc.x, dc.y, dc.w, dc.h, {
                fillTop: isSelected ? 'rgba(28, 42, 66, 0.96)' : 'rgba(15, 22, 36, 0.88)',
                fillBottom: isSelected ? 'rgba(17, 25, 41, 0.98)' : 'rgba(11, 16, 28, 0.93)',
                borderColor: isSelected ? dc.color : '#23324a',
                accentColor: isSelected ? dc.color : null,
                accentSide: 'top',
                radius: 8,
                borderWidth: isSelected ? 2 : 1.1
            });

            const cardTextX = isRtl ? (dc.x + dc.w - 12) : (dc.x + 12);
            this._setTextCtx(ctx, 14, 'bold');
            ctx.fillStyle = dc.color;
            ctx.fillText(i18n.t(`difficulty.${dc.id}.name`), cardTextX, dc.y + 28);

            this._setTextCtx(ctx, 10, 'bold', null, true);
            ctx.fillStyle = isSelected ? '#ffffff' : '#6e86a0';
            ctx.fillText(i18n.t(`difficulty.${dc.id}.sub`), cardTextX, dc.y + 46);

            this._setTextCtx(ctx, 10, 'normal');
            ctx.fillStyle = isSelected ? '#b2c5db' : '#859bb3';
            ctx.fillText(i18n.t(`difficulty.${dc.id}.desc`), cardTextX, dc.y + 70);

            if (isSelected) {
                const checkX = isRtl ? (dc.x + 10) : (dc.x + dc.w - 32);
                RenderHelpers.roundedRectPath(ctx, checkX, dc.y + 11, 22, 16, 4);
                ctx.fillStyle = dc.color;
                ctx.fill();
                IconRenderer.draw(ctx, 'check', checkX + 11, dc.y + 19, 11, '#080c15');
            }
        }

        // 3. Primary Launch Mission Button (High-salience metallic bevel CTA)
        const pl = layout.playBtn;
        RenderHelpers.drawActionButton(ctx, pl.x, pl.y, pl.w, pl.h, {
            topColor: isDailySelected ? '#2effb8' : '#3af2ff',
            bottomColor: isDailySelected ? '#00a87e' : '#00a2d4',
            borderColor: isDailySelected ? '#a8ffe2' : '#a6faff',
            radius: 9,
            glowColor: isDailySelected ? 'rgba(0, 255, 204, 0.25)' : 'rgba(0, 229, 255, 0.22)'
        });

        IconRenderer.draw(ctx, 'play', isRtl ? (pl.x + pl.w / 2 + 95) : (pl.x + pl.w / 2 - 125), pl.y + 29, 18, '#06101c');
        this._setTextCtx(ctx, 22, '900', 'center');
        ctx.fillStyle = '#06101c';
        ctx.fillText(isDailySelected ? i18n.t('menu.playDailyBtn') : i18n.t('menu.launchTitle'), pl.x + pl.w / 2 + (isRtl ? -8 : 8), pl.y + 36);

        this._setTextCtx(ctx, 11, 'bold', 'center');
        ctx.fillStyle = '#0b253c';
        ctx.fillText(i18n.t('menu.launchHint'), pl.x + pl.w / 2, pl.y + 54);

        // 4. Controls Guide Card
        const cc = layout.controlsCard;
        RenderHelpers.drawSciFiPanel(ctx, cc.x, cc.y, cc.w, cc.h, {
            fillTop: 'rgba(16, 23, 37, 0.88)',
            fillBottom: 'rgba(11, 16, 27, 0.92)',
            borderColor: '#223047',
            radius: 7,
            borderWidth: 1,
            topGloss: false
        });

        this._setTextCtx(ctx, 11, 'normal', 'center');
        ctx.fillStyle = '#8ea5c0';
        ctx.fillText(i18n.t('menu.controlsGuide'), cc.x + cc.w / 2, cc.y + 26);

        // 5. Personal Best & Coins Summary
        const st = layout.statsCard;
        RenderHelpers.drawSciFiPanel(ctx, st.x, st.y, st.w, st.h, {
            fillTop: 'rgba(16, 23, 37, 0.88)',
            fillBottom: 'rgba(11, 16, 27, 0.92)',
            borderColor: '#223047',
            radius: 7,
            borderWidth: 1,
            topGloss: false
        });

        const bestDistStr = i18n.formatDistance(this._getActiveModeBest(session));
        const modeTag = `· ${this._getModeBadgeLabel(session)}`;
        const modeTagColor = isDailySelected ? '#00ffcc' : '#7da2c7';
        const displayBalance = Number(session.walletBalance !== null && session.walletBalance !== undefined ? session.walletBalance : Storage.getTotalCoins());
        const totalCoinsNumStr = i18n.formatNumber(displayBalance);
        if (isRtl) {
            this._setTextCtx(ctx, 11, 'normal', 'right');
            ctx.fillStyle = '#7e93ab';
            const bestLbl = i18n.t('menu.allTimeBest');
            ctx.fillText(bestLbl, st.x + st.w - 14, st.y + 26);
            const bestLblW = ctx.measureText(bestLbl).width;

            this._setTextCtx(ctx, 12, 'bold', 'right');
            ctx.fillStyle = '#ffd700';
            const bestValX = st.x + st.w - 20 - bestLblW;
            ctx.fillText(bestDistStr, bestValX, st.y + 26);
            const bestValW = ctx.measureText(bestDistStr).width;

            this._setTextCtx(ctx, 9, 'bold', 'right');
            ctx.fillStyle = modeTagColor;
            ctx.fillText(modeTag, bestValX - bestValW - 6, st.y + 26);

            this._setTextCtx(ctx, 11, 'normal', 'left');
            ctx.fillStyle = '#7e93ab';
            ctx.fillText(i18n.t('menu.totalBanked'), st.x + 86, st.y + 26);
            this._drawCoinIcon(ctx, st.x + 22, st.y + 21, 15);
            this._setTextCtx(ctx, 12, 'bold', 'left');
            ctx.fillStyle = '#00e5ff';
            ctx.fillText(totalCoinsNumStr, st.x + 34, st.y + 26);
        } else {
            this._setTextCtx(ctx, 11, 'normal', 'left');
            ctx.fillStyle = '#7e93ab';
            const bestLbl = i18n.t('menu.allTimeBest');
            ctx.fillText(bestLbl, st.x + 14, st.y + 26);
            const bestLblW = ctx.measureText(bestLbl).width;

            this._setTextCtx(ctx, 12, 'bold', 'left');
            ctx.fillStyle = '#ffd700';
            const bestValX = st.x + 20 + bestLblW;
            ctx.fillText(bestDistStr, bestValX, st.y + 26);
            const bestValW = ctx.measureText(bestDistStr).width;

            this._setTextCtx(ctx, 9, 'bold', 'left');
            ctx.fillStyle = modeTagColor;
            ctx.fillText(modeTag, bestValX + bestValW + 6, st.y + 26);

            this._setTextCtx(ctx, 11, 'normal', 'right');
            ctx.fillStyle = '#7e93ab';
            ctx.fillText(i18n.t('menu.totalBanked'), st.x + st.w - 94, st.y + 26);
            this._drawCoinIcon(ctx, st.x + st.w - 78, st.y + 21, 15);
            this._setTextCtx(ctx, 12, 'bold', 'right');
            ctx.fillStyle = '#00e5ff';
            ctx.fillText(totalCoinsNumStr, st.x + st.w - 16, st.y + 26);
        }

        // === LEADERBOARD COLUMN ===
        const lb = layout.lbCard;
        RenderHelpers.drawSciFiPanel(ctx, lb.x, lb.y, lb.w, lb.h, {
            fillTop: 'rgba(18, 26, 42, 0.90)',
            fillBottom: 'rgba(11, 16, 28, 0.95)',
            borderColor: '#2a3c59',
            accentColor: '#00e5ff',
            accentSide: 'top',
            radius: 8,
            borderWidth: 1.4
        });

        // Header
        this._setTextCtx(ctx, 13, 'bold', isRtl ? 'right' : 'left');
        ctx.fillStyle = '#ffffff';
        ctx.fillText(i18n.t('menu.leaderboardTitle'), isRtl ? (lb.x + lb.w - 16) : (lb.x + 16), lb.y + 25);

        let sourceLabel = i18n.t('menu.dbSourceEdge');
        if (session.leaderboardSource === 'cloudflare_d1' || session.leaderboardSource === 'arvan_dbaas') {
            sourceLabel = i18n.t('menu.dbSourceD1');
        }
        const rfb = layout.lbRefreshBtn;
        this._setTextCtx(ctx, 9.5, 'bold', isRtl ? 'left' : 'right', true);
        ctx.fillStyle = '#3deaff';
        ctx.fillText(`[ ${sourceLabel} ]`, isRtl ? (rfb.x + rfb.w + 8) : (rfb.x - 8), lb.y + 25);

        // Manual Leaderboard Refresh Button
        RenderHelpers.drawSciFiPanel(ctx, rfb.x, rfb.y, rfb.w, rfb.h, {
            fillTop: session.leaderboardLoading ? '#17324a' : '#1b2940',
            fillBottom: '#111a2b',
            borderColor: session.manualRefreshError ? '#ff6b6b' : '#355075',
            radius: 5,
            borderWidth: 1,
            topGloss: false
        });
        ctx.save();
        ctx.translate(rfb.x + rfb.w / 2, rfb.y + rfb.h / 2);
        if (session.leaderboardLoading && session.refreshSpinAngle) {
            ctx.rotate(session.refreshSpinAngle);
        }
        IconRenderer.draw(ctx, 'refresh', 0, 0, 13, session.leaderboardLoading ? '#00e5ff' : '#cbd5e1');
        ctx.restore();

        // Tabs (GLOBAL | DAILY | WEEKLY)
        const activeTab = session.activeLeaderboardTab || 'global';
        const isGlobal = activeTab === 'global';
        const isDaily = activeTab === 'daily';
        const isWeekly = activeTab === 'weekly';

        const tg = layout.tabGlobal;
        RenderHelpers.roundedRectPath(ctx, tg.x, tg.y, tg.w, tg.h, 5);
        ctx.fillStyle = isGlobal ? '#00e5ff' : '#192438';
        ctx.fill();
        this._setTextCtx(ctx, 10, 'bold', 'center');
        ctx.fillStyle = isGlobal ? '#08101c' : '#8ea5c0';
        ctx.fillText(i18n.t('menu.tabGlobal'), tg.x + tg.w / 2, tg.y + 17);

        const td = layout.tabDaily;
        RenderHelpers.roundedRectPath(ctx, td.x, td.y, td.w, td.h, 5);
        ctx.fillStyle = isDaily ? '#ffcc00' : '#192438';
        ctx.fill();
        this._setTextCtx(ctx, 10, 'bold', 'center');
        ctx.fillStyle = isDaily ? '#08101c' : '#8ea5c0';
        ctx.fillText(i18n.t('menu.tabDaily'), td.x + td.w / 2, td.y + 17);

        const tw = layout.tabWeekly;
        RenderHelpers.roundedRectPath(ctx, tw.x, tw.y, tw.w, tw.h, 5);
        ctx.fillStyle = isWeekly ? '#a855f7' : '#192438';
        ctx.fill();
        this._setTextCtx(ctx, 10, 'bold', 'center');
        ctx.fillStyle = isWeekly ? '#ffffff' : '#8ea5c0';
        ctx.fillText(i18n.t('menu.tabWeekly'), tw.x + tw.w / 2, tw.y + 17);

        const mf = layout.modeFilterPill;
        const filterDiffId = (session.activeLeaderboardDifficulty || activeDiff).toLowerCase();
        RenderHelpers.drawSciFiPanel(ctx, mf.x, mf.y, mf.w, mf.h, {
            fillTop: '#19263c',
            fillBottom: '#121c2e',
            borderColor: '#314766',
            radius: 5,
            borderWidth: 1,
            topGloss: false
        });
        this._setTextCtx(ctx, 10, 'bold', 'center', true);
        ctx.fillStyle = '#3deaff';
        ctx.fillText(i18n.t('menu.modeFilter', { mode: i18n.getDifficultyLabel(filterDiffId) }), mf.x + mf.w / 2, mf.y + 17);

        // Leaderboard Rows (Loading / Error / Empty / Real D1 Rows)
        const rows = session.edgeLeaderboard ? session.edgeLeaderboard.slice(0, 5) : [];
        if (session.leaderboardLoading && rows.length === 0) {
            this._setTextCtx(ctx, 12, 'normal', 'center');
            ctx.fillStyle = '#7bd9f5';
            ctx.fillText(i18n.t('menu.lbLoading'), lb.x + lb.w / 2, lb.y + 190);
        } else if (session.leaderboardError && rows.length === 0) {
            this._setTextCtx(ctx, 12, 'normal', 'center');
            ctx.fillStyle = '#ff9866';
            ctx.fillText(i18n.t('menu.lbError'), lb.x + lb.w / 2, lb.y + 184);
            const rb = layout.lbRetryBtn;
            RenderHelpers.drawSciFiPanel(ctx, rb.x, rb.y, rb.w, rb.h, {
                fillTop: '#24344f',
                fillBottom: '#172236',
                borderColor: '#3deaff',
                radius: 6,
                borderWidth: 1,
                topGloss: false
            });
            this._setTextCtx(ctx, 11, 'bold', 'center');
            ctx.fillStyle = '#ffffff';
            ctx.fillText(isRtl ? 'تلاش مجدد' : 'RETRY', rb.x + rb.w / 2, rb.y + 19);
        } else if (rows.length === 0) {
            this._setTextCtx(ctx, 12, 'normal', 'center');
            ctx.fillStyle = '#647994';
            ctx.fillText(i18n.t('menu.noRecordsLine1'), lb.x + lb.w / 2, lb.y + 180);
            ctx.fillText(i18n.t('menu.noRecordsLine2'), lb.x + lb.w / 2, lb.y + 204);
        } else {
            for (let i = 0; i < rows.length; i++) {
                const r = rows[i];
                const rowY = lb.y + 72 + i * 48;
                const isSelf = Boolean(r.isSelf || (session.playerId && r.playerId && r.playerId === session.playerId));
                const rowBorder = isSelf ? '#00e5ff' : (i === 0 ? 'rgba(255, 215, 0, 0.35)' : '#1f2d44');
                RenderHelpers.drawSciFiPanel(ctx, lb.x + 12, rowY, lb.w - 24, 42, {
                    fillTop: i === 0 ? 'rgba(34, 38, 48, 0.92)' : ((i % 2 === 0) ? 'rgba(22, 31, 48, 0.88)' : 'rgba(16, 23, 37, 0.88)'),
                    fillBottom: (i % 2 === 0) ? 'rgba(17, 24, 38, 0.92)' : 'rgba(13, 19, 31, 0.92)',
                    borderColor: rowBorder,
                    radius: 6,
                    borderWidth: 1,
                    topGloss: false
                });

                const rankNumStr = i18n.formatNumber(r.rank || (i + 1));
                let rankColor = '#8fa3be';
                const rankText = `#${rankNumStr}`;
                if (i === 0) rankColor = '#ffd700';
                else if (i === 1) rankColor = '#e0e6ed';
                else if (i === 2) rankColor = '#cd7f32';

                const pRaw = r.name || i18n.t('app.defaultPilotName');
                const pName = pRaw.length > 12 ? pRaw.slice(0, 11) + '…' : pRaw;
                const rowDist = i18n.formatDistance(r.distance);
                const rowCoins = i18n.t('menu.coinCount', { coins: i18n.formatNumber(r.coins || 0) });

                if (isRtl) {
                    this._setTextCtx(ctx, 12, 'bold', 'right');
                    ctx.fillStyle = rankColor;
                    ctx.fillText(rankText, lb.x + lb.w - 22, rowY + 25);

                    this._setTextCtx(ctx, 12.5, 'bold', 'right');
                    ctx.fillStyle = i === 0 ? '#ffffff' : '#bfd0e2';
                    ctx.fillText(i18n.isolate(pName), lb.x + lb.w - 74, rowY + 25);

                    this._setTextCtx(ctx, 12.5, 'bold', 'left', true);
                    ctx.fillStyle = '#ffd54f';
                    ctx.fillText(rowDist, lb.x + 22, rowY + 19);

                    this._setTextCtx(ctx, 9.5, 'normal', 'left');
                    ctx.fillStyle = '#738ca8';
                    ctx.fillText(rowCoins, lb.x + 22, rowY + 34);
                } else {
                    this._setTextCtx(ctx, 12, 'bold', 'left');
                    ctx.fillStyle = rankColor;
                    ctx.fillText(rankText, lb.x + 22, rowY + 25);

                    this._setTextCtx(ctx, 12.5, 'bold', 'left');
                    ctx.fillStyle = i === 0 ? '#ffffff' : '#bfd0e2';
                    ctx.fillText(pName, lb.x + 74, rowY + 25);

                    this._setTextCtx(ctx, 12.5, 'bold', 'right', true);
                    ctx.fillStyle = '#ffd54f';
                    ctx.fillText(rowDist, lb.x + lb.w - 22, rowY + 19);

                    this._setTextCtx(ctx, 9.5, 'normal', 'right');
                    ctx.fillStyle = '#738ca8';
                    ctx.fillText(rowCoins, lb.x + lb.w - 22, rowY + 34);
                }
            }
        }

        // Personal Global / Scope Rank Strip (visible even when player is outside Top 5)
        const prY = lb.y + lb.h - 62;
        this._renderPersonalRankStrip(ctx, session, lb.x + 12, prY, lb.w - 24, 34, isRtl);

        // Leaderboard Footer
        this._setTextCtx(ctx, 10, 'normal', 'center');
        ctx.fillStyle = '#536782';
        ctx.fillText(i18n.t('menu.leaderboardFooter'), lb.x + lb.w / 2, lb.y + lb.h - 10);

        // Bottom Screen Footer (single version badge retained in footer)
        this._setTextCtx(ctx, 10, 'bold', isRtl ? 'right' : 'left', true);
        ctx.fillStyle = '#4e627c';
        ctx.fillText(i18n.t('app.competitionFooter'), isRtl ? (W - 28) : 28, H - 14);

        this._setTextCtx(ctx, 10, 'bold', isRtl ? 'left' : 'right', true);
        ctx.fillText(i18n.t('app.versionFooter', { version: i18n.formatDigits(CONSTANTS.GAME_VERSION) }), isRtl ? 28 : (W - 28), H - 14);

        if (session.runStartError) {
            this.renderRunStartErrorModal(ctx, session, false);
        }

        ctx.restore();
    }

    static renderStartScreenPortrait(ctx, session) {
        ctx.save();
        const W = 420;
        const isRtl = i18n.isRtl();
        const layout = this.getMainMenuPortraitLayout(isRtl);
        session.menuContentHeight = layout.contentHeight;

        ctx.fillStyle = '#080c15';
        ctx.fillRect(0, 0, W, 1400);

        ctx.translate(0, -(session.menuScrollY || 0));

        // 1. Top Compact Bar
        ctx.fillStyle = '#0f1727';
        ctx.fillRect(0, 0, W, 44);
        ctx.fillStyle = 'rgba(0, 229, 255, 0.4)';
        ctx.fillRect(0, 42.5, W, 1.5);

        const logoImg = spriteManager.getImage('logoLong');
        if (logoImg) {
            const lh = 26;
            const lw = Math.round(lh * (logoImg.naturalWidth / logoImg.naturalHeight));
            const lx = isRtl ? (W - 12 - lw) : 12;
            ctx.drawImage(logoImg, lx, 9, lw, lh);
        } else {
            this._setTextCtx(ctx, 15, '900', isRtl ? 'right' : 'left');
            ctx.fillStyle = '#ffffff';
            ctx.fillText(i18n.t('app.title'), isRtl ? (W - 12) : 12, 28);
        }

        const sb = layout.settingsBtn;
        RenderHelpers.drawSciFiPanel(ctx, sb.x, sb.y, sb.w, sb.h, {
            fillTop: '#1b2b42', fillBottom: '#121d2e', borderColor: '#00e5ff', radius: 6, borderWidth: 1.2
        });
        IconRenderer.draw(ctx, 'settings', isRtl ? (sb.x + sb.w - 14) : (sb.x + 14), sb.y + 14, 12, '#6cf2ff');
        this._setTextCtx(ctx, 10, 'bold', 'center');
        ctx.fillStyle = '#6cf2ff';
        ctx.fillText(i18n.t('header.settingsBtn'), sb.x + sb.w / 2 + (isRtl ? -7 : 7), sb.y + 18);

        const pb = layout.profileBox;
        RenderHelpers.drawSciFiPanel(ctx, pb.x, pb.y, pb.w, pb.h, {
            fillTop: '#182336', fillBottom: '#111827', borderColor: '#2f4363', radius: 6, borderWidth: 1
        });
        const rawName = session.playerDisplayName || i18n.t('app.defaultPilotName');
        const shortName = rawName.length > 10 ? rawName.slice(0, 9) + '…' : rawName;
        IconRenderer.draw(ctx, 'edit', isRtl ? (pb.x + 14) : (pb.x + pb.w - 14), pb.y + 14, 11, '#ffcc00');
        this._setTextCtx(ctx, 11, 'bold', isRtl ? 'right' : 'left');
        ctx.fillStyle = '#00e5ff';
        ctx.fillText(i18n.isolate(shortName), isRtl ? (pb.x + pb.w - 10) : (pb.x + 10), pb.y + 18);

        // 2. Daily Mission Card (wrapped multi-line, zero truncation)
        const mc = layout.missionCard;
        const isDailySelected = session.activeRunMode === 'daily';
        const isDailyUnavailable = Boolean(session.dailyChallengeError && !session.dailyChallenge);
        RenderHelpers.drawSciFiPanel(ctx, mc.x, mc.y, mc.w, mc.h, {
            fillTop: isDailySelected ? 'rgba(14, 38, 56, 0.94)' : 'rgba(20, 29, 46, 0.92)',
            fillBottom: isDailySelected ? 'rgba(9, 22, 36, 0.96)' : 'rgba(13, 19, 32, 0.96)',
            borderColor: isDailyUnavailable ? '#ff6e6e' : (isDailySelected ? '#00e5ff' : '#2d3f5e'),
            accentColor: isDailyUnavailable ? '#ff6e6e' : (isDailySelected ? '#00ffcc' : '#ffcc00'),
            accentSide: isRtl ? 'right' : 'left',
            radius: 8,
            borderWidth: isDailySelected ? 2 : 1.4
        });
        const ch = i18n.localizeChallenge(session.dailyChallenge);
        const textPadX = isRtl ? (mc.x + mc.w - 14) : (mc.x + 14);
        const badgePadX = isRtl ? (mc.x + 14) : (mc.x + mc.w - 14);
        const badgeLabel = isDailyUnavailable
            ? i18n.t('daily.unavailableBadge')
            : (isDailySelected
                ? i18n.t('menu.dailyActiveBadge')
                : (ch.isAi ? i18n.t('daily.aiBadge') : i18n.t('daily.standardBadge')));
        this._setTextCtx(ctx, 9, 'bold', isRtl ? 'left' : 'right', true);
        ctx.fillStyle = isDailyUnavailable ? '#ff8a80' : ((isDailySelected || ch.isAi) ? '#00ffcc' : '#7e93ab');
        ctx.fillText(`[ ${badgeLabel} ]`, badgePadX, mc.y + 20);

        const cardTitle = isDailyUnavailable ? i18n.t('daily.unavailableTitle') : ch.title;
        this._setTextCtx(ctx, 12.5, 'bold');
        ctx.fillStyle = isDailyUnavailable ? '#ff9e80' : '#ffd54f';
        const tLines = RenderHelpers.wrapTextLines(ctx, cardTitle, mc.w - 140, 2);
        for (let i = 0; i < tLines.length; i++) {
            ctx.fillText(tLines[i], textPadX, mc.y + 21 + i * 16);
        }

        const descStartY = mc.y + 24 + tLines.length * 16;
        const cardDesc = (session.dailyChallengeLoading && !session.dailyChallenge)
            ? i18n.t('daily.loading')
            : (isDailyUnavailable ? i18n.t('daily.unavailableDesc') : ch.desc);
        this._setTextCtx(ctx, 10.5, 'normal');
        ctx.fillStyle = isDailyUnavailable ? '#ffcab8' : '#a8bdd4';
        const dLines = RenderHelpers.wrapTextLines(ctx, cardDesc, mc.w - 28, 2);
        for (let i = 0; i < dLines.length; i++) {
            ctx.fillText(dLines[i], textPadX, descStartY + i * 15);
        }

        let remMs = 0;
        if (session.dailyChallenge && typeof session.dailyChallenge.remainingMs === 'number') {
            const elapsed = session.dailyChallengeFetchedAtMs ? (Date.now() - session.dailyChallengeFetchedAtMs) : 0;
            remMs = Math.max(0, session.dailyChallenge.remainingMs - elapsed);
        }
        this._setTextCtx(ctx, 10, 'bold', null, true);
        ctx.fillStyle = '#3deaff';
        ctx.fillText(i18n.t('daily.resetsIn', { time: i18n.isolate(i18n.formatCountdown(remMs)) }), textPadX, mc.y + mc.h - 14);
        this._setTextCtx(ctx, 10, 'bold', isRtl ? 'left' : 'right', true);
        ctx.fillStyle = '#6f87a3';
        ctx.fillText(i18n.isolate(ch.date), badgePadX, mc.y + mc.h - 14);

        // 3. Difficulty Selector (3-up compact pills)
        const activeDiff = (session.difficulty || 'pilot').toLowerCase();
        for (let i = 0; i < layout.diffCards.length; i++) {
            const dc = layout.diffCards[i];
            const isSelected = activeDiff === dc.id;
            RenderHelpers.drawSciFiPanel(ctx, dc.x, dc.y, dc.w, dc.h, {
                fillTop: isSelected ? 'rgba(28, 42, 66, 0.96)' : 'rgba(15, 22, 36, 0.88)',
                fillBottom: isSelected ? 'rgba(17, 25, 41, 0.98)' : 'rgba(11, 16, 28, 0.93)',
                borderColor: isSelected ? dc.color : '#23324a', accentColor: isSelected ? dc.color : null, accentSide: 'top',
                radius: 8, borderWidth: isSelected ? 2 : 1.1
            });
            this._setTextCtx(ctx, 12.5, 'bold', 'center');
            ctx.fillStyle = dc.color;
            ctx.fillText(i18n.t(`difficulty.${dc.id}.name`), dc.x + dc.w / 2, dc.y + 25);
            this._setTextCtx(ctx, 9, 'bold', 'center', true);
            ctx.fillStyle = isSelected ? '#ffffff' : '#6e86a0';
            ctx.fillText(i18n.t(`difficulty.${dc.id}.sub`), dc.x + dc.w / 2, dc.y + 43);
            if (isSelected) {
                IconRenderer.draw(ctx, 'check', dc.x + dc.w - 13, dc.y + 13, 10, dc.color);
            }
        }

        // 4. Primary Launch Button + Shop Entry Button
        const pl = layout.playBtn;
        RenderHelpers.drawActionButton(ctx, pl.x, pl.y, pl.w, pl.h, {
            topColor: isDailySelected ? '#2effb8' : '#3af2ff',
            bottomColor: isDailySelected ? '#00a87e' : '#00a2d4',
            borderColor: isDailySelected ? '#a8ffe2' : '#a6faff',
            radius: 9,
            glowColor: isDailySelected ? 'rgba(0, 255, 204, 0.25)' : 'rgba(0, 229, 255, 0.22)'
        });
        IconRenderer.draw(ctx, 'play', isRtl ? (pl.x + pl.w - 22) : (pl.x + 22), pl.y + 21, 14, '#06101c');
        this._setTextCtx(ctx, 16, '900', 'center');
        ctx.fillStyle = '#06101c';
        ctx.fillText(isDailySelected ? i18n.t('menu.playDailyBtn') : i18n.t('menu.launchTitle'), pl.x + pl.w / 2 + (isRtl ? -6 : 6), pl.y + 26);
        this._setTextCtx(ctx, 9, 'bold', 'center');
        ctx.fillStyle = '#0b253c';
        ctx.fillText(i18n.t('menu.launchHint'), pl.x + pl.w / 2, pl.y + 42);

        const shbP = layout.shopBtn;
        const pCoinBal = Number(session.walletBalance !== null && session.walletBalance !== undefined ? session.walletBalance : Storage.getTotalCoins());
        RenderHelpers.drawSciFiPanel(ctx, shbP.x, shbP.y, shbP.w, shbP.h, {
            fillTop: '#2e2513', bottomColor: '#1b150a', fillBottom: '#1b150a',
            borderColor: '#ffd54f', accentColor: '#ffd54f', accentSide: 'top', radius: 9, borderWidth: 1.6
        });
        IconRenderer.draw(ctx, 'shop', isRtl ? (shbP.x + shbP.w - 22) : (shbP.x + 22), shbP.y + 21, 15, '#ffd54f');
        this._setTextCtx(ctx, 12.5, '900', 'center');
        ctx.fillStyle = '#ffd54f';
        ctx.fillText(i18n.t('shop.btnLabel'), shbP.x + shbP.w / 2 + (isRtl ? -8 : 8), shbP.y + 25);
        this._setTextCtx(ctx, 10, 'bold', 'center', true);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(i18n.formatNumber(pCoinBal), shbP.x + shbP.w / 2, shbP.y + 42);

        // 5. Stats Strip
        const st = layout.statsCard;
        RenderHelpers.drawSciFiPanel(ctx, st.x, st.y, st.w, st.h, {
            fillTop: 'rgba(16, 23, 37, 0.9)', fillBottom: 'rgba(11, 16, 27, 0.94)', borderColor: '#223047', radius: 7, borderWidth: 1, topGloss: false
        });
        const bestDistStr = i18n.formatDistance(this._getActiveModeBest(session));
        const modeTag = `· ${this._getModeBadgeLabel(session)}`;
        const modeTagColor = isDailySelected ? '#00ffcc' : '#7da2c7';
        const totalCoinsStr = i18n.formatNumber(pCoinBal);
        const bestText = `${i18n.t('menu.allTimeBest')} ${bestDistStr}`;
        this._setTextCtx(ctx, 10.5, 'bold', isRtl ? 'right' : 'left');
        ctx.fillStyle = '#ffd700';
        const bestAnchorX = isRtl ? (st.x + st.w - 12) : (st.x + 12);
        ctx.fillText(bestText, bestAnchorX, st.y + 21);
        const bestTextW = ctx.measureText(bestText).width;
        this._setTextCtx(ctx, 9, 'bold', isRtl ? 'right' : 'left');
        ctx.fillStyle = modeTagColor;
        ctx.fillText(modeTag, isRtl ? (bestAnchorX - bestTextW - 6) : (bestAnchorX + bestTextW + 6), st.y + 21);
        this._setTextCtx(ctx, 10.5, 'bold', isRtl ? 'left' : 'right');
        ctx.fillStyle = '#00e5ff';
        ctx.fillText(`${i18n.t('menu.totalBanked')} ${totalCoinsStr}`, isRtl ? (st.x + 12) : (st.x + st.w - 12), st.y + 21);

        // 6. Leaderboard Panel
        const lb = layout.lbCard;
        RenderHelpers.drawSciFiPanel(ctx, lb.x, lb.y, lb.w, lb.h, {
            fillTop: 'rgba(18, 26, 42, 0.92)', fillBottom: 'rgba(11, 16, 28, 0.96)',
            borderColor: '#2a3c59', accentColor: '#00e5ff', accentSide: 'top', radius: 8, borderWidth: 1.4
        });
        this._setTextCtx(ctx, 13, 'bold', isRtl ? 'right' : 'left');
        ctx.fillStyle = '#ffffff';
        ctx.fillText(i18n.t('menu.leaderboardTitle'), isRtl ? (lb.x + lb.w - 14) : (lb.x + 14), lb.y + 26);

        let sourceLabel = i18n.t('menu.dbSourceEdge');
        if (session.leaderboardSource === 'cloudflare_d1' || session.leaderboardSource === 'arvan_dbaas') {
            sourceLabel = i18n.t('menu.dbSourceD1');
        }
        const rfb = layout.lbRefreshBtn;
        this._setTextCtx(ctx, 9.5, 'bold', isRtl ? 'left' : 'right', true);
        ctx.fillStyle = '#3deaff';
        ctx.fillText(`[ ${sourceLabel} ]`, isRtl ? (rfb.x + rfb.w + 8) : (rfb.x - 8), lb.y + 26);

        RenderHelpers.drawSciFiPanel(ctx, rfb.x, rfb.y, rfb.w, rfb.h, {
            fillTop: '#1b2940', fillBottom: '#111a2b', borderColor: session.manualRefreshError ? '#ff6b6b' : '#355075', radius: 5, borderWidth: 1, topGloss: false
        });
        ctx.save();
        ctx.translate(rfb.x + rfb.w / 2, rfb.y + rfb.h / 2);
        if (session.leaderboardLoading && session.refreshSpinAngle) ctx.rotate(session.refreshSpinAngle);
        IconRenderer.draw(ctx, 'refresh', 0, 0, 13, session.leaderboardLoading ? '#00e5ff' : '#cbd5e1');
        ctx.restore();

        const activeTab = session.activeLeaderboardTab || 'global';
        const tabs = [
            { r: layout.tabGlobal, active: activeTab === 'global', color: '#00e5ff', txt: '#08101c', label: i18n.t('menu.tabGlobal') },
            { r: layout.tabDaily, active: activeTab === 'daily', color: '#ffcc00', txt: '#08101c', label: i18n.t('menu.tabDaily') },
            { r: layout.tabWeekly, active: activeTab === 'weekly', color: '#a855f7', txt: '#ffffff', label: i18n.t('menu.tabWeekly') }
        ];
        for (const t of tabs) {
            RenderHelpers.roundedRectPath(ctx, t.r.x, t.r.y, t.r.w, t.r.h, 5);
            ctx.fillStyle = t.active ? t.color : '#192438';
            ctx.fill();
            this._setTextCtx(ctx, 10, 'bold', 'center');
            ctx.fillStyle = t.active ? t.txt : '#8ea5c0';
            ctx.fillText(t.label, t.r.x + t.r.w / 2, t.r.y + 18);
        }
        const mf = layout.modeFilterPill;
        RenderHelpers.drawSciFiPanel(ctx, mf.x, mf.y, mf.w, mf.h, {
            fillTop: '#19263c', fillBottom: '#121c2e', borderColor: '#314766', radius: 5, borderWidth: 1, topGloss: false
        });
        this._setTextCtx(ctx, 9.5, 'bold', 'center', true);
        ctx.fillStyle = '#3deaff';
        ctx.fillText(i18n.t('menu.modeFilter', { mode: i18n.getDifficultyLabel((session.activeLeaderboardDifficulty || activeDiff).toLowerCase()) }), mf.x + mf.w / 2, mf.y + 18);

        const rows = session.edgeLeaderboard ? session.edgeLeaderboard.slice(0, 5) : [];
        if (session.leaderboardLoading && rows.length === 0) {
            this._setTextCtx(ctx, 12, 'normal', 'center');
            ctx.fillStyle = '#7bd9f5';
            ctx.fillText(i18n.t('menu.lbLoading'), lb.x + lb.w / 2, lb.y + 170);
        } else if (rows.length === 0) {
            this._setTextCtx(ctx, 11.5, 'normal', 'center');
            ctx.fillStyle = '#647994';
            ctx.fillText(i18n.t('menu.noRecordsLine1'), lb.x + lb.w / 2, lb.y + 170);
        } else {
            for (let i = 0; i < rows.length; i++) {
                const r = rows[i];
                const rowY = lb.y + 72 + i * 44;
                const isSelf = Boolean(r.isSelf || (session.playerId && r.playerId && r.playerId === session.playerId));
                RenderHelpers.drawSciFiPanel(ctx, lb.x + 10, rowY, lb.w - 20, 38, {
                    fillTop: (i % 2 === 0) ? 'rgba(22, 31, 48, 0.9)' : 'rgba(16, 23, 37, 0.9)',
                    fillBottom: 'rgba(13, 19, 31, 0.94)',
                    borderColor: isSelf ? '#00e5ff' : (i === 0 ? 'rgba(255, 215, 0, 0.35)' : '#1f2d44'), radius: 6, borderWidth: 1, topGloss: false
                });
                const rankStr = `#${i18n.formatNumber(r.rank || (i + 1))}`;
                const pName = (r.name || i18n.t('app.defaultPilotName')).slice(0, 14);
                const distStr = i18n.formatDistance(r.distance);
                this._setTextCtx(ctx, 11.5, 'bold', isRtl ? 'right' : 'left');
                ctx.fillStyle = i === 0 ? '#ffd700' : (i === 1 ? '#e0e6ed' : (i === 2 ? '#cd7f32' : '#8fa3be'));
                ctx.fillText(rankStr, isRtl ? (lb.x + lb.w - 20) : (lb.x + 20), rowY + 23);
                ctx.fillStyle = '#e2e8f0';
                ctx.fillText(i18n.isolate(pName), isRtl ? (lb.x + lb.w - 60) : (lb.x + 60), rowY + 23);
                this._setTextCtx(ctx, 12, 'bold', isRtl ? 'left' : 'right', true);
                ctx.fillStyle = '#ffd54f';
                ctx.fillText(distStr, isRtl ? (lb.x + 20) : (lb.x + lb.w - 20), rowY + 23);
            }
        }

        // Personal Rank Strip in Portrait
        this._renderPersonalRankStrip(ctx, session, lb.x + 10, lb.y + lb.h - 44, lb.w - 20, 34, isRtl);

        // Footer
        this._setTextCtx(ctx, 9.5, 'bold', 'center', true);
        ctx.fillStyle = '#4e627c';
        ctx.fillText(i18n.t('app.versionFooter', { version: i18n.formatDigits(CONSTANTS.GAME_VERSION) }), W / 2, lb.y + lb.h + 22);

        if (session.runStartError) {
            this.renderRunStartErrorModal(ctx, session, true);
        }

        ctx.restore();
    }

    static getRunStartErrorLayout(isPortrait = false) {
        const W = isPortrait ? 420 : CONSTANTS.VIEW_WIDTH;
        const H = isPortrait ? 640 : CONSTANTS.VIEW_HEIGHT;
        const modalW = isPortrait ? 364 : 440;
        const modalH = 186;
        const modalX = Math.round((W - modalW) / 2);
        const modalY = Math.round((H - modalH) / 2) - 10;
        const btnW = Math.round((modalW - 56) / 2);
        const btnH = 38;
        const btnY = modalY + modalH - 52;
        return {
            modal: { x: modalX, y: modalY, w: modalW, h: modalH },
            retryBtn: { x: modalX + 20, y: btnY, w: btnW, h: btnH },
            closeBtn: { x: modalX + 36 + btnW, y: btnY, w: btnW, h: btnH }
        };
    }

    static renderRunStartErrorModal(ctx, session, isPortrait = false) {
        const W = isPortrait ? 420 : CONSTANTS.VIEW_WIDTH;
        const H = isPortrait ? 900 : CONSTANTS.VIEW_HEIGHT;
        const L = this.getRunStartErrorLayout(isPortrait);
        const m = L.modal;
        ctx.save();
        ctx.fillStyle = 'rgba(6, 10, 18, 0.78)';
        ctx.fillRect(0, 0, W, H);
        RenderHelpers.drawSciFiPanel(ctx, m.x, m.y, m.w, m.h, {
            fillTop: 'rgba(34, 18, 28, 0.96)',
            fillBottom: 'rgba(18, 12, 22, 0.98)',
            borderColor: '#ff5268',
            accentColor: '#ff5268',
            accentSide: 'top',
            radius: 10,
            borderWidth: 1.8
        });
        this._setTextCtx(ctx, 15, '900', 'center');
        ctx.fillStyle = '#ff6b7f';
        ctx.fillText(i18n.t('menu.runStartErrTitle'), m.x + m.w / 2, m.y + 34);

        this._setTextCtx(ctx, 11.5, 'normal', 'center');
        ctx.fillStyle = '#d6e3f2';
        const lines = RenderHelpers.wrapTextLines(ctx, i18n.t('menu.runStartErrBody'), m.w - 40, 3);
        for (let i = 0; i < lines.length; i++) {
            ctx.fillText(lines[i], m.x + m.w / 2, m.y + 64 + i * 16);
        }

        const codeStr = session.runStartError && session.runStartError.code ? `[ ${session.runStartError.code} ]` : '';
        if (codeStr) {
            this._setTextCtx(ctx, 9.5, 'bold', 'center', true);
            ctx.fillStyle = '#92a8c2';
            ctx.fillText(codeStr, m.x + m.w / 2, m.y + 118);
        }

        RenderHelpers.drawActionButton(ctx, L.retryBtn.x, L.retryBtn.y, L.retryBtn.w, L.retryBtn.h, {
            topColor: '#3af2ff', bottomColor: '#009ec9', borderColor: '#a6faff', radius: 7
        });
        this._setTextCtx(ctx, 13, '900', 'center');
        ctx.fillStyle = '#06101c';
        ctx.fillText(i18n.t('menu.runStartRetry'), L.retryBtn.x + L.retryBtn.w / 2, L.retryBtn.y + 24);

        RenderHelpers.drawSciFiPanel(ctx, L.closeBtn.x, L.closeBtn.y, L.closeBtn.w, L.closeBtn.h, {
            fillTop: '#1c273b', fillBottom: '#111826', borderColor: '#3b4e6d', radius: 7, borderWidth: 1.2, topGloss: false
        });
        this._setTextCtx(ctx, 13, 'bold', 'center');
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(i18n.t('menu.runStartClose'), L.closeBtn.x + L.closeBtn.w / 2, L.closeBtn.y + 24);
        ctx.restore();
    }

    static renderSyncingSessionPill(ctx, viewW = CONSTANTS.VIEW_WIDTH) {
        const pw = 250;
        const ph = 30;
        const px = Math.round((viewW - pw) / 2);
        const py = CONSTANTS.FLOOR_Y - 52;
        ctx.save();
        RenderHelpers.drawSciFiPanel(ctx, px, py, pw, ph, {
            fillTop: 'rgba(13, 24, 42, 0.88)',
            fillBottom: 'rgba(8, 15, 28, 0.94)',
            borderColor: '#00e5ff',
            radius: 15,
            borderWidth: 1.2,
            topGloss: false
        });
        this._setTextCtx(ctx, 11, 'bold', 'center');
        ctx.fillStyle = '#7bf4ff';
        ctx.fillText(i18n.t('menu.syncingSession'), px + pw / 2, py + 19);
        ctx.restore();
    }

    static _renderPersonalRankStrip(ctx, session, x, y, w, h, isRtl) {
        const pr = session.playerRank;
        const hasRank = Boolean(pr && typeof pr.rank === 'number' && pr.rank >= 1);
        const isFirst = hasRank && pr.rank === 1;
        RenderHelpers.drawSciFiPanel(ctx, x, y, w, h, {
            fillTop: hasRank ? 'rgba(0, 229, 255, 0.14)' : 'rgba(18, 27, 44, 0.85)',
            fillBottom: hasRank ? 'rgba(9, 25, 42, 0.94)' : 'rgba(12, 18, 30, 0.92)',
            borderColor: isFirst ? '#ffd700' : (hasRank ? '#00e5ff' : '#253650'),
            radius: 6,
            borderWidth: hasRank ? 1.3 : 1,
            topGloss: false
        });

        if (session.leaderboardLoading && !hasRank) {
            this._setTextCtx(ctx, 10.5, 'bold', 'center');
            ctx.fillStyle = '#7bd9f5';
            ctx.fillText(i18n.t('menu.rankLoading'), x + w / 2, y + 21);
            return;
        }
        if (session.leaderboardError && !hasRank) {
            this._setTextCtx(ctx, 10.5, 'bold', 'center');
            ctx.fillStyle = '#ff9866';
            ctx.fillText(i18n.t('menu.rankError'), x + w / 2, y + 21);
            return;
        }
        if (!hasRank) {
            this._setTextCtx(ctx, 10.5, 'bold', 'center');
            ctx.fillStyle = '#7c93ad';
            ctx.fillText(i18n.t('menu.unranked'), x + w / 2, y + 21);
            return;
        }

        const rankLabel = i18n.t('menu.yourRank', { rank: i18n.formatNumber(pr.rank) });
        const distLabel = typeof pr.distance === 'number' ? i18n.formatDistance(pr.distance) : '';
        if (isRtl) {
            this._setTextCtx(ctx, 11.5, 'bold', 'right');
            ctx.fillStyle = isFirst ? '#ffd700' : '#3deaff';
            ctx.fillText(rankLabel, x + w - 12, y + 21);
            if (distLabel) {
                this._setTextCtx(ctx, 11.5, 'bold', 'left', true);
                ctx.fillStyle = '#ffd54f';
                ctx.fillText(distLabel, x + 12, y + 21);
            }
        } else {
            this._setTextCtx(ctx, 11.5, 'bold', 'left');
            ctx.fillStyle = isFirst ? '#ffd700' : '#3deaff';
            ctx.fillText(rankLabel, x + 12, y + 21);
            if (distLabel) {
                this._setTextCtx(ctx, 11.5, 'bold', 'right', true);
                ctx.fillStyle = '#ffd54f';
                ctx.fillText(distLabel, x + w - 12, y + 21);
            }
        }
    }

    // --- DEDICATED SETTINGS SCREEN ---

    static renderSettingsScreen(ctx, session, audioManager, isPortrait = false, viewW = CONSTANTS.VIEW_WIDTH) {
        ctx.save();
        const W = isPortrait ? 420 : viewW;
        const H = CONSTANTS.VIEW_HEIGHT;
        const isRtl = i18n.isRtl();
        const currentLang = i18n.getLanguage();
        const layout = this.getSettingsLayout(isRtl, isPortrait);
        const audioSnap = audioManager.getVolumeSettings
            ? audioManager.getVolumeSettings()
            : { muted: audioManager.isMuted, masterVolume: 0.85, musicVolume: 0.55, sfxVolume: 0.90 };

        // Full dark futuristic backdrop
        const bgH = isPortrait ? 1200 : H;
        const grad = ctx.createLinearGradient(0, 0, 0, bgH);
        grad.addColorStop(0, 'rgba(8, 12, 20, 0.96)');
        grad.addColorStop(1, 'rgba(11, 17, 30, 0.99)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, bgH);

        // Header Bar
        const hy = layout.headerY || 0;
        const hh = isPortrait ? 54 : 48;
        ctx.fillStyle = '#0d1422';
        ctx.fillRect(0, hy, W, hh);
        ctx.fillStyle = 'rgba(0, 229, 255, 0.42)';
        ctx.fillRect(0, hy + hh - 1.5, W, 1.5);

        const titleX = isRtl ? (W - (isPortrait ? 38 : 50)) : (isPortrait ? 38 : 50);
        IconRenderer.draw(ctx, 'settings', isRtl ? (W - (isPortrait ? 22 : 34)) : (isPortrait ? 22 : 34), hy + (isPortrait ? 27 : 24), isPortrait ? 16 : 16, '#3deaff');
        this._setTextCtx(ctx, isPortrait ? 18 : 20, '900', isRtl ? 'right' : 'left');
        ctx.fillStyle = '#3deaff';
        ctx.fillText(i18n.t('settings.title'), titleX, hy + (isPortrait ? 33 : 31));

        // Header Back Pill
        const bh = layout.backHeaderBtn;
        RenderHelpers.drawSciFiPanel(ctx, bh.x, bh.y, bh.w, bh.h, {
            fillTop: '#1d2b42',
            fillBottom: '#131d2f',
            borderColor: '#41577a',
            radius: 6,
            borderWidth: 1.2
        });
        IconRenderer.draw(ctx, isRtl ? 'back_rtl' : 'back_ltr', isRtl ? (bh.x + bh.w - 16) : (bh.x + 16), bh.y + bh.h / 2, 13, '#ffffff');
        this._setTextCtx(ctx, isPortrait ? 12 : 11, 'bold', 'center');
        ctx.fillStyle = '#ffffff';
        ctx.fillText(i18n.t('settings.back'), bh.x + bh.w / 2 + (isRtl ? -7 : 7), bh.y + (isPortrait ? 20 : 18));

        // === CARD 1: AUDIO CONTROLS ===
        const ac = layout.audioCard;
        RenderHelpers.drawSciFiPanel(ctx, ac.x, ac.y, ac.w, ac.h, {
            fillTop: 'rgba(19, 27, 44, 0.94)',
            fillBottom: 'rgba(12, 18, 31, 0.98)',
            borderColor: '#2a3d5c',
            accentColor: '#00e5ff',
            accentSide: isRtl ? 'right' : 'left',
            radius: 9,
            borderWidth: 1.5
        });

        this._setTextCtx(ctx, isPortrait ? 15 : 14, 'bold', isRtl ? 'right' : 'left');
        ctx.fillStyle = '#ffffff';
        ctx.fillText(i18n.t('settings.audioSection'), isRtl ? (ac.x + ac.w - (isPortrait ? 18 : 24)) : (ac.x + (isPortrait ? 18 : 24)), ac.y + (isPortrait ? 32 : 34));

        // Global Mute Toggle Pill
        const mb = layout.muteBtn;
        RenderHelpers.drawSciFiPanel(ctx, mb.x, mb.y, mb.w, mb.h, {
            fillTop: audioSnap.muted ? 'rgba(255, 51, 68, 0.22)' : 'rgba(0, 229, 255, 0.16)',
            fillBottom: audioSnap.muted ? 'rgba(160, 20, 35, 0.22)' : 'rgba(0, 140, 180, 0.14)',
            borderColor: audioSnap.muted ? '#ff3344' : '#00e5ff',
            radius: 6,
            borderWidth: 1.2,
            topGloss: false
        });
        IconRenderer.draw(ctx, audioSnap.muted ? 'volume_off' : 'volume_on', isRtl ? (mb.x + mb.w - 16) : (mb.x + 16), mb.y + mb.h / 2, 13, audioSnap.muted ? '#ff6b7a' : '#3deaff');
        this._setTextCtx(ctx, isPortrait ? 11.5 : 11, 'bold', 'center');
        ctx.fillStyle = audioSnap.muted ? '#ff6b7a' : '#3deaff';
        const muteLabel = audioSnap.muted ? i18n.t('settings.muteOn') : i18n.t('settings.muteOff');
        ctx.fillText(muteLabel, mb.x + mb.w / 2 + (isRtl ? -7 : 7), mb.y + (isPortrait ? 18 : 18));

        // Divider
        ctx.strokeStyle = '#1e2c44';
        ctx.beginPath();
        ctx.moveTo(ac.x + 20, ac.y + (isPortrait ? 74 : 56));
        ctx.lineTo(ac.x + ac.w - 20, ac.y + (isPortrait ? 74 : 56));
        ctx.stroke();

        // Render 3 Sliders
        const valueByKey = {
            master: audioSnap.masterVolume,
            music: audioSnap.musicVolume,
            sfx: audioSnap.sfxVolume
        };
        const activeColorByKey = {
            master: '#00e5ff',
            music: '#ffcc00',
            sfx: '#00ffcc'
        };

        for (let i = 0; i < layout.sliders.length; i++) {
            const sl = layout.sliders[i];
            const val = valueByKey[sl.key] ?? 0.5;
            const isDraggingThis = session.activeSettingsSlider === sl.key;
            const color = audioSnap.muted ? '#4a5c73' : activeColorByKey[sl.key];

            const labelY = sl.trackY - (isPortrait ? 14 : 16);
            this._setTextCtx(ctx, isPortrait ? 12 : 12, 'bold', isRtl ? 'right' : 'left');
            ctx.fillStyle = audioSnap.muted ? '#6c7c92' : '#dbe6f2';
            ctx.fillText(i18n.t(sl.labelKey), isRtl ? (sl.trackX + sl.trackW) : sl.trackX, labelY);

            this._setTextCtx(ctx, isPortrait ? 12 : 12, 'bold', isRtl ? 'left' : 'right', true);
            ctx.fillStyle = color;
            ctx.fillText(i18n.formatPercent(val), isRtl ? sl.trackX : (sl.trackX + sl.trackW), labelY);

            const trackH = isPortrait ? 9 : 8;
            RenderHelpers.roundedRectPath(ctx, sl.trackX, sl.trackY - trackH / 2, sl.trackW, trackH, trackH / 2);
            ctx.fillStyle = '#090e18';
            ctx.fill();
            ctx.strokeStyle = '#283852';
            ctx.lineWidth = 1;
            ctx.stroke();

            const fillW = sl.trackW * val;
            if (fillW > 2) {
                const fillX = isRtl ? (sl.trackX + sl.trackW - fillW) : sl.trackX;
                RenderHelpers.roundedRectPath(ctx, fillX, sl.trackY - trackH / 2, fillW, trackH, trackH / 2);
                ctx.fillStyle = color;
                ctx.fill();
            }

            const thumbX = isRtl ? (sl.trackX + sl.trackW - fillW) : (sl.trackX + fillW);
            const thumbR = isPortrait ? (isDraggingThis ? 16 : 14) : (isDraggingThis ? 11 : 9);
            ctx.beginPath();
            ctx.arc(thumbX, sl.trackY, thumbR, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = color;
            ctx.stroke();
        }

        // Preview Sound Button
        const pb = layout.previewBtn;
        const previewDisabled = audioSnap.muted || audioSnap.masterVolume <= 0 || audioSnap.sfxVolume <= 0;
        RenderHelpers.drawSciFiPanel(ctx, pb.x, pb.y, pb.w, pb.h, {
            fillTop: previewDisabled ? '#151c29' : '#1b2c44',
            fillBottom: previewDisabled ? '#101622' : '#122034',
            borderColor: previewDisabled ? '#2a3548' : '#00ffcc',
            radius: 7,
            borderWidth: 1.2
        });
        this._setTextCtx(ctx, isPortrait ? 12.5 : 12, 'bold', 'center');
        ctx.fillStyle = previewDisabled ? '#6b7d93' : '#00ffcc';
        ctx.fillText(
            previewDisabled ? i18n.t('settings.previewMutedNote') : i18n.t('settings.previewSfx'),
            pb.x + pb.w / 2,
            pb.y + (isPortrait ? 23 : 23)
        );

        // === CARD 2: LANGUAGE & RESET ===
        const lc = layout.langCard;
        RenderHelpers.drawSciFiPanel(ctx, lc.x, lc.y, lc.w, lc.h, {
            fillTop: 'rgba(19, 27, 44, 0.94)',
            fillBottom: 'rgba(12, 18, 31, 0.98)',
            borderColor: '#2a3d5c',
            accentColor: '#ffcc00',
            accentSide: isRtl ? 'right' : 'left',
            radius: 9,
            borderWidth: 1.5
        });

        this._setTextCtx(ctx, isPortrait ? 14 : 14, 'bold', isRtl ? 'right' : 'left');
        ctx.fillStyle = '#ffffff';
        ctx.fillText(i18n.t('settings.languageSection'), isRtl ? (lc.x + lc.w - (isPortrait ? 18 : 24)) : (lc.x + (isPortrait ? 18 : 24)), lc.y + (isPortrait ? 30 : 34));

        this._setTextCtx(ctx, isPortrait ? 10.5 : 11, 'normal', isRtl ? 'right' : 'left');
        ctx.fillStyle = '#8fa3be';
        ctx.fillText(i18n.t('settings.languageHint'), isRtl ? (lc.x + lc.w - (isPortrait ? 18 : 24)) : (lc.x + (isPortrait ? 18 : 24)), lc.y + (isPortrait ? 52 : 62));

        const langChoices = [
            { id: 'en', rect: layout.enBtn, titleKey: 'settings.langEnglish', subKey: 'settings.langEnglishSub', badge: 'EN' },
            { id: 'fa', rect: layout.faBtn, titleKey: 'settings.langPersian', subKey: 'settings.langPersianSub', badge: 'FA' }
        ];

        for (let i = 0; i < langChoices.length; i++) {
            const ch = langChoices[i];
            const selected = currentLang === ch.id;
            const r = ch.rect;

            RenderHelpers.drawSciFiPanel(ctx, r.x, r.y, r.w, r.h, {
                fillTop: selected ? 'rgba(0, 229, 255, 0.14)' : '#121a2a',
                fillBottom: selected ? 'rgba(0, 145, 190, 0.10)' : '#0d1320',
                borderColor: selected ? '#00e5ff' : '#26364f',
                radius: 7,
                borderWidth: selected ? 2 : 1.1,
                topGloss: false
            });

            const tx = isRtl ? (r.x + r.w - 16) : (r.x + 16);
            this._setTextCtx(ctx, isPortrait ? 15 : 17, 'bold', isRtl ? 'right' : 'left');
            ctx.fillStyle = selected ? '#ffffff' : '#b2c3d6';
            ctx.fillText(i18n.t(ch.titleKey), tx, r.y + (isPortrait ? 25 : 31));

            this._setTextCtx(ctx, isPortrait ? 10.5 : 11, 'normal', isRtl ? 'right' : 'left');
            ctx.fillStyle = selected ? '#3deaff' : '#7387a0';
            ctx.fillText(i18n.t(ch.subKey), tx, r.y + (isPortrait ? 45 : 54));

            const bw = isPortrait ? 48 : 44;
            const bhBadge = isPortrait ? 26 : 26;
            const badgeX = isRtl ? (r.x + 14) : (r.x + r.w - 14 - bw);
            RenderHelpers.roundedRectPath(ctx, badgeX, r.y + (r.h - bhBadge) / 2, bw, bhBadge, 5);
            ctx.fillStyle = selected ? '#00e5ff' : '#1b2638';
            ctx.fill();
            if (selected) {
                IconRenderer.draw(ctx, 'check', badgeX + 12, r.y + r.h / 2, 10, '#080d17');
            }
            ctx.direction = 'ltr';
            ctx.font = `bold ${isPortrait ? 11 : 11}px monospace`;
            ctx.textAlign = 'center';
            ctx.fillStyle = selected ? '#080d17' : '#788ca4';
            ctx.fillText(ch.badge, badgeX + bw / 2 + (selected ? 6 : 0), r.y + (r.h / 2) + 4);
        }

        if (session.settingsResetNoticeTimer > 0) {
            this._setTextCtx(ctx, isPortrait ? 11 : 12, 'bold', 'center');
            ctx.fillStyle = '#00ffcc';
            ctx.fillText(i18n.t('settings.resetDone'), lc.x + lc.w / 2, isPortrait ? (lc.y + 210) : 376);
        }

        const rb = layout.resetBtn;
        RenderHelpers.drawSciFiPanel(ctx, rb.x, rb.y, rb.w, rb.h, {
            fillTop: '#242734',
            fillBottom: '#181c28',
            borderColor: '#ffaa00',
            radius: 7,
            borderWidth: 1.2
        });
        this._setTextCtx(ctx, isPortrait ? 12 : 12, 'bold', 'center');
        ctx.fillStyle = '#ffd54f';
        ctx.fillText(i18n.t('settings.resetDefaults'), rb.x + rb.w / 2, rb.y + 23);

        // Footer Back CTA & Hint
        const bf = layout.backFooterBtn;
        RenderHelpers.drawActionButton(ctx, bf.x, bf.y, bf.w, bf.h, {
            topColor: '#3af2ff',
            bottomColor: '#00a2d4',
            borderColor: '#a6faff',
            radius: 8,
            glowColor: 'rgba(0, 229, 255, 0.2)'
        });
        this._setTextCtx(ctx, isPortrait ? 15 : 15, 'bold', 'center');
        ctx.fillStyle = '#06101c';
        ctx.fillText(i18n.t('settings.back'), bf.x + bf.w / 2, bf.y + 28);

        this._setTextCtx(ctx, isPortrait ? 10.5 : 10, 'normal', 'center');
        ctx.fillStyle = '#60748c';
        ctx.fillText(i18n.t('settings.shortcutHint'), W / 2, isPortrait ? (bf.y + bf.h + 22) : 526);

        ctx.restore();
    }

    // --- GAME OVER SCREEN ---

    static renderGameOverScreen(ctx, session, viewW = CONSTANTS.VIEW_WIDTH) {
        ctx.save();
        const W = viewW;
        const H = CONSTANTS.VIEW_HEIGHT;
        const isRtl = i18n.isRtl();
        const layout = this.getGameOverLayout(isRtl, W);

        ctx.fillStyle = 'rgba(7, 11, 20, 0.86)';
        ctx.fillRect(-40, -1000, W + 80, 2600);

        // Header
        this._setTextCtx(ctx, 40, '900', 'center');
        ctx.fillStyle = '#ff3850';
        ctx.fillText(i18n.t('gameOver.title'), W / 2, 82);

        // Edge Validation Badge (dynamically localized from structured status)
        if (session.validationBadge) {
            const vb = session.validationBadge;
            const isVerified = vb.verified;
            RenderHelpers.drawSciFiPanel(ctx, W / 2 - 165, 102, 330, 26, {
                fillTop: isVerified ? 'rgba(0, 229, 255, 0.16)' : 'rgba(255, 170, 0, 0.16)',
                fillBottom: isVerified ? 'rgba(0, 120, 160, 0.14)' : 'rgba(160, 100, 0, 0.14)',
                borderColor: isVerified ? '#00e5ff' : '#ffaa00',
                radius: 6,
                borderWidth: 1,
                topGloss: false
            });

            let badgeText = vb.text;
            if (vb.status === 'PRACTICE') {
                badgeText = i18n.t('gameOver.verifyPractice');
            } else if (vb.status === 'VERIFIED') {
                badgeText = vb.rank
                    ? i18n.t('gameOver.verifyRankEdge', { rank: i18n.formatNumber(vb.rank) })
                    : i18n.t('gameOver.verifyEdge');
            } else if (vb.status === 'VERIFIED_REFRESH_FAILED') {
                badgeText = i18n.t('gameOver.verifyRefreshFailed');
            } else if (vb.status === 'DUPLICATE_RUN') {
                badgeText = i18n.t('gameOver.verifyDuplicate');
            } else if (vb.status === 'TOKEN_EXPIRED') {
                badgeText = i18n.t('gameOver.verifyTokenExpired');
            } else if (vb.status === 'D1_UNAVAILABLE') {
                badgeText = i18n.t('gameOver.verifyD1Unavailable');
            } else if (vb.status === 'CLIENT_TIMEOUT') {
                badgeText = i18n.t('gameOver.verifyTimeout');
            } else if (vb.status === 'RATE_LIMITED') {
                badgeText = i18n.t('gameOver.verifyRateLimited');
            } else if (vb.status === 'REJECTED') {
                badgeText = i18n.t('gameOver.verifyRejected', {
                    code: i18n.isolate(vb.code || i18n.t('gameOver.unverifiedCode'))
                });
            } else if (vb.status === 'VERIFYING') {
                badgeText = i18n.t('gameOver.verifyPending');
            } else if (vb.status === 'OFFLINE') {
                badgeText = i18n.t('gameOver.verifyOffline');
            }

            this._setTextCtx(ctx, 12, 'bold', 'center');
            ctx.fillStyle = isVerified ? '#5cf6ff' : '#ffcc4d';
            ctx.fillText(badgeText, W / 2, 119);
        }

        // Score Panel Box (respects equipped Victory Cosmetic!)
        const victoryId = (session.playerLoadout && session.playerLoadout.victory_effect) || DEFAULT_LOADOUT.victory_effect;
        const vicMeta = getCatalogItem(victoryId);
        const vicVis = (vicMeta && vicMeta.visual) || {};
        const vicAnim = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
        RenderHelpers.drawSciFiPanel(ctx, W / 2 - 190, 142, 380, 138, {
            fillTop: 'rgba(24, 33, 52, 0.94)',
            fillBottom: 'rgba(14, 20, 34, 0.97)',
            borderColor: vicVis.frameColor || '#314566',
            accentColor: vicVis.accent || '#ffcc00',
            accentSide: 'top',
            radius: 9,
            borderWidth: 1.6
        });
        CosmeticRenderer.drawVictoryOverlay(ctx, victoryId, W / 2 - 190, 142, 380, 138, vicAnim);

        this._setTextCtx(ctx, 13, 'normal', 'center');
        ctx.fillStyle = '#92a8c2';
        ctx.fillText(i18n.t('gameOver.distanceReached'), W / 2, 169);

        this._setTextCtx(ctx, 35, 'bold', 'center');
        ctx.fillStyle = '#ffd54f';
        ctx.fillText(i18n.formatDistance(session.distanceMeters), W / 2, 209);

        const modeBest = this._getActiveModeBest(session);
        this._setTextCtx(ctx, 12.5, 'normal', 'center');
        ctx.fillStyle = '#92a8c2';
        ctx.fillText(
            i18n.t('menu.summaryModeStats', {
                mode: i18n.isolate(this._getModeBadgeLabel(session)),
                coins: i18n.formatNumber(session.coinsCollected),
                best: i18n.formatDistance(Math.max(modeBest, session.distanceMeters))
            }),
            W / 2,
            245
        );

        if (session.isNewRecord) {
            this._setTextCtx(ctx, 13, 'bold', 'center');
            ctx.fillStyle = '#00ffcc';
            ctx.fillText(i18n.t('gameOver.newRecord'), W / 2, 268);
        }

        // Top 3 Global Edge Leaderboard
        if (session.edgeLeaderboard && session.edgeLeaderboard.length > 0) {
            RenderHelpers.drawSciFiPanel(ctx, W / 2 - 190, 290, 380, 86, {
                fillTop: 'rgba(18, 25, 40, 0.92)',
                fillBottom: 'rgba(12, 18, 30, 0.95)',
                borderColor: '#293a57',
                radius: 8,
                borderWidth: 1,
                topGloss: false
            });

            this._setTextCtx(ctx, 12, 'bold', 'center');
            ctx.fillStyle = '#3deaff';
            ctx.fillText(i18n.t('gameOver.globalRankings'), W / 2, 309);

            const top3 = session.edgeLeaderboard.slice(0, 3);
            for (let i = 0; i < top3.length; i++) {
                const r = top3[i];
                const rowY = 330 + i * 18;
                const rankLabel = `#${i18n.formatNumber(i + 1)}`;
                const nameLabel = i18n.isolate(r.name || i18n.t('app.defaultPilotName'));
                const distLabel = i18n.formatDistance(r.distance);

                if (isRtl) {
                    this._setTextCtx(ctx, 12, 'normal', 'right');
                    ctx.fillStyle = i === 0 ? '#ffd700' : '#b8c8db';
                    ctx.fillText(`${rankLabel}  ${nameLabel}`, W / 2 + 170, rowY);

                    this._setTextCtx(ctx, 12, 'bold', 'left');
                    ctx.fillStyle = '#ffd54f';
                    ctx.fillText(distLabel, W / 2 - 170, rowY);
                } else {
                    this._setTextCtx(ctx, 12, 'normal', 'left');
                    ctx.fillStyle = i === 0 ? '#ffd700' : '#b8c8db';
                    ctx.fillText(`${rankLabel}  ${nameLabel}`, W / 2 - 170, rowY);

                    this._setTextCtx(ctx, 12, 'bold', 'right');
                    ctx.fillStyle = '#ffd54f';
                    ctx.fillText(distLabel, W / 2 + 170, rowY);
                }
            }
        }

        // Play Again & Main Menu Buttons
        const pa = layout.playAgainBtn;
        RenderHelpers.drawActionButton(ctx, pa.x, pa.y, pa.w, pa.h, {
            topColor: '#3af2ff',
            bottomColor: '#00a2d4',
            borderColor: '#a6faff',
            radius: 8,
            glowColor: 'rgba(0, 229, 255, 0.2)'
        });
        this._setTextCtx(ctx, 17, 'bold', 'center');
        ctx.fillStyle = '#06101c';
        ctx.fillText(i18n.t('gameOver.playAgain'), pa.x + pa.w / 2, pa.y + 29);

        const mm = layout.menuBtn;
        RenderHelpers.drawSciFiPanel(ctx, mm.x, mm.y, mm.w, mm.h, {
            fillTop: '#26344d',
            fillBottom: '#192336',
            borderColor: '#445a80',
            radius: 8,
            borderWidth: 1.4
        });
        this._setTextCtx(ctx, 17, 'bold', 'center');
        ctx.fillStyle = '#ffffff';
        ctx.fillText(i18n.t('gameOver.mainMenu'), mm.x + mm.w / 2, mm.y + 29);

        this._setTextCtx(ctx, 12, 'normal', 'center');
        ctx.fillStyle = '#7388a2';
        if (session.gameOverDelayTimer > 0) {
            ctx.fillText(i18n.t('gameOver.finalizing'), W / 2, pa.y + 68);
        } else {
            ctx.fillText(i18n.t('gameOver.restartHint'), W / 2, pa.y + 68);
        }

        ctx.restore();
    }

    // --- PAUSE OVERLAY ---

    static renderPauseOverlay(ctx, session = null, viewW = CONSTANTS.VIEW_WIDTH) {
        ctx.save();
        const W = viewW;
        const H = CONSTANTS.VIEW_HEIGHT;
        const layout = this.getPauseLayout(W);
        const m = layout.modal;

        ctx.fillStyle = 'rgba(7, 11, 20, 0.80)';
        ctx.fillRect(-40, -1000, W + 80, 2600);

        RenderHelpers.drawSciFiPanel(ctx, m.x, m.y, m.w, m.h, {
            fillTop: 'rgba(22, 31, 50, 0.96)',
            fillBottom: 'rgba(13, 19, 32, 0.98)',
            borderColor: '#364d73',
            accentColor: '#00e5ff',
            accentSide: 'top',
            radius: 10,
            borderWidth: 1.8
        });

        this._setTextCtx(ctx, 29, '900', 'center');
        ctx.fillStyle = '#ffffff';
        ctx.fillText(i18n.t('pause.title'), W / 2, m.y + 45);

        // 1. Resume
        const rb = layout.resumeBtn;
        RenderHelpers.drawActionButton(ctx, rb.x, rb.y, rb.w, rb.h, {
            topColor: '#3af2ff',
            bottomColor: '#00a2d4',
            borderColor: '#a6faff',
            radius: 7,
            glowColor: 'rgba(0, 229, 255, 0.18)'
        });
        this._setTextCtx(ctx, 15, 'bold', 'center');
        ctx.fillStyle = '#06101c';
        ctx.fillText(i18n.t('pause.resume'), W / 2, rb.y + 24);

        // 2. Restart
        const rsb = layout.restartBtn;
        RenderHelpers.drawSciFiPanel(ctx, rsb.x, rsb.y, rsb.w, rsb.h, {
            fillTop: '#242e44',
            fillBottom: '#182133',
            borderColor: '#ffcc00',
            radius: 7,
            borderWidth: 1.4
        });
        this._setTextCtx(ctx, 15, 'bold', 'center');
        ctx.fillStyle = '#ffd54f';
        ctx.fillText(i18n.t('pause.restart'), W / 2, rsb.y + 24);

        // 3. Settings
        const sb = layout.settingsBtn;
        RenderHelpers.drawSciFiPanel(ctx, sb.x, sb.y, sb.w, sb.h, {
            fillTop: '#1d2b44',
            fillBottom: '#131e31',
            borderColor: '#00e5ff',
            radius: 7,
            borderWidth: 1.4
        });
        IconRenderer.draw(ctx, 'settings', W / 2 - 58, sb.y + 19, 14, '#3deaff');
        this._setTextCtx(ctx, 15, 'bold', 'center');
        ctx.fillStyle = '#3deaff';
        ctx.fillText(i18n.t('pause.settings'), W / 2 + 8, sb.y + 24);

        // 4. Main Menu
        const mb = layout.menuBtn;
        RenderHelpers.drawSciFiPanel(ctx, mb.x, mb.y, mb.w, mb.h, {
            fillTop: '#222d42',
            fillBottom: '#172030',
            borderColor: '#3f5275',
            radius: 7,
            borderWidth: 1.3
        });
        this._setTextCtx(ctx, 15, 'bold', 'center');
        ctx.fillStyle = '#ffffff';
        ctx.fillText(i18n.t('pause.mainMenu'), W / 2, mb.y + 24);

        this._setTextCtx(ctx, 11, 'normal', 'center');
        ctx.fillStyle = '#7186a0';
        ctx.fillText(i18n.t('pause.hint'), W / 2, m.y + m.h - 15);

        ctx.restore();
    }

    // --- ORIENTATION OVERLAY ---

    static renderOrientationOverlay(ctx) {
        ctx.save();
        const W = CONSTANTS.VIEW_WIDTH;
        const H = CONSTANTS.VIEW_HEIGHT;
        const layout = this.getOrientationLayout();
        const b = layout.box;
        const cb = layout.continueBtn;

        ctx.fillStyle = 'rgba(7, 11, 20, 0.94)';
        ctx.fillRect(-40, -1000, W + 80, 2600);

        RenderHelpers.drawSciFiPanel(ctx, b.x, b.y, b.w, b.h, {
            fillTop: '#1c263b',
            fillBottom: '#121929',
            borderColor: '#ffcc00',
            accentColor: '#ffcc00',
            accentSide: 'top',
            radius: 10,
            borderWidth: 1.6
        });

        IconRenderer.draw(ctx, 'refresh', W / 2, b.y + 42, 28, '#ffd54f');

        this._setTextCtx(ctx, 17, 'bold', 'center');
        ctx.fillStyle = '#ffd54f';
        ctx.fillText(i18n.t('orientation.title'), W / 2, b.y + 86);

        this._setTextCtx(ctx, 13, 'normal', 'center');
        ctx.fillStyle = '#a8bdd4';
        ctx.fillText(i18n.t('orientation.line1'), W / 2, b.y + 115);
        ctx.fillText(i18n.t('orientation.line2'), W / 2, b.y + 135);

        RenderHelpers.drawSciFiPanel(ctx, cb.x, cb.y, cb.w, cb.h, {
            fillTop: '#22314a',
            fillBottom: '#172236',
            borderColor: '#00e5ff',
            radius: 7,
            borderWidth: 1.4
        });

        this._setTextCtx(ctx, 14, 'bold', 'center');
        ctx.fillStyle = '#3deaff';
        ctx.fillText(i18n.t('orientation.continueBtn'), W / 2, cb.y + 26);

        ctx.restore();
    }
}
