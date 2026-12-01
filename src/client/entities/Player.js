import { CONSTANTS } from '../config/constants.js';
import { spriteManager } from '../engine/SpriteManager.js';
import { RenderHelpers } from '../engine/RenderHelpers.js';
import { CosmeticRenderer } from '../engine/CosmeticRenderer.js';
import { DEFAULT_LOADOUT } from '../../shared/CosmeticCatalog.js';
import { WeaponRegistry } from '../systems/WeaponRegistry.js';

export const PlayerState = {
    RUNNING: 'RUNNING',
    THRUSTING: 'THRUSTING',
    FALLING: 'FALLING',
    DEAD_SLIDING: 'DEAD_SLIDING',
    FINAL_REST: 'FINAL_REST'
};

export class Player {
    constructor() {
        this.reset();
    }
    
    reset() {
        this.x = CONSTANTS.PLAYER_X;
        this.y = CONSTANTS.FLOOR_Y - CONSTANTS.PLAYER_HEIGHT;
        this.vy = 0;
        this.vxDeath = 0;
        this.state = PlayerState.RUNNING;
        this.width = CONSTANTS.PLAYER_WIDTH;
        this.height = CONSTANTS.PLAYER_HEIGHT;
        
        // Animation timers
        this.runCycle = 0;
        this.animTime = 0;
        this.landAnimTimer = 0;
        this.deathAnimTimer = 0;
        this.deathCause = 'generic';
        this.bulletTimer = 0;
        this.stepTimer = 0;
        this.landSoundPlayed = false;
        this.rotation = 0;
        this.isDead = false;
        this.isFiring = false;
        this.weaponSpinPhase = 0;
        this._casingToggle = false;
        this.jetpackRecoilY = 0;
        // Strictly visual-only animation polish state (never alters deterministic physics or SimulationCore)
        this.visualLean = 0;
        this.jetpackLagY = 0;
        this.breathPhase = 0;
    }

    /**
     * Jetpack sprite row used for the current pose (single source of truth for render + weapon geometry).
     * Row 1 = firing, Row 2 = airborne idle, Row 0 = carried while running.
     */
    getJetpackRow() {
        if (this.isFiring) return 1;
        if (this.state === PlayerState.FALLING) return 2;
        return 0;
    }

    /**
     * Player-local jetpack layout derived ONLY from Player.JETPACK_GEOMETRY.
     * The sprite box, exhaust nozzle, projectile muzzle and flame origin all come from here,
     * so rendering, projectile spawning and effects can never drift apart.
     */
    getJetpackLocalLayout() {
        const G = Player.JETPACK_GEOMETRY;
        const row = this.getJetpackRow();
        const bobY = this.state === PlayerState.RUNNING ? Math.abs(Math.sin(this.runCycle)) * -0.9 : 0;
        const dy = bobY + (this.jetpackRecoilY || 0);
        const spriteX = G.spriteOffsetX;
        const spriteY = G.spriteOffsetY + dy;
        const nz = G.rowNozzleTexels[row] || G.rowNozzleTexels[0];
        const nozzleLocalX = spriteX + (nz.u / G.spriteWidth) * G.drawW;
        const nozzleLocalY = spriteY + (nz.v / G.spriteHeight) * G.drawH;
        const dirLocalAngle = G.fireLocalAngle;
        return {
            row,
            spriteX,
            spriteY,
            spriteW: G.drawW,
            spriteH: G.drawH,
            nozzleLocalX,
            nozzleLocalY,
            muzzleLocalX: nozzleLocalX,
            muzzleLocalY: nozzleLocalY,
            flameOriginLocalX: nozzleLocalX,
            flameOriginLocalY: nozzleLocalY,
            mountLocalX: nozzleLocalX - Math.cos(dirLocalAngle) * G.barrelLength,
            mountLocalY: nozzleLocalY - Math.sin(dirLocalAngle) * G.barrelLength,
            casingLocalX: spriteX + (G.casingPortTexelX / G.spriteWidth) * G.drawW,
            casingLocalY: spriteY + (G.casingPortTexelY / G.spriteHeight) * G.drawH,
            dirLocalAngle
        };
    }

