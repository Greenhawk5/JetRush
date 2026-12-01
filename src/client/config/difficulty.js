// Jet Rush — Difficulty Modes & Parameter Configuration v1.2.0

export const Difficulty = {
    CADET: 'cadet',
    PILOT: 'pilot',
    ACE: 'ace'
};

export const DIFFICULTY_CONFIG = {
    [Difficulty.CADET]: {
        id: 'cadet',
        name: 'CADET',
        subtitle: 'RELAXED FLIGHT',
        description: 'For learning & exploring. Slower speed, wider gaps, and forgiving flight.',
        accentColor: '#00e5ff',
        badgeBg: 'rgba(0, 229, 255, 0.15)',
        badgeBorder: '#00e5ff',
        
        // Kinematics & Speed Curve
        startVelocity: 175.0,       // px/s (forgiving launch)
        endVelocity: 590.0,         // px/s
        speedExponent: 0.65,        // Gentle ramp
        speedMaxDistance: 4600.0,   // Smooth progression curve
        
        // Hazard Spawning & Density
        obstacleGapMin: 560,        // px min gap between obstacles
        obstacleGapMax: 860,        // px max gap
        zapperLengthScale: 0.88,    // Shorter hazards for wider corridors
        missileStartDistance: 750,  // meters
        missileWarningTime: 1.85,   // seconds warning
        missileDelayBase: 12.5,     // seconds between missiles
        laserStartDistance: 1750,   // meters
        laserCooldownBuffer: 750.0,
        
        // Collectibles (Rebalanced in v1.6.0 for breathable, rewarding corridors)
        coinFrequencyMultiplier: 1.05,
        coinPatternCooldown: 1480,
        coinPatternJitterMax: 380,
        coinStreakChance: 0.08
    },
    
    [Difficulty.PILOT]: {
        id: 'pilot',
        name: 'PILOT',
        subtitle: 'BALANCED STANDARD',
        description: 'The canonical Jet Rush experience. Balanced speed and standard pacing.',
        accentColor: '#ffcc00',
        badgeBg: 'rgba(255, 204, 0, 0.15)',
        badgeBorder: '#ffcc00',
        
        // Kinematics & Speed Curve
        startVelocity: 205.0,
        endVelocity: 730.0,
        speedExponent: 0.75,
        speedMaxDistance: 3600.0,
        
        // Hazard Spawning & Density
        obstacleGapMin: 430,
        obstacleGapMax: 720,
        zapperLengthScale: 0.96,
        missileStartDistance: 500,
        missileWarningTime: 1.40,
        missileDelayBase: 9.5,
        laserStartDistance: 1150,
        laserCooldownBuffer: 540.0,
        
        // Collectibles (Rebalanced in v1.6.0 to match original RE breathing pacing)
        coinFrequencyMultiplier: 1.00,
        coinPatternCooldown: 1780,
        coinPatternJitterMax: 460,
        coinStreakChance: 0.06
    },
    
    [Difficulty.ACE]: {
        id: 'ace',
        name: 'ACE',
        subtitle: 'HIGH VELOCITY',
        description: 'Demanding flight for veteran pilots. Fast acceleration and intense hazard density.',
        accentColor: '#ff3344',
        badgeBg: 'rgba(255, 51, 68, 0.15)',
        badgeBorder: '#ff3344',
        
        // Kinematics & Speed Curve
        startVelocity: 245.0,
        endVelocity: 880.0,
        speedExponent: 0.86,
        speedMaxDistance: 2900.0,
        
        // Hazard Spawning & Density
        obstacleGapMin: 310,
        obstacleGapMax: 550,
        zapperLengthScale: 1.04,
        missileStartDistance: 320,
        missileWarningTime: 0.95,
        missileDelayBase: 6.2,
        laserStartDistance: 720,
        laserCooldownBuffer: 390.0,
        
        // Collectibles (Rebalanced in v1.6.0 for high-velocity clarity & precision lines)
        coinFrequencyMultiplier: 0.92,
        coinPatternCooldown: 2040,
        coinPatternJitterMax: 520,
        coinStreakChance: 0.04
    }
};

export function getDifficultyConfig(diff) {
    return DIFFICULTY_CONFIG[diff] || DIFFICULTY_CONFIG[Difficulty.PILOT];
}

