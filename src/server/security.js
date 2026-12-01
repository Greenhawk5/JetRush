// Jet Rush — Edge Security, Session Lifecycle & Authoritative Replay Validation Engine
// Runs inside Arvan Cloud Edge Computing V8 Worker and Node.js testing environments

import { CONSTANTS } from '../client/config/constants.js';
import {
    RULESET_VERSION,
    REPLAY_LIMITS,
    validateReplayPayload,
    simulateRun
} from '../shared/SimulationCore.js';
import { resolveEdgeEnvVar } from './database/DatabaseConfig.js';

// 1. Key Registry & Domain-Separated HMAC-SHA256 Signing (supports key rotation via kid)
// Never expose this module or its secrets to client bundles.
const DEFAULT_SECRET = 'arvan_jet_rush_sec_995aa66a0d771c5aa07df4dda25347dc58452ca3';
export const PLAYER_TOKEN_TTL_SECONDS = 90 * 24 * 60 * 60; // 90 days
const MAX_TOKEN_LENGTH = 2048;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

function resolveSigningSecret(kid = 'v1') {
    if (kid === 'v1') {
        const explicit = resolveEdgeEnvVar('ARVAN_EDGE_SECRET');
        if (explicit) return explicit;
        // Defense-in-depth: in production (when D1 or Promo secrets exist in Edge env),
        // NEVER fall back to the public repository DEFAULT_SECRET! Derive an isolated
        // server-only production key so forged DEFAULT_SECRET tokens are rejected immediately.
        const pepper = resolveEdgeEnvVar('PROMO_CODE_PEPPER');
        const d1Token = resolveEdgeEnvVar('CF_D1_API_TOKEN');
        if (pepper || d1Token) {
            return `prod-derived:${pepper || ''}:${d1Token || ''}`;
        }
        return DEFAULT_SECRET;
    }
    if (kid === 'v2') {
        return resolveEdgeEnvVar('ARVAN_EDGE_SECRET_V2');
    }
    return null;
}

export function isUsingFallbackSecret() {
    return resolveSigningSecret('v1') === DEFAULT_SECRET;
}

// Base64URL encoding helpers
export function base64UrlEncode(buffer) {
    let str = '';
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < bytes.byteLength; i++) {
        str += String.fromCharCode(bytes[i]);
    }
    const b64 = btoa(str);
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(str) {
    str = str.replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) {
        str += '=';
    }
    const binStr = atob(str);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i);
    }
    return bytes;
}

// Convert string to UTF-8 Uint8Array
export function utf8ToUint8Array(str) {
    return new TextEncoder().encode(str);
}

// Convert Uint8Array to UTF-8 string
export function uint8ArrayToUtf8(bytes) {
    return new TextDecoder().decode(bytes);
}

// 2. Cryptographic Random Hex Generator
export function generateRandomHex(byteLength = 16) {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
        hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
}

export function generateRandomSeedUint32() {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return (arr[0] >>> 0) || 1;
}

// 3. Web Crypto HMAC Key Importer Cache (domain-separated by purpose)
const importedKeyCache = new Map();

async function getHmacKey(kid = 'v1', purpose = 'run') {
    const secretStr = resolveSigningSecret(kid);
    if (!secretStr) {
        return null;
    }
    const cacheKey = `${kid}|${purpose}|${secretStr}`;
    if (importedKeyCache.has(cacheKey)) {
        return importedKeyCache.get(cacheKey);
    }

    let keyMaterial;
    if (purpose === 'player_v2') {
        const digest = await crypto.subtle.digest('SHA-256', utf8ToUint8Array(`jet-rush:player-auth:v2:${kid}:${secretStr}`));
        keyMaterial = new Uint8Array(digest);
    } else if (secretStr.startsWith('prod-derived:')) {
        const digest = await crypto.subtle.digest('SHA-256', utf8ToUint8Array(`jet-rush:edge-auth:v1:${kid}:${secretStr}`));
        keyMaterial = new Uint8Array(digest);
    } else {
        keyMaterial = utf8ToUint8Array(secretStr);
    }

    const key = await crypto.subtle.importKey(
        'raw',
        keyMaterial,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign', 'verify']
    );
    if (importedKeyCache.size >= 16) {
        const firstKey = importedKeyCache.keys().next().value;
        if (firstKey !== undefined) importedKeyCache.delete(firstKey);
    }
    importedKeyCache.set(cacheKey, key);
    return key;
}