    /**
     * Converts coordinates in player-local space (origin at player rotation pivot
     * center `(x + width / 2, y + height / 2)`) into world-space coordinates.
     */
    localToWorld(lx, ly) {
        const cx = this.x + this.width * 0.5;
        const cy = this.y + this.height * 0.5;
        const cos = Math.cos(this.rotation);
        const sin = Math.sin(this.rotation);
        return {
            x: cx + lx * cos - ly * sin,
            y: cy + lx * sin + ly * cos
        };
    }

    /**
     * Single source of truth for the jetpack-mounted rotary machine gun transform.
     * No-argument calls preserve canonical Player.JETPACK_GEOMETRY layout verbatim;
     * loadout-aware calls resolve the exact cosmetic attachment nozzle so muzzle, flame,
     * trail particles, and shell casings stay locked to every character × jetpack combination.
     */
    getWeaponTransform(loadout = null) {
        let L = this.getJetpackLocalLayout();
        if (loadout && CosmeticRenderer && typeof CosmeticRenderer.resolveAttachmentTransform === 'function') {
            const charSkinId = loadout.character_skin || DEFAULT_LOADOUT.character_skin;
            const jetpackSkinId = loadout.jetpack_skin || DEFAULT_LOADOUT.jetpack_skin;
            const att = CosmeticRenderer.resolveAttachmentTransform(charSkinId, jetpackSkinId, {
                state: this.state,
                isFiring: this.isFiring,
                runCycle: this.runCycle,
                jetpackRecoilY: this.jetpackRecoilY || 0,
                jetpackLagY: this.jetpackLagY || 0,
                visualLean: this.visualLean || 0,
                row: this.getJetpackRow()
            });
            L = att.layout;
        }
        const mountLocalX = L.mountLocalX;
        const mountLocalY = L.mountLocalY;
        const dirLocalAngle = L.dirLocalAngle;
        const muzzleLocalX = L.muzzleLocalX;
        const muzzleLocalY = L.muzzleLocalY;

        const mountWorld = this.localToWorld(mountLocalX, mountLocalY);
        const muzzleWorld = this.localToWorld(muzzleLocalX, muzzleLocalY);
        const casingWorld = this.localToWorld(L.casingLocalX, L.casingLocalY);
        const fireAngle = dirLocalAngle + this.rotation;
        const spriteCorners = [
            this.localToWorld(L.spriteX, L.spriteY),
            this.localToWorld(L.spriteX + L.spriteW, L.spriteY),
            this.localToWorld(L.spriteX + L.spriteW, L.spriteY + L.spriteH),
            this.localToWorld(L.spriteX, L.spriteY + L.spriteH)
        ];

        return {
            nozzleX: muzzleWorld.x,
            nozzleY: muzzleWorld.y,
            flameOriginX: muzzleWorld.x,
            flameOriginY: muzzleWorld.y,
            spriteLocalBox: { x: L.spriteX, y: L.spriteY, w: L.spriteW, h: L.spriteH },
            spriteCorners,
            pivotX: this.x + this.width * 0.5,
            pivotY: this.y + this.height * 0.5,
            rotation: this.rotation,
            mountLocalX,
            mountLocalY,
            muzzleLocalX,
            muzzleLocalY,
            dirLocalAngle,
            barrelLength: Player.JETPACK_GEOMETRY.barrelLength,
            mountX: mountWorld.x,
            mountY: mountWorld.y,
            muzzleX: muzzleWorld.x,
            muzzleY: muzzleWorld.y,
            casingX: casingWorld.x,
            casingY: casingWorld.y,
            fireAngle,
            dirX: Math.cos(fireAngle),
            dirY: Math.sin(fireAngle)
        };
    }
    
    kill(worldScrollSpeed, cause = 'generic') {
        if (this.isDead) return;
        this.isDead = true;
        this.isFiring = false;
        this.deathCause = cause || 'generic';
        this.deathAnimTimer = 0;
        this.state = PlayerState.DEAD_SLIDING;
        this.vxDeath = worldScrollSpeed * CONSTANTS.DEATH_VX_RETENTION;
        this.vy = -260.0; // Knockback pop
    }
    
