import { CONSTANTS } from '../client/config/constants.js';
import { Difficulty, getDifficultyConfig } from '../client/config/difficulty.js';
import { STANDARD_COIN_PATTERNS, BRANDED_WORD_PATTERNS } from '../client/config/patterns.js';
import { PRNG } from '../client/engine/PRNG.js';
import { Collision } from '../client/engine/Collision.js';
import {
    POWERUP_PRNG_SALT,
    VEHICLE_PRNG_SALT,
    PowerUpId,
    POWERUP_ORDER,
    POWERUP_DEFS,
    POWERUP_SPAWN_CONFIG,
    VehicleId,
    VEHICLE_ORDER,
    ENABLED_VEHICLE_ORDER,
    VEHICLE_DEFS,
    VEHICLE_LIFECYCLE_TICKS,
    VEHICLE_SPAWN_CONFIG
} from './GameplayDefinitions.js';

import { RULESET_VERSION, REPLAY_LIMITS, ReplayRecorder } from './ReplayRecorder.js';
export { RULESET_VERSION, REPLAY_LIMITS, ReplayRecorder };

/**
 * Strictly validates replay payload structure, types, bounds, and toggle monotonicity.
 */
export function validateReplayPayload(replay) {
    if (!replay || typeof replay !== 'object' || Array.isArray(replay)) {
        return { valid: false, error: 'INVALID_REPLAY_EVENTS', message: 'Replay payload must be an object' };
    }
    if (replay.version !== 1) {
        return { valid: false, error: 'INVALID_REPLAY_EVENTS', message: 'Unsupported replay format version' };
    }
    if (replay.tickRate !== REPLAY_LIMITS.TICK_RATE) {
        return { valid: false, error: 'INVALID_REPLAY_EVENTS', message: `Replay tickRate must be ${REPLAY_LIMITS.TICK_RATE}` };
    }
    if (!Number.isInteger(replay.totalTicks) || replay.totalTicks < 1 || replay.totalTicks > REPLAY_LIMITS.MAX_TICKS) {
        return {
            valid: false,
            error: 'INVALID_REPLAY_EVENTS',
            message: `totalTicks must be an integer between 1 and ${REPLAY_LIMITS.MAX_TICKS}`
        };
    }
    if (typeof replay.initialThrust !== 'boolean') {
        return { valid: false, error: 'INVALID_REPLAY_EVENTS', message: 'initialThrust must be a boolean' };
    }
    if (!Array.isArray(replay.toggles)) {
        return { valid: false, error: 'INVALID_REPLAY_EVENTS', message: 'toggles must be an array' };
    }
    if (replay.toggles.length > REPLAY_LIMITS.MAX_TOGGLES) {
        return {
            valid: false,
            error: 'INVALID_REPLAY_EVENTS',
            message: `toggles exceeds maximum limit of ${REPLAY_LIMITS.MAX_TOGGLES}`
        };
    }

    let prev = 0; // Toggle at tick 0 is redundant because initialThrust defines tick 0
    for (let i = 0; i < replay.toggles.length; i++) {
        const tick = replay.toggles[i];
        if (!Number.isInteger(tick) || tick < 1 || tick >= replay.totalTicks) {
            return {
                valid: false,
                error: 'INVALID_REPLAY_EVENTS',
                message: `Toggle at index ${i} (${tick}) is out of valid tick bounds [1, ${replay.totalTicks - 1}]`
            };
        }
        if (tick <= prev) {
            return {
                valid: false,
                error: 'INVALID_REPLAY_EVENTS',
                message: `Toggle ticks must be strictly ascending (index ${i}: ${tick} <= ${prev})`
            };
        }
        prev = tick;
    }

    return { valid: true };
}

// =========================================================================
// ZERO-ALLOCATION STRUCTURE-OF-ARRAYS (SoA) HEADLESS SIMULATOR (v2.2.0-r1)
// Bit-for-bit identical to GameSession + Player + SpawnValidator +
// SpawnDirector + PowerUpManager (Multi-Power-Up) + VehicleManager
// (Profit Bird Golden Trail & Mr. Cuddles Authentic Dive/Sine-Wave + Max Duration),
// engineered for minimal ArvanCloud Edge V8 (--jitless) CPU & GC overhead.
// =========================================================================

const _SIM_MAX_ZAPPERS = 64;
const _SIM_MAX_MISSILES = 32;
const _SIM_MAX_LASERS = 16;
const _SIM_MAX_COINS = 1024;
const _SIM_MAX_CAND = 256;
const _SIM_MAX_CGROUPS = 48;

const _zWX = new Float64Array(_SIM_MAX_ZAPPERS);
const _zY = new Float64Array(_SIM_MAX_ZAPPERS);
const _zHalfLen = new Float64Array(_SIM_MAX_ZAPPERS);
const _zAngle = new Float64Array(_SIM_MAX_ZAPPERS);
const _zDx = new Float64Array(_SIM_MAX_ZAPPERS);
const _zDy = new Float64Array(_SIM_MAX_ZAPPERS);
const _zMaxHalfX = new Float64Array(_SIM_MAX_ZAPPERS);
const _zRot = new Uint8Array(_SIM_MAX_ZAPPERS);

const _mX = new Float64Array(_SIM_MAX_MISSILES);
const _mY = new Float64Array(_SIM_MAX_MISSILES);
const _mTargetY = new Float64Array(_SIM_MAX_MISSILES);
const _mTimer = new Float64Array(_SIM_MAX_MISSILES);
const _mWarnDur = new Float64Array(_SIM_MAX_MISSILES);
const _mSpeed = new Float64Array(_SIM_MAX_MISSILES);
const _mState = new Uint8Array(_SIM_MAX_MISSILES); // 0=WARNING, 1=LOCKED, 2=FLYING

const _lY = new Float64Array(_SIM_MAX_LASERS);
const _lBeamH = new Float64Array(_SIM_MAX_LASERS);
const _lTimer = new Float64Array(_SIM_MAX_LASERS);
const _lState = new Uint8Array(_SIM_MAX_LASERS); // 0=CHARGING, 1=FIRING, 2=DISSIPATING

const _cWX = new Float64Array(_SIM_MAX_COINS);
const _cY = new Float64Array(_SIM_MAX_COINS);
const _cR = new Float64Array(_SIM_MAX_COINS);
const _cV = new Uint8Array(_SIM_MAX_COINS);
const _cAlive = new Uint8Array(_SIM_MAX_COINS);

const _gStart = new Int32Array(_SIM_MAX_CGROUPS);
const _gEnd = new Int32Array(_SIM_MAX_CGROUPS);
const _gMinWX = new Float64Array(_SIM_MAX_CGROUPS);
const _gMaxWX = new Float64Array(_SIM_MAX_CGROUPS);
const _gMinY = new Float64Array(_SIM_MAX_CGROUPS);
const _gMaxY = new Float64Array(_SIM_MAX_CGROUPS);

const _candWX = new Float64Array(_SIM_MAX_CAND);
const _candY = new Float64Array(_SIM_MAX_CAND);
const _candR = new Float64Array(_SIM_MAX_CAND);
const _candV = new Uint8Array(_SIM_MAX_CAND);

const _COS_PI_2 = Math.cos(Math.PI / 2);
const _SIN_PI_2 = Math.sin(Math.PI / 2);
const _COS_PI_4 = Math.cos(Math.PI / 4);
const _SIN_PI_4 = Math.sin(Math.PI / 4);

const _PU_DURATIONS = [
    0,
    POWERUP_DEFS[PowerUpId.COIN_MAGNET].durationTicks,
    POWERUP_DEFS[PowerUpId.ENERGY_SHIELD].durationTicks,
    POWERUP_DEFS[PowerUpId.COIN_RUSH].durationTicks,
    POWERUP_DEFS[PowerUpId.TIME_DILATION].durationTicks
];
const _VEH_BY_CODE = [
    null,
    VEHICLE_DEFS[VehicleId.SAM],
    VEHICLE_DEFS[VehicleId.BAD_AS_HOG],
    VEHICLE_DEFS[VehicleId.LIL_STOMPER],
    VEHICLE_DEFS[VehicleId.PROFIT_BIRD],
    VEHICLE_DEFS[VehicleId.MR_CUDDLES]
];
const _ENABLED_VEH_CODES = ENABLED_VEHICLE_ORDER.map(id => VEHICLE_DEFS[id].code);
const _ENABLED_VEH_WEIGHTS = ENABLED_VEHICLE_ORDER.map(id => (VEHICLE_DEFS[id].spawnWeight > 0 ? VEHICLE_DEFS[id].spawnWeight : 50));

let _compiledStdPatterns = null;
let _compiledWordPatterns = null;

function _compileOnePattern(pat) {
    const grid = pat.grid;
    let cnt = 0;
    for (let r = 0; r < grid.length; r++) {
        const line = grid[r];
        for (let c = 0; c < line.length; c++) {
            if (line.charCodeAt(c) === 49) cnt++;
        }
    }
    const dx = new Float64Array(cnt);
    const dy = new Float64Array(cnt);
    const apex = new Uint8Array(cnt);
    let idx = 0;
    for (let r = 0; r < grid.length; r++) {
        const line = grid[r];
        const rowApex = (r === 0 || r === 2);
        for (let c = 0; c < line.length; c++) {
            if (line.charCodeAt(c) === 49) {
                dx[idx] = c * 24.0;
                dy[idx] = r * 24.0;
                apex[idx] = (rowApex && (c % 4 === 0)) ? 1 : 0;
                idx++;
            }
        }
    }
    return { dx, dy, apex, count: cnt, isWord: Boolean(pat.isWord) };
}

