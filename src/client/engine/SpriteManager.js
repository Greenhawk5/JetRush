import { VISUAL_ATLAS_META, VISUAL_ASSET_DATA } from '../assets/VisualAssetData.js';
import { LEGACY_ATLAS_META, LEGACY_ATLAS_DATA_URI } from '../assets/LegacyAtlasData.js';

// Centralized sprite atlas, authentic v1.9.1 legacy atlas & official branding decoder/renderer
// Safe in headless Node unit tests (no Image/document required; falls back gracefully).
class SpriteManagerImpl {
    constructor() {
        this.images = {};
        this.loaded = {};
        this.initialized = false;
        this.meta = VISUAL_ATLAS_META;
        this.legacyMeta = LEGACY_ATLAS_META;
        this._legacySrc = LEGACY_ATLAS_DATA_URI || null;
        this._legacyRequested = false;
        this._legacyFailed = false;
        this._initBrowserImages();
    }

    _loadImageAsset(key, src) {
        if (!src || typeof Image === 'undefined') return null;
        const img = new Image();
        img.decoding = 'async';
        this.loaded[key] = false;
        img.onload = () => {
            this.loaded[key] = true;
        };
        img.onerror = () => {
            this.loaded[key] = false;
            if (key === 'legacyAtlas') {
                this._legacyFailed = true;
            }
        };
        img.src = src;
        this.images[key] = img;
        return img;
    }