    update(dt, isThrusting, particleSystem, audioManager, projectileManager = null, loadout = null) {
        this.animTime += dt;
        if (this.landAnimTimer > 0) {
            this.landAnimTimer = Math.max(0, this.landAnimTimer - dt);
        }

        if (this.state === PlayerState.DEAD_SLIDING) {
            this.deathAnimTimer += dt;
            // Death ragdoll tumble and ground slide
            this.vy += CONSTANTS.DEATH_GRAVITY * dt;
            this.y += this.vy * dt;
            this.rotation += 10.0 * dt;
            
            // Ground collision during death
            if (this.y >= CONSTANTS.FLOOR_Y - this.height) {
                this.y = CONSTANTS.FLOOR_Y - this.height;
                if (Math.abs(this.vy) > 80) {
                    this.vy = -this.vy * CONSTANTS.DEATH_BOUNCE_DAMP;
                    particleSystem.spawnGroundHit(this.x, CONSTANTS.FLOOR_Y);
                    if (audioManager && audioManager.playPlayerSlide) {
                        audioManager.playPlayerSlide();
                    }
                } else {
                    this.vy = 0;
                }
                
                // Friction
                if (this.vxDeath > 0) {
                    this.vxDeath = Math.max(0, this.vxDeath + CONSTANTS.DEATH_FRICTION * dt);
                    particleSystem.spawnGroundHit(this.x + 10, CONSTANTS.FLOOR_Y);
                } else {
                    this.state = PlayerState.FINAL_REST;
                    this.rotation = Math.PI / 2; // Flat on floor
                }
            }
            return;
        }
        
        if (this.state === PlayerState.FINAL_REST) {
            this.deathAnimTimer += dt;
            return;
        }
        
        const wasAirborne = (this.state === PlayerState.FALLING || this.state === PlayerState.THRUSTING);
        
        // Flight physics
        const ay = isThrusting ? CONSTANTS.JETPACK_THRUST : CONSTANTS.GRAVITY;
        this.vy = Math.max(
            CONSTANTS.MAX_UPWARD_VELOCITY,
            Math.min(CONSTANTS.MAX_DOWNWARD_VELOCITY, this.vy + ay * dt)
        );
        this.y += this.vy * dt;
        
        // Floor interaction
        if (this.y >= CONSTANTS.FLOOR_Y - this.height) {
            this.y = CONSTANTS.FLOOR_Y - this.height;
            this.vy = Math.min(0, this.vy);
            this.state = isThrusting ? PlayerState.THRUSTING : PlayerState.RUNNING;
            this.rotation = 0;
            if (!isThrusting) {
                if (wasAirborne) {
                    this.landAnimTimer = 0.14;
                    if (audioManager && audioManager.playPlayerLand) {
                        audioManager.playPlayerLand();
                    }
                }
                this.stepTimer += dt;
                if (this.stepTimer >= 0.19) {
                    this.stepTimer = 0;
                    if (audioManager && audioManager.playFootstep) {
                        audioManager.playFootstep();
                    }
                }
            } else {
                this.stepTimer = 0;
            }
        } else if (this.y <= CONSTANTS.CEILING_Y) {
            // Ceiling interaction
            this.y = CONSTANTS.CEILING_Y;
            this.vy = Math.max(0, this.vy);
            this.state = isThrusting ? PlayerState.THRUSTING : PlayerState.FALLING;
            this.rotation = 0;
            this.stepTimer = 0;
            particleSystem.spawnGroundHit(this.x + 10, CONSTANTS.CEILING_Y);
        } else {
            this.state = isThrusting ? PlayerState.THRUSTING : PlayerState.FALLING;
            this.stepTimer = 0;
            // Slight tilt based on vertical speed
            this.rotation = (this.vy / CONSTANTS.MAX_DOWNWARD_VELOCITY) * 0.15;
        }
        
        // Handle jetpack firing effects & visual-only animation stabilization (zero physics mutation)
        this.breathPhase = (this.breathPhase || 0) + dt * 3.8;
        const targetLean = this.state === PlayerState.RUNNING
            ? 0.055
            : (this.state === PlayerState.THRUSTING ? -0.05 + (this.vy / CONSTANTS.MAX_DOWNWARD_VELOCITY) * 0.04 : 0.09);
        this.visualLean = (this.visualLean || 0) + (targetLean - (this.visualLean || 0)) * Math.min(1, dt * 11);
        const targetLagY = this.state === PlayerState.RUNNING
            ? Math.sin(this.runCycle * 2 - 0.6) * 0.65
            : Math.max(-2.2, Math.min(2.2, -(this.vy / CONSTANTS.MAX_DOWNWARD_VELOCITY) * 1.8));
        this.jetpackLagY = (this.jetpackLagY || 0) + (targetLagY - (this.jetpackLagY || 0)) * Math.min(1, dt * 12);

        this.jetpackRecoilY = isThrusting ? Math.sin(this.animTime * 75) * 0.85 : 0;
        if (isThrusting) {
            this.isFiring = true;
            this.weaponSpinPhase = (this.weaponSpinPhase + dt * 28.0) % (Math.PI * 2);
            const jetpackId = (loadout && loadout.jetpack_skin) || DEFAULT_LOADOUT.jetpack_skin;
            const weaponProfile = WeaponRegistry.getForJetpack(jetpackId);
            if (audioManager && audioManager.startThrust) {
                audioManager.startThrust(weaponProfile.soundProfile);
            }
            this.bulletTimer += dt;
            const interval = weaponProfile.fireIntervalSec || 0.025;
            if (this.bulletTimer >= interval) {
                this.bulletTimer -= interval;
                const weapon = this.getWeaponTransform(loadout);
                if (projectileManager) {
                    projectileManager.spawnBurst(weapon.muzzleX, weapon.muzzleY, null, weapon, weaponProfile);
                } else {
                    particleSystem.spawnBullets(weapon.muzzleX, weapon.muzzleY, 2);
                    particleSystem.spawnGroundHit(weapon.muzzleX, CONSTANTS.FLOOR_Y);
                }
                if (weaponProfile.shotCue && audioManager && audioManager.playJetpackWeaponShot) {
                    audioManager.playJetpackWeaponShot(weaponProfile.shotCue);
                }
                this._casingToggle = !this._casingToggle;
                if (this._casingToggle && weaponProfile.ejectsCasings && particleSystem && typeof particleSystem.spawnShellCasing === 'function') {
                    particleSystem.spawnShellCasing(weapon.casingX, weapon.casingY);
                }
                if (this._casingToggle && particleSystem && CosmeticRenderer && typeof CosmeticRenderer.spawnTrailParticle === 'function') {
                    const trailId = (loadout && loadout.trail_effect) || DEFAULT_LOADOUT.trail_effect;
                    CosmeticRenderer.spawnTrailParticle(particleSystem, trailId, weapon.nozzleX, weapon.nozzleY + 4, this.animTime);
                }
            }
        } else {
            this.isFiring = false;
            if (audioManager && audioManager.stopThrust) {
                audioManager.stopThrust();
            }
            this.bulletTimer = 0;
        }
        
        // Animate running legs
        if (this.state === PlayerState.RUNNING) {
            this.runCycle += dt * 14;
        }
    }

