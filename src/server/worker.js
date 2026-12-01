// Arvan Cloud Edge Computing Worker — Serves Game SPA & Edge APIs (v1.7.0)
import { CONSTANTS } from '../client/config/constants.js';
import { RULESET_VERSION, REPLAY_LIMITS } from '../shared/SimulationCore.js';
import { decodeBase91 } from '../shared/Base91.js';
import {
    signRunToken,
    verifyRunToken,
    signPlayerToken,
    verifyPlayerToken,
    generatePlayerId,
    sanitizeDisplayName,
    computeReplayHash,
    generateRandomHex,
    generateRandomSeedUint32,
    getAuthoritativeDailyChallenge,
    sessionStore,
    startRateLimiter,
    verifyRateLimiter,
    EdgeRateLimiter,
    validateRunSubmission,
    logValidationEvent,
    utf8ToUint8Array
} from './security.js';
import { persistentStore } from './database.js';
import { EDGE_BRAND_ASSETS, WEB_MANIFEST_JSON } from './brandAssets.js';
import { DailyChallengeService } from './challenges/DailyChallengeService.js';
import { getPublicCatalog, COSMETIC_CATALOG, CATALOG_VERSION } from '../shared/CosmeticCatalog.js';

export const dailyChallengeService = new DailyChallengeService({
    d1Client: persistentStore.d1Client
});

const profileRateLimiter = new EdgeRateLimiter({ windowMs: 60000, maxRequests: 30, maxKeys: 5000 });
const refreshRateLimiter = new EdgeRateLimiter({ windowMs: 60000, maxRequests: 15, maxKeys: 5000 });
const shopRateLimiter = new EdgeRateLimiter({ windowMs: 60000, maxRequests: 40, maxKeys: 5000 });
const promoRateLimiter = new EdgeRateLimiter({ windowMs: 60000, maxRequests: 10, maxKeys: 5000 });
const promoAdminRateLimiter = new EdgeRateLimiter({ windowMs: 60000, maxRequests: 15, maxKeys: 1000 });

function decodeBase64ToBytes(b64) {
    if (typeof atob === 'function') {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
        }
        return bytes;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
}

const _decodedBinaryCache = new Map();
let _decodedAppBinKey = null;
let _decodedAppBinCache = null;

function _getBinaryAsset(pathname) {
    if (!pathname) return null;
    const cached = _decodedBinaryCache.get(pathname);
    if (cached) return cached;

    const binMap = (typeof EDGE_BINARY_ASSETS !== 'undefined' && EDGE_BINARY_ASSETS) ? EDGE_BINARY_ASSETS : null;
    if (binMap && Object.prototype.hasOwnProperty.call(binMap, pathname)) {
        const entry = binMap[pathname];
        const out = { contentType: entry.contentType, bytes: decodeBase91(entry.b91) };
        _decodedBinaryCache.set(pathname, out);
        return out;
    }

    if (typeof EDGE_BRAND_ASSETS !== 'undefined' && EDGE_BRAND_ASSETS && Object.prototype.hasOwnProperty.call(EDGE_BRAND_ASSETS, pathname)) {
        const asset = EDGE_BRAND_ASSETS[pathname];
        const out = { contentType: asset.contentType, bytes: decodeBase64ToBytes(asset.base64) };
        _decodedBinaryCache.set(pathname, out);
        return out;
    }
    return null;
}

function _decodeAppBinary(clientJs) {
    const rawJs = typeof clientJs === 'function' ? (clientJs() || '') : (clientJs || '');
    if (!rawJs.startsWith('~GZB91:')) return null;
    if (_decodedAppBinCache && _decodedAppBinKey === rawJs) return _decodedAppBinCache;
    const bytes = decodeBase91(rawJs.slice(7));
    _decodedAppBinKey = rawJs;
    _decodedAppBinCache = bytes;
    return bytes;
}

const SECURITY_HEADERS = {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:;",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'X-XSS-Protection': '1; mode=block',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': 'public, max-age=60, stale-while-revalidate=300'
};

const JSON_HEADERS = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Player-Token, Idempotency-Key'
};

function getClientIp(request) {
    const arIp = request.headers.get('ar-real-ip');
    if (arIp) return arIp.trim();
    const cfIp = request.headers.get('cf-connecting-ip');
    if (cfIp) return cfIp.trim();
    const xff = request.headers.get('x-forwarded-for');
    if (xff) return xff.split(',')[0].trim();
    return 'local';
}

function extractPlayerTokenFromRequest(request, body = null) {
    const headerToken = request.headers.get('x-player-token');
    if (headerToken && headerToken.trim().length > 0) {
        return headerToken.trim();
    }
    const authHeader = request.headers.get('authorization');
    if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
        const tok = authHeader.slice(7).trim();
        if (tok.length > 0) return tok;
    }
    if (body && typeof body.playerToken === 'string' && body.playerToken.trim().length > 0) {
        return body.playerToken.trim();
    }
    return null;
}

function findClaimedPlayerId(url, body = null) {
    const qId = url.searchParams.get('playerId') || url.searchParams.get('player_id');
    if (qId && qId.trim().length > 0) return qId.trim();
    if (body && typeof body === 'object' && !Array.isArray(body)) {
        if (typeof body.playerId === 'string' && body.playerId.trim().length > 0) return body.playerId.trim();
        if (typeof body.player_id === 'string' && body.player_id.trim().length > 0) return body.player_id.trim();
    }
    return null;
}

async function authenticatePlayerRequest(request, url, body = null, { required = false } = {}) {
    const tokenStr = extractPlayerTokenFromRequest(request, body);
    const claimedPlayerId = findClaimedPlayerId(url, body);

    if (!tokenStr) {
        if (required) {
            return {
                ok: false,
                response: jsonResponse({
                    success: false,
                    error: { code: 'PLAYER_AUTH_REQUIRED', message: 'Signed X-Player-Token header is required' }
                }, 401, { 'Cache-Control': 'no-store' })
            };
        }
        if (claimedPlayerId) {
            logValidationEvent({
                outcome: 'REJECTED',
                code: 'IDENTITY_MISMATCH',
                message: 'Unauthenticated request attempted to supply client playerId'
            });
            return {
                ok: false,
                response: jsonResponse({
                    success: false,
                    error: { code: 'IDENTITY_MISMATCH', message: 'Clients cannot supply or claim a playerId without valid authentication' }
                }, 403, { 'Cache-Control': 'no-store' })
            };
        }
        return { ok: true, authenticated: false, playerId: null, identityType: null, tokenStr: null, tokenPayload: null, needsUpgrade: false, sessionVersion: 1 };
    }

    const baseCheck = await verifyPlayerToken(tokenStr);
    if (!baseCheck.valid) {
        logValidationEvent({
            outcome: 'REJECTED',
            code: baseCheck.error || 'INVALID_PLAYER_TOKEN',
            message: baseCheck.message || 'Invalid player token'
        });
        return {
            ok: false,
            response: jsonResponse({
                success: false,
                error: { code: baseCheck.error || 'INVALID_PLAYER_TOKEN', message: baseCheck.message }
            }, 401, { 'Cache-Control': 'no-store' })
        };
    }

    const authState = await persistentStore.getPlayerAuthState(baseCheck.payload.playerId);
    const verified = await verifyPlayerToken(tokenStr, { sessionState: authState });
    if (!verified.valid) {
        logValidationEvent({
            outcome: 'REJECTED',
            code: verified.error || 'SESSION_REVOKED',
            message: verified.message || 'Player session revoked'
        });
        return {
            ok: false,
            response: jsonResponse({
                success: false,
                error: { code: verified.error || 'SESSION_REVOKED', message: verified.message }
            }, 401, { 'Cache-Control': 'no-store' })
        };
    }

    if (claimedPlayerId && claimedPlayerId !== verified.payload.playerId) {
        logValidationEvent({
            outcome: 'REJECTED',
            code: 'IDENTITY_MISMATCH',
            message: 'Request body/query playerId does not match authenticated X-Player-Token'
        });
        return {
            ok: false,
            response: jsonResponse({
                success: false,
                error: { code: 'IDENTITY_MISMATCH', message: 'Supplied playerId does not match authenticated session' }
            }, 403, { 'Cache-Control': 'no-store' })
        };
    }

    return {
        ok: true,
        authenticated: true,
        playerId: verified.payload.playerId,
        displayName: (authState && authState.displayName) || '',
        identityType: verified.payload.identityType,
        tokenStr,
        tokenPayload: verified.payload,
        needsUpgrade: Boolean(verified.needsUpgrade),
        sessionVersion: Math.max(1, Number(authState.sessionVersion || verified.payload.sessionVersion || 1))
    };
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: { ...JSON_HEADERS, ...extraHeaders }
    });
}