function _getCompiledPattern(list, cache, idx) {
    let p = cache[idx];
    if (!p) {
        p = _compileOnePattern(list[idx]);
        cache[idx] = p;
    }
    return p;
}

function _ensureCompiledPatterns() {
    if (!_compiledStdPatterns) {
        _compiledStdPatterns = new Array(STANDARD_COIN_PATTERNS.length);
        _compiledWordPatterns = new Array(BRANDED_WORD_PATTERNS.length);
    }
}

function _ptToSegDistSq(px, py, x1, y1, x2, y2) {
    const vx = x2 - x1;
    const vy = y2 - y1;
    const l2 = vx * vx + vy * vy;
    if (l2 === 0) {
        const dx0 = px - x1;
        const dy0 = py - y1;
        return dx0 * dx0 + dy0 * dy0;
    }
    let t = ((px - x1) * vx + (py - y1) * vy) / l2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const dx = px - (x1 + t * vx);
    const dy = py - (y1 + t * vy);
    return dx * dx + dy * dy;
}

function _circleVsAABBRaw(cx, cy, r, bx, by, bw, bh) {
    const clx = cx < bx ? bx : (cx > bx + bw ? bx + bw : cx);
    const cly = cy < by ? by : (cy > by + bh ? by + bh : cy);
    const dx = cx - clx;
    const dy = cy - cly;
    return (dx * dx + dy * dy) <= (r * r);
}

function _isCircleClearOfZapperRaw(cx, cy, cr, zx, zy, zHalfLen, zDx, zDy, zIsRot, safetyMargin = 42.0) {
    const maxSpan = zHalfLen + cr + 12.0 + safetyMargin;
    const adx = cx - zx;
    if (adx > maxSpan || adx < -maxSpan) return true;
    if (zIsRot) {
        const dy = cy - zy;
        const minSafe = zHalfLen + 12.0 + cr + safetyMargin;
        return (adx * adx + dy * dy) >= (minSafe * minSafe);
    }
    const distSq = _ptToSegDistSq(cx, cy, zx - zDx, zy - zDy, zx + zDx, zy + zDy);
    const minSafe = 12.0 + cr + safetyMargin;
    return distSq >= (minSafe * minSafe);
}

function _isZapperClearOfWorldSoA(zWX, zy, zHalfLen, zDx, zDy, zIsRot, gHead, gTail, spawnRefPx, ppActive, ppX, ppY, vpActive, vpX, vpY) {
    const maxReach = zHalfLen + 76.0;
    for (let g = gHead; g < gTail; g++) {
        if (_gMaxWX[g] < zWX - maxReach || _gMinWX[g] > zWX + maxReach) continue;
        const gs = _gStart[g], ge = _gEnd[g];
        for (let i = gs; i < ge; i++) {
            if (_cAlive[i] && !_isCircleClearOfZapperRaw(_cWX[i], _cY[i], _cR[i], zWX, zy, zHalfLen, zDx, zDy, zIsRot, 42.0)) {
                return false;
            }
        }
    }
    if (ppActive) {
        if (!_isCircleClearOfZapperRaw(ppX + spawnRefPx, ppY, POWERUP_SPAWN_CONFIG.pickupRadius, zWX, zy, zHalfLen, zDx, zDy, zIsRot, 52.0)) {
            return false;
        }
    }
    if (vpActive) {
        if (!_isCircleClearOfZapperRaw(vpX + spawnRefPx, vpY, VEHICLE_SPAWN_CONFIG.pickupRadius, zWX, zy, zHalfLen, zDx, zDy, zIsRot, 58.0)) {
            return false;
        }
    }
    return true;
}

function _isClearOfMissilesSoA(cx, cy, cr, mLen, safetyMargin) {
    for (let i = 0; i < mLen; i++) {
        const dy = cy - _mY[i];
        const lim = 14.0 + cr + safetyMargin;
        if (dy >= lim || dy <= -lim) continue;
        if (_mState[i] === 2) {
            if (cx <= _mX[i] + 120.0 && cx >= -60.0) return false;
        } else {
            if (cx >= CONSTANTS.PLAYER_X - 40.0) return false;
        }
    }
    return true;
}

function _isValidCollectibleSoA(cWX, cy, cr, spawnRefPx, zLen, mLen, lLen, safetyMargin, corridorPad, ppActive, ppX, ppY, ppMargin, vpActive, vpX, vpY, vpMargin) {
    if (cy - cr < CONSTANTS.CEILING_Y + corridorPad || cy + cr > CONSTANTS.FLOOR_Y - corridorPad) {
        return false;
    }
    for (let i = 0; i < zLen; i++) {
        if (!_isCircleClearOfZapperRaw(cWX, cy, cr, _zWX[i], _zY[i], _zHalfLen[i], _zDx[i], _zDy[i], _zRot[i], safetyMargin)) {
            return false;
        }
    }
    for (let i = 0; i < lLen; i++) {
        const dy = cy - _lY[i];
        const lim = _lBeamH[i] * 0.5 + cr + safetyMargin;
        if (dy < lim && dy > -lim) return false;
    }
    const cx = cWX - spawnRefPx;
    if (mLen > 0 && !_isClearOfMissilesSoA(cx, cy, cr, mLen, safetyMargin)) {
        return false;
    }
    if (ppActive && ppMargin >= 0) {
        const dx = cx - ppX, dy = cy - ppY;
        const lim = cr + POWERUP_SPAWN_CONFIG.pickupRadius + ppMargin;
        if (dx * dx + dy * dy < lim * lim) return false;
    }
    if (vpActive && vpMargin >= 0) {
        const dx = cx - vpX, dy = cy - vpY;
        const lim = cr + VEHICLE_SPAWN_CONFIG.pickupRadius + vpMargin;
        if (dx * dx + dy * dy < lim * lim) return false;
    }
    return true;
}

function _isValidVehicleSpawnSoA(vWX, cy, vr, spawnRefPx, zLen, mLen, lLen, safetyMargin, entryClearanceX, gHead, gTail, ppActive, ppX, ppY) {
    if (cy - vr < CONSTANTS.CEILING_Y + 34.0 || cy + vr > CONSTANTS.FLOOR_Y - 34.0) {
        return false;
    }
    const halfStep = entryClearanceX * 0.55;
    const entryMargin = safetyMargin * 0.7;
    for (let i = 0; i < zLen; i++) {
        const zwx = _zWX[i], zy = _zY[i], hl = _zHalfLen[i], dx = _zDx[i], dy = _zDy[i], rot = _zRot[i];
        if (!_isCircleClearOfZapperRaw(vWX, cy, vr, zwx, zy, hl, dx, dy, rot, safetyMargin)) return false;
        if (!_isCircleClearOfZapperRaw(vWX - halfStep, cy, vr + 8.0, zwx, zy, hl, dx, dy, rot, entryMargin)) return false;
        if (!_isCircleClearOfZapperRaw(vWX + halfStep, cy, vr + 8.0, zwx, zy, hl, dx, dy, rot, entryMargin)) return false;
    }
    for (let i = 0; i < lLen; i++) {
        const dy = cy - _lY[i];
        const lim = _lBeamH[i] * 0.5 + vr + 12.0 + safetyMargin;
        if (dy < lim && dy > -lim) return false;
    }
    const vx = vWX - spawnRefPx;
    if (mLen > 0 && !_isClearOfMissilesSoA(vx, cy, vr + 10.0, mLen, safetyMargin)) {
        return false;
    }
    if (!_isClearOfCoinsSoA(vWX, cy, vr, 32.0, gHead, gTail)) {
        return false;
    }
    if (ppActive) {
        const dx = vx - ppX, dy = cy - ppY;
        const lim = vr + POWERUP_SPAWN_CONFIG.pickupRadius + safetyMargin;
        if (dx * dx + dy * dy < lim * lim) return false;
    }
    return true;
}

function _isLaserAltitudeSafeSoA(laserY, beamH, spawnRefPx, gHead, gTail, ppActive, ppX, ppY, vpActive, vpX, vpY) {
    const halfBeam = beamH * 0.5;
    if (ppActive && ppX >= -20.0) {
        const lim = halfBeam + POWERUP_SPAWN_CONFIG.pickupRadius + 48.0;
        const dy = ppY - laserY;
        if (dy < lim && dy > -lim) return false;
    }
    if (vpActive && vpX >= -20.0) {
        const lim = halfBeam + VEHICLE_SPAWN_CONFIG.pickupRadius + 56.0;
        const dy = vpY - laserY;
        if (dy < lim && dy > -lim) return false;
    }
    const minWX = spawnRefPx + CONSTANTS.PLAYER_X - 20.0;
    const maxWX = spawnRefPx + CONSTANTS.VIEW_WIDTH + 160.0;
    for (let g = gHead; g < gTail; g++) {
        if (_gMaxWX[g] < minWX || _gMinWX[g] > maxWX) continue;
        const gs = _gStart[g], ge = _gEnd[g];
        for (let i = gs; i < ge; i++) {
            if (!_cAlive[i]) continue;
            const cwx = _cWX[i];
            if (cwx < minWX || cwx > maxWX) continue;
            const lim = halfBeam + _cR[i] + 34.0;
            const dy = _cY[i] - laserY;
            if (dy < lim && dy > -lim) return false;
        }
    }
    return true;
}