    _getSpritePose() {
        if (this.state === PlayerState.DEAD_SLIDING || this.state === PlayerState.FINAL_REST) {
            if ((this.deathCause === 'zapper' || this.deathCause === 'laser') && this.deathAnimTimer < 0.45) {
                return { row: 4, col: Math.floor(this.deathAnimTimer * 20) % 4 };
            }
            if (this.deathCause === 'missile' && this.deathAnimTimer < 0.65) {
                return { row: 5, col: Math.floor(this.deathAnimTimer * 16) % 4 };
            }
            if (this.state === PlayerState.FINAL_REST) {
                return { row: 7, col: 0 };
            }
            return { row: 6, col: Math.floor(this.deathAnimTimer * 12) % 4 };
        }

        if (this.state === PlayerState.THRUSTING) {
            return { row: 1, col: Math.floor(this.animTime * 16) % 4 };
        }
        if (this.state === PlayerState.FALLING) {
            return { row: 2, col: Math.floor(this.animTime * 10) % 4 };
        }
        if (this.landAnimTimer > 0) {
            const idx = Math.min(3, Math.floor((1 - this.landAnimTimer / 0.14) * 4));
            return { row: 3, col: idx };
        }
        // RUNNING
        return { row: 0, col: Math.floor(this.runCycle * 0.85) % 4 };
    }