// 4. Token Signing: payload -> payloadBase64.signatureBase64
export async function signRunToken(payload, kid = 'v1') {
    const key = await getHmacKey(kid);
    if (!key) {
        throw new Error(`Unknown signing key id: ${kid}`);
    }
    payload.kid = kid;
    const jsonStr = JSON.stringify(payload);
    const payloadBytes = utf8ToUint8Array(jsonStr);
    const payloadB64 = base64UrlEncode(payloadBytes);

    const signatureBuffer = await crypto.subtle.sign(
        'HMAC',
        key,
        utf8ToUint8Array(payloadB64)
    );
    const signatureB64 = base64UrlEncode(signatureBuffer);
    return `${payloadB64}.${signatureB64}`;
}

// 5. Token Verification: checks signature, key ID, timestamps, and optional session claims
export async function verifyRunToken(tokenString, options = {}) {
    if (!tokenString || typeof tokenString !== 'string') {
        return { valid: false, error: 'INVALID_RUN_TOKEN', message: 'Token must be a non-empty string' };
    }
    const parts = tokenString.split('.');
    if (parts.length !== 2) {
        return { valid: false, error: 'INVALID_RUN_TOKEN', message: 'Token format must be payload.signature' };
    }
    const [payloadB64, signatureB64] = parts;

    let payload;
    try {
        const payloadBytes = base64UrlDecode(payloadB64);
        payload = JSON.parse(uint8ArrayToUtf8(payloadBytes));
    } catch (e) {
        return { valid: false, error: 'INVALID_RUN_TOKEN', message: 'Malformed JSON payload in token' };
    }

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { valid: false, error: 'INVALID_RUN_TOKEN', message: 'Token payload must be an object' };
    }

    const kid = payload.kid || 'v1';
    const key = await getHmacKey(kid);
    if (!key) {
        return { valid: false, error: 'INVALID_KEY_ID', message: 'Unrecognized signing key identifier' };
    }

    try {
        const signatureBytes = base64UrlDecode(signatureB64);
        const isValidSig = await crypto.subtle.verify(
            'HMAC',
            key,
            signatureBytes,
            utf8ToUint8Array(payloadB64)
        );
        if (!isValidSig) {
            return { valid: false, error: 'INVALID_SIGNATURE', message: 'Cryptographic signature mismatch' };
        }
    } catch (e) {
        return { valid: false, error: 'INVALID_SIGNATURE', message: 'Failed to verify token signature' };
    }

    // Timestamp type & bounds checks
    const now = Math.floor(Date.now() / 1000);
    if (payload.expiresAt !== undefined) {
        if (typeof payload.expiresAt !== 'number' || !Number.isFinite(payload.expiresAt)) {
            return { valid: false, error: 'INVALID_RUN_TOKEN', message: 'Invalid expiresAt claim' };
        }
        if (now > payload.expiresAt) {
            return { valid: false, error: 'RUN_TOKEN_EXPIRED', message: 'The run token has expired' };
        }
    }
    if (payload.issuedAt !== undefined) {
        if (typeof payload.issuedAt !== 'number' || !Number.isFinite(payload.issuedAt)) {
            return { valid: false, error: 'INVALID_RUN_TOKEN', message: 'Invalid issuedAt claim' };
        }
        if (now < payload.issuedAt - 5) { // 5s clock skew tolerance
            return { valid: false, error: 'FUTURE_TOKEN', message: 'Token issue timestamp is in the future' };
        }
    }

    if (options.requireSessionClaims) {
        if (!payload.runId || typeof payload.runId !== 'string' ||
            !payload.nonce || typeof payload.nonce !== 'string' ||
            typeof payload.issuedAt !== 'number' ||
            typeof payload.expiresAt !== 'number' ||
            !payload.challengeId || typeof payload.challengeId !== 'string' ||
            (payload.difficulty !== 'cadet' && payload.difficulty !== 'pilot' && payload.difficulty !== 'ace') ||
            !Number.isInteger(payload.seed ?? payload.challengeSeed) ||
            !payload.gameVersion || typeof payload.gameVersion !== 'string' ||
            !payload.rulesetVersion || typeof payload.rulesetVersion !== 'string' ||
            !Number.isInteger(payload.tokenVersion) || payload.tokenVersion < 3) {
            return {
                valid: false,
                error: 'INVALID_RUN_TOKEN',
                message: 'Token is missing required v3 session claims'
            };
        }
    }

    return { valid: true, payload };
}

