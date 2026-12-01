import { CONSTANTS } from '../config/constants.js';
import { PRNG } from '../engine/PRNG.js';
import { PlayerState } from '../entities/Player.js';
import { Scientist } from '../entities/Scientist.js';
import { spriteManager } from '../engine/SpriteManager.js';

export const IntroState = {
    IDLE: 'IDLE',
    PREPARING: 'PREPARING',
    WALL_BREACH: 'WALL_BREACH',
    EXPLOSION: 'EXPLOSION',
    CHARACTER_ENTRY: 'CHARACTER_ENTRY',
    ENTRY_TRANSITION: 'ENTRY_TRANSITION',
    HANDOFF: 'HANDOFF',
    COMPLETED: 'COMPLETED'
};

// Reconstructs Jetpack Joyride's iconic lab wall-breach intro sequence:
// PREPARING -> WALL_BREACH -> EXPLOSION -> CHARACTER_ENTRY -> ENTRY_TRANSITION -> HANDOFF -> COMPLETED
export class IntroSequence {
    constructor() {
        this.reset();
    }

    reset() {
        this.state = IntroState.IDLE;
        this.elapsed = 0;
        this.targetVelocity = CONSTANTS.BASE_SCROLL_SPEED;
        this.currentScrollSpeed = 0;
        this.scrollDistance = 0;

        this.breachStartWorldX = 112;
        this.breachWorldX = this.breachStartWorldX;
        this.breachCenterY = 304;
        this.wallWidth = 34;

        this.wallBreached = false;
        this.alarmPhase = 0;

        // Explosion fireball & shockwave visual state
        this.explosionTimer = 0;
        this.explosionDuration = 0.56;

        // Level::StartFlash equivalent (0.32s warm amber-white flash)
        this.flashTimer = 0;
        this.flashDuration = 0.32;

        // Level::StartShake equivalent (decays smoothly over ~0.55s)
        this.shakeTimer = 0;
        this.shakeDuration = 0.55;
        this.shakeMagnitude = 0;
        this.shakeX = 0;
        this.shakeY = 0;

        // Audio sequencing (song_start_delay = 0.7s after wall smash)
        this.musicDelayTimer = -1;
        this.musicTriggered = false;
        this._breachSfxFired = false;

        // Debris fragments (WallFrags) & intro corridor scientists
        this.fragments = [];
        this.corridorScientists = [];
        this.scientistsHandedOff = false;
        this.postHandoffActive = false;

        // Deterministic PRNG for wall fragment physics & smoke trails
        this.prng = new PRNG(1500);
        this.bulletTimer = 0;
        this._casingToggle = false;
    }

    start(targetVelocity = CONSTANTS.BASE_SCROLL_SPEED, seed = 1500) {
        this.reset();
        this.state = IntroState.PREPARING;
        this.targetVelocity = Math.max(180, targetVelocity || CONSTANTS.BASE_SCROLL_SPEED);
        this.prng = new PRNG(seed || 1500);

        // Pre-populate 3 corridor scientists startled by the breach
        this.corridorScientists = [
            new Scientist(248, {
                variant: 0,
                hairColor: '#4e3524',
                hasClipboard: true,
                walkDir: -1,
                walkSpeed: 42,
                runSpeed: 215,
                preferCower: false,
                willTrip: false
            }),
            new Scientist(395, {
                variant: 1,
                hairColor: '#7a5938',
                isBald: true,
                hasClipboard: false,
                walkDir: 1,
                walkSpeed: 36,
                runSpeed: 205,
                preferCower: true,
                willTrip: false
            }),
            new Scientist(555, {
                variant: 2,
                hairColor: '#2d241e',
                hasClipboard: true,
                walkDir: -1,
                walkSpeed: 45,
                runSpeed: 225,
                preferCower: false,
                willTrip: true
            })
        ];
    }

    abort() {
        this.reset();
    }

    isActive() {
        return this.state !== IntroState.IDLE && this.state !== IntroState.COMPLETED;
    }

    isVisible() {
        return this.isActive() || this.postHandoffActive;
    }

    getCameraShakeOffset() {
        if (this.shakeTimer <= 0 || this.shakeMagnitude <= 0.1) {
            return { x: 0, y: 0 };
        }
        return { x: this.shakeX, y: this.shakeY };
    }

