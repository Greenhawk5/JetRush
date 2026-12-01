import { CONSTANTS } from '../config/constants.js';
import { Collision } from '../engine/Collision.js';
import { spriteManager } from '../engine/SpriteManager.js';
import { RenderHelpers } from '../engine/RenderHelpers.js';
import { CosmeticRenderer } from '../engine/CosmeticRenderer.js';
import { DEFAULT_LOADOUT } from '../../shared/CosmeticCatalog.js';

export const ScientistState = {
    WALK: 'WALK',
    ALERT: 'ALERT',
    PANIC_FLEE: 'PANIC_FLEE',
    COWER: 'COWER',
    TRIP: 'TRIP',
    DEFEATED: 'DEFEATED',
    DESPAWNED: 'DESPAWNED'
};

// Ground-based Laboratory Scientist NPC (Stage 3 + v1.6.0 Sprite Overhaul)
// FSM grounded in WorkerInfo.xml & worker1Body.xml:
// WALK -> ALERT -> PANIC_FLEE / COWER / TRIP -> DEFEATED (non-gore arcade tumble) -> DESPAWNED
export class Scientist {
    constructor(x, config = {}) {
        this.x = x;
        this.y = CONSTANTS.FLOOR_Y;
        this.width = 22;
        this.height = 38;
        this.scale = config.scale || 1.0;

        this.state = ScientistState.WALK;
        this.active = true;

        // Deterministic cosmetic & behavioral traits
        this.variant = config.variant ?? 0;
        this.hairColor = config.hairColor || '#4a3525';
        this.coatColor = config.coatColor || '#e9eff5';
        this.pantsColor = config.pantsColor || '#2c3e50';
        this.gogglesColor = config.gogglesColor || '#5fd8ff';
        this.hasClipboard = config.hasClipboard ?? true;
        this.isBald = config.isBald ?? false;

        this.walkDir = config.walkDir || -1;
        this.walkSpeed = config.walkSpeed || 48;
        this.runSpeed = config.runSpeed || 195;
        this.fleeDir = config.fleeDir || 1;

        this.groundVx = this.walkDir * this.walkSpeed;
        this.vy = 0;
        this.rotation = 0;
        this.spinRate = 0;
        this.bounces = 0;
        this.settled = false;
        this.settleTimer = 0;

        this.animTime = config.animPhase || 0;
        this.stateTimer = 0;
        this.cowerDuration = 1.25;
        this.threatCooldown = 0;
        this.tripAttempted = false;
        this.hasPanickedBefore = false;

        this.preferCower = config.preferCower ?? false;
        this.willTrip = config.willTrip ?? false;
    }

    isAlive() {
        return this.active && this.state !== ScientistState.DEFEATED && this.state !== ScientistState.DESPAWNED;
    }

    triggerAlert(threatX, isMissileThreat = false, audioManager = null) {
        if (!this.isAlive()) return false;
        if (this.state === ScientistState.ALERT || this.state === ScientistState.PANIC_FLEE ||
            this.state === ScientistState.COWER || this.state === ScientistState.TRIP) {
            this.threatCooldown = 2.0;
            return false;
        }

        this.state = ScientistState.ALERT;
        this.stateTimer = 0.14;
        this.threatCooldown = 2.4;
        this.vy = -55;
        this.fleeDir = (this.x >= threatX) ? 1 : -1;
        this.nextReactionCower = (isMissileThreat && !this.preferCower) ? true : this.preferCower;

        if (!this.hasPanickedBefore && audioManager && audioManager.playScientistPanic) {
            this.hasPanickedBefore = true;
            audioManager.playScientistPanic();
        }
        return true;
    }

    onProjectileHit(projectile, knockDir = 1, audioManager = null, particleSystem = null) {
        if (!this.isAlive()) return false;

        this.state = ScientistState.DEFEATED;
        this.stateTimer = 0;
        this.settled = false;
        this.settleTimer = 0;
        this.bounces = 0;

        this.groundVx = knockDir * (95 + Math.abs(projectile.vx || 0) * 0.28);
        this.vy = -275;
        this.spinRate = knockDir * 10.5;
        this.hasClipboard = false;

        if (audioManager && audioManager.playScientistHit) {
            audioManager.playScientistHit();
        }
        if (particleSystem && particleSystem.spawn) {
            for (let i = 0; i < 6; i++) {
                const ang = -Math.PI * 0.5 + (i - 2.5) * 0.35;
                const spd = 90 + (i % 3) * 45;
                particleSystem.spawn(
                    this.x, this.y - 20,
                    Math.cos(ang) * spd, Math.sin(ang) * spd,
                    0.45,
                    i % 2 === 0 ? 4.5 : 3.0,
                    i % 2 === 0 ? '#ffffff' : '#ffe066'
                );
            }
        }
        return true;
    }

