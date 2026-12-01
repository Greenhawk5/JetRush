#!/usr/bin/env python3
"""
Jet Rush v2.0.0 REBORN — 100% Original Visual Asset & Brand Pipeline
- ZERO reads from any legacy APK or extracted copyrighted reference assets.
- Synthesizes genuinely original futuristic industrial sci-fi sprites for all 28
  canonical SpriteManager atlas regions with exact hitbox/nozzle alignment, pure
  RGBA transparency, consistent upper-left lighting, and crisp outlines.
- Preserves official original brand assets from src/photo/.
"""

import base64
import io
import json
import math
import os
import struct
import tempfile
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
PHOTO_DIR = os.path.join(ROOT, 'src', 'photo')
GEN_DIR = os.path.join(ROOT, 'src', 'client', 'assets', 'generated')
CLIENT_ASSETS_DIR = os.path.join(ROOT, 'src', 'client', 'assets')
SERVER_ASSETS_FILE = os.path.join(ROOT, 'src', 'server', 'brandAssets.js')
SCRATCH_VERIFY = os.path.join(tempfile.gettempdir(), 'jetrush', 'atlas_v200_verify.png')

os.makedirs(GEN_DIR, exist_ok=True)
os.makedirs(CLIENT_ASSETS_DIR, exist_ok=True)
os.makedirs(os.path.dirname(SCRATCH_VERIFY), exist_ok=True)

INK = (10, 15, 26, 255)
NAVY_DARK = (20, 31, 52, 255)
NAVY_MID = (36, 56, 88, 255)
NAVY_LIGHT = (64, 96, 138, 255)
STEEL_DARK = (38, 48, 64, 255)
STEEL_MID = (76, 94, 118, 255)
STEEL_LIGHT = (138, 162, 190, 255)
WHITE_ARMOR = (224, 236, 248, 255)
WHITE_SHADE = (165, 184, 206, 255)
CYAN_BRIGHT = (0, 232, 255, 255)
CYAN_CORE = (180, 252, 255, 255)
CYAN_DARK = (0, 128, 168, 255)
AMBER_BRIGHT = (255, 206, 54, 255)
AMBER_MID = (232, 154, 24, 255)
AMBER_DARK = (158, 92, 14, 255)
CRIMSON = (242, 48, 72, 255)
CRIMSON_DARK = (145, 20, 38, 255)
GOLD_LIGHT = (255, 244, 170, 255)
GOLD_MID = (255, 204, 34, 255)
GOLD_DARK = (176, 118, 12, 255)
MINT = (0, 255, 198, 255)


def build_compact_ico(source_ico_path: str, max_dim: int = 48) -> bytes:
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
    print('=== 1. Optimizing Official Original Brand & Favicon Assets (src/photo/) ===')
    logo_src = Image.open(os.path.join(PHOTO_DIR, 'logo - long.png')).convert('RGBA')
    logo_bytes = encode_webp(logo_src.resize((540, 180), Image.Resampling.LANCZOS), quality=90, lossless=False)
    open(os.path.join(GEN_DIR, 'logo-long.webp'), 'wb').write(logo_bytes)

    banner_src = Image.open(os.path.join(PHOTO_DIR, 'banner - high res.png')).convert('RGB')
    banner_bytes = encode_webp(banner_src.resize((640, 320), Image.Resampling.LANCZOS), quality=80, lossless=False)
    open(os.path.join(GEN_DIR, 'hero-banner.webp'), 'wb').write(banner_bytes)

    icon_src = Image.open(os.path.join(PHOTO_DIR, 'icon.png')).convert('RGB')
    icon_192_bytes = encode_quant_png(icon_src.resize((192, 192), Image.Resampling.LANCZOS), colors=256)
    open(os.path.join(GEN_DIR, 'icon-192.png'), 'wb').write(icon_192_bytes)

    apple_src = Image.open(os.path.join(PHOTO_DIR, 'apple-touch-icon.png')).convert('RGB')
    apple_bytes = encode_quant_png(apple_src, colors=256)
    open(os.path.join(GEN_DIR, 'apple-touch-icon.png'), 'wb').write(apple_bytes)

    fav16_bytes = open(os.path.join(PHOTO_DIR, 'favicon-16x16.png'), 'rb').read()
    fav32_bytes = open(os.path.join(PHOTO_DIR, 'favicon-32x32.png'), 'rb').read()
    fav_ico_bytes = build_compact_ico(os.path.join(PHOTO_DIR, 'favicon.ico'), max_dim=48)
    open(os.path.join(GEN_DIR, 'favicon-16x16.png'), 'wb').write(fav16_bytes)
    open(os.path.join(GEN_DIR, 'favicon-32x32.png'), 'wb').write(fav32_bytes)
    open(os.path.join(GEN_DIR, 'favicon.ico'), 'wb').write(fav_ico_bytes)

    return {
        'logo_long_webp': logo_bytes,
        'hero_banner_webp': banner_bytes,
        'icon_192_png': icon_192_bytes,
        'apple_touch_icon_png': apple_bytes,
        'favicon_16_png': fav16_bytes,
        'favicon_32_png': fav32_bytes,
        'favicon_ico': fav_ico_bytes,
    }


def make_sheet(cols, rows, fw, fh, draw_cell_fn, ss=2):
    """Supersampled (2x) crisp renderer for clean silhouettes and bold outlines."""
    sheet = Image.new('RGBA', (cols * fw, rows * fh), (0, 0, 0, 0))
    for r in range(rows):
        for c in range(cols):
            cell_hi = Image.new('RGBA', (fw * ss, fh * ss), (0, 0, 0, 0))
            d = ImageDraw.Draw(cell_hi)
            draw_cell_fn(d, c, r, fw * ss, fh * ss, ss)
            cell = cell_hi.resize((fw, fh), Image.Resampling.LANCZOS) if ss > 1 else cell_hi
            # Harden very low alpha fringes to keep crisp sprite edges
            px = cell.load()
            for y in range(fh):
                for x in range(fw):
                    cr, cg, cb, ca = px[x, y]
                    if ca < 24:
                        px[x, y] = (0, 0, 0, 0)
            sheet.paste(cell, (c * fw, r * fh))
    return sheet