    _triggerWallBreach(player, audioManager, particleSystem) {
        if (this.wallBreached) return;
        this.wallBreached = true;
        this.state = IntroState.WALL_BREACH;

        this.explosionTimer = this.explosionDuration;
        this.flashTimer = this.flashDuration;
        this.shakeTimer = this.shakeDuration;
        this.shakeMagnitude = 11.5;

        const impactX = this.breachWorldX + 10;
        const impactY = this.breachCenterY;

        if (!this._breachSfxFired && audioManager) {
            this._breachSfxFired = true;
            if (typeof audioManager.playWallSmash === 'function') {
                audioManager.playWallSmash();
            }
            if (typeof audioManager.playExplosion === 'function') {
                audioManager.playExplosion();
            }
            // Start countdown matching RE ClassicTitleMenuSkin song_start_delay = 0.7s
            this.musicDelayTimer = 0.70;
        }

        if (particleSystem && typeof particleSystem.spawnExplosion === 'function') {
            particleSystem.spawnExplosion(impactX, impactY, 34);
        }

        // Spawn 22 rotating/bouncing concrete, glass, and rebar wall fragments (WallFrags)
        const palette = [
            { kind: 'brick', color: '#455168', edge: '#6d7b96' },
            { kind: 'brick', color: '#2b3344', edge: '#55617a' },
            { kind: 'concrete', color: '#5c6678', edge: '#8d99ad' },
            { kind: 'glass', color: 'rgba(130, 232, 255, 0.85)', edge: '#ffffff' },
            { kind: 'rebar', color: '#8f4c32', edge: '#d47b47' }
        ];
        for (let i = 0; i < 22; i++) {
            const p = palette[i % palette.length];
            const angle = this.prng.range(-1.12, 0.88); // Fan forward & upward/downward through corridor
            const speed = this.prng.range(300, 505);
            this.fragments.push({
                x: impactX + this.prng.range(-8, 10),
                y: impactY + this.prng.range(-56, 56),
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - this.prng.range(60, 170),
                rotation: this.prng.range(0, Math.PI * 2),
                spinRate: this.prng.range(-6.28, 6.28),
                size: this.prng.range(7, 16),
                aspect: this.prng.range(0.55, 1.35),
                kind: p.kind,
                color: p.color,
                edge: p.edge,
                bounces: 0,
                trailAccum: this.prng.range(0, 0.03),
                life: 3.4,
                alpha: 1
            });
        }

        // Scare corridor scientists inside the laboratory
        for (let i = 0; i < this.corridorScientists.length; i++) {
            this.corridorScientists[i].triggerAlert(this.breachWorldX, i === 1, audioManager);
        }

        if (player) {
            player.x = 28;
            player.y = this.breachCenterY - player.height * 0.5;
            player.state = PlayerState.THRUSTING;
            player.isFiring = true;
        }
    }

    _updateShakeAndFlash(dt) {
        if (this.flashTimer > 0) {
            this.flashTimer = Math.max(0, this.flashTimer - dt);
        }
        if (this.explosionTimer > 0) {
            this.explosionTimer = Math.max(0, this.explosionTimer - dt);
        }
        if (this.shakeTimer > 0) {
            this.shakeTimer = Math.max(0, this.shakeTimer - dt);
            const norm = this.shakeTimer / this.shakeDuration;
            const amp = this.shakeMagnitude * norm * norm;
            // High-frequency decaying oscillation
            this.shakeX = Math.sin(this.elapsed * 94.0) * amp * 0.72;
            this.shakeY = Math.cos(this.elapsed * 117.0) * amp;
        } else {
            this.shakeX = 0;
            this.shakeY = 0;
        }
    }

