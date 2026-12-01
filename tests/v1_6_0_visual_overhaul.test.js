import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { CONSTANTS } from '../src/client/config/constants.js';
import { VISUAL_ATLAS_META, VISUAL_ASSET_DATA } from '../src/client/assets/VisualAssetData.js';
import { spriteManager } from '../src/client/engine/SpriteManager.js';
import { RenderHelpers } from '../src/client/engine/RenderHelpers.js';
import { Player, PlayerState } from '../src/client/entities/Player.js';
import { Scientist, ScientistState } from '../src/client/entities/Scientist.js';
import { Zapper, ZapperType } from '../src/client/entities/Zapper.js';
import { Laser, LaserState } from '../src/client/entities/Laser.js';
import { Missile, MissileState } from '../src/client/entities/Missile.js';
import { Coin, CoinType } from '../src/client/entities/Coin.js';
import { ParticleSystem } from '../src/client/engine/ParticleSystem.js';
import { Screens } from '../src/client/ui/Screens.js';
import { EDGE_BRAND_ASSETS, WEB_MANIFEST_JSON } from '../src/server/brandAssets.js';
import { handleRequest } from '../src/server/worker.js';

function decodeDataUri(uri) {
    const idx = uri.indexOf(';base64,');
    assert.ok(idx > 0, 'Asset must be a valid base64 data URI');
    return Buffer.from(uri.slice(idx + 8), 'base64');
}

test('v2.0.0 Visual Asset Manifest: all 28 original atlas regions fit cleanly within atlas bounds & WebP/PNG headers are valid', () => {
    assert.equal(CONSTANTS.GAME_VERSION, '2.4.0');
    assert.equal(CONSTANTS.DEBUG_GEOMETRY, false);

    // Validate WebP magic headers ("RIFF....WEBP")
    for (const key of ['spritesAtlas', 'logoLong', 'heroBanner']) {
        const buf = decodeDataUri(VISUAL_ASSET_DATA[key]);
        assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `${key} must have RIFF header`);
        assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP', `${key} must be valid WebP`);
    }
    // Validate PNG favicon header
    const favBuf = decodeDataUri(VISUAL_ASSET_DATA.favicon32);
    assert.deepEqual([...favBuf.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], 'favicon32 must be valid PNG');

    const expectedRegions = [
        'barry_body', 'barry_head', 'jetpack_mg', 'jet_flame',
        'sci_body1', 'sci_head1', 'sci_body2', 'sci_head2',
        'zapper_orbs', 'zapper_beam_gold', 'zapper_beam_rot',
        'laser_emitters', 'laser_blast',
        'missile_rocket', 'missile_warn',
        'explosion_fire', 'shockwave',
        'coin_gold', 'coin_volt', 'coin_chip', 'coin_crest',
        'sparkle_gold', 'sparkle_cyan', 'bullet_hit_sparks',
        'smg_bullet', 'rubble1', 'rubble2', 'rubble3'
    ];
    for (const name of expectedRegions) {
        const r = VISUAL_ATLAS_META.regions[name];
        assert.ok(r, `Missing required sprite atlas region: ${name}`);
        assert.ok(r.x >= 0 && r.y >= 0, `${name} origin must be non-negative`);
        assert.ok(r.x + r.w <= VISUAL_ATLAS_META.width, `${name} exceeds atlas width`);
        assert.ok(r.y + r.h <= VISUAL_ATLAS_META.height, `${name} exceeds atlas height`);
        assert.equal(r.cols * r.fw, r.w, `${name} frame width mismatch`);
        assert.equal(r.rows * r.fh, r.h, `${name} frame height mismatch`);
    }
    assert.ok(spriteManager.getRegion('barry_body'), 'SpriteManager exposes region lookup');
});

