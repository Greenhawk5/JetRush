import { CONSTANTS } from '../config/constants.js';
import { i18n } from '../i18n/I18n.js';
import { RenderHelpers } from '../engine/RenderHelpers.js';
import { CosmeticRenderer } from '../engine/CosmeticRenderer.js';
import { IconRenderer } from './IconRenderer.js';
import {
    COSMETIC_CATALOG,
    CosmeticCategory,
    DEFAULT_LOADOUT,
    LOADOUT_SLOTS,
    RARITY_META,
    getCatalogItem
} from '../../shared/CosmeticCatalog.js';
import { VEHICLE_ORDER, VEHICLE_DEFS, VehicleAvailability } from '../../shared/GameplayDefinitions.js';
import { VehicleRenderer } from '../systems/vehicles/VehicleRenderer.js';

export const SHOP_CATEGORIES = [
    { id: 'featured', labelKey: 'shop.catFeatured' },
    { id: 'legacy', labelKey: 'shop.catLegacy', isLegacyTab: true },
    { id: 'vehicles', labelKey: 'shop.catVehicles', isVehicleTab: true },
    { id: CosmeticCategory.CHARACTER, labelKey: 'shop.catCharacters' },
    { id: CosmeticCategory.JETPACK, labelKey: 'shop.catJetpacks' },
    { id: CosmeticCategory.TRAIL, labelKey: 'shop.catTrails' },
    { id: CosmeticCategory.ENVIRONMENT, labelKey: 'shop.catEnvironments' },
    { id: CosmeticCategory.NPC, labelKey: 'shop.catNpcs' },
    { id: CosmeticCategory.VICTORY, labelKey: 'shop.catVictory' },
    { id: 'owned', labelKey: 'shop.catOwned' }
];

const VEHICLE_SHOWCASE_ITEMS = Object.freeze(
    VEHICLE_ORDER.map(vid => {
        const d = VEHICLE_DEFS[vid];
        const isComingSoon = d.enabled === false || d.availability === VehicleAvailability.COMING_SOON;
        const durSec = d.maxDurationTicks ? Math.round(d.maxDurationTicks / 60) : null;
        return Object.freeze({
            itemId: `vehicle_${vid}`,
            vehicleId: vid,
            category: 'vehicle_showcase',
            nameEn: d.nameEn,
            nameFa: d.nameFa,
            descEn: isComingSoon
                ? `${d.hintEn} · Temporarily offline for balance tuning (Coming Soon).`
                : `${d.hintEn}${durSec ? ` · Max ${durSec}s` : ''} · Armor: ${d.maxHp}`,
            descFa: isComingSoon
                ? `${d.hintFa} · در حال بهینه‌سازی برای به‌روزرسانی آینده.`
                : `${d.hintFa}${durSec ? ` · حداکثر ${durSec} ثانیه` : ''} · زره: ${d.maxHp}`,
            price: 0,
            rarity: isComingSoon ? 'rare' : (vid === 'mr_cuddles' ? 'legendary' : 'epic'),
            isDefault: true,
            featured: false,
            available: !isComingSoon,
            availability: d.availability || VehicleAvailability.ENABLED,
            enabled: !isComingSoon,
            isComingSoon,
            isVehicleShowcase: true
        });
    })
);

export class ShopScreen {
    static _setTextCtx(ctx, sizePx, weight = 'normal', align = null, useMono = false) {
        const isRtl = i18n.isRtl();
        ctx.direction = isRtl ? 'rtl' : 'ltr';
        ctx.font = i18n.font(sizePx, weight, useMono);
        ctx.textAlign = align || (isRtl ? 'right' : 'left');
    }

    static getFilteredItems(category, ownedSet, catalog = COSMETIC_CATALOG) {
        if (category === 'vehicles') {
            return VEHICLE_SHOWCASE_ITEMS;
        }
        const list = Array.isArray(catalog) && catalog.length > 0 ? catalog : COSMETIC_CATALOG;
        if (category === 'featured') {
            return list.filter(i => i.featured && i.available);
        }
        if (category === 'legacy') {
            return list.filter(i => i.isLegacy && i.available);
        }
        if (category === 'owned') {
            return list.filter(i => i.isDefault || (ownedSet && ownedSet.has(i.itemId)));
        }
        return list.filter(i => i.category === category && i.available);
    }

    static getItemOrVehicle(itemId) {
        if (!itemId) return null;
        const cat = getCatalogItem(itemId);
        if (cat) return cat;
        return VEHICLE_SHOWCASE_ITEMS.find(v => v.itemId === itemId) || null;
    }

    static getItemDisplayName(item) {
        if (!item) return '';
        return i18n.getLanguage() === 'fa' ? (item.nameFa || item.nameEn) : (item.nameEn || item.nameFa);
    }

    static getItemDescription(item) {
        if (!item) return '';
        return i18n.getLanguage() === 'fa' ? (item.descFa || item.descEn) : (item.descEn || item.descFa);
    }

    static getRarityLabel(rarity) {
        const meta = RARITY_META[rarity] || RARITY_META.common;
        return i18n.getLanguage() === 'fa' ? meta.labelFa : meta.labelEn;
    }