    _updateFragments(dt, worldScrollSpeed, particleSystem) {
        const floorY = CONSTANTS.FLOOR_Y;
        const ceilY = CONSTANTS.CEILING_Y;

        for (let i = this.fragments.length - 1; i >= 0; i--) {
            const f = this.fragments[i];
            f.life -= dt;
            if (f.life <= 0 || f.x < -120 || f.x > CONSTANTS.VIEW_WIDTH + 240) {
                this.fragments.splice(i, 1);
                continue;
            }

            f.vy += 1080 * dt;
            f.x += (f.vx - worldScrollSpeed) * dt;
            f.y += f.vy * dt;
            f.rotation += f.spinRate * dt;

            // Ceiling ricochet if blasted high
            if (f.y < ceilY + f.size * 0.4) {
                f.y = ceilY + f.size * 0.4;
                f.vy = Math.abs(f.vy) * 0.5;
            }

            // Lab floor collision with restitution ~0.48 (RE WallFrags bounce curve)
            if (f.y >= floorY - f.size * 0.35) {
                f.y = floorY - f.size * 0.35;
                if (Math.abs(f.vy) > 95) {
                    f.vy = -Math.abs(f.vy) * 0.48;
                    f.vx *= 0.84;
                    f.spinRate *= 0.72;
                    f.bounces++;
                } else {
                    f.vy = 0;
                    f.vx *= Math.pow(0.82, dt * 60);
                    f.spinRate *= Math.pow(0.82, dt * 60);
                }
            }

            // Frag_Trail grey smoke puffs during high-velocity flight
            const speedSq = f.vx * f.vx + f.vy * f.vy;
            if (particleSystem && speedSq > 16000 && f.life > 1.4) {
                f.trailAccum += dt * 32; // balanced smoke trail density
                if (f.trailAccum >= 1) {
                    f.trailAccum -= 1;
                    particleSystem.spawn(
                        f.x, f.y,
                        -worldScrollSpeed * 0.15,
                        -12,
                        0.32,
                        3.5,
                        'rgba(180, 190, 204, 0.45)',
                        -15,
                        'circle'
                    );
                }
            }

            if (f.life < 0.6) {
                f.alpha = Math.max(0, f.life / 0.6);
            }
        }
    }

    _updateBarryIntroPose(dt, player, audioManager, particleSystem, projectileManager) {
        if (!player) return;
        const targetX = CONSTANTS.PLAYER_X;
        const targetFloorY = CONSTANTS.FLOOR_Y - player.height;
        const t = this.elapsed;

        let isBurstFiring = false;

        if (t < 0.18) {
            // Crouched behind intact concrete alcove prior to detonation
            player.x = -46;
            player.y = this.breachCenterY - player.height * 0.5;
            player.vy = 0;
            player.rotation = -0.08;
            player.state = PlayerState.THRUSTING;
        } else if (t < 0.48) {
            // Bursting through the shattered wall opening with muzzle flare
            const u = Math.min(1, (t - 0.18) / 0.30);
            const easeOut = 1 - (1 - u) * (1 - u);
            player.x = -10 + (118 + 10) * easeOut;
            player.y = (this.breachCenterY - player.height * 0.5) - Math.sin(u * Math.PI * 0.5) * 44;
            player.vy = -120;
            player.rotation = 0.14 * (1 - u) - 0.06;
            player.state = PlayerState.THRUSTING;
            isBurstFiring = true;
        } else if (t < 0.90) {
            // Dramatic vault outward into open corridor, firing brief warning burst
            const u = Math.min(1, (t - 0.48) / 0.42);
            const smooth = u * u * (3 - 2 * u);
            player.x = 118 + (186 - 118) * smooth;
            player.y = 236 - Math.sin(u * Math.PI) * 38 + 46 * smooth;
            player.vy = (u < 0.45) ? -140 : 120;
            player.rotation = (u < 0.45) ? -0.10 : 0.09;
            player.state = (u < 0.45) ? PlayerState.THRUSTING : PlayerState.FALLING;
            isBurstFiring = (u < 0.45);
        } else {
            // Glide smoothly back to exact canonical start coordinate & running pose
            const u = Math.min(1, (t - 0.90) / 0.54);
            const easeOut = 1 - Math.pow(1 - u, 3);
            player.x = 186 + (targetX - 186) * easeOut;
            player.y = 282 + (targetFloorY - 282) * easeOut;
            player.vy = 0;
            player.rotation = 0.09 * (1 - easeOut);
            if (u >= 0.86) {
                player.state = PlayerState.RUNNING;
                player.runCycle += dt * 14;
                player.rotation = 0;
            } else {
                player.state = PlayerState.FALLING;
            }
            isBurstFiring = false;
        }

        player.isFiring = isBurstFiring;
        player.animTime = (player.animTime || 0) + dt;
        player.jetpackRecoilY = isBurstFiring ? Math.sin(player.animTime * 75) * 1.0 : 0;
        if (isBurstFiring) {
            player.weaponSpinPhase = (player.weaponSpinPhase + dt * 28.0) % (Math.PI * 2);
            if (audioManager && typeof audioManager.startThrust === 'function') {
                audioManager.startThrust();
            }
            this.bulletTimer += dt;
            if (this.bulletTimer >= 0.025) {
                this.bulletTimer -= 0.025;
                const weapon = player.getWeaponTransform();
                if (projectileManager && typeof projectileManager.spawnBurst === 'function') {
                    projectileManager.spawnBurst(weapon.muzzleX, weapon.muzzleY, 1, weapon);
                } else if (particleSystem && typeof particleSystem.spawnBullets === 'function') {
                    particleSystem.spawnBullets(weapon.muzzleX, weapon.muzzleY, 1);
                }
                this._casingToggle = !this._casingToggle;
                if (this._casingToggle && particleSystem && typeof particleSystem.spawnShellCasing === 'function') {
                    particleSystem.spawnShellCasing(weapon.casingX, weapon.casingY);
                }
            }
        } else {
            this.bulletTimer = 0;
            if (audioManager && typeof audioManager.stopThrust === 'function') {
                audioManager.stopThrust();
            }
        }
    }