def _capsule(d, x1, y1, x2, y2, r, fill, outline=INK, ow=2):
    dx, dy = x2 - x1, y2 - y1
    length = math.hypot(dx, dy)
    if length < 0.1:
        d.ellipse([x1 - r, y1 - r, x1 + r, y1 + r], fill=fill, outline=outline, width=ow)
        return
    nx, ny = -dy / length * r, dx / length * r
    poly = [(x1 + nx, y1 + ny), (x2 + nx, y2 + ny), (x2 - nx, y2 - ny), (x1 - nx, y1 - ny)]
    d.ellipse([x1 - r, y1 - r, x1 + r, y1 + r], fill=outline)
    d.ellipse([x2 - r, y2 - r, x2 + r, y2 + r], fill=outline)
    d.polygon([(x1 + nx * 1.15, y1 + ny * 1.15), (x2 + nx * 1.15, y2 + ny * 1.15),
               (x2 - nx * 1.15, y2 - ny * 1.15), (x1 - nx * 1.15, y1 - ny * 1.15)], fill=outline)
    ir = max(1, r - ow)
    inx, iny = -dy / length * ir, dx / length * ir
    d.ellipse([x1 - ir, y1 - ir, x1 + ir, y1 + ir], fill=fill)
    d.ellipse([x2 - ir, y2 - ir, x2 + ir, y2 + ir], fill=fill)
    d.polygon([(x1 + inx, y1 + iny), (x2 + inx, y2 + iny), (x2 - inx, y2 - iny), (x1 - inx, y1 - iny)], fill=fill)


# --- 1. ORIGINAL PROTAGONIST: VANGUARD MK-IV PILOT (barry_body & barry_head) ---
def draw_protagonist_body(d, col, row, W, H, ss):
    cx, cy = W * 0.48, H * 0.44
    phase = (col / 4.0) * math.tau
    is_shock = (row == 4)
    is_scorch = (row == 5)
    is_tumble = (row == 6)
    is_rest = (row == 7)

    suit_main = (26, 40, 66, 255) if not is_scorch else (36, 32, 34, 255)
    suit_hi = (58, 86, 126, 255) if not is_scorch else (62, 54, 52, 255)
    armor = (196, 212, 232, 255) if not is_scorch else (84, 78, 76, 255)
    belt = AMBER_BRIGHT if not is_scorch else (110, 74, 34, 255)
    core = CYAN_BRIGHT if not is_scorch else (255, 118, 42, 255)

    if is_shock:
        # High-energy electric X-ray silhouette frame
        flash = col % 2 == 0
        suit_main = (14, 36, 62, 255) if flash else (225, 250, 255, 255)
        suit_hi = CYAN_BRIGHT
        armor = (210, 252, 255, 255) if flash else (20, 48, 80, 255)
        core = (255, 240, 90, 255)

    # Leg kinematics per pose row
    if row == 0:  # RUNNING
        l_ang = math.sin(phase) * 0.72
        r_ang = -l_ang
        torso_lean = 2.0
    elif row == 1:  # THRUSTING (braced aerial knees)
        l_ang = -0.35 + math.sin(phase) * 0.12
        r_ang = 0.28 - math.sin(phase) * 0.12
        torso_lean = 3.0
    elif row == 2:  # FALLING (swept back)
        l_ang = -0.50 + math.sin(phase) * 0.10
        r_ang = -0.15 - math.sin(phase) * 0.10
        torso_lean = -1.5
    elif row == 3:  # LANDING CROUCH
        l_ang = 0.42
        r_ang = -0.32
        torso_lean = 4.0
        cy += 4
    elif is_rest:
        l_ang, r_ang, torso_lean = 0.08, -0.08, 0.0
    else:  # SHOCK / SCORCH / TUMBLE
        l_ang = math.sin(phase) * 0.55
        r_ang = math.cos(phase) * 0.55
        torso_lean = math.sin(phase) * 2.5

    hip_y = cy + 9
    leg_len = 16
    # Back leg
    bx = cx - 2 + math.sin(r_ang) * leg_len
    by = hip_y + math.cos(r_ang) * leg_len
    _capsule(d, cx - 2, hip_y, bx, by, 5.2, NAVY_DARK, INK, 2)
    # Armored boot (back)
    d.rounded_rectangle([bx - 5, by - 4, bx + 8, by + 5], radius=3, fill=STEEL_DARK, outline=INK, width=2)
    d.rectangle([bx - 2, by + 2, bx + 6, by + 4], fill=AMBER_MID)

    # Back arm
    arm_swing = -math.sin(phase) * 7 if row == 0 else (3 if row == 1 else -4)
    _capsule(d, cx + 2, cy - 5, cx + 10 + arm_swing * 0.4, cy + 5 + arm_swing * 0.5, 4.4, NAVY_DARK, INK, 2)

    # Torso armored exosuit
    tx = cx + torso_lean
    d.rounded_rectangle([tx - 11, cy - 12, tx + 11, cy + 12], radius=6, fill=suit_main, outline=INK, width=2)
    # Chest ceramic plate + top-left bevel
    d.rounded_rectangle([tx - 8, cy - 10, tx + 9, cy + 4], radius=4, fill=suit_hi, outline=INK, width=2)
    d.polygon([(tx - 4, cy - 8), (tx + 8, cy - 8), (tx + 9, cy + 1), (tx - 2, cy + 1)], fill=armor)
    # Glowing cyan Arvan flight core on chest
    d.ellipse([tx + 1, cy - 6, tx + 7, cy], fill=core, outline=INK, width=1)
    d.point((tx + 3, cy - 4), fill=(255, 255, 255, 255))
    # Utility belt + amber buckle
    d.rectangle([tx - 10, cy + 5, tx + 10, cy + 10], fill=STEEL_DARK, outline=INK, width=2)
    d.rectangle([tx + 1, cy + 5, tx + 8, cy + 10], fill=belt, outline=INK, width=1)

    # Front leg + knee guard + magnetic thruster boot
    fx = cx + 2 + math.sin(l_ang) * leg_len
    fy = hip_y + math.cos(l_ang) * leg_len
    _capsule(d, cx + 2, hip_y, fx, fy, 5.5, suit_main, INK, 2)
    # Knee pad
    kx, ky = (cx + 2 + fx) * 0.5, (hip_y + fy) * 0.5
    d.ellipse([kx - 3, ky - 3, kx + 4, ky + 3], fill=armor, outline=INK, width=1)
    # Front boot
    d.rounded_rectangle([fx - 5, fy - 4, fx + 9, fy + 5], radius=3, fill=STEEL_MID, outline=INK, width=2)
    d.rectangle([fx - 3, fy + 2, fx + 7, fy + 4], fill=AMBER_BRIGHT)

    # Front shoulder pauldron + gauntlet arm
    d.ellipse([tx - 9, cy - 11, tx + 2, cy - 1], fill=armor, outline=INK, width=2)
    d.arc([tx - 8, cy - 10, tx + 1, cy - 2], 190, 320, fill=CYAN_BRIGHT, width=2)
    hx = tx - 2 - arm_swing * 0.65
    hy = cy + 6 - abs(arm_swing) * 0.25
    _capsule(d, tx - 3, cy - 4, hx, hy, 4.6, suit_hi, INK, 2)
    d.ellipse([hx - 4, hy - 4, hx + 5, hy + 4], fill=AMBER_BRIGHT, outline=INK, width=2)

    if is_shock:
        # Crackling cyan electric ribs
        d.line([(tx - 5, cy - 4), (tx + 5, cy - 4)], fill=CYAN_CORE, width=2)
        d.line([(tx - 4, cy + 1), (tx + 5, cy + 1)], fill=CYAN_CORE, width=2)


