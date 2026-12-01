import { getCatalogItem, DEFAULT_LOADOUT } from '../../shared/CosmeticCatalog.js';
import { spriteManager } from './SpriteManager.js';
import { RenderHelpers } from './RenderHelpers.js';

// =========================================================================
// DATA-DRIVEN CHARACTER & JETPACK ATTACHMENT HIERARCHY (Jet Rush v2.0.1)
// Hierarchy:
//   Character Transform (pivot + visualLean + stride/breath bob)
//     -> Character Attachment Anchor (CHARACTER_ATTACHMENT_ANCHORS)
//       -> Jetpack Local Transform (JETPACK_ATTACHMENT_OFFSETS + stabilization lag)
//         -> Jetpack Sprite / Vector Chassis + Harness Straps
//         -> Exhaust / Muzzle Origin (shared by Flame, Trail, and Projectiles)
// Strictly visual-only: NEVER mutates deterministic physics, hitboxes, or SimulationCore.
// =========================================================================

const DEFAULT_VECTOR_CHAR_ANCHOR = Object.freeze({
    backX: -6.5,
    backY: -5.5,
    torsoCenterX: 1.5,
    harnessTopX: -0.5,
    harnessTopY: -10.0,
    harnessBotX: 0.5,
    harnessBotY: 2.5,
    leanScale: 1.0,
    // Measured visible artwork bounds in local player coordinates (used for Shop card framing)
    visualBounds: { x: -11.5, y: -30.5, w: 25.0, h: 54.5 }
});

export const CHARACTER_ATTACHMENT_ANCHORS = Object.freeze({
    char_vanguard_default: Object.freeze({
        backX: -3.2,
        backY: -5.5,
        torsoCenterX: 3.4,
        harnessTopX: 0.4,
        harnessTopY: -8.8,
        harnessBotX: 1.0,
        harnessBotY: 3.2,
        leanScale: 0.72,
        // Measured combined opaque bounds of v200 barry_body + barry_head
        visualBounds: { x: -8.5, y: -22.5, w: 24.5, h: 48.0 }
    }),
    char_arctic_engineer: DEFAULT_VECTOR_CHAR_ANCHOR,
    char_neon_ranger: Object.freeze({ ...DEFAULT_VECTOR_CHAR_ANCHOR, visualBounds: { x: -13.0, y: -34.0, w: 26.5, h: 59.0 } }),
    char_inferno_commander: Object.freeze({ ...DEFAULT_VECTOR_CHAR_ANCHOR, visualBounds: { x: -12.0, y: -34.5, w: 26.0, h: 59.5 } }),
    char_shadow_operative: DEFAULT_VECTOR_CHAR_ANCHOR,
    char_experimental_scientist: DEFAULT_VECTOR_CHAR_ANCHOR,
    char_plasma_specialist: Object.freeze({ ...DEFAULT_VECTOR_CHAR_ANCHOR, visualBounds: { x: -12.0, y: -35.0, w: 26.0, h: 60.0 } }),
    char_golden_aviator: Object.freeze({ ...DEFAULT_VECTOR_CHAR_ANCHOR, visualBounds: { x: -12.0, y: -35.0, w: 26.0, h: 60.0 } }),
    // Authentic v1.9.1 Mythic Legacy Pilot (measured combined opaque bbox)
    char_legacy_pilot: Object.freeze({
        backX: -4.8,
        backY: -5.5,
        torsoCenterX: 2.0,
        harnessTopX: -1.2,
        harnessTopY: -8.5,
        harnessBotX: -0.2,
        harnessBotY: 3.0,
        leanScale: 0.65,
        visualBounds: { x: -10.0, y: -19.0, w: 28.0, h: 43.0 }
    })
});

const DEFAULT_VECTOR_JETPACK_ATTACH = Object.freeze({
    kind: 'vector',
    mountOverlapX: 1.4,
    bodyW: 18.5,
    bodyH: 22.0,
    topAboveAnchor: 11.5,
    nozzleDropBelowBody: 5.5,
    barrelLength: 10.625,
    fireLocalAngle: Math.PI * 0.5 + 0.087266,
    // Visual bounds relative to jetpack chassis center (nx, by + bh/2) for centered Shop card framing
    previewBounds: { x: -11.5, y: -15.0, w: 23.0, h: 48.0 }
});

export const JETPACK_ATTACHMENT_OFFSETS = Object.freeze({
    jp_standard_assault: Object.freeze({
        kind: 'atlas_v200',
        region: 'jetpack_mg',
        flameRegion: 'jet_flame',
        spriteW: 32,
        spriteH: 44,
        drawW: 38.0,
        drawH: 52.0,
        // Measured v200 jetpack_mg chassis right contact face u=24.5 -> flush seated behind character back
        mountRightTexel: 24.5,
        mountOverlapX: 2.2,
        anchorOffsetY: -20.5,
        rowNozzleTexels: [
            { u: 14.8, v: 33.0 },
            { u: 16.5, v: 35.5 },
            { u: 16.5, v: 35.5 },
            { u: 15.0, v: 33.0 }
        ],
        casingTexelX: 23.0,
        casingTexelY: 26.5,
        barrelLength: 10.625,
        fireLocalAngle: Math.PI * 0.5 + 0.087266,
        alphaBoundsTexel: { x: 6, y: 5, w: 24, h: 34 }
    }),
    jp_inferno_engine: DEFAULT_VECTOR_JETPACK_ATTACH,
    jp_cryo_reactor: Object.freeze({ ...DEFAULT_VECTOR_JETPACK_ATTACH, bodyW: 19.5 }),
    jp_thunder_drive: Object.freeze({ ...DEFAULT_VECTOR_JETPACK_ATTACH, topAboveAnchor: 12.0, previewBounds: { x: -12.0, y: -18.0, w: 24.0, h: 52.0 } }),
    jp_plasma_core: DEFAULT_VECTOR_JETPACK_ATTACH,
    jp_laser_array: Object.freeze({ ...DEFAULT_VECTOR_JETPACK_ATTACH, topAboveAnchor: 12.0, previewBounds: { x: -11.5, y: -18.0, w: 23.0, h: 52.0 } }),
    jp_golden_propulsion: DEFAULT_VECTOR_JETPACK_ATTACH,
    jp_quantum_prototype: Object.freeze({ ...DEFAULT_VECTOR_JETPACK_ATTACH, bodyW: 19.5, previewBounds: { x: -13.5, y: -15.0, w: 27.0, h: 48.0 } }),
    // Authentic v1.9.1 Mythic Legacy Machine-Gun Jetpack (measured r1_bbox=(4,4,30,36))
    jp_legacy_mg: Object.freeze({
        kind: 'atlas_legacy',
        region: 'legacy_jetpack_mg',
        flameRegion: 'legacy_jet_flame',
        spriteW: 32,
        spriteH: 44,
        drawW: 38.0,
        drawH: 52.0,
        mountRightTexel: 25.0,
        mountOverlapX: 2.2,
        anchorOffsetY: -20.0,
        rowNozzleTexels: [
            { u: 15.5, v: 33.5 },
            { u: 16.5, v: 35.5 },
            { u: 16.5, v: 35.5 },
            { u: 15.5, v: 34.0 }
        ],
        casingTexelX: 23.0,
        casingTexelY: 26.0,
        barrelLength: 10.625,
        fireLocalAngle: Math.PI * 0.5 + 0.087266,
        alphaBoundsTexel: { x: 4, y: 4, w: 26, h: 32 }
    }),
    // Mythic Legacy Industrial Heavy Twin-Thruster Equipment
    jp_legacy_industrial: Object.freeze({
        ...DEFAULT_VECTOR_JETPACK_ATTACH,
        bodyW: 20.5,
        bodyH: 23.0,
        topAboveAnchor: 12.0,
        nozzleDropBelowBody: 6.0,
        previewBounds: { x: -13.0, y: -16.0, w: 26.0, h: 50.0 }
    })
});

// Jet Rush v2.0.1 — Unified Data-Driven Cosmetic Renderer
// Renders the EXACT SAME visual definitions in both live gameplay and animated Shop/Loadout previews.
export class CosmeticRenderer {
    static getVisual(itemId, fallbackId) {
        const item = getCatalogItem(itemId) || getCatalogItem(fallbackId);
        return item && item.visual ? item.visual : {};
    }

