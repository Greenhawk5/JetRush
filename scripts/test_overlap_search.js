import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { getDifficultyConfig } from '../src/client/config/difficulty.js';
import { Collision } from '../src/client/engine/Collision.js';
import { ZapperType } from '../src/client/entities/Zapper.js';

// Mock audio & particle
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

// Test across 50 seeds and all 3 difficulties
const difficulties = ['cadet', 'pilot', 'ace'];
let totalViolations = 0;
let totalFramesChecked = 0;
let totalCoinsTested = 0;

console.log('Running deep forensic overlap search across 50 seeds...');

for (const diff of difficulties) {
    for (let seed = 1000; seed < 1050; seed++) {
        const session = new GameSession(mockAudio, mockParticles);
        session.difficulty = diff;
        session.diffConfig = getDifficultyConfig(diff);
        session.spawnDirector.reset(seed, diff);
        session.state = SessionState.PLAYING;
        
        const dt = 1 / 60;
        // Run for 3,000 meters
        while (session.distanceMeters < 3000 && session.state === SessionState.PLAYING) {
            // Player never dies during geometry audit
            session.player.y = -999;
            session.player.state = 'FLYING';
            
            // Step session
            session.update(dt, { isThrusting: false, consumeJustPressed: () => false, consumePause: () => false });
            totalFramesChecked++;
            
            // Check all active coins vs all active zappers on screen!
            for (const c of session.entities.coins) {
                if (!c.active) continue;
                totalCoinsTested++;
                for (const z of session.entities.zappers) {
                    if (!z.active) continue;
                    
                    // Check actual distance to zapper segment
                    const { x1, y1, x2, y2 } = z.getEndpoints();
                    const distSq = Collision.pointToSegmentDistanceSquared(c.x, c.y, x1, y1, x2, y2);
                    const dist = Math.sqrt(distSq);
                    
                    // Physical threshold: zapper electrode is 12px, coin is 10px. If dist < 22px, they visually overlap!
                    // If dist < 36px, it violates safety margin!
                    if (dist < 36.0) {
                        totalViolations++;
                        console.log(`[VIOLATION DETECTED!] Seed: ${seed}, Diff: ${diff}, DistM: ${session.distanceMeters}m`);
                        console.log(`   Coin at (${c.x.toFixed(1)}, ${c.y.toFixed(1)}), Zapper type ${z.type} at (${z.x.toFixed(1)}, ${z.y.toFixed(1)})`);
                        console.log(`   Segment (${x1.toFixed(1)}, ${y1.toFixed(1)}) to (${x2.toFixed(1)}, ${y2.toFixed(1)})`);
                        console.log(`   Euclidean Distance: ${dist.toFixed(2)}px (Threshold: 36px)`);
                    }
                }
            }
        }
    }
}

console.log(`Audit complete: ${totalFramesChecked} frames checked. Total violations (<36px): ${totalViolations}`);
