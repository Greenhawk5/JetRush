// Jet Rush v2.2.0 — Shared Deterministic Power-up & Vehicle Definitions
// Single source of truth imported by BOTH client runtime and server SimulationCore.js
// NEVER use Math.random() or wall-clock time here; every duration is an exact 60Hz tick count.

export const POWERUP_PRNG_SALT = 0x50575255; // 'PWRU'
export const VEHICLE_PRNG_SALT = 0x56454843; // 'VEHC'

export const PowerUpId = Object.freeze({
    COIN_MAGNET: 'coin_magnet',
    ENERGY_SHIELD: 'energy_shield',
    COIN_RUSH: 'coin_rush',
    TIME_DILATION: 'time_dilation'
});

export const POWERUP_ORDER = Object.freeze([
    PowerUpId.COIN_MAGNET,
    PowerUpId.ENERGY_SHIELD,
    PowerUpId.COIN_RUSH,
    PowerUpId.TIME_DILATION
]);

export const POWERUP_DEFS = Object.freeze({
    [PowerUpId.COIN_MAGNET]: Object.freeze({
        id: PowerUpId.COIN_MAGNET,
        code: 1,
        spawnWeight: 30,
        durationTicks: 480,      // 8.0s at 60Hz
        magnetRadius: 260.0,     // Bounded active viewport attraction radius (px)
        pullBaseSpeed: 520.0,    // px/s at edge of radius
        pullBonusSpeed: 420.0,   // extra px/s near player center
        pickupRadius: 19.0,
        color: '#00e5ff',
        accent: '#7cf4ff',
        glow: 'rgba(0, 229, 255, 0.36)',
        nameEn: 'COIN MAGNET',
        nameFa: 'آهنربای سکه',
        shortEn: 'MAGNET',
        shortFa: 'آهنربا'
    }),
    [PowerUpId.ENERGY_SHIELD]: Object.freeze({
        id: PowerUpId.ENERGY_SHIELD,
        code: 2,
        spawnWeight: 26,
        durationTicks: 720,      // 12.0s max duration or until 1 lethal hit absorbed
        maxHits: 1,              // Absorbs exactly ONE fatal collision
        postShatterGraceTicks: 45, // 0.75s invulnerability after absorbing hit (prevents multi-frame double-kill)
        pickupRadius: 19.0,
        color: '#38bdf8',
        accent: '#bae6fd',
        glow: 'rgba(56, 189, 248, 0.42)',
        nameEn: 'ENERGY SHIELD',
        nameFa: 'سپر انرژی',
        shortEn: 'SHIELD',
        shortFa: 'سپر'
    }),
    [PowerUpId.COIN_RUSH]: Object.freeze({
        id: PowerUpId.COIN_RUSH,
        code: 3,
        spawnWeight: 24,
        durationTicks: 480,      // 8.0s at 60Hz
        coinMultiplier: 2,       // Balanced 2x authoritative coin multiplier (non-stacking)
        pickupRadius: 19.0,
        color: '#ffd700',
        accent: '#fff3a0',
        glow: 'rgba(255, 215, 0, 0.40)',
        nameEn: 'COIN RUSH',
        nameFa: 'طوفان سکه',
        shortEn: '2x COINS',
        shortFa: '۲× سکه'
    }),
    [PowerUpId.TIME_DILATION]: Object.freeze({
        id: PowerUpId.TIME_DILATION,
        code: 4,
        spawnWeight: 20,
        durationTicks: 420,      // 7.0s at 60Hz (reference Pickup_SlowMotion_1.json Level 1 = 7s)
        worldTimeScale: 0.55,    // Smooth 55% world/hazard speed while player controls stay 100% responsive
        pickupRadius: 19.0,
        color: '#a855f7',
        accent: '#e9d5ff',
        glow: 'rgba(168, 85, 247, 0.40)',
        nameEn: 'TIME DILATION',
        nameFa: 'اتساع زمان',
        shortEn: 'SLOW-MO',
        shortFa: 'آهسته'
    })
});