    _initBrowserImages() {
        if (this.initialized) return;
        this.initialized = true;
        if (typeof Image === 'undefined') return;

        const sources = { ...VISUAL_ASSET_DATA };
        // Skip eagerly decoding favicon32 as a Canvas Image when HTML already declares <link rel="icon">
        delete sources.favicon32;
        const keys = Object.keys(sources);
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            this._loadImageAsset(key, sources[key]);
        }
    }

    ensureLegacyAtlas() {
        if (this.loaded.legacyAtlas || this._legacyRequested || !this._legacySrc) return false;
        if (typeof Image === 'undefined') return false;
        this._legacyRequested = true;
        this._loadImageAsset('legacyAtlas', this._legacySrc);
        return true;
    }

    isAtlasReady() {
        const img = this.images.spritesAtlas;
        return !!(this.loaded.spritesAtlas && img && img.complete && img.naturalWidth > 0);
    }

    isLegacyAtlasReady() {
        const img = this.images.legacyAtlas;
        return !!(this.loaded.legacyAtlas && img && img.complete && img.naturalWidth > 0);
    }

    getImage(key) {
        const img = this.images[key];
        if (this.loaded[key] && img && img.complete && img.naturalWidth > 0) {
            return img;
        }
        return null;
    }

    getRegion(name) {
        return this.meta && this.meta.regions ? this.meta.regions[name] || null : null;
    }

    getLegacyRegion(name) {
        return this.legacyMeta && this.legacyMeta.regions ? this.legacyMeta.regions[name] || null : null;
    }

    drawLegacyFrame(ctx, regionName, col, row, dx, dy, dw, dh, opts = null) {
        if (!this._legacyRequested && !this.loaded.legacyAtlas) {
            this.ensureLegacyAtlas();
        }
        if (!this.isLegacyAtlasReady()) return false;
        const reg = this.getLegacyRegion(regionName);
        if (!reg) return false;

        const c = ((col | 0) % reg.cols + reg.cols) % reg.cols;
        const r = ((row | 0) % reg.rows + reg.rows) % reg.rows;
        const sx = reg.x + c * reg.fw;
        const sy = reg.y + r * reg.fh;
        const sw = reg.fw;
        const sh = reg.fh;

        const flipX = !!(opts && opts.flipX);
        const flipY = !!(opts && opts.flipY);
        const smooth = !!(opts && opts.smooth);
        const alpha = opts && opts.alpha !== undefined ? opts.alpha : 1;
        const composite = opts && opts.composite ? opts.composite : null;

        const prevSmooth = ctx.imageSmoothingEnabled;
        const needTransform = flipX || flipY || alpha !== 1 || composite;

        if (needTransform) {
            ctx.save();
            if (alpha !== 1) ctx.globalAlpha *= alpha;
            if (composite) ctx.globalCompositeOperation = composite;
            ctx.imageSmoothingEnabled = smooth;
            if (flipX || flipY) {
                ctx.translate(dx + (flipX ? dw : 0), dy + (flipY ? dh : 0));
                ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
                ctx.drawImage(this.images.legacyAtlas, sx, sy, sw, sh, 0, 0, dw, dh);
            } else {
                ctx.drawImage(this.images.legacyAtlas, sx, sy, sw, sh, dx, dy, dw, dh);
            }
            ctx.restore();
        } else {
            ctx.imageSmoothingEnabled = smooth;
            ctx.drawImage(this.images.legacyAtlas, sx, sy, sw, sh, dx, dy, dw, dh);
            ctx.imageSmoothingEnabled = prevSmooth;
        }
        return true;
    }

    /**
     * Draw a single animation cell from the packed gameplay sprite atlas.
     * Supports centered drawing, horizontal/vertical flips, and pixel-crisp nearest filtering.
     */
    drawFrame(ctx, regionName, col, row, dx, dy, dw, dh, opts = null) {
        if (!this.isAtlasReady()) return false;
        const reg = this.getRegion(regionName);
        if (!reg) return false;

        const c = ((col | 0) % reg.cols + reg.cols) % reg.cols;
        const r = ((row | 0) % reg.rows + reg.rows) % reg.rows;
        const sx = reg.x + c * reg.fw;
        const sy = reg.y + r * reg.fh;
        const sw = reg.fw;
        const sh = reg.fh;

        const flipX = !!(opts && opts.flipX);
        const flipY = !!(opts && opts.flipY);
        const smooth = !!(opts && opts.smooth);
        const alpha = opts && opts.alpha !== undefined ? opts.alpha : 1;
        const composite = opts && opts.composite ? opts.composite : null;

        const prevSmooth = ctx.imageSmoothingEnabled;
        const needTransform = flipX || flipY || alpha !== 1 || composite;

        if (needTransform) {
            ctx.save();
            if (alpha !== 1) ctx.globalAlpha *= alpha;
            if (composite) ctx.globalCompositeOperation = composite;
            ctx.imageSmoothingEnabled = smooth;
            if (flipX || flipY) {
                ctx.translate(dx + (flipX ? dw : 0), dy + (flipY ? dh : 0));
                ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
                ctx.drawImage(this.images.spritesAtlas, sx, sy, sw, sh, 0, 0, dw, dh);
            } else {
                ctx.drawImage(this.images.spritesAtlas, sx, sy, sw, sh, dx, dy, dw, dh);
            }
            ctx.restore();
        } else {
            ctx.imageSmoothingEnabled = smooth;
            ctx.drawImage(this.images.spritesAtlas, sx, sy, sw, sh, dx, dy, dw, dh);
            ctx.imageSmoothingEnabled = prevSmooth;
        }
        return true;
    }

    /**
     * Draw a sub-rectangle of a region (e.g. scrolling zapper lightning strip).
     */
    drawRegionSubRect(ctx, regionName, rx, ry, rw, rh, dx, dy, dw, dh, smooth = true) {
        if (!this.isAtlasReady()) return false;
        const reg = this.getRegion(regionName);
        if (!reg) return false;

        const prevSmooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = smooth;
        ctx.drawImage(
            this.images.spritesAtlas,
            reg.x + rx,
            reg.y + ry,
            rw,
            rh,
            dx,
            dy,
            dw,
            dh
        );
        ctx.imageSmoothingEnabled = prevSmooth;
        return true;
    }
}

export const spriteManager = new SpriteManagerImpl();