    update(dt, { player, world, audioManager, particleSystem, projectileManager, scientistManager }) {
        if (!this.isActive()) return false;

        this.elapsed += dt;
        this.alarmPhase += dt * 7.5;

        // Delayed gameplay music trigger (0.7s after wall_smash impact)
        if (this.musicDelayTimer >= 0) {
            this.musicDelayTimer -= dt;
            if (this.musicDelayTimer <= 0 && !this.musicTriggered) {
                this.musicTriggered = true;
                this.musicDelayTimer = -1;
                if (audioManager && typeof audioManager.setMusicState === 'function') {
                    audioManager.setMusicState('gameplay');
                }
            }
        }

        // Scroll acceleration curve across intro phases
        const t = this.elapsed;
        if (t < 0.18) {
            this.state = IntroState.PREPARING;
            this.currentScrollSpeed = 0;
        } else if (t < 0.26) {
            if (!this.wallBreached) {
                this._triggerWallBreach(player, audioManager, particleSystem);
            }
            this.state = IntroState.WALL_BREACH;
            const u = (t - 0.18) / 0.08;
            this.currentScrollSpeed = this.targetVelocity * 0.22 * u;
        } else if (t < 0.48) {
            if (!this.wallBreached) {
                this._triggerWallBreach(player, audioManager, particleSystem);
            }
            this.state = IntroState.EXPLOSION;
            const u = (t - 0.26) / 0.22;
            this.currentScrollSpeed = this.targetVelocity * (0.22 + 0.26 * u);
        } else if (t < 0.90) {
            this.state = IntroState.CHARACTER_ENTRY;
            const u = (t - 0.48) / 0.42;
            this.currentScrollSpeed = this.targetVelocity * (0.48 + 0.38 * u);
        } else if (t < 1.44) {
            this.state = IntroState.ENTRY_TRANSITION;
            const u = (t - 0.90) / 0.54;
            this.currentScrollSpeed = this.targetVelocity * (0.86 + 0.14 * u);
        } else {
            this.state = IntroState.HANDOFF;
            this.currentScrollSpeed = this.targetVelocity;
        }

        this.scrollDistance += this.currentScrollSpeed * dt;
        this.breachWorldX = this.breachStartWorldX - this.scrollDistance;

        if (world && typeof world.update === 'function') {
            world.update(dt, this.currentScrollSpeed);
        }

        this._updateShakeAndFlash(dt);
        this._updateFragments(dt, this.currentScrollSpeed, particleSystem);
        this._updateBarryIntroPose(dt, player, audioManager, particleSystem, projectileManager);

        // Update corridor scientists with active bullets & scroll
        for (let i = this.corridorScientists.length - 1; i >= 0; i--) {
            const sci = this.corridorScientists[i];
            const pool = projectileManager && (projectileManager.pool || projectileManager.projectiles);
            if (Array.isArray(pool) && sci.isAlive()) {
                for (let j = 0; j < pool.length; j++) {
                    const p = pool[j];
                    if (p.active && sci.checkProjectileHit(p)) {
                        p.active = false;
                        sci.onProjectileHit(p, 1, audioManager, particleSystem);
                        break;
                    }
                }
            }
            sci.update(dt, this.currentScrollSpeed, audioManager, particleSystem);
            if (!sci.active || sci.x < -120) {
                this.corridorScientists.splice(i, 1);
            }
        }

        if (this.state === IntroState.HANDOFF) {
            // Guarantee exact gameplay handoff pose
            if (player) {
                player.x = CONSTANTS.PLAYER_X;
                player.y = CONSTANTS.FLOOR_Y - player.height;
                player.vy = 0;
                player.rotation = 0;
                player.isFiring = false;
                player.state = PlayerState.RUNNING;
            }
            if (audioManager && typeof audioManager.stopThrust === 'function') {
                audioManager.stopThrust();
            }
            if (!this.musicTriggered && audioManager && typeof audioManager.setMusicState === 'function') {
                this.musicTriggered = true;
                audioManager.setMusicState('gameplay');
            }
            if (scientistManager && Array.isArray(scientistManager.scientists) && !this.scientistsHandedOff) {
                this.scientistsHandedOff = true;
                for (let i = 0; i < this.corridorScientists.length; i++) {
                    scientistManager.scientists.push(this.corridorScientists[i]);
                }
                this.corridorScientists = [];
            }

            this.state = IntroState.COMPLETED;
            this.postHandoffActive = (this.breachWorldX > -220 || this.fragments.length > 0);
            return true; // Signals GameSession -> transition to PLAYING now!
        }

        return false;
    }