export const POWERUP_SPAWN_CONFIG = Object.freeze({
    firstSpawnPx: 3000.0,        // ~250m (deliberate early breathing room)
    minGapPx: 4200.0,            // ~350m minimum spacing between power-up spawns
    gapRangePx: 2600.0,          // +0..217m jitter (mean ~458m base -> ~3.5-4.0 per 2,000m)
    deferStepPx: 360.0,          // Clean deterministic defer when blocked by hazards
    safetyMargin: 52.0,
    pickupRadius: 19.0,
    spawnOffsetX: 70.0,
    minVehicleSeparationPx: 960.0, // ~80m separation from vehicle spawns
    difficultyGapMul: Object.freeze({
        cadet: 1.0,
        pilot: 1.08,
        ace: 1.18
    }),
    distanceScaleMax: 0.22,      // Gentle spacing expansion over long high-speed runs
    distanceScaleRefMeters: 4000.0,
    weights: Object.freeze([30, 26, 24, 20]),
    maxCandidates: 6
});

// =========================================================================
// INTERACTIVE VEHICLES (2 Active Refined + 3 Preserved as COMING_SOON)
// =========================================================================

export const VehicleAvailability = Object.freeze({
    ENABLED: 'ENABLED',
    COMING_SOON: 'COMING_SOON'
});

export const VehicleId = Object.freeze({
    SAM: 'sam',
    BAD_AS_HOG: 'bad_as_hog',
    LIL_STOMPER: 'lil_stomper',
    PROFIT_BIRD: 'profit_bird',
    MR_CUDDLES: 'mr_cuddles'
});

export const VEHICLE_ORDER = Object.freeze([
    VehicleId.PROFIT_BIRD,
    VehicleId.MR_CUDDLES,
    VehicleId.SAM,
    VehicleId.BAD_AS_HOG,
    VehicleId.LIL_STOMPER
]);

export const ENABLED_VEHICLE_ORDER = Object.freeze([
    VehicleId.PROFIT_BIRD,
    VehicleId.MR_CUDDLES
]);

export const VehicleLifecycleState = Object.freeze({
    NORMAL_FLIGHT: 'NORMAL_FLIGHT',
    VEHICLE_ENTERING: 'VEHICLE_ENTERING',
    VEHICLE_ACTIVE: 'VEHICLE_ACTIVE',
    VEHICLE_DAMAGED: 'VEHICLE_DAMAGED',
    VEHICLE_EXITING: 'VEHICLE_EXITING',
    NORMAL_FLIGHT_RESTORED: 'NORMAL_FLIGHT_RESTORED'
});

export const VEHICLE_LIFECYCLE_TICKS = Object.freeze({
    ENTERING: 24,                // 0.40s smooth transform & hazard clearance
    DAMAGED: 6,                  // 0.10s hit-stop flash before eject
    EXITING: 18,                 // 0.30s clean eject back to regular flight
    RESTORED_GRACE: 60,          // 1.00s recovery grace period in NORMAL_FLIGHT_RESTORED
    ARMOR_HIT_GRACE: 45,         // 0.75s brief grace between multi-HP hits (S.A.M.)
    ENTRY_HAZARD_CLEAR_PX: 230.0,// Fair clearance radius around player on vehicle entry
    EXIT_HAZARD_CLEAR_PX: 170.0  // Safe exit clearance radius so player never lands inside a hazard
});