    _renderJetpackFlame(ctx, L) {
        const G = Player.JETPACK_GEOMETRY;
        ctx.save();
        ctx.translate(L.flameOriginLocalX, L.flameOriginLocalY);
        ctx.rotate(G.fireLocalAngle - Math.PI * 0.5);
        const flameCol = Math.floor(this.animTime * 36) % 4;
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
    }

    _renderProceduralFallback(ctx) {
        const halfW = this.width / 2;
        const halfH = this.height / 2;
        const L = this.getJetpackLocalLayout();
        const G = Player.JETPACK_GEOMETRY;

        // Fallback jetpack chassis + barrel derived from the SAME layout (zero drift vs sprite mode)
        ctx.fillStyle = '#475247';
        ctx.fillRect(L.nozzleLocalX - 6, L.nozzleLocalY - 30, 12, 24);
        ctx.fillStyle = '#f2be22';
        ctx.fillRect(L.nozzleLocalX - 6, L.nozzleLocalY - 20, 12, 6);
        ctx.save();
        ctx.translate(L.mountLocalX, L.mountLocalY);
        ctx.rotate(G.fireLocalAngle - Math.PI * 0.5);
        ctx.fillStyle = '#738394';
        ctx.fillRect(-2.5, 0, 5, G.barrelLength);
        ctx.fillStyle = this.isFiring ? '#ffe082' : '#232a32';
        ctx.fillRect(-3, G.barrelLength - 2, 6, 2);
        ctx.restore();

        // Stylized suit fallback
        const legOffset = this.state === PlayerState.RUNNING ? Math.sin(this.runCycle) * 7 : 0;
        ctx.fillStyle = '#243447';
        ctx.fillRect(-6 + legOffset, 12, 6, 12);
        ctx.fillRect(2 - legOffset, 12, 6, 12);
        ctx.fillStyle = '#1e4266';
        ctx.fillRect(-halfW + 4, -12, 22, 24);
        ctx.fillStyle = '#e0b043';
        ctx.fillRect(-halfW + 4, 8, 22, 4);
        ctx.fillStyle = '#ffccaa';
        ctx.fillRect(-halfW + 6, -halfH + 2, 18, 14);
        ctx.fillStyle = '#4a2e18';
        ctx.fillRect(-halfW + 5, -halfH - 2, 20, 7);
        ctx.fillStyle = '#111111';
        ctx.fillRect(-halfW + 16, -halfH + 6, 3, 3);
    }
    