    checkProjectileHit(projectile) {
        if (!this.isAlive() || !projectile || !projectile.active) return false;
        const centerX = this.x;
        const centerY = this.y - (this.height * this.scale * 0.52);
        const hitRadius = (projectile.radius || 5) + 15 * this.scale;
        const distSq = Collision.pointToSegmentDistanceSquared(
            centerX, centerY,
            projectile.prevX, projectile.prevY,
            projectile.x, projectile.y
        );
        return distSq <= hitRadius * hitRadius;
    }

    update(dt, worldScrollSpeed, audioManager = null, particleSystem = null) {
        if (!this.active || this.state === ScientistState.DESPAWNED) return;

        this.animTime += dt;
        this.stateTimer -= dt;
        if (this.threatCooldown > 0) this.threatCooldown = Math.max(0, this.threatCooldown - dt);

        if (this.state === ScientistState.WALK) {
            this.groundVx = this.walkDir * this.walkSpeed;
            this.x += (this.groundVx - worldScrollSpeed) * dt;
        } else if (this.state === ScientistState.ALERT) {
            this.groundVx *= Math.pow(0.82, dt * 60);
            this.x += (this.groundVx - worldScrollSpeed) * dt;
            if (this.y < CONSTANTS.FLOOR_Y || this.vy < 0) {
                this.vy += 800 * dt;
                this.y = Math.min(CONSTANTS.FLOOR_Y, this.y + this.vy * dt);
                if (this.y >= CONSTANTS.FLOOR_Y) this.vy = 0;
            }
            if (this.stateTimer <= 0) {
                if (this.nextReactionCower) {
                    this.state = ScientistState.COWER;
                    this.stateTimer = this.cowerDuration;
                } else {
                    this.state = ScientistState.PANIC_FLEE;
                    this.stateTimer = 1.6;
                }
            }
        } else if (this.state === ScientistState.PANIC_FLEE) {
            this.groundVx = this.fleeDir * this.runSpeed;
            this.x += (this.groundVx - worldScrollSpeed) * dt;

            if (this.willTrip && !this.tripAttempted && this.stateTimer < 1.15) {
                this.tripAttempted = true;
                this.state = ScientistState.TRIP;
                this.stateTimer = 0.42;
                if (audioManager && audioManager.playScientistTrip) {
                    audioManager.playScientistTrip();
                }
                if (particleSystem && particleSystem.spawnSmoke) {
                    particleSystem.spawnSmoke(this.x, CONSTANTS.FLOOR_Y - 3);
                }
            } else if (this.threatCooldown <= 0 && this.stateTimer <= 0) {
                this.state = ScientistState.WALK;
                this.walkDir = this.fleeDir;
            }
        } else if (this.state === ScientistState.COWER) {
            this.groundVx *= Math.pow(0.92, dt * 60);
            this.x += (this.groundVx - worldScrollSpeed) * dt;
            if (this.stateTimer <= 0) {
                this.state = ScientistState.PANIC_FLEE;
                this.stateTimer = 1.4;
            }
        } else if (this.state === ScientistState.TRIP) {
            this.groundVx *= Math.pow(0.95, dt * 60);
            this.x += (this.groundVx - worldScrollSpeed) * dt;
            if (this.stateTimer <= 0) {
                this.state = ScientistState.PANIC_FLEE;
                this.stateTimer = 1.5;
            }
        } else if (this.state === ScientistState.DEFEATED) {
            this.x += (this.groundVx - worldScrollSpeed) * dt;
            if (!this.settled) {
                this.vy += 1180 * dt;
                this.y += this.vy * dt;
                this.rotation += this.spinRate * dt;

                if (this.y >= CONSTANTS.FLOOR_Y) {
                    this.y = CONSTANTS.FLOOR_Y;
                    if (this.bounces < 2 && Math.abs(this.vy) > 95) {
                        this.vy = -this.vy * 0.46;
                        this.groundVx *= 0.72;
                        this.spinRate *= 0.6;
                        this.bounces++;
                        if (audioManager && audioManager.playScientistBounce) {
                            audioManager.playScientistBounce();
                        }
                    } else {
                        this.vy = 0;
                        this.settled = true;
                        this.rotation = (this.groundVx >= 0 ? 1 : -1) * Math.PI * 0.5;
                    }
                }
            } else {
                this.groundVx *= Math.pow(0.84, dt * 60);
                this.settleTimer += dt;
                if (this.settleTimer >= 1.65) {
                    this.state = ScientistState.DESPAWNED;
                    this.active = false;
                    return;
                }
            }
        }

        if (this.x < -120 || this.x > CONSTANTS.VIEW_WIDTH + 240) {
            this.state = ScientistState.DESPAWNED;
            this.active = false;
        }
    }