def draw_protagonist_head(d, col, row, W, H, ss):
    cx, cy = W * 0.50, H * 0.54
    bob = math.sin(col * math.pi * 0.5) * 1.4
    cy += bob
    is_shock = (row == 4)
    is_scorch = (row == 5)

    shell_main = WHITE_ARMOR if not is_scorch else (92, 86, 84, 255)
    shell_shade = WHITE_SHADE if not is_scorch else (56, 52, 52, 255)
    visor_bg = (8, 28, 48, 255)
    visor_glow = CYAN_BRIGHT if not is_scorch else (255, 130, 40, 255)
    crest = AMBER_BRIGHT if not is_scorch else (130, 82, 34, 255)

    if is_shock:
        flash = col % 2 == 0
        shell_main = (18, 42, 72, 255) if flash else (215, 250, 255, 255)
        visor_glow = (255, 244, 96, 255)

    # Neck collar seal
    d.rounded_rectangle([cx - 8, cy + 10, cx + 8, cy + 18], radius=3, fill=STEEL_DARK, outline=INK, width=2)
    # Main aerodynamic aviation helmet dome
    d.ellipse([cx - 17, cy - 17, cx + 18, cy + 15], fill=shell_shade, outline=INK, width=2)
    # Upper-left sunlit highlight dome
    d.chord([cx - 15, cy - 15, cx + 15, cy + 11], 165, 345, fill=shell_main)
    # Top aero ridge fin / crest
    d.polygon([(cx - 12, cy - 14), (cx + 2, cy - 20), (cx + 12, cy - 14), (cx + 4, cy - 10), (cx - 10, cy - 10)],
              fill=crest, outline=INK)
    d.line([(cx - 12, cy - 14), (cx + 2, cy - 20), (cx + 12, cy - 14)], fill=INK, width=2)

    # Chin guard
    d.polygon([(cx - 6, cy + 6), (cx + 16, cy + 5), (cx + 13, cy + 14), (cx - 4, cy + 14)],
              fill=NAVY_MID, outline=INK)
    d.line([(cx - 6, cy + 6), (cx + 16, cy + 5), (cx + 13, cy + 14), (cx - 4, cy + 14), (cx - 6, cy + 6)], fill=INK, width=2)

    # Panoramic illuminated cyber-visor facing right
    d.rounded_rectangle([cx - 1, cy - 9, cx + 18, cy + 6], radius=6, fill=visor_bg, outline=INK, width=2)
    # Visor neon scan band
    d.rounded_rectangle([cx + 2, cy - 6, cx + 16, cy + 3], radius=4, fill=CYAN_DARK)
    d.polygon([(cx + 3, cy - 5), (cx + 15, cy - 5), (cx + 14, cy), (cx + 2, cy - 1)], fill=visor_glow)
    # Specular glint on visor
    d.line([(cx + 5, cy - 4), (cx + 12, cy - 4)], fill=CYAN_CORE, width=2)

    # Side ear comm-pod + antenna stub
    d.ellipse([cx - 10, cy - 4, cx + 1, cy + 7], fill=STEEL_MID, outline=INK, width=2)
    d.ellipse([cx - 7, cy - 1, cx - 2, cy + 4], fill=CYAN_BRIGHT)
    d.line([(cx - 7, cy - 4), (cx - 13, cy - 13)], fill=STEEL_LIGHT, width=2)
    d.ellipse([cx - 15, cy - 15, cx - 11, cy - 11], fill=CYAN_BRIGHT, outline=INK, width=1)

    if is_shock:
        # Electric arc jagged lightning across helmet
        d.line([(cx - 14, cy - 10), (cx - 6, cy - 4), (cx - 10, cy + 2), (cx + 2, cy + 8)], fill=CYAN_CORE, width=2)
    elif row == 6 or row == 7:
        # Cracked visor glint for knocked-out pose
        d.line([(cx + 6, cy - 5), (cx + 11, cy + 3)], fill=(255, 255, 255, 210), width=2)


# --- 2. ORIGINAL MK-IV INDUSTRIAL ASSAULT JETPACK (jetpack_mg: 4x4 of 32x44) ---
def draw_original_jetpack(d, col, row, W, H, ss):
    # Exact canonical nozzle texels from Player.JETPACK_GEOMETRY:
    # Row 0: (14.8, 33.0), Row 1/2: (16.5, 35.5), Row 3: (15.0, 33.0)
    nz_map = [(14.8, 33.0), (16.5, 35.5), (16.5, 35.5), (15.0, 33.0)]
    nu, nv = nz_map[row]
    nx, ny = nu * ss, nv * ss
    firing = (row == 1)
    recoil = (col % 2) * ss * 0.9 if firing else 0

    # Twin angled propulsion housing positioned cleanly behind pilot back
    body_x1 = nx - 10 * ss
    body_x2 = nx + 8 * ss
    body_y1 = ny - 26 * ss - recoil
    body_y2 = ny - 9 * ss - recoil

    # Top intake turbine cap
    d.rounded_rectangle([body_x1 + 2 * ss, body_y1 - 3 * ss, body_x2 - 2 * ss, body_y1 + 4 * ss],
                        radius=4, fill=STEEL_LIGHT, outline=INK, width=2)
    # Main armored thruster canister
    d.rounded_rectangle([body_x1, body_y1, body_x2, body_y2], radius=6, fill=STEEL_MID, outline=INK, width=2)
    # Brushed titanium highlight strip
    d.rectangle([body_x1 + 3, body_y1 + 4, body_x1 + 9, body_y2 - 4], fill=STEEL_LIGHT)
    # Dark side armor plate
    d.rectangle([body_x2 - 9, body_y1 + 4, body_x2 - 3, body_y2 - 4], fill=STEEL_DARK)
    # Signature hazard-amber industrial stripe across thruster tank
    stripe_y = (body_y1 + body_y2) * 0.5 - 3 * ss
    d.rectangle([body_x1 + 2, stripe_y, body_x2 - 2, stripe_y + 6 * ss], fill=AMBER_BRIGHT, outline=INK, width=2)
    # Diagonal black caution bars on amber band
    for sx in range(int(body_x1 + 4), int(body_x2 - 4), 10):
        d.line([(sx, stripe_y + 1), (sx + 4, stripe_y + 6 * ss - 1)], fill=INK, width=2)
    # Cyan pressure core gauge
    d.ellipse([nx - 4 * ss, body_y1 + 3 * ss, nx + 2 * ss, body_y1 + 9 * ss], fill=NAVY_DARK, outline=INK, width=2)
    d.ellipse([nx - 2.5 * ss, body_y1 + 4.5 * ss, nx + 0.5 * ss, body_y1 + 7.5 * ss], fill=CYAN_BRIGHT)

    # Harness straps extending right toward protagonist back
    d.rectangle([body_x2 - 2, body_y1 + 4 * ss, body_x2 + 5 * ss, body_y1 + 7 * ss], fill=NAVY_DARK, outline=INK, width=1)
    d.rectangle([body_x2 - 2, body_y2 - 7 * ss, body_x2 + 5 * ss, body_y2 - 4 * ss], fill=NAVY_DARK, outline=INK, width=1)

    # Coaxial downward rotary barrel assembly terminating EXACTLY at (nx, ny)
    bx1, bx2 = nx - 5.2 * ss, nx + 5.2 * ss
    by1, by2 = body_y2 - 1 * ss, ny
    d.rounded_rectangle([bx1, by1, bx2, by2], radius=3, fill=STEEL_DARK, outline=INK, width=2)
    # Spinning rotary barrels (animated across col 0..3)
    barrel_shift = ((col % 4) - 1.5) * 1.4 * ss
    for offset in (-2.6 * ss, 0, 2.6 * ss):
        lx = max(bx1 + 3, min(bx2 - 3, nx + offset + barrel_shift * 0.25))
        d.line([(lx, by1 + 2), (lx, by2 - 3)], fill=STEEL_LIGHT, width=2)
    # Barrel clamp collar + glowing muzzle lip right at (nx, ny)
    d.rectangle([bx1 - 1, by2 - 5 * ss, bx2 + 1, by2 - 2.5 * ss], fill=AMBER_MID, outline=INK, width=2)
    lip_col = GOLD_LIGHT if firing else STEEL_MID
    d.rounded_rectangle([bx1 - 1, by2 - 2.5 * ss, bx2 + 1, by2 + 1], radius=2, fill=lip_col, outline=INK, width=2)
    if firing:
        d.ellipse([nx - 3 * ss, by2 - 1.5 * ss, nx + 3 * ss, by2 + 2.5 * ss], fill=(255, 250, 200, 255))