    updatePostHandoff(dt, worldScrollSpeed, particleSystem) {
        if (!this.postHandoffActive) return;
        this.alarmPhase += dt * 7.5;
        this.scrollDistance += worldScrollSpeed * dt;
        this.breachWorldX = this.breachStartWorldX - this.scrollDistance;

        this._updateShakeAndFlash(dt);
        this._updateFragments(dt, worldScrollSpeed, particleSystem);

        if (this.breachWorldX <= -220 && this.fragments.length === 0 && this.flashTimer <= 0 && this.shakeTimer <= 0) {
            this.postHandoffActive = false;
        }
    }

    render(ctx, corridorOffsetY = 0, npcPackId = null) {
        if (!this.isVisible()) return;

        const ceilY = CONSTANTS.CEILING_Y;
        const floorY = CONSTANTS.FLOOR_Y;
        const wallX = this.breachWorldX;

        // 1. Left Showcase Chamber & Reinforced Laboratory Wall (scrolls smoothly off left edge)
        if (wallX > -220) {
            const chamberLeft = wallX - 180;
            ctx.save();

            // Dimmer showcase alcove interior behind the wall (with shake overdraw margin)
            ctx.fillStyle = '#0d121c';
            ctx.fillRect(chamberLeft - 24, ceilY, wallX - chamberLeft + 24, floorY - ceilY);

            // Showcase background glass case & prototype stencil silhouette
            ctx.fillStyle = '#141d2e';
            ctx.fillRect(wallX - 102, ceilY + 60, 74, 150);
            ctx.strokeStyle = this.wallBreached ? '#ff4455' : '#00e5ff';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(wallX - 102, ceilY + 60, 74, 150);
            // Prototype stencil bars & glass diagonal gleam
            ctx.fillStyle = this.wallBreached ? 'rgba(255, 68, 85, 0.16)' : 'rgba(0, 229, 255, 0.16)';
            ctx.fillRect(wallX - 92, ceilY + 80, 54, 8);
            ctx.fillRect(wallX - 84, ceilY + 98, 38, 52);
            ctx.fillStyle = '#253147';
            ctx.fillRect(wallX - 86, ceilY + 158, 42, 18);
            ctx.fillStyle = '#f2be22';
            ctx.fillRect(wallX - 92, ceilY + 190, 54, 4);

            // Showcase pedestal base (JetpackStand homage)
            ctx.fillStyle = '#253147';
            ctx.fillRect(wallX - 96, floorY - 58, 62, 58);
            ctx.fillStyle = '#f2be22';
            ctx.fillRect(wallX - 96, floorY - 58, 62, 6);

            // Volumetric alarm siren strobe from ceiling mount
            const strobeAlpha = 0.14 + 0.18 * Math.max(0, Math.sin(this.alarmPhase));
            const sirenX = wallX + 36;
            ctx.fillStyle = '#331116';
            ctx.fillRect(sirenX - 8, ceilY, 16, 8);
            ctx.fillStyle = `rgba(255, 50, 70, ${0.45 + 0.5 * Math.max(0, Math.sin(this.alarmPhase))})`;
            ctx.beginPath();
            ctx.arc(sirenX, ceilY + 10, 6, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = `rgba(255, 45, 70, ${strobeAlpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(sirenX - 4, ceilY + 10);
            ctx.lineTo(sirenX + 4, ceilY + 10);
            ctx.lineTo(sirenX + 75, floorY);
            ctx.lineTo(sirenX - 65, floorY);
            ctx.closePath();
            ctx.fill();

            // Reinforced dividing wall (intact pre-breach OR jagged blown hole post-breach)
            const topPanelH = this.breachCenterY - 68 - ceilY;
            const bottomPanelY = this.breachCenterY + 68;
            const bottomPanelH = floorY - bottomPanelY;

            // Draw solid upper & lower bulkhead segments
            ctx.fillStyle = '#263042';
            ctx.fillRect(wallX, ceilY, this.wallWidth, topPanelH);
            ctx.fillRect(wallX, bottomPanelY, this.wallWidth, bottomPanelH);

            ctx.fillStyle = '#384660';
            ctx.fillRect(wallX + 4, ceilY, 6, topPanelH);
            ctx.fillRect(wallX + 4, bottomPanelY, 6, bottomPanelH);

            // Vertical caution stripe on corridor side of bulkhead
            ctx.fillStyle = '#f2be22';
            ctx.fillRect(wallX + this.wallWidth - 5, ceilY + 10, 5, topPanelH - 16);
            ctx.fillRect(wallX + this.wallWidth - 5, bottomPanelY + 8, 5, bottomPanelH - 16);

            if (!this.wallBreached) {
                // Intact middle reinforced glass/panel section
                ctx.fillStyle = '#2b364a';
                ctx.fillRect(wallX, ceilY + topPanelH, this.wallWidth, 136);
                ctx.fillStyle = 'rgba(0, 229, 255, 0.24)';
                ctx.fillRect(wallX + 8, ceilY + topPanelH + 14, this.wallWidth - 16, 108);
                ctx.fillStyle = '#ff3344';
                ctx.fillRect(wallX + 2, this.breachCenterY - 4, this.wallWidth - 4, 8);
            } else {
                // Blown-out jagged wall aperture (titleWallHole equivalent)
                ctx.fillStyle = '#090c12';
                ctx.beginPath();
                ctx.moveTo(wallX - 4, this.breachCenterY - 68);
                ctx.lineTo(wallX + 14, this.breachCenterY - 54);
                ctx.lineTo(wallX + this.wallWidth + 4, this.breachCenterY - 42);
                ctx.lineTo(wallX + this.wallWidth + 10, this.breachCenterY);
                ctx.lineTo(wallX + this.wallWidth + 3, this.breachCenterY + 46);
                ctx.lineTo(wallX + 12, this.breachCenterY + 60);
                ctx.lineTo(wallX - 4, this.breachCenterY + 68);
                ctx.closePath();
                ctx.fill();

                // Scorched blast soot & exposed bent rebar
                ctx.strokeStyle = 'rgba(20, 18, 18, 0.72)';
                ctx.lineWidth = 8;
                ctx.stroke();

                ctx.strokeStyle = '#9aa8be';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(wallX + 4, this.breachCenterY - 62);
                ctx.lineTo(wallX + 26, this.breachCenterY - 45);
                ctx.moveTo(wallX + 8, this.breachCenterY + 62);
                ctx.lineTo(wallX + 30, this.breachCenterY + 44);
                ctx.stroke();
            }

            // Portrait letterbox extension on left chamber top/bottom rails
            if (corridorOffsetY > 0) {
                ctx.fillStyle = '#141924';
                ctx.fillRect(wallX, -corridorOffsetY, this.wallWidth, corridorOffsetY + ceilY);
                ctx.fillRect(wallX, floorY, this.wallWidth, corridorOffsetY + 60);
            }

            ctx.restore();
        }

        // 2. Render intro corridor scientists (until handoff into ScientistManager)
        for (let i = 0; i < this.corridorScientists.length; i++) {
            this.corridorScientists[i].render(ctx, npcPackId);
        }

        // 3. Expanding breach fireball & shockwave ring (authentic sprite explosion layered over radial glow)
        if (this.explosionTimer > 0) {
            const u = 1 - this.explosionTimer / this.explosionDuration;
            const cx = wallX + 14 + u * 26;
            const cy = this.breachCenterY;
            const radius = 24 + u * 84;
            const fade = Math.max(0, 1 - u);

            ctx.save();
            const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius);
            grad.addColorStop(0, `rgba(255, 255, 224, ${(0.95 * fade).toFixed(3)})`);
            grad.addColorStop(0.38, `rgba(255, 175, 45, ${(0.82 * fade).toFixed(3)})`);
            grad.addColorStop(0.75, `rgba(255, 70, 20, ${(0.45 * fade).toFixed(3)})`);
            grad.addColorStop(1, 'rgba(60, 40, 35, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.fill();

            if (spriteManager.isAtlasReady()) {
                const shockFrame = Math.min(3, Math.floor(u * 4));
                const shockSize = 54 + u * 124;
                spriteManager.drawFrame(
                    ctx,
                    'shockwave',
                    shockFrame,
                    0,
                    cx - shockSize * 0.5,
                    cy - shockSize * 0.5,
                    shockSize,
                    shockSize,
                    { smooth: true, alpha: fade * 0.9, composite: 'lighter' }
                );

                const fireIdx = Math.min(15, Math.floor(u * 16));
                const fireSize = 72 + u * 88;
                spriteManager.drawFrame(
                    ctx,
                    'explosion_fire',
                    fireIdx % 4,
                    Math.floor(fireIdx / 4),
                    cx - fireSize * 0.5,
                    cy - fireSize * 0.5,
                    fireSize,
                    fireSize,
                    { smooth: true, alpha: Math.min(1, fade * 1.15), composite: 'lighter' }
                );
            } else {
                ctx.strokeStyle = `rgba(255, 235, 165, ${(0.65 * fade).toFixed(3)})`;
                ctx.lineWidth = Math.max(1.5, 5 * fade);
                ctx.beginPath();
                ctx.arc(cx, cy, radius * 1.15, 0, Math.PI * 2);
                ctx.stroke();
            }
            ctx.restore();
        }

        // 4. Bouncing & spinning WallFrags debris chunks (authentic brick rubble sprites + glass & rebar)
        const atlasReady = spriteManager.isAtlasReady();
        const rubbleKeys = ['rubble1', 'rubble2', 'rubble3'];
        for (let i = 0; i < this.fragments.length; i++) {
            const f = this.fragments[i];
            ctx.save();
            ctx.globalAlpha = f.alpha;
            ctx.translate(f.x, f.y);
            ctx.rotate(f.rotation);
            const w = f.size;
            const h = f.size * f.aspect;
            if (atlasReady && (f.kind === 'brick' || f.kind === 'concrete')) {
                const rKey = rubbleKeys[i % rubbleKeys.length];
                const drawS = Math.max(10, w * 1.25);
                spriteManager.drawFrame(ctx, rKey, 0, 0, -drawS * 0.5, -drawS * 0.5, drawS, drawS, { smooth: false });
            } else if (f.kind === 'rebar') {
                ctx.fillStyle = f.color;
                ctx.fillRect(-w * 0.7, -1.5, w * 1.4, 3);
                ctx.fillStyle = f.edge;
                ctx.fillRect(-w * 0.7, -1.5, w * 0.6, 1.5);
            } else {
                ctx.fillStyle = f.color;
                ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
                ctx.fillStyle = f.edge;
                ctx.fillRect(-w * 0.5, -h * 0.5, w, Math.max(1.5, h * 0.25));
            }
            ctx.restore();
        }
    }

    renderFlashOverlay(ctx, corridorOffsetY = 0) {
        if (this.flashTimer <= 0) return;
        const alpha = 0.50 * Math.pow(this.flashTimer / this.flashDuration, 1.3);
        if (alpha <= 0.005) return;
        ctx.save();
        ctx.fillStyle = `rgba(255, 255, 193, ${alpha.toFixed(3)})`;
        ctx.fillRect(-24, -corridorOffsetY - 24, CONSTANTS.VIEW_WIDTH + 48, CONSTANTS.VIEW_HEIGHT + corridorOffsetY * 2 + 48);
        ctx.restore();
    }
}
