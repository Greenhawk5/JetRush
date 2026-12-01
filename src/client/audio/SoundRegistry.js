// Canonical Sound Cue Registry: Gain Staging, Voice Pooling, Priority & Pitch Spread
export const PENTATONIC_SCALE_RATIOS = [
    1.0,       // C
    1.122462,  // D
    1.259921,  // E
    1.498307,  // G
    1.681793,  // A
    2.0,       // C+1
    2.244924   // D+1
];

export const SoundCueId = {
    JETPACK_START: 'jetpack_start',
    JETPACK_LOOP: 'jetpack_loop',
    MG_FIRE_LOOP: 'mg_fire_loop',
    JETPACK_STOP: 'jetpack_stop',
    PLAYER_LAND: 'player_land',
    FOOTSTEP: 'footstep',
    BULLET_GROUND_HIT: 'bullet_ground_hit',
    COIN_PICKUP: 'coin_pickup',
    ZAPPER_BUZZ: 'zapper_buzz',
    LASER_WARNING: 'laser_warning',
    LASER_START: 'laser_start',
    LASER_FIRE: 'laser_fire',
    LASER_STOP: 'laser_stop',
    MISSILE_WARNING: 'missile_warning',
    MISSILE_LAUNCH: 'missile_launch',
    EXPLOSION: 'explosion',
    WALL_SMASH: 'wall_smash',
    PLAYER_HURT: 'player_hurt',
    PLAYER_SLIDE: 'player_slide',
    SCIENTIST_PANIC: 'scientist_panic',
    SCIENTIST_TRIP: 'scientist_trip',
    SCIENTIST_HIT: 'scientist_hit',
    SCIENTIST_BOUNCE: 'scientist_bounce',
    UI_CLICK: 'ui_click',
    UI_BACK: 'ui_back',
    UI_HOVER: 'ui_hover',
    UI_PAUSE: 'ui_pause',
    UI_WHOOSH: 'ui_whoosh',
    NEW_RECORD: 'new_record',
    // Phase 9 Power-ups, Vehicles & Jetpack Weapon Signatures
    POWERUP_ACTIVATE: 'powerup_activate',
    POWERUP_EXPIRE: 'powerup_expire',
    SHIELD_ACTIVATE: 'shield_activate',
    SHIELD_HIT: 'shield_hit',
    VEHICLE_ENTER: 'vehicle_enter',
    VEHICLE_DESTROY: 'vehicle_destroy',
    VEHICLE_ACTION: 'vehicle_action',
    VEHICLE_WEAPON: 'vehicle_weapon',
    WEAPON_SHOT: 'weapon_shot'
};