export async function handleRequest(request, clientBundleJs) {
    try {
        return await _handleRequestInternal(request, clientBundleJs);
    } catch (err) {
        const correlationId = `cid_${generateRandomHex(6)}`;
        let safePath = '/';
        try {
            safePath = new URL(request.url).pathname;
        } catch (e) {}
        const isD1 = Boolean(
            err && (
                err.name === 'D1Error' ||
                err.name === 'D1TimeoutError' ||
                err.name === 'D1UnavailableError' ||
                err.code === 'D1_TIMEOUT' ||
                err.code === 'D1_UNAVAILABLE' ||
                err.code === 'PERSISTENCE_UNAVAILABLE'
            )
        );
        const status = isD1 ? 503 : 500;
        const code = isD1 ? 'PERSISTENCE_UNAVAILABLE' : 'INTERNAL_ERROR';
        if (typeof console !== 'undefined' && typeof console.error === 'function') {
            console.error('[EDGE_ERROR]', JSON.stringify({
                correlationId,
                method: request && request.method ? request.method : 'GET',
                path: safePath,
                code
            }));
        }
        return jsonResponse({
            success: false,
            correlationId,
            error: {
                code,
                message: isD1
                    ? 'Persistent database service is temporarily unavailable'
                    : 'Edge service encountered an unexpected error'
            }
        }, status, { 'Cache-Control': 'no-store', 'X-Correlation-Id': correlationId });
    }
}