    render(ctx, loadout = null) {
        // 1. Grounded altitude-responsive contact shadow on laboratory floor
        const altitude = Math.max(0, CONSTANTS.FLOOR_Y - (this.y + this.height));
        RenderHelpers.drawContactShadow(ctx, this.x + this.width * 0.5 - 2, CONSTANTS.FLOOR_Y, 19, altitude, 360);

        ctx.save();
        ctx.translate(this.x + this.width / 2, this.y + this.height / 2);
        ctx.rotate(this.rotation);

        const activeLoadout = loadout || DEFAULT_LOADOUT;
        const charSkinId = activeLoadout.character_skin || DEFAULT_LOADOUT.character_skin;
        const jetpackSkinId = activeLoadout.jetpack_skin || DEFAULT_LOADOUT.jetpack_skin;

        const pose = this._getSpritePose();
        const dead = this.state === PlayerState.DEAD_SLIDING || this.state === PlayerState.FINAL_REST;
        const att = CosmeticRenderer.resolveAttachmentTransform(charSkinId, jetpackSkinId, {
            state: this.state,
            isFiring: this.isFiring,
            runCycle: this.runCycle,
            jetpackRecoilY: this.jetpackRecoilY || 0,
            jetpackLagY: dead ? 0 : (this.jetpackLagY || 0),
            visualLean: dead ? 0 : (this.visualLean || 0),
            landAnimTimer: this.landAnimTimer || 0,
            row: this.getJetpackRow()
        });
        const L = att.layout;

        // 2. Exhaust flame + glow anchored strictly to the resolved attachment nozzle
        if (this.isFiring && !dead) {
            CosmeticRenderer.drawJetpackFlame(ctx, jetpackSkinId, L, Player.JETPACK_GEOMETRY, this.animTime);
        }

        // 3. Jetpack anchored strictly behind character back via Character -> Anchor -> Jetpack transform hierarchy
        CosmeticRenderer.drawJetpack(ctx, jetpackSkinId, L, this.animTime, this.isFiring, att);

        // 4. Protagonist character skin (invariant 32x48 hitbox, polished articulation + subtle visual lean)
        CosmeticRenderer.drawCharacter(ctx, charSkinId, pose, this.state, this.animTime, this.runCycle, dead, att);

        // 5. Over-shoulder jetpack harness strap connecting backpack cleanly to character torso
        if (!dead) {
            CosmeticRenderer.drawAttachmentHarness(ctx, charSkinId, jetpackSkinId, att, pose, this.state, this.runCycle);
        }

        ctx.restore();
    }
}

/**
 * SINGLE SOURCE OF TRUTH — jetpack geometry (player-local, origin = hitbox center).
 * Measured from textures/Characters/Jetpacks/jetpackDefault.tex (32x44 cells, 4x4) and
 * textures/Effects/Jetpack/standardFlame.tex (32x64 cells, 4x2). Texel coordinates are
 * converted to local pixels by (texel / cellSize) * drawSize. Everything else (muzzle,
 * mount, flame origin, casing port, sprite box) derives from here via getJetpackLocalLayout().
 */
(function () {
    const spriteWidth = 32;
    const spriteHeight = 44;
    const renderScale = 1.25;
    Player.JETPACK_GEOMETRY = {
        spriteWidth,
        spriteHeight,
        renderScale,
        drawW: spriteWidth * renderScale,
        drawH: spriteHeight * renderScale,
        spriteOffsetX: -32.0,
        spriteOffsetY: -27.0,
        // Barrel muzzle-lip center measured per jetpackDefault row (texels)
        rowNozzleTexels: [
            { u: 14.8, v: 33.0 }, // Row 0: carried / running
            { u: 16.5, v: 35.5 }, // Row 1: firing
            { u: 16.5, v: 35.5 }, // Row 2: airborne idle
            { u: 15.0, v: 33.0 }  // Row 3: dive
        ],
        barrelLengthTexels: 8.5,
        barrelLength: 8.5 * renderScale,
        casingPortTexelX: 23.0,
        casingPortTexelY: 26.5,
        fireLocalAngle: Math.PI * 0.5 + 0.087266, // 95 deg canvas = RE weapons.xml initialAngle 185 deg
        flameTexelWidth: 32,
        flameTexelHeight: 64,
        flameOriginTexelX: 14.5,
        flameOriginTexelY: 2.0,
        flameDrawW: 24,
        flameDrawH: 38
    };
    const G = Player.JETPACK_GEOMETRY;
    const n1 = G.rowNozzleTexels[1];
    // Backward-compatible derived constants (row-1 firing pose)
    Player.JETPACK_CENTER_X = G.spriteOffsetX + (n1.u / G.spriteWidth) * G.drawW;
    Player.WEAPON_BARREL_LENGTH = G.barrelLength;
    Player.WEAPON_LOCAL_DIR_ANGLE = G.fireLocalAngle;
    Player.WEAPON_MOUNT_Y = G.spriteOffsetY + (n1.v / G.spriteHeight) * G.drawH - Math.sin(G.fireLocalAngle) * G.barrelLength;
    Player.CASING_PORT_LOCAL_X = G.spriteOffsetX + (G.casingPortTexelX / G.spriteWidth) * G.drawW;
    Player.CASING_PORT_LOCAL_Y = G.spriteOffsetY + (G.casingPortTexelY / G.spriteHeight) * G.drawH;
})();