function _isMissileTargetSafeSoA(targetY, ppActive, ppX, ppY, vpActive, vpX, vpY) {
    const minX = CONSTANTS.PLAYER_X - 20.0;
    if (ppActive && ppX >= minX) {
        const lim = 14.0 + POWERUP_SPAWN_CONFIG.pickupRadius + 44.0;
        const dy = ppY - targetY;
        if (dy < lim && dy > -lim) return false;
    }
    if (vpActive && vpX >= minX) {
        const lim = 14.0 + VEHICLE_SPAWN_CONFIG.pickupRadius + 50.0;
        const dy = vpY - targetY;
        if (dy < lim && dy > -lim) return false;
    }
    return true;
}

function _isClearOfCoinsSoA(candWX, cy, cr, coinPad, gHead, gTail) {
    const reach = cr + 14.0 + coinPad;
    for (let g = gHead; g < gTail; g++) {
        if (_gMaxWX[g] < candWX - reach || _gMinWX[g] > candWX + reach) continue;
        const gs = _gStart[g], ge = _gEnd[g];
        for (let i = gs; i < ge; i++) {
            if (!_cAlive[i]) continue;
            const dx = candWX - _cWX[i];
            const dy = cy - _cY[i];
            const lim = cr + _cR[i] + coinPad;
            if (dx * dx + dy * dy < lim * lim) return false;
        }
    }
    return true;
}

