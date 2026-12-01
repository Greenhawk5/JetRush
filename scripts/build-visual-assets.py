#!/usr/bin/env python3
"""
Jet Rush v1.6.0 — Unified Brand & Gameplay Visual Asset Pipeline
- Optimizes official branding & favicon assets from src/photo/ (preserving originals)
- Extracts & packs curated authorized reference sprites from APK assets.zip into a
  single compact lossless WebP sprite atlas
- Generates JS data modules for client canvas rendering and ArvanCloud Edge Worker routes
"""

import base64
import io
import json
import os
import struct
import tempfile
import zipfile
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
PHOTO_DIR = os.path.join(ROOT, 'src', 'photo')
APK_PATH = os.environ.get('JETRUSH_ASSET_SOURCE_ARCHIVE', '')
GEN_DIR = os.path.join(ROOT, 'src', 'client', 'assets', 'generated')
CLIENT_ASSETS_DIR = os.path.join(ROOT, 'src', 'client', 'assets')
SERVER_ASSETS_FILE = os.path.join(ROOT, 'src', 'server', 'brandAssets.js')
SCRATCH_VERIFY = os.path.join(tempfile.gettempdir(), 'jetrush', 'atlas_verify.png')

os.makedirs(GEN_DIR, exist_ok=True)
os.makedirs(CLIENT_ASSETS_DIR, exist_ok=True)
os.makedirs(os.path.dirname(SCRATCH_VERIFY), exist_ok=True)


def decode_tex(data: bytes) -> Image.Image:
    if len(data) < 52 or data[:4] != b'TEX\x01':
        raise ValueError('Invalid TEX header')
    hdr = struct.unpack('<4sIIIIIIIIIIII', data[:52])
    fmt, w, h, dlen = hdr[6], hdr[7], hdr[8], hdr[12]
    raw = data[52:52 + dlen]
    bpp = dlen // (w * h) if (w * h) else 2
    if bpp == 2:
        words = struct.unpack(f'<{w * h}H', raw)
        rgba = bytearray(w * h * 4)
        for i, v in enumerate(words):
            j = i * 4
            rgba[j] = ((v >> 12) & 0xF) * 17
            rgba[j + 1] = ((v >> 8) & 0xF) * 17
            rgba[j + 2] = ((v >> 4) & 0xF) * 17
            rgba[j + 3] = (v & 0xF) * 17
        return Image.frombytes('RGBA', (w, h), bytes(rgba))
    if bpp == 4:
        return Image.frombytes('RGBA', (w, h), raw[:w * h * 4])
    raise ValueError(f'Unsupported TEX format bpp={bpp} fmt={hex(fmt)}')


def build_compact_ico(source_ico_path: str, max_dim: int = 48) -> bytes:
    """Slice crisp 16x16, 32x32, 48x48 PNG-compressed entries from official favicon.ico."""
    raw = open(source_ico_path, 'rb').read()
    reserved, typ, count = struct.unpack('<HHH', raw[:6])
    entries = []
    for i in range(count):
        w, h, cols, res, planes, bpp, sz, off = struct.unpack('<BBBBHHII', raw[6 + i * 16:22 + i * 16])
        real_w = w or 256
        if real_w <= max_dim:
            entries.append((w, h, cols, res, planes, bpp, raw[off:off + sz]))
    out = bytearray(struct.pack('<HHH', 0, 1, len(entries)))
    offset = 6 + 16 * len(entries)
    for w, h, cols, res, planes, bpp, payload in entries:
        out.extend(struct.pack('<BBBBHHII', w, h, cols, res, planes, bpp, len(payload), offset))
        offset += len(payload)
    for _, _, _, _, _, _, payload in entries:
        out.extend(payload)
    return bytes(out)


def encode_webp(img: Image.Image, quality: int = 86, lossless: bool = False) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format='WEBP', quality=quality, lossless=lossless, method=6)
    return buf.getvalue()