# --- 3. ORIGINAL THRUSTER PLUME (jet_flame: 4x2 of 32x64, apex at u=14.5, v=2.0) ---
def draw_jet_flame(d, col, row, W, H, ss):
    ax, ay = 14.5 * ss, 2.0 * ss
    flicker = 1.0 + 0.14 * math.sin((col + row * 2) * 1.65)
    flen = (42 + (col % 2) * 8) * ss * flicker
    fw = (9.5 + (col % 3) * 1.2) * ss

    # Outer orange-amber energy plume
    d.polygon([
        (ax - fw * 0.45, ay),
        (ax + fw * 0.45, ay),
        (ax + fw, ay + flen * 0.32),
        (ax + fw * 0.35, ay + flen * 0.78),
        (ax, ay + flen),
        (ax - fw * 0.35, ay + flen * 0.78),
        (ax - fw, ay + flen * 0.32),
    ], fill=(255, 118, 22, 215))

    # Mid golden flame cone
    d.polygon([
        (ax - fw * 0.35, ay + 2),
        (ax + fw * 0.35, ay + 2),
        (ax + fw * 0.65, ay + flen * 0.30),
        (ax, ay + flen * 0.78),
        (ax - fw * 0.65, ay + flen * 0.30),
    ], fill=(255, 214, 62, 240))

    # Incandescent white-cyan core Mach diamond
    d.polygon([
        (ax - fw * 0.24, ay + 2),
        (ax + fw * 0.24, ay + 2),
        (ax + fw * 0.36, ay + flen * 0.24),
        (ax, ay + flen * 0.50),
        (ax - fw * 0.36, ay + flen * 0.24),
    ], fill=(255, 255, 240, 255))
    d.ellipse([ax - 3 * ss, ay + flen * 0.18, ax + 3 * ss, ay + flen * 0.28], fill=(150, 250, 255, 220))


# --- 4. ORIGINAL ARVAN LAB PERSONNEL NPCs (sci_body1/2, sci_head1/2) ---
def make_npc_body_fn(variant=0):
    coat = (232, 240, 248, 255) if variant == 0 else (216, 228, 242, 255)
    trim = CYAN_BRIGHT if variant == 0 else AMBER_BRIGHT
    pants = NAVY_MID if variant == 0 else STEEL_DARK

    def draw(d, col, row, W, H, ss):
        cx, cy = W * 0.50, H * 0.50
        phase = (col / 4.0) * math.tau
        if row == 4:  # COWER crouched tight
            d.rounded_rectangle([cx - 13, cy + 2, cx + 13, cy + 20], radius=6, fill=coat, outline=INK, width=2)
            d.rectangle([cx - 9, cy + 16, cx + 9, cy + 23], fill=pants, outline=INK, width=2)
            d.line([(cx - 10, cy + 8), (cx + 10, cy + 8)], fill=trim, width=2)
            return

        stride = math.sin(phase) * (12 if row == 1 else 7)
        if row == 2:  # TRIP
            stride = 11
        elif row == 3:  # DEFEATED
            stride = math.cos(phase) * 9

        # Legs
        _capsule(d, cx - 3, cy + 6, cx - 4 + stride * 0.6, cy + 22, 4.2, pants, INK, 2)
        _capsule(d, cx + 3, cy + 6, cx + 4 - stride * 0.6, cy + 22, 4.2, pants, INK, 2)
        # Cleanroom lab coat (sleek futuristic silhouette)
        d.polygon([
            (cx - 10, cy - 10), (cx + 10, cy - 10),
            (cx + 13, cy + 12), (cx - 13, cy + 12)
        ], fill=coat, outline=INK)
        d.line([(cx - 10, cy - 10), (cx + 10, cy - 10), (cx + 13, cy + 12), (cx - 13, cy + 12), (cx - 10, cy - 10)], fill=INK, width=2)
        # Center dark seam + ID holo-stripe
        d.line([(cx + 1, cy - 8), (cx + 1, cy + 11)], fill=STEEL_MID, width=2)
        d.rectangle([cx + 4, cy - 5, cx + 9, cy - 1], fill=trim, outline=INK, width=1)
        # Arms (flailing up during PANIC row 1, holding holo-tablet during WALK row 0)
        if row == 1:
            _capsule(d, cx - 7, cy - 6, cx - 15, cy - 16 + math.sin(phase) * 4, 3.8, coat, INK, 2)
            _capsule(d, cx + 7, cy - 6, cx + 16, cy - 15 - math.sin(phase) * 4, 3.8, coat, INK, 2)
        else:
            _capsule(d, cx + 6, cy - 5, cx + 14, cy + 3, 3.8, coat, INK, 2)
            # Glowing cyan data slate in hand
            d.rectangle([cx + 12, cy - 2, cx + 18, cy + 6], fill=NAVY_DARK, outline=CYAN_BRIGHT, width=2)

    return draw