export const SOUND_REGISTRY = {
    [SoundCueId.JETPACK_START]: {
        bus: 'sfx', assets: ['jetpack_start'], gain: 0.42, priority: 9, maxVoices: 1, cooldownMs: 60,
        pitchMin: 0.96, pitchMax: 1.04, synth: 'jetpack_start'
    },
    [SoundCueId.JETPACK_LOOP]: {
        bus: 'sfx', assets: ['jetpack_loop'], gain: 0.34, priority: 10, maxVoices: 1, loop: true,
        pitchMin: 1.0, pitchMax: 1.0, synth: 'jetpack_loop'
    },
    [SoundCueId.MG_FIRE_LOOP]: {
        bus: 'sfx', assets: ['mg_fire_loop'], gain: 0.25, priority: 9, maxVoices: 1, loop: true,
        pitchMin: 0.98, pitchMax: 1.02, synth: 'mg_fire_loop'
    },
    [SoundCueId.JETPACK_STOP]: {
        bus: 'sfx', assets: ['jetpack_stop'], gain: 0.36, priority: 8, maxVoices: 1, cooldownMs: 70,
        pitchMin: 0.96, pitchMax: 1.04, synth: 'jetpack_stop'
    },
    [SoundCueId.PLAYER_LAND]: {
        bus: 'sfx', assets: ['player_land'], gain: 0.38, priority: 6, maxVoices: 2, cooldownMs: 90,
        pitchMin: 0.94, pitchMax: 1.06, synth: 'player_land'
    },
    [SoundCueId.FOOTSTEP]: {
        bus: 'sfx', assets: ['footstep_1'], gain: 0.16, priority: 2, maxVoices: 2, cooldownMs: 140,
        pitchMin: 0.92, pitchMax: 1.12, synth: 'footstep'
    },
    [SoundCueId.BULLET_GROUND_HIT]: {
        bus: 'sfx', assets: [], gain: 0.12, priority: 2, maxVoices: 3, cooldownMs: 55,
        pitchMin: 0.88, pitchMax: 1.18, synth: 'bullet_ground_hit'
    },
    [SoundCueId.COIN_PICKUP]: {
        bus: 'sfx', assets: ['coin_1', 'coin_2'], gain: 0.48, priority: 6, maxVoices: 6, cooldownMs: 22,
        pitchMin: 0.99, pitchMax: 1.01, synth: 'coin_pickup'
    },
    [SoundCueId.ZAPPER_BUZZ]: {
        bus: 'sfx', assets: ['zapper_pop'], gain: 0.72, priority: 10, maxVoices: 2, cooldownMs: 160,
        pitchMin: 0.96, pitchMax: 1.04, synth: 'zapper_buzz'
    },
    [SoundCueId.LASER_WARNING]: {
        bus: 'sfx', assets: ['laser_warning'], gain: 0.56, priority: 8, maxVoices: 2, cooldownMs: 220,
        pitchMin: 0.98, pitchMax: 1.02, synth: 'laser_warning'
    },
    [SoundCueId.LASER_START]: {
        bus: 'sfx', assets: ['laser_start'], gain: 0.58, priority: 9, maxVoices: 2, cooldownMs: 120,
        pitchMin: 0.97, pitchMax: 1.03, synth: 'laser_start'
    },
    [SoundCueId.LASER_FIRE]: {
        bus: 'sfx', assets: ['laser_fire'], gain: 0.42, priority: 8, maxVoices: 1, loop: true,
        pitchMin: 1.0, pitchMax: 1.0, synth: 'laser_fire'
    },
    [SoundCueId.LASER_STOP]: {
        bus: 'sfx', assets: ['laser_stop'], gain: 0.40, priority: 7, maxVoices: 2, cooldownMs: 120,
        pitchMin: 0.96, pitchMax: 1.04, synth: 'laser_stop'
    },
    [SoundCueId.MISSILE_WARNING]: {
        bus: 'sfx', assets: ['missile_warning'], gain: 0.62, priority: 8, maxVoices: 3, cooldownMs: 180,
        pitchMin: 0.98, pitchMax: 1.04, synth: 'missile_warning'
    },
    [SoundCueId.MISSILE_LAUNCH]: {
        bus: 'sfx', assets: ['missile_launch'], gain: 0.48, priority: 7, maxVoices: 2, cooldownMs: 150,
        pitchMin: 0.95, pitchMax: 1.05, synth: 'missile_launch'
    },
    [SoundCueId.EXPLOSION]: {
        bus: 'sfx', assets: ['explosion'], gain: 0.76, priority: 10, maxVoices: 2, cooldownMs: 140,
        pitchMin: 0.94, pitchMax: 1.06, synth: 'explosion'
    },
    [SoundCueId.WALL_SMASH]: {
        bus: 'sfx', assets: ['wall_smash'], gain: 0.80, priority: 10, maxVoices: 1, cooldownMs: 120,
        pitchMin: 0.96, pitchMax: 1.04, synth: 'wall_smash'
    },
    [SoundCueId.PLAYER_HURT]: {
        bus: 'sfx', assets: ['player_hurt'], gain: 0.60, priority: 10, maxVoices: 1, cooldownMs: 150,
        pitchMin: 0.97, pitchMax: 1.03, synth: 'player_hurt'
    },
    [SoundCueId.PLAYER_SLIDE]: {
        bus: 'sfx', assets: ['player_slide'], gain: 0.44, priority: 6, maxVoices: 1, cooldownMs: 250,
        pitchMin: 0.95, pitchMax: 1.05, synth: 'player_slide'
    },
    [SoundCueId.SCIENTIST_PANIC]: {
        bus: 'sfx', assets: [], gain: 0.28, priority: 4, maxVoices: 2, cooldownMs: 360,
        pitchMin: 0.88, pitchMax: 1.18, synth: 'scientist_panic'
    },
    [SoundCueId.SCIENTIST_TRIP]: {
        bus: 'sfx', assets: ['worker_trip'], gain: 0.34, priority: 4, maxVoices: 2, cooldownMs: 220,
        pitchMin: 0.92, pitchMax: 1.08, synth: 'scientist_trip'
    },
    [SoundCueId.SCIENTIST_HIT]: {
        bus: 'sfx', assets: ['worker_pop'], gain: 0.46, priority: 6, maxVoices: 3, cooldownMs: 70,
        pitchMin: 0.90, pitchMax: 1.12, synth: 'scientist_hit'
    },
    [SoundCueId.SCIENTIST_BOUNCE]: {
        bus: 'sfx', assets: ['worker_bounce'], gain: 0.30, priority: 3, maxVoices: 2, cooldownMs: 120,
        pitchMin: 0.90, pitchMax: 1.14, synth: 'scientist_bounce'
    },
    [SoundCueId.UI_CLICK]: {
        bus: 'ui', assets: ['ui_click'], gain: 0.45, priority: 9, maxVoices: 2, cooldownMs: 45,
        pitchMin: 0.98, pitchMax: 1.02, synth: 'ui_click'
    },
    [SoundCueId.UI_BACK]: {
        bus: 'ui', assets: ['ui_back'], gain: 0.42, priority: 9, maxVoices: 2, cooldownMs: 45,
        pitchMin: 0.98, pitchMax: 1.02, synth: 'ui_back'
    },
    [SoundCueId.UI_HOVER]: {
        bus: 'ui', assets: ['ui_hover'], gain: 0.24, priority: 3, maxVoices: 2, cooldownMs: 75,
        pitchMin: 0.96, pitchMax: 1.06, synth: 'ui_hover'
    },
    [SoundCueId.UI_PAUSE]: {
        bus: 'ui', assets: ['ui_pause'], gain: 0.50, priority: 9, maxVoices: 1, cooldownMs: 80,
        pitchMin: 1.0, pitchMax: 1.0, synth: 'ui_pause'
    },
    [SoundCueId.UI_WHOOSH]: {
        bus: 'ui', assets: ['ui_whoosh'], gain: 0.36, priority: 5, maxVoices: 2, cooldownMs: 120,
        pitchMin: 0.96, pitchMax: 1.04, synth: 'ui_whoosh'
    },
    [SoundCueId.NEW_RECORD]: {
        bus: 'ui', assets: ['new_record'], gain: 0.62, priority: 10, maxVoices: 1, cooldownMs: 500,
        pitchMin: 1.0, pitchMax: 1.0, synth: 'new_record'
    },
    [SoundCueId.POWERUP_ACTIVATE]: {
        bus: 'sfx', assets: [], gain: 0.62, priority: 8, maxVoices: 1, cooldownMs: 120,
        pitchMin: 0.98, pitchMax: 1.04, synth: 'powerup_activate'
    },
    [SoundCueId.POWERUP_EXPIRE]: {
        bus: 'sfx', assets: [], gain: 0.48, priority: 6, maxVoices: 1, cooldownMs: 150,
        pitchMin: 0.98, pitchMax: 1.02, synth: 'powerup_expire'
    },
    [SoundCueId.SHIELD_ACTIVATE]: {
        bus: 'sfx', assets: [], gain: 0.64, priority: 8, maxVoices: 1, cooldownMs: 120,
        pitchMin: 0.98, pitchMax: 1.02, synth: 'shield_activate'
    },
    [SoundCueId.SHIELD_HIT]: {
        bus: 'sfx', assets: [], gain: 0.72, priority: 9, maxVoices: 1, cooldownMs: 200,
        pitchMin: 0.96, pitchMax: 1.04, synth: 'shield_hit'
    },
    [SoundCueId.VEHICLE_ENTER]: {
        bus: 'sfx', assets: [], gain: 0.70, priority: 9, maxVoices: 1, cooldownMs: 250,
        pitchMin: 0.98, pitchMax: 1.02, synth: 'vehicle_enter'
    },
    [SoundCueId.VEHICLE_DESTROY]: {
        bus: 'sfx', assets: ['explosion'], gain: 0.78, priority: 10, maxVoices: 1, cooldownMs: 250,
        pitchMin: 0.82, pitchMax: 0.92, synth: 'explosion'
    },
    [SoundCueId.VEHICLE_ACTION]: {
        bus: 'sfx', assets: [], gain: 0.54, priority: 6, maxVoices: 2, cooldownMs: 75,
        pitchMin: 0.94, pitchMax: 1.06, synth: 'vehicle_action'
    },
    [SoundCueId.VEHICLE_WEAPON]: {
        bus: 'sfx', assets: [], gain: 0.50, priority: 6, maxVoices: 2, cooldownMs: 85,
        pitchMin: 0.92, pitchMax: 1.08, synth: 'vehicle_weapon'
    },
    [SoundCueId.WEAPON_SHOT]: {
        bus: 'sfx', assets: [], gain: 0.28, priority: 3, maxVoices: 2, cooldownMs: 65,
        pitchMin: 0.94, pitchMax: 1.08, synth: 'weapon_shot'
    }
};