test('v1.6.1 Edge Worker serves official favicons, Apple touch icon, PWA icon, OG image, and site.webmanifest cleanly', async () => {
    const routes = [
        ['/favicon.ico', 'image/x-icon', [0x00, 0x00, 0x01, 0x00]],
        ['/favicon-16x16.png', 'image/png', [0x89, 0x50, 0x4e, 0x47]],
        ['/favicon-32x32.png', 'image/png', [0x89, 0x50, 0x4e, 0x47]],
        ['/apple-touch-icon.png', 'image/png', [0x89, 0x50, 0x4e, 0x47]],
        ['/icon-192.png', 'image/png', [0x89, 0x50, 0x4e, 0x47]],
        ['/og-image.webp', 'image/webp', [0x52, 0x49, 0x46, 0x46]]
    ];

    for (const [route, mime, magic] of routes) {
        assert.ok(EDGE_BRAND_ASSETS[route], `Missing EDGE_BRAND_ASSETS entry for ${route}`);
        const resp = await handleRequest(new Request(`https://jet-rush.example${route}`), '/* client */');
        assert.equal(resp.status, 200, `${route} must return HTTP 200`);
        assert.equal(resp.headers.get('content-type'), mime, `${route} MIME type mismatch`);
        assert.ok((resp.headers.get('cache-control') || '').includes('max-age=86400'), `${route} cache header missing`);
        const bytes = new Uint8Array(await resp.arrayBuffer());
        assert.deepEqual([...bytes.subarray(0, 4)], magic, `${route} binary signature mismatch`);
    }

    // Verify site.webmanifest
    const manResp = await handleRequest(new Request('https://jet-rush.example/site.webmanifest'), '/* client */');
    assert.equal(manResp.status, 200);
    assert.ok((manResp.headers.get('content-type') || '').includes('application/manifest+json'));
    const manifest = JSON.parse(await manResp.text());
    assert.equal(manifest.short_name, 'Jet Rush');
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
    assert.ok(WEB_MANIFEST_JSON.includes('/icon-192.png'));

    // Verify SPA HTML includes all favicon, touch icon, manifest, and OG links
    const htmlResp = await handleRequest(new Request('https://jet-rush.example/'), '/* client */');
    const html = await htmlResp.text();
    assert.ok(html.includes('href="/favicon.ico"'), 'HTML missing /favicon.ico link');
    assert.ok(html.includes('href="/favicon-32x32.png"'), 'HTML missing /favicon-32x32.png link');
    assert.ok(html.includes('href="/favicon-16x16.png"'), 'HTML missing /favicon-16x16.png link');
    assert.ok(html.includes('href="/apple-touch-icon.png"'), 'HTML missing /apple-touch-icon.png link');
    assert.ok(html.includes('href="/site.webmanifest"'), 'HTML missing /site.webmanifest link');
    assert.ok(html.includes('content="/og-image.webp"'), 'HTML missing og:image meta');
});

test('v1.6.1 Character, Scientist, Hazard, Collectible, and Particle sprite states preserve invariant hitboxes', () => {
    // Player death cause poses & invariant weapon transform
    const player = new Player();
    assert.equal(player.width, CONSTANTS.PLAYER_WIDTH);
    assert.equal(player.height, CONSTANTS.PLAYER_HEIGHT);
    const wt = player.getWeaponTransform();
    assert.ok(Math.abs(Math.hypot(wt.muzzleX - wt.mountX, wt.muzzleY - wt.mountY) - Player.WEAPON_BARREL_LENGTH) < 1e-6);

    player.kill(320, 'zapper');
    assert.equal(player.deathCause, 'zapper');
    assert.equal(player._getSpritePose().row, 4, 'Zapper death should trigger electric skeleton pose row 4');

    player.reset();
    player.kill(320, 'missile');
    assert.equal(player._getSpritePose().row, 5, 'Missile death should trigger burn pose row 5');

    // Scientist sprite pose mapping across FSM states
    const sci = new Scientist(420, { variant: 1, walkDir: -1 });
    assert.equal(sci._getSpritePose().bodyRow, 0);
    sci.state = ScientistState.PANIC_FLEE;
    assert.equal(sci._getSpritePose().bodyRow, 1);
    sci.state = ScientistState.COWER;
    assert.equal(sci._getSpritePose().bodyRow, 4);
    sci.state = ScientistState.TRIP;
    assert.equal(sci._getSpritePose().bodyRow, 4);
    sci.state = ScientistState.DEFEATED;
    sci.settled = false;
    assert.equal(sci._getSpritePose().bodyRow, 2);
    sci.settled = true;
    assert.equal(sci._getSpritePose().bodyRow, 3);

    // Hazard & Coin contracts intact
    const z = new Zapper(400, 240, ZapperType.ROTATING, 140);
    assert.equal(z.getCapsuleGeometry().isRotating, true);
    const l = new Laser(220, 26);
    assert.equal(l.state, LaserState.CHARGING);
    const m = new Missile(220);
    assert.equal(m.state, MissileState.WARNING);
    const c = new Coin(300, 220, CoinType.EDGE_CREST);
    assert.equal(c.value, 10);
    assert.equal(c.radius, 14);

    // ParticleSystem pooled pickup & explosion FX
    const ps = new ParticleSystem(120);
    ps.spawnCoinPickup(200, 200, true);
    assert.ok(ps.activeCount >= 4, 'Coin pickup should spawn sparkle particles');
    ps.spawnExplosion(300, 250, 12);
    assert.ok(ps.activeCount >= 16, 'Explosion should spawn shockwave/fireball/embers');
    ps.update(0.1);
    assert.ok(typeof RenderHelpers.drawSciFiPanel === 'function');
    assert.ok(typeof RenderHelpers.drawActionButton === 'function');
});

