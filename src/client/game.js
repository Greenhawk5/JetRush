import { CONSTANTS } from './config/constants.js';
import { InputManager } from './engine/InputManager.js';
import { AudioManager } from './audio/AudioManager.js';
import { ParticleSystem } from './engine/ParticleSystem.js';
import { GameSession, SessionState } from './systems/GameSession.js';
import { Screens } from './ui/Screens.js';
import { ShopScreen } from './ui/ShopScreen.js';
import { Storage } from './engine/Storage.js';

export class Game {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        
        this.inputManager = new InputManager(canvas);
        this.audioManager = new AudioManager();
        this.particleSystem = new ParticleSystem(350);
        this.session = new GameSession(this.audioManager, this.particleSystem);
        
        // Restore mute preference
        if (Storage.isMuted()) {
            this.audioManager.setMuted(true);
        }
        
        this.lastTime = performance.now();
        this.accumulator = 0;
        this.fixedDelta = CONSTANTS.FIXED_DELTA;
        
        this.scale = 1;
        this.offsetX = 0;
        this.offsetY = 0;
        this.corridorOffsetY = 0;
        this.cameraX = 0;
        this.isPortrait = false;
        this.viewportMode = 'desktop';
        this.logicalWidth = CONSTANTS.VIEW_WIDTH;
        this.logicalHeight = CONSTANTS.VIEW_HEIGHT;
        this.showOrientationOverlay = false;
        