def make_npc_head_fn(variant=0):
    def draw(d, col, row, W, H, ss):
        cx, cy = W * 0.50, H * 0.56
        bob = math.sin(col * math.pi * 0.5) * 1.2
        cy += bob
        skin = (242, 206, 178, 255) if variant == 0 else (226, 184, 152, 255)
        hair = (44, 52, 68, 255) if variant == 0 else (112, 74, 48, 255)
        # Head circle
        d.ellipse([cx - 13, cy - 13, cx + 13, cy + 12], fill=skin, outline=INK, width=2)
        if variant == 0:
            # Sleek cleanroom headset cap + hair sweep
            d.chord([cx - 14, cy - 15, cx + 14, cy + 4], 180, 360, fill=hair, outline=INK, width=2)
            d.arc([cx - 14, cy - 15, cx + 14, cy + 8], 195, 345, fill=STEEL_LIGHT, width=3)
            # Panoramic lab optic visor
            d.rounded_rectangle([cx - 1, cy - 5, cx + 15, cy + 3], radius=3, fill=CYAN_BRIGHT, outline=INK, width=2)
            d.line([(cx + 2, cy - 3), (cx + 12, cy - 3)], fill=CYAN_CORE, width=2)
        else:
            # Sci-fi engineer goggles + browband
            d.rectangle([cx - 13, cy - 8, cx + 13, cy - 3], fill=STEEL_DARK, outline=INK, width=2)
            d.ellipse([cx + 1, cy - 8, cx + 14, cy + 3], fill=AMBER_BRIGHT, outline=INK, width=2)
            d.ellipse([cx + 4, cy - 6, cx + 10, cy], fill=GOLD_LIGHT)
            d.chord([cx - 13, cy - 14, cx + 11, cy - 2], 190, 340, fill=hair)
        # Expressive mouth on panic/alert/defeat
        if row in (1, 3, 4):
            d.ellipse([cx + 4, cy + 4, cx + 10, cy + 9], fill=INK)
        else:
            d.line([(cx + 4, cy + 6), (cx + 9, cy + 6)], fill=INK, width=2)

    return draw


# --- 5. ORIGINAL HAZARDS: ZAPPERS, LASERS, MISSILES, EXPLOSIONS ---
def draw_zapper_orbs(d, col, row, W, H, ss):
    cx, cy = W * 0.5, H * 0.5
    energized = col >= 4
    pulse = (col % 4) / 4.0
    r = 12 * ss
    # Outer armored hex housing
    pts = [(cx + math.cos(math.tau * i / 6) * r, cy + math.sin(math.tau * i / 6) * r) for i in range(6)]
    d.polygon(pts, fill=STEEL_MID if not energized else NAVY_MID, outline=INK)
    d.line(pts + [pts[0]], fill=INK, width=2)
    # Inner metallic bezel
    d.ellipse([cx - 8 * ss, cy - 8 * ss, cx + 8 * ss, cy + 8 * ss], fill=STEEL_DARK, outline=STEEL_LIGHT, width=2)
    # Energized plasma core
    core_col = AMBER_BRIGHT if energized else (86, 110, 142, 255)
    core_r = (5.0 + math.sin(pulse * math.tau) * 1.2) * ss
    d.ellipse([cx - core_r, cy - core_r, cx + core_r, cy + core_r], fill=core_col, outline=INK, width=2)
    if energized:
        d.ellipse([cx - 2.5 * ss, cy - 2.5 * ss, cx + 2.5 * ss, cy + 2.5 * ss], fill=(255, 255, 240, 255))
        # Subtle radial spark prongs
        for k in range(4):
            a = pulse * math.tau + k * math.pi * 0.5
            d.line([(cx + math.cos(a) * 6 * ss, cy + math.sin(a) * 6 * ss),
                    (cx + math.cos(a) * 12 * ss, cy + math.sin(a) * 12 * ss)], fill=GOLD_LIGHT, width=2)


def make_zapper_beam(is_rot=False):
    W, H = 256, 118
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    outer = (255, 92, 24, 175) if is_rot else (255, 198, 28, 175)
    mid = (255, 168, 72, 235) if is_rot else (255, 236, 118, 235)
    core = (255, 255, 240, 255)
    for strip in range(4):
        cy = 14 + strip * 28
        # Soft horizontal energy ribbon
        d.rectangle([0, cy - 6, W, cy + 6], fill=outer)
        # Jagged crackling double plasma arcs
        pts1, pts2 = [], []
        for x in range(0, W + 1, 8):
            y1 = cy + math.sin(x * 0.09 + strip * 1.9) * 8.0 + math.cos(x * 0.23 + strip) * 3.0
            y2 = cy - math.sin(x * 0.11 + strip * 2.5) * 6.5
            pts1.append((x, y1))
            pts2.append((x, y2))
        d.line(pts1, fill=mid, width=4)
        d.line(pts2, fill=mid, width=3)
        d.line(pts1, fill=core, width=2)
    return img


def draw_laser_emitters(d, col, row, W, H, ss):
    # row 0 = idle, row 1 = charging amber, row 2 = firing crimson
    glow = CYAN_BRIGHT if row == 0 else (AMBER_BRIGHT if row == 1 else CRIMSON)
    pulse = 1.0 + 0.15 * math.sin(col * math.pi * 0.5)
    # Wall mount plate
    d.rounded_rectangle([2, 6 * ss, 18 * ss, 26 * ss], radius=4, fill=STEEL_DARK, outline=INK, width=2)
    d.rectangle([4, 9 * ss, 14 * ss, 23 * ss], fill=STEEL_MID)
    # Emitter barrel prongs
    d.polygon([(14 * ss, 8 * ss), (27 * ss, 10 * ss), (27 * ss, 13 * ss), (14 * ss, 13 * ss)], fill=STEEL_LIGHT, outline=INK)
    d.polygon([(14 * ss, 19 * ss), (27 * ss, 19 * ss), (27 * ss, 22 * ss), (14 * ss, 24 * ss)], fill=STEEL_LIGHT, outline=INK)
    # Focusing crystal lens
    lr = 4.8 * ss * pulse
    d.ellipse([21 * ss - lr, 16 * ss - lr, 21 * ss + lr, 16 * ss + lr], fill=glow, outline=INK, width=2)
    d.ellipse([20 * ss - lr * 0.45, 16 * ss - lr * 0.45, 22 * ss + lr * 0.45, 16 * ss + lr * 0.45], fill=(255, 255, 255, 240))


