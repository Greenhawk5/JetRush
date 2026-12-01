// Verified physics and gameplay constants from reverse engineering research
export const CONSTANTS = {
    // App & Version Metadata
    APP_NAME: 'JET RUSH',
    GAME_VERSION: '2.4.0',
    DEBUG_GEOMETRY: false,
    
    // Virtual Viewport
    VIEW_WIDTH: 960,
    VIEW_HEIGHT: 540,
    ASPECT_RATIO: 16 / 9,
    
    // Altitudes
    CEILING_Y: 40.0,
    FLOOR_Y: 480.0,
    PLAYABLE_HEIGHT: 440.0,
    
    // Player Motion & Kinematics
    PLAYER_X: 160.0,
    PLAYER_WIDTH: 32.0,
    PLAYER_HEIGHT: 48.0,
    GRAVITY: 1300.0,             // px/s^2 downward
    JETPACK_THRUST: -1150.0,      // px/s^2 upward
    MAX_UPWARD_VELOCITY: -550.0,  // px/s
    MAX_DOWNWARD_VELOCITY: 680.0, // px/s
    
    // Death Kinematics
    DEATH_GRAVITY: 1500.0,
    DEATH_VX_RETENTION: 0.85,
    DEATH_BOUNCE_DAMP: 0.45,
    DEATH_FRICTION: -420.0,
    
    // Distance & Speed
    DISTANCE_DIVISOR: 12.0,      // 12 px = 1 meter
    START_VELOCITY: 220.0,       // px/s
    END_VELOCITY: 750.0,         // px/s
    SPEED_MAX_DISTANCE: 3500.0,  // meters
    SPEED_EXPONENT: 0.75,
    
    // Fixed Timestep
    TARGET_FPS: 60,
    FIXED_DELTA: 1 / 60,
    
    // Colors
    COLORS: {
        BACKGROUND: '#10141c',
        FLOOR: '#222834',
        CEILING: '#1a1f2b',
        HAZARD_YELLOW: '#ffcc00',
        PLASMA_CYAN: '#00e5ff',
        MISSILE_RED: '#ff3344',
        COIN_GOLD: '#ffd700',
        COIN_HIGHLIGHT: '#fff8b0',
        HUD_TEXT: '#ffffff',
        HUD_ACCENT: '#00ffcc',
        SCIENTIST_COAT: '#e0e6ed'
    }
};