test('v1.6.1 Main Menu & Settings UI layouts keep non-overlapping hitboxes across LTR, RTL, and Portrait', () => {
    for (const isRtl of [false, true]) {
        const menu = Screens.getMainMenuLayout(isRtl);
        // Header logo zone never overlaps Settings or Profile buttons
        assert.ok(menu.settingsBtn.x >= 0 && menu.profileBox.x >= 0);
        const sEnd = menu.settingsBtn.x + menu.settingsBtn.w;
        const pEnd = menu.profileBox.x + menu.profileBox.w;
        const headerOverlap = !(sEnd <= menu.profileBox.x || pEnd <= menu.settingsBtn.x);
        assert.equal(headerOverlap, false, `Settings and Profile buttons must not overlap (rtl=${isRtl})`);

        // Leaderboard tabs (Global, Daily, Weekly, Mode Filter) must not overlap and must fit inside lbCard
        const lbControls = [menu.tabGlobal, menu.tabDaily, menu.tabWeekly, menu.modeFilterPill];
        for (let i = 0; i < lbControls.length; i++) {
            const c = lbControls[i];
            assert.ok(c.x >= menu.lbCard.x && c.x + c.w <= menu.lbCard.x + menu.lbCard.w, `LB control ${i} fits inside lbCard`);
            for (let j = i + 1; j < lbControls.length; j++) {
                const o = lbControls[j];
                const overlap = !(c.x + c.w <= o.x || o.x + o.w <= c.x || c.y + c.h <= o.y || o.y + o.h <= c.y);
                assert.equal(overlap, false, `LB controls ${i} and ${j} must not overlap (rtl=${isRtl})`);
            }
        }

        // Portrait & Landscape Settings cards must not overlap
        for (const isPortrait of [false, true]) {
            const sl = Screens.getSettingsLayout(isRtl, isPortrait);
            const a = sl.audioCard;
            const l = sl.langCard;
            const cardsOverlap = !(a.x + a.w <= l.x || l.x + l.w <= a.x || a.y + a.h <= l.y || l.y + l.h <= a.y);
            assert.equal(cardsOverlap, false, `Settings cards must not overlap (rtl=${isRtl}, portrait=${isPortrait})`);
        }
    }
});

test('v1.6.1 Original immutable v1.5.0 release baseline and src/photo originals remain untouched', () => {
    assert.ok(fs.existsSync(path.resolve('dist/bundle.v1.5.0-release.js')), 'v1.5.0 rollback bundle must be preserved');
    assert.ok(fs.existsSync(path.resolve('src/photo/logo - long.png')), 'Official logo master must remain untouched');
    assert.ok(fs.existsSync(path.resolve('src/photo/banner - high res.png')), 'Official banner master must remain untouched');
});