def draw_laser_blast(d, col, row, W, H, ss):
    cx, cy = W * 0.35, H * 0.5
    r = (14 + (col % 4) * 3.5) * ss
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 36, 72, 160))
    d.ellipse([cx - r * 0.65, cy - r * 0.65, cx + r * 0.65, cy + r * 0.65], fill=(255, 160, 180, 220))
    d.ellipse([cx - r * 0.32, cy - r * 0.32, cx + r * 0.32, cy + r * 0.32], fill=(255, 255, 255, 255))


def draw_missile_rocket(d, col, row, W, H, ss):
    cx, cy = W * 0.52, H * 0.50
    fin_h = (5 + abs(math.sin(col * math.pi * 0.5)) * 4) * ss
    # Tail stabilizer fins (spin visually across 4 frames)
    d.polygon([(cx + 6 * ss, cy - 4 * ss), (cx + 12 * ss, cy - 4 * ss - fin_h), (cx + 13 * ss, cy - 3 * ss)], fill=CRIMSON_DARK, outline=INK)
    d.polygon([(cx + 6 * ss, cy + 4 * ss), (cx + 12 * ss, cy + 4 * ss + fin_h), (cx + 13 * ss, cy + 3 * ss)], fill=CRIMSON_DARK, outline=INK)
    # Brushed fuselage cylinder
    d.rounded_rectangle([cx - 8 * ss, cy - 5.5 * ss, cx + 11 * ss, cy + 5.5 * ss], radius=4, fill=STEEL_LIGHT, outline=INK, width=2)
    d.rectangle([cx - 6 * ss, cy + 1 * ss, cx + 9 * ss, cy + 4.5 * ss], fill=STEEL_DARK)
    # Caution stripe
    d.rectangle([cx + 1 * ss, cy - 5 * ss, cx + 5 * ss, cy + 5 * ss], fill=AMBER_BRIGHT, outline=INK, width=1)
    # Aerodynamic crimson warhead nosecone pointing left
    d.polygon([(cx - 15 * ss, cy), (cx - 6 * ss, cy - 6 * ss), (cx - 6 * ss, cy + 6 * ss)], fill=CRIMSON, outline=INK)
    d.line([(cx - 15 * ss, cy), (cx - 6 * ss, cy - 6 * ss), (cx - 6 * ss, cy + 6 * ss), (cx - 15 * ss, cy)], fill=INK, width=2)
    # Specular sensor glint
    d.line([(cx - 10 * ss, cy - 1.5 * ss), (cx - 3 * ss, cy - 3 * ss)], fill=(255, 230, 235, 230), width=2)


def draw_missile_warn(d, col, row, W, H, ss):
    cx, cy = W * 0.5, H * 0.5
    locked = (row == 1)
    accent = AMBER_BRIGHT if locked else CRIMSON
    r = (11.5 + (col % 2) * 1.2) * ss
    # Octagonal radar warning frame
    pts = [(cx + math.cos(math.tau * i / 8 + math.pi / 8) * r, cy + math.sin(math.tau * i / 8 + math.pi / 8) * r) for i in range(8)]
    d.polygon(pts, fill=(14, 20, 32, 235), outline=accent)
    d.line(pts + [pts[0]], fill=accent, width=3)
    # Exclamation glyph
    d.rounded_rectangle([cx - 2.2 * ss, cy - 7 * ss, cx + 2.2 * ss, cy + 1.5 * ss], radius=2, fill=accent)
    d.ellipse([cx - 2.4 * ss, cy + 3.5 * ss, cx + 2.4 * ss, cy + 8 * ss], fill=accent)


def draw_explosion_fire(d, col, row, W, H, ss):
    idx = row * 4 + col
    t = idx / 15.0
    cx, cy = W * 0.5, H * 0.5
    max_r = W * 0.44 * (0.28 + 0.72 * math.sin(min(1.0, t * 1.15) * math.pi * 0.5))
    alpha = int(255 * max(0.0, 1.0 - max(0.0, t - 0.55) / 0.45))
    if alpha <= 8:
        return
    # Multi-lobe turbulent fire cloud
    for k in range(6):
        a = k * math.tau / 6 + t * 1.4
        ox = cx + math.cos(a) * max_r * 0.32
        oy = cy + math.sin(a) * max_r * 0.32
        lr = max_r * 0.55
        d.ellipse([ox - lr, oy - lr, ox + lr, oy + lr], fill=(245, 76, 22, int(alpha * 0.78)))
    d.ellipse([cx - max_r * 0.72, cy - max_r * 0.72, cx + max_r * 0.72, cy + max_r * 0.72],
              fill=(255, 178, 36, int(alpha * 0.92)))
    if t < 0.72:
        cr = max_r * 0.42 * (1.0 - t * 0.6)
        d.ellipse([cx - cr, cy - cr, cx + cr, cy + cr], fill=(255, 252, 220, alpha))


def draw_shockwave(d, col, row, W, H, ss):
    t = (col + 1) / 4.0
    cx, cy = W * 0.5, H * 0.5
    r = W * (0.18 + 0.28 * t)
    alpha = int(235 * (1.0 - t * 0.65))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(255, 224, 110, alpha), width=max(2, int((5 - col) * ss)))
    d.ellipse([cx - r * 0.88, cy - r * 0.88, cx + r * 0.88, cy + r * 0.88], outline=(0, 232, 255, int(alpha * 0.75)), width=2)


# --- 6. ORIGINAL COLLECTIBLES & FX ---
def draw_coin_gold(d, col, row, W, H, ss):
    cx, cy = W * 0.5, H * 0.5
    rx = max(2.2 * ss, abs(math.cos(col * math.pi / 4.0)) * 6.8 * ss)
    ry = 8.4 * ss
    # Metallic edge depth
    d.ellipse([cx - rx - 1.5, cy - ry, cx + rx + 1.5, cy + ry], fill=GOLD_DARK, outline=INK, width=2)
    d.ellipse([cx - rx, cy - ry + 1, cx + rx, cy + ry - 1], fill=GOLD_MID, outline=GOLD_DARK, width=1)
    if rx > 3.2 * ss:
        # Original Jet Rush diamond-chevron mint emblem
        irx, iry = rx * 0.52, ry * 0.52
        d.polygon([(cx, cy - iry), (cx + irx, cy), (cx, cy + iry), (cx - irx, cy)], fill=GOLD_LIGHT, outline=GOLD_DARK)