def encode_quant_png(img: Image.Image, colors: int = 256) -> bytes:
    buf = io.BytesIO()
    q = img.convert('RGBA').quantize(colors=colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
    q.save(buf, format='PNG', optimize=True)
    return buf.getvalue()


def process_brand_assets():
    print('=== 1. Optimizing Brand & Favicon Assets (src/photo/) ===')
    stats = {}

    # 1. Official Long Logo (2172x724, 3:1 RGBA -> 540x180 transparent WebP)
    logo_src = Image.open(os.path.join(PHOTO_DIR, 'logo - long.png')).convert('RGBA')
    logo_opt = logo_src.resize((540, 180), Image.Resampling.LANCZOS)
    logo_bytes = encode_webp(logo_opt, quality=90, lossless=False)
    open(os.path.join(GEN_DIR, 'logo-long.webp'), 'wb').write(logo_bytes)
    stats['logo_long'] = (os.path.getsize(os.path.join(PHOTO_DIR, 'logo - long.png')), len(logo_bytes), '540x180 WEBP RGBA')

    # 2. Official Hero Banner (1774x887, 2:1 -> 640x320 WebP for menu backdrop + OG preview)
    banner_src = Image.open(os.path.join(PHOTO_DIR, 'banner - high res.png')).convert('RGB')
    banner_opt = banner_src.resize((640, 320), Image.Resampling.LANCZOS)
    banner_bytes = encode_webp(banner_opt, quality=80, lossless=False)
    open(os.path.join(GEN_DIR, 'hero-banner.webp'), 'wb').write(banner_bytes)
    stats['hero_banner'] = (os.path.getsize(os.path.join(PHOTO_DIR, 'banner - high res.png')), len(banner_bytes), '640x320 WEBP RGB')

    # 3. Official App Icon (1254x1254 -> 192x192 PWA icon + 128x128 badge)
    icon_src = Image.open(os.path.join(PHOTO_DIR, 'icon.png')).convert('RGB')
    icon_192 = icon_src.resize((192, 192), Image.Resampling.LANCZOS)
    icon_192_bytes = encode_quant_png(icon_192, colors=256)
    open(os.path.join(GEN_DIR, 'icon-192.png'), 'wb').write(icon_192_bytes)
    stats['icon_192'] = (os.path.getsize(os.path.join(PHOTO_DIR, 'icon.png')), len(icon_192_bytes), '192x192 PNG-8')

    # 4. Apple Touch Icon (180x180 -> quantized crisp PNG)
    apple_src = Image.open(os.path.join(PHOTO_DIR, 'apple-touch-icon.png')).convert('RGB')
    apple_bytes = encode_quant_png(apple_src, colors=256)
    open(os.path.join(GEN_DIR, 'apple-touch-icon.png'), 'wb').write(apple_bytes)
    stats['apple_touch_icon'] = (os.path.getsize(os.path.join(PHOTO_DIR, 'apple-touch-icon.png')), len(apple_bytes), '180x180 PNG-8')

    # 5. Exact official 16x16 & 32x32 favicons + compact multi-res ICO (16/32/48)
    fav16_bytes = open(os.path.join(PHOTO_DIR, 'favicon-16x16.png'), 'rb').read()
    fav32_bytes = open(os.path.join(PHOTO_DIR, 'favicon-32x32.png'), 'rb').read()
    fav_ico_bytes = build_compact_ico(os.path.join(PHOTO_DIR, 'favicon.ico'), max_dim=48)
    open(os.path.join(GEN_DIR, 'favicon-16x16.png'), 'wb').write(fav16_bytes)
    open(os.path.join(GEN_DIR, 'favicon-32x32.png'), 'wb').write(fav32_bytes)
    open(os.path.join(GEN_DIR, 'favicon.ico'), 'wb').write(fav_ico_bytes)
    stats['favicon_16'] = (len(fav16_bytes), len(fav16_bytes), '16x16 PNG RGBA')
    stats['favicon_32'] = (len(fav32_bytes), len(fav32_bytes), '32x32 PNG RGBA')
    stats['favicon_ico'] = (os.path.getsize(os.path.join(PHOTO_DIR, 'favicon.ico')), len(fav_ico_bytes), '16/32/48 multi-ICO')

    for k, (orig, opt, desc) in stats.items():
        pct = (1.0 - opt / orig) * 100.0 if orig else 0.0
        print(f'  {k:18s}: {orig:9,d}B -> {opt:7,d}B ({pct:5.1f}% saved) [{desc}]')

    return {
        'logo_long_webp': logo_bytes,
        'hero_banner_webp': banner_bytes,
        'icon_192_png': icon_192_bytes,
        'apple_touch_icon_png': apple_bytes,
        'favicon_16_png': fav16_bytes,
        'favicon_32_png': fav32_bytes,
        'favicon_ico': fav_ico_bytes,
    }


def build_gameplay_sprite_atlas():
    print('\n=== 2. Extracting & Packing Curated Gameplay Sprite Atlas ===')
    with zipfile.ZipFile(APK_PATH) as apk:
        z = zipfile.ZipFile(io.BytesIO(apk.read('assets/assets.zip')))

    barry_body = decode_tex(z.read('textures/Characters/Barry/defaultBody.tex'))       # 128x256 (4x8 of 32x32)
    barry_head = decode_tex(z.read('textures/Characters/Barry/defaultHead.tex'))       # 128x256 (4x8 of 32x32)
    jetpack_mg = decode_tex(z.read('textures/Characters/Jetpacks/jetpackDefault.tex')) # 128x176 (4x4 of 32x44)
    jet_flame = decode_tex(z.read('textures/Effects/Jetpack/standardFlame.tex'))       # 128x128 (4x2 of 32x64)
    workers = decode_tex(z.read('textures/Characters/workers0.tex'))                   # 2048x2048
    front = decode_tex(z.read('textures/Effects/frontEffects0.tex'))                   # 2048x1024
    behind = decode_tex(z.read('textures/Effects/behindEffects0.tex'))                 # 2048x1024
    player_fx = decode_tex(z.read('textures/player0.tex'))                             # 1024x2048
    zap_gold = decode_tex(z.read('textures/Entities/zapEffects.tex'))                  # 512x236
    zap_rot = decode_tex(z.read('textures/Entities/zapEffectsRotating.tex'))           # 512x236
    rubble1 = decode_tex(z.read('Particles/brickRubble1.tex'))
    rubble2 = decode_tex(z.read('Particles/brickRubble2.tex'))
    rubble3 = decode_tex(z.read('Particles/brickRubble3.tex'))
    bullet_tex = decode_tex(z.read('textures/effect_smgbullet.tex'))                   # 32x8

    # Clean coin_gold crop (behindEffects0 x=0..128, y=1002..1022 -> 8 frames of 16x20, strip any stray purple swoosh pixels at top edge)
    coin_gold_raw = behind.crop((0, 1002, 128, 1022)).copy()
    cg_px = coin_gold_raw.load()
    for cy in range(coin_gold_raw.size[1]):
        for cx in range(coin_gold_raw.size[0]):
            r, g, b, a = cg_px[cx, cy]
            if a > 0 and b > r and g < 90:
                cg_px[cx, cy] = (0, 0, 0, 0)

    # Curated region crops with pixel-exact coordinates verified via coordinate rulers
    regions = {
        # Characters (32x32 cell grids, standalone unpacked sheets)
        'barry_body': (barry_body, 4, 8, 32, 32),
        'barry_head': (barry_head, 4, 8, 32, 32),
        'jetpack_mg': (jetpack_mg, 4, 4, 32, 44),
        'jet_flame': (jet_flame, 4, 2, 32, 64),

        # Scientists (exact TextureAtlasTool UV pixel rects from workers.atlas: 1px border inset on 130x258 padded cells)
        'sci_body1': (workers.crop((649, 515, 777, 771)), 4, 8, 32, 32),
        'sci_head1': (workers.crop((779, 515, 907, 771)), 4, 8, 32, 32),
        'sci_head2': (workers.crop((909, 515, 1037, 771)), 4, 8, 32, 32),
        'sci_body2': (workers.crop((1169, 515, 1297, 771)), 4, 8, 32, 32),

        # Zapper electrode orbs (4 glowing yellow/gold + 4 metallic idle = 8 frames of 32x32)
        'zapper_orbs': (front.crop((512, 960, 1024, 1024)).resize((256, 32), Image.Resampling.LANCZOS), 8, 1, 32, 32),
        # Zapper beam arc textures (crisp 256x118 strips)
        'zapper_beam_gold': (zap_gold.resize((256, 118), Image.Resampling.LANCZOS), 1, 1, 256, 118),
        'zapper_beam_rot': (zap_rot.resize((256, 118), Image.Resampling.LANCZOS), 1, 1, 256, 118),

        # Laser emitters (3 rows x 4 frames of 32x32 = 128x96)
        'laser_emitters': (front.crop((512, 512, 768, 704)).resize((128, 96), Image.Resampling.LANCZOS), 4, 3, 32, 32),
        # Laser firing blast flare (4 frames of 48x48 = 192x48)
        'laser_blast': (front.crop((0, 0, 512, 128)).resize((192, 48), Image.Resampling.LANCZOS), 4, 1, 48, 48),

        # Missile rocket (pixel-exact 4 frames of 32x32 at x=1420..1548, y=964..996)
        'missile_rocket': (front.crop((1420, 964, 1548, 996)), 4, 1, 32, 32),
        # Missile warning badges (Row 0 red tracking !, Row 1 yellow locked ! -> 4x2 of 32x32 = 128x64)
        'missile_warn': (front.crop((1024, 512, 1280, 640)).resize((128, 64), Image.Resampling.LANCZOS), 4, 2, 32, 32),

        # Explosion fireball (4x4 of 48x48 = 192x192)
        'explosion_fire': (front.crop((1024, 128, 1280, 384)).resize((192, 192), Image.Resampling.LANCZOS), 4, 4, 48, 48),
        # Shockwave ring (pixel-exact 4 frames at x=1296..1552, y=528..592 -> 4x1 of 48x48 = 192x48)
        'shockwave': (front.crop((1296, 528, 1552, 592)).resize((192, 48), Image.Resampling.LANCZOS), 4, 1, 48, 48),

        # Collectibles:
        # 8-frame 3D spinning gold coin (clean 16x20 x 8 = 128x20)
        'coin_gold': (coin_gold_raw, 8, 1, 16, 20),
        # Volt Cell electrified battery (4 frames of 32x32 = 128x32)
        'coin_volt': (behind.crop((512, 704, 768, 768)).resize((128, 32), Image.Resampling.LANCZOS), 4, 1, 32, 32),
        # Arvan Chip gold medal/token (pixel-exact 4 frames of 32x32 at x=1032..1160, y=132..164)
        'coin_chip': (behind.crop((1032, 132, 1160, 164)), 4, 1, 32, 32),
        # Edge Crest spinning cyan diamond (8 frames of 32x32 at x=0..256, y=768..800)
        'coin_crest': (behind.crop((0, 768, 256, 800)), 8, 1, 32, 32),

        # Pickup sparkles (gold 4 frames of 32x32 & cyan 4 frames of 32x32)
        'sparkle_gold': (behind.crop((1152, 64, 1280, 96)), 4, 1, 32, 32),
        'sparkle_cyan': (behind.crop((512, 896, 768, 960)).resize((128, 32), Image.Resampling.LANCZOS), 4, 1, 32, 32),

        # Bullet floor impact sparks + bullet sprite + brick rubble
        'bullet_hit_sparks': (player_fx.crop((640, 128, 896, 192)).resize((128, 32), Image.Resampling.LANCZOS), 4, 1, 32, 32),
        'smg_bullet': (bullet_tex, 1, 1, 32, 8),
        'rubble1': (rubble1, 1, 1, rubble1.size[0], rubble1.size[1]),
        'rubble2': (rubble2, 1, 1, rubble2.size[0], rubble2.size[1]),
        'rubble3': (rubble3, 1, 1, rubble3.size[0], rubble3.size[1]),
    }

    # Shelf-pack cleanly into a fixed 512px-wide RGBA atlas with 2px gutter to prevent bleed
    ATLAS_W = 512
    items = sorted(regions.items(), key=lambda kv: (-kv[1][0].size[1], -kv[1][0].size[0]))
    placements = {}
    cur_x, cur_y, row_h = 0, 0, 0
    PAD = 2

    for name, (img, cols, rows, fw, fh) in items:
        w, h = img.size
        if cur_x + w > ATLAS_W:
            cur_x = 0
            cur_y += row_h + PAD
            row_h = 0
        placements[name] = {
            'x': cur_x, 'y': cur_y, 'w': w, 'h': h,
            'cols': cols, 'rows': rows, 'fw': fw, 'fh': fh
        }
        cur_x += w + PAD
        row_h = max(row_h, h)

    ATLAS_H = cur_y + row_h + PAD
    # Round up to multiple of 16
    ATLAS_H = ((ATLAS_H + 15) // 16) * 16
    atlas = Image.new('RGBA', (ATLAS_W, ATLAS_H), (0, 0, 0, 0))
    for name, (img, _, _, _, _) in regions.items():
        p = placements[name]
        atlas.paste(img, (p['x'], p['y']))

    # Save lossless WebP for razor-sharp pixel art AND compare quality=94 WebP
    webp_lossless = encode_webp(atlas, quality=100, lossless=True)
    webp_highq = encode_webp(atlas, quality=94, lossless=False)
    print(f'  Packed atlas size: {ATLAS_W}x{ATLAS_H}')
    print(f'  Lossless WebP: {len(webp_lossless):,d} bytes | High-Q(94) WebP: {len(webp_highq):,d} bytes')

    # Prefer lossless WebP whenever smaller or within 10% (pixel-perfect alpha & razor-sharp sprite edges!)
    chosen_bytes = webp_lossless if len(webp_lossless) <= int(len(webp_highq) * 1.10) else webp_highq
    chosen_mode = 'lossless' if chosen_bytes is webp_lossless else 'quality=94'
    print(f'  Selected atlas encoding: {chosen_mode} ({len(chosen_bytes):,d} bytes)')

    open(os.path.join(GEN_DIR, 'sprites-atlas.webp'), 'wb').write(chosen_bytes)

    # Save visual verification contact sheet on dark lab background
    verify = Image.new('RGBA', (ATLAS_W, ATLAS_H), (16, 22, 34, 255))
    verify.alpha_composite(atlas)
    draw = ImageDraw.Draw(verify)
    for name, p in placements.items():
        draw.rectangle([p['x'], p['y'], p['x'] + p['w'] - 1, p['y'] + p['h'] - 1], outline=(0, 229, 255, 160), width=1)
        draw.text((p['x'] + 2, p['y'] + 2), name, fill=(255, 220, 80, 230))
    verify.save(SCRATCH_VERIFY)
    print(f'  Saved atlas verification sheet: {SCRATCH_VERIFY}')

    return chosen_bytes, placements, (ATLAS_W, ATLAS_H)


def write_js_modules(brand, atlas_bytes, placements, atlas_dims):
    print('\n=== 3. Writing JS Asset Modules ===')

    def b64(b: bytes) -> str:
        return base64.b64encode(b).decode('ascii')

    # 1. Client visual sprite + brand data module (loaded in bundle.js & dist/index.html)
    client_mod = f"""// Auto-generated by scripts/build-visual-assets.py — Jet Rush v1.6.0 Visual Assets
// Preserves all original src/photo/ and reference files untouched.
export const VISUAL_ATLAS_META = {{
    width: {atlas_dims[0]},
    height: {atlas_dims[1]},
    regions: {json.dumps(placements, indent=4)}
}};

export const VISUAL_ASSET_DATA = {{
    spritesAtlas: 'data:image/webp;base64,{b64(atlas_bytes)}',
    logoLong: 'data:image/webp;base64,{b64(brand["logo_long_webp"])}',
    heroBanner: 'data:image/webp;base64,{b64(brand["hero_banner_webp"])}',
    favicon32: 'data:image/png;base64,{b64(brand["favicon_32_png"])}'
}};
"""
    client_path = os.path.join(CLIENT_ASSETS_DIR, 'VisualAssetData.js')
    open(client_path, 'w', encoding='utf-8').write(client_mod)
    print(f'  Wrote {client_path} ({os.path.getsize(client_path):,d} bytes)')

    # 2. Server Edge Worker favicon / icon / OG preview binary routes module
    # Note: hero_banner_webp is reused for /og-image.webp; favicons & PWA icons served directly with long Cache-Control!
    server_mod = f"""// Auto-generated by scripts/build-visual-assets.py — Edge Worker Favicon & Brand Routes
export const EDGE_BRAND_ASSETS = {{
    '/favicon.ico': {{
        contentType: 'image/x-icon',
        base64: '{b64(brand["favicon_ico"])}'
    }},
    '/favicon-16x16.png': {{
        contentType: 'image/png',
        base64: '{b64(brand["favicon_16_png"])}'
    }},
    '/favicon-32x32.png': {{
        contentType: 'image/png',
        base64: '{b64(brand["favicon_32_png"])}'
    }},
    '/apple-touch-icon.png': {{
        contentType: 'image/png',
        base64: '{b64(brand["apple_touch_icon_png"])}'
    }},
    '/icon-192.png': {{
        contentType: 'image/png',
        base64: '{b64(brand["icon_192_png"])}'
    }},
    '/og-image.webp': {{
        contentType: 'image/webp',
        base64: '{b64(brand["hero_banner_webp"])}'
    }}
}};

export const WEB_MANIFEST_JSON = JSON.stringify({{
    name: 'Jet Rush — Arvan Edge Edition',
    short_name: 'Jet Rush',
    description: 'High-performance stylized 2D sci-fi jetpack arcade action running on ArvanCloud Edge Computing.',
    start_url: '/',
    display: 'standalone',
    orientation: 'landscape',
    background_color: '#0a0d14',
    theme_color: '#10141c',
    icons: [
        {{ src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }},
        {{ src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png', purpose: 'any' }},
        {{ src: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' }}
    ]
}}, null, 2);
"""
    open(SERVER_ASSETS_FILE, 'w', encoding='utf-8').write(server_mod)
    print(f'  Wrote {SERVER_ASSETS_FILE} ({os.path.getsize(SERVER_ASSETS_FILE):,d} bytes)')


if __name__ == '__main__':
    brand = process_brand_assets()
    atlas_bytes, placements, atlas_dims = build_gameplay_sprite_atlas()
    write_js_modules(brand, atlas_bytes, placements, atlas_dims)
    print('\n[OK] All Jet Rush v1.6.0 visual assets generated cleanly.')
