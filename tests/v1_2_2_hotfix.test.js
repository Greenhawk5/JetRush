import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { decodeBase91 } from '../src/shared/Base91.js';

// Polyfill localStorage
if (typeof globalThis.localStorage === 'undefined') {
    const memStore = new Map();
    globalThis.localStorage = {
        getItem: (k) => memStore.get(k) ?? null,
        setItem: (k, v) => memStore.set(k, String(v)),
        removeItem: (k) => memStore.delete(k),
        clear: () => memStore.clear()
    };
}

import { CONSTANTS } from '../src/client/config/constants.js';
import { BRANDED_WORD_PATTERNS, STANDARD_COIN_PATTERNS } from '../src/client/config/patterns.js';
import { Difficulty, getDifficultyConfig } from '../src/client/config/difficulty.js';
import { Collision } from '../src/client/engine/Collision.js';
import { InputManager } from '../src/client/engine/InputManager.js';
import { Zapper, ZapperType } from '../src/client/entities/Zapper.js';
import { Coin, CoinType } from '../src/client/entities/Coin.js';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { i18n } from '../src/client/i18n/I18n.js';
import {
    SpawnDirector,
    isCoinZapperClear,
    isZapperClearOfCoins,
    isValidCollectiblePosition
} from '../src/client/systems/SpawnDirector.js';

const mockAudio = {
    init() {},
    playZapperBuzz() {},
    playExplosion() {},
    playCoin() {},
    playMissileWarning() {},
    playLaserCharge() {},
    stopThrust() {},
    setMuted() {},
    isMuted: false
};
const mockParticles = {
    spawn() {},
    spawnExplosion() {},
    spawnSmoke() {},
    spawnGroundHit() {},
    clear() {},
    update() {},
    render() {}
};

// --- SECTION 1: PRODUCTION BUNDLE & SYNTAX COMPILATION ---