def draw_coin_volt(d, col, row, W, H, ss):
    cx, cy = W * 0.5, H * 0.5
    pulse = 1.0 + 0.08 * math.sin(col * math.pi * 0.5)
    w, h = 9 * ss * pulse, 11.5 * ss * pulse
    d.rounded_rectangle([cx - w, cy - h, cx + w, cy + h], radius=4, fill=NAVY_MID, outline=INK, width=2)
    d.rectangle([cx - w * 0.45, cy - h - 2.5 * ss, cx + w * 0.45, cy - h + 1], fill=STEEL_LIGHT, outline=INK, width=2)
    d.rounded_rectangle([cx - w + 3, cy - h + 4, cx + w - 3, cy + h - 4], radius=2, fill=CYAN_BRIGHT)
    # Bolt glyph
    d.polygon([(cx + 1 * ss, cy - 6 * ss), (cx - 4 * ss, cy + 1 * ss), (cx, cy + 1 * ss),
               (cx - 1 * ss, cy + 6 * ss), (cx + 4 * ss, cy - 1 * ss), (cx, cy - 1 * ss)], fill=(255, 255, 255, 255))


def draw_coin_chip(d, col, row, W, H, ss):
    cx, cy = W * 0.5, H * 0.5
    r = 11 * ss
    pts = [(cx - r, cy - r + 4), (cx - r + 4, cy - r), (cx + r - 4, cy - r), (cx + r, cy - r + 4),
           (cx + r, cy + r - 4), (cx + r - 4, cy + r), (cx - r + 4, cy + r), (cx - r, cy + r - 4)]
    d.polygon(pts, fill=GOLD_MID, outline=INK)
    d.line(pts + [pts[0]], fill=INK, width=2)
    d.rectangle([cx - 6 * ss, cy - 6 * ss, cx + 6 * ss, cy + 6 * ss], fill=NAVY_DARK, outline=GOLD_LIGHT, width=2)
    glow = CYAN_BRIGHT if col % 2 == 0 else GOLD_LIGHT
    d.ellipse([cx - 3 * ss, cy - 3 * ss, cx + 3 * ss, cy + 3 * ss], fill=glow)


def draw_coin_crest(d, col, row, W, H, ss):
    cx, cy = W * 0.5, H * 0.5
    rx = max(3.5 * ss, abs(math.cos(col * math.pi / 4.0)) * 11 * ss)
    ry = 12 * ss
    pts = [(cx, cy - ry), (cx + rx, cy), (cx, cy + ry), (cx - rx, cy)]
    d.polygon(pts, fill=CYAN_BRIGHT, outline=INK)
    d.line(pts + [pts[0]], fill=INK, width=2)
    d.polygon([(cx, cy - ry * 0.65), (cx + rx * 0.55, cy), (cx, cy + ry * 0.25), (cx - rx * 0.55, cy)], fill=CYAN_CORE)


def make_sparkle_fn(primary, core):
    def draw(d, col, row, W, H, ss):
        cx, cy = W * 0.5, H * 0.5
        scale = [0.45, 1.0, 0.82, 0.35][col % 4]
        r = 13 * ss * scale
        w = 3.2 * ss * scale
        pts = [(cx, cy - r), (cx + w, cy - w), (cx + r, cy), (cx + w, cy + w),
               (cx, cy + r), (cx - w, cy + w), (cx - r, cy), (cx - w, cy - w)]
        d.polygon(pts, fill=primary)
        d.ellipse([cx - w * 1.1, cy - w * 1.1, cx + w * 1.1, cy + w * 1.1], fill=core)
    return draw


def draw_bullet_sparks(d, col, row, W, H, ss):
    cx, cy = W * 0.5, H * 0.72
    spread = (col + 1) * 3.2 * ss
    for ang in (-2.5, -1.9, -1.25, -0.65):
        x2 = cx + math.cos(ang) * spread * 1.4
        y2 = cy + math.sin(ang) * spread * 1.4
        d.line([(cx, cy), (x2, y2)], fill=AMBER_BRIGHT, width=3)
        d.ellipse([x2 - 2, y2 - 2, x2 + 2, y2 + 2], fill=(255, 255, 230, 255))