async function _handleRequestInternal(request, clientBundleJs) {
    const url = new URL(request.url);

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: JSON_HEADERS });
    }

    // Route 0a: Zero-DB Edge Health & Version Probe (GET /api/health)
    if (url.pathname === '/api/health') {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET for /api/health' }
            }, 405);
        }
        return jsonResponse({
            success: true,
            status: 'ok',
            version: CONSTANTS.GAME_VERSION,
            rulesetVersion: RULESET_VERSION,
            catalogVersion: CATALOG_VERSION,
            storageConfigured: persistentStore.isConfigured()
        }, 200, { 'Cache-Control': 'no-store' });
    }

    // Route 0: Optimized Official Brand Icons, Favicons, OG Preview, Web Manifest & Immutable Game Assets
    if (request.method === 'GET' || request.method === 'HEAD') {
        if (url.pathname === '/site.webmanifest') {
            return new Response(request.method === 'HEAD' ? null : WEB_MANIFEST_JSON, {
                status: 200,
                headers: {
                    'Content-Type': 'application/manifest+json; charset=utf-8',
                    'Cache-Control': 'public, max-age=86400',
                    'X-Content-Type-Options': 'nosniff'
                }
            });
        }
        if (url.pathname === `/assets/app.v${CONSTANTS.GAME_VERSION}.bin`) {
            const appBytes = _decodeAppBinary(clientBundleJs);
            if (appBytes) {
                return new Response(request.method === 'HEAD' ? null : appBytes, {
                    status: 200,
                    headers: {
                        'Content-Type': 'application/octet-stream',
                        'Cache-Control': 'public, max-age=31536000, immutable',
                        'X-Content-Type-Options': 'nosniff'
                    }
                });
            }
            return jsonResponse({
                success: false,
                error: { code: 'NOT_FOUND', message: 'Client application bundle binary unavailable' }
            }, 404);
        }
        const binAsset = _getBinaryAsset(url.pathname);
        if (binAsset) {
            const isImmutableAsset = url.pathname.startsWith('/assets/');
            return new Response(request.method === 'HEAD' ? null : binAsset.bytes, {
                status: 200,
                headers: {
                    'Content-Type': binAsset.contentType,
                    'Cache-Control': isImmutableAsset ? 'public, max-age=31536000, immutable' : 'public, max-age=86400',
                    'X-Content-Type-Options': 'nosniff'
                }
            });
        }
        if (url.pathname.startsWith('/assets/')) {
            return jsonResponse({
                success: false,
                error: { code: 'NOT_FOUND', message: 'Static asset not found' }
            }, 404);
        }
    }

    // Route 1: Authoritative Daily Challenge Configuration (AI + Cost-Controlled D1 Cache)
    if (url.pathname === '/api/daily-challenge') {
        if (request.method !== 'GET') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET for /api/daily-challenge' }
            }, 405);
        }
        const auth = await authenticatePlayerRequest(request, url, null, { required: false });
        if (!auth.ok) return auth.response;

        const challenge = await dailyChallengeService.getTodayChallenge();
        let playerResult = null;
        if (auth.authenticated) {
            try {
                const diff = url.searchParams.get('difficulty') || 'pilot';
                playerResult = await dailyChallengeService.getPlayerChallengeResult({
                    challengeId: challenge.id,
                    playerId: auth.playerId,
                    difficulty: diff
                });
            } catch (e) {}
        }
        const cacheHeader = auth.authenticated ? 'private, no-store' : 'public, max-age=60';
        return jsonResponse({ success: true, challenge, playerResult }, 200, { 'Cache-Control': cacheHeader });
    }

    // Route 1b: Daily Challenge Persistent Leaderboard (and legacy /results alias)
    if (url.pathname === '/api/daily-challenge/leaderboard' || url.pathname === '/api/daily-challenge/results') {
        if (request.method !== 'GET') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: `Use GET for ${url.pathname}` }
            }, 405);
        }
        const today = getAuthoritativeDailyChallenge();
        const challengeId = url.searchParams.get('challengeId') || today.id;
        const difficulty = url.searchParams.get('difficulty') || 'pilot';
        const limit = parseInt(url.searchParams.get('limit') || '10', 10);
        const offset = parseInt(url.searchParams.get('offset') || '0', 10);
        const manualRefresh = url.searchParams.get('refresh') === '1';

        if (manualRefresh) {
            const clientIp = getClientIp(request);
            const rate = refreshRateLimiter.check(clientIp);
            if (!rate.allowed) {
                return jsonResponse({
                    success: false,
                    error: { code: 'RATE_LIMITED', message: 'Too many manual refreshes; please wait a moment' }
                }, 429, { 'Cache-Control': 'no-store' });
            }
        }

        const auth = await authenticatePlayerRequest(request, url, null, { required: false });
        if (!auth.ok) return auth.response;

        const res = await persistentStore.getChallengeResults({
            challengeId,
            difficulty,
            limit,
            offset,
            playerId: auth.playerId,
            bypassCache: manualRefresh
        });
        if (!res.success) {
            return jsonResponse({
                success: false,
                error: { code: res.code || 'PERSISTENCE_UNAVAILABLE', message: res.message }
            }, res.status || 503, { 'Cache-Control': 'no-store' });
        }

        let playerResult = null;
        if (auth.authenticated) {
            try {
                playerResult = await dailyChallengeService.getPlayerChallengeResult({
                    challengeId,
                    playerId: auth.playerId,
                    difficulty
                });
            } catch (e) {}
        }
        const cacheHeader = (auth.authenticated || manualRefresh) ? 'private, no-store' : 'public, max-age=5, stale-while-revalidate=10';
        const correlationId = `cid_${generateRandomHex(6)}`;
        return jsonResponse({ ...res, correlationId, leaderboard: res.results, playerResult }, 200, {
            'Cache-Control': cacheHeader,
            'X-Correlation-Id': correlationId
        });
    }

    // Route 1b-2: Public Daily Challenge History (sanitized, zero operational cost fields)
    if (url.pathname === '/api/daily-challenge/history') {
        if (request.method !== 'GET') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET for /api/daily-challenge/history' }
            }, 405);
        }
        const limit = parseInt(url.searchParams.get('limit') || '14', 10);
        const offset = parseInt(url.searchParams.get('offset') || '0', 10);
        try {
            const hist = await dailyChallengeService.getChallengeHistory({ limit, offset });
            return jsonResponse({ success: true, ...hist }, 200, { 'Cache-Control': 'public, max-age=300' });
        } catch (err) {
            return jsonResponse({
                success: false,
                error: { code: 'PERSISTENCE_UNAVAILABLE', message: 'Challenge history is temporarily unavailable' }
            }, 503, { 'Cache-Control': 'no-store' });
        }
    }

    // Route 1c: Server-Signed Anonymous Player Identity Session
    if (url.pathname === '/api/player/session') {
        if (request.method !== 'POST') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST for /api/player/session' }
            }, 405);
        }
        const clientIp = getClientIp(request);
        const rate = profileRateLimiter.check(clientIp);
        if (!rate.allowed) {
            return jsonResponse({
                success: false,
                error: { code: 'RATE_LIMITED', message: 'Too many player session requests; please retry shortly' }
            }, 429, { 'Retry-After': String(rate.retryAfterSeconds) });
        }

        try {
            const rawText = await request.text();
            if (utf8ToUint8Array(rawText).byteLength > 2048) {
                return jsonResponse({
                    success: false,
                    error: { code: 'PAYLOAD_TOO_LARGE', message: 'Session payload exceeds 2KB limit' }
                }, 413);
            }
            let body = {};
            if (rawText.trim().length > 0) {
                try {
                    body = JSON.parse(rawText);
                } catch (e) {
                    return jsonResponse({
                        success: false,
                        error: { code: 'INVALID_JSON', message: 'Malformed JSON payload' }
                    }, 400);
                }
                if (!body || typeof body !== 'object' || Array.isArray(body)) {
                    return jsonResponse({
                        success: false,
                        error: { code: 'INVALID_REQUEST', message: 'Request body must be a JSON object' }
                    }, 400);
                }
            }

            const auth = await authenticatePlayerRequest(request, url, body, { required: false });
            if (!auth.ok) return auth.response;

            let playerId = null;
            let playerToken = null;
            let identityType = 'anonymous';
            let isNew = false;

            if (auth.authenticated) {
                playerId = auth.playerId;
                identityType = auth.identityType;
                // Seamlessly upgrade verified legacy v1 tokens to expiring v2 tokens bound to the same immutable playerId
                playerToken = auth.needsUpgrade
                    ? await signPlayerToken(playerId, identityType, { kid: 'v1', sessionVersion: auth.sessionVersion })
                    : auth.tokenStr;
            } else {
                // ALWAYS mint a brand-new immutable 128-bit playerId; NEVER look up or bind by displayName!
                playerId = generatePlayerId();
                playerToken = await signPlayerToken(playerId, 'anonymous', { kid: 'v1', sessionVersion: 1 });
                isNew = true;
            }

            const hasExplicitDisplayName = typeof body.displayName === 'string' && body.displayName.trim().length > 0;
            if (hasExplicitDisplayName && !auth.authenticated) {
                const validatedExplicit = sanitizeDisplayName(body.displayName, '');
                if (!validatedExplicit) {
                    return jsonResponse({
                        success: false,
                        error: { code: 'INVALID_DISPLAY_NAME', message: 'Display name must be 1 to 16 valid characters' }
                    }, 400, { 'Cache-Control': 'no-store' });
                }
            }

            const requestedName = sanitizeDisplayName(
                body.displayName,
                `Pilot-${playerId.slice(-4).toUpperCase()}`
            );

            const includeBootstrap = Boolean(body && body.includeBootstrap);
            const ensured = await persistentStore.ensurePlayer(playerId, requestedName, identityType, {
                enforceUnique: isNew && hasExplicitDisplayName,
                existingSession: auth.authenticated,
                includeBootstrap
            });
            if (!ensured.success) {
                return jsonResponse({
                    success: false,
                    error: { code: ensured.code || 'PERSISTENCE_UNAVAILABLE', message: ensured.message }
                }, ensured.status || 503, { 'Cache-Control': 'no-store' });
            }

            const respPayload = {
                success: true,
                isNew,
                playerId,
                playerToken,
                profile: ensured.profile,
                storage: ensured.storage
            };
            if (ensured.bootstrap) {
                respPayload.bootstrap = ensured.bootstrap;
            }
            return jsonResponse(respPayload, 200, { 'Cache-Control': 'no-store' });
        } catch (err) {
            return jsonResponse({
                success: false,
                error: { code: 'INTERNAL_ERROR', message: 'Failed to initialize player session' }
            }, 500, { 'Cache-Control': 'no-store' });
        }
    }

    // Route 1c-2: Authenticated Player Session Revocation & Rotation
    if (url.pathname === '/api/player/session/revoke') {
        if (request.method !== 'POST') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST for /api/player/session/revoke' }
            }, 405);
        }
        const rate = profileRateLimiter.check(getClientIp(request));
        if (!rate.allowed) {
            return jsonResponse({
                success: false,
                error: { code: 'RATE_LIMITED', message: 'Too many session requests; please retry shortly' }
            }, 429, { 'Retry-After': String(rate.retryAfterSeconds), 'Cache-Control': 'no-store' });
        }
        let body = {};
        try {
            const rawText = await request.text();
            if (utf8ToUint8Array(rawText).byteLength > 2048) {
                return jsonResponse({ success: false, error: { code: 'PAYLOAD_TOO_LARGE', message: 'Payload exceeds 2KB limit' } }, 413);
            }
            if (rawText.trim().length > 0) body = JSON.parse(rawText);
        } catch (e) {
            return jsonResponse({ success: false, error: { code: 'INVALID_JSON', message: 'Malformed JSON payload' } }, 400);
        }
        const auth = await authenticatePlayerRequest(request, url, body, { required: true });
        if (!auth.ok) return auth.response;

        const rev = await persistentStore.revokePlayerSessions(auth.playerId);
        if (!rev.success) {
            return jsonResponse({
                success: false,
                error: { code: rev.code || 'PERSISTENCE_UNAVAILABLE', message: rev.message }
            }, rev.status || 503, { 'Cache-Control': 'no-store' });
        }

        const respPayload = {
            success: true,
            revoked: true,
            playerId: auth.playerId,
            sessionVersion: rev.sessionVersion
        };
        if (body && body.issueNewToken === true) {
            respPayload.playerToken = await signPlayerToken(auth.playerId, auth.identityType, {
                kid: 'v1',
                sessionVersion: rev.sessionVersion
            });
        }
        return jsonResponse(respPayload, 200, { 'Cache-Control': 'private, no-store' });
    }

    // Route 1c-3: Live Case-Insensitive Username Availability Check (GET /api/player/name-availability)
    if (url.pathname === '/api/player/name-availability') {
        if (request.method !== 'GET') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET for /api/player/name-availability' }
            }, 405);
        }
        const rate = profileRateLimiter.check(getClientIp(request));
        if (!rate.allowed) {
            return jsonResponse({
                success: false,
                error: { code: 'RATE_LIMITED', message: 'Too many username checks; please wait a moment' }
            }, 429, { 'Retry-After': String(rate.retryAfterSeconds), 'Cache-Control': 'no-store' });
        }
        const auth = await authenticatePlayerRequest(request, url, null, { required: false });
        if (!auth.ok) return auth.response;

        const candidate = url.searchParams.get('name') || '';
        const avail = await persistentStore.checkDisplayNameAvailability(candidate, auth.playerId);
        if (!avail.success) {
            return jsonResponse({
                success: false,
                error: { code: avail.code || 'PERSISTENCE_UNAVAILABLE', message: avail.message }
            }, avail.status || 503, { 'Cache-Control': 'no-store' });
        }
        return jsonResponse(avail, 200, { 'Cache-Control': 'private, no-store' });
    }

    // Route 1d: Authenticated Player Profile Read & Display Name Update
    if (url.pathname === '/api/player/profile') {
        if (request.method !== 'GET' && request.method !== 'PATCH') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET or PATCH for /api/player/profile' }
            }, 405);
        }

        let body = null;
        if (request.method === 'PATCH') {
            const clientIp = getClientIp(request);
            const rate = profileRateLimiter.check(clientIp);
            if (!rate.allowed) {
                return jsonResponse({
                    success: false,
                    error: { code: 'RATE_LIMITED', message: 'Too many profile updates; please retry shortly' }
                }, 429, { 'Retry-After': String(rate.retryAfterSeconds) });
            }
            const rawText = await request.text();
            if (utf8ToUint8Array(rawText).byteLength > 2048) {
                return jsonResponse({
                    success: false,
                    error: { code: 'PAYLOAD_TOO_LARGE', message: 'Profile payload exceeds 2KB limit' }
                }, 413);
            }
            try {
                body = rawText.trim().length > 0 ? JSON.parse(rawText) : {};
            } catch (e) {
                return jsonResponse({
                    success: false,
                    error: { code: 'INVALID_JSON', message: 'Malformed JSON payload' }
                }, 400);
            }
        }

        const auth = await authenticatePlayerRequest(request, url, body, { required: true });
        if (!auth.ok) return auth.response;

        const playerId = auth.playerId;

        if (request.method === 'GET') {
            const res = await persistentStore.getPlayerProfile(playerId);
            if (!res.success) {
                return jsonResponse({
                    success: false,
                    error: { code: res.code, message: res.message }
                }, res.status || 404, { 'Cache-Control': 'no-store' });
            }
            return jsonResponse({ success: true, profile: res.profile, storage: res.storage }, 200, { 'Cache-Control': 'private, no-store' });
        }

        // PATCH display name
        const cleanName = sanitizeDisplayName(body && body.displayName, '');
        if (!cleanName) {
            return jsonResponse({
                success: false,
                error: { code: 'INVALID_DISPLAY_NAME', message: 'Display name must be 1 to 16 valid characters' }
            }, 400, { 'Cache-Control': 'no-store' });
        }
        const updated = await persistentStore.updatePlayerDisplayName(playerId, cleanName);
        if (!updated.success) {
            return jsonResponse({
                success: false,
                error: { code: updated.code, message: updated.message }
            }, updated.status || 503, { 'Cache-Control': 'no-store' });
        }
        return jsonResponse({ success: true, profile: updated.profile, storage: updated.storage }, 200, { 'Cache-Control': 'no-store' });
    }

    // Route 1d-1: Single-Roundtrip Authenticated Player Bootstrap (GET /api/player/bootstrap)
    if (url.pathname === '/api/player/bootstrap') {
        if (request.method !== 'GET') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET for /api/player/bootstrap' }
            }, 405);
        }
        const auth = await authenticatePlayerRequest(request, url, null, { required: true });
        if (!auth.ok) return auth.response;
        const correlationId = `cid_${generateRandomHex(6)}`;
        const boot = await persistentStore.getPlayerBootstrap(auth.playerId, {
            createIfMissing: true,
            displayName: auth.displayName
        });
        if (!boot.success) {
            return jsonResponse({
                success: false,
                correlationId,
                error: { code: boot.code || 'PERSISTENCE_UNAVAILABLE', message: boot.message }
            }, boot.status || 503, { 'Cache-Control': 'no-store', 'X-Correlation-Id': correlationId });
        }
        return jsonResponse({
            success: true,
            correlationId,
            playerId: auth.playerId,
            profile: boot.profile,
            modeRecords: boot.modeRecords,
            wallet: boot.wallet,
            ownedItemIds: boot.ownedItemIds,
            loadout: boot.loadout,
            storage: boot.storage
        }, 200, { 'Cache-Control': 'private, no-store', 'X-Correlation-Id': correlationId });
    }

    // Route 1d-2: Authenticated Per-Mode Personal Records (GET /api/player/records)
    if (url.pathname === '/api/player/records') {
        if (request.method !== 'GET') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET for /api/player/records' }
            }, 405);
        }
        const auth = await authenticatePlayerRequest(request, url, null, { required: true });
        if (!auth.ok) return auth.response;
        const profRes = await persistentStore.getPlayerProfile(auth.playerId);
        if (!profRes.success) {
            return jsonResponse({
                success: false,
                error: { code: profRes.code || 'PERSISTENCE_UNAVAILABLE', message: profRes.message }
            }, profRes.status || 503, { 'Cache-Control': 'no-store' });
        }
        const modeRecords = (profRes.profile && profRes.profile.stats && profRes.profile.stats.modeRecords)
            ? profRes.profile.stats.modeRecords
            : { standard: { cadet: 0, pilot: 0, ace: 0 }, daily: { cadet: 0, pilot: 0, ace: 0 } };
        const qMode = url.searchParams.get('mode');
        const qDiff = url.searchParams.get('difficulty');
        let activeModeBestDistance = null;
        if (qMode || qDiff) {
            const m = qMode === 'daily' ? 'daily' : 'standard';
            const d = (qDiff === 'cadet' || qDiff === 'pilot' || qDiff === 'ace') ? qDiff : 'pilot';
            activeModeBestDistance = Number((modeRecords[m] && modeRecords[m][d]) || 0);
        }
        return jsonResponse({
            success: true,
            playerId: auth.playerId,
            globalBestDistance: Number((profRes.profile && profRes.profile.stats && profRes.profile.stats.bestDistance) || 0),
            modeRecords,
            activeModeBestDistance,
            storage: profRes.storage
        }, 200, { 'Cache-Control': 'private, no-store' });
    }

    // Route 1e: Authenticated Player Run History
    if (url.pathname === '/api/player/runs') {
        if (request.method !== 'GET') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET for /api/player/runs' }
            }, 405);
        }
        const auth = await authenticatePlayerRequest(request, url, null, { required: true });
        if (!auth.ok) return auth.response;
        const limit = parseInt(url.searchParams.get('limit') || '15', 10);
        const offset = parseInt(url.searchParams.get('offset') || '0', 10);
        const res = await persistentStore.getPlayerRuns(auth.playerId, { limit, offset });
        if (!res.success) {
            return jsonResponse({
                success: false,
                error: { code: res.code, message: res.message }
            }, res.status || 503, { 'Cache-Control': 'no-store' });
        }
        return jsonResponse(res, 200, { 'Cache-Control': 'private, no-store' });
    }

    // Route 1f: Server-Authoritative Cosmetic Shop Catalog (Public, Cacheable)
    if (url.pathname === '/api/shop/catalog') {
        if (request.method !== 'GET') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET for /api/shop/catalog' }
            }, 405);
        }
        return jsonResponse({
            success: true,
            ...getPublicCatalog()
        }, 200, { 'Cache-Control': 'public, max-age=300' });
    }

    // Route 1g: Authenticated Player Wallet (Authoritative Cloudflare D1 Balance + Ledger)
    if (url.pathname === '/api/player/wallet') {
        if (request.method !== 'GET') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET for /api/player/wallet' }
            }, 405);
        }
        const auth = await authenticatePlayerRequest(request, url, null, { required: true });
        if (!auth.ok) return auth.response;
        const correlationId = `cid_${generateRandomHex(6)}`;
        try {
            const wData = await persistentStore.economyRepository.getWallet(auth.playerId);
            return jsonResponse({ success: true, correlationId, ...wData }, 200, {
                'Cache-Control': 'private, no-store',
                'X-Correlation-Id': correlationId
            });
        } catch (err) {
            return jsonResponse({
                success: false,
                correlationId,
                error: { code: 'PERSISTENCE_UNAVAILABLE', message: 'Player wallet is temporarily unavailable' }
            }, 503, { 'Cache-Control': 'no-store', 'X-Correlation-Id': correlationId });
        }
    }

    // Route 1h: Authenticated Player Cosmetic Inventory
    if (url.pathname === '/api/player/inventory') {
        if (request.method !== 'GET') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET for /api/player/inventory' }
            }, 405);
        }
        const auth = await authenticatePlayerRequest(request, url, null, { required: true });
        if (!auth.ok) return auth.response;
        const correlationId = `cid_${generateRandomHex(6)}`;
        try {
            const inv = await persistentStore.economyRepository.getInventory(auth.playerId);
            return jsonResponse({ success: true, correlationId, ...inv }, 200, {
                'Cache-Control': 'private, no-store',
                'X-Correlation-Id': correlationId
            });
        } catch (err) {
            return jsonResponse({
                success: false,
                correlationId,
                error: { code: 'PERSISTENCE_UNAVAILABLE', message: 'Player inventory is temporarily unavailable' }
            }, 503, { 'Cache-Control': 'no-store', 'X-Correlation-Id': correlationId });
        }
    }

    // Route 1i: Authenticated Player Cosmetic Loadout (GET / POST)
    if (url.pathname === '/api/player/loadout') {
        if (request.method !== 'GET' && request.method !== 'POST') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET or POST for /api/player/loadout' }
            }, 405);
        }
        let body = null;
        if (request.method === 'POST') {
            const rate = shopRateLimiter.check(getClientIp(request));
            if (!rate.allowed) {
                return jsonResponse({
                    success: false,
                    error: { code: 'RATE_LIMITED', message: 'Too many loadout updates; please retry shortly' }
                }, 429, { 'Retry-After': String(rate.retryAfterSeconds), 'Cache-Control': 'no-store' });
            }
            const rawText = await request.text();
            if (utf8ToUint8Array(rawText).byteLength > 2048) {
                return jsonResponse({
                    success: false,
                    error: { code: 'PAYLOAD_TOO_LARGE', message: 'Loadout payload exceeds 2KB limit' }
                }, 413, { 'Cache-Control': 'no-store' });
            }
            try {
                body = rawText.trim().length > 0 ? JSON.parse(rawText) : {};
            } catch (e) {
                return jsonResponse({
                    success: false,
                    error: { code: 'INVALID_JSON', message: 'Malformed JSON payload' }
                }, 400, { 'Cache-Control': 'no-store' });
            }
        }
        const auth = await authenticatePlayerRequest(request, url, body, { required: true });
        if (!auth.ok) return auth.response;
        const correlationId = `cid_${generateRandomHex(6)}`;
        try {
            if (request.method === 'GET') {
                const lRes = await persistentStore.economyRepository.getLoadout(auth.playerId);
                return jsonResponse({ success: true, correlationId, ...lRes }, 200, {
                    'Cache-Control': 'private, no-store',
                    'X-Correlation-Id': correlationId
                });
            }
            const resetFlag = Boolean(body && body.resetToDefault);
            const patch = (body && body.loadout && typeof body.loadout === 'object') ? body.loadout : body;
            const upd = await persistentStore.economyRepository.updateLoadout(
                auth.playerId,
                patch,
                { resetToDefault: resetFlag }
            );
            if (!upd.success) {
                return jsonResponse({
                    success: false,
                    correlationId,
                    error: { code: upd.code, message: upd.message }
                }, upd.status || 400, { 'Cache-Control': 'private, no-store', 'X-Correlation-Id': correlationId });
            }
            return jsonResponse({ success: true, correlationId, ...upd }, 200, {
                'Cache-Control': 'private, no-store',
                'X-Correlation-Id': correlationId
            });
        } catch (err) {
            return jsonResponse({
                success: false,
                correlationId,
                error: { code: 'PERSISTENCE_UNAVAILABLE', message: 'Player loadout service is temporarily unavailable' }
            }, 503, { 'Cache-Control': 'no-store', 'X-Correlation-Id': correlationId });
        }
    }

    // Route 1j: Atomic Server-Authoritative Cosmetic Purchase (POST /api/shop/purchase)
    if (url.pathname === '/api/shop/purchase') {
        if (request.method !== 'POST') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST for /api/shop/purchase' }
            }, 405);
        }
        const rate = shopRateLimiter.check(getClientIp(request));
        if (!rate.allowed) {
            return jsonResponse({
                success: false,
                error: { code: 'RATE_LIMITED', message: 'Too many purchase requests; please retry shortly' }
            }, 429, { 'Retry-After': String(rate.retryAfterSeconds), 'Cache-Control': 'no-store' });
        }

        const rawText = await request.text();
        if (utf8ToUint8Array(rawText).byteLength > 2048) {
            return jsonResponse({
                success: false,
                error: { code: 'PAYLOAD_TOO_LARGE', message: 'Purchase payload exceeds 2KB limit' }
            }, 413, { 'Cache-Control': 'no-store' });
        }
        let body;
        try {
            body = rawText.trim().length > 0 ? JSON.parse(rawText) : {};
        } catch (e) {
            return jsonResponse({
                success: false,
                error: { code: 'INVALID_JSON', message: 'Malformed JSON payload' }
            }, 400, { 'Cache-Control': 'no-store' });
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return jsonResponse({
                success: false,
                error: { code: 'INVALID_REQUEST', message: 'Purchase body must be a JSON object' }
            }, 400, { 'Cache-Control': 'no-store' });
        }

        const auth = await authenticatePlayerRequest(request, url, body, { required: true });
        if (!auth.ok) return auth.response;

        const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : '';
        if (!itemId) {
            return jsonResponse({
                success: false,
                error: { code: 'INVALID_REQUEST', message: 'Missing required itemId' }
            }, 400, { 'Cache-Control': 'no-store' });
        }
        const idempotencyKey = typeof body.idempotencyKey === 'string'
            ? body.idempotencyKey
            : (request.headers.get('idempotency-key') || null);

        const correlationId = `cid_${generateRandomHex(6)}`;
        try {
            const res = await persistentStore.economyRepository.purchaseItem({
                playerId: auth.playerId,
                itemId,
                idempotencyKey
            });
            if (!res.success) {
                return jsonResponse({
                    success: false,
                    correlationId,
                    error: {
                        code: res.code,
                        message: res.message,
                        ...(res.retired ? { retired: true } : {}),
                        required: res.required,
                        balance: res.balance
                    }
                }, res.status || 400, { 'Cache-Control': 'private, no-store', 'X-Correlation-Id': correlationId });
            }
            return jsonResponse({ success: true, correlationId, ...res }, 200, {
                'Cache-Control': 'private, no-store',
                'X-Correlation-Id': correlationId
            });
        } catch (err) {
            return jsonResponse({
                success: false,
                correlationId,
                error: { code: 'PERSISTENCE_UNAVAILABLE', message: 'Purchase could not be completed; no coins were deducted' }
            }, 503, { 'Cache-Control': 'no-store', 'X-Correlation-Id': correlationId });
        }
    }

    // Route 1k: Authenticated Player Promo Code Redemption (POST /api/promo/redeem)
    if (url.pathname === '/api/promo/redeem') {
        if (request.method !== 'POST') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST for /api/promo/redeem' }
            }, 405);
        }
        const clientIp = getClientIp(request);
        const ipRate = promoRateLimiter.check(`ip:${clientIp}`);
        if (!ipRate.allowed) {
            return jsonResponse({
                success: false,
                error: { code: 'RATE_LIMITED', message: 'Too many promo redemption attempts; please wait a moment' }
            }, 429, { 'Retry-After': String(ipRate.retryAfterSeconds), 'Cache-Control': 'no-store' });
        }

        const rawText = await request.text();
        if (utf8ToUint8Array(rawText).byteLength > 1024) {
            return jsonResponse({
                success: false,
                error: { code: 'PAYLOAD_TOO_LARGE', message: 'Promo payload exceeds 1KB limit' }
            }, 413, { 'Cache-Control': 'no-store' });
        }
        let body;
        try {
            body = rawText.trim().length > 0 ? JSON.parse(rawText) : {};
        } catch (e) {
            return jsonResponse({
                success: false,
                error: { code: 'INVALID_JSON', message: 'Malformed JSON payload' }
            }, 400, { 'Cache-Control': 'no-store' });
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return jsonResponse({
                success: false,
                error: { code: 'INVALID_REQUEST', message: 'Promo body must be a JSON object' }
            }, 400, { 'Cache-Control': 'no-store' });
        }

        const auth = await authenticatePlayerRequest(request, url, body, { required: true });
        if (!auth.ok) return auth.response;

        const playerRate = promoRateLimiter.check(`p:${auth.playerId}`);
        if (!playerRate.allowed) {
            return jsonResponse({
                success: false,
                error: { code: 'RATE_LIMITED', message: 'Too many promo redemption attempts; please wait a moment' }
            }, 429, { 'Retry-After': String(playerRate.retryAfterSeconds), 'Cache-Control': 'no-store' });
        }

        const rawCode = typeof body.code === 'string' ? body.code : (typeof body.promoCode === 'string' ? body.promoCode : '');
        const correlationId = `cid_${generateRandomHex(6)}`;
        try {
            const res = await persistentStore.promoRepository.redeemPromoCode({
                playerId: auth.playerId,
                rawCode
            });
            if (!res.success) {
                return jsonResponse({
                    success: false,
                    correlationId,
                    error: { code: res.code, message: res.message }
                }, res.status || 400, { 'Cache-Control': 'private, no-store', 'X-Correlation-Id': correlationId });
            }
            return jsonResponse({ success: true, correlationId, ...res }, 200, {
                'Cache-Control': 'private, no-store',
                'X-Correlation-Id': correlationId
            });
        } catch (err) {
            return jsonResponse({
                success: false,
                correlationId,
                error: { code: 'PERSISTENCE_UNAVAILABLE', message: 'Promo redemption is temporarily unavailable; please retry shortly' }
            }, 503, { 'Cache-Control': 'no-store', 'X-Correlation-Id': correlationId });
        }
    }

    // Route 1l: Authenticated Administrative Promo Campaign Provisioning (POST /api/admin/promo/create)
    if (url.pathname === '/api/admin/promo/create') {
        if (request.method !== 'POST') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST for /api/admin/promo/create' }
            }, 405);
        }
        const adminRate = promoAdminRateLimiter.check(getClientIp(request));
        if (!adminRate.allowed) {
            return jsonResponse({
                success: false,
                error: { code: 'RATE_LIMITED', message: 'Too many administrative requests; please retry shortly' }
            }, 429, { 'Retry-After': String(adminRate.retryAfterSeconds), 'Cache-Control': 'no-store' });
        }

        const headerSecret = request.headers.get('x-promo-admin-secret');
        const authHdr = request.headers.get('authorization');
        const bearerSecret = (authHdr && authHdr.toLowerCase().startsWith('bearer ')) ? authHdr.slice(7).trim() : null;
        const authCheck = persistentStore.promoRepository.verifyAdminAuth(headerSecret || bearerSecret);
        if (!authCheck.ok) {
            return jsonResponse({
                success: false,
                error: { code: authCheck.code, message: authCheck.message }
            }, authCheck.status, { 'Cache-Control': 'no-store' });
        }

        const rawText = await request.text();
        if (utf8ToUint8Array(rawText).byteLength > 2048) {
            return jsonResponse({
                success: false,
                error: { code: 'PAYLOAD_TOO_LARGE', message: 'Admin promo payload exceeds 2KB limit' }
            }, 413, { 'Cache-Control': 'no-store' });
        }
        let body;
        try {
            body = rawText.trim().length > 0 ? JSON.parse(rawText) : {};
        } catch (e) {
            return jsonResponse({
                success: false,
                error: { code: 'INVALID_JSON', message: 'Malformed JSON payload' }
            }, 400, { 'Cache-Control': 'no-store' });
        }

        const correlationId = `cid_${generateRandomHex(6)}`;
        try {
            const created = await persistentStore.promoRepository.createPromoCode({
                customCode: body.customCode || body.code || null,
                prefix: body.prefix || 'JR',
                campaignName: body.campaignName || 'Jet Rush Promotion',
                rewardType: body.rewardType || 'CURRENCY',
                rewardAmount: body.rewardAmount,
                rewardItemId: body.rewardItemId || null,
                maxRedemptions: body.maxRedemptions !== undefined ? body.maxRedemptions : null,
                startsAt: body.startsAt || null,
                expiresAt: body.expiresAt || null,
                isActive: body.isActive !== undefined ? Boolean(body.isActive) : true
            });
            if (!created.success) {
                return jsonResponse({
                    success: false,
                    correlationId,
                    error: { code: created.code, message: created.message }
                }, created.status || 400, { 'Cache-Control': 'no-store', 'X-Correlation-Id': correlationId });
            }
            return jsonResponse({ success: true, correlationId, ...created }, 201, {
                'Cache-Control': 'no-store',
                'X-Correlation-Id': correlationId
            });
        } catch (err) {
            return jsonResponse({
                success: false,
                correlationId,
                error: { code: 'PERSISTENCE_UNAVAILABLE', message: 'Failed to provision promo campaign in persistent storage' }
            }, 503, { 'Cache-Control': 'no-store', 'X-Correlation-Id': correlationId });
        }
    }

    // Route 2: Start a Run Session & Issue Cryptographically Signed Token
    if (url.pathname === '/api/run/start') {
        if (request.method !== 'POST') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST for /api/run/start' }
            }, 405);
        }
        const clientIp = getClientIp(request);
        const rate = startRateLimiter.check(clientIp);
        if (!rate.allowed) {
            return jsonResponse({
                success: false,
                error: { code: 'RATE_LIMITED', message: 'Too many session start requests; please retry shortly' }
            }, 429, { 'Retry-After': String(rate.retryAfterSeconds) });
        }

        try {
            const rawText = await request.text();
            if (utf8ToUint8Array(rawText).byteLength > 4096) {
                return jsonResponse({
                    success: false,
                    error: { code: 'PAYLOAD_TOO_LARGE', message: 'Start session payload exceeds 4KB limit' }
                }, 413);
            }

            let body = {};
            if (rawText.trim().length > 0) {
                try {
                    body = JSON.parse(rawText);
                } catch (e) {
                    return jsonResponse({
                        success: false,
                        error: { code: 'INVALID_JSON', message: 'Malformed JSON payload' }
                    }, 400);
                }
                if (!body || typeof body !== 'object' || Array.isArray(body)) {
                    return jsonResponse({
                        success: false,
                        error: { code: 'INVALID_REQUEST', message: 'Request body must be a JSON object' }
                    }, 400);
                }
            }

            let difficulty = 'pilot';
            if (body.difficulty !== undefined) {
                if (body.difficulty !== 'cadet' && body.difficulty !== 'pilot' && body.difficulty !== 'ace') {
                    return jsonResponse({
                        success: false,
                        error: { code: 'INVALID_REQUEST', message: 'Invalid difficulty mode; expected cadet, pilot, or ace' }
                    }, 400);
                }
                difficulty = body.difficulty;
            }

            let mode = 'daily';
            if (body.mode !== undefined) {
                if (body.mode !== 'daily' && body.mode !== 'standard') {
                    return jsonResponse({
                        success: false,
                        error: { code: 'INVALID_REQUEST', message: 'Invalid mode; expected daily or standard' }
                    }, 400);
                }
                mode = body.mode;
            }

            const challenge = getAuthoritativeDailyChallenge();
            const seed = mode === 'standard' ? generateRandomSeedUint32() : challenge.seed;
            const challengeId = mode === 'standard' ? `std-${challenge.date}` : challenge.id;
            const issuedAtMs = Date.now();
            const now = Math.floor(issuedAtMs / 1000);
            const runId = `r_${generateRandomHex(16)}`;
            const nonce = `n_${generateRandomHex(16)}`;
            const expiresAt = now + 900; // 15 minutes TTL

            // Strict optional player identity binding: invalid token -> 401, forged playerId -> 403
            const playerAuth = await authenticatePlayerRequest(request, url, body, { required: false });
            if (!playerAuth.ok) return playerAuth.response;
            const boundPlayerId = playerAuth.authenticated ? playerAuth.playerId : null;

            const payload = {
                runId,
                nonce,
                issuedAt: now,
                issuedAtMs,
                expiresAt,
                challengeId,
                challengeSeed: seed,
                seed,
                difficulty,
                mode,
                playerId: boundPlayerId,
                gameVersion: CONSTANTS.GAME_VERSION,
                rulesetVersion: RULESET_VERSION,
                tokenVersion: 3
            };

            sessionStore.registerIssued(payload);
            const token = await signRunToken(payload, 'v1');

            const correlationId = `cid_${generateRandomHex(6)}`;
            return jsonResponse({
                success: true,
                correlationId,
                run: {
                    runId,
                    token,
                    seed,
                    issuedAt: now,
                    issuedAtMs,
                    expiresAt,
                    difficulty,
                    mode,
                    gameVersion: CONSTANTS.GAME_VERSION,
                    rulesetVersion: RULESET_VERSION
                },
                challenge: {
                    challengeId,
                    seed,
                    version: challenge.version,
                    title: challenge.title
                }
            }, 200, { 'Cache-Control': 'no-store', 'X-Correlation-Id': correlationId });
        } catch (err) {
            return jsonResponse({
                success: false,
                error: { code: 'INTERNAL_ERROR', message: 'Failed to issue run session token' }
            }, 500);
        }
    }

    // Route 3: Authoritative Server-Side Replay Verification + Atomic D1 Persistence
    if (url.pathname === '/api/verify-run') {
        if (request.method !== 'POST') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST for /api/verify-run' }
            }, 405);
        }
        const clientIp = getClientIp(request);
        const rate = verifyRateLimiter.check(clientIp);
        if (!rate.allowed) {
            return jsonResponse({
                success: false,
                error: { code: 'RATE_LIMITED', message: 'Too many score verification requests; please retry shortly' }
            }, 429, { 'Retry-After': String(rate.retryAfterSeconds) });
        }

        let lockedRunId = null;
        try {
            const contentLength = parseInt(request.headers.get('content-length') || '0', 10);
            if (contentLength > REPLAY_LIMITS.MAX_BODY_BYTES) {
                return jsonResponse({
                    success: false,
                    error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request payload exceeds 64KB limit' }
                }, 413);
            }

            const rawText = await request.text();
            if (utf8ToUint8Array(rawText).byteLength > REPLAY_LIMITS.MAX_BODY_BYTES) {
                return jsonResponse({
                    success: false,
                    error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request payload exceeds 64KB limit' }
                }, 413);
            }

            let body;
            try {
                body = JSON.parse(rawText);
            } catch (e) {
                return jsonResponse({
                    success: false,
                    error: { code: 'INVALID_JSON', message: 'Malformed JSON payload' }
                }, 400);
            }

            // 1. Verify Signed Run Token (strict v3 session claims required)
            if (!body || typeof body !== 'object' || Array.isArray(body) || !body.token) {
                return jsonResponse({
                    success: false,
                    error: { code: 'INVALID_RUN_TOKEN', message: 'Missing required run token' }
                }, 401);
            }

            const tokenVerification = await verifyRunToken(body.token, { requireSessionClaims: true });
            if (!tokenVerification.valid) {
                const status = tokenVerification.error === 'RUN_TOKEN_EXPIRED' ? 403 : 401;
                logValidationEvent({
                    outcome: 'REJECTED',
                    code: tokenVerification.error,
                    runId: body.runId || null,
                    message: tokenVerification.message
                });
                return jsonResponse({
                    success: false,
                    error: { code: tokenVerification.error, message: tokenVerification.message }
                }, status);
            }

            const tokenPayload = tokenVerification.payload;

            // 1b. Resolve server-verified player identity & enforce run-token ownership binding
            const playerAuth = await authenticatePlayerRequest(request, url, body, { required: false });
            if (!playerAuth.ok) return playerAuth.response;

            if (tokenPayload.playerId && playerAuth.authenticated && tokenPayload.playerId !== playerAuth.playerId) {
                logValidationEvent({
                    outcome: 'REJECTED',
                    code: 'RUN_OWNERSHIP_MISMATCH',
                    runId: tokenPayload.runId,
                    message: 'Run token playerId does not match authenticated X-Player-Token'
                });
                return jsonResponse({
                    success: false,
                    error: { code: 'RUN_OWNERSHIP_MISMATCH', message: 'Run token belongs to a different player account' }
                }, 403, { 'Cache-Control': 'no-store' });
            }

            let resolvedPlayerId = null;
            let issuedPlayerToken = null;
            if (playerAuth.authenticated) {
                resolvedPlayerId = playerAuth.playerId;
            } else if (tokenPayload.playerId) {
                resolvedPlayerId = tokenPayload.playerId;
            } else {
                // Backward-compatible auto-provisioning of a fresh server-signed anonymous identity
                resolvedPlayerId = generatePlayerId();
                issuedPlayerToken = await signPlayerToken(resolvedPlayerId, 'anonymous', { kid: 'v1', sessionVersion: 1 });
            }

            // 2. Synchronous Session Lifecycle Lock
            const lock = sessionStore.acquireForValidation(tokenPayload.runId, tokenPayload);
            if (!lock.ok) {
                logValidationEvent({
                    outcome: 'REJECTED',
                    code: lock.error,
                    runId: tokenPayload.runId,
                    difficulty: tokenPayload.difficulty,
                    rulesetVersion: tokenPayload.rulesetVersion,
                    message: lock.message
                });
                return jsonResponse({
                    success: false,
                    error: { code: lock.error, message: lock.message }
                }, lock.status);
            }
            lockedRunId = tokenPayload.runId;

            // 3. Authoritative Deterministic Replay Validation (Phase 1 — preserved verbatim)
            const validation = validateRunSubmission(body, tokenPayload);
            if (!validation.valid) {
                sessionStore.markRejected(lockedRunId, validation.error);
                lockedRunId = null;
                logValidationEvent({
                    outcome: 'REJECTED',
                    code: validation.error,
                    runId: tokenPayload.runId,
                    difficulty: tokenPayload.difficulty,
                    rulesetVersion: tokenPayload.rulesetVersion,
                    message: validation.message
                });
                return jsonResponse({
                    success: false,
                    error: { code: validation.error, message: validation.message }
                }, validation.status);
            }

            const auth = validation.authoritative;
            const existingDisplayName = (playerAuth && playerAuth.authenticated && playerAuth.displayName)
                ? String(playerAuth.displayName)
                : '';
            let playerName = existingDisplayName || sanitizeDisplayName(body.playerName, '') || `Pilot-${resolvedPlayerId.slice(-4).toUpperCase()}`;
            if (!existingDisplayName && !playerAuth.authenticated && !tokenPayload.playerId) {
                // Prevent unauthenticated auto-provision from creating a duplicate ghost display_name
                try {
                    const avail = await persistentStore.checkDisplayNameAvailability(playerName, resolvedPlayerId);
                    if (avail && avail.success && !avail.available) {
                        playerName = `Pilot-${resolvedPlayerId.slice(-4).toUpperCase()}`;
                    }
                } catch (e) {
                    playerName = `Pilot-${resolvedPlayerId.slice(-4).toUpperCase()}`;
                }
            }
            const replayHash = await computeReplayHash(body.replay);
            let dailyChallenge = null;
            if (tokenPayload.mode === 'daily') {
                const dateMatch = typeof tokenPayload.challengeId === 'string'
                    ? tokenPayload.challengeId.match(/^daily-(\d{4}-\d{2}-\d{2})$/)
                    : null;
                dailyChallenge = getAuthoritativeDailyChallenge(dateMatch ? dateMatch[1] : null);
            }

            // 4. Atomically persist ONLY server-computed authoritative score to Cloudflare D1
            const recordResult = await persistentStore.recordVerifiedRun({
                runId: tokenPayload.runId,
                challengeId: tokenPayload.challengeId,
                playerId: resolvedPlayerId,
                expiresAt: tokenPayload.expiresAt,
                displayName: playerName,
                distance: auth.distance,
                coins: auth.coins,
                durationMs: auth.durationMs,
                seed: tokenPayload.seed ?? tokenPayload.challengeSeed,
                difficulty: tokenPayload.difficulty,
                mode: tokenPayload.mode || 'daily',
                deathCause: auth.deathCause,
                ticksSimulated: auth.ticksSimulated,
                rulesetVersion: auth.rulesetVersion,
                replayHash,
                dailyChallenge,
                version: tokenPayload.gameVersion
            });

            if (!recordResult.success) {
                const errStatus = recordResult.status || 409;
                if (errStatus === 503) {
                    // Transient DB outage: release lock so run isn't falsely marked completed, fail closed
                    sessionStore.releaseLock(lockedRunId);
                } else {
                    sessionStore.markCompleted(lockedRunId, auth);
                }
                lockedRunId = null;
                logValidationEvent({
                    outcome: 'REJECTED',
                    code: recordResult.code || 'RUN_ALREADY_CONSUMED',
                    runId: tokenPayload.runId,
                    difficulty: tokenPayload.difficulty,
                    rulesetVersion: auth.rulesetVersion,
                    message: recordResult.message
                });
                return jsonResponse({
                    success: false,
                    error: {
                        code: recordResult.code || 'RUN_ALREADY_CONSUMED',
                        message: recordResult.message || 'Run session token has already been submitted and verified'
                    }
                }, errStatus, { 'Cache-Control': 'no-store' });
            }

            sessionStore.markCompleted(lockedRunId, auth);
            lockedRunId = null;
            logValidationEvent({
                outcome: 'ACCEPTED',
                code: 'VERIFIED',
                runId: tokenPayload.runId,
                difficulty: tokenPayload.difficulty,
                rulesetVersion: auth.rulesetVersion,
                authoritativeDistance: auth.distance,
                authoritativeCoins: auth.coins,
                ticksSimulated: auth.ticksSimulated,
                simulationMs: auth.simulationMs
            });

            const correlationId = `cid_${generateRandomHex(6)}`;
            const responseBody = {
                success: true,
                verified: true,
                authoritative: true,
                correlationId,
                runId: tokenPayload.runId,
                playerId: resolvedPlayerId,
                distance: auth.distance,
                coins: auth.coins,
                durationMs: auth.durationMs,
                deathCause: auth.deathCause,
                rulesetVersion: auth.rulesetVersion,
                difficulty: tokenPayload.difficulty,
                mode: tokenPayload.mode || 'daily',
                rank: recordResult.rank,
                modeRecords: recordResult.modeRecords || null,
                persistence: {
                    status: 'RECORDED',
                    storage: recordResult.storage || 'edge_cache',
                    degraded: !!recordResult.degraded
                },
                validationDetails: {
                    tokenVerified: true,
                    antiReplayPassed: true,
                    deterministicReplayVerified: true,
                    ticksSimulated: auth.ticksSimulated,
                    simulationMs: auth.simulationMs
                }
            };
            if (issuedPlayerToken) {
                responseBody.playerToken = issuedPlayerToken;
            }
            if (recordResult.wallet) {
                responseBody.wallet = recordResult.wallet;
            } else if (!persistentStore.isD1Configured()) {
                try {
                    const wSnap = await persistentStore.economyRepository.getWallet(resolvedPlayerId, { includeRecentLedger: false });
                    if (wSnap && wSnap.wallet) {
                        responseBody.wallet = wSnap.wallet;
                    }
                } catch (e) {}
            }

            return jsonResponse(responseBody, 200, { 'Cache-Control': 'no-store', 'X-Correlation-Id': correlationId });
        } catch (e) {
            if (lockedRunId) {
                sessionStore.releaseLock(lockedRunId);
            }
            return jsonResponse({
                success: false,
                error: { code: 'INTERNAL_ERROR', message: 'Internal server verification error' }
            }, 500, { 'Cache-Control': 'no-store' });
        }
    }

    // Route 4: Global, Daily & Weekly Persistent Leaderboard
    // Route 4a: Authenticated Personal Leaderboard Rank (GET /api/leaderboard/rank)
    if (url.pathname === '/api/leaderboard/rank') {
        if (request.method !== 'GET') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET for /api/leaderboard/rank' }
            }, 405);
        }
        const rankAuth = await authenticatePlayerRequest(request, url, null, { required: true });
        if (!rankAuth.ok) return rankAuth.response;

        const type = url.searchParams.get('type') || 'global';
        const difficulty = url.searchParams.get('difficulty') || 'pilot';
        const challengeId = url.searchParams.get('challengeId') || null;
        const date = url.searchParams.get('date') || null;
        const week = url.searchParams.get('week') || null;

        const rankRes = await persistentStore.getPlayerLeaderboardRank({
            playerId: rankAuth.playerId,
            type,
            difficulty,
            challengeId,
            date,
            week
        });
        if (!rankRes.success) {
            return jsonResponse({
                success: false,
                error: { code: rankRes.code || 'PERSISTENCE_UNAVAILABLE', message: rankRes.message }
            }, rankRes.status || 503, { 'Cache-Control': 'no-store' });
        }
        const correlationId = `cid_${generateRandomHex(6)}`;
        return jsonResponse({ ...rankRes, correlationId }, 200, {
            'Cache-Control': 'private, no-store',
            'X-Correlation-Id': correlationId
        });
    }

    if (url.pathname === '/api/leaderboard') {
        if (request.method !== 'GET') {
            return jsonResponse({
                success: false,
                error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET for /api/leaderboard' }
            }, 405);
        }
        const type = url.searchParams.get('type') || 'global';
        const challengeId = url.searchParams.get('challengeId') || 'daily';
        const difficulty = url.searchParams.get('difficulty') || null;
        const date = url.searchParams.get('date') || null;
        const week = url.searchParams.get('week') || null;
        const limit = parseInt(url.searchParams.get('limit') || '10', 10);
        const offset = parseInt(url.searchParams.get('offset') || '0', 10);
        const manualRefresh = url.searchParams.get('refresh') === '1';

        if (manualRefresh) {
            const clientIp = getClientIp(request);
            const rate = refreshRateLimiter.check(clientIp);
            if (!rate.allowed) {
                return jsonResponse({
                    success: false,
                    error: { code: 'RATE_LIMITED', message: 'Too many manual refreshes; please wait a moment' }
                }, 429, { 'Cache-Control': 'no-store' });
            }
        }

        // Strict optional authenticated player rank lookup (invalid token -> 401, forged playerId -> 403)
        const lbAuth = await authenticatePlayerRequest(request, url, null, { required: false });
        if (!lbAuth.ok) return lbAuth.response;
        const playerId = lbAuth.authenticated ? lbAuth.playerId : null;

        const lbResult = await persistentStore.getLeaderboard({
            type,
            challengeId,
            difficulty,
            date,
            week,
            limit,
            offset,
            playerId,
            bypassCache: manualRefresh
        });

        if (!lbResult.success) {
            return jsonResponse({
                success: false,
                error: {
                    code: lbResult.code || 'PERSISTENCE_UNAVAILABLE',
                    message: lbResult.message || 'Leaderboard temporarily unavailable'
                },
                type: lbResult.type,
                difficulty: lbResult.difficulty,
                source: lbResult.source,
                total: 0,
                leaderboard: []
            }, lbResult.status || 503, { 'Cache-Control': 'no-store' });
        }

        const cacheHeader = (playerId || manualRefresh) ? 'private, no-store' : 'public, max-age=5, stale-while-revalidate=10';
        const correlationId = `cid_${generateRandomHex(6)}`;
        return jsonResponse({ ...lbResult, correlationId }, 200, {
            'Cache-Control': cacheHeader,
            'X-Correlation-Id': correlationId
        });
    }

    // Unknown /api/* endpoints must return 404 JSON instead of falling through to SPA HTML
    if (url.pathname.startsWith('/api/')) {
        return jsonResponse({
            success: false,
            error: { code: 'NOT_FOUND', message: 'API endpoint not found' }
        }, 404);
    }

    // Route 5: Serve Full Game SPA
    const html = generateGameHTML(clientBundleJs);
    return new Response(html, { headers: SECURITY_HEADERS });
}