function _initSeedState(seed) {
    if (typeof seed === 'string') {
        let h = 2166136261 >>> 0;
        for (let i = 0; i < seed.length; i++) {
            h ^= seed.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }
    return (seed >>> 0) || 1;
}

/**
 * Authoritative headless deterministic simulation of a Jet Rush v2.2.0-r1 run.
 * Matches GameSession + Player + SpawnValidator + SpawnDirector + PowerUpManager + VehicleManager bit-for-bit.
 * Engineered with sorted O(1) coin-group early-exit and minimal V8 Ignition (--jitless) overhead for ArvanCloud Edge.
 */
export function simulateRun({ seed, difficulty = Difficulty.PILOT, replay }) {
    const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    _ensureCompiledPatterns();

    const diffNorm = String(difficulty || Difficulty.PILOT).toLowerCase();
    const diffConfig = getDifficultyConfig(diffNorm);
    const dt = CONSTANTS.FIXED_DELTA;

    const baseSeed = _initSeedState(seed === null || seed === undefined ? 123456789 : seed);
    let obsRngState = ((baseSeed ^ 0x4F425354) >>> 0) || 1;
    let coinRngState = ((baseSeed ^ 0x434F494E) >>> 0) || 1;
    let misRngState = ((baseSeed ^ 0x4D495353) >>> 0) || 1;
    let lasRngState = ((baseSeed ^ 0x4C415352) >>> 0) || 1;
    let puRngState = ((baseSeed ^ POWERUP_PRNG_SALT) >>> 0) || 1;
    let vehRngState = ((baseSeed ^ VEHICLE_PRNG_SALT) >>> 0) || 1;

    function obsPrngNext() {
        let t = (obsRngState += 0x6D2B79F5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    function coinPrngNext() {
        let t = (coinRngState += 0x6D2B79F5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    function misPrngNext() {
        let t = (misRngState += 0x6D2B79F5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    function lasPrngNext() {
        let t = (lasRngState += 0x6D2B79F5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    function puPrngNext() {
        let t = (puRngState += 0x6D2B79F5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    function vehPrngNext() {
        let t = (vehRngState += 0x6D2B79F5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    const pLeft = CONSTANTS.PLAYER_X;
    const pWidth = CONSTANTS.PLAYER_WIDTH;
    const pHeight = CONSTANTS.PLAYER_HEIGHT;
    const ceilingY = CONSTANTS.CEILING_Y;
    const floorY = CONSTANTS.FLOOR_Y;
    const floorLimitY = floorY - pHeight;
    const viewW = CONSTANTS.VIEW_WIDTH;
    const maxUpV = CONSTANTS.MAX_UPWARD_VELOCITY;
    const maxDownV = CONSTANTS.MAX_DOWNWARD_VELOCITY;
    const thrustA = CONSTANTS.JETPACK_THRUST;
    const gravA = CONSTANTS.GRAVITY;
    const distDiv = CONSTANTS.DISTANCE_DIVISOR;

    const startVel = diffConfig.startVelocity;
    const endVel = diffConfig.endVelocity;
    const velSpan = endVel - startVel;
    const speedMaxDist = diffConfig.speedMaxDistance;
    const speedExp = diffConfig.speedExponent;
    const obsGapMin = diffConfig.obstacleGapMin;
    const obsGapMax = diffConfig.obstacleGapMax;
    const obsGapSpan = obsGapMax - obsGapMin;
    const zapLenScale = diffConfig.zapperLengthScale || 1.0;
    const misStartDist = diffConfig.missileStartDistance;
    const misDelayBase = diffConfig.missileDelayBase;
    const misWarnDur = diffConfig.missileWarningTime;
    const lasStartDist = diffConfig.laserStartDistance;
    const lasCooldownBuf = diffConfig.laserCooldownBuffer;
    const coinStreakChance = diffConfig.coinStreakChance ?? 0.06;
    const coinBaseCooldown = (diffConfig.coinPatternCooldown || 1780) / (diffConfig.coinFrequencyMultiplier || 1.0);
    const coinJitterMax = diffConfig.coinPatternJitterMax ?? 460;

    const magDef = POWERUP_DEFS[PowerUpId.COIN_MAGNET];
    const magR = magDef.magnetRadius;
    const magRSq = magR * magR;
    const magBase = magDef.pullBaseSpeed;
    const magBonus = magDef.pullBonusSpeed;
    const magSafePad = magR + 30.0;
    const shieldGraceConst = POWERUP_DEFS[PowerUpId.ENERGY_SHIELD].postShatterGraceTicks;
    const coinRushMul = POWERUP_DEFS[PowerUpId.COIN_RUSH].coinMultiplier;
    const timeDilScale = POWERUP_DEFS[PowerUpId.TIME_DILATION].worldTimeScale;

    const puCfg = POWERUP_SPAWN_CONFIG;
    const puDiffMul = (puCfg.difficultyGapMul && puCfg.difficultyGapMul[diffNorm]) || 1.0;
    const puWeights = puCfg.weights;

    const vehCfg = VEHICLE_SPAWN_CONFIG;
    const vehDiffMul = (vehCfg.difficultyGapMul && vehCfg.difficultyGapMul[diffNorm]) || 1.0;
    const vehPostExitPx = vehCfg.postExitExclusionPx;

    let playerY = floorLimitY;
    let playerVy = 0;

    // Concurrent Multi-Power-Up state (4 independent tick counters)
    let puMagnetTicks = 0;
    let puShieldTicks = 0;
    let puCoinRushTicks = 0;
    let puTimeDilTicks = 0;
    let shieldGraceTicks = 0;
    let nextPuSpawnDist = puCfg.firstSpawnPx * puDiffMul;
    let lastPuIdx = -1;
    let lastPuSpawnPx = -99999;
    let ppActive = 0;
    let ppX = 0, ppY = 0;
    let ppCode = 0;

    // Vehicle state machine (0=NORMAL, 1=ENTERING, 2=ACTIVE, 3=DAMAGED, 4=EXITING, 5=RESTORED)
    let vehState = 0;
    let vehCode = 0;
    let vehStateTicks = 0;
    let vehGraceTicks = 0;
    let vehDurationTicks = 0;
    let vehActiveTicks = 0;
    let vehX = pLeft, vehY = floorLimitY, vehW = pWidth, vehH = pHeight, vehVy = 0;
    let vehHp = 0;
    let vehGrounded = 1;
    let vehSpeedMulActive = 1.0;
    let vehCoinEx = 0, vehCoinEy = 0;

    let nextVehSpawnDist = (vehCfg.firstSpawnMinPx + vehPrngNext() * vehCfg.firstSpawnRangePx) * vehDiffMul;
    let lastVehIdx = -1;
    let lastVehEventPx = -99999;
    let vpActive = 0;
    let vpX = 0, vpY = 0;

    let powerUpsCollected = 0;
    let maxSimultaneousPowerUps = 0;
    let shieldAbsorbs = 0;
    let vehiclesCollected = 0;
    let vehiclesDestroyed = 0;
    let vehiclesExpired = 0;
    let goldShowersSpawned = 0;
    let missilesDeflected = 0;

    let zLen = 0;
    let mLen = 0;
    let lLen = 0;
    let cLen = 0;
    let gHead = 0;
    let gTail = 0;
    let magDirtyUntilG = 0;

    let nextSpawnDistance = 300 + obsPrngNext() * 140;
    let nextCoinDistance = 80 + coinPrngNext() * 110;
    let nextMissileTimer = misDelayBase + (misPrngNext() * 2.4 - 1.0);
    let nextLaserTimer = 15.0 + lasPrngNext() * 6.0;
    let cooldownBuffer = 0;
    let lastWordFormationDistance = -9999;
    let lastObstacleKind = -1;
    let lastStdPatternIdx = -1;

    let distancePx = 0;
    let distanceMeters = 0;
    let lastSpeedMeters = 0;
    let cachedScrollSpeed = startVel;
    let cachedStepDx = startVel * dt;
    let coinsCollected = 0;
    let isThrusting = Boolean(replay.initialThrust);
    let prevThrusting = false;
    let toggleIdx = 0;
    const toggles = replay.toggles;
    const toggleCount = toggles.length;
    const totalTicks = replay.totalTicks;

    let died = false;
    let deathCause = null;
    let deathTick = -1;
    let ticksSimulated = 0;

    function compactCoinBufferIfNeeded(needed) {
        if (cLen + needed <= _SIM_MAX_COINS && gTail < _SIM_MAX_CGROUPS) return;
        let w = 0;
        let ng = 0;
        for (let g = gHead; g < gTail; g++) {
            const gs = _gStart[g], ge = _gEnd[g];
            const newStart = w;
            let minX = 1e30, maxX = -1e30, minY = 1e30, maxY = -1e30;
            for (let i = gs; i < ge; i++) {
                if (_cAlive[i]) {
                    const wx = _cWX[i], cy = _cY[i];
                    _cWX[w] = wx; _cY[w] = cy; _cR[w] = _cR[i]; _cV[w] = _cV[i]; _cAlive[w] = 1;
                    if (wx < minX) minX = wx;
                    if (wx > maxX) maxX = wx;
                    if (cy < minY) minY = cy;
                    if (cy > maxY) maxY = cy;
                    w++;
                }
            }
            if (w > newStart) {
                _gStart[ng] = newStart; _gEnd[ng] = w;
                _gMinWX[ng] = minX; _gMaxWX[ng] = maxX;
                _gMinY[ng] = minY; _gMaxY[ng] = maxY;
                ng++;
            }
        }
        cLen = w; gHead = 0; gTail = ng; magDirtyUntilG = 0;
    }

    function insertCoinGroupSorted(gStartIdx, gEndIdx, minWX, maxWX, minY, maxY) {
        if (gTail >= _SIM_MAX_CGROUPS) return;
        let pos = gTail;
        while (pos > gHead && _gMinWX[pos - 1] > minWX) {
            _gStart[pos] = _gStart[pos - 1]; _gEnd[pos] = _gEnd[pos - 1];
            _gMinWX[pos] = _gMinWX[pos - 1]; _gMaxWX[pos] = _gMaxWX[pos - 1];
            _gMinY[pos] = _gMinY[pos - 1]; _gMaxY[pos] = _gMaxY[pos - 1];
            pos--;
        }
        _gStart[pos] = gStartIdx; _gEnd[pos] = gEndIdx;
        _gMinWX[pos] = minWX; _gMaxWX[pos] = maxWX;
        _gMinY[pos] = minY; _gMaxY[pos] = maxY;
        gTail++;
    }

    function pushZapper(zWX, zy, typeCode, length) {
        if (zLen >= _SIM_MAX_ZAPPERS) return;
        const halfLen = length * 0.5;
        let dx, dy, isRot = 0;
        if (typeCode === 0) { dx = halfLen; dy = 0; }
        else if (typeCode === 1) { dx = _COS_PI_2 * halfLen; dy = _SIN_PI_2 * halfLen; }
        else if (typeCode === 2) { dx = _COS_PI_4 * halfLen; dy = _SIN_PI_4 * halfLen; }
        else { dx = halfLen; dy = 0; isRot = 1; }
        _zWX[zLen] = zWX; _zY[zLen] = zy; _zHalfLen[zLen] = halfLen; _zAngle[zLen] = 0;
        _zDx[zLen] = dx; _zDy[zLen] = dy;
        _zMaxHalfX[zLen] = (isRot ? halfLen : (dx < 0 ? -dx : dx)) + 8.0;
        _zRot[zLen] = isRot;
        zLen++;
    }

    function tryPlaceZapper(spawnWX, spawnRefPx, typeCode, y, length) {
        const scaledLen = Math.round(length * zapLenScale);
        const halfLen = scaledLen * 0.5;
        let dx, dy, isRot = 0;
        if (typeCode === 0) { dx = halfLen; dy = 0; }
        else if (typeCode === 1) { dx = _COS_PI_2 * halfLen; dy = _SIN_PI_2 * halfLen; }
        else if (typeCode === 2) { dx = _COS_PI_4 * halfLen; dy = _SIN_PI_4 * halfLen; }
        else { dx = halfLen; dy = 0; isRot = 1; }

        if (_isZapperClearOfWorldSoA(spawnWX, y, halfLen, dx, dy, isRot, gHead, gTail, spawnRefPx, ppActive, ppX, ppY, vpActive, vpX, vpY)) {
            pushZapper(spawnWX, y, typeCode, scaledLen); return;
        }
        const a0 = y - 100, a1 = y + 100, a2 = 260;
        const minY = ceilingY + 70, maxY = floorY - 70;
        if (a0 >= minY && a0 <= maxY && _isZapperClearOfWorldSoA(spawnWX, a0, halfLen, dx, dy, isRot, gHead, gTail, spawnRefPx, ppActive, ppX, ppY, vpActive, vpX, vpY)) {
            pushZapper(spawnWX, a0, typeCode, scaledLen); return;
        }
        if (a1 >= minY && a1 <= maxY && _isZapperClearOfWorldSoA(spawnWX, a1, halfLen, dx, dy, isRot, gHead, gTail, spawnRefPx, ppActive, ppX, ppY, vpActive, vpX, vpY)) {
            pushZapper(spawnWX, a1, typeCode, scaledLen); return;
        }
        if (a2 >= minY && a2 <= maxY && _isZapperClearOfWorldSoA(spawnWX, a2, halfLen, dx, dy, isRot, gHead, gTail, spawnRefPx, ppActive, ppX, ppY, vpActive, vpX, vpY)) {
            pushZapper(spawnWX, a2, typeCode, scaledLen); return;
        }
        nextSpawnDistance += 140;
    }

    function pickObstacleKind(distM, rollVal) {
        if (distM < 500) {
            if (rollVal < 0.42) return 0;
            if (rollVal < 0.80) return 1;
            return 2;
        } else if (distM < 1200) {
            if (rollVal < 0.36) return 2;
            if (rollVal < 0.64) return 3;
            if (rollVal < 0.86) return 0;
            return 1;
        } else {
            if (rollVal < 0.38) return 4;
            if (rollVal < 0.68) return 5;
            if (rollVal < 0.86) return 2;
            return 3;
        }
    }

    function spawnObstacleGroup(distM, spawnRefPx) {
        const spawnWX = viewW + 80 + spawnRefPx;
        let kind = pickObstacleKind(distM, obsPrngNext());
        if (kind === lastObstacleKind) {
            kind = pickObstacleKind(distM, obsPrngNext());
        }
        lastObstacleKind = kind;

        if (kind === 0) {
            tryPlaceZapper(spawnWX, spawnRefPx, 0, 120 + obsPrngNext() * 260, distM < 500 ? 150 : 160);
        } else if (kind === 1) {
            tryPlaceZapper(spawnWX, spawnRefPx, 1, obsPrngNext() < 0.5 ? ceilingY + 80 : floorY - 80, 160);
        } else if (kind === 2) {
            tryPlaceZapper(spawnWX, spawnRefPx, 2, 140 + obsPrngNext() * 220, distM < 1200 ? 140 : 150);
        } else if (kind === 3) {
            const hl = 70, vdx = _COS_PI_2 * hl, vdy = _SIN_PI_2 * hl;
            if (_isZapperClearOfWorldSoA(spawnWX, ceilingY + 70, hl, vdx, vdy, 0, gHead, gTail, spawnRefPx, ppActive, ppX, ppY, vpActive, vpX, vpY) &&
                _isZapperClearOfWorldSoA(spawnWX, floorY - 70, hl, vdx, vdy, 0, gHead, gTail, spawnRefPx, ppActive, ppX, ppY, vpActive, vpX, vpY)) {
                pushZapper(spawnWX, ceilingY + 70, 1, 140);
                pushZapper(spawnWX, floorY - 70, 1, 140);
            } else {
                nextSpawnDistance += 140;
            }
        } else if (kind === 4) {
            tryPlaceZapper(spawnWX, spawnRefPx, 3, 160 + obsPrngNext() * 180, 130);
        } else {
            const highFirst = obsPrngNext() < 0.5;
            const yHigh = 115 + obsPrngNext() * 35;
            const yLow = 345 + obsPrngNext() * 35;
            const y1 = highFirst ? yHigh : yLow;
            const y2 = highFirst ? yLow : yHigh;
            const hl = 70;
            if (_isZapperClearOfWorldSoA(spawnWX, y1, hl, hl, 0, 0, gHead, gTail, spawnRefPx, ppActive, ppX, ppY, vpActive, vpX, vpY) &&
                _isZapperClearOfWorldSoA(spawnWX + 220, y2, hl, hl, 0, 0, gHead, gTail, spawnRefPx, ppActive, ppX, ppY, vpActive, vpX, vpY)) {
                pushZapper(spawnWX, y1, 0, 140);
                pushZapper(spawnWX + 220, y2, 0, 140);
            } else {
                nextSpawnDistance += 140;
            }
        }
    }

    function spawnCoinPattern(distM, spawnRefPx) {
        const canSpawnWord = distM >= 180 && (distM - lastWordFormationDistance) >= 420;
        const pRoll = coinPrngNext();
        let pat;
        if (canSpawnWord && pRoll < 0.18) {
            pat = _getCompiledPattern(BRANDED_WORD_PATTERNS, _compiledWordPatterns, Math.floor(coinPrngNext() * BRANDED_WORD_PATTERNS.length));
        } else {
            const stdLen = STANDARD_COIN_PATTERNS.length;
            let stdIdx = Math.floor(coinPrngNext() * stdLen);
            if (stdIdx === lastStdPatternIdx && stdLen > 1) {
                stdIdx = (stdIdx + 1 + Math.floor(coinPrngNext() * (stdLen - 1))) % stdLen;
            }
            lastStdPatternIdx = stdIdx;
            pat = _getCompiledPattern(STANDARD_COIN_PATTERNS, _compiledStdPatterns, stdIdx);
        }

        const startWX = viewW + 60 + spawnRefPx;
        const tRoll = coinPrngNext();
        let apexR = 10.0, apexV = 1, hasTheme = false;
        if (tRoll > 0.98) { apexR = 14.0; apexV = 10; hasTheme = true; }
        else if (tRoll > 0.90) { apexR = 12.0; apexV = 5; hasTheme = true; }
        else if (tRoll > 0.75) { apexR = 11.0; apexV = 3; hasTheme = true; }

        const b0 = 160 + coinPrngNext() * 140;
        const patCount = pat.count;
        const pdx = pat.dx, pdy = pat.dy, papex = pat.apex;

        for (let attempt = 0; attempt < 4; attempt++) {
            const testBaseY = attempt === 0 ? b0 : (attempt === 1 ? 120 : (attempt === 2 ? 240 : 340));
            let ok = true, minWX = startWX + 1e9, maxWX = startWX, minY = 1e9, maxY = -1e9;
            for (let k = 0; k < patCount; k++) {
                const cwx = startWX + pdx[k];
                const cy = testBaseY + pdy[k];
                const isApex = hasTheme && papex[k] === 1;
                const cr = isApex ? apexR : 10.0;
                if (!_isValidCollectibleSoA(cwx, cy, cr, spawnRefPx, zLen, mLen, lLen, 42.0, 18.0, ppActive, ppX, ppY, 28.0, vpActive, vpX, vpY, 32.0)) {
                    ok = false; break;
                }
                _candWX[k] = cwx; _candY[k] = cy; _candR[k] = cr; _candV[k] = isApex ? apexV : 1;
                if (cwx < minWX) minWX = cwx;
                if (cwx > maxWX) maxWX = cwx;
                if (cy < minY) minY = cy;
                if (cy > maxY) maxY = cy;
            }
            if (ok && patCount > 0) {
                compactCoinBufferIfNeeded(patCount);
                const gStartIdx = cLen;
                for (let k = 0; k < patCount && cLen < _SIM_MAX_COINS; k++) {
                    _cWX[cLen] = _candWX[k]; _cY[cLen] = _candY[k]; _cR[cLen] = _candR[k]; _cV[cLen] = _candV[k]; _cAlive[cLen] = 1;
                    cLen++;
                }
                insertCoinGroupSorted(gStartIdx, cLen, minWX, maxWX, minY, maxY);
                if (pat.isWord) lastWordFormationDistance = distM;
                const span = maxWX - startWX;
                return span > 0 ? span : 0;
            }
        }

        for (let a = 0; a < 5; a++) {
            const cy = a === 0 ? 240 : (a === 1 ? 180 : (a === 2 ? 320 : (a === 3 ? 140 : 380)));
            let allClear = true;
            for (let col = 0; col < 6; col++) {
                if (!_isValidCollectibleSoA(startWX + col * 24.0, cy, 10.0, spawnRefPx, zLen, mLen, lLen, 42.0, 18.0, ppActive, ppX, ppY, 28.0, vpActive, vpX, vpY, 32.0)) {
                    allClear = false; break;
                }
            }
            if (allClear) {
                compactCoinBufferIfNeeded(6);
                const gStartIdx = cLen;
                for (let col = 0; col < 6 && cLen < _SIM_MAX_COINS; col++) {
                    _cWX[cLen] = startWX + col * 24.0; _cY[cLen] = cy; _cR[cLen] = 10.0; _cV[cLen] = 1; _cAlive[cLen] = 1;
                    cLen++;
                }
                insertCoinGroupSorted(gStartIdx, cLen, startWX, startWX + 120.0, cy, cy);
                return 120.0;
            }
        }
        nextCoinDistance += 160;
        return 0;
    }

    function spawnProfitBirdGoldenTrail(spawnRefPx, birdCenterY) {
        const pbDef = _VEH_BY_CODE[4];
        const startWX = viewW + pbDef.goldShowerSpawnOffsetX + spawnRefPx;
        const count = pbDef.goldShowerCount;
        const stepX = pbDef.goldShowerSpacingPx;
        const clampedY = birdCenterY < ceilingY + 62.0 ? (ceilingY + 62.0) : (birdCenterY > floorY - 62.0 ? (floorY - 62.0) : birdCenterY);

        for (let a = 0; a < 4; a++) {
            const baseY = a === 0 ? clampedY : (a === 1 ? 240.0 : (a === 2 ? 155.0 : 335.0));
            let allSafe = true;
            for (let k = 0; k < count; k++) {
                const cy = baseY + ((k === 1 || k === 2) ? -10.0 : 0.0);
                if (!_isValidCollectibleSoA(startWX + k * stepX, cy, 10.0, spawnRefPx, zLen, mLen, lLen, 42.0, 18.0, ppActive, ppX, ppY, 28.0, vpActive, vpX, vpY, 32.0)) {
                    allSafe = false; break;
                }
            }
            if (allSafe) {
                compactCoinBufferIfNeeded(count);
                const gStartIdx = cLen;
                for (let k = 0; k < count && cLen < _SIM_MAX_COINS; k++) {
                    _cWX[cLen] = startWX + k * stepX; _cY[cLen] = baseY + ((k === 1 || k === 2) ? -10.0 : 0.0);
                    _cR[cLen] = 10.0; _cV[cLen] = 1; _cAlive[cLen] = 1;
                    cLen++;
                }
                insertCoinGroupSorted(gStartIdx, cLen, startWX, startWX + (count - 1) * stepX, baseY - 10.0, baseY);
                goldShowersSpawned++;
                return;
            }
        }
    }

    function clearNearbyHazardsRadius(refPx, clearPx) {
        let zw = 0;
        for (let i = 0; i < zLen; i++) {
            const d = (_zWX[i] - refPx) - pLeft;
            if (d > clearPx || d < -clearPx) {
                if (zw !== i) {
                    _zWX[zw] = _zWX[i]; _zY[zw] = _zY[i]; _zHalfLen[zw] = _zHalfLen[i];
                    _zAngle[zw] = _zAngle[i]; _zDx[zw] = _zDx[i]; _zDy[zw] = _zDy[i];
                    _zMaxHalfX[zw] = _zMaxHalfX[i]; _zRot[zw] = _zRot[i];
                }
                zw++;
            }
        }
        zLen = zw;

        const mClear = clearPx + 80.0;
        let mw = 0;
        for (let i = 0; i < mLen; i++) {
            const d = _mX[i] - pLeft;
            if (!(_mState[i] === 2 && d <= mClear && d >= -mClear)) {
                if (mw !== i) {
                    _mX[mw] = _mX[i]; _mY[mw] = _mY[i]; _mTargetY[mw] = _mTargetY[i];
                    _mTimer[mw] = _mTimer[i]; _mWarnDur[mw] = _mWarnDur[i];
                    _mSpeed[mw] = _mSpeed[i]; _mState[mw] = _mState[i];
                }
                mw++;
            }
        }
        mLen = mw;
    }

    function selectWeightedPowerUpIndex() {
        const count = POWERUP_ORDER.length;
        let total = 0;
        for (let i = 0; i < count; i++) { if (i !== lastPuIdx || count <= 1) total += puWeights[i] || 25; }
        let roll = puPrngNext() * total;
        for (let i = 0; i < count; i++) {
            if (i === lastPuIdx && count > 1) continue;
            roll -= puWeights[i] || 25;
            if (roll <= 0) return i;
        }
        return (lastPuIdx + 1) % count;
    }

    function selectEnabledVehicleCode() {
        const count = _ENABLED_VEH_CODES.length;
        if (count === 0) return 0;
        if (count === 1) { lastVehIdx = 0; return _ENABLED_VEH_CODES[0]; }
        let total = 0;
        for (let i = 0; i < count; i++) { if (i !== lastVehIdx) total += _ENABLED_VEH_WEIGHTS[i]; }
        let roll = vehPrngNext() * total;
        let chosen = (lastVehIdx + 1) % count;
        for (let i = 0; i < count; i++) {
            if (i === lastVehIdx) continue;
            roll -= _ENABLED_VEH_WEIGHTS[i];
            if (roll <= 0) { chosen = i; break; }
        }
        lastVehIdx = chosen;
        return _ENABLED_VEH_CODES[chosen];
    }

    const zWX = _zWX, zY = _zY, zHalfLen = _zHalfLen, zAngle = _zAngle, zDx = _zDx, zDy = _zDy, zMaxHalfX = _zMaxHalfX, zRot = _zRot;
    const mX = _mX, mY = _mY, mTargetY = _mTargetY, mTimer = _mTimer, mWarnDur = _mWarnDur, mSpeed = _mSpeed, mState = _mState;
    const lY = _lY, lBeamH = _lBeamH, lTimer = _lTimer, lState = _lState;
    const cWX = _cWX, cY = _cY, cR = _cR, cV = _cV, cAlive = _cAlive;
    const gStart = _gStart, gEnd = _gEnd, gMinWX = _gMinWX, gMaxWX = _gMaxWX, gMinY = _gMinY, gMaxY = _gMaxY;
    const pEffRad = 8.0 + (pWidth < pHeight ? pWidth : pHeight) * 0.45;
    const pEffRadSq = pEffRad * pEffRad;
    const vPickupR = vehCfg.pickupRadius;
    const pPickupR = puCfg.pickupRadius;

    for (let tick = 0; tick < totalTicks; tick++) {
        if (toggleIdx < toggleCount && toggles[toggleIdx] === tick) {
            isThrusting = !isThrusting;
            toggleIdx++;
        }
        const justPressed = isThrusting && !prevThrusting;
        prevThrusting = isThrusting;

        if (distanceMeters !== lastSpeedMeters) {
            lastSpeedMeters = distanceMeters;
            cachedScrollSpeed = distanceMeters >= speedMaxDist
                ? endVel
                : (distanceMeters > 0 ? startVel + Math.pow(distanceMeters / speedMaxDist, speedExp) * velSpan : startVel);
            cachedStepDx = cachedScrollSpeed * dt;
        }

        let unscaledSpeed, worldDt, stepDx;
        if (puTimeDilTicks === 0 && vehState !== 2) {
            unscaledSpeed = cachedScrollSpeed;
            worldDt = dt;
            stepDx = cachedStepDx;
        } else {
            const worldScale = (puTimeDilTicks > 0) ? timeDilScale : 1.0;
            unscaledSpeed = (vehState === 2) ? (cachedScrollSpeed * vehSpeedMulActive) : cachedScrollSpeed;
            worldDt = dt * worldScale;
            stepDx = unscaledSpeed * worldScale * dt;
        }

        distancePx += stepDx;
        distanceMeters = (distancePx / distDiv) | 0;
        const spawnRefPx = distancePx - stepDx;

        // 0. SpawnDirector triggers (4 isolated PRNG streams: obs, mis, las, coin)
        if (distancePx >= nextSpawnDistance && cooldownBuffer <= 0) {
            spawnObstacleGroup(distanceMeters, spawnRefPx);
            const prog = distanceMeters < 3000 ? (distanceMeters / 3000) : 1.0;
            const baseGap = obsGapMax - prog * obsGapSpan;
            nextSpawnDistance = distancePx + baseGap * (0.88 + obsPrngNext() * 0.24);
        }
        if (cooldownBuffer > 0) cooldownBuffer -= unscaledSpeed * worldDt;
        if (distanceMeters >= misStartDist) {
            nextMissileTimer -= worldDt;
            if (nextMissileTimer <= 0) {
                const primaryY = 100 + misPrngNext() * 320;
                let safeMY = -1;
                for (let c = 0; c < 4; c++) {
                    const cy = c === 0 ? primaryY : (c === 1 ? 130 : (c === 2 ? 255 : 380));
                    if (_isMissileTargetSafeSoA(cy, ppActive, ppX, ppY, vpActive, vpX, vpY)) { safeMY = cy; break; }
                }
                if (safeMY >= 0) {
                    if (mLen < _SIM_MAX_MISSILES) {
                        mX[mLen] = viewW + 80; mY[mLen] = safeMY; mTargetY[mLen] = safeMY;
                        mTimer[mLen] = 0; mWarnDur[mLen] = misWarnDur; mSpeed[mLen] = 0; mState[mLen] = 0;
                        mLen++;
                    }
                    const dBase = misDelayBase - (distanceMeters / 3000) * 4.5;
                    nextMissileTimer = (dBase > 3.0 ? dBase : 3.0) + misPrngNext() * 1.8;
                } else {
                    nextMissileTimer = 1.5;
                }
            }
        }
        if (distanceMeters >= lasStartDist) {
            nextLaserTimer -= worldDt;
            if (nextLaserTimer <= 0) {
                const startIdx = Math.floor(lasPrngNext() * 3);
                let safeLY = -1;
                for (let c = 0; c < 3; c++) {
                    const idx = (startIdx + c) % 3;
                    const ly = idx === 0 ? 120 : (idx === 1 ? 260 : 400);
                    if (_isLaserAltitudeSafeSoA(ly, 26, spawnRefPx, gHead, gTail, ppActive, ppX, ppY, vpActive, vpX, vpY)) { safeLY = ly; break; }
                }
                if (safeLY >= 0) {
                    if (lLen < _SIM_MAX_LASERS) {
                        lY[lLen] = safeLY; lBeamH[lLen] = 26; lTimer[lLen] = 0; lState[lLen] = 0;
                        lLen++;
                    }
                    cooldownBuffer = lasCooldownBuf;
                    const lNext = 22.0 - (distanceMeters / 3000) * 8.0;
                    nextLaserTimer = (lNext > 12.0 ? lNext : 12.0) + (lasPrngNext() * 2.0 - 1.0);
                } else {
                    nextLaserTimer = 2.5;
                }
            }
        }
        if (distancePx >= nextCoinDistance) {
            const placedWidthPx = spawnCoinPattern(distanceMeters, spawnRefPx);
            const isStreak = coinPrngNext() < coinStreakChance;
            const dFactor = distanceMeters < 3500 ? (1.0 + (distanceMeters / 3500) * 0.28) : 1.28;
            nextCoinDistance = distancePx + placedWidthPx + (isStreak ? (620 + coinPrngNext() * 180) : ((coinBaseCooldown + coinPrngNext() * coinJitterMax) * dFactor));
        }

        // 1. Movement & State Machine
        let wasInsideVehicle = false;
        if (vehState !== 0) {
            wasInsideVehicle = (vehState <= 4);
            if (vehGraceTicks > 0) vehGraceTicks--;

            if (vehState === 1) {
                vehStateTicks--;
                const rsy = vehY + (vehH - pHeight) * 0.5;
                playerY = rsy < ceilingY ? ceilingY : (rsy > floorLimitY ? floorLimitY : rsy);
                playerVy = 0;
                if (vehStateTicks <= 0) vehState = 2;
            } else if (vehState === 2) {
                vehActiveTicks++;
                vehDurationTicks--;
                const vDef = _VEH_BY_CODE[vehCode];
                const vFloorLim = floorY - vehH;
                if (vehCode === 4) {
                    if (justPressed) vehVy = vDef.flapVelocity;
                    vehVy += vDef.gravity * dt;
                    if (vehVy < vDef.maxUpVelocity) vehVy = vDef.maxUpVelocity;
                    else if (vehVy > vDef.maxDownVelocity) vehVy = vDef.maxDownVelocity;
                    vehY += vehVy * dt;
                    if (vehY >= vFloorLim) { vehY = vFloorLim; vehVy = 0; vehGrounded = 1; }
                    else if (vehY <= ceilingY) { vehY = ceilingY; if (vehVy < 0) vehVy = 0; vehGrounded = 0; }
                    else { vehGrounded = 0; }
                    if (vehActiveTicks >= vDef.goldShowerFirstTick &&
                        (vehActiveTicks - vDef.goldShowerFirstTick) % vDef.goldShowerIntervalTicks === 0) {
                        spawnProfitBirdGoldenTrail(spawnRefPx, vehY + vehH * 0.5);
                    }
                } else if (vehCode === 5) {
                    if ((!isThrusting && vehVy > 120.0) || (isThrusting && vehVy < -120.0)) vehVy *= vDef.turnFlareDamp;
                    const ay = isThrusting
                        ? vDef.diveAccel
                        : (vDef.riseAccel + Math.sin(vehActiveTicks * dt * vDef.sineWaveFreq) * vDef.sineWaveAmp);
                    vehVy += ay * dt;
                    if (vehVy < vDef.maxUpVelocity) vehVy = vDef.maxUpVelocity;
                    else if (vehVy > vDef.maxDownVelocity) vehVy = vDef.maxDownVelocity;
                    vehY += vehVy * dt;
                    if (vehY >= vFloorLim) { vehY = vFloorLim; if (vehVy > 0) vehVy = 0; vehGrounded = 1; }
                    else if (vehY <= ceilingY) { vehY = ceilingY; if (vehVy < 0) vehVy = 0; vehGrounded = 0; }
                    else { vehGrounded = 0; }
                }
                const rsy = vehY + (vehH - pHeight) * 0.5;
                playerY = rsy < ceilingY ? ceilingY : (rsy > floorLimitY ? floorLimitY : rsy);
                playerVy = vehVy;

                if (vehDurationTicks <= 0) {
                    vehState = 4;
                    vehStateTicks = VEHICLE_LIFECYCLE_TICKS.EXITING;
                    vehiclesExpired++;
                    clearNearbyHazardsRadius(spawnRefPx, VEHICLE_LIFECYCLE_TICKS.EXIT_HAZARD_CLEAR_PX);
                    lastVehEventPx = distancePx;
                    const minA = distancePx + vehPostExitPx;
                    if (nextVehSpawnDist < minA) nextVehSpawnDist = minA;
                    playerVy = -140.0;
                }
            } else if (vehState === 3) {
                if (--vehStateTicks <= 0) { vehState = 4; vehStateTicks = VEHICLE_LIFECYCLE_TICKS.EXITING; }
            } else if (vehState === 4) {
                if (--vehStateTicks <= 0) {
                    lastVehEventPx = distancePx;
                    const minA = distancePx + vehPostExitPx;
                    if (nextVehSpawnDist < minA) nextVehSpawnDist = minA;
                    vehCode = 0; vehState = 5;
                    vehStateTicks = VEHICLE_LIFECYCLE_TICKS.RESTORED_GRACE;
                    vehGraceTicks = VEHICLE_LIFECYCLE_TICKS.RESTORED_GRACE;
                }
            } else if (vehState === 5) {
                if (--vehStateTicks <= 0) vehState = 0;
            }
        }

        if (!wasInsideVehicle) {
            let nextVy = playerVy + (isThrusting ? thrustA : gravA) * dt;
            if (nextVy < maxUpV) nextVy = maxUpV;
            else if (nextVy > maxDownV) nextVy = maxDownV;
            playerVy = nextVy;
            playerY += nextVy * dt;
            if (playerY >= floorLimitY) { playerY = floorLimitY; if (playerVy > 0) playerVy = 0; }
            else if (playerY <= ceilingY) { playerY = ceilingY; if (playerVy < 0) playerVy = 0; }
        }

        let insideVeh = (vehState >= 1 && vehState <= 4);
        let boxX = insideVeh ? vehX : pLeft;
        let boxY = insideVeh ? vehY : playerY;
        let boxW = insideVeh ? vehW : pWidth;
        let boxH = insideVeh ? vehH : pHeight;

        // 2a. Rare Vehicle Crate Spawner & Collection
        const lastPuSnapPx = lastPuSpawnPx;
        if (distancePx >= nextVehSpawnDist) {
            if (insideVeh || vpActive || (distancePx - lastPuSnapPx) < vehCfg.minPowerUpSeparationPx) {
                nextVehSpawnDist = distancePx + vehCfg.deferStepPx;
            } else {
                const vSpawnX = viewW + vehCfg.spawnOffsetX;
                const vSpawnWX = vSpawnX + spawnRefPx;
                const vm = vehCfg.safetyMargin;
                const vb0 = 145.0 + vehPrngNext() * 210.0;
                let placed = false;
                for (let a = 0; a < 6; a++) {
                    const cy = a === 0 ? vb0 : (a === 1 ? 250.0 : (a === 2 ? 165.0 : (a === 3 ? 335.0 : (a === 4 ? 205.0 : 295.0))));
                    if (_isValidVehicleSpawnSoA(vSpawnWX, cy, vPickupR, spawnRefPx, zLen, mLen, lLen, vm, vehCfg.entryClearanceX, gHead, gTail, ppActive, ppX, ppY)) {
                        vpActive = 1; vpX = vSpawnX; vpY = cy;
                        lastVehEventPx = distancePx;
                        nextVehSpawnDist = distancePx + (vehCfg.minGapPx + vehPrngNext() * vehCfg.gapRangePx) * vehDiffMul;
                        placed = true; break;
                    }
                }
                if (!placed) nextVehSpawnDist = distancePx + vehCfg.deferStepPx;
            }
        }
        if (vpActive) {
            vpX -= stepDx;
            if (vpX < -70) {
                vpActive = 0;
            } else if (!insideVeh && _circleVsAABBRaw(vpX, vpY, vPickupR, boxX, boxY, boxW, boxH)) {
                vpActive = 0;
                const chosenCode = selectEnabledVehicleCode();
                const vDef = chosenCode ? _VEH_BY_CODE[chosenCode] : null;
                if (vDef && vDef.enabled) {
                    vehCode = chosenCode; vehW = vDef.width; vehH = vDef.height;
                    vehX = pLeft - (vehW - pWidth) * 0.35;
                    const rawVY = playerY + pHeight - vehH;
                    vehY = rawVY < ceilingY ? ceilingY : (rawVY > floorY - vehH ? floorY - vehH : rawVY);
                    vehVy = 0; vehHp = vDef.maxHp; vehDurationTicks = vDef.maxDurationTicks || 900;
                    vehActiveTicks = 0; vehGrounded = (vehY >= floorY - vehH - 0.5) ? 1 : 0;
                    vehSpeedMulActive = vDef.speedMultiplier || 1.0;
                    vehCoinEx = vDef.coinBoxExpandX || 0; vehCoinEy = vDef.coinBoxExpandY || 0;
                    vehState = 1; vehStateTicks = VEHICLE_LIFECYCLE_TICKS.ENTERING; vehGraceTicks = 0;
                    lastVehEventPx = distancePx; vehiclesCollected++;
                    clearNearbyHazardsRadius(spawnRefPx, VEHICLE_LIFECYCLE_TICKS.ENTRY_HAZARD_CLEAR_PX);
                    insideVeh = true;
                }
            }
        }

        // 2b. Concurrent Multi-Power-Up tick + Spawner + Collection
        if ((shieldGraceTicks | puMagnetTicks | puShieldTicks | puCoinRushTicks | puTimeDilTicks) !== 0) {
            if (shieldGraceTicks > 0) shieldGraceTicks--;
            if (puMagnetTicks > 0) puMagnetTicks--;
            if (puShieldTicks > 0) puShieldTicks--;
            if (puCoinRushTicks > 0) puCoinRushTicks--;
            if (puTimeDilTicks > 0) puTimeDilTicks--;
        }

        if (distancePx >= nextPuSpawnDist) {
            if (insideVeh || ppActive || (distancePx - lastVehEventPx) < puCfg.minVehicleSeparationPx) {
                nextPuSpawnDist = distancePx + puCfg.deferStepPx;
            } else {
                const pSpawnX = viewW + puCfg.spawnOffsetX;
                const pSpawnWX = pSpawnX + spawnRefPx;
                const pm = puCfg.safetyMargin;
                const idx = selectWeightedPowerUpIndex();
                const pb0 = 135.0 + puPrngNext() * 230.0;
                let placed = false;
                for (let a = 0; a < 6; a++) {
                    const cy = a === 0 ? pb0 : (a === 1 ? 245.0 : (a === 2 ? 150.0 : (a === 3 ? 340.0 : (a === 4 ? 195.0 : 295.0))));
                    if (_isValidCollectibleSoA(pSpawnWX, cy, pPickupR, spawnRefPx, zLen, mLen, lLen, pm, 24.0, ppActive, ppX, ppY, pm, vpActive, vpX, vpY, pm + 6.0) &&
                        _isClearOfCoinsSoA(pSpawnWX, cy, pPickupR, 28.0, gHead, gTail)) {
                        ppActive = 1; ppX = pSpawnX; ppY = cy; ppCode = idx + 1;
                        lastPuIdx = idx; lastPuSpawnPx = distancePx;
                        const dScale = 1.0 + (distanceMeters < puCfg.distanceScaleRefMeters
                            ? (distanceMeters / puCfg.distanceScaleRefMeters) * puCfg.distanceScaleMax
                            : puCfg.distanceScaleMax);
                        nextPuSpawnDist = distancePx + (puCfg.minGapPx + puPrngNext() * puCfg.gapRangePx) * puDiffMul * dScale;
                        placed = true; break;
                    }
                }
                if (!placed) nextPuSpawnDist = distancePx + puCfg.deferStepPx;
            }
        }
        if (ppActive) {
            ppX -= stepDx;
            if (ppX < -60) {
                ppActive = 0;
            } else if (!insideVeh && _circleVsAABBRaw(ppX, ppY, pPickupR, boxX, boxY, boxW, boxH)) {
                ppActive = 0;
                if (ppCode === 1) puMagnetTicks = _PU_DURATIONS[1];
                else if (ppCode === 2) puShieldTicks = _PU_DURATIONS[2];
                else if (ppCode === 3) puCoinRushTicks = _PU_DURATIONS[3];
                else if (ppCode === 4) puTimeDilTicks = _PU_DURATIONS[4];
                powerUpsCollected++;
                const activeNow = (puMagnetTicks > 0 ? 1 : 0) + (puShieldTicks > 0 ? 1 : 0) +
                    (puCoinRushTicks > 0 ? 1 : 0) + (puTimeDilTicks > 0 ? 1 : 0);
                if (activeNow > maxSimultaneousPowerUps) maxSimultaneousPowerUps = activeNow;
            }
        }

        insideVeh = (vehState >= 1 && vehState <= 4);
        let zEffRadiusSq;
        let cwLeft, cwRight, cTop, cBottom, cBoxX, cBoxY, cBoxW, cBoxH;
        if (insideVeh) {
            boxX = vehX; boxY = vehY; boxW = vehW; boxH = vehH;
            const zEffR = 8.0 + (vehW < vehH ? vehW : vehH) * 0.45;
            zEffRadiusSq = zEffR * zEffR;
            cBoxX = vehX - vehCoinEx * 0.5; cBoxY = vehY - vehCoinEy * 0.5;
            cBoxW = vehW + vehCoinEx; cBoxH = vehH + vehCoinEy;
            cwLeft = cBoxX + distancePx; cwRight = cwLeft + cBoxW;
            cTop = cBoxY; cBottom = cBoxY + cBoxH;
        } else {
            boxX = pLeft; boxY = playerY; boxW = pWidth; boxH = pHeight;
            zEffRadiusSq = pEffRadSq;
            cBoxX = pLeft; cBoxY = playerY; cBoxW = pWidth; cBoxH = pHeight;
            cwLeft = pLeft + distancePx; cwRight = cwLeft + pWidth;
            cTop = playerY; cBottom = playerY + pHeight;
        }

        const pTop = boxY;
        const pBottom = pTop + boxH;
        const pCenterY = pTop + boxH * 0.5;
        const wLeft = insideVeh ? (boxX + distancePx) : cwLeft;
        const wRight = insideVeh ? (wLeft + boxW) : cwRight;
        const wCenterX = wLeft + boxW * 0.5;
        const wZapOff = distancePx - 120.0;
        const wCoinOff = distancePx - 40.0;

        let hitCause = null;

        // 3. Zappers
        if (zLen > 0) {
            let zw = 0;
            for (let i = 0; i < zLen; i++) {
                const zwx = zWX[i];
                let dxv = zDx[i], dyv = zDy[i];
                if (zRot[i]) {
                    const ang = zAngle[i] + 1.2 * worldDt;
                    zAngle[i] = ang;
                    const hl = zHalfLen[i];
                    dxv = Math.cos(ang) * hl; dyv = Math.sin(ang) * hl;
                    zDx[i] = dxv; zDy[i] = dyv;
                }
                if (!died && hitCause === null) {
                    const mh = zMaxHalfX[i];
                    if (zwx + mh >= wLeft && zwx - mh <= wRight) {
                        const zy = zY[i];
                        if (_ptToSegDistSq(wCenterX, pCenterY, zwx - dxv, zy - dyv, zwx + dxv, zy + dyv) <= zEffRadiusSq) {
                            hitCause = 'zapper';
                        }
                    }
                }
                if (zwx > wZapOff) {
                    if (zw !== i) {
                        zWX[zw] = zwx; zY[zw] = zY[i]; zHalfLen[zw] = zHalfLen[i];
                        zAngle[zw] = zAngle[i]; zDx[zw] = dxv; zDy[zw] = dyv;
                        zMaxHalfX[zw] = zMaxHalfX[i]; zRot[zw] = zRot[i];
                    }
                    zw++;
                }
            }
            zLen = zw;
        }

        // 4. Missiles
        if (mLen > 0) {
            let mw = 0;
            for (let i = 0; i < mLen; i++) {
                const st = mState[i];
                let keep = true;
                if (!died) {
                    const mt = mTimer[i] + worldDt;
                    mTimer[i] = mt;
                    if (st === 0) {
                        const ty = pTop < ceilingY + 30 ? ceilingY + 30 : (pTop > floorY - 30 ? floorY - 30 : pTop);
                        mTargetY[i] = ty;
                        mY[i] += (ty - mY[i]) * 0.15;
                        if (mt >= 0.85) mState[i] = 1;
                    } else if (st === 1) {
                        if (mt >= mWarnDur[i]) { mState[i] = 2; mX[i] = viewW + 40; mSpeed[i] = unscaledSpeed + 450.0; }
                    } else {
                        const mx = mX[i] - mSpeed[i] * worldDt;
                        mX[i] = mx;
                        if (mx < -80) keep = false;
                        else if (_circleVsAABBRaw(mx, mY[i], 14.0, boxX, boxY, boxW, boxH)) {
                            if (hitCause === null) hitCause = 'missile';
                            keep = false;
                        }
                    }
                }
                if (keep) {
                    if (mw !== i) {
                        mX[mw] = mX[i]; mY[mw] = mY[i]; mTargetY[mw] = mTargetY[i];
                        mTimer[mw] = mTimer[i]; mWarnDur[mw] = mWarnDur[i]; mSpeed[mw] = mSpeed[i]; mState[mw] = mState[i];
                    }
                    mw++;
                }
            }
            mLen = mw;
        }

        // 5. Lasers
        if (lLen > 0) {
            let lw = 0;
            for (let i = 0; i < lLen; i++) {
                let keep = true;
                if (!died) {
                    let st = lState[i], lt = lTimer[i] + worldDt;
                    if (st === 0) { if (lt >= 1.5) { st = 1; lt = 0; } }
                    else if (st === 1) { if (lt >= 2.2) { st = 2; lt = 0; } }
                    else if (st === 2) { if (lt >= 0.3) keep = false; }
                    lState[i] = st; lTimer[i] = lt;
                    if (keep && st === 1 && hitCause === null) {
                        const ly = lY[i], bhHalf = lBeamH[i] * 0.5;
                        if (pTop < ly + bhHalf && pBottom > ly - bhHalf) hitCause = 'laser';
                    }
                }
                if (keep) {
                    if (lw !== i) { lY[lw] = lY[i]; lBeamH[lw] = lBeamH[i]; lTimer[lw] = lTimer[i]; lState[lw] = lState[i]; }
                    lw++;
                }
            }
            lLen = lw;
        }

        // 5b. Hazard hit resolution
        if (hitCause !== null && !died) {
            if (insideVeh) {
                if (!(vehGraceTicks > 0 || vehState === 1 || vehState === 3 || vehState === 4)) {
                    vehHp--;
                    if (vehHp > 0) {
                        vehGraceTicks = VEHICLE_LIFECYCLE_TICKS.ARMOR_HIT_GRACE;
                    } else {
                        vehState = 3; vehStateTicks = VEHICLE_LIFECYCLE_TICKS.DAMAGED;
                        vehiclesDestroyed++;
                        clearNearbyHazardsRadius(distancePx, VEHICLE_LIFECYCLE_TICKS.EXIT_HAZARD_CLEAR_PX);
                        lastVehEventPx = distancePx;
                        const minA = distancePx + vehPostExitPx;
                        if (nextVehSpawnDist < minA) nextVehSpawnDist = minA;
                        const rsy = vehY + (vehH - pHeight) * 0.5;
                        playerY = rsy < ceilingY ? ceilingY : (rsy > floorLimitY ? floorLimitY : rsy);
                        playerVy = -180.0;
                    }
                }
            } else if (!(vehGraceTicks > 0 || vehState === 5 || shieldGraceTicks > 0)) {
                if (puShieldTicks > 0) {
                    puShieldTicks = 0; shieldGraceTicks = shieldGraceConst; shieldAbsorbs++;
                } else {
                    died = true; deathCause = hitCause; deathTick = tick;
                }
            }
        }

        // 6. Coins (O(1) sorted group early-exit + hoisted Coin Magnet pull + Coin Rush 2x)
        while (gHead < gTail && gMaxWX[gHead] <= wCoinOff) gHead++;
        const coinMult = (puCoinRushTicks > 0) ? coinRushMul : 1;

        if (puMagnetTicks > 0 && gHead < gTail) {
            const tx = cBoxX + cBoxW * 0.5;
            const ty = cBoxY + cBoxH * 0.5;
            const sxMin = tx - magR > 0 ? tx - magR : 0;
            const sxMax = tx + magR < viewW ? tx + magR : viewW;
            const wxMin = distancePx + sxMin;
            const wxMax = distancePx + sxMax;
            const txW = distancePx + tx;
            const magMinWX = wxMin - 4.0;
            const magMaxWX = wxMax + 4.0;
            for (let g = gHead; g < gTail; g++) {
                if (gMinWX[g] > magMaxWX) break;
                if (gMaxWX[g] < magMinWX) continue;
                const gs = gStart[g], ge = gEnd[g];
                let minWX = gMinWX[g], maxWX = gMaxWX[g], minY = gMinY[g], maxY = gMaxY[g], moved = false;
                for (let i = gs; i < ge; i++) {
                    if (!cAlive[i]) continue;
                    const wx = cWX[i];
                    if (wx < wxMin || wx > wxMax) continue;
                    const cy = cY[i];
                    const dy = ty - cy;
                    if (dy > magR || dy < -magR) continue;
                    const dx = txW - wx;
                    const dSq = dx * dx + dy * dy;
                    if (dSq > 0.0001 && dSq <= magRSq) {
                        const dist = Math.sqrt(dSq);
                        const pullSpd = magBase + (1.0 - dist / magR) * magBonus;
                        const step = dist < pullSpd * dt ? dist : pullSpd * dt;
                        const nwx = wx + (dx / dist) * step;
                        const ncy = cy + (dy / dist) * step;
                        cWX[i] = nwx;
                        cY[i] = ncy;
                        if (nwx < minWX) minWX = nwx;
                        if (nwx > maxWX) maxWX = nwx;
                        if (ncy < minY) minY = ncy;
                        if (ncy > maxY) maxY = ncy;
                        moved = true;
                    }
                }
                if (moved) {
                    gMinWX[g] = minWX; gMaxWX[g] = maxWX; gMinY[g] = minY; gMaxY[g] = maxY;
                    if (g + 1 > magDirtyUntilG) magDirtyUntilG = g + 1;
                }
            }
        }

        const dirtyLimit = gHead < magDirtyUntilG ? (cwRight + magSafePad) : (cwRight + 14.0);
        for (let g = gHead; g < gTail; g++) {
            const gmin = gMinWX[g];
            if (gmin > cwRight + 14.0) {
                if (gmin > dirtyLimit) break;
                continue;
            }
            if (gMaxWX[g] < cwLeft - 14.0 || gMaxY[g] < cTop - 14.0 || gMinY[g] > cBottom + 14.0) continue;
            const gs = gStart[g], ge = gEnd[g];
            for (let i = gs; i < ge; i++) {
                if (!cAlive[i]) continue;
                const cwx = cWX[i];
                const cr = cR[i];
                if (cwx + cr >= cwLeft && cwx - cr <= cwRight) {
                    const cy = cY[i];
                    if (cy + cr >= cTop && cy - cr <= cBottom) {
                        const clx = cwx < cwLeft ? cwLeft : (cwx > cwRight ? cwRight : cwx);
                        const cly = cy < cTop ? cTop : (cy > cBottom ? cBottom : cy);
                        const dx = cwx - clx;
                        const dy = cy - cly;
                        if (dx * dx + dy * dy <= cr * cr) {
                            cAlive[i] = 0;
                            coinsCollected += cV[i] * coinMult;
                        }
                    }
                }
            }
        }

        ticksSimulated++;
        if (died) break;
    }

    const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
        distanceMeters,
        distancePx,
        coinsCollected,
        durationMs: Math.round((ticksSimulated / REPLAY_LIMITS.TICK_RATE) * 1000),
        ticksSimulated,
        died,
        deathCause,
        deathTick,
        powerUpsCollected,
        maxSimultaneousPowerUps,
        shieldAbsorbs,
        vehiclesCollected,
        vehiclesDestroyed,
        vehiclesExpired,
        goldShowersSpawned,
        missilesDeflected,
        simulationMs: Number((endTime - startTime).toFixed(3))
    };
}