def build_original_gameplay_atlas():
    print('\n=== 2. Synthesizing 100% Original Jet Rush v2.0.0 Gameplay Sprite Atlas ===')
    smg_bullet = Image.new('RGBA', (32, 8), (0, 0, 0, 0))
    db = ImageDraw.Draw(smg_bullet)
    db.rounded_rectangle([1, 1, 30, 6], radius=3, fill=(255, 148, 28, 220))
    db.rounded_rectangle([6, 2, 30, 5], radius=2, fill=(255, 248, 180, 255))
    db.rectangle([25, 2, 31, 5], fill=(255, 255, 255, 255))

    def make_rubble(seed_v):
        im = Image.new('RGBA', (16, 16), (0, 0, 0, 0))
        dr = ImageDraw.Draw(im)
        polys = [
            [(2, 5), (7, 2), (14, 6), (12, 13), (4, 14)],
            [(3, 3), (12, 2), (14, 10), (7, 14), (2, 9)],
            [(4, 2), (13, 4), (11, 13), (3, 12)]
        ]
        p = polys[seed_v % 3]
        dr.polygon(p, fill=STEEL_MID if seed_v != 1 else NAVY_LIGHT, outline=INK)
        dr.line([p[0], p[1], p[2]], fill=STEEL_LIGHT, width=1)
        return im

    regions = {
        'barry_body': (make_sheet(4, 8, 32, 32, draw_protagonist_body, ss=2), 4, 8, 32, 32),
        'barry_head': (make_sheet(4, 8, 32, 32, draw_protagonist_head, ss=2), 4, 8, 32, 32),
        'jetpack_mg': (make_sheet(4, 4, 32, 44, draw_original_jetpack, ss=2), 4, 4, 32, 44),
        'jet_flame': (make_sheet(4, 2, 32, 64, draw_jet_flame, ss=2), 4, 2, 32, 64),

        'sci_body1': (make_sheet(4, 8, 32, 32, make_npc_body_fn(0), ss=2), 4, 8, 32, 32),
        'sci_head1': (make_sheet(4, 8, 32, 32, make_npc_head_fn(0), ss=2), 4, 8, 32, 32),
        'sci_head2': (make_sheet(4, 8, 32, 32, make_npc_head_fn(1), ss=2), 4, 8, 32, 32),
        'sci_body2': (make_sheet(4, 8, 32, 32, make_npc_body_fn(1), ss=2), 4, 8, 32, 32),

        'zapper_orbs': (make_sheet(8, 1, 32, 32, draw_zapper_orbs, ss=2), 8, 1, 32, 32),
        'zapper_beam_gold': (make_zapper_beam(False), 1, 1, 256, 118),
        'zapper_beam_rot': (make_zapper_beam(True), 1, 1, 256, 118),

        'laser_emitters': (make_sheet(4, 3, 32, 32, draw_laser_emitters, ss=2), 4, 3, 32, 32),
        'laser_blast': (make_sheet(4, 1, 48, 48, draw_laser_blast, ss=2), 4, 1, 48, 48),

        'missile_rocket': (make_sheet(4, 1, 32, 32, draw_missile_rocket, ss=2), 4, 1, 32, 32),
        'missile_warn': (make_sheet(4, 2, 32, 32, draw_missile_warn, ss=2), 4, 2, 32, 32),

        'explosion_fire': (make_sheet(4, 4, 48, 48, draw_explosion_fire, ss=2), 4, 4, 48, 48),
        'shockwave': (make_sheet(4, 1, 48, 48, draw_shockwave, ss=2), 4, 1, 48, 48),

        'coin_gold': (make_sheet(8, 1, 16, 20, draw_coin_gold, ss=2), 8, 1, 16, 20),
        'coin_volt': (make_sheet(4, 1, 32, 32, draw_coin_volt, ss=2), 4, 1, 32, 32),
        'coin_chip': (make_sheet(4, 1, 32, 32, draw_coin_chip, ss=2), 4, 1, 32, 32),
        'coin_crest': (make_sheet(8, 1, 32, 32, draw_coin_crest, ss=2), 8, 1, 32, 32),

        'sparkle_gold': (make_sheet(4, 1, 32, 32, make_sparkle_fn(GOLD_MID, GOLD_LIGHT), ss=2), 4, 1, 32, 32),
        'sparkle_cyan': (make_sheet(4, 1, 32, 32, make_sparkle_fn(CYAN_BRIGHT, CYAN_CORE), ss=2), 4, 1, 32, 32),

        'bullet_hit_sparks': (make_sheet(4, 1, 32, 32, draw_bullet_sparks, ss=2), 4, 1, 32, 32),
        'smg_bullet': (smg_bullet, 1, 1, 32, 8),
        'rubble1': (make_rubble(0), 1, 1, 16, 16),
        'rubble2': (make_rubble(1), 1, 1, 16, 16),
        'rubble3': (make_rubble(2), 1, 1, 16, 16),
    }

    # Shelf-pack into fixed 512px RGBA atlas with 2px transparent gutter
    ATLAS_W = 512
    items = sorted(regions.items(), key=lambda kv: (-kv[1][0].size[1], -kv[1][0].size[0]))
    placements = {}
    cur_x, cur_y, row_h = 0, 0, 0
    PAD = 2

    for name, (img, cols, rows, fw, fh) in items:
        w, h = img.size
        assert w == cols * fw and h == rows * fh, f'{name} dimension mismatch'
        if cur_x + w > ATLAS_W:
            cur_x = 0
            cur_y += row_h + PAD
            row_h = 0
        placements[name] = {'x': cur_x, 'y': cur_y, 'w': w, 'h': h, 'cols': cols, 'rows': rows, 'fw': fw, 'fh': fh}
        cur_x += w + PAD
        row_h = max(row_h, h)

    ATLAS_H = ((cur_y + row_h + PAD + 15) // 16) * 16
    atlas = Image.new('RGBA', (ATLAS_W, ATLAS_H), (0, 0, 0, 0))
    for name, (img, _, _, _, _) in regions.items():
        p = placements[name]
        atlas.paste(img, (p['x'], p['y']))

    # Automated transparency & boundary integrity checks
    assert atlas.getpixel((0, 0))[3] == 0, 'Atlas top-left corner must be transparent'
    assert atlas.getpixel((ATLAS_W - 1, ATLAS_H - 1))[3] == 0, 'Atlas bottom-right corner must be transparent'

    webp_lossless = encode_webp(atlas, quality=100, lossless=True)
    print(f'  Packed ORIGINAL atlas: {ATLAS_W}x{ATLAS_H}, lossless WebP = {len(webp_lossless):,d} bytes ({len(regions)} regions)')
    open(os.path.join(GEN_DIR, 'sprites-atlas.webp'), 'wb').write(webp_lossless)

    verify = Image.new('RGBA', (ATLAS_W, ATLAS_H), (12, 18, 30, 255))
    verify.alpha_composite(atlas)
    dv = ImageDraw.Draw(verify)
    for name, p in placements.items():
        dv.rectangle([p['x'], p['y'], p['x'] + p['w'] - 1, p['y'] + p['h'] - 1], outline=(0, 229, 255, 140), width=1)
    verify.save(SCRATCH_VERIFY)
    print(f'  Saved verification contact sheet: {SCRATCH_VERIFY}')
    return webp_lossless, placements, (ATLAS_W, ATLAS_H)


def write_js_modules(brand, atlas_bytes, placements, atlas_dims):
    print('\n=== 3. Writing JS Visual Asset Modules ===')
    b64 = lambda b: base64.b64encode(b).decode('ascii')

    client_mod = f"""// Auto-generated by scripts/generate-original-assets.py — Jet Rush v2.0.0 REBORN Original Visual Assets
// 100% original synthesized gameplay atlas + official Jet Rush brand art (src/photo/). Zero extracted APK sprites.
export const VISUAL_ATLAS_META = {{
    width: {atlas_dims[0]},
    height: {atlas_dims[1]},
    origin: 'original_v200_reborn',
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

    server_mod = f"""// Auto-generated by scripts/generate-original-assets.py — Edge Worker Favicon & Brand Routes
export const EDGE_BRAND_ASSETS = {{
    '/favicon.ico': {{ contentType: 'image/x-icon', base64: '{b64(brand["favicon_ico"])}' }},
    '/favicon-16x16.png': {{ contentType: 'image/png', base64: '{b64(brand["favicon_16_png"])}' }},
    '/favicon-32x32.png': {{ contentType: 'image/png', base64: '{b64(brand["favicon_32_png"])}' }},
    '/apple-touch-icon.png': {{ contentType: 'image/png', base64: '{b64(brand["apple_touch_icon_png"])}' }},
    '/icon-192.png': {{ contentType: 'image/png', base64: '{b64(brand["icon_192_png"])}' }},
    '/og-image.webp': {{ contentType: 'image/webp', base64: '{b64(brand["hero_banner_webp"])}' }}
}};

export const WEB_MANIFEST_JSON = JSON.stringify({{
    name: 'Jet Rush — Arvan Edge Edition',
    short_name: 'Jet Rush',
    description: 'Original stylized 2D sci-fi jetpack arcade action running on ArvanCloud Edge Computing.',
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
    atlas_bytes, placements, atlas_dims = build_original_gameplay_atlas()
    write_js_modules(brand, atlas_bytes, placements, atlas_dims)
    print('\n[OK] Jet Rush v2.0.0 REBORN original visual assets generated cleanly.')