    static getCharacterAnchor(skinId) {
        return CHARACTER_ATTACHMENT_ANCHORS[skinId] || DEFAULT_VECTOR_CHAR_ANCHOR;
    }

    static getJetpackAttachment(jetpackId) {
        return JETPACK_ATTACHMENT_OFFSETS[jetpackId] || DEFAULT_VECTOR_JETPACK_ATTACH;
    }

    /**
     * Resolves the complete Character -> Attachment Anchor -> Jetpack -> Exhaust Origin
     * transform hierarchy in player-local space (origin = hitbox center).
     */
    static resolveAttachmentTransform(charSkinId, jetpackSkinId, poseState = null) {
        const ps = poseState || {};
        const anchor = this.getCharacterAnchor(charSkinId);
        const jp = this.getJetpackAttachment(jetpackSkinId);
        const state = ps.state || 'RUNNING';
        const isFiring = Boolean(ps.isFiring);
        const runCycle = Number(ps.runCycle || 0);
        const row = ps.row !== undefined ? ps.row : (isFiring ? 1 : (state === 'FALLING' ? 2 : 0));
        const landSquash = ps.landAnimTimer > 0 ? Math.sin((ps.landAnimTimer / 0.14) * Math.PI) * 2.2 : 0;

        const strideBobY = (state === 'RUNNING' ? Math.abs(Math.sin(runCycle)) * -2.0 : 0) + landSquash;
        const jetBobY = (state === 'RUNNING' ? Math.abs(Math.sin(runCycle)) * -1.1 : 0)
            + (ps.jetpackRecoilY || 0)
            + (ps.jetpackLagY || 0) * 0.55
            + landSquash * 0.65;
        const bodyLeanRad = (ps.visualLean || 0) * (anchor.leanScale ?? 1.0);
        const jetpackLeanRad = bodyLeanRad * 0.65;

        const anchorX = anchor.backX;
        const anchorY = anchor.backY + jetBobY;
        const dirLocalAngle = jp.fireLocalAngle || (Math.PI * 0.5 + 0.087266);
        const barrelLength = jp.barrelLength || 10.625;

        let spriteX, spriteY, spriteW, spriteH;
        let nozzleLocalX, nozzleLocalY, casingLocalX, casingLocalY;
        let bodyBox;

        if (jp.kind === 'atlas_v200' || jp.kind === 'atlas_legacy') {
            spriteW = jp.drawW;
            spriteH = jp.drawH;
            spriteX = anchorX + jp.mountOverlapX - (jp.mountRightTexel / jp.spriteW) * spriteW;
            spriteY = anchorY + jp.anchorOffsetY;
            const nz = (jp.rowNozzleTexels && jp.rowNozzleTexels[row]) || { u: 16.5, v: 35.5 };
            nozzleLocalX = spriteX + (nz.u / jp.spriteW) * spriteW;
            nozzleLocalY = spriteY + (nz.v / jp.spriteH) * spriteH;
            casingLocalX = spriteX + ((jp.casingTexelX || 23.0) / jp.spriteW) * spriteW;
            casingLocalY = spriteY + ((jp.casingTexelY || 26.5) / jp.spriteH) * spriteH;
            const ab = jp.alphaBoundsTexel || { x: 6, y: 5, w: 24, h: 34 };
            const chassisRightTexel = Math.min(ab.x + ab.w, jp.mountRightTexel);
            bodyBox = {
                x: spriteX + (ab.x / jp.spriteW) * spriteW,
                y: spriteY + (ab.y / jp.spriteH) * spriteH,
                w: (Math.max(1, chassisRightTexel - ab.x) / jp.spriteW) * spriteW,
                h: (ab.h / jp.spriteH) * spriteH
            };
        } else {
            const bw = jp.bodyW;
            const bh = jp.bodyH;
            const bx = anchorX + jp.mountOverlapX - bw;
            const by = anchorY - jp.topAboveAnchor;
            spriteX = bx;
            spriteY = by;
            spriteW = bw;
            spriteH = bh + jp.nozzleDropBelowBody;
            nozzleLocalX = bx + bw * 0.5;
            nozzleLocalY = by + bh + jp.nozzleDropBelowBody;
            casingLocalX = bx + bw - 2;
            casingLocalY = by + bh - 3;
            bodyBox = { x: bx, y: by, w: bw, h: bh };
        }

        const layout = {
            row,
            spriteX,
            spriteY,
            spriteW,
            spriteH,
            nozzleLocalX,
            nozzleLocalY,
            muzzleLocalX: nozzleLocalX,
            muzzleLocalY: nozzleLocalY,
            flameOriginLocalX: nozzleLocalX,
            flameOriginLocalY: nozzleLocalY,
            mountLocalX: nozzleLocalX - Math.cos(dirLocalAngle) * barrelLength,
            mountLocalY: nozzleLocalY - Math.sin(dirLocalAngle) * barrelLength,
            casingLocalX,
            casingLocalY,
            dirLocalAngle
        };

        return {
            anchor,
            jetpackConfig: jp,
            anchorX,
            anchorY,
            strideBobY,
            jetBobY,
            bodyLeanRad,
            jetpackLeanRad,
            bodyBox,
            layout
        };
    }