test('v1.2.2 Client Bundle compiles cleanly with zero syntax errors', () => {
    const bundleContent = fs.readFileSync(path.resolve('bundle.js'), 'utf8');
    const match = bundleContent.match(/(?:const INLINED_CLIENT_JS = |function getInlinedClientJs\(\) \{\r?\nreturn )((?:\".*?\")|(?:`[\s\S]*?`));(?:\r?\n\})?\r?\n\r?\naddEventListener/s);
    assert.ok(match, 'bundle.js must contain inlined client JS payload');
    
    const rawPayload = match[1].startsWith('"')
        ? JSON.parse(match[1])
        : vm.runInNewContext(match[1]);
    const clientJs = rawPayload.startsWith('~GZB91:')
        ? gunzipSync(Buffer.from(decodeBase91(rawPayload.slice(7)))).toString('utf8')
        : rawPayload;
    assert.ok(clientJs.length > 50000, 'Client JS must be substantial (>50KB)');
    
    // vm.compileFunction strictly parses client JS as executable code
    assert.doesNotThrow(() => {
        vm.compileFunction(clientJs, [], { filename: 'clientBundle.js' });
    }, 'Client JavaScript must compile without any SyntaxError');
});

test('v2.4.0 Version metadata is synchronized across all layers', () => {
    assert.equal(CONSTANTS.GAME_VERSION, '2.4.0');
    const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
    assert.equal(pkg.version, '2.4.0');
});

// --- SECTION 2: MAIN MENU INPUT ISOLATION ---

test('Main Menu: ONLY Launch Mission button starts gameplay', () => {
    const prevLang = i18n.getLanguage();
    i18n.setLanguage('en');
    const session = new GameSession(mockAudio, mockParticles);
    session.state = SessionState.MENU;
    const input = new InputManager({ addEventListener: () => {} });
    
    // 1. Click empty space in operations column (e.g. (50, 50))
    session.handleClick(50, 50, input);
    assert.equal(session.state, SessionState.MENU, 'Clicking empty space must not start run');
    
    // 2. Click Daily Mission card (e.g. (100, 90))
    session.handleClick(100, 90, input);
    assert.equal(session.state, SessionState.MENU, 'Clicking Daily Mission card must not start run');
    
    // 3. Click controls guide card (e.g. (100, 370))
    session.handleClick(100, 370, input);
    assert.equal(session.state, SessionState.MENU, 'Clicking controls guide must not start run');
    
    // 4. Click stats card (e.g. (100, 420))
    session.handleClick(100, 420, input);
    assert.equal(session.state, SessionState.MENU, 'Clicking personal best stats must not start run');
    
    // 5. Click header or footer
    session.handleClick(50, 20, input);
    session.handleClick(50, 530, input);
    assert.equal(session.state, SessionState.MENU, 'Clicking header/footer must not start run');
    
    // 6. Click Leaderboard (right column, e.g. (600, 200))
    session.handleClick(600, 200, input);
    assert.equal(session.state, SessionState.MENU, 'Clicking leaderboard must not start run');
    
    // 7. Click Difficulty cards (switches difficulty, does NOT start run)
    session.handleClick(300, 200, input); // Pilot
    assert.equal(session.difficulty, 'pilot');
    assert.equal(session.state, SessionState.MENU, 'Selecting difficulty must not start run');
    
    session.handleClick(400, 200, input); // Ace
    assert.equal(session.difficulty, 'ace');
    assert.equal(session.state, SessionState.MENU, 'Selecting Ace difficulty must not start run');
    
    // 8. Pointerdown anywhere does NOT start run via update()
    input.justPressed = true;
    session.update(1 / 60, input);
    assert.equal(session.state, SessionState.MENU, 'Pointerdown must not trigger startRun in menu');
    
    // 9. Primary Launch Mission button (X: 28 to 518, Y: 276 to 340) INTENTIONALLY starts run via INTRO -> PLAYING!
    session.handleClick(250, 300, input);
    assert.equal(session.state, SessionState.INTRO, 'Clicking Launch Mission button MUST start the run via INTRO');
    for (let i = 0; i < 95 && session.state === SessionState.INTRO; i++) {
        session.update(1 / 60, input);
    }
    assert.equal(session.state, SessionState.PLAYING, 'INTRO must transition cleanly to PLAYING');
});

test('Main Menu: Keyboard Space intentionally starts the run', () => {
    const session = new GameSession(mockAudio, mockParticles);
    session.state = SessionState.MENU;
    const input = new InputManager({ addEventListener: () => {} });
    
    input.keyboardJustPressed = true;
    session.update(1 / 60, input);
    assert.equal(session.state, SessionState.INTRO, 'Space keypress in menu must start the run via INTRO');
    for (let i = 0; i < 95 && session.state === SessionState.INTRO; i++) {
        session.update(1 / 60, input);
    }
    assert.equal(session.state, SessionState.PLAYING, 'INTRO must hand off cleanly to PLAYING');
});

// --- SECTION 3: COIN-ZAPPER COLLISION CLEARANCE & MUTUAL SAFETY ---

test('Capsule geometry: coin within safety margin (42px) of straight electric beam is rejected', () => {
    // Horizontal zapper centered at (500, 200) with length 140 -> endpoints (430, 200) to (570, 200)
    const zapper = new Zapper(500, 200, ZapperType.HORIZONTAL, 140);
    const coinRadius = 10.0;
    
    // 1. Direct hit on segment
    assert.equal(isCoinZapperClear(500, 200, coinRadius, zapper, 42.0), false);
    // 2. Near segment within 40px
    assert.equal(isCoinZapperClear(500, 235, coinRadius, zapper, 42.0), false);
    // 3. Near electrode node cap (outer cap is at (430, 200) and (570, 200))
    assert.equal(isCoinZapperClear(410, 200, coinRadius, zapper, 42.0), false);
    assert.equal(isCoinZapperClear(590, 200, coinRadius, zapper, 42.0), false);
    
    // 4. Safely clear (> 70px away)
    assert.equal(isCoinZapperClear(500, 280, coinRadius, zapper, 42.0), true);
});

test('Rotating Zapper geometry: rejects coins anywhere inside full swept disk', () => {
    // Rotating zapper centered at (500, 260) with length 130 -> swept disk radius 65 + 12 = 77px
    const zapper = new Zapper(500, 260, ZapperType.ROTATING, 130);
    const coinRadius = 10.0;
    
    // Even if initial angle is 0 (horizontal), a coin at (500, 330) (vertical offset 70px)
    // will be struck during rotation and must be rejected!
    assert.equal(isCoinZapperClear(500, 330, coinRadius, zapper, 42.0), false);
    assert.equal(isCoinZapperClear(500, 190, coinRadius, zapper, 42.0), false);
    
    // Clear outside swept disk (500, 260 + 135 = 395)
    assert.equal(isCoinZapperClear(500, 400, coinRadius, zapper, 42.0), true);
});

test('Mutual clearance: Proposed Zapper cannot spawn on active uncollected coins', () => {
    const coins = [
        new Coin(1000, 200, CoinType.STANDARD),
        new Coin(1024, 200, CoinType.STANDARD)
    ];
    
    const collidingZapper = new Zapper(1010, 200, ZapperType.HORIZONTAL, 140);
    assert.equal(isZapperClearOfCoins(collidingZapper, coins, 42.0), false);
    
    const safeZapper = new Zapper(1010, 380, ZapperType.HORIZONTAL, 140);
    assert.equal(isZapperClearOfCoins(safeZapper, coins, 42.0), true);
});

// --- SECTION 4: COLLECTIBLE FREQUENCY & STANDARD PATTERN DOMINANCE ---

test('Collectible frequency: Standard patterns dominate (>=80%) and word patterns are rare special events', () => {
    let totalFormations = 0;
    let wordFormations = 0;
    let minObservedSeparation = 99999;
    
    const runs = 50;
    for (let s = 100; s < 100 + runs; s++) {
        const director = new SpawnDirector(s, Difficulty.PILOT);
        let lastWordDist = -9999;
        let distancePx = 0;
        let distanceMeters = 0;
        
        while (distanceMeters < 3000) {
            distancePx += 12;
            distanceMeters = Math.floor(distancePx / 12);
            
            if (distancePx >= director.nextCoinDistance) {
                const pattern = director.selectNextCoinPattern(distanceMeters);
                totalFormations++;
                if (pattern.isWord) {
                    wordFormations++;
                    if (lastWordDist > 0) {
                        const sep = distanceMeters - lastWordDist;
                        if (sep < minObservedSeparation) minObservedSeparation = sep;
                    }
                    lastWordDist = distanceMeters;
                    director.lastWordFormationDistance = distanceMeters;
                }
                director.nextCoinDistance = distancePx + 650;
            }
        }
    }
    
    const wordsPerKm = (wordFormations / runs) / 3;
    const stdPct = ((totalFormations - wordFormations) / totalFormations) * 100;
    
    assert.ok(stdPct >= 80.0, `Standard coin patterns must be >=80% of all spawns (got ${stdPct.toFixed(1)}%)`);
    // v1.3.0 Phase A reduced overall formation frequency while keeping branded word formations rare (~1-2.2/1,000m)
    assert.ok(wordsPerKm >= 0.8 && wordsPerKm <= 2.4, `Word formations must remain rare in v1.3.0 (got ${wordsPerKm.toFixed(2)})`);
    assert.ok(minObservedSeparation >= 200, `Word formations must be separated by at least 200m (got ${minObservedSeparation}m)`);
});

// --- SECTION 5: 100 SEED INDEPENDENT GEOMETRIC SIMULATION AUDIT ---

test('100 independent seeds over continuous flight produce EXACTLY ZERO coin-zapper overlaps', () => {
    let violations = 0;
    
    for (let seed = 2000; seed < 2100; seed++) {
        const session = new GameSession(mockAudio, mockParticles);
        session.difficulty = (seed % 3 === 0) ? 'cadet' : ((seed % 3 === 1) ? 'pilot' : 'ace');
        session.diffConfig = getDifficultyConfig(session.difficulty);
        session.spawnDirector.reset(seed, session.difficulty);
        session.state = SessionState.PLAYING;
        
        const dt = 1 / 60;
        while (session.distanceMeters < 1500 && session.state === SessionState.PLAYING) {
            session.player.y = -999;
            session.player.state = 'FLYING';
            session.update(dt, { isThrusting: false, consumeJustPressed: () => false, consumePause: () => false });
            
            for (let i = 0; i < session.entities.coins.length; i++) {
                const c = session.entities.coins[i];
                if (!c.active) continue;
                for (let j = 0; j < session.entities.zappers.length; j++) {
                    const z = session.entities.zappers[j];
                    if (!z.active) continue;
                    
                    const { x1, y1, x2, y2 } = z.getEndpoints();
                    const distSq = Collision.pointToSegmentDistanceSquared(c.x, c.y, x1, y1, x2, y2);
                    // Physical visual contact is under 22px (electrode 12px + coin 10px)
                    if (distSq < 24.0 * 24.0) {
                        violations++;
                    }
                }
            }
        }
    }
    
    assert.equal(violations, 0, 'Must produce EXACTLY ZERO direct coin-Zapper overlaps across 100 seeds');
});