// 5b. Display Name Unicode NFC Normalization & Sanitization
export function sanitizeDisplayName(rawName, fallback = 'Pilot') {
    if (typeof rawName !== 'string') return fallback;
    let normalized = rawName;
    try {
        normalized = normalized.normalize('NFC');
    } catch (e) {}
    // Strip control chars, zero-width spoofing chars, HTML/script delimiters, and collapse whitespace
    normalized = normalized
        .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
        .replace(/[<>&"'`\\]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 16)
        .trim();
    return normalized.length >= 1 ? normalized : fallback;
}

export function normalizeDisplayNameKey(rawName) {
    const clean = sanitizeDisplayName(rawName, '');
    return clean ? clean.toLowerCase() : '';
}

export function isValidPlayerId(playerId) {
    return typeof playerId === 'string' && /^p_[a-f0-9]{16,32}$/.test(playerId);
}

export function generatePlayerId() {
    return `p_${generateRandomHex(16)}`; // 128-bit cryptographic random player ID
}

// 5c. Server-Signed Player Identity Tokens (v2: domain-separated HMAC-SHA256, expiry, sessionVersion, revocation)
const revokedPlayerState = new Map(); // playerId -> { minSessionVersion, revokedBefore }
const revokedTokenJtis = new Set();

export function recordSessionRevocation(playerId, { sessionVersion = 2, revokedBefore = Math.floor(Date.now() / 1000), jti = null } = {}) {
    if (playerId) {
        const prev = revokedPlayerState.get(playerId) || { minSessionVersion: 1, revokedBefore: 0 };
        revokedPlayerState.set(playerId, {
            minSessionVersion: Math.max(prev.minSessionVersion, Math.floor(Number(sessionVersion) || 2)),
            revokedBefore: Math.max(prev.revokedBefore, Math.floor(Number(revokedBefore) || 0))
        });
        if (revokedPlayerState.size > 5000) {
            const firstKey = revokedPlayerState.keys().next().value;
            if (firstKey !== undefined) revokedPlayerState.delete(firstKey);
        }
    }
    if (jti && typeof jti === 'string') {
        if (revokedTokenJtis.size >= 5000) {
            const firstJti = revokedTokenJtis.values().next().value;
            if (firstJti !== undefined) revokedTokenJtis.delete(firstJti);
        }
        revokedTokenJtis.add(jti);
    }
}

export function clearSessionRevocations() {
    revokedPlayerState.clear();
    revokedTokenJtis.clear();
}

export async function signPlayerToken(playerId, identityType = 'anonymous', kidOrOptions = 'v1') {
    if (!isValidPlayerId(playerId)) {
        throw new Error('Invalid playerId format');
    }
    const opts = (typeof kidOrOptions === 'string')
        ? { kid: kidOrOptions }
        : (kidOrOptions && typeof kidOrOptions === 'object' ? kidOrOptions : {});
    const kid = opts.kid || 'v1';
    const tokenVersion = opts.tokenVersion === 1 ? 1 : 2;
    const now = Number.isFinite(opts.issuedAt) ? Math.floor(opts.issuedAt) : Math.floor(Date.now() / 1000);
    const normIdentity = identityType === 'authenticated' ? 'authenticated' : 'anonymous';

    if (tokenVersion === 1) {
        return signRunToken({
            typ: 'player',
            v: 1,
            playerId,
            identityType: normIdentity,
            issuedAt: now
        }, kid);
    }

    const ttlSeconds = Number.isFinite(opts.ttlSeconds) && opts.ttlSeconds > 0
        ? Math.floor(opts.ttlSeconds)
        : PLAYER_TOKEN_TTL_SECONDS;
    const sessionVersion = Math.max(1, Math.floor(Number(opts.sessionVersion) || 1));

    const key = await getHmacKey(kid, 'player_v2');
    if (!key) {
        throw new Error(`Unknown signing key id: ${kid}`);
    }
    const payload = {
        typ: 'player',
        v: 2,
        kid,
        playerId,
        identityType: normIdentity,
        sv: sessionVersion,
        jti: `pt_${generateRandomHex(12)}`,
        issuedAt: now,
        expiresAt: now + ttlSeconds
    };
    const payloadB64 = base64UrlEncode(utf8ToUint8Array(JSON.stringify(payload)));
    const signatureBuffer = await crypto.subtle.sign('HMAC', key, utf8ToUint8Array(payloadB64));
    return `${payloadB64}.${base64UrlEncode(signatureBuffer)}`;
}

export async function verifyPlayerToken(tokenString, options = {}) {
    if (!tokenString || typeof tokenString !== 'string' || tokenString.length > MAX_TOKEN_LENGTH) {
        return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Invalid player identity token format' };
    }
    const parts = tokenString.split('.');
    if (parts.length !== 2 || !BASE64URL_RE.test(parts[0]) || !BASE64URL_RE.test(parts[1])) {
        return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Malformed player identity token encoding' };
    }
    const [payloadB64, signatureB64] = parts;

    let payload;
    try {
        payload = JSON.parse(uint8ArrayToUtf8(base64UrlDecode(payloadB64)));
    } catch (e) {
        return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Malformed player identity token payload' };
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Invalid player identity token object' };
    }
    if (payload.typ !== 'player' || !isValidPlayerId(payload.playerId)) {
        return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Malformed player identity token claims' };
    }

    const kid = payload.kid || 'v1';
    const tokenVersion = payload.v;
    if (tokenVersion !== 2 && tokenVersion !== 1) {
        return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Unsupported player identity token version' };
    }
    if (tokenVersion === 1 && options.allowLegacyV1 === false) {
        return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Legacy player token version rejected' };
    }

    const key = await getHmacKey(kid, tokenVersion === 2 ? 'player_v2' : 'run');
    if (!key) {
        return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Unrecognized signing key identifier' };
    }

    try {
        const signatureBytes = base64UrlDecode(signatureB64);
        const isValidSig = await crypto.subtle.verify('HMAC', key, signatureBytes, utf8ToUint8Array(payloadB64));
        if (!isValidSig) {
            return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Player token cryptographic signature mismatch' };
        }
    } catch (e) {
        return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Failed to verify player token signature' };
    }

    const nowSec = Number.isFinite(options.nowSec) ? Math.floor(options.nowSec) : Math.floor(Date.now() / 1000);
    if (typeof payload.issuedAt !== 'number' || !Number.isFinite(payload.issuedAt)) {
        return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Invalid issuedAt claim' };
    }
    if (nowSec < payload.issuedAt - 60) {
        return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Player token issue timestamp is in the future' };
    }

    let sessionVersion = 1;
    let expiresAt = null;
    let jti = null;
    if (tokenVersion === 2) {
        if (typeof payload.expiresAt !== 'number' || !Number.isFinite(payload.expiresAt) || payload.expiresAt <= payload.issuedAt) {
            return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Invalid expiresAt claim' };
        }
        if (nowSec > payload.expiresAt) {
            return { valid: false, error: 'PLAYER_TOKEN_EXPIRED', message: 'Player session token has expired' };
        }
        if (!Number.isInteger(payload.sv) || payload.sv < 1 || typeof payload.jti !== 'string' || payload.jti.length < 8) {
            return { valid: false, error: 'INVALID_PLAYER_TOKEN', message: 'Malformed v2 session claims' };
        }
        sessionVersion = payload.sv;
        expiresAt = payload.expiresAt;
        jti = payload.jti;
        if (revokedTokenJtis.has(jti)) {
            return { valid: false, error: 'SESSION_REVOKED', message: 'Player session token has been revoked' };
        }
    }

    const localRev = revokedPlayerState.get(payload.playerId);
    const extRev = options.sessionState || null;
    const minSv = Math.max(
        1,
        localRev ? localRev.minSessionVersion : 1,
        extRev ? Number(extRev.sessionVersion || 1) : 1
    );
    const revokedBefore = Math.max(
        0,
        localRev ? localRev.revokedBefore : 0,
        extRev ? Number(extRev.tokenRevokedBefore || 0) : 0
    );
    if (sessionVersion < minSv || (revokedBefore > 0 && payload.issuedAt < revokedBefore)) {
        return { valid: false, error: 'SESSION_REVOKED', message: 'Player session has been revoked' };
    }

    return {
        valid: true,
        needsUpgrade: tokenVersion === 1,
        payload: {
            playerId: payload.playerId,
            identityType: payload.identityType === 'authenticated' ? 'authenticated' : 'anonymous',
            issuedAt: payload.issuedAt,
            expiresAt,
            sessionVersion,
            jti,
            tokenVersion,
            kid
        }
    };
}

// 5d. Compute deterministic SHA-256 hex digest of replay payload for audit deduplication
export async function computeReplayHash(replay) {
    try {
        const canonical = JSON.stringify({
            t: replay && replay.totalTicks,
            i: replay && replay.initialThrust,
            g: replay && replay.toggles
        });
        const buf = await crypto.subtle.digest('SHA-256', utf8ToUint8Array(canonical));
        const bytes = new Uint8Array(buf);
        let hex = '';
        for (let i = 0; i < bytes.length; i++) {
            hex += bytes[i].toString(16).padStart(2, '0');
        }
        return hex;
    } catch (e) {
        return null;
    }
}

// 6. Deterministic Daily Challenge Generator
export function getAuthoritativeDailyChallenge(utcDateStr = null) {
    const date = utcDateStr || new Date().toISOString().split('T')[0];

    const seedInput = `JET_RUSH_DAILY_${date}_v1`;
    let hash = 2166136261 >>> 0;
    for (let i = 0; i < seedInput.length; i++) {
        hash ^= seedInput.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    const seed = hash >>> 0;

    const themes = [
        { title: 'SECTOR 7 CONTAINMENT BREACH', desc: 'Power conduits ruptured. High voltage zappers active throughout the laboratory corridor.' },
        { title: 'OPERATION VOLTAGE SURGE', desc: 'Backup generators overheating. Missile defense arrays tracking fast targets.' },
        { title: 'DEEP RESEARCH DRIFT', desc: 'Laboratory laser grid on emergency testing cycle. Flight discipline required.' },
        { title: 'IONIZED AIRWAY', desc: 'Dense atmospheric particulate detected. Heavy coin streams along upper ventilation tracks.' }
    ];
    const theme = themes[seed % themes.length];

    return {
        id: `daily-${date}`,
        date: date,
        seed: seed,
        version: 1,
        gameVersion: CONSTANTS.GAME_VERSION,
        title: theme.title,
        rules: {
            mode: 'daily',
            hazardMultiplier: 1.0,
            description: theme.desc
        }
    };
}

// 7. Bounded Run Token Store (Local isolate replay defense)
export class LocalRunTokenStore {
    constructor(maxEntries = 10000) {
        this.consumedTokens = new Map();
        this.maxEntries = maxEntries;
    }

    isConsumed(runId) {
        this.cleanup();
        return this.consumedTokens.has(runId);
    }

    consume(runId, runData) {
        if (this.isConsumed(runId)) {
            return false;
        }
        if (this.consumedTokens.size >= this.maxEntries) {
            const evictCount = Math.max(1, Math.floor(this.maxEntries * 0.2));
            let i = 0;
            for (const key of this.consumedTokens.keys()) {
                this.consumedTokens.delete(key);
                if (++i >= evictCount) break;
            }
        }
        this.consumedTokens.set(runId, {
            consumedAt: Date.now(),
            runData
        });
        return true;
    }

    cleanup() {
        const threshold = Date.now() - (30 * 60 * 1000); // 30 minutes TTL
        for (const [id, record] of this.consumedTokens.entries()) {
            if (record.consumedAt < threshold) {
                this.consumedTokens.delete(id);
            }
        }
    }
}

export const runTokenStore = new LocalRunTokenStore(10000);

// 8. Authoritative Session Lifecycle Store (ISSUED -> VALIDATING -> COMPLETED | REJECTED)
export class SessionLifecycleStore {
    constructor(maxEntries = 10000) {
        this.sessions = new Map();
        this.maxEntries = maxEntries;
    }

    cleanup() {
        const nowSec = Math.floor(Date.now() / 1000);
        for (const [runId, rec] of this.sessions.entries()) {
            // Keep completed/rejected entries for at least 30m or until token expiry + 15m
            const expireCutoff = (rec.expiresAt || nowSec) + 900;
            if (nowSec > expireCutoff) {
                this.sessions.delete(runId);
            }
        }
        if (this.sessions.size >= this.maxEntries) {
            const evictCount = Math.max(1, Math.floor(this.maxEntries * 0.2));
            let i = 0;
            for (const key of this.sessions.keys()) {
                if (this.sessions.get(key).state !== 'VALIDATING') {
                    this.sessions.delete(key);
                    if (++i >= evictCount) break;
                }
            }
        }
    }

    registerIssued(session) {
        this.cleanup();
        this.sessions.set(session.runId, {
            runId: session.runId,
            nonce: session.nonce,
            seed: session.seed ?? session.challengeSeed,
            challengeId: session.challengeId,
            difficulty: session.difficulty,
            rulesetVersion: session.rulesetVersion,
            gameVersion: session.gameVersion,
            issuedAt: session.issuedAt,
            issuedAtMs: session.issuedAtMs,
            expiresAt: session.expiresAt,
            state: 'ISSUED',
            crossPop: false
        });
    }

    /**
     * Synchronous atomic check-and-lock before any await to prevent concurrent double-spend races.
     */
    acquireForValidation(runId, tokenPayload) {
        this.cleanup();
        const existing = this.sessions.get(runId);
        if (existing) {
            if (existing.state === 'COMPLETED') {
                return {
                    ok: false,
                    status: 409,
                    error: 'RUN_ALREADY_CONSUMED',
                    message: 'Run session has already been completed and verified'
                };
            }
            if (existing.state === 'VALIDATING') {
                return {
                    ok: false,
                    status: 409,
                    error: 'RUN_IN_PROGRESS',
                    message: 'Run session validation is already in progress'
                };
            }
            if (existing.state === 'REJECTED') {
                return {
                    ok: false,
                    status: 409,
                    error: 'RUN_ALREADY_REJECTED',
                    message: 'Run session was already rejected and cannot be retried'
                };
            }
            // Verify issued metadata matches token claims
            if (existing.nonce !== tokenPayload.nonce || existing.seed !== (tokenPayload.seed ?? tokenPayload.challengeSeed)) {
                existing.state = 'REJECTED';
                return {
                    ok: false,
                    status: 401,
                    error: 'SESSION_METADATA_MISMATCH',
                    message: 'Session metadata does not match issued record'
                };
            }
            existing.state = 'VALIDATING';
            return { ok: true, session: existing, crossPop: false };
        }

        // Cross-POP isolate fallback: token signature was already verified cryptographically
        const crossPopRecord = {
            runId,
            nonce: tokenPayload.nonce,
            seed: tokenPayload.seed ?? tokenPayload.challengeSeed,
            challengeId: tokenPayload.challengeId,
            difficulty: tokenPayload.difficulty,
            rulesetVersion: tokenPayload.rulesetVersion,
            gameVersion: tokenPayload.gameVersion,
            issuedAt: tokenPayload.issuedAt,
            issuedAtMs: tokenPayload.issuedAtMs || (tokenPayload.issuedAt * 1000),
            expiresAt: tokenPayload.expiresAt,
            state: 'VALIDATING',
            crossPop: true
        };
        this.sessions.set(runId, crossPopRecord);
        return { ok: true, session: crossPopRecord, crossPop: true };
    }

    markCompleted(runId, summary = null) {
        const rec = this.sessions.get(runId);
        if (rec) {
            rec.state = 'COMPLETED';
            rec.completedAt = Date.now();
            rec.summary = summary;
        }
    }

    markRejected(runId, reason = 'REJECTED') {
        const rec = this.sessions.get(runId);
        if (rec) {
            rec.state = 'REJECTED';
            rec.rejectedAt = Date.now();
            rec.rejectionReason = reason;
        }
    }

    releaseLock(runId) {
        const rec = this.sessions.get(runId);
        if (rec && rec.state === 'VALIDATING') {
            if (rec.crossPop) {
                this.sessions.delete(runId);
            } else {
                rec.state = 'ISSUED';
            }
        }
    }

    getState(runId) {
        const rec = this.sessions.get(runId);
        return rec ? rec.state : null;
    }

    reset() {
        this.sessions.clear();
    }
}

export const sessionStore = new SessionLifecycleStore(10000);

// 9. Bounded Sliding-Window Rate Limiter
export class EdgeRateLimiter {
    constructor({ windowMs = 60000, maxRequests = 30, maxKeys = 5000 } = {}) {
        this.windowMs = windowMs;
        this.maxRequests = maxRequests;
        this.maxKeys = maxKeys;
        this.buckets = new Map();
    }

    check(key = 'local', nowMs = Date.now()) {
        const normalizedKey = String(key || 'local').slice(0, 64);
        const cutoff = nowMs - this.windowMs;

        let timestamps = this.buckets.get(normalizedKey);
        if (timestamps) {
            timestamps = timestamps.filter(ts => ts > cutoff);
        } else {
            if (this.buckets.size >= this.maxKeys) {
                const evictCount = Math.max(1, Math.floor(this.maxKeys * 0.2));
                let i = 0;
                for (const k of this.buckets.keys()) {
                    this.buckets.delete(k);
                    if (++i >= evictCount) break;
                }
            }
            timestamps = [];
        }

        if (timestamps.length >= this.maxRequests) {
            this.buckets.set(normalizedKey, timestamps);
            const oldest = timestamps[0];
            const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
            return {
                allowed: false,
                remaining: 0,
                retryAfterSeconds
            };
        }

        timestamps.push(nowMs);
        this.buckets.set(normalizedKey, timestamps);
        return {
            allowed: true,
            remaining: Math.max(0, this.maxRequests - timestamps.length),
            retryAfterSeconds: 0
        };
    }

    reset() {
        this.buckets.clear();
    }
}

export const startRateLimiter = new EdgeRateLimiter({ windowMs: 60000, maxRequests: 30, maxKeys: 5000 });
export const verifyRateLimiter = new EdgeRateLimiter({ windowMs: 60000, maxRequests: 20, maxKeys: 5000 });

// 10. Structured Security Validation Logging (zero secrets or PII)
export const validationLogs = [];
let validationLogSilent = false;

export function setValidationLogSilent(silent) {
    validationLogSilent = Boolean(silent);
}

export function logValidationEvent(event) {
    const entry = {
        timestamp: new Date().toISOString(),
        outcome: event.outcome || 'UNKNOWN',
        code: event.code || 'NONE',
        runId: event.runId || null,
        difficulty: event.difficulty || null,
        rulesetVersion: event.rulesetVersion || null,
        authoritativeDistance: event.authoritativeDistance ?? null,
        authoritativeCoins: event.authoritativeCoins ?? null,
        ticksSimulated: event.ticksSimulated ?? null,
        simulationMs: event.simulationMs ?? null,
        message: event.message || ''
    };
    validationLogs.push(entry);
    if (validationLogs.length > 200) {
        validationLogs.shift();
    }
    if (!validationLogSilent && entry.outcome === 'REJECTED') {
        console.warn('[JET_RUSH_SECURITY]', JSON.stringify(entry));
    }
    return entry;
}

// 11. Authoritative Server-Side Replay Score Validation
export function validateRunSubmission(body, tokenPayload, nowMs = Date.now()) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return { valid: false, status: 400, error: 'INVALID_REQUEST', message: 'Payload body must be a JSON object' };
    }

    // Required metadata consistency against cryptographically signed token
    if (body.runId !== tokenPayload.runId) {
        return { valid: false, status: 400, error: 'INVALID_RUN_TOKEN', message: 'Run ID does not match signed token' };
    }
    if (body.challengeId !== tokenPayload.challengeId) {
        return { valid: false, status: 400, error: 'CHALLENGE_MISMATCH', message: 'Challenge ID does not match signed token' };
    }
    if (body.difficulty !== undefined && body.difficulty !== tokenPayload.difficulty) {
        return { valid: false, status: 400, error: 'DIFFICULTY_MISMATCH', message: 'Difficulty does not match signed token' };
    }
    if (body.gameVersion !== undefined && body.gameVersion !== tokenPayload.gameVersion) {
        return { valid: false, status: 400, error: 'VERSION_MISMATCH', message: 'Game version does not match signed token' };
    }
    if (tokenPayload.gameVersion !== CONSTANTS.GAME_VERSION) {
        return { valid: false, status: 400, error: 'VERSION_MISMATCH', message: 'Outdated or unsupported game version' };
    }
    if (body.rulesetVersion !== undefined && body.rulesetVersion !== tokenPayload.rulesetVersion) {
        return { valid: false, status: 400, error: 'RULESET_MISMATCH', message: 'Ruleset version does not match signed token' };
    }
    if (tokenPayload.rulesetVersion !== RULESET_VERSION) {
        return { valid: false, status: 400, error: 'RULESET_MISMATCH', message: 'Unsupported ruleset version' };
    }

    // Require deterministic replay payload (no insecure legacy fallback)
    if (!body.replay) {
        return {
            valid: false,
            status: 400,
            error: 'REPLAY_REQUIRED',
            message: 'Authoritative replay event stream is required for score verification'
        };
    }

    const replayCheck = validateReplayPayload(body.replay);
    if (!replayCheck.valid) {
        return {
            valid: false,
            status: 400,
            error: replayCheck.error,
            message: replayCheck.message
        };
    }

    // Validate optional client-claimed telemetry (never authoritative)
    const claimedDistance = body.claimedDistance !== undefined ? body.claimedDistance : body.distance;
    const claimedCoins = body.claimedCoins !== undefined ? body.claimedCoins : body.coins;

    if (claimedDistance !== undefined) {
        if (typeof claimedDistance !== 'number' || !Number.isFinite(claimedDistance) || claimedDistance < 0) {
            return { valid: false, status: 400, error: 'INVALID_SCORE', message: 'Claimed distance must be a non-negative finite number' };
        }
    }
    if (claimedCoins !== undefined) {
        if (typeof claimedCoins !== 'number' || !Number.isFinite(claimedCoins) || claimedCoins < 0) {
            return { valid: false, status: 400, error: 'INVALID_SCORE', message: 'Claimed coins must be a non-negative finite number' };
        }
    }

    // Wall-clock elapsed time check against token issuance
    const issuedAtMs = tokenPayload.issuedAtMs || (tokenPayload.issuedAt * 1000);
    const elapsedServerMs = Math.max(0, nowMs - issuedAtMs);
    const simulatedDurationMs = Math.round((body.replay.totalTicks / REPLAY_LIMITS.TICK_RATE) * 1000);
    if (simulatedDurationMs > elapsedServerMs + REPLAY_LIMITS.CLOCK_TOLERANCE_MS) {
        return {
            valid: false,
            status: 400,
            error: 'TIMING_VIOLATION',
            message: `Replay duration (${simulatedDurationMs}ms) exceeds elapsed server time (${elapsedServerMs}ms)`
        };
    }

    // Execute authoritative deterministic server simulation
    const sim = simulateRun({
        seed: tokenPayload.seed ?? tokenPayload.challengeSeed,
        difficulty: tokenPayload.difficulty,
        replay: body.replay
    });

    // Ensure player did not continue ticking past lethal collision (god-mode / collision bypass)
    if (sim.died && sim.deathTick < body.replay.totalTicks - 1) {
        return {
            valid: false,
            status: 422,
            error: 'IMPOSSIBLE_GAMEPLAY',
            message: `Replay contains post-death ticks (lethal collision at tick ${sim.deathTick}, totalTicks=${body.replay.totalTicks})`
        };
    }

    // Ensure a completed run actually reached a valid lethal termination
    if (!sim.died) {
        return {
            valid: false,
            status: 422,
            error: 'IMPOSSIBLE_GAMEPLAY',
            message: 'Submitted replay did not terminate in a valid collision'
        };
    }

    // Cross-check client claims against server-reconstructed authoritative outcome
    if (claimedDistance !== undefined && Math.abs(claimedDistance - sim.distanceMeters) > REPLAY_LIMITS.CLAIM_DISTANCE_TOLERANCE) {
        return {
            valid: false,
            status: 422,
            error: 'SCORE_MISMATCH',
            message: `Claimed distance (${claimedDistance}m) diverges from authoritative simulation (${sim.distanceMeters}m)`
        };
    }
    if (claimedCoins !== undefined && Math.abs(claimedCoins - sim.coinsCollected) > REPLAY_LIMITS.CLAIM_COINS_TOLERANCE) {
        return {
            valid: false,
            status: 422,
            error: 'SCORE_MISMATCH',
            message: `Claimed coins (${claimedCoins}) diverge from authoritative simulation (${sim.coinsCollected})`
        };
    }

    return {
        valid: true,
        status: 200,
        authoritative: {
            distance: sim.distanceMeters,
            coins: sim.coinsCollected,
            durationMs: sim.durationMs,
            deathCause: sim.deathCause,
            deathTick: sim.deathTick,
            ticksSimulated: sim.ticksSimulated,
            simulationMs: sim.simulationMs,
            rulesetVersion: RULESET_VERSION
        }
    };
}

// 12. Legacy Secondary Heuristic Plausibility Helper (retained for unit test compatibility; NOT sole authority)
export function verifyGameplayPlausibility(data, tokenPayload) {
    if (!data || typeof data !== 'object') {
        return { valid: false, error: 'INVALID_REQUEST', message: 'Payload body must be a JSON object' };
    }

    const { distance, coins, durationSeconds, challengeId, runId } = data;

    if (typeof distance !== 'number' || distance < 0 || !Number.isFinite(distance)) {
        return { valid: false, error: 'INVALID_SCORE', message: 'Distance must be a non-negative finite number' };
    }
    if (typeof coins !== 'number' || coins < 0 || !Number.isFinite(coins)) {
        return { valid: false, error: 'INVALID_SCORE', message: 'Coins must be a non-negative finite number' };
    }
    if (typeof durationSeconds !== 'number' || durationSeconds <= 0 || !Number.isFinite(durationSeconds)) {
        return { valid: false, error: 'INVALID_GAMEPLAY_DATA', message: 'Duration must be a positive finite number' };
    }

    if (challengeId !== tokenPayload.challengeId) {
        return { valid: false, error: 'CHALLENGE_MISMATCH', message: 'Challenge ID does not match signed token' };
    }
    if (runId !== tokenPayload.runId) {
        return { valid: false, error: 'INVALID_RUN_TOKEN', message: 'Run ID does not match signed token' };
    }

    const serverNow = Math.floor(Date.now() / 1000);
    const elapsedServerSeconds = serverNow - tokenPayload.issuedAt;
    if (durationSeconds > elapsedServerSeconds + 5) {
        return {
            valid: false,
            error: 'INVALID_GAMEPLAY_DATA',
            message: `Reported duration (${durationSeconds}s) exceeds elapsed server time (${elapsedServerSeconds}s)`
        };
    }

    const difficulty = (tokenPayload && tokenPayload.difficulty) || (data && data.difficulty) || 'pilot';
    let maxAllowedSpeedPx = 750.0;
    if (difficulty === 'ace') {
        maxAllowedSpeedPx = 850.0;
    } else if (difficulty === 'cadet') {
        maxAllowedSpeedPx = 640.0;
    }

    const maxTheoreticalMps = (maxAllowedSpeedPx / 12.0) * 1.15;
    const maxPlausibleDistance = Math.ceil(durationSeconds * maxTheoreticalMps);
    if (distance > maxPlausibleDistance) {
        return {
            valid: false,
            error: 'INVALID_SCORE',
            message: `Reported distance (${distance}m) exceeds physics ceiling for ${durationSeconds}s (${difficulty} mode)`
        };
    }

    const minPlausibleSeconds = distance / maxTheoreticalMps;
    if (durationSeconds < minPlausibleSeconds * 0.8 && distance > 200) {
        return {
            valid: false,
            error: 'INVALID_GAMEPLAY_DATA',
            message: `Duration (${durationSeconds}s) too short for distance (${distance}m)`
        };
    }

    const maxAllowedCoins = Math.ceil(distance * 2.5 + 80);
    if (coins > maxAllowedCoins) {
        return {
            valid: false,
            error: 'INVALID_SCORE',
            message: `Collected coins (${coins}) exceed physical maximum density for ${distance}m`
        };
    }

    return { valid: true };
}