    static getLayout(isRtl = i18n.isRtl(), isPortrait = false, itemCount = 6, page = 0) {
        if (isPortrait) {
            return this._getPortraitLayout(isRtl, itemCount);
        }
        const W = CONSTANTS.VIEW_WIDTH; // 960
        const H = CONSTANTS.VIEW_HEIGHT; // 540

        // Header controls (no overlap in LTR or RTL: back + reset + promo + wallet)
        const backBtn = isRtl
            ? { x: 18, y: 10, w: 88, h: 28 }
            : { x: W - 106, y: 10, w: 88, h: 28 };
        const resetBtn = isRtl
            ? { x: 112, y: 10, w: 104, h: 28 }
            : { x: W - 216, y: 10, w: 104, h: 28 };
        const promoBtn = isRtl
            ? { x: 222, y: 10, w: 108, h: 28 }
            : { x: W - 330, y: 10, w: 108, h: 28 };
        const walletPill = isRtl
            ? { x: 336, y: 10, w: 122, h: 28 }
            : { x: W - 458, y: 10, w: 122, h: 28 };

        // 9 Category Tabs across y=54..80
        const tabY = 54;
        const tabH = 26;
        const tabGap = 5;
        const totalTabW = W - 36;
        const tabW = Math.floor((totalTabW - tabGap * (SHOP_CATEGORIES.length - 1)) / SHOP_CATEGORIES.length);
        const categoryTabs = SHOP_CATEGORIES.map((cat, idx) => {
            const drawIdx = isRtl ? (SHOP_CATEGORIES.length - 1 - idx) : idx;
            return {
                id: cat.id,
                labelKey: cat.labelKey,
                isLegacyTab: Boolean(cat.isLegacyTab),
                x: 18 + drawIdx * (tabW + tabGap),
                y: tabY,
                w: tabW,
                h: tabH
            };
        });

        // Split workspace: Grid (566w) + Preview/Detail (346w)
        const gridW = 566;
        const previewW = 346;
        const gridX = isRtl ? (W - 18 - gridW) : 18;
        const previewX = isRtl ? 18 : (18 + gridW + 12);
        const workY = 88;
        const workH = H - workY - 12; // 440

        // 3x2 paginated card grid inside grid pane
        const perPage = 6;
        const totalPages = Math.max(1, Math.ceil(itemCount / perPage));
        const safePage = Math.max(0, Math.min(totalPages - 1, page));
        const cardCols = 3;
        const cardGapX = 10;
        const cardGapY = 10;
        const cardW = Math.floor((gridW - 20 - cardGapX * 2) / cardCols); // 175
        const cardH = 186;
        const cardStartY = workY + 10;
        const cards = [];
        const visibleCount = Math.min(perPage, Math.max(0, itemCount - safePage * perPage));
        for (let i = 0; i < visibleCount; i++) {
            const c = i % cardCols;
            const r = Math.floor(i / cardCols);
            const drawCol = isRtl ? (cardCols - 1 - c) : c;
            cards.push({
                index: safePage * perPage + i,
                x: gridX + 10 + drawCol * (cardW + cardGapX),
                y: cardStartY + r * (cardH + cardGapY),
                w: cardW,
                h: cardH
            });
        }

        const pagerY = workY + workH - 36;
        const prevPageBtn = { x: gridX + 14, y: pagerY, w: 94, h: 26 };
        const nextPageBtn = { x: gridX + gridW - 108, y: pagerY, w: 94, h: 26 };

        // Preview & action controls inside preview pane
        const previewStage = { x: previewX + 12, y: workY + 12, w: previewW - 24, h: 176 };
        const actionBtn = { x: previewX + 12, y: workY + 322, w: previewW - 24, h: 44 };
        const confirmYesBtn = { x: previewX + 12, y: workY + 322, w: Math.floor((previewW - 34) * 0.62), h: 44 };
        const confirmNoBtn = { x: confirmYesBtn.x + confirmYesBtn.w + 10, y: workY + 322, w: (previewW - 34) - confirmYesBtn.w, h: 44 };

        // 6 Loadout quick-slot chips at bottom of preview panel
        const slotGap = 5;
        const slotW = Math.floor((previewW - 24 - slotGap * 5) / 6);
        const slotChips = LOADOUT_SLOTS.map((slot, idx) => {
            const drawIdx = isRtl ? (LOADOUT_SLOTS.length - 1 - idx) : idx;
            return {
                slot,
                x: previewX + 12 + drawIdx * (slotW + slotGap),
                y: workY + 382,
                w: slotW,
                h: 44
            };
        });

        return {
            isPortrait: false,
            viewW: W,
            backBtn,
            resetBtn,
            promoBtn,
            walletPill,
            categoryTabs,
            gridPanel: { x: gridX, y: workY, w: gridW, h: workH },
            previewPanel: { x: previewX, y: workY, w: previewW, h: workH },
            previewStage,
            actionBtn,
            confirmYesBtn,
            confirmNoBtn,
            cards,
            prevPageBtn,
            nextPageBtn,
            page: safePage,
            totalPages,
            perPage,
            slotChips,
            contentHeight: H
        };
    }

    static _getPortraitLayout(isRtl, itemCount) {
        const W = 420;
        const pad = 12;
        const innerW = W - pad * 2; // 396

        const backBtn = isRtl
            ? { x: pad, y: 8, w: 78, h: 28 }
            : { x: W - pad - 78, y: 8, w: 78, h: 28 };
        const walletPill = isRtl
            ? { x: pad + 84, y: 8, w: 112, h: 28 }
            : { x: W - pad - 78 - 6 - 112, y: 8, w: 112, h: 28 };

        const previewPanel = { x: pad, y: 50, w: innerW, h: 266 };
        const previewStage = { x: pad + 10, y: 58, w: innerW - 20, h: 126 };
        const actionBtn = { x: pad + 10, y: 264, w: innerW - 20, h: 40 };
        const confirmYesBtn = { x: pad + 10, y: 264, w: Math.floor((innerW - 30) * 0.62), h: 40 };
        const confirmNoBtn = { x: confirmYesBtn.x + confirmYesBtn.w + 10, y: 264, w: (innerW - 30) - confirmYesBtn.w, h: 40 };

        // Dedicated Redeem Promo Code CTA bar on mobile portrait
        const promoBtn = { x: pad, y: 322, w: innerW, h: 32 };

        // 10 categories in 2 rows x 5 cols on portrait (compact & zero overflow)
        const tabGap = 5;
        const tabCols = 5;
        const tabW = Math.floor((innerW - tabGap * (tabCols - 1)) / tabCols);
        const categoryTabs = SHOP_CATEGORIES.map((cat, idx) => {
            const row = Math.floor(idx / tabCols);
            const col = idx % tabCols;
            const drawCol = isRtl ? (tabCols - 1 - col) : col;
            return {
                id: cat.id,
                labelKey: cat.labelKey,
                isLegacyTab: Boolean(cat.isLegacyTab),
                x: pad + drawCol * (tabW + tabGap),
                y: 362 + row * 31,
                w: tabW,
                h: 25
            };
        });

        // 2-column scrollable item grid (all items in category visible by scrolling)
        const cardGap = 10;
        const cardW = Math.floor((innerW - cardGap) / 2);
        const cardH = 128;
        const gridTop = 430;
        const cards = [];
        for (let i = 0; i < itemCount; i++) {
            const col = i % 2;
            const row = Math.floor(i / 2);
            const drawCol = isRtl ? (1 - col) : col;
            cards.push({
                index: i,
                x: pad + drawCol * (cardW + cardGap),
                y: gridTop + row * (cardH + cardGap),
                w: cardW,
                h: cardH
            });
        }
        const rows = Math.max(1, Math.ceil(itemCount / 2));
        const resetBtn = { x: pad, y: gridTop + rows * (cardH + cardGap) + 8, w: innerW, h: 36 };
        const contentHeight = resetBtn.y + resetBtn.h + 24;

        return {
            isPortrait: true,
            viewW: W,
            backBtn,
            resetBtn,
            promoBtn,
            walletPill,
            categoryTabs,
            gridPanel: { x: pad, y: gridTop - 6, w: innerW, h: rows * (cardH + cardGap) + 6 },
            previewPanel,
            previewStage,
            actionBtn,
            confirmYesBtn,
            confirmNoBtn,
            cards,
            prevPageBtn: null,
            nextPageBtn: null,
            page: 0,
            totalPages: 1,
            perPage: 40,
            slotChips: [],
            contentHeight
        };
    }