    _getSpritePose() {
        // Exact frame row/col mapping verified from original worker1Body.xml / worker2Body.xml (4x8 grid, 12 fps walk/run)
        switch (this.state) {
            case ScientistState.PANIC_FLEE:
                return { bodyRow: 1, headRow: 1, col: Math.floor(this.animTime * 12) % 4 };
            case ScientistState.ALERT:
                return { bodyRow: 4, headRow: 4, col: 2 + (Math.floor(this.animTime * 12) % 2) };
            case ScientistState.COWER:
                return { bodyRow: 4, headRow: 4, col: 0 };
            case ScientistState.TRIP:
                return { bodyRow: 4, headRow: 4, col: 1 };
            case ScientistState.DEFEATED:
                return this.settled
                    ? { bodyRow: 3, headRow: 3, col: 0 }
                    : { bodyRow: 2, headRow: 2, col: Math.floor(this.animTime * 12) % 4 };
            case ScientistState.WALK:
            default:
                return { bodyRow: 0, headRow: 0, col: Math.floor(this.animTime * 9) % 4 };
        }
    }

    _renderProceduralFallback(ctx, dir) {
        if (this.state === ScientistState.COWER) {
            const jitter = Math.sin(this.animTime * 42) * 1.1;
            ctx.translate(jitter, 0);
            ctx.fillStyle = this.pantsColor;
            ctx.fillRect(-7, -11, 14, 10);
            ctx.fillStyle = this.coatColor;
            ctx.fillRect(-10, -19, 20, 11);
            ctx.fillStyle = '#ffcc99';
            ctx.beginPath();
            ctx.arc(dir * 2, -20, 5.5, 0, Math.PI * 2);
            ctx.fill();
            return;
        }

        const isPanic = this.state === ScientistState.PANIC_FLEE || this.state === ScientistState.ALERT;
        const stride = Math.sin(this.animTime * (isPanic ? 22 : 9)) * (isPanic ? 7 : 4);
        ctx.fillStyle = this.pantsColor;
        ctx.fillRect(-5 + stride * 0.55, -13, 4.5, 13);
        ctx.fillRect(1 - stride * 0.55, -13, 4.5, 13);
        ctx.fillStyle = this.coatColor;
        ctx.fillRect(-7.5, -29, 15, 17);
        ctx.fillStyle = '#ffcc99';
        ctx.beginPath();
        ctx.arc(0, -35, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = this.gogglesColor;
        ctx.fillRect(dir > 0 ? 1.5 : -5.5, -37, 4.5, 3);
    }

    render(ctx, npcPackId = DEFAULT_LOADOUT.npc_pack) {
        if (!this.active || this.state === ScientistState.DESPAWNED) return;

        // Grounded floor shadow beneath scientist
        const altitude = Math.max(0, CONSTANTS.FLOOR_Y - this.y);
        if (this.state !== ScientistState.DEFEATED || !this.settled) {
            RenderHelpers.drawContactShadow(ctx, this.x, CONSTANTS.FLOOR_Y, 13 * this.scale, altitude, 160);
        }

        ctx.save();
        ctx.translate(this.x, this.y);

        if (this.state === ScientistState.DEFEATED && this.settled && this.settleTimer > 0.95) {
            const fade = Math.max(0, 1 - (this.settleTimer - 0.95) / 0.70);
            ctx.globalAlpha = fade;
        }

        if (this.state === ScientistState.DEFEATED) {
            ctx.translate(0, -14);
            ctx.rotate(this.rotation);
            ctx.translate(0, 14);
        } else if (this.state === ScientistState.TRIP) {
            ctx.rotate(this.fleeDir * 0.45);
        } else if (this.state === ScientistState.COWER) {
            ctx.translate(Math.sin(this.animTime * 42) * 1.1, 0);
        }

        const s = this.scale;
        ctx.scale(s, s);
        const dir = this.state === ScientistState.WALK ? this.walkDir : this.fleeDir;

        const pose = this._getSpritePose();
        CosmeticRenderer.drawNpc(ctx, npcPackId || DEFAULT_LOADOUT.npc_pack, this, dir, pose);

        // High-readability arcade state telegraphs (Alert '!', Panic sweat drop, Defeat stun stars)
        if (this.state === ScientistState.ALERT) {
            ctx.fillStyle = '#0c1220';
            ctx.beginPath();
            ctx.arc(0, -52, 8.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#ffdf2b';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.fillStyle = '#ffdf2b';
            ctx.font = 'bold 12px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('!', 0, -48);
        } else if (this.state === ScientistState.PANIC_FLEE) {
            const dropY = -48 - Math.abs(Math.sin(this.animTime * 14)) * 4;
            ctx.fillStyle = '#6ce5ff';
            ctx.beginPath();
            ctx.arc(dir * -9, dropY, 2.2, 0, Math.PI * 2);
            ctx.fill();
        } else if (this.state === ScientistState.DEFEATED && !this.settled) {
            const spinStar = this.animTime * 9;
            ctx.fillStyle = '#ffeb3b';
            ctx.beginPath();
            ctx.arc(Math.cos(spinStar) * 9, -46, 2.4, 0, Math.PI * 2);
            ctx.arc(Math.cos(spinStar + Math.PI) * 9, -46, 2.4, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
    }
}