export const VEHICLE_DEFS = Object.freeze({
    [VehicleId.SAM]: Object.freeze({
        id: VehicleId.SAM,
        code: 1,
        availability: VehicleAvailability.COMING_SOON,
        enabled: false,
        spawnWeight: 0,
        maxDurationTicks: 960,
        width: 62.0,
        height: 82.0,
        maxHp: 3,                // Finite durability (3 hits — NOT invulnerable)
        speedMultiplier: 0.95,   // Heavy armored walker
        gravity: 2200.0,
        controlMode: 'arm_block',
        armRaiseRate: 6.0,       // Raises to full guard in ~0.16s
        armLowerRate: 5.0,
        armBlockThreshold: 0.45,
        armBoxOffsetX: 28.0,
        armBoxOffsetY: -18.0,
        armBoxWidth: 56.0,
        armBoxHeight: 72.0,
        coinBoxExpandX: 6.0,
        coinBoxExpandY: 6.0,
        color: '#f59e0b',
        accent: '#fde047',
        nameEn: 'S.A.M.',
        nameFa: 'ربات S.A.M.',
        hintEn: 'HOLD TO RAISE ARM · BLOCK MISSILES',
        hintFa: 'نگه‌دارید: بالا بردن بازو و دفع موشک'
    }),
    [VehicleId.BAD_AS_HOG]: Object.freeze({
        id: VehicleId.BAD_AS_HOG,
        code: 2,
        availability: VehicleAvailability.COMING_SOON,
        enabled: false,
        spawnWeight: 0,
        maxDurationTicks: 900,
        width: 64.0,
        height: 46.0,
        maxHp: 1,
        speedMultiplier: 1.12,   // Fast street chopper
        gravity: 2050.0,
        jumpVelocity: -590.0,
        maxDownVelocity: 980.0,
        releaseDampVy: -220.0,
        releaseDampFactor: 0.62,
        coyoteTicks: 4,
        shotgunCooldownSec: 0.38,
        controlMode: 'hog_jump',
        coinBoxExpandX: 6.0,
        coinBoxExpandY: 6.0,
        color: '#ef4444',
        accent: '#fb923c',
        nameEn: 'BAD AS HOG',
        nameFa: 'موتور سنگین',
        hintEn: 'TAP / HOLD TO JUMP · SHOTGUN BLAST',
        hintFa: 'لمس برای پرش · شلیک شاتگان'
    }),
    [VehicleId.LIL_STOMPER]: Object.freeze({
        id: VehicleId.LIL_STOMPER,
        code: 3,
        availability: VehicleAvailability.COMING_SOON,
        enabled: false,
        spawnWeight: 0,
        maxDurationTicks: 900,
        width: 54.0,
        height: 68.0,
        maxHp: 1,
        speedMultiplier: 1.0,
        gravity: 1750.0,
        jumpVelocity: -540.0,
        hoverThrust: -940.0,     // Hold while airborne engages thruster deceleration / lift
        maxUpVelocity: -410.0,
        maxDownVelocity: 1120.0,
        stompMinImpactVy: 260.0,
        controlMode: 'mech_stomp',
        coinBoxExpandX: 6.0,
        coinBoxExpandY: 6.0,
        color: '#22c55e',
        accent: '#86efac',
        nameEn: "LIL' STOMPER",
        nameFa: 'استامپر غول‌پیکر',
        hintEn: 'TAP TO LEAP · HOLD TO HOVER · RELEASE TO STOMP',
        hintFa: 'ضربه: پرش · نگه‌داشتن: رانشگر · رها: کوبش'
    }),
    [VehicleId.PROFIT_BIRD]: Object.freeze({
        id: VehicleId.PROFIT_BIRD,
        code: 4,
        availability: VehicleAvailability.ENABLED,
        enabled: true,
        spawnWeight: 50,
        maxDurationTicks: 900,   // 15.0s balanced active duration (auto-exits cleanly)
        width: 52.0,
        height: 42.0,
        maxHp: 1,
        speedMultiplier: 1.03,
        gravity: 1260.0,
        flapVelocity: -395.0,    // Authentic rising-edge single-tap flap impulse
        maxUpVelocity: -450.0,
        maxDownVelocity: 540.0,
        // Deterministic collision-safe Golden Trail / Profit Shower coin stream
        goldShowerFirstTick: 60,       // First trail 1.0s after boarding
        goldShowerIntervalTicks: 90,   // Every 1.5s while VEHICLE_ACTIVE
        goldShowerCount: 4,            // 4 gold coins per arc stream
        goldShowerSpacingPx: 28.0,
        goldShowerSpawnOffsetX: 64.0,
        coinBoxExpandX: 10.0,
        coinBoxExpandY: 8.0,
        controlMode: 'tap_flap',
        color: '#10b981',
        accent: '#fbbf24',
        nameEn: 'PROFIT BIRD',
        nameFa: 'پرنده ثروت',
        hintEn: 'TAP TO FLAP · GOLDEN TRAIL SHOWER',
        hintFa: 'ضربه برای بال‌زدن · باران سکه طلایی'
    }),
    [VehicleId.MR_CUDDLES]: Object.freeze({
        id: VehicleId.MR_CUDDLES,
        code: 5,
        availability: VehicleAvailability.ENABLED,
        enabled: true,
        spawnWeight: 50,
        maxDurationTicks: 1080,  // 18.0s balanced active duration (auto-exits cleanly)
        width: 52.0,             // Compact fair hazard hitbox (APK dragonInfo_1.json ratio)
        height: 38.0,
        maxHp: 1,
        speedMultiplier: 1.05,
        // Authentic APK BoneDragon controls: HOLD = dive downward & breathe fire; RELEASE = rise & sinuous glide
        diveAccel: 1180.0,
        riseAccel: -1160.0,
        turnFlareDamp: 0.88,
        sineWaveAmp: 120.0,
        sineWaveFreq: 4.8,
        maxUpVelocity: -430.0,
        maxDownVelocity: 490.0,
        jawOpenRate: 8.0,
        jawCloseRate: 6.2,
        fireBreathCadenceSec: 0.055,
        coinBoxExpandX: 18.0,    // Generous dragon coin-sweep radius (APK 64x48 pickup vs tight core hazard)
        coinBoxExpandY: 10.0,
        controlMode: 'dragon_fire',
        color: '#f97316',
        accent: '#fde047',
        nameEn: 'MR. CUDDLES',
        nameFa: 'اژدهای آتشین',
        hintEn: 'HOLD TO DIVE & BREATHE FIRE · RELEASE TO RISE',
        hintFa: 'نگه‌دارید: شیرجه و آتش · رها: اوج‌گیری'
    })
});

