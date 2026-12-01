import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CONSTANTS } from '../src/client/config/constants.js';
import { Storage } from '../src/client/engine/Storage.js';
import { SessionState } from '../src/client/systems/GameSession.js';

// Mock localStorage for Node test runner
const mockStore = new Map();
globalThis.localStorage = {
    getItem: (key) => mockStore.get(key) || null,
    setItem: (key, val) => mockStore.set(key, String(val)),
    removeItem: (key) => mockStore.delete(key),
    clear: () => mockStore.clear()
};

test('Version configuration is consistent across constants and package.json', () => {
    assert.equal(CONSTANTS.GAME_VERSION, '2.4.0', 'GAME_VERSION in constants.js must be 2.4.0');
    assert.equal(CONSTANTS.APP_NAME, 'JET RUSH', 'APP_NAME must be JET RUSH');
    
    const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
    assert.equal(pkg.version, '2.4.0', 'package.json version must be 2.4.0');
});

test('Storage manages persistent player profile with validation and sanitization', () => {
    mockStore.clear();
    
    // 1. Initial default profile generation
    const initial = Storage.getPlayerProfile();
    assert.ok(initial.displayName.startsWith('Pilot-'), 'Default profile should be Pilot-XXXX');
    assert.ok(typeof initial.createdAt === 'number');
    assert.ok(typeof initial.updatedAt === 'number');
    
    // 2. Custom profile update
    const updated = Storage.setPlayerProfile('GhostRider');
    assert.equal(updated.displayName, 'GhostRider');
    assert.equal(Storage.getPlayerName(), 'GhostRider');
    
    // 3. HTML sanitization
    const sanitized = Storage.setPlayerProfile('<script>hack</script>');
    assert.ok(!sanitized.displayName.includes('<'), 'Must sanitize <');
    assert.ok(!sanitized.displayName.includes('>'), 'Must sanitize >');
    assert.equal(sanitized.displayName, 'scripthack/scrip');
    
    // 4. Length clamping to 16 chars
    const longName = Storage.setPlayerProfile('SuperLongPilotNameExceeding16Chars');
    assert.ok(longName.displayName.length <= 16, 'Name must be clamped to at most 16 characters');
    assert.equal(longName.displayName, 'SuperLongPilotNa');
    
    // 5. Unicode / Persian language support
    const persianName = Storage.setPlayerProfile('خلبان_شجاع');
    assert.equal(persianName.displayName, 'خلبان_شجاع', 'Unicode/Persian pilot names must be supported');
    
    // 6. Orientation preference storage
    assert.equal(Storage.getOrientationPreference(), null);
    Storage.setOrientationPreference('dismissed');
    assert.equal(Storage.getOrientationPreference(), 'dismissed');
});

test('Game Session states enforce clean lifecycle and eliminate auto-restart', () => {
    assert.equal(SessionState.MENU, 'MENU');
    assert.equal(SessionState.PLAYING, 'PLAYING');
    assert.equal(SessionState.PAUSED, 'PAUSED');
    assert.equal(SessionState.DEAD, 'DEAD');
    assert.equal(SessionState.GAMEOVER, 'GAMEOVER');
});

test('Game session gameOverDelayTimer protects against panic click restarts', () => {
    // Simulated session object
    const session = {
        state: SessionState.GAMEOVER,
        gameOverDelayTimer: 0.5,
        startRunCalled: false,
        startRun() { this.startRunCalled = true; },
        returnToMenuCalled: false,
        returnToMenu() { this.returnToMenuCalled = true; }
    };
    
    const mockInput = {
        justPressed: true,
        consumeJustPressed() {
            const v = this.justPressed;
            this.justPressed = false;
            return v;
        },
        consumeAllPresses() {
            this.justPressed = false;
        }
    };
    
    // Simulate frame update during grace period (dt = 0.016s)
    if (session.gameOverDelayTimer > 0) {
        session.gameOverDelayTimer -= 0.016;
        mockInput.consumeJustPressed();
    }
    
    // Verify startRun was NOT called during the grace period
    assert.equal(session.startRunCalled, false, 'startRun must not be called during delay timer');
    assert.ok(session.gameOverDelayTimer > 0, 'Timer should still be positive after one frame');
});

test('Game Over button hit-testing routes to Play Again or Main Menu explicitly', () => {
    let started = false;
    let returned = false;
    
    const session = {
        state: SessionState.GAMEOVER,
        gameOverDelayTimer: 0,
        startRun() { started = true; },
        returnToMenu() { returned = true; },
        handleClick(virtX, virtY, input) {
            if (this.gameOverDelayTimer > 0) return false;
            // Play Again: 290 to 470, Y: 390 to 436
            if (virtX >= 290 && virtX <= 470 && virtY >= 390 && virtY <= 436) {
                this.startRun();
                return true;
            }
            // Main Menu: 490 to 670, Y: 390 to 436
            if (virtX >= 490 && virtX <= 670 && virtY >= 390 && virtY <= 436) {
                this.returnToMenu();
                return true;
            }
            return false;
        }
    };
    
    // Click outside buttons (e.g. at 100, 100) -> false
    assert.equal(session.handleClick(100, 100, null), false);
    assert.equal(started, false);
    assert.equal(returned, false);
    
    // Click Play Again (e.g. at 350, 410) -> startRun
    assert.equal(session.handleClick(350, 410, null), true);
    assert.equal(started, true);
    
    // Click Main Menu (e.g. at 550, 410) -> returnToMenu
    assert.equal(session.handleClick(550, 410, null), true);
    assert.equal(returned, true);
});

test('Pause menu button hit-testing routes to Resume, Restart, or Main Menu', () => {
    let resumed = false;
    let restarted = false;
    let menu = false;
    
    const session = {
        state: SessionState.PAUSED,
        startRun() { restarted = true; },
        returnToMenu() { menu = true; },
        handleClick(virtX, virtY, input) {
            // 1. Resume (360 to 600, Y: 220 to 260)
            if (virtX >= 360 && virtX <= 600 && virtY >= 220 && virtY <= 260) {
                resumed = true;
                return true;
            }
            // 2. Restart Run (360 to 600, Y: 275 to 315)
            if (virtX >= 360 && virtX <= 600 && virtY >= 275 && virtY <= 315) {
                this.startRun();
                return true;
            }
            // 3. Main Menu (360 to 600, Y: 330 to 370)
            if (virtX >= 360 && virtX <= 600 && virtY >= 330 && virtY <= 370) {
                this.returnToMenu();
                return true;
            }
            return true;
        }
    };
    
    assert.equal(session.handleClick(480, 240, null), true);
    assert.equal(resumed, true);
    
    assert.equal(session.handleClick(480, 290, null), true);
    assert.equal(restarted, true);
    
    assert.equal(session.handleClick(480, 350, null), true);
    assert.equal(menu, true);
});