    /**
     * Phase 10 Unified Visual-Bounds Preview Framing (exact opaque bounds across ALL 10 categories).
     * Optically centers every Character, Jetpack, Vehicle, Crew/NPC, Trail, Environment, and Victory card
     * strictly inside safe card insets with zero clipping, zero drift, and balanced fills.
     */
    static getCardArtFraming(item, rect) {
        const padX = Math.max(7, rect.w * 0.075);
        const padTop = Math.max(6, rect.h * 0.075);
        const padBot = Math.max(6, rect.h * 0.075);
        const safeW = Math.max(12, rect.w - padX * 2);
        const safeH = Math.max(12, rect.h - padTop - padBot);
        const safeRect = { x: rect.x + padX, y: rect.y + padTop, w: safeW, h: safeH };
        const cx = safeRect.x + safeW * 0.5;
        const cy = safeRect.y + safeH * 0.5;
        if (!item) return { translateX: cx, translateY: cy, scale: 1, visualCenterX: cx, visualCenterY: cy, safeRect };

        if (item.isVehicleShowcase) {
            const vb = VehicleRenderer.getPreviewVisualBounds(item.vehicleId, { compactCard: true });
            const scale = Math.min(safeW / vb.w, safeH / vb.h);
            const artCenterX = vb.x + vb.w * 0.5;
            const artCenterY = vb.y + vb.h * 0.5;
            return {
                translateX: cx - artCenterX * scale,
                translateY: cy - artCenterY * scale,
                scale,
                visualCenterX: cx,
                visualCenterY: cy,
                bounds: vb,
                safeRect
            };
        }

        if (item.category === CosmeticCategory.CHARACTER) {
            const anchor = CosmeticRenderer.getCharacterAnchor(item.itemId);
            const vb = anchor.visualBounds || { x: -11.5, y: -30.5, w: 25, h: 54.5 };
            const scale = Math.min(safeW / vb.w, safeH / vb.h);
            const artCenterX = vb.x + vb.w * 0.5;
            const artCenterY = vb.y + vb.h * 0.5;
            return {
                translateX: cx - artCenterX * scale,
                translateY: cy - artCenterY * scale,
                scale,
                visualCenterX: cx,
                visualCenterY: cy,
                bounds: vb,
                safeRect
            };
        }

        if (item.category === CosmeticCategory.JETPACK) {
            const jp = CosmeticRenderer.getJetpackAttachment(item.itemId);
            if (jp.kind === 'atlas_v200' || jp.kind === 'atlas_legacy') {
                const ab = jp.alphaBoundsTexel || { x: 6, y: 5, w: 24, h: 34 };
                const nz = (jp.rowNozzleTexels && jp.rowNozzleTexels[1]) || { u: 16.5, v: 35.5 };
                const nozY = (nz.v / jp.spriteH) * jp.drawH;
                const minX = (ab.x / jp.spriteW) * jp.drawW;
                const maxX = ((ab.x + ab.w) / jp.spriteW) * jp.drawW;
                const minY = (ab.y / jp.spriteH) * jp.drawH;
                const maxY = Math.max(((ab.y + ab.h) / jp.spriteH) * jp.drawH, nozY + 11.0);
                const visW = Math.max(10, maxX - minX);
                const visH = Math.max(10, maxY - minY);
                const scale = Math.min(safeW / visW, safeH / visH);
                const artMidX = (minX + maxX) * 0.5;
                const artMidY = (minY + maxY) * 0.5;
                return {
                    translateX: cx - artMidX * scale,
                    translateY: cy - artMidY * scale,
                    scale,
                    isAtlasJetpack: true,
                    jpConfig: jp,
                    visualCenterX: cx,
                    visualCenterY: cy,
                    bounds: { x: minX, y: minY, w: visW, h: visH },
                    safeRect
                };
            }
            // Exact vector jetpack + compact card preview flame so metallic chassis sits optically dead-center!
            const bw = jp.bodyW || 18.5;
            const bh = jp.bodyH || 22.0;
            const drop = jp.nozzleDropBelowBody || 5.5;
            const by = -bh * 0.5 - 3;
            const nozY = by + bh + drop;
            const topExtra = (item.itemId === 'jp_thunder_drive' || item.itemId === 'jp_laser_array') ? 4.2 : 1.5;
            const sideExtra = item.itemId === 'jp_quantum_prototype' ? 4.0 : 2.5;
            const minX = -bw * 0.5 - sideExtra;
            const maxX = bw * 0.5 + sideExtra;
            const minY = by - topExtra;
            const maxY = nozY + 11.0; // Compact card preview flame (lenScale=0.36)
            const visW = maxX - minX;
            const visH = maxY - minY;
            const scale = Math.min(safeW / visW, safeH / visH);
            const artCenterX = (minX + maxX) * 0.5;
            const artCenterY = (minY + maxY) * 0.5;
            return {
                translateX: cx - artCenterX * scale,
                translateY: cy - artCenterY * scale,
                scale,
                isAtlasJetpack: false,
                jpConfig: jp,
                visualCenterX: cx,
                visualCenterY: cy,
                bounds: { x: minX, y: minY, w: visW, h: visH },
                safeRect
            };
        }

        if (item.category === CosmeticCategory.NPC) {
            const isDualLegacy = item.itemId === 'npc_legacy_scientists';
            const isSoloLegacy = item.itemId === 'char_legacy_scientist';
            const isRobot = item.itemId === 'npc_experimental_robots';
            const isAtlasNpc = item.itemId === 'npc_research_team' || isSoloLegacy;
            const nb = isDualLegacy
                ? { x: -38, y: -47, w: 76, h: 48 }
                : (isRobot
                    ? { x: -12, y: -50, w: 24, h: 50 }
                    : (isAtlasNpc ? { x: -16, y: -44, w: 32, h: 44 } : { x: -12, y: -46, w: 24, h: 46 }));
            const scale = Math.min(safeW / nb.w, safeH / nb.h);
            const artCenterX = nb.x + nb.w * 0.5;
            const artCenterY = nb.y + nb.h * 0.5;
            return {
                translateX: cx - artCenterX * scale,
                translateY: cy - artCenterY * scale,
                scale,
                isDualLegacy,
                visualCenterX: cx,
                visualCenterY: cy,
                bounds: nb,
                safeRect
            };
        }

        return { translateX: cx, translateY: cy, scale: 1, visualCenterX: cx, visualCenterY: cy, safeRect };
    }