    /**
     * Helper for two-segment articulated limb (thigh+shin or upper-arm+forearm) with crisp ink outline.
     */
    static _drawArticulatedLeg(ctx, hipX, hipY, hipAngle, kneeBend, suitCol, armorCol, bootCol, accentCol, ink) {
        const thighLen = 7.8;
        const shinLen = 7.6;
        const kneeX = hipX + Math.sin(hipAngle) * thighLen;
        const kneeY = hipY + Math.cos(hipAngle) * thighLen;
        const shinAngle = hipAngle - kneeBend;
        const ankleX = kneeX + Math.sin(shinAngle) * shinLen;
        const ankleY = kneeY + Math.cos(shinAngle) * shinLen;

        // Upper thigh segment
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 8.4;
        ctx.beginPath();
        ctx.moveTo(hipX, hipY);
        ctx.lineTo(kneeX, kneeY);
        ctx.stroke();
        ctx.strokeStyle = suitCol;
        ctx.lineWidth = 5.4;
        ctx.stroke();

        // Lower shin segment
        ctx.strokeStyle = ink;
        ctx.lineWidth = 7.6;
        ctx.beginPath();
        ctx.moveTo(kneeX, kneeY);
        ctx.lineTo(ankleX, ankleY);
        ctx.stroke();
        ctx.strokeStyle = suitCol;
        ctx.lineWidth = 4.8;
        ctx.stroke();

        // Sculpted knee armor pad
        ctx.fillStyle = armorCol;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(kneeX + 1.1, kneeY, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Angled armored boot
        ctx.translate(ankleX, ankleY);
        ctx.rotate(-shinAngle * 0.45);
        ctx.fillStyle = bootCol;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-3.6, -1.2, 9.6, 5.2, 2.2);
        else ctx.rect(-3.6, -1.2, 9.6, 5.2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = accentCol;
        ctx.fillRect(-2.6, 2.1, 7.6, 1.5);
        ctx.restore();
    }

    static _drawArticulatedArm(ctx, shX, shY, armAngle, elbowBend, suitCol, armorCol, accentCol, ink, showPauldron = true) {
        const upperLen = 6.2;
        const foreLen = 5.8;
        const elbowX = shX + Math.sin(armAngle) * upperLen;
        const elbowY = shY + Math.cos(armAngle) * upperLen;
        const foreAngle = armAngle + elbowBend;
        const handX = elbowX + Math.sin(foreAngle) * foreLen;
        const handY = elbowY + Math.cos(foreAngle) * foreLen;

        ctx.save();
        ctx.lineCap = 'round';
        // Upper arm
        ctx.strokeStyle = ink;
        ctx.lineWidth = 6.8;
        ctx.beginPath();
        ctx.moveTo(shX, shY);
        ctx.lineTo(elbowX, elbowY);
        ctx.stroke();
        ctx.strokeStyle = suitCol;
        ctx.lineWidth = 4.2;
        ctx.stroke();

        // Forearm gauntlet
        ctx.strokeStyle = ink;
        ctx.lineWidth = 6.2;
        ctx.beginPath();
        ctx.moveTo(elbowX, elbowY);
        ctx.lineTo(handX, handY);
        ctx.stroke();
        ctx.strokeStyle = armorCol;
        ctx.lineWidth = 3.8;
        ctx.stroke();

        // Gloved hand
        ctx.fillStyle = accentCol;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(handX, handY, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (showPauldron) {
            ctx.fillStyle = armorCol;
            ctx.beginPath();
            ctx.ellipse(shX, shY - 0.5, 4.4, 3.8, -0.15, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = accentCol;
            ctx.fillRect(shX - 2.2, shY - 1.5, 4.4, 1.5);
        }
        ctx.restore();
    }

    static drawCharacter(ctx, skinId, pose, state, animTime, runCycle, isDead, att = null) {
        const v = this.getVisual(skinId, DEFAULT_LOADOUT.character_skin);
        const strideBob = att ? att.strideBobY : (state === 'RUNNING' ? Math.abs(Math.sin(runCycle)) * -2.0 : 0);
        const lean = (!isDead && att) ? att.bodyLeanRad : 0;
        const breath = (!isDead && state !== 'RUNNING') ? Math.sin((animTime || 0) * 3.8) * 0.7 : 0;

        // 1. Default Vanguard MK-IV (v2.0.0 original WebP atlas)
        if (v.useAtlasDefault && spriteManager.isAtlasReady()) {
            ctx.save();
            ctx.rotate(lean);
            spriteManager.drawFrame(ctx, 'barry_body', pose.col, pose.row, -19, -16 + strideBob, 44, 44, { smooth: false });
            const headOffsetX = pose.row === 1 ? -16 : -17;
            const headOffsetY = (pose.row === 3 ? -27 : -31) + strideBob * 1.1 + breath * 0.5;
            spriteManager.drawFrame(ctx, 'barry_head', pose.col, pose.row, headOffsetX, headOffsetY, 40, 40, { smooth: false });
            ctx.restore();
            return;
        }

        // 2. Authentic v1.9.1 Mythic Legacy Pilot (real v1.9.1 sprite sheets!)
        if (v.useLegacyAtlas && spriteManager.isLegacyAtlasReady()) {
            ctx.save();
            ctx.rotate(lean);
            spriteManager.drawLegacyFrame(ctx, 'legacy_barry_body', pose.col, pose.row, -18, -16 + strideBob, 44, 44, { smooth: false });
            const headOffsetX = pose.row === 1 ? -16 : -17;
            const headOffsetY = (pose.row === 3 ? -26 : -30) + strideBob * 1.1 + breath * 0.5;
            spriteManager.drawLegacyFrame(ctx, 'legacy_barry_head', pose.col, pose.row, headOffsetX, headOffsetY, 40, 40, { smooth: false });
            ctx.restore();
            return;
        }

        // 3. Polished Athletic Articulated Vector Renderer (all 7 REBORN custom skins + fallback)
        const isShock = pose.row === 4;
        const isScorch = pose.row === 5;
        const flashShock = isShock && (pose.col % 2 === 0);

        const suit = flashShock ? '#d8f9ff' : (isScorch ? '#2a2426' : (v.suit || '#22365c'));
        const suitHi = flashShock ? '#00e5ff' : (isScorch ? '#473e3e' : (v.suitHi || '#3d5c8c'));
        const armor = flashShock ? '#0e2845' : (isScorch ? '#595050' : (v.armor || '#d4e2f2'));
        const helmet = flashShock ? '#d8f9ff' : (isScorch ? '#453e3e' : (v.helmet || '#e0ecf8'));
        const visor = isShock ? '#ffee58' : (isScorch ? '#ff8a3d' : (v.visor || '#00e5ff'));
        const visorCore = v.visorCore || '#ffffff';
        const accent = isScorch ? '#6e4c2a' : (v.accent || '#ffce36');
        const boot = v.boot || '#4d607a';
        const ink = '#090e18';

        // Articulated joint kinematics per state (natural gait, knee bend, airborne tuck, fall poise)
        let fHip = 0, fKnee = 0.15, bHip = 0, bKnee = 0.15;
        let fArm = 0.1, fElbow = 0.45, bArm = -0.1, bElbow = 0.35;
        let headNod = 0;

        if (isDead) {
            const w = Math.sin((animTime || 0) * 11);
            fHip = 0.35 * w; fKnee = 0.55;
            bHip = -0.35 * w; bKnee = 0.45;
            fArm = -0.7 + 0.3 * w; fElbow = 0.4;
            bArm = 0.6 - 0.3 * w; bElbow = 0.4;
            headNod = 0.18;
        } else if (state === 'RUNNING') {
            const ph = runCycle;
            const s = Math.sin(ph);
            const c = Math.cos(ph);
            fHip = s * 0.62;
            fKnee = Math.max(0.08, (-c * 0.55 + 0.42));
            bHip = -s * 0.62;
            bKnee = Math.max(0.08, (c * 0.55 + 0.42));
            fArm = -s * 0.52;
            fElbow = 0.65 + Math.max(0, -s) * 0.35;
            bArm = s * 0.52;
            bElbow = 0.65 + Math.max(0, s) * 0.35;
            headNod = 0.04 + Math.abs(s) * 0.03;
        } else if (state === 'THRUSTING') {
            const hover = Math.sin((animTime || 0) * 9) * 0.06;
            fHip = 0.36 + hover;
            fKnee = 0.82;
            bHip = -0.26 - hover;
            bKnee = 0.48;
            fArm = 0.28 + hover * 0.8;
            fElbow = 0.72;
            bArm = -0.12 - hover * 0.6;
            bElbow = 0.58;
            headNod = -0.05;
        } else {
            // FALLING
            const flutter = Math.sin((animTime || 0) * 12) * 0.07;
            fHip = -0.18 + flutter;
            fKnee = 0.62;
            bHip = -0.44 - flutter;
            bKnee = 0.78;
            fArm = -0.38 + flutter;
            fElbow = 0.65;
            bArm = 0.36 - flutter;
            bElbow = 0.55;
            headNod = 0.12;
        }

        if (pose.row === 3 && !isDead) {
            // Landing knee cushion
            fHip = 0.45; fKnee = 0.95;
            bHip = -0.25; bKnee = 0.85;
            headNod = 0.1;
        }

        ctx.save();
        ctx.translate(0, strideBob);
        ctx.rotate(lean);

        // 1. Back Arm (drawn behind torso for crisp depth)
        this._drawArticulatedArm(ctx, 4.5, -6.5 + breath * 0.5, bArm, bElbow, suit, suitHi, accent, ink, false);

        // 2. Back Leg (slightly darker suit shade for 3D silhouette separation)
        this._drawArticulatedLeg(ctx, -0.5, 6.5, bHip, bKnee, suit, suitHi, boot, accent, ink);

        // 3. Sculpted Athletic Torso (back spine strictly at x = -6.5, chest front at x = +9.5)
        ctx.fillStyle = suit;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-6.2, -10.5 + breath * 0.4);
        ctx.lineTo(7.8, -10.5 + breath * 0.4);
        ctx.quadraticCurveTo(10.0, -4.0, 8.2, 6.2);
        ctx.lineTo(-5.8, 6.2);
        ctx.quadraticCurveTo(-7.0, -2.0, -6.2, -10.5 + breath * 0.4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Tapered chest plate + collar trim
        ctx.fillStyle = armor;
        ctx.beginPath();
        ctx.moveTo(-2.5, -9.8 + breath * 0.4);
        ctx.lineTo(8.5, -9.5 + breath * 0.4);
        ctx.lineTo(9.0, -1.0);
        ctx.lineTo(-1.0, 0.2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Glowing chest reactor core emblem
        ctx.fillStyle = visor;
        ctx.beginPath();
        ctx.arc(4.4, -4.6 + breath * 0.3, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = visorCore;
        ctx.fillRect(3.6, -5.4 + breath * 0.3, 1.3, 1.3);

        // Tactical utility belt & buckle
        ctx.fillStyle = '#141e2e';
        ctx.fillRect(-6.0, 3.2, 14.4, 3.8);
        ctx.strokeRect(-6.0, 3.2, 14.4, 3.8);
        ctx.fillStyle = accent;
        ctx.fillRect(1.5, 3.3, 4.8, 3.6);

        // 4. Front Leg (foreground highlight)
        this._drawArticulatedLeg(ctx, 2.2, 6.5, fHip, fKnee, suitHi, armor, boot, accent, ink);

        // 5. Front Arm + Shoulder Pauldron (centered on shoulder at x = -1.2 so back edge stays cleanly clear of jetpack)
        this._drawArticulatedArm(ctx, -1.2, -6.5 + breath * 0.5, fArm, fElbow, suitHi, armor, accent, ink, true);

        // 6. Articulated Neck Collar & Aerodynamic Helmet
        const hy = -19.2 + breath * 0.65 + (pose.row === 3 ? 2.0 : 0);
        ctx.save();
        ctx.translate(1.4, hy);
        ctx.rotate(headNod);

        // Neck collar
        ctx.fillStyle = '#1e293b';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.4;
        ctx.fillRect(-4.2, 6.8, 8.2, 3.4);
        ctx.strokeRect(-4.2, 6.8, 8.2, 3.4);

        // Helmet dome (sleek slightly-oval aerodynamic profile)
        ctx.fillStyle = helmet;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(0, 0, 9.8, 9.2, -0.06, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Top specular rim highlight
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath();
        ctx.ellipse(-2.0, -4.8, 5.2, 2.1, -0.25, 0, Math.PI * 2);
        ctx.fill();

        // Distinct crest / headgear geometry per skin
        ctx.fillStyle = accent;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.5;
        if (v.crest === 'horns') {
            ctx.beginPath();
            ctx.moveTo(-4, -7.5);
            ctx.lineTo(-9.5, -15.5);
            ctx.lineTo(0.5, -9.2);
            ctx.moveTo(2.0, -8.5);
            ctx.lineTo(8.5, -15.5);
            ctx.lineTo(6.5, -7.5);
            ctx.fill();
            ctx.stroke();
        } else if (v.crest === 'crown') {
            ctx.beginPath();
            ctx.moveTo(-7.2, -7.5);
            ctx.lineTo(-5.5, -14.8);
            ctx.lineTo(-1.0, -9.8);
            ctx.lineTo(2.6, -15.8);
            ctx.lineTo(6.2, -9.8);
            ctx.lineTo(9.0, -13.8);
            ctx.lineTo(7.4, -7.5);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else if (v.crest === 'dual_fin') {
            ctx.beginPath();
            ctx.moveTo(-8.5, -6.0);
            ctx.lineTo(-11.8, -14.2);
            ctx.lineTo(-1.5, -8.8);
            ctx.lineTo(4.8, -13.8);
            ctx.lineTo(6.5, -7.0);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else if (v.crest === 'halo_arc') {
            ctx.strokeStyle = visor;
            ctx.lineWidth = 2.1;
            ctx.beginPath();
            ctx.arc(0, -12.6, 6.8, Math.PI * 0.9, Math.PI * 2.1);
            ctx.stroke();
            ctx.strokeStyle = ink;
            ctx.lineWidth = 1.5;
        } else if (v.crest === 'hood') {
            // Insulated parka fur-trimmed hood collar framing the arctic visor
            ctx.strokeStyle = armor;
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            ctx.arc(-0.8, 0, 10.6, Math.PI * 0.72, Math.PI * 1.92);
            ctx.stroke();
            ctx.strokeStyle = ink;
            ctx.lineWidth = 1.5;
        } else if (v.crest === 'goggles') {
            ctx.fillStyle = '#334155';
            ctx.fillRect(-9.2, -6.2, 18.4, 3.6);
            ctx.strokeRect(-9.2, -6.2, 18.4, 3.6);
        } else if (v.crest === 'stealth') {
            ctx.fillStyle = '#1e293b';
            ctx.beginPath();
            ctx.moveTo(-9.6, -5.2);
            ctx.lineTo(2.5, -11.6);
            ctx.lineTo(9.6, -5.2);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else {
            ctx.beginPath();
            ctx.moveTo(-7.2, -7.6);
            ctx.lineTo(2.0, -12.5);
            ctx.lineTo(7.4, -7.6);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }

        // Panoramic visor / stealth tri-optics
        if (v.crest === 'stealth') {
            ctx.fillStyle = '#090c14';
            ctx.fillRect(0.2, -4.4, 10.2, 7.2);
            ctx.fillStyle = visor;
            ctx.beginPath();
            ctx.arc(3.4, -1.2, 1.6, 0, Math.PI * 2);
            ctx.arc(7.6, -1.2, 1.8, 0, Math.PI * 2);
            ctx.arc(5.6, -3.5, 1.35, 0, Math.PI * 2);
            ctx.fill();
        } else {
            ctx.fillStyle = '#071424';
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(0.2, -4.8, 10.8, 8.0, 3.6);
            else ctx.rect(0.2, -4.8, 10.8, 8.0);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = visor;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(1.5, -3.5, 8.4, 4.9, 2.5);
            else ctx.rect(1.5, -3.5, 8.4, 4.9);
            ctx.fill();
            ctx.fillStyle = visorCore;
            ctx.fillRect(3.0, -2.6, 5.4, 1.5);
        }

        // Ear comm-pod
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.arc(-4.6, 0.8, 3.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = visor;
        ctx.beginPath();
        ctx.arc(-4.6, 0.8, 1.3, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore(); // head
        ctx.restore(); // character root
    }

    /**
     * Draws clean over-shoulder & chest harness straps physically anchoring the jetpack to the character.
     */
    static drawAttachmentHarness(ctx, charSkinId, jetpackSkinId, att, pose, state, runCycle) {
        if (!att || !att.anchor) return;
        const vChar = this.getVisual(charSkinId, DEFAULT_LOADOUT.character_skin);
        // Atlas characters already have baked straps; draw subtle reinforcement only on vector skins
        if (vChar.useAtlasDefault || vChar.useLegacyAtlas) return;
        const a = att.anchor;
        const strideBob = att.strideBobY || 0;
        const lean = att.bodyLeanRad || 0;

        ctx.save();
        ctx.translate(0, strideBob);
        ctx.rotate(lean);
        ctx.strokeStyle = '#090e18';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.backX + 0.5, a.backY - 4.0);
        ctx.quadraticCurveTo(a.harnessTopX, a.harnessTopY + 1.2, a.harnessBotX + 2.8, a.harnessBotY);
        ctx.stroke();

        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Metallic strap clasp buckle on chest
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(a.harnessBotX + 1.0, a.harnessBotY - 2.0, 2.8, 2.6);
        ctx.restore();
    }

    static drawJetpackFlame(ctx, jetpackId, L, G, animTime) {
        const v = this.getVisual(jetpackId, DEFAULT_LOADOUT.jetpack_skin);
        const outer = v.flameOuter || '#ff7616';
        const inner = v.flameInner || '#ffd63e';
        const core = v.flameCore || '#fffef0';

        // Soft additive nozzle glow tinted to jetpack energy family
        RenderHelpers.drawSoftGlow(ctx, L.nozzleLocalX, L.nozzleLocalY + 3, 24, outer, 'rgba(0,0,0,0)');

        if (v.useLegacyAtlas && spriteManager.isLegacyAtlasReady()) {
            ctx.save();
            ctx.translate(L.flameOriginLocalX, L.flameOriginLocalY);
            ctx.rotate((G.fireLocalAngle || (Math.PI * 0.5 + 0.087266)) - Math.PI * 0.5);
            const flameCol = Math.floor(animTime * 36) % 4;
            spriteManager.drawLegacyFrame(
                ctx,
                'legacy_jet_flame',
                flameCol,
                0,
                -(G.flameOriginTexelX / G.flameTexelWidth) * G.flameDrawW,
                -(G.flameOriginTexelY / G.flameTexelHeight) * G.flameDrawH - 1.5,
                G.flameDrawW,
                G.flameDrawH,
                { smooth: false, composite: 'lighter', alpha: 0.96 }
            );
            ctx.restore();
            return;
        }

        if (v.useAtlasDefault && spriteManager.isAtlasReady()) {
            ctx.save();
            ctx.translate(L.flameOriginLocalX, L.flameOriginLocalY);
            ctx.rotate((G.fireLocalAngle || (Math.PI * 0.5 + 0.087266)) - Math.PI * 0.5);
            const flameCol = Math.floor(animTime * 36) % 4;
            spriteManager.drawFrame(
                ctx,
                'jet_flame',
                flameCol,
                0,
                -(G.flameOriginTexelX / G.flameTexelWidth) * G.flameDrawW,
                -(G.flameOriginTexelY / G.flameTexelHeight) * G.flameDrawH - 1.5,
                G.flameDrawW,
                G.flameDrawH,
                { smooth: true, composite: 'lighter', alpha: 0.95 }
            );
            ctx.restore();
            return;
        }

        // Custom styled nozzle plume anchored at exact (flameOriginLocalX, flameOriginLocalY)
        ctx.save();
        ctx.translate(L.flameOriginLocalX, L.flameOriginLocalY);
        ctx.rotate((G.fireLocalAngle || (Math.PI * 0.5 + 0.087266)) - Math.PI * 0.5);
        ctx.globalCompositeOperation = 'lighter';

        const flicker = 1 + Math.sin(animTime * 48) * 0.15;
        const lenScale = G.flameLenScale !== undefined ? G.flameLenScale : 1.0;
        const len = 30 * flicker * lenScale;
        const w = (v.style === 'laser' ? 6.0 : 9.6) * (0.92 + Math.cos(animTime * 38) * 0.08);

        if (v.style === 'laser') {
            ctx.fillStyle = outer;
            ctx.globalAlpha = 0.65;
            ctx.fillRect(-w * 0.7, 0, w * 1.4, len * 1.15);
            ctx.fillStyle = inner;
            ctx.globalAlpha = 0.95;
            ctx.fillRect(-w * 0.4, 0, w * 0.8, len * 1.05);
            ctx.fillStyle = core;
            ctx.fillRect(-w * 0.18, 0, w * 0.36, len * 0.95);
        } else if (v.style === 'thunder') {
            ctx.strokeStyle = outer;
            ctx.lineWidth = 5.5;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.sin(animTime * 60) * 5.5, len * 0.38);
            ctx.lineTo(-Math.cos(animTime * 55) * 6.5, len * 0.72);
            ctx.lineTo(Math.sin(animTime * 70) * 3.8, len);
            ctx.stroke();
            ctx.strokeStyle = inner;
            ctx.lineWidth = 3.0;
            ctx.stroke();
            ctx.strokeStyle = core;
            ctx.lineWidth = 1.4;
            ctx.stroke();
        } else {
            ctx.fillStyle = outer;
            ctx.globalAlpha = 0.84;
            ctx.beginPath();
            ctx.moveTo(-w * 0.45, 0);
            ctx.lineTo(w * 0.45, 0);
            ctx.lineTo(w, len * 0.34);
            ctx.lineTo(0, len);
            ctx.lineTo(-w, len * 0.34);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = inner;
            ctx.globalAlpha = 0.94;
            ctx.beginPath();
            ctx.moveTo(-w * 0.32, 0);
            ctx.lineTo(w * 0.32, 0);
            ctx.lineTo(w * 0.62, len * 0.30);
            ctx.lineTo(0, len * 0.76);
            ctx.lineTo(-w * 0.62, len * 0.30);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = core;
            ctx.globalAlpha = 1;
            ctx.beginPath();
            ctx.moveTo(-w * 0.18, 0);
            ctx.lineTo(w * 0.18, 0);
            ctx.lineTo(0, len * 0.46);
            ctx.closePath();
            ctx.fill();
        }

        ctx.restore();
    }

    static drawJetpack(ctx, jetpackId, L, animTime, isFiring, att = null) {
        const v = this.getVisual(jetpackId, DEFAULT_LOADOUT.jetpack_skin);

        // 1. Authentic v1.9.1 Mythic Legacy Machine-Gun Jetpack
        if (v.useLegacyAtlas && spriteManager.isLegacyAtlasReady()) {
            const jpCol = isFiring ? Math.floor(animTime * 28) % 4 : Math.floor(animTime * 8) % 4;
            spriteManager.drawLegacyFrame(ctx, 'legacy_jetpack_mg', jpCol, L.row, L.spriteX, L.spriteY, L.spriteW, L.spriteH, { smooth: false });
            return;
        }

        // 2. Default v2.0.0 Atlas Jetpack
        if (v.useAtlasDefault && spriteManager.isAtlasReady()) {
            const jpCol = isFiring ? Math.floor(animTime * 28) % 4 : Math.floor(animTime * 8) % 4;
            spriteManager.drawFrame(ctx, 'jetpack_mg', jpCol, L.row, L.spriteX, L.spriteY, L.spriteW, L.spriteH, { smooth: false });
            return;
        }

        // 3. Data-driven chassis positioned cleanly BEHIND character back (bodyBox + compact integrated nozzle!)
        const jpCfg = this.getJetpackAttachment(jetpackId);
        const nx = L.nozzleLocalX;
        const ny = L.nozzleLocalY;
        const bw = (att && att.bodyBox) ? att.bodyBox.w : (jpCfg.bodyW || 18.5);
        const bh = (att && att.bodyBox) ? att.bodyBox.h : (jpCfg.bodyH || 22.0);
        const bx = (att && att.bodyBox) ? att.bodyBox.x : (nx - bw * 0.5);
        const by = (att && att.bodyBox) ? att.bodyBox.y : (ny - bh - (jpCfg.nozzleDropBelowBody || 5.5));

        const body = v.body || '#4c5e76';
        const hi = v.hi || '#8aa2be';
        const accent = v.accent || '#ffce36';
        const core = v.core || '#00e5ff';
        const ink = '#090e18';

        ctx.save();
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.5;

        // Mounting bracket flange connecting chassis cleanly to character's back spine
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(bx + bw - 2, by + 4, 4.2, bh - 8);
        ctx.strokeRect(bx + bw - 2, by + 4, 4.2, bh - 8);

        if (v.style === 'legacy_industrial') {
            // Mythic Legacy Heavy Industrial Twin-Thruster Rig (riveted olive-steel + hazard stripes + twin rotary pipes)
            ctx.fillStyle = body;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 3);
            else ctx.rect(bx, by, bw, bh);
            ctx.fill();
            ctx.stroke();

            // Riveted upper steel pressure manifold
            ctx.fillStyle = hi;
            ctx.fillRect(bx + 2, by + 2, bw - 4, 5);
            ctx.strokeRect(bx + 2, by + 2, bw - 4, 5);

            // Classic yellow/black hazard warning stripe band
            ctx.fillStyle = accent;
            ctx.fillRect(bx + 1.5, by + 9.5, bw - 3, 5.2);
            ctx.fillStyle = '#111827';
            for (let sx = bx + 3; sx < bx + bw - 3; sx += 5.5) {
                ctx.beginPath();
                ctx.moveTo(sx, by + 14.7);
                ctx.lineTo(sx + 2.5, by + 9.5);
                ctx.lineTo(sx + 4.5, by + 9.5);
                ctx.lineTo(sx + 2.0, by + 14.7);
                ctx.closePath();
                ctx.fill();
            }

            // Pressure gauge + brass valve
            ctx.fillStyle = core;
            ctx.beginPath();
            ctx.arc(bx + 5.5, by + 18.2, 2.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        } else if (v.style === 'quantum') {
            const spin = animTime * (isFiring ? 9 : 3);
            ctx.fillStyle = body;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(bx + 2, by + 1.5, bw - 4, bh - 2.5, 6);
            else ctx.rect(bx + 2, by + 1.5, bw - 4, bh - 2.5);
            ctx.fill();
            ctx.stroke();

            ctx.save();
            ctx.translate(nx, by + bh * 0.5);
            ctx.strokeStyle = accent;
            ctx.lineWidth = 2.1;
            ctx.beginPath();
            ctx.ellipse(0, 0, 11.2, 5.0, Math.sin(spin) * 0.45, 0, Math.PI * 2);
            ctx.stroke();
            ctx.strokeStyle = hi;
            ctx.beginPath();
            ctx.ellipse(0, 0, 10.4, 4.6, -Math.cos(spin) * 0.45, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = core;
            ctx.beginPath();
            ctx.arc(0, 0, 4.1 + Math.sin(animTime * 12) * 0.65, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        } else if (v.style === 'plasma') {
            ctx.fillStyle = body;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 5);
            else ctx.rect(bx, by, bw, bh);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = core;
            ctx.beginPath();
            ctx.arc(nx, by + bh * 0.5, 5.8 + (isFiring ? Math.sin(animTime * 30) * 0.7 : 0), 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = hi;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(bx - 0.5, by + 5);
            ctx.lineTo(bx + bw + 0.5, by + 5);
            ctx.moveTo(bx - 0.5, by + bh - 5);
            ctx.lineTo(bx + bw + 0.5, by + bh - 5);
            ctx.stroke();
        } else if (v.style === 'cryo') {
            for (const dx of [-4.8, 4.8]) {
                ctx.fillStyle = body;
                ctx.beginPath();
                if (ctx.roundRect) ctx.roundRect(nx + dx - 4.3, by, 8.6, bh, 4);
                else ctx.rect(nx + dx - 4.3, by, 8.6, bh);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = hi;
                ctx.fillRect(nx + dx - 2.3, by + 3.5, 2.8, bh - 7);
                ctx.fillStyle = core;
                ctx.fillRect(nx + dx - 3.2, by + 9, 6.4, 3.8);
            }
        } else if (v.style === 'thunder') {
            ctx.fillStyle = body;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(bx + 1, by + 2.5, bw - 2, bh - 2.5, 4);
            else ctx.rect(bx + 1, by + 2.5, bw - 2, bh - 2.5);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = hi;
            for (let ry = 0; ry < 3; ry++) {
                ctx.fillRect(bx - 0.5, by + 5 + ry * 5.2, bw + 1, 2.3);
            }
            ctx.fillStyle = accent;
            ctx.beginPath();
            ctx.arc(nx - 4.5, by + 1, 3.0, 0, Math.PI * 2);
            ctx.arc(nx + 4.5, by + 1, 3.0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            if (isFiring || Math.sin(animTime * 14) > 0.3) {
                ctx.strokeStyle = '#e0f2fe';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(nx - 4.5, by + 1);
                ctx.lineTo(nx, by - 2.8 + Math.sin(animTime * 50) * 1.8);
                ctx.lineTo(nx + 4.5, by + 1);
                ctx.stroke();
            }
        } else if (v.style === 'laser') {
            ctx.fillStyle = body;
            ctx.beginPath();
            ctx.moveTo(nx - 9.2, by + 3.5);
            ctx.lineTo(nx, by - 2.8);
            ctx.lineTo(nx + 9.2, by + 3.5);
            ctx.lineTo(nx + 8.4, by + bh);
            ctx.lineTo(nx - 8.4, by + bh);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = accent;
            ctx.fillRect(nx - 1.8, by + 2, 3.6, bh - 4);
            ctx.fillStyle = core;
            ctx.fillRect(nx - 6.4, by + 8, 2.8, 7.5);
            ctx.fillRect(nx + 3.6, by + 8, 2.8, 7.5);
        } else if (v.style === 'inferno') {
            ctx.fillStyle = body;
            ctx.beginPath();
            ctx.moveTo(bx - 1.5, by + 2.5);
            ctx.lineTo(bx + bw + 0.5, by);
            ctx.lineTo(bx + bw, by + bh);
            ctx.lineTo(bx, by + bh);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = accent;
            ctx.fillRect(bx + 2, by + 4.5, bw - 4, 2.8);
            ctx.fillRect(bx + 2, by + 10.5, bw - 4, 2.8);
            ctx.fillStyle = core;
            ctx.fillRect(bx + 3.5, by + 15.8, bw - 7, 2.8);
        } else {
            // Golden propulsion & stylized turbine chassis
            ctx.fillStyle = body;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 5);
            else ctx.rect(bx, by, bw, bh);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = hi;
            ctx.fillRect(bx + 2.2, by + 2.8, 4.5, bh - 5.6);
            ctx.fillStyle = accent;
            ctx.fillRect(bx + 1, by + bh * 0.42, bw - 2, 4.8);
            ctx.fillStyle = core;
            ctx.beginPath();
            ctx.arc(nx, by + 5.8, 3.0, 0, Math.PI * 2);
            ctx.fill();
        }

        // Compact flared thruster nozzle terminating EXACTLY at (nx, ny)
        const nozTop = by + bh - 0.8;
        const nozH = Math.max(3.5, ny - nozTop);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.4;
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.moveTo(nx - 4.4, nozTop);
        ctx.lineTo(nx + 4.4, nozTop);
        ctx.lineTo(nx + 5.8, ny);
        ctx.lineTo(nx - 5.8, ny);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isFiring ? (v.muzzleColor || '#ffe082') : hi;
        ctx.fillRect(nx - 5.6, ny - 2.6, 11.2, 2.8);
        ctx.strokeRect(nx - 5.6, ny - 2.6, 11.2, 2.8);

        ctx.restore();
    }

    static spawnTrailParticle(particleSystem, trailId, x, y, animTime) {
        if (!particleSystem || typeof particleSystem.spawn !== 'function') return;
        const v = this.getVisual(trailId, DEFAULT_LOADOUT.trail_effect);
        const colors = v.colors || ['#00e5ff', '#ffffff'];
        const count = v.rate || 1;
        for (let i = 0; i < count; i++) {
            const col = colors[(Math.floor(animTime * 24) + i) % colors.length];
            const vx = -110 - Math.random() * 85;
            const vy = 45 + (Math.random() - 0.5) * 65;
            const p = particleSystem.spawn(
                x + (Math.random() - 0.5) * 6,
                y + (Math.random() - 0.5) * 4,
                vx,
                vy,
                0.26 + Math.random() * 0.14,
                v.size || 3.2,
                col,
                v.shape === 'diamond' ? -25 : 40,
                v.shape || 'circle'
            );
            if (p && (v.shape === 'diamond' || v.shape === 'star')) {
                p.rotation = Math.random() * Math.PI;
                p.spin = (Math.random() > 0.5 ? 1 : -1) * 7;
            }
        }
    }

    static drawNpc(ctx, npcPackId, scientist, dir, pose) {
        const v = this.getVisual(npcPackId, DEFAULT_LOADOUT.npc_pack);

        // Authentic v1.9.1 Mythic Legacy Lab Scientists (exact 1:1 Mortar composition & ground alignment)
        if (v.useLegacyAtlas && spriteManager.isLegacyAtlasReady()) {
            const effVariant = (v.legacyNpcVariant !== undefined) ? v.legacyNpcVariant : (scientist.variant % 2);
            const isTall = (effVariant === 1);
            const bodyReg = isTall ? 'legacy_sci_body2' : 'legacy_sci_body1';
            const headReg = isTall ? 'legacy_sci_head2' : 'legacy_sci_head1';
            const flipX = dir < 0;
            const isMoving = scientist.state === 'WALK' || scientist.state === 'PANIC_FLEE';
            const bobY = isMoving ? Math.abs(Math.sin(scientist.animTime * (scientist.state === 'PANIC_FLEE' ? 12 : 9))) * -1.2 : 0;
            // Native 32x32 1:1 body+head composition (Worker::Draw): feet align strictly to y=0, zero flipX drift
            const spriteSize = 38;
            const pxScale = spriteSize / 32;
            const footBaselinePx = isTall ? 31.0 : 30.0;
            const headDeltaPx = scientist.state === 'COWER' ? -6.5 : (isTall ? -15.5 : -13.5);
            const bodyY = -footBaselinePx * pxScale + bobY;
            const headY = bodyY + headDeltaPx * pxScale;
            const dx = -spriteSize * 0.5;
            spriteManager.drawLegacyFrame(ctx, bodyReg, pose.col, pose.bodyRow, dx, bodyY, spriteSize, spriteSize, { flipX, smooth: false });
            spriteManager.drawLegacyFrame(ctx, headReg, pose.col, pose.headRow, dx, headY, spriteSize, spriteSize, { flipX, smooth: false });
            return;
        }

        if (v.useAtlasDefault && spriteManager.isAtlasReady()) {
            const bodyReg = (scientist.variant % 2 === 0) ? 'sci_body1' : 'sci_body2';
            const headReg = (scientist.variant % 2 === 0) ? 'sci_head1' : 'sci_head2';
            const flipX = dir < 0;
            const isMoving = scientist.state === 'WALK' || scientist.state === 'PANIC_FLEE';
            const bobY = isMoving ? Math.abs(Math.sin(scientist.animTime * (scientist.state === 'PANIC_FLEE' ? 15 : 7.5))) * -1.5 : 0;
            const spriteSize = 38;
            const bodyY = scientist.state === 'COWER' ? -32 : -36 + bobY;
            spriteManager.drawFrame(ctx, bodyReg, pose.col, pose.bodyRow, -spriteSize * 0.5, bodyY, spriteSize, spriteSize, { flipX, smooth: false });
            const headSize = 34;
            const headY = scientist.state === 'COWER' ? -38 : -46 + bobY * 1.05;
            const headX = -headSize * 0.5 + (flipX ? -1 : 1);
            spriteManager.drawFrame(ctx, headReg, pose.col, pose.headRow, headX, headY, headSize, headSize, { flipX, smooth: false });
            return;
        }

        // Original stylized silhouettes for Industrial Crew, Security Unit, and Experimental Robots
        const ink = '#090e18';
        const isPanic = scientist.state === 'PANIC_FLEE' || scientist.state === 'ALERT';
        const isCower = scientist.state === 'COWER';
        const stride = Math.sin(scientist.animTime * (isPanic ? 22 : 9)) * (isPanic ? 7.5 : 4.2);

        ctx.save();
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.5;

        if (isCower) {
            ctx.fillStyle = v.coat || '#d97706';
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(-10, -18, 20, 14, 5);
            else ctx.rect(-10, -18, 20, 14);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = v.helm || '#facc15';
            ctx.beginPath();
            ctx.arc(dir * 2, -20, 6.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
            return;
        }

        if (v.style === 'robot') {
            ctx.fillStyle = v.pants || '#475569';
            ctx.fillRect(-5 + stride * 0.45, -13, 4.5, 13);
            ctx.strokeRect(-5 + stride * 0.45, -13, 4.5, 13);
            ctx.fillRect(1 - stride * 0.45, -13, 4.5, 13);
            ctx.strokeRect(1 - stride * 0.45, -13, 4.5, 13);

            ctx.fillStyle = v.coat || '#94a3b8';
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(-8.5, -30, 17, 18, 4);
            else ctx.rect(-8.5, -30, 17, 18);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = v.accent || '#00ffd5';
            ctx.beginPath();
            ctx.arc(0, -21, 3.2, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = v.helm || '#cbd5e1';
            ctx.beginPath();
            ctx.arc(0, -36, 7.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#090e18';
            ctx.fillRect(dir > 0 ? 0 : -6.5, -38.5, 6.5, 4.5);
            ctx.fillStyle = isPanic ? '#ff3850' : (v.accent || '#00ffd5');
            ctx.fillRect(dir > 0 ? 1 : -5.5, -37.5, 4.5, 2.5);
            ctx.beginPath();
            ctx.moveTo(0, -43);
            ctx.lineTo(0, -47);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(0, -48, 1.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            return;
        }

        ctx.fillStyle = v.pants || '#334155';
        ctx.fillRect(-5 + stride * 0.55, -13, 4.5, 13);
        ctx.strokeRect(-5 + stride * 0.55, -13, 4.5, 13);
        ctx.fillRect(1 - stride * 0.55, -13, 4.5, 13);
        ctx.strokeRect(1 - stride * 0.55, -13, 4.5, 13);

        ctx.fillStyle = v.coat || '#d97706';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-8, -30, 16, 18, 3);
        else ctx.rect(-8, -30, 16, 18);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = v.accent || '#fde047';
        ctx.fillRect(-7.5, -24, 15, 3.5);
        if (isPanic) {
            ctx.strokeStyle = v.coat || '#d97706';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(-7, -26);
            ctx.lineTo(-12, -36);
            ctx.moveTo(7, -26);
            ctx.lineTo(12, -36);
            ctx.stroke();
            ctx.strokeStyle = ink;
            ctx.lineWidth = 1.5;
        }

        ctx.fillStyle = '#f2caa8';
        ctx.beginPath();
        ctx.arc(0, -36, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = v.helm || '#facc15';
        ctx.beginPath();
        ctx.arc(0, -37.5, 7.2, Math.PI, Math.PI * 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (v.style === 'industrial') {
            ctx.fillRect(-8.5, -38.5, 17, 2.2);
        } else if (v.style === 'security') {
            ctx.fillStyle = v.accent || '#ff3850';
            ctx.fillRect(dir > 0 ? 1 : -6.5, -37.5, 5.5, 3);
        }

        ctx.restore();
    }

    static drawVictoryOverlay(ctx, victoryId, boxX, boxY, boxW, boxH, animTime, opts = null) {
        const v = this.getVisual(victoryId, DEFAULT_LOADOUT.victory_effect);
        if (!v) return;
        const insideBounds = Boolean(opts && opts.insideBounds);
        if (v.fx === 'none') {
            if (!insideBounds) return;
            ctx.save();
            ctx.strokeStyle = v.frameColor || '#314566';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(boxX + 4, boxY + 4, boxW - 8, boxH - 8);
            ctx.strokeStyle = v.accent || '#ffcc00';
            ctx.lineWidth = 2;
            const c = 10;
            ctx.beginPath();
            ctx.moveTo(boxX + 4, boxY + 4 + c); ctx.lineTo(boxX + 4, boxY + 4); ctx.lineTo(boxX + 4 + c, boxY + 4);
            ctx.moveTo(boxX + boxW - 4 - c, boxY + 4); ctx.lineTo(boxX + boxW - 4, boxY + 4); ctx.lineTo(boxX + boxW - 4, boxY + 4 + c);
            ctx.moveTo(boxX + 4, boxY + boxH - 4 - c); ctx.lineTo(boxX + 4, boxY + boxH - 4); ctx.lineTo(boxX + 4 + c, boxY + boxH - 4);
            ctx.moveTo(boxX + boxW - 4 - c, boxY + boxH - 4); ctx.lineTo(boxX + boxW - 4, boxY + boxH - 4); ctx.lineTo(boxX + boxW - 4, boxY + boxH - 4 - c);
            ctx.stroke();
            ctx.restore();
            return;
        }

        ctx.save();
        const cx = boxX + boxW * 0.5;
        const cy = boxY + boxH * 0.5;

        if (v.fx === 'rays') {
            ctx.translate(cx, cy);
            ctx.rotate(animTime * 0.35);
            for (let i = 0; i < 12; i++) {
                ctx.rotate((Math.PI * 2) / 12);
                ctx.fillStyle = 'rgba(253, 224, 71, 0.08)';
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.lineTo(-18, -220);
                ctx.lineTo(18, -220);
                ctx.closePath();
                ctx.fill();
            }
        } else if (v.fx === 'shards') {
            for (let i = 0; i < 16; i++) {
                const px = boxX + ((i * 53 + animTime * 28) % boxW);
                const py = boxY + ((i * 37 + animTime * 46) % boxH);
                ctx.fillStyle = i % 2 === 0 ? 'rgba(0, 229, 255, 0.55)' : 'rgba(0, 255, 204, 0.55)';
                ctx.save();
                ctx.translate(px, py);
                ctx.rotate(animTime * 3 + i);
                ctx.fillRect(-3.5, -1.5, 7, 3);
                ctx.restore();
            }
        } else if (v.fx === 'crown') {
            const bob = Math.sin(animTime * 3.2) * 3;
            const cyTop = insideBounds ? (boxY + Math.min(24, boxH * 0.34) + bob * 0.5) : (boxY - 12 + bob);
            RenderHelpers.drawSoftGlow(ctx, cx, cyTop, 36, 'rgba(251, 191, 36, 0.32)', 'rgba(192, 132, 252, 0)');
            ctx.fillStyle = '#fbbf24';
            ctx.strokeStyle = '#c084fc';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(cx - 22, cyTop + 8);
            ctx.lineTo(cx - 26, cyTop - 8);
            ctx.lineTo(cx - 10, cyTop);
            ctx.lineTo(cx, cyTop - 14);
            ctx.lineTo(cx + 10, cyTop);
            ctx.lineTo(cx + 26, cyTop - 8);
            ctx.lineTo(cx + 22, cyTop + 8);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else if (v.fx === 'legacy_archive') {
            // Mythic Legacy Archive golden-crimson retro scanlines + archival crest chevron wings
            ctx.strokeStyle = 'rgba(255, 71, 126, 0.24)';
            ctx.lineWidth = 1;
            for (let sy = boxY + 4; sy < boxY + boxH - 4; sy += 6) {
                ctx.beginPath();
                ctx.moveTo(boxX + 4, sy);
                ctx.lineTo(boxX + boxW - 4, sy);
                ctx.stroke();
            }
            const pulse = 0.55 + Math.sin(animTime * 4) * 0.25;
            RenderHelpers.drawSoftGlow(ctx, cx, cy, 46, `rgba(255, 71, 126, ${pulse * 0.42})`, 'rgba(251, 191, 36, 0)');
            // Winged archival emblem framing the center
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(cx - 42, cy - 12);
            ctx.lineTo(cx - 22, cy);
            ctx.lineTo(cx - 42, cy + 12);
            ctx.moveTo(cx + 42, cy - 12);
            ctx.lineTo(cx + 22, cy);
            ctx.lineTo(cx + 42, cy + 12);
            ctx.stroke();
            ctx.strokeStyle = '#ff477e';
            ctx.lineWidth = 1.6;
            ctx.strokeRect(boxX + 3, boxY + 3, boxW - 6, boxH - 6);
        }
        ctx.restore();
    }

    /**
     * Live real-time in-engine preview renderer for the Shop & Loadout screens.
     * Uses the EXACT same resolveAttachmentTransform() hierarchy as live gameplay!
     */
    static renderLivePreview(ctx, rect, loadout, previewItem, animTime) {
        const effective = { ...DEFAULT_LOADOUT, ...(loadout || {}) };
        if (previewItem && previewItem.category && previewItem.itemId) {
            effective[previewItem.category] = previewItem.itemId;
        }

        ctx.save();
        RenderHelpers.roundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, 8);
        ctx.clip();

        // 1. Live Environment Theme Backdrop
        const env = this.getVisual(effective.environment_theme, DEFAULT_LOADOUT.environment_theme);
        const bgGrad = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
        bgGrad.addColorStop(0, env.farTop || '#0a101d');
        bgGrad.addColorStop(0.55, env.farMid || '#111b2e');
        bgGrad.addColorStop(1, env.farBot || '#0c1525');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

        if (env.starfield) {
            ctx.fillStyle = 'rgba(224, 231, 255, 0.7)';
            for (let s = 0; s < 18; s++) {
                const sx = rect.x + ((s * 47 + Math.floor(animTime * 14)) % Math.max(1, Math.floor(rect.w)));
                const sy = rect.y + 12 + ((s * 29) % Math.max(1, Math.floor(rect.h * 0.55)));
                ctx.fillRect(sx, sy, (s % 3 === 0) ? 2 : 1.2, (s % 3 === 0) ? 2 : 1.2);
            }
        }

        const scrollX = (animTime * 55) % 120;
        for (let px = rect.x - scrollX; px < rect.x + rect.w + 40; px += 120) {
            ctx.fillStyle = env.pillarDark || '#121a29';
            ctx.fillRect(px, rect.y, 18, rect.h);
            ctx.fillStyle = env.pillarLight || '#2b3c57';
            ctx.fillRect(px + 2, rect.y, 4, rect.h);
            ctx.fillStyle = env.lightCone || 'rgba(130, 225, 255, 0.12)';
            ctx.beginPath();
            ctx.moveTo(px + 48, rect.y);
            ctx.lineTo(px + 84, rect.y);
            ctx.lineTo(px + 106, rect.y + rect.h - 24);
            ctx.lineTo(px + 26, rect.y + rect.h - 24);
            ctx.closePath();
            ctx.fill();
        }

        const floorY = rect.y + rect.h - 24;
        ctx.fillStyle = env.floorTop || '#27354d';
        ctx.fillRect(rect.x, floorY, rect.w, 24);
        ctx.fillStyle = env.floorBot || '#0b101b';
        ctx.fillRect(rect.x, floorY + 8, rect.w, 16);
        const stripScroll = (animTime * 90) % 72;
        ctx.fillStyle = env.floorStrip || '#ffbe30';
        for (let fx = rect.x - stripScroll; fx < rect.x + rect.w + 40; fx += 72) {
            ctx.fillRect(fx, floorY + 10, 34, 4);
        }

        const focusCat = previewItem ? previewItem.category : 'character_skin';

        if (focusCat === 'npc_pack') {
            const npcVis = this.getVisual(effective.npc_pack, DEFAULT_LOADOUT.npc_pack);
            const soloVariant = npcVis && npcVis.legacyNpcVariant !== undefined ? npcVis.legacyNpcVariant : null;
            const npc1 = { variant: soloVariant !== null ? soloVariant : 0, state: 'WALK', animTime };
            const npc2 = { variant: soloVariant !== null ? soloVariant : 1, state: 'PANIC_FLEE', animTime: animTime + 0.35 };
            const npcScale = Math.min(1.42, Math.max(1.05, (rect.h - 32) / 74));
            ctx.save();
            ctx.translate(rect.x + rect.w * 0.34, floorY);
            ctx.scale(npcScale, npcScale);
            this.drawNpc(ctx, effective.npc_pack, npc1, 1, { bodyRow: 0, headRow: 0, col: Math.floor(animTime * 9) % 4 });
            ctx.restore();

            ctx.save();
            ctx.translate(rect.x + rect.w * 0.68, floorY);
            ctx.scale(npcScale, npcScale);
            this.drawNpc(ctx, effective.npc_pack, npc2, -1, { bodyRow: 1, headRow: 1, col: Math.floor(animTime * 12) % 4 });
            ctx.restore();
        } else {
            const bob = Math.sin(animTime * 3.6) * 4.5;
            const cx = rect.x + rect.w * 0.56;
            const cy = rect.y + rect.h * 0.44 + bob;
            const scale = Math.min(1.38, Math.max(0.95, rect.h / 128));

            const att = this.resolveAttachmentTransform(effective.character_skin, effective.jetpack_skin, {
                state: 'THRUSTING',
                isFiring: true,
                runCycle: animTime * 10,
                jetpackRecoilY: Math.sin(animTime * 45) * 0.6,
                jetpackLagY: Math.cos(animTime * 3.6) * 0.9,
                visualLean: -0.05 + Math.sin(animTime * 3.6) * 0.03,
                row: 1
            });
            const L = att.layout;

            // Live flight trail streaming from resolved nozzle position
            const trailV = this.getVisual(effective.trail_effect, DEFAULT_LOADOUT.trail_effect);
            const tCols = trailV.colors || ['#00e5ff', '#ffffff'];
            const trailOriginX = cx + L.nozzleLocalX * scale;
            const trailOriginY = cy + (L.nozzleLocalY + 4) * scale;
            for (let i = 0; i < 14; i++) {
                const age = ((animTime * 2.2 + i / 14) % 1);
                const px = trailOriginX - age * rect.w * 0.42;
                const py = trailOriginY + Math.sin(age * 9 + i) * 6.5 + age * 12;
                const sz = (trailV.size || 3.4) * (1 - age * 0.65) * scale * 0.85;
                ctx.save();
                ctx.globalAlpha = Math.max(0, 1 - age);
                ctx.fillStyle = tCols[i % tCols.length];
                ctx.strokeStyle = tCols[i % tCols.length];
                if (trailV.shape === 'ring') {
                    ctx.lineWidth = 1.6;
                    ctx.beginPath();
                    ctx.arc(px, py, Math.max(1.5, sz * 1.15), 0, Math.PI * 2);
                    ctx.stroke();
                } else if (trailV.shape === 'diamond') {
                    ctx.translate(px, py);
                    ctx.rotate(Math.PI * 0.25 + animTime * 3);
                    ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
                } else if (trailV.shape === 'bolt') {
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.moveTo(px + 6, py - 3);
                    ctx.lineTo(px, py + 2);
                    ctx.lineTo(px - 6, py - 2);
                    ctx.stroke();
                } else {
                    ctx.beginPath();
                    ctx.arc(px, py, Math.max(1.2, sz), 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.restore();
            }

            // Protagonist + Jetpack with unified data-driven attachment hierarchy
            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(scale, scale);

            const flameGeom = {
                fireLocalAngle: L.dirLocalAngle,
                flameTexelWidth: 32, flameTexelHeight: 64,
                flameOriginTexelX: 14.5, flameOriginTexelY: 2.0,
                flameDrawW: 24, flameDrawH: 38
            };
            const pose = { row: 1, col: Math.floor(animTime * 14) % 4 };
            this.drawJetpackFlame(ctx, effective.jetpack_skin, L, flameGeom, animTime);
            this.drawJetpack(ctx, effective.jetpack_skin, L, animTime, true, att);
            this.drawCharacter(ctx, effective.character_skin, pose, 'THRUSTING', animTime, animTime * 10, false, att);
            this.drawAttachmentHarness(ctx, effective.character_skin, effective.jetpack_skin, att, pose, 'THRUSTING', animTime * 10);
            ctx.restore();
        }

        if (focusCat === 'victory_effect') {
            this.drawVictoryOverlay(ctx, effective.victory_effect, rect.x + 8, rect.y + 18, rect.w - 16, rect.h - 24, animTime, { insideBounds: true });
        }

        ctx.restore();
    }
}