export const VEHICLE_SPAWN_CONFIG = Object.freeze({
    firstSpawnMinPx: 4800.0,     // 400m earliest first vehicle encounter
    firstSpawnRangePx: 3600.0,   // +0..300m -> first spawn in [400m, 700m]
    minGapPx: 10200.0,           // 850m minimum spacing -> targets 1-2 encounters per 2,000m across all difficulties!
    gapRangePx: 4200.0,          // +0..350m -> mean gap ~1,025m (~1.2-1.7 encounters per 2,000m)
    postExitExclusionPx: 7200.0, // 600m mandatory cooldown after vehicle ends (zero consecutive encounters!)
    deferStepPx: 420.0,
    safetyMargin: 58.0,
    entryClearanceX: 110.0,
    pickupRadius: 22.0,
    spawnOffsetX: 84.0,
    minPowerUpSeparationPx: 960.0,
    difficultyGapMul: Object.freeze({
        cadet: 1.0,
        pilot: 1.0,
        ace: 1.0
    }),
    maxCandidates: 6
});

export function getPowerUpDef(id) {
    return (id && POWERUP_DEFS[id]) || null;
}

export function getPowerUpByCode(code) {
    for (let i = 0; i < POWERUP_ORDER.length; i++) {
        const def = POWERUP_DEFS[POWERUP_ORDER[i]];
        if (def.code === code) return def;
    }
    return null;
}

export function getVehicleDef(id) {
    return (id && VEHICLE_DEFS[id]) || null;
}

export function isVehicleEnabled(id) {
    const def = getVehicleDef(id);
    return Boolean(def && def.enabled === true && def.availability === VehicleAvailability.ENABLED);
}

export function getEnabledVehicles() {
    return ENABLED_VEHICLE_ORDER.map(id => VEHICLE_DEFS[id]);
}

export function getVehicleByCode(code) {
    for (let i = 0; i < VEHICLE_ORDER.length; i++) {
        const def = VEHICLE_DEFS[VEHICLE_ORDER[i]];
        if (def.code === code) return def;
    }
    return null;
}