    static _drawTrailMotifShape(ctx, shape, px, py, r, color) {
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
        if (shape === 'ring') {
            ctx.lineWidth = 1.9;
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.stroke();
        } else if (shape === 'diamond') {
            ctx.beginPath();
            ctx.moveTo(px, py - r * 1.15);
            ctx.lineTo(px + r * 0.9, py);
            ctx.lineTo(px, py + r * 1.15);
            ctx.lineTo(px - r * 0.9, py);
            ctx.closePath();
            ctx.fill();
        } else if (shape === 'star') {
            ctx.beginPath();
            for (let k = 0; k < 8; k++) {
                const rad = (k % 2 === 0) ? r * 1.25 : r * 0.48;
                const ang = (k * Math.PI) / 4;
                const sx = px + Math.cos(ang) * rad;
                const sy = py + Math.sin(ang) * rad;
                if (k === 0) ctx.moveTo(sx, sy);
                else ctx.lineTo(sx, sy);
            }
            ctx.closePath();
            ctx.fill();
        } else if (shape === 'bolt') {
            ctx.lineWidth = 2.0;
            ctx.beginPath();
            ctx.moveTo(px - r, py - r * 0.45);
            ctx.lineTo(px, py + r * 0.3);
            ctx.lineTo(px + r * 0.35, py - r * 0.25);
            ctx.lineTo(px + r, py + r * 0.55);
            ctx.stroke();
        } else if (shape === 'spark') {
            ctx.beginPath();
            ctx.ellipse(px, py, r * 1.4, r * 0.55, -0.25, 0, Math.PI * 2);
            ctx.fill();
        } else {
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    static _drawMiniCardArt(ctx, item, rect, animTime) {
        const v = item.visual || {};
        ctx.save();
        RenderHelpers.roundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 6);
        ctx.clip();

        // Dark studio backdrop inside card art slot (special crimson-gold radial wash for Mythic Legacy items)
        const g = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
        if (item.isComingSoon) {
            g.addColorStop(0, '#111622');
            g.addColorStop(1, '#0b0f18');
        } else if (item.isLegacy || item.rarity === 'mythic') {
            g.addColorStop(0, '#1e0d1d');
            g.addColorStop(0.55, '#17112a');
            g.addColorStop(1, '#261420');
        } else {
            g.addColorStop(0, '#0c1526');
            g.addColorStop(1, '#132138');
        }
        ctx.fillStyle = g;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

        const cx = rect.x + rect.w * 0.5;
        const cy = rect.y + rect.h * 0.5;
        const framing = this.getCardArtFraming(item, rect);

        if (item.isLegacy || item.rarity === 'mythic') {
            RenderHelpers.drawSoftGlow(ctx, cx, cy, Math.min(rect.w, rect.h) * 0.52, 'rgba(255, 71, 126, 0.22)', 'rgba(251, 191, 36, 0)');
        }

        if (item.isVehicleShowcase) {
            ctx.save();
            if (item.isComingSoon) ctx.globalAlpha = 0.42;
            VehicleRenderer.renderPreview(ctx, item.vehicleId, rect, animTime, { paddingRatio: 0.075, compactCard: true });
            ctx.restore();
            if (item.isComingSoon) {
                ctx.fillStyle = 'rgba(8, 12, 22, 0.34)';
                ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
            }
        } else if (item.category === CosmeticCategory.ENVIRONMENT) {
            const eg = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
            eg.addColorStop(0, v.farTop || '#0a101d');
            eg.addColorStop(0.6, v.farMid || '#111b2e');
            eg.addColorStop(1, v.farBot || '#0c1525');
            ctx.fillStyle = eg;
            ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
            ctx.fillStyle = v.pillarLight || '#2b3c57';
            ctx.fillRect(rect.x + 14, rect.y, 12, rect.h);
            ctx.fillStyle = v.lightCone || 'rgba(130,225,255,0.18)';
            ctx.beginPath();
            ctx.moveTo(cx - 10, rect.y);
            ctx.lineTo(cx + 18, rect.y);
            ctx.lineTo(cx + 34, rect.y + rect.h);
            ctx.lineTo(cx - 26, rect.y + rect.h);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = v.floorTop || '#27354d';
            ctx.fillRect(rect.x, rect.y + rect.h - 14, rect.w, 14);
            ctx.fillStyle = v.floorStrip || '#ffbe30';
            ctx.fillRect(cx - 20, rect.y + rect.h - 9, 40, 4);
        } else if (item.category === CosmeticCategory.CHARACTER) {
            ctx.save();
            ctx.translate(framing.translateX, framing.translateY);
            ctx.scale(framing.scale, framing.scale);
            CosmeticRenderer.drawCharacter(ctx, item.itemId, { row: 0, col: 0 }, 'RUNNING', animTime, 0, false);
            ctx.restore();
        } else if (item.category === CosmeticCategory.JETPACK) {
            ctx.save();
            ctx.translate(framing.translateX, framing.translateY);
            ctx.scale(framing.scale, framing.scale);
            const jpCfg = framing.jpConfig;
            const flameG = {
                fireLocalAngle: Math.PI * 0.5,
                flameTexelWidth: 32, flameTexelHeight: 64,
                flameOriginTexelX: 14.5, flameOriginTexelY: 2.0,
                flameDrawW: 13, flameDrawH: 13,
                flameLenScale: 0.36
            };
            if (framing.isAtlasJetpack) {
                const nz = (jpCfg.rowNozzleTexels && jpCfg.rowNozzleTexels[1]) || { u: 16.5, v: 35.5 };
                const nozX = (nz.u / jpCfg.spriteW) * jpCfg.drawW;
                const nozY = (nz.v / jpCfg.spriteH) * jpCfg.drawH;
                const cardL = {
                    row: 1,
                    spriteX: 0, spriteY: 0, spriteW: jpCfg.drawW, spriteH: jpCfg.drawH,
                    nozzleLocalX: nozX, nozzleLocalY: nozY,
                    flameOriginLocalX: nozX, flameOriginLocalY: nozY
                };
                CosmeticRenderer.drawJetpackFlame(ctx, item.itemId, cardL, flameG, animTime);
                CosmeticRenderer.drawJetpack(ctx, item.itemId, cardL, animTime, true);
            } else {
                const bw = jpCfg.bodyW || 18.5;
                const bh = jpCfg.bodyH || 22.0;
                const drop = jpCfg.nozzleDropBelowBody || 5.5;
                const bx = -bw * 0.5;
                const by = -bh * 0.5 - 3;
                const nozY = by + bh + drop;
                const cardL = {
                    row: 1,
                    spriteX: bx, spriteY: by, spriteW: bw, spriteH: bh + drop,
                    nozzleLocalX: 0, nozzleLocalY: nozY,
                    flameOriginLocalX: 0, flameOriginLocalY: nozY
                };
                const cardAtt = { bodyBox: { x: bx, y: by, w: bw, h: bh } };
                CosmeticRenderer.drawJetpackFlame(ctx, item.itemId, cardL, flameG, animTime);
                CosmeticRenderer.drawJetpack(ctx, item.itemId, cardL, animTime, true, cardAtt);
            }
            ctx.restore();
        } else if (item.category === CosmeticCategory.TRAIL) {
            const cols = v.colors || ['#00e5ff', '#ffffff'];
            const sr = framing.safeRect;
            RenderHelpers.drawSoftGlow(ctx, cx, cy, Math.min(sr.w, sr.h) * 0.45, `${cols[0]}33`, 'rgba(0,0,0,0)');
            for (let i = 0; i < 8; i++) {
                const t = i / 7;
                const px = sr.x + 6 + t * Math.max(10, sr.w - 12);
                const py = cy + Math.sin(t * 5.2 + animTime * 4) * Math.min(11, sr.h * 0.24);
                const r = 2.8 + t * 4.8;
                this._drawTrailMotifShape(ctx, v.shape || 'circle', px, py, r, cols[i % cols.length]);
            }
        } else if (item.category === CosmeticCategory.NPC) {
            const walkCol = Math.floor(animTime * 9) % 4;
            ctx.save();
            ctx.translate(framing.translateX, framing.translateY);
            ctx.scale(framing.scale, framing.scale);
            if (framing.isDualLegacy) {
                // Show BOTH authentic Hazmat & Black Legacy Scientists side-by-side inside Crew card!
                ctx.save();
                ctx.translate(-20, 0);
                CosmeticRenderer.drawNpc(ctx, item.itemId, { variant: 0, state: 'WALK', animTime }, 1, { bodyRow: 0, headRow: 0, col: walkCol });
                ctx.restore();
                ctx.save();
                ctx.translate(20, 0);
                CosmeticRenderer.drawNpc(ctx, item.itemId, { variant: 1, state: 'WALK', animTime }, 1, { bodyRow: 0, headRow: 0, col: (walkCol + 2) % 4 });
                ctx.restore();
            } else {
                CosmeticRenderer.drawNpc(ctx, item.itemId, { variant: 0, state: 'WALK', animTime }, 1, { bodyRow: 0, headRow: 0, col: walkCol });
            }
            ctx.restore();
        } else if (item.category === CosmeticCategory.VICTORY) {
            CosmeticRenderer.drawVictoryOverlay(ctx, item.itemId, rect.x + 4, rect.y + 6, rect.w - 8, rect.h - 12, animTime, { insideBounds: true });
            IconRenderer.draw(ctx, v.fx === 'crown' ? 'crown' : 'star', cx, cy + (v.fx === 'crown' ? 10 : 0), 22, v.accent || '#ffd54f');
        }

        ctx.restore();
    }

    static render(ctx, session, isPortrait = false) {
        const isRtl = i18n.isRtl();
        const animTime = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
        const ownedSet = new Set(session.ownedItemIds || []);
        const loadout = session.playerLoadout || DEFAULT_LOADOUT;
        const activeCat = session.shopCategory || 'featured';
        const filtered = this.getFilteredItems(activeCat, ownedSet, session.shopCatalog);
        const layout = this.getLayout(isRtl, isPortrait, filtered.length, session.shopPage || 0);
        session.shopContentHeight = layout.contentHeight;

        const selectedItem = this.getItemOrVehicle(session.shopSelectedItemId) || filtered[0] || COSMETIC_CATALOG[0];
        if (selectedItem && session.shopSelectedItemId !== selectedItem.itemId) {
            session.shopSelectedItemId = selectedItem.itemId;
        }

        const W = layout.viewW;
        ctx.save();

        // Dark sci-fi backdrop
        ctx.fillStyle = '#080c15';
        ctx.fillRect(0, 0, W, isPortrait ? Math.max(1400, layout.contentHeight + 200) : CONSTANTS.VIEW_HEIGHT);

        if (isPortrait && session.shopScrollY) {
            ctx.translate(0, -session.shopScrollY);
        }

        // === TOP HEADER BAR ===
        ctx.fillStyle = '#0e1626';
        ctx.fillRect(0, 0, W, 46);
        ctx.fillStyle = 'rgba(0, 229, 255, 0.45)';
        ctx.fillRect(0, 44.5, W, 1.5);

        const iconX = isRtl ? (W - 24) : 24;
        IconRenderer.draw(ctx, 'shop', iconX, 23, 18, '#ffd54f');
        this._setTextCtx(ctx, isPortrait ? 15 : 18, '900', isRtl ? 'right' : 'left');
        ctx.fillStyle = '#ffffff';
        ctx.fillText(i18n.t('shop.title'), isRtl ? (W - 42) : 42, 29);

        // Authoritative Wallet Balance Pill
        const wp = layout.walletPill;
        RenderHelpers.drawSciFiPanel(ctx, wp.x, wp.y, wp.w, wp.h, {
            fillTop: '#1b263b', fillBottom: '#11192a', borderColor: 'rgba(255, 215, 0, 0.55)', radius: 6, borderWidth: 1.2, topGloss: false
        });
        const balanceVal = Number(session.walletBalance ?? 0);
        const coinCx = isRtl ? (wp.x + wp.w - 16) : (wp.x + 16);
        ctx.fillStyle = '#ffd700';
        ctx.beginPath();
        ctx.arc(coinCx, wp.y + wp.h / 2, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#996600';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        this._setTextCtx(ctx, 13, 'bold', isRtl ? 'left' : 'right', true);
        ctx.fillStyle = '#ffd54f';
        ctx.fillText(i18n.formatNumber(balanceVal), isRtl ? (wp.x + 10) : (wp.x + wp.w - 10), wp.y + 19);

        // Promo Code Redeem Button (header on desktop, full-width bar on mobile portrait)
        const prb = layout.promoBtn;
        if (prb) {
            RenderHelpers.drawSciFiPanel(ctx, prb.x, prb.y, prb.w, prb.h, {
                fillTop: '#241b38', fillBottom: '#161128', borderColor: '#ff477e', radius: 6, borderWidth: 1.2, topGloss: false
            });
            this._setTextCtx(ctx, isPortrait ? 11.5 : 10, 'bold', 'center');
            ctx.fillStyle = '#ffd54f';
            ctx.fillText(i18n.t('shop.promoBtn'), prb.x + prb.w / 2, prb.y + (isPortrait ? 20 : 18));
        }

        // Reset Defaults Button (in header on desktop, bottom on portrait)
        const rb = layout.resetBtn;
        RenderHelpers.drawSciFiPanel(ctx, rb.x, rb.y, rb.w, rb.h, {
            fillTop: '#242938', fillBottom: '#171c29', borderColor: '#f59e0b', radius: 6, borderWidth: 1.1, topGloss: false
        });
        this._setTextCtx(ctx, isPortrait ? 12 : 10, 'bold', 'center');
        ctx.fillStyle = '#ffd54f';
        ctx.fillText(i18n.t('shop.resetDefaults'), rb.x + rb.w / 2, rb.y + (isPortrait ? 23 : 18));

        // Back Button
        const bb = layout.backBtn;
        RenderHelpers.drawSciFiPanel(ctx, bb.x, bb.y, bb.w, bb.h, {
            fillTop: '#1d2b42', fillBottom: '#131d2f', borderColor: '#41577a', radius: 6, borderWidth: 1.2
        });
        IconRenderer.draw(ctx, isRtl ? 'back_rtl' : 'back_ltr', isRtl ? (bb.x + bb.w - 14) : (bb.x + 14), bb.y + bb.h / 2, 12, '#ffffff');
        this._setTextCtx(ctx, 11, 'bold', 'center');
        ctx.fillStyle = '#ffffff';
        ctx.fillText(i18n.t('settings.back'), bb.x + bb.w / 2 + (isRtl ? -7 : 7), bb.y + 18);

        // === CATEGORY TABS ===
        for (const tab of layout.categoryTabs) {
            const active = activeCat === tab.id;
            const isLegacyTab = Boolean(tab.isLegacyTab);
            RenderHelpers.roundedRectPath(ctx, tab.x, tab.y, tab.w, tab.h, 5);
            if (isLegacyTab) {
                ctx.fillStyle = active ? '#ff477e' : '#261428';
            } else {
                ctx.fillStyle = active ? '#00e5ff' : '#162136';
            }
            ctx.fill();
            ctx.strokeStyle = isLegacyTab
                ? (active ? '#fbbf24' : '#ff477e')
                : (active ? '#a6faff' : '#2a3d5c');
            ctx.lineWidth = isLegacyTab ? 1.3 : 1;
            ctx.stroke();
            this._setTextCtx(ctx, isPortrait ? 9.5 : 9.5, 'bold', 'center');
            ctx.fillStyle = active ? (isLegacyTab ? '#ffffff' : '#06101c') : (isLegacyTab ? '#fda4af' : '#a8bdd4');
            ctx.fillText(i18n.t(tab.labelKey), tab.x + tab.w / 2, tab.y + 17);
        }

        // === ITEM CARDS GRID ===
        if (!isPortrait) {
            const gp = layout.gridPanel;
            RenderHelpers.drawSciFiPanel(ctx, gp.x, gp.y, gp.w, gp.h, {
                fillTop: 'rgba(17, 25, 41, 0.94)', fillBottom: 'rgba(11, 16, 28, 0.98)',
                borderColor: '#293c5c', radius: 8, borderWidth: 1.3
            });
        }

        if (filtered.length === 0) {
            const gp = layout.gridPanel;
            this._setTextCtx(ctx, 13, 'normal', 'center');
            ctx.fillStyle = '#7388a2';
            ctx.fillText(i18n.t('shop.emptyCategory'), gp.x + gp.w / 2, gp.y + 110);
        } else {
            for (const card of layout.cards) {
                const item = filtered[card.index];
                if (!item) continue;
                const isSelected = selectedItem && selectedItem.itemId === item.itemId;
                const isOwned = item.isDefault || ownedSet.has(item.itemId);
                const isEquipped = loadout[item.category] === item.itemId;
                const rar = RARITY_META[item.rarity] || RARITY_META.common;

                const isMythic = Boolean(item.isLegacy || item.rarity === 'mythic');
                RenderHelpers.drawSciFiPanel(ctx, card.x, card.y, card.w, card.h, {
                    fillTop: isSelected
                        ? (isMythic ? 'rgba(62, 22, 48, 0.98)' : 'rgba(28, 45, 72, 0.98)')
                        : (isMythic ? 'rgba(38, 16, 36, 0.95)' : 'rgba(18, 27, 43, 0.92)'),
                    fillBottom: isSelected
                        ? (isMythic ? 'rgba(28, 12, 28, 0.99)' : 'rgba(16, 26, 44, 0.99)')
                        : (isMythic ? 'rgba(20, 10, 22, 0.98)' : 'rgba(12, 18, 30, 0.96)'),
                    borderColor: isSelected ? (isMythic ? '#fbbf24' : '#00e5ff') : (isEquipped ? '#00ffcc' : rar.color),
                    accentColor: isMythic ? '#fbbf24' : rar.color,
                    accentSide: 'top',
                    radius: 7,
                    borderWidth: isSelected ? 2.2 : (isMythic ? 1.5 : 1.1)
                });

                // Mini live art slot
                const artH = isPortrait ? 60 : 96;
                this._drawMiniCardArt(ctx, item, { x: card.x + 8, y: card.y + 10, w: card.w - 16, h: artH }, animTime);

                // Distinct LEGACY badge on Mythic Legacy Archive items, or COMING SOON pill on disabled vehicles
                if (item.isComingSoon) {
                    const cw = Math.min(card.w - 24, 96);
                    const cxBadge = card.x + (card.w - cw) * 0.5;
                    const cyBadge = card.y + 10 + artH * 0.5 - 10;
                    RenderHelpers.roundedRectPath(ctx, cxBadge, cyBadge, cw, 20, 5);
                    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
                    ctx.fill();
                    ctx.strokeStyle = '#94a3b8';
                    ctx.lineWidth = 1.2;
                    ctx.stroke();
                    this._setTextCtx(ctx, 8.5, '900', 'center');
                    ctx.fillStyle = '#e2e8f0';
                    ctx.fillText(i18n.t('shop.comingSoonBadge'), cxBadge + cw * 0.5, cyBadge + 13.5);
                } else if (item.isLegacy) {
                    const lx = isRtl ? (card.x + card.w - 58) : (card.x + 12);
                    RenderHelpers.roundedRectPath(ctx, lx, card.y + 14, 46, 15, 4);
                    ctx.fillStyle = 'rgba(255, 71, 126, 0.92)';
                    ctx.fill();
                    ctx.strokeStyle = '#fbbf24';
                    ctx.lineWidth = 1;
                    ctx.stroke();
                    this._setTextCtx(ctx, 8, '900', 'center');
                    ctx.fillStyle = '#fffbeb';
                    ctx.fillText(i18n.t('shop.legacyBadge'), lx + 23, card.y + 24.5);
                }

                // Equipped check pill overlay
                if (isEquipped) {
                    const bx = isRtl ? (card.x + 12) : (card.x + card.w - 28);
                    RenderHelpers.roundedRectPath(ctx, bx, card.y + 14, 18, 18, 4);
                    ctx.fillStyle = '#00ffcc';
                    ctx.fill();
                    IconRenderer.draw(ctx, 'check', bx + 9, card.y + 23, 11, '#06101c');
                }

                // Item Name
                const textY = card.y + 10 + artH + 17;
                this._setTextCtx(ctx, isPortrait ? 11 : 12, 'bold', 'center');
                ctx.fillStyle = item.isComingSoon ? '#94a3b8' : '#f8fafc';
                const nmLines = RenderHelpers.wrapTextLines(ctx, this.getItemDisplayName(item), card.w - 14, 1);
                ctx.fillText(nmLines[0] || '', card.x + card.w / 2, textY);

                // Rarity pill (left/right) + Price/Owned state
                const footY = card.y + card.h - 14;
                this._setTextCtx(ctx, 9.5, 'bold', isRtl ? 'right' : 'left');
                ctx.fillStyle = item.isComingSoon ? '#64748b' : rar.color;
                ctx.fillText(this.getRarityLabel(item.rarity), isRtl ? (card.x + card.w - 10) : (card.x + 10), footY);

                this._setTextCtx(ctx, 10.5, 'bold', isRtl ? 'left' : 'right', true);
                if (item.isComingSoon) {
                    ctx.fillStyle = '#94a3b8';
                    ctx.fillText(i18n.t('shop.comingSoonBadge'), isRtl ? (card.x + 10) : (card.x + card.w - 10), footY);
                } else if (item.isVehicleShowcase) {
                    ctx.fillStyle = '#fbbf24';
                    ctx.fillText(i18n.t('shop.vehiclePickupTag'), isRtl ? (card.x + 10) : (card.x + card.w - 10), footY);
                } else if (isEquipped) {
                    ctx.fillStyle = '#00ffcc';
                    ctx.fillText(i18n.t('shop.statusEquipped'), isRtl ? (card.x + 10) : (card.x + card.w - 10), footY);
                } else if (isOwned) {
                    ctx.fillStyle = '#6cf2ff';
                    ctx.fillText(i18n.t('shop.statusOwned'), isRtl ? (card.x + 10) : (card.x + card.w - 10), footY);
                } else {
                    const canAfford = balanceVal >= item.price;
                    ctx.fillStyle = canAfford ? '#ffd54f' : '#ff7b89';
                    ctx.fillText(i18n.formatNumber(item.price), isRtl ? (card.x + 10) : (card.x + card.w - 10), footY);
                }
            }
        }

        // Desktop pagination buttons
        if (!isPortrait && layout.totalPages > 1) {
            const pBtn = layout.prevPageBtn;
            const nBtn = layout.nextPageBtn;
            RenderHelpers.drawSciFiPanel(ctx, pBtn.x, pBtn.y, pBtn.w, pBtn.h, {
                fillTop: layout.page > 0 ? '#1d2e4a' : '#111827', fillBottom: '#0e1524',
                borderColor: layout.page > 0 ? '#3deaff' : '#253248', radius: 5, borderWidth: 1, topGloss: false
            });
            this._setTextCtx(ctx, 10, 'bold', 'center');
            ctx.fillStyle = layout.page > 0 ? '#ffffff' : '#536782';
            ctx.fillText(i18n.t('shop.prevPage'), pBtn.x + pBtn.w / 2, pBtn.y + 17);

            RenderHelpers.drawSciFiPanel(ctx, nBtn.x, nBtn.y, nBtn.w, nBtn.h, {
                fillTop: layout.page < layout.totalPages - 1 ? '#1d2e4a' : '#111827', fillBottom: '#0e1524',
                borderColor: layout.page < layout.totalPages - 1 ? '#3deaff' : '#253248', radius: 5, borderWidth: 1, topGloss: false
            });
            ctx.fillStyle = layout.page < layout.totalPages - 1 ? '#ffffff' : '#536782';
            ctx.fillText(i18n.t('shop.nextPage'), nBtn.x + nBtn.w / 2, nBtn.y + 17);

            ctx.fillStyle = '#8fa3be';
            ctx.fillText(`${i18n.formatNumber(layout.page + 1)} / ${i18n.formatNumber(layout.totalPages)}`, layout.gridPanel.x + layout.gridPanel.w / 2, pBtn.y + 17);
        }

        // === LIVE PREVIEW & ACTION INSPECTOR PANEL ===
        const pp = layout.previewPanel;
        const rarSel = RARITY_META[selectedItem ? selectedItem.rarity : 'common'] || RARITY_META.common;
        RenderHelpers.drawSciFiPanel(ctx, pp.x, pp.y, pp.w, pp.h, {
            fillTop: 'rgba(18, 27, 44, 0.96)', fillBottom: 'rgba(11, 17, 29, 0.99)',
            borderColor: rarSel.color, accentColor: rarSel.color, accentSide: 'top', radius: 9, borderWidth: 1.5
        });

        // Real-time animated game-engine preview (supports all 42 cosmetics + 5 interactive vehicles!)
        if (selectedItem && selectedItem.isVehicleShowcase) {
            const st = layout.previewStage;
            ctx.save();
            RenderHelpers.roundedRectPath(ctx, st.x, st.y, st.w, st.h, 8);
            ctx.clip();
            const vg = ctx.createLinearGradient(st.x, st.y, st.x, st.y + st.h);
            vg.addColorStop(0, '#0a1222');
            vg.addColorStop(1, '#15243d');
            ctx.fillStyle = vg;
            ctx.fillRect(st.x, st.y, st.w, st.h);
            ctx.fillStyle = '#243550';
            ctx.fillRect(st.x, st.y + st.h - 22, st.w, 22);
            ctx.fillStyle = '#f59e0b';
            ctx.fillRect(st.x, st.y + st.h - 14, st.w, 3);
            ctx.save();
            if (selectedItem.isComingSoon) ctx.globalAlpha = 0.48;
            VehicleRenderer.renderPreview(ctx, selectedItem.vehicleId, {
                x: st.x + 10, y: st.y + 16, w: st.w - 20, h: st.h - 36
            }, animTime, { paddingRatio: 0.08 });
            ctx.restore();
            if (selectedItem.isComingSoon) {
                const bw = 132;
                const bx = st.x + (st.w - bw) * 0.5;
                const by = st.y + (st.h - 28) * 0.5;
                RenderHelpers.roundedRectPath(ctx, bx, by, bw, 28, 6);
                ctx.fillStyle = 'rgba(10, 15, 28, 0.90)';
                ctx.fill();
                ctx.strokeStyle = '#94a3b8';
                ctx.lineWidth = 1.4;
                ctx.stroke();
                this._setTextCtx(ctx, 12, '900', 'center');
                ctx.fillStyle = '#f1f5f9';
                ctx.fillText(i18n.t('shop.comingSoonBadge'), bx + bw * 0.5, by + 18);
            }
            ctx.restore();
        } else {
            CosmeticRenderer.renderLivePreview(ctx, layout.previewStage, loadout, selectedItem, animTime);
        }
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.35)';
        ctx.lineWidth = 1.2;
        RenderHelpers.roundedRectPath(ctx, layout.previewStage.x, layout.previewStage.y, layout.previewStage.w, layout.previewStage.h, 8);
        ctx.stroke();

        // Live Preview badge (+ Mythic LEGACY archive tag when previewing a Legacy item)
        const pvTagX = isRtl ? (layout.previewStage.x + 8) : (layout.previewStage.x + layout.previewStage.w - 8);
        this._setTextCtx(ctx, 9, 'bold', isRtl ? 'left' : 'right', true);
        ctx.fillStyle = '#00ffcc';
        ctx.fillText(i18n.t('shop.livePreviewBadge'), pvTagX, layout.previewStage.y + 16);

        if (selectedItem && selectedItem.isLegacy) {
            const legX = isRtl ? (layout.previewStage.x + layout.previewStage.w - 64) : (layout.previewStage.x + 8);
            RenderHelpers.roundedRectPath(ctx, legX, layout.previewStage.y + 7, 56, 16, 4);
            ctx.fillStyle = 'rgba(255, 71, 126, 0.92)';
            ctx.fill();
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 1;
            ctx.stroke();
            this._setTextCtx(ctx, 8.5, '900', 'center');
            ctx.fillStyle = '#fffbeb';
            ctx.fillText(i18n.t('shop.legacyBadge'), legX + 28, layout.previewStage.y + 18);
        }

        if (selectedItem) {
            const isOwned = selectedItem.isDefault || ownedSet.has(selectedItem.itemId);
            const isEquipped = loadout[selectedItem.category] === selectedItem.itemId;
            const canAfford = balanceVal >= selectedItem.price;
            const confirming = session.shopConfirmItemId === selectedItem.itemId;
            const busy = Boolean(session.shopBusy);

            const infoY = layout.previewStage.y + layout.previewStage.h + 20;
            const tx = isRtl ? (pp.x + pp.w - 14) : (pp.x + 14);
            const oppX = isRtl ? (pp.x + 14) : (pp.x + pp.w - 14);

            this._setTextCtx(ctx, isPortrait ? 14 : 16, 'bold', isRtl ? 'right' : 'left');
            ctx.fillStyle = '#ffffff';
            ctx.fillText(this.getItemDisplayName(selectedItem), tx, infoY);

            this._setTextCtx(ctx, 10, 'bold', isRtl ? 'left' : 'right');
            ctx.fillStyle = rarSel.color;
            ctx.fillText(this.getRarityLabel(selectedItem.rarity), oppX, infoY);

            // Description
            this._setTextCtx(ctx, isPortrait ? 10.5 : 11, 'normal', isRtl ? 'right' : 'left');
            ctx.fillStyle = '#a8bdd4';
            const descLines = RenderHelpers.wrapTextLines(ctx, this.getItemDescription(selectedItem), pp.w - 28, isPortrait ? 2 : 3);
            for (let i = 0; i < descLines.length; i++) {
                ctx.fillText(descLines[i], tx, infoY + 18 + i * 15);
            }

            // Status / Feedback banner above CTA
            if (session.shopStatusMessage) {
                const msgY = layout.actionBtn.y - 10;
                this._setTextCtx(ctx, 10.5, 'bold', 'center');
                ctx.fillStyle = session.shopStatusError ? '#ff6b7a' : '#00ffcc';
                ctx.fillText(session.shopStatusMessage, pp.x + pp.w / 2, msgY);
            } else if (!selectedItem.isVehicleShowcase) {
                const msgY = layout.actionBtn.y - 10;
                this._setTextCtx(ctx, 9.5, 'normal', 'center');
                ctx.fillStyle = '#7186a0';
                ctx.fillText(i18n.t('shop.cosmeticOnlyNote'), pp.x + pp.w / 2, msgY);
            }

            // Primary Action CTA / Two-Step Purchase Confirmation
            if (selectedItem.isComingSoon) {
                RenderHelpers.drawSciFiPanel(ctx, layout.actionBtn.x, layout.actionBtn.y, layout.actionBtn.w, layout.actionBtn.h, {
                    fillTop: 'rgba(100, 116, 139, 0.18)', fillBottom: 'rgba(51, 65, 85, 0.16)', borderColor: '#64748b', radius: 8, borderWidth: 1.4
                });
                this._setTextCtx(ctx, 12.5, 'bold', 'center');
                ctx.fillStyle = '#cbd5e1';
                ctx.fillText(i18n.t('shop.comingSoonNote'), layout.actionBtn.x + layout.actionBtn.w / 2, layout.actionBtn.y + layout.actionBtn.h / 2 + 5);
            } else if (selectedItem.isVehicleShowcase) {
                RenderHelpers.drawSciFiPanel(ctx, layout.actionBtn.x, layout.actionBtn.y, layout.actionBtn.w, layout.actionBtn.h, {
                    fillTop: 'rgba(251, 191, 36, 0.16)', fillBottom: 'rgba(180, 120, 10, 0.12)', borderColor: '#fbbf24', radius: 8, borderWidth: 1.4
                });
                this._setTextCtx(ctx, 13, 'bold', 'center');
                ctx.fillStyle = '#fde047';
                ctx.fillText(i18n.t('shop.vehicleShowcaseNote'), layout.actionBtn.x + layout.actionBtn.w / 2, layout.actionBtn.y + layout.actionBtn.h / 2 + 5);
            } else if (busy) {
                RenderHelpers.drawSciFiPanel(ctx, layout.actionBtn.x, layout.actionBtn.y, layout.actionBtn.w, layout.actionBtn.h, {
                    fillTop: '#1d2c44', fillBottom: '#131d30', borderColor: '#00e5ff', radius: 8, borderWidth: 1.3
                });
                this._setTextCtx(ctx, 14, 'bold', 'center');
                ctx.fillStyle = '#3deaff';
                ctx.fillText(i18n.t('shop.processing'), layout.actionBtn.x + layout.actionBtn.w / 2, layout.actionBtn.y + layout.actionBtn.h / 2 + 5);
            } else if (isEquipped) {
                RenderHelpers.drawSciFiPanel(ctx, layout.actionBtn.x, layout.actionBtn.y, layout.actionBtn.w, layout.actionBtn.h, {
                    fillTop: 'rgba(0, 255, 204, 0.16)', fillBottom: 'rgba(0, 180, 145, 0.12)', borderColor: '#00ffcc', radius: 8, borderWidth: 1.4
                });
                this._setTextCtx(ctx, 14, 'bold', 'center');
                ctx.fillStyle = '#00ffcc';
                ctx.fillText(i18n.t('shop.equippedBtn'), layout.actionBtn.x + layout.actionBtn.w / 2, layout.actionBtn.y + layout.actionBtn.h / 2 + 5);
            } else if (isOwned) {
                RenderHelpers.drawActionButton(ctx, layout.actionBtn.x, layout.actionBtn.y, layout.actionBtn.w, layout.actionBtn.h, {
                    topColor: '#3af2ff', bottomColor: '#00a2d4', borderColor: '#a6faff', radius: 8, glowColor: 'rgba(0,229,255,0.22)'
                });
                this._setTextCtx(ctx, 15, '900', 'center');
                ctx.fillStyle = '#06101c';
                ctx.fillText(i18n.t('shop.equipBtn'), layout.actionBtn.x + layout.actionBtn.w / 2, layout.actionBtn.y + layout.actionBtn.h / 2 + 5);
            } else if (selectedItem.available === false) {
                RenderHelpers.drawSciFiPanel(ctx, layout.actionBtn.x, layout.actionBtn.y, layout.actionBtn.w, layout.actionBtn.h, {
                    fillTop: 'rgba(100, 116, 139, 0.18)', fillBottom: 'rgba(51, 65, 85, 0.16)', borderColor: '#64748b', radius: 8, borderWidth: 1.4
                });
                this._setTextCtx(ctx, 12.5, 'bold', 'center');
                ctx.fillStyle = '#cbd5e1';
                ctx.fillText(i18n.t('shop.errUnavailable'), layout.actionBtn.x + layout.actionBtn.w / 2, layout.actionBtn.y + layout.actionBtn.h / 2 + 5);
            } else if (confirming && canAfford) {
                // Explicit Confirmation Step (Confirm + Cancel)
                const cyb = layout.confirmYesBtn;
                const cnb = layout.confirmNoBtn;
                RenderHelpers.drawActionButton(ctx, cyb.x, cyb.y, cyb.w, cyb.h, {
                    topColor: '#fde047', bottomColor: '#d97706', borderColor: '#fef08a', radius: 8, glowColor: 'rgba(251,191,36,0.28)'
                });
                this._setTextCtx(ctx, isPortrait ? 12.5 : 13.5, '900', 'center');
                ctx.fillStyle = '#0c0a04';
                ctx.fillText(
                    i18n.t('shop.confirmBuyBtn', { price: i18n.formatNumber(selectedItem.price) }),
                    cyb.x + cyb.w / 2,
                    cyb.y + cyb.h / 2 + 5
                );

                RenderHelpers.drawSciFiPanel(ctx, cnb.x, cnb.y, cnb.w, cnb.h, {
                    fillTop: '#2c1e2a', fillBottom: '#1c121b', borderColor: '#ff5566', radius: 8, borderWidth: 1.3
                });
                this._setTextCtx(ctx, 12.5, 'bold', 'center');
                ctx.fillStyle = '#ff98a4';
                ctx.fillText(i18n.t('shop.cancelBtn'), cnb.x + cnb.w / 2, cnb.y + cnb.h / 2 + 5);
            } else if (canAfford) {
                RenderHelpers.drawActionButton(ctx, layout.actionBtn.x, layout.actionBtn.y, layout.actionBtn.w, layout.actionBtn.h, {
                    topColor: '#ffd54f', bottomColor: '#e69500', borderColor: '#fff3b0', radius: 8, glowColor: 'rgba(255,204,0,0.24)'
                });
                this._setTextCtx(ctx, 15, '900', 'center');
                ctx.fillStyle = '#0c0a04';
                ctx.fillText(
                    i18n.t('shop.buyBtn', { price: i18n.formatNumber(selectedItem.price) }),
                    layout.actionBtn.x + layout.actionBtn.w / 2,
                    layout.actionBtn.y + layout.actionBtn.h / 2 + 5
                );
            } else {
                const deficit = Math.max(1, selectedItem.price - balanceVal);
                RenderHelpers.drawSciFiPanel(ctx, layout.actionBtn.x, layout.actionBtn.y, layout.actionBtn.w, layout.actionBtn.h, {
                    fillTop: 'rgba(255, 56, 80, 0.16)', fillBottom: 'rgba(140, 20, 36, 0.16)', borderColor: '#ff3850', radius: 8, borderWidth: 1.3
                });
                this._setTextCtx(ctx, 12.5, 'bold', 'center');
                ctx.fillStyle = '#ff8a98';
                ctx.fillText(
                    i18n.t('shop.needMoreCoins', { diff: i18n.formatNumber(deficit) }),
                    layout.actionBtn.x + layout.actionBtn.w / 2,
                    layout.actionBtn.y + layout.actionBtn.h / 2 + 5
                );
            }
        }

        // Desktop Equipped Loadout Quick-Slot Bar (6 equipped slots)
        if (!isPortrait && layout.slotChips.length > 0) {
            const slotLabels = {
                [CosmeticCategory.CHARACTER]: 'shop.slotChar',
                [CosmeticCategory.JETPACK]: 'shop.slotJetpack',
                [CosmeticCategory.TRAIL]: 'shop.slotTrail',
                [CosmeticCategory.ENVIRONMENT]: 'shop.slotEnv',
                [CosmeticCategory.NPC]: 'shop.slotNpc',
                [CosmeticCategory.VICTORY]: 'shop.slotVictory'
            };
            for (const chip of layout.slotChips) {
                const eqItem = getCatalogItem(loadout[chip.slot]);
                const rar = RARITY_META[eqItem ? eqItem.rarity : 'common'] || RARITY_META.common;
                const isActiveCat = activeCat === chip.slot;
                RenderHelpers.drawSciFiPanel(ctx, chip.x, chip.y, chip.w, chip.h, {
                    fillTop: isActiveCat ? '#1f3352' : '#131d30', fillBottom: '#0d1424',
                    borderColor: isActiveCat ? '#00e5ff' : rar.color, radius: 5, borderWidth: 1, topGloss: false
                });
                this._setTextCtx(ctx, 8.5, 'bold', 'center');
                ctx.fillStyle = '#8fa3be';
                ctx.fillText(i18n.t(slotLabels[chip.slot] || 'shop.slotChar'), chip.x + chip.w / 2, chip.y + 15);
                ctx.fillStyle = rar.color;
                ctx.beginPath();
                ctx.arc(chip.x + chip.w / 2, chip.y + 30, 5.5, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        ctx.restore();
    }
}

