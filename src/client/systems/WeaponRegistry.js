import { DEFAULT_LOADOUT } from '../../shared/CosmeticCatalog.js';

/**
 * Jet Rush v2.1.0 — Data-Driven Jetpack Weapon Registry
 * Maps all 10 catalog jetpacks to distinct projectile types, firing cadence,
 * trajectories, hitboxes, muzzle flashes, floor/NPC impact VFX, and audio profiles.
 * Strictly isolated from vehicle weapons; never alters player hitbox or authoritative scoring.
 */
export const JETPACK_WEAPONS = Object.freeze({
    jp_standard_assault: Object.freeze({
        jetpackId: 'jp_standard_assault',
        weaponId: 'rotary_mg',
        projectileType: 'bullet',
        fireIntervalSec: 0.025,   // 40 Hz classic rotary machine gun
        burstCount: 1,
        speed: 870.0,
        speedJitter: 80.0,
        spreadRad: 0.14,
        radius: 5.5,
        length: 22.0,
        maxLife: 0.85,
        damage: 1,
        ejectsCasings: true,
        muzzleColor: '#ffe082',
        primaryColor: '#ffaa00',
        coreColor: '#ffffff',
        impactColor: '#ffaa22',
        impactShape: 'spark',
        soundProfile: 'mg_classic',
        shotCue: null
    }),
    jp_inferno_engine: Object.freeze({
        jetpackId: 'jp_inferno_engine',
        weaponId: 'inferno_flamer',
        projectileType: 'flame',
        fireIntervalSec: 0.042,   // 24 Hz dense flame stream
        burstCount: 1,
        speed: 620.0,
        speedJitter: 110.0,
        spreadRad: 0.24,
        radius: 8.5,
        length: 20.0,
        maxLife: 0.58,
        damage: 1,
        ejectsCasings: false,
        muzzleColor: '#ff8a00',
        primaryColor: '#ff4500',
        coreColor: '#fff3a0',
        impactColor: '#ff5722',
        impactShape: 'spark',
        soundProfile: 'flame_stream',
        shotCue: 'weapon_flame'
    }),
    jp_cryo_reactor: Object.freeze({
        jetpackId: 'jp_cryo_reactor',
        weaponId: 'cryo_shards',
        projectileType: 'ice',
        fireIntervalSec: 0.055,   // 18 Hz crystalline frost shards
        burstCount: 1,
        speed: 780.0,
        speedJitter: 80.0,
        spreadRad: 0.16,
        radius: 6.5,
        length: 20.0,
        maxLife: 0.82,
        damage: 1,
        ejectsCasings: false,
        muzzleColor: '#bae6fd',
        primaryColor: '#38bdf8',
        coreColor: '#f0f9ff',
        impactColor: '#7dd3fc',
        impactShape: 'diamond',
        soundProfile: 'cryo_shard',
        shotCue: 'weapon_cryo'
    }),
    jp_thunder_drive: Object.freeze({
        jetpackId: 'jp_thunder_drive',
        weaponId: 'tesla_arcs',
        projectileType: 'lightning',
        fireIntervalSec: 0.050,   // 20 Hz high-voltage electric arcs
        burstCount: 1,
        speed: 980.0,
        speedJitter: 120.0,
        spreadRad: 0.20,
        radius: 6.8,
        length: 28.0,
        maxLife: 0.65,
        damage: 1,
        ejectsCasings: false,
        muzzleColor: '#93c5fd',
        primaryColor: '#3b82f6',
        coreColor: '#fef08a',
        impactColor: '#60a5fa',
        impactShape: 'bolt',
        soundProfile: 'tesla_arc',
        shotCue: 'weapon_thunder'
    }),
    jp_plasma_core: Object.freeze({
        jetpackId: 'jp_plasma_core',
        weaponId: 'plasma_orbs',
        projectileType: 'plasma',
        fireIntervalSec: 0.070,   // 14 Hz heavy ionized plasma orbs
        burstCount: 1,
        speed: 740.0,
        speedJitter: 60.0,
        spreadRad: 0.10,
        radius: 7.8,
        length: 18.0,
        maxLife: 0.90,
        damage: 2,
        ejectsCasings: false,
        muzzleColor: '#f5d0fe',
        primaryColor: '#c026d3',
        coreColor: '#ffffff',
        impactColor: '#e879f9',
        impactShape: 'ring',
        soundProfile: 'plasma_orb',
        shotCue: 'weapon_plasma'
    }),
    jp_laser_array: Object.freeze({
        jetpackId: 'jp_laser_array',
        weaponId: 'photon_laser',
        projectileType: 'laser',
        fireIntervalSec: 0.038,   // 26 Hz coherent emerald photon pulses
        burstCount: 1,
        speed: 1320.0,
        speedJitter: 40.0,
        spreadRad: 0.035,         // Ultra-tight optical beam alignment
        radius: 5.0,
        length: 36.0,
        maxLife: 0.62,
        damage: 2,
        ejectsCasings: false,
        muzzleColor: '#a7f3d0',
        primaryColor: '#10b981',
        coreColor: '#ecfdf5',
        impactColor: '#34d399',
        impactShape: 'spark',
        soundProfile: 'laser_pulse',
        shotCue: 'weapon_laser'
    }),
    jp_golden_propulsion: Object.freeze({
        jetpackId: 'jp_golden_propulsion',
        weaponId: 'solar_flak',
        projectileType: 'gold_flak',
        fireIntervalSec: 0.045,   // 22 Hz gilded twin starburst flak
        burstCount: 2,
        speed: 880.0,
        speedJitter: 95.0,
        spreadRad: 0.18,
        radius: 5.8,
        length: 22.0,
        maxLife: 0.80,
        damage: 1,
        ejectsCasings: true,
        muzzleColor: '#fef08a',
        primaryColor: '#f59e0b',
        coreColor: '#ffffff',
        impactColor: '#fde047',
        impactShape: 'star',
        soundProfile: 'gold_flak',
        shotCue: 'weapon_gold'
    }),
    jp_quantum_prototype: Object.freeze({
        jetpackId: 'jp_quantum_prototype',
        weaponId: 'quantum_phase',
        projectileType: 'quantum',
        fireIntervalSec: 0.062,   // 16 Hz sinusoidal prismatic phase bolts
        burstCount: 1,
        speed: 840.0,
        speedJitter: 50.0,
        spreadRad: 0.08,
        waveAmp: 120.0,
        waveFreq: 34.0,
        radius: 7.0,
        length: 24.0,
        maxLife: 0.88,
        damage: 2,
        ejectsCasings: false,
        muzzleColor: '#67e8f9',
        primaryColor: '#8b5cf6',
        coreColor: '#00ffd5',
        impactColor: '#c084fc',
        impactShape: 'ring',
        soundProfile: 'quantum_phase',
        shotCue: 'weapon_quantum'
    }),
    jp_legacy_mg: Object.freeze({
        jetpackId: 'jp_legacy_mg',
        weaponId: 'legacy_rotary_mg',
        projectileType: 'legacy_bullet',
        fireIntervalSec: 0.025,   // Authentic v1.9.1 40 Hz machine gun
        burstCount: 1,
        speed: 920.0,
        speedJitter: 140.0,
        spreadRad: 0.14,
        radius: 5.5,
        length: 22.0,
        maxLife: 0.85,
        damage: 1,
        ejectsCasings: true,
        muzzleColor: '#ffe082',
        primaryColor: '#ff9800',
        coreColor: '#fffde7',
        impactColor: '#ffd54f',
        impactShape: 'spark',
        soundProfile: 'mg_classic',
        shotCue: null
    }),
    jp_legacy_industrial: Object.freeze({
        jetpackId: 'jp_legacy_industrial',
        weaponId: 'industrial_flak',
        projectileType: 'heavy_flak',
        fireIntervalSec: 0.066,   // 15 Hz heavy twin industrial flak slugs
        burstCount: 2,
        speed: 800.0,
        speedJitter: 90.0,
        spreadRad: 0.19,
        radius: 6.5,
        length: 24.0,
        maxLife: 0.85,
        damage: 2,
        ejectsCasings: true,
        muzzleColor: '#fde047',
        primaryColor: '#ea580c',
        coreColor: '#fffbeb',
        impactColor: '#fb923c',
        impactShape: 'spark',
        soundProfile: 'heavy_flak',
        shotCue: 'weapon_heavy'
    })
});

export class WeaponRegistry {
    static getForJetpack(jetpackId) {
        if (jetpackId && JETPACK_WEAPONS[jetpackId]) {
            return JETPACK_WEAPONS[jetpackId];
        }
        return JETPACK_WEAPONS[DEFAULT_LOADOUT.jetpack_skin] || JETPACK_WEAPONS.jp_standard_assault;
    }

    static getAllJetpackIds() {
        return Object.keys(JETPACK_WEAPONS);
    }

    static list() {
        return Object.values(JETPACK_WEAPONS);
    }
}