let _cachedGameHtmlKey = null;
let _cachedGameHtml = null;

function generateGameHTML(clientJs) {
    const rawJs = typeof clientJs === 'function' ? (clientJs() || '') : (clientJs || '');
    if (_cachedGameHtml && _cachedGameHtmlKey === rawJs) {
        return _cachedGameHtml;
    }

    const isCompressedApp = rawJs.startsWith('~GZB91:');
    const loaderVersion = CONSTANTS.GAME_VERSION;
    const scriptBlock = isCompressedApp
        ? `<div id="jr-boot-err" style="display:none;position:fixed;inset:0;z-index:10001;background:#0a0d14;color:#f8fafc;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:inherit;"><div style="max-width:380px;background:#131c2e;border:1px solid #2b4166;border-radius:12px;padding:22px;"><h2 style="font-size:18px;margin-bottom:8px;color:#38bdf8;">Connection Issue / اختلال در اتصال</h2><p style="font-size:13px;color:#cbd5e1;margin-bottom:16px;line-height:1.6;">Unable to load game engine bundle. Please check your connection and retry.</p><button onclick="location.reload()" style="padding:10px 22px;border:none;border-radius:8px;background:#00d2ff;color:#05101a;font-weight:800;cursor:pointer;">RETRY / تلاش مجدد</button></div></div>
    <script>
(async function(){
  function fail(){var e=document.getElementById('jr-boot-err');if(e)e.style.display='flex';}
  try{
    if(typeof DecompressionStream==='undefined')throw new Error('NO_DS');
    var r=await fetch('/assets/app.v${loaderVersion}.bin',{cache:'force-cache'});
    if(!r||!r.ok||!r.body)throw new Error('HTTP');
    var txt=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text();
    var u=URL.createObjectURL(new Blob([txt],{type:'text/javascript'}));
    var s=document.createElement('script');
    s.src=u;
    s.onload=function(){URL.revokeObjectURL(u);};
    s.onerror=function(){URL.revokeObjectURL(u);fail();};
    document.body.appendChild(s);
  }catch(_){fail();}
})();
    </script>`
        : `    <script>\n${rawJs}\n    </script>`;

    const html = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="theme-color" content="#10141c">
    <meta name="description" content="Jet Rush — High-performance stylized 2D sci-fi jetpack arcade action running on ArvanCloud Edge Computing.">
    <meta property="og:title" content="Jet Rush — Arvan Edge Edition">
    <meta property="og:description" content="Stylized 2D sci-fi jetpack arcade action powered by ArvanCloud Edge Computing.">
    <meta property="og:type" content="website">
    <meta property="og:image" content="/og-image.webp">
    <link rel="icon" type="image/x-icon" href="/favicon.ico">
    <link rel="shortcut icon" href="/favicon.ico">
    <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
    <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
    <link rel="manifest" href="/site.webmanifest">
    <title>Jet Rush — Arvan Edge Edition</title>
    <style>
        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            user-select: none;
            -webkit-user-select: none;
            touch-action: none;
            -webkit-touch-callout: none;
        }
        html, body {
            width: 100%;
            height: 100dvh;
            min-height: 100svh;
            overflow: hidden;
            background-color: #0a0d14;
            padding-bottom: env(safe-area-inset-bottom, 0px);
            display: flex;
            align-items: center;
            justify-content: center;
            font-family: "Vazirmatn", "Vazir", "Tahoma", "Noto Sans Arabic", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        }
        canvas {
            display: block;
            width: 100vw;
            height: 100dvh;
            object-fit: contain;
        }
        #jr-onboarding-overlay {
            position: fixed; inset: 0; z-index: 9999;
            background: rgba(6, 10, 18, 0.86);
            backdrop-filter: blur(8px);
            display: flex; align-items: center; justify-content: center;
            padding: 16px;
        }
        .jr-onboard-card {
            width: 100%; max-width: 420px;
            background: linear-gradient(180deg, #162033 0%, #0d1422 100%);
            border: 1px solid #2b4166; border-radius: 14px;
            padding: 24px 22px; color: #f8fafc;
            box-shadow: 0 22px 60px rgba(0, 0, 0, 0.65);
        }
        .jr-onboard-badge {
            display: inline-flex; align-items: center; gap: 6px;
            font-size: 11px; font-weight: 700; color: #00e5ff;
            background: rgba(0, 229, 255, 0.1); border: 1px solid rgba(0, 229, 255, 0.3);
            padding: 4px 10px; border-radius: 999px; margin-bottom: 12px;
        }
        .jr-onboard-title { font-size: 20px; font-weight: 800; margin-bottom: 8px; color: #ffffff; }
        .jr-onboard-subtitle { font-size: 13px; line-height: 1.6; color: #cbd5e1; margin-bottom: 18px; }
        .jr-onboard-label { display: block; font-size: 12px; font-weight: 700; color: #94a3b8; margin-bottom: 6px; }
        .jr-onboard-input-wrap { position: relative; display: flex; align-items: center; }
        .jr-onboard-input {
            width: 100%; padding: 12px 52px 12px 14px;
            background: #09101c; border: 1.5px solid #334155; border-radius: 9px;
            color: #ffffff; font-size: 15px; font-family: inherit; outline: none;
            user-select: text; -webkit-user-select: text; touch-action: auto;
        }
        .jr-onboard-input:focus { border-color: #00e5ff; box-shadow: 0 0 0 3px rgba(0, 229, 255, 0.16); }
        .jr-onboard-count {
            position: absolute; inset-inline-end: 12px;
            font-size: 11px; color: #64748b; pointer-events: none;
        }
        .jr-onboard-error { min-height: 20px; font-size: 12px; color: #f87171; margin: 8px 0 12px; }
        .jr-onboard-submit {
            width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px;
            padding: 13px 16px; border: none; border-radius: 10px; cursor: pointer;
            background: linear-gradient(180deg, #2eeeff 0%, #00a8d6 100%);
            color: #05101a; font-size: 14px; font-weight: 800; font-family: inherit;
        }
        .jr-onboard-submit:disabled { opacity: 0.65; cursor: wait; }
        .jr-onboard-notice {
            margin-top: 16px; padding-top: 12px; border-top: 1px solid rgba(148, 163, 184, 0.16);
            display: flex; align-items: flex-start; gap: 8px;
            font-size: 11.5px; line-height: 1.55; color: #94a3b8;
        }
        #jr-promo-overlay {
            position: fixed; inset: 0; z-index: 10000;
            background: rgba(6, 10, 18, 0.84);
            backdrop-filter: blur(8px);
            display: flex; align-items: center; justify-content: center;
            padding: 16px;
        }
        .jr-promo-card { border-color: #ff477e; }
        .jr-promo-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
        .jr-promo-badge { margin-bottom: 0; color: #ffd54f; background: rgba(255, 71, 126, 0.16); border-color: rgba(255, 71, 126, 0.5); }
        .jr-promo-close-x {
            background: transparent; border: 1px solid #334155; color: #cbd5e1;
            width: 30px; height: 30px; border-radius: 8px; font-size: 18px; line-height: 1; cursor: pointer;
        }
        .jr-promo-input {
            padding: 12px 14px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
            letter-spacing: 0.08em; text-transform: uppercase; text-align: center; font-weight: 700;
        }
        .jr-promo-status { min-height: 22px; font-size: 13px; font-weight: 700; margin: 10px 0 12px; text-align: center; }
        .jr-promo-error { color: #f87171; }
        .jr-promo-success { color: #34d399; font-size: 15px; }
        .jr-promo-actions { display: flex; gap: 10px; }
        .jr-promo-submit { flex: 1; background: linear-gradient(180deg, #ffd54f 0%, #e69500 100%); color: #0c0a04; }
        .jr-promo-cancel {
            padding: 12px 16px; border-radius: 10px; border: 1px solid #334155;
            background: #141e31; color: #cbd5e1; font-size: 13px; font-weight: 700; font-family: inherit; cursor: pointer;
        }
    </style>
</head>
<body>
    <canvas id="gameCanvas"></canvas>
${scriptBlock}
</body>
</html>`;
    if (isCompressedApp || rawJs.length > 10000) {
        _cachedGameHtmlKey = rawJs;
        _cachedGameHtml = html;
    }
    return html;
}