        this.handleResize();
        window.addEventListener('resize', () => this.handleResize());
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', () => this.handleResize());
        }
    }
    
    handleResize() {
        const vv = window.visualViewport;
        const windowW = Math.round(vv ? vv.width : window.innerWidth);
        const windowH = Math.round(vv ? vv.height : window.innerHeight);
        
        this.isPortrait = windowW < windowH;
        this.viewportMode = this.isPortrait
            ? 'portrait'
            : (windowH < 520 ? 'mobile-landscape' : 'desktop');
        this.session.portraitMode = this.isPortrait;
        
        if (this.isPortrait) {
            const isMenuOrSettings = this.session.state === SessionState.MENU ||
                this.session.state === SessionState.SHOP ||
                this.session.state === SessionState.SETTINGS ||
                this.session.state === SessionState.ONBOARDING;
            if (isMenuOrSettings) {
                // Dedicated scrollable 420-wide Mobile Portrait UI
                this.logicalWidth = 420;
                this.scale = windowW / this.logicalWidth;
                this.logicalHeight = windowH / this.scale;
                this.corridorOffsetY = 0;
            } else {
                // Zoomed Portrait Gameplay Camera (600px wide) preserving canonical 960x540 physics
                this.logicalWidth = 600;
                this.scale = windowW / this.logicalWidth;
                this.logicalHeight = windowH / this.scale;
                this.corridorOffsetY = Math.max(0, (this.logicalHeight - CONSTANTS.VIEW_HEIGHT) / 2);
            }
            this.offsetX = 0;
            this.offsetY = 0;
        } else {
            // Desktop / Mobile Landscape: Crisp uniform 16:9 letterbox fit
            const scaleW = windowW / CONSTANTS.VIEW_WIDTH;
            const scaleH = windowH / CONSTANTS.VIEW_HEIGHT;
            this.scale = Math.min(scaleW, scaleH);
            this.logicalWidth = CONSTANTS.VIEW_WIDTH;
            this.logicalHeight = CONSTANTS.VIEW_HEIGHT;
            this.corridorOffsetY = 0;
            this.cameraX = 0;
            this.offsetX = (windowW - CONSTANTS.VIEW_WIDTH * this.scale) / 2;
            this.offsetY = (windowH - CONSTANTS.VIEW_HEIGHT * this.scale) / 2;
        }
        
        const dpr = window.devicePixelRatio || 1;
        this.canvas.width = windowW * dpr;
        this.canvas.height = windowH * dpr;
        
        this.canvas.style.width = `${windowW}px`;
        this.canvas.style.height = `${windowH}px`;
        
        this.ctx.imageSmoothingEnabled = true;
    }
    
    start() {
        const loop = (currentTime) => {
            let frameTime = (currentTime - this.lastTime) / 1000;
            if (frameTime > 0.1) frameTime = 0.1; // Clamp maximum delta to prevent spiral
            this.lastTime = currentTime;
            
            this.accumulator += frameTime;
            
            // Fixed timestep simulation
            while (this.accumulator >= this.fixedDelta) {
                this.update(this.fixedDelta);
                this.accumulator -= this.fixedDelta;
            }
            
            this.render();
            requestAnimationFrame(loop);
        };
        
        requestAnimationFrame(loop);
    }
    
    _toVirtualCoords(screenX, screenY) {
        let virtX = (screenX - this.offsetX) / this.scale;
        let virtY = (screenY - this.offsetY) / this.scale;
        if (this.isPortrait) {
            const isMenuOrSettings = this.session.state === SessionState.MENU ||
                this.session.state === SessionState.SHOP ||
                this.session.state === SessionState.SETTINGS ||
                this.session.state === SessionState.ONBOARDING;
            if (!isMenuOrSettings) {
                virtY -= this.corridorOffsetY;
            }
        }
        return { virtX, virtY };
    }

    update(dt) {
        // Lock canvas input while mandatory onboarding modal is active
        const onboardingActive = this.session.state === SessionState.ONBOARDING;
        if (this.inputManager.setUiLocked) {
            this.inputManager.setUiLocked(onboardingActive);
        }
        if (onboardingActive) {
            this.session.update(dt, this.inputManager);
            return;
        }

        // Keep Portrait viewport scale synced with Menu (420w) vs Gameplay (600w)
        if (this.isPortrait) {
            const isMenuOrSettings = this.session.state === SessionState.MENU ||
                this.session.state === SessionState.SHOP ||
                this.session.state === SessionState.SETTINGS;
            const targetW = isMenuOrSettings ? 420 : 600;
            if (this.logicalWidth !== targetW) {
                this.handleResize();
            }
            if (isMenuOrSettings && this.inputManager.consumeWheelDelta) {
                const wheelDy = this.inputManager.consumeWheelDelta();
                if (wheelDy !== 0 && this.session.scrollPortraitBy) {
                    this.session.scrollPortraitBy(wheelDy, this.logicalHeight);
                }
            }
        } else if (this.inputManager.consumeWheelDelta) {
            this.inputManager.consumeWheelDelta();
        }

        const isPortraitMenu = this.isPortrait && (this.session.state === SessionState.MENU || this.session.state === SessionState.SHOP);
        let click = null;
        if (isPortraitMenu) {
            // In Portrait Menu, discard pointerdown clickTarget so touch-drag scrolling works smoothly,
            // and trigger buttons cleanly on pointerup (consumeTapUp) when drag < 10px.
            this.inputManager.consumeClick();
            click = this.inputManager.consumeTapUp ? this.inputManager.consumeTapUp() : null;
        } else {
            click = this.inputManager.consumeClick();
            if (this.inputManager.consumeTapUp) this.inputManager.consumeTapUp();
        }
        if (click) {
            const { virtX, virtY } = this._toVirtualCoords(click.x, click.y);
            
            // Check HUD Mute button only when HUD is visible (PLAYING / PAUSED / DEAD / GAMEOVER)
            const hudW = this.isPortrait ? this.logicalWidth : CONSTANTS.VIEW_WIDTH;
            if (this.session.state !== SessionState.MENU &&
                this.session.state !== SessionState.SHOP &&
                this.session.state !== SessionState.SETTINGS &&
                this.session.state !== SessionState.INTRO &&
                virtX >= hudW - 44 && virtX <= hudW - 12 &&
                virtY >= 14 && virtY <= 42) {
                this.audioManager.unlock();
                const muted = this.audioManager.toggleMute();
                Storage.setMuted(muted);
                if (!muted) {
                    this.audioManager.playUiClick();
                    this.audioManager.setMusicState(
                        this.session.state === SessionState.PLAYING ? 'gameplay' :
                        this.session.state === SessionState.PAUSED ? 'paused' : 'menu'
                    );
                }
                this.inputManager.consumeAllPresses();
                return;
            }
            
            this.audioManager.unlock();
            if (this.session.state === SessionState.MENU) {
                this.audioManager.setMusicState('menu');
            }
            
            // Dispatch click to session for Settings, Main Menu, HUD pause, Pause menu, Game Over
            const handled = this.session.handleClick(virtX, virtY, this.inputManager, this.isPortrait);
            if (handled) return;
        }
        
        // Continuous pointer drag handling for Settings audio sliders & Portrait scroll
        if (this.session.state === SessionState.SETTINGS || (this.isPortrait && (this.session.state === SessionState.MENU || this.session.state === SessionState.SHOP))) {
            const drag = this.inputManager.getActiveDragPointer ? this.inputManager.getActiveDragPointer() : null;
            if (drag) {
                const { virtX, virtY } = this._toVirtualCoords(drag.x, drag.y);
                this.session.handlePointerDrag(virtX, virtY, this.isPortrait, this.logicalHeight);
            } else if (this.session.resetPointerDrag) {
                this.session.resetPointerDrag();
            }
        }
        
        this.session.update(dt, this.inputManager);
    }
    
    render() {
        const dpr = window.devicePixelRatio || 1;
        this.ctx.save();
        
        // Clear full device screen to dark background
        this.ctx.fillStyle = '#0a0d14';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        
        // Scale to device pixel ratio and virtual coordinates
        this.ctx.scale(dpr, dpr);
        this.ctx.translate(this.offsetX, this.offsetY);
        this.ctx.scale(this.scale, this.scale);
        
        const isMenuOrSettings = this.session.state === SessionState.MENU ||
            this.session.state === SessionState.SHOP ||
            this.session.state === SessionState.SETTINGS ||
            this.session.state === SessionState.ONBOARDING;

        if (this.isPortrait && !isMenuOrSettings) {
            this.ctx.translate(0, this.corridorOffsetY);
        }
        
        // Viewport clipping mask
        this.ctx.beginPath();
        if (this.isPortrait) {
            this.ctx.rect(0, isMenuOrSettings ? 0 : -this.corridorOffsetY, this.logicalWidth, this.logicalHeight);
        } else {
            this.ctx.rect(0, 0, CONSTANTS.VIEW_WIDTH, CONSTANTS.VIEW_HEIGHT);
        }
        this.ctx.clip();
        
        // 1. Render Active Game Session (with Portrait camera tracking during gameplay)
        if (!isMenuOrSettings) {
            this.ctx.save();
            if (this.isPortrait) {
                const targetCamX = Math.max(0, Math.min(CONSTANTS.VIEW_WIDTH - this.logicalWidth, (this.session.player.x || 160) - 110));
                this.cameraX = targetCamX;
                this.ctx.translate(-this.cameraX, 0);
            } else {
                this.cameraX = 0;
            }
            this.session.render(this.ctx, this.corridorOffsetY);
            this.ctx.restore();
        } else {
            this.session.render(this.ctx, 0);
        }
        
        // 2. Render In-Game HUD (Always visible in play, pause, or death; hidden in menu, shop, settings, onboarding, and intro)
        if (this.session.state !== SessionState.MENU &&
            this.session.state !== SessionState.SHOP &&
            this.session.state !== SessionState.SETTINGS &&
            this.session.state !== SessionState.ONBOARDING &&
            this.session.state !== SessionState.INTRO) {
            Screens.renderHUD(this.ctx, this.session, this.audioManager.isMuted, this.isPortrait ? this.logicalWidth : CONSTANTS.VIEW_WIDTH);
        }
        
        // 3. Render State Overlays
        if (this.session.state === SessionState.MENU) {
            Screens.renderStartScreen(this.ctx, this.session, this.isPortrait);
        } else if (this.session.state === SessionState.SHOP) {
            ShopScreen.render(this.ctx, this.session, this.isPortrait);
        } else if (this.session.state === SessionState.PAUSED) {
            Screens.renderPauseOverlay(this.ctx, this.session, this.isPortrait ? this.logicalWidth : CONSTANTS.VIEW_WIDTH);
        } else if (this.session.state === SessionState.SETTINGS) {
            Screens.renderSettingsScreen(this.ctx, this.session, this.audioManager, this.isPortrait, this.isPortrait ? this.logicalWidth : CONSTANTS.VIEW_WIDTH);
        } else if (this.session.state === SessionState.GAMEOVER) {
            Screens.renderGameOverScreen(this.ctx, this.session, this.isPortrait ? this.logicalWidth : CONSTANTS.VIEW_WIDTH);
        }
        
        this.ctx.restore();
    }
}

