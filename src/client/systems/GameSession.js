import { CONSTANTS } from '../config/constants.js';
import { Player, PlayerState } from '../entities/Player.js';
import { ParallaxWorld } from '../entities/ParallaxWorld.js';
import { SpawnDirector } from './SpawnDirector.js';
import { ProjectileManager } from './ProjectileManager.js';
import { ScientistManager } from './ScientistManager.js';
import { IntroSequence } from './IntroSequence.js';
import { PowerUpManager } from './powerups/PowerUpManager.js';
import { VehicleManager } from './vehicles/VehicleManager.js';
import {
    Storage,
    createEmptyModeRecords,
    normalizeModeRecords,
    normalizeRunMode,
    normalizeDifficultyMode
} from '../engine/Storage.js';
import { Difficulty, getDifficultyConfig } from '../config/difficulty.js';
import { spriteManager } from '../engine/SpriteManager.js';
import { Screens } from '../ui/Screens.js';
import { ShopScreen } from '../ui/ShopScreen.js';
import { OnboardingOverlay } from '../ui/OnboardingOverlay.js';
import { PromoOverlay } from '../ui/PromoOverlay.js';
import { i18n } from '../i18n/I18n.js';
import { ReplayRecorder, RULESET_VERSION } from '../../shared/SimulationCore.js';
import {
    COSMETIC_CATALOG,
    DEFAULT_LOADOUT,
    getCatalogItem,
    getDefaultItemIds,
    normalizeLoadout
} from '../../shared/CosmeticCatalog.js';

export const SessionState = {
    ONBOARDING: 'ONBOARDING',
    MENU: 'MENU',
    SHOP: 'SHOP',
    INTRO: 'INTRO',
    PLAYING: 'PLAYING',
    PAUSED: 'PAUSED',
    SETTINGS: 'SETTINGS',
    DEAD: 'DEAD',
    GAMEOVER: 'GAMEOVER'
};

export class GameSession {
    constructor(audioManager, particleSystem) {
        this.audioManager = audioManager;
        this.particleSystem = particleSystem;
        
        this.player = new Player();
        this.world = new ParallaxWorld();
        this.spawnDirector = new SpawnDirector();
        this.projectileManager = new ProjectileManager(140);
        this.scientistManager = new ScientistManager();
        this.introSequence = new IntroSequence();
        this.powerUpManager = new PowerUpManager(audioManager, particleSystem);
        this.vehicleManager = new VehicleManager(audioManager, particleSystem);
        this._prevThrusting = false;
        this._simTick = 0;
        
        this.entities = {
            zappers: [],
            missiles: [],
            lasers: [],
            coins: [],
            powerUpPickups: [],
            vehiclePickups: [],
            scientists: this.scientistManager.scientists
        };
        
        this.state = SessionState.MENU;
        this.distancePx = 0;
        this.distanceMeters = 0;
        this.coinsCollected = 0;
        this.sessionDuration = 0;
        this.coinCombo = 0;
        this.coinComboTimer = 0;
        this.isNewRecord = false;
        
        // Difficulty Mode System
        this.difficulty = Storage.getDifficulty();
        this.diffConfig = getDifficultyConfig(this.difficulty);
        this.activeLeaderboardDifficulty = this.difficulty;
        
        // Edge Security & Challenge State
        this.dailyChallenge = null;
        this.dailyChallengeLoading = false;
        this.dailyChallengeError = false;
        this.dailyChallengeFetchedAtMs = 0;
        this.playerChallengeResult = null;
        this.activeRunToken = null;
        this.activeRunId = null;
        this.activeRunSeed = 123456789;
        this.activeRunMode = 'standard';
        this.modeRecords = Storage.getModeRecords();
        this.bestDistance = this.getActiveModeBestDistance();
        this.activeChallengeId = 'std-local';
        this.activeRulesetVersion = RULESET_VERSION;
        this.replayRecorder = new ReplayRecorder();
        this.lastDeathCause = null;
        this._runSessionLocked = false;
        this._runStartSettled = true;
        this._handoffWaitStartMs = 0;
        this._introCompletedAwaitingRunStart = false;
        this._forceAwaitStartInTest = false;
        this.runStartError = null;
        this._lastRunStartErrorCode = null;
        this._runRequestSeq = 0;
        this._pendingStartPromise = null;
        this.isPracticeMode = false;
        this.validationBadge = null;
        const identity = Storage.getPlayerIdentity();
        this.playerId = identity ? identity.playerId : null;
        this.playerToken = identity ? identity.playerToken : null;
        this.edgeLeaderboard = [];
        this.leaderboardSource = 'cloudflare_d1';
        this.leaderboardLoading = false;
        this.leaderboardError = false;
        this.playerRank = null;
        this.playerDisplayName = Storage.getPlayerName();
        this.activeLeaderboardTab = 'global';
        this.gameOverDelayTimer = 0;
        this.settingsReturnState = SessionState.MENU;
        this.activeSettingsSlider = null;
        this.settingsResetNoticeTimer = 0;
        this.portraitMode = false;
        this.menuScrollY = 0;
        this.menuContentHeight = 960;
        this.refreshSpinAngle = 0;
        this.manualRefreshError = false;
        this.pendingRunsCount = Storage.pruneExpiredPendingRuns().length;
        this._flushingPending = false;
        this._dragStartY = null;
        this._dragStartScrollY = 0;
        this._didDragScroll = false;
        this.onboardingOverlay = null;
        this.promoOverlay = null;

        // Authoritative Virtual Economy, Shop & Cosmetic Loadout State (v2.0.0 REBORN)
        this.walletBalance = Storage.getTotalCoins();
        this.ownedItemIds = getDefaultItemIds();
        this.playerLoadout = normalizeLoadout(Storage.getCachedLoadout() || DEFAULT_LOADOUT);
        this.world.setTheme(this.playerLoadout.environment_theme);
        this._ensureLegacyIfNeeded(this.playerLoadout);
        this.shopCatalog = COSMETIC_CATALOG;
        this.shopCategory = 'featured';
        this.shopSelectedItemId = 'char_arctic_engineer';
        this.shopPage = 0;
        this.shopConfirmItemId = null;
        this.shopBusy = false;
        this.shopStatusMessage = null;
        this.shopStatusError = false;
        this.shopScrollY = 0;
        this.shopContentHeight = 900;
        this._economySynced = false;
        this._inFlight = new Map();
        this._catalogFetched = false;
        this._floorGlowCache = null;
        this._leaderboardReqSeq = 0;
        
        // Mandatory non-bypassable first-launch callsign onboarding in browser
        const needsOnboarding = (typeof document !== 'undefined') && !Storage.hasCompletedOnboarding();
        if (needsOnboarding) {
            this._playerSessionPromise = null;
            this.state = SessionState.ONBOARDING;
            this.onboardingOverlay = new OnboardingOverlay(i18n, (callsign) => this.completeOnboarding(callsign));
            this.onboardingOverlay.mount();
        } else {
            this._playerSessionPromise = this.initPlayerSession();
            this.flushPendingRuns();
        }
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener('online', () => {
                this.flushPendingRuns();
            });
        }
        this.fetchDailyChallenge();
        this.fetchLeaderboard('global', this.difficulty);
    }

    _computeLocalDailyChallengeMeta() {
        const date = new Date().toISOString().split('T')[0];
        const seedInput = `JET_RUSH_DAILY_${date}_v1`;
        let hash = 2166136261 >>> 0;
        for (let i = 0; i < seedInput.length; i++) {
            hash ^= seedInput.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return {
            id: `daily-${date}`,
            date,
            seed: hash >>> 0
        };
    }

    _generateCryptoSeedUint32(avoidSeeds = []) {
        const avoid = new Set((avoidSeeds || []).filter(s => typeof s === 'number' && Number.isFinite(s)));
        for (let attempt = 0; attempt < 8; attempt++) {
            let candidate = 0;
            if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
                const arr = new Uint32Array(1);
                crypto.getRandomValues(arr);
                candidate = (arr[0] >>> 0) || 1;
            } else {
                candidate = ((Math.floor(Math.random() * 0xFFFFFFFF) ^ (Date.now() >>> 0)) >>> 0) || 1;
            }
            if (!avoid.has(candidate)) return candidate;
        }
        return ((Date.now() * 2654435761) >>> 0) || 1;
    }

    _getPlayerAuthHeaders() {
        return this.playerToken ? { 'X-Player-Token': this.playerToken } : {};
    }

    getModeBestDistance(mode = this.activeRunMode, difficulty = this.difficulty) {
        const normMode = normalizeRunMode(mode);
        const normDiff = normalizeDifficultyMode(difficulty);
        const bucket = this.modeRecords && this.modeRecords[normMode];
        const inMem = bucket ? Number(bucket[normDiff] || 0) : 0;
        const inStorage = Storage.getModeBestDistance(normMode, normDiff);
        return Math.max(inMem, inStorage);
    }

    getActiveModeBestDistance() {
        return this.getModeBestDistance(this.activeRunMode, this.difficulty);
    }

    _syncBestDistanceForActiveMode() {
        this.bestDistance = this.getActiveModeBestDistance();
        return this.bestDistance;
    }

    _applyServerModeRecords(rawRecords, { replace = false } = {}) {
        if (!rawRecords || typeof rawRecords !== 'object') return;
        this.modeRecords = Storage.mergeModeRecords(rawRecords, { replace });
        this._syncBestDistanceForActiveMode();
    }

    setRunMode(mode) {
        const norm = normalizeRunMode(mode);
        this.activeRunMode = norm;
        this._syncBestDistanceForActiveMode();
    }

    async _ensureAuthenticatedPlayerSession() {
        if (this.playerToken) return true;
        if (this._playerSessionPromise) {
            try {
                await Promise.race([
                    this._playerSessionPromise,
                    new Promise(resolve => {
                        const t = setTimeout(resolve, 3500);
                        if (t && typeof t.unref === 'function') t.unref();
                    })
                ]);
            } catch (e) {}
            if (this.playerToken) return true;
        }
        await this.initPlayerSession();
        return Boolean(this.playerToken);
    }

    _runDeduplicated(key, fn) {
        if (!this._inFlight) this._inFlight = new Map();
        if (this._inFlight.has(key)) return this._inFlight.get(key);
        const promise = Promise.resolve()
            .then(fn)
            .finally(() => {
                if (this._inFlight && this._inFlight.get(key) === promise) {
                    this._inFlight.delete(key);
                }
            });
        this._inFlight.set(key, promise);
        return promise;
    }

    async _fetchWithRetry(url, init = {}, {
        maxRetries = 2,
        timeoutMs = 4500,
        baseDelayMs = 220,
        isCancelled = null
    } = {}) {
        let lastErr = null;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            if (isCancelled && isCancelled()) {
                return { cancelled: true, resp: null };
            }
            const canAbort = typeof AbortController !== 'undefined';
            const controller = canAbort ? new AbortController() : null;
            let timer = null;
            try {
                if (controller && timeoutMs > 0) {
                    timer = setTimeout(() => {
                        try { controller.abort(); } catch (e) {}
                    }, timeoutMs);
                }
                const fetchInit = controller ? { ...init, signal: controller.signal } : { ...init };
                const resp = await fetch(url, fetchInit);
                if (timer) clearTimeout(timer);
                // Never retry 2xx/3xx/4xx responses: auth, validation, and conflict errors must fail fast
                if (!resp || resp.status < 500 || attempt >= maxRetries) {
                    return { cancelled: false, resp };
                }
                lastErr = new Error(`HTTP_${resp.status}`);
            } catch (err) {
                if (timer) clearTimeout(timer);
                lastErr = err;
                if (attempt >= maxRetries) {
                    return { cancelled: false, resp: null, error: lastErr };
                }
            }
            const expMs = baseDelayMs * Math.pow(2.8, attempt);
            const jitter = 0.8 + (Math.random() * 0.4);
            const waitMs = Math.round(expMs * jitter);
            await new Promise(resolve => setTimeout(resolve, waitMs));
        }
        return { cancelled: false, resp: null, error: lastErr };
    }

    _ensureLegacyIfNeeded(loadout = this.playerLoadout) {
        if (!loadout || !spriteManager || typeof spriteManager.ensureLegacyAtlas !== 'function') return;
        const equippedIds = Object.values(loadout);
        for (let i = 0; i < equippedIds.length; i++) {
            const id = equippedIds[i];
            if (!id) continue;
            const item = getCatalogItem(id);
            if (item && item.isLegacy) {
                spriteManager.ensureLegacyAtlas();
                return;
            }
        }
    }

    _applyBootstrapData(bootstrap) {
        if (!bootstrap || typeof bootstrap !== 'object') return false;
        if (bootstrap.wallet && typeof bootstrap.wallet.balance === 'number') {
            this.walletBalance = bootstrap.wallet.balance;
            Storage.setAuthoritativeCoins(this.walletBalance);
        }
        if (Array.isArray(bootstrap.ownedItemIds)) {
            this.ownedItemIds = bootstrap.ownedItemIds;
        }
        if (bootstrap.loadout) {
            this.playerLoadout = normalizeLoadout(bootstrap.loadout);
            Storage.setCachedLoadout(this.playerLoadout);
            this.world.setTheme(this.playerLoadout.environment_theme);
            this._ensureLegacyIfNeeded(this.playerLoadout);
        }
        if (bootstrap.modeRecords) {
            this._applyServerModeRecords(bootstrap.modeRecords);
        }
        this._economySynced = true;
        return true;
    }

    async initPlayerSession(_retried = false, _useAnonymousFallback = false) {
        if (!_retried && !_useAnonymousFallback) {
            return this._runDeduplicated('session:init', () => this._initPlayerSessionInternal(false, false));
        }
        return this._initPlayerSessionInternal(_retried, _useAnonymousFallback);
    }

    async _initPlayerSessionInternal(_retried = false, _useAnonymousFallback = false) {
        try {
            const hadStoredToken = Boolean(this.playerToken);
            const prevPlayerId = this.playerId;
            const headers = { 'Content-Type': 'application/json', ...this._getPlayerAuthHeaders() };
            const bodyObj = _useAnonymousFallback
                ? { includeBootstrap: true }
                : { displayName: this.playerDisplayName, includeBootstrap: true };
            const { resp } = await this._fetchWithRetry('/api/player/session', {
                method: 'POST',
                headers,
                body: JSON.stringify(bodyObj)
            }, { maxRetries: 2 });
            if (!resp) return;
            if (resp.status === 401 && hadStoredToken && !_retried) {
                // Stored token expired, revoked, or invalidated: clear ONLY local credential and mint a fresh isolated session
                Storage.clearPlayerIdentity();
                this.playerId = null;
                this.playerToken = null;
                this.walletBalance = 0;
                this.ownedItemIds = getDefaultItemIds();
                this.playerLoadout = normalizeLoadout(DEFAULT_LOADOUT);
                this.modeRecords = createEmptyModeRecords();
                this.bestDistance = 0;
                Storage.setAuthoritativeCoins(0);
                Storage.setCachedLoadout(this.playerLoadout);
                this.world.setTheme(this.playerLoadout.environment_theme);
                return this._initPlayerSessionInternal(true, false);
            }
            if (resp.status === 409 && !hadStoredToken && !_useAnonymousFallback) {
                // Local cached callsign is owned by another playerId: mint isolated default callsign instead of staying unauthenticated
                return this._initPlayerSessionInternal(true, true);
            }
            if (!resp.ok) return;
            const data = await resp.json();
            if (data && data.success && data.playerId && data.playerToken) {
                const switchedIdentity = Boolean(prevPlayerId && prevPlayerId !== data.playerId);
                this.playerId = data.playerId;
                this.playerToken = data.playerToken;
                Storage.setPlayerIdentity({ playerId: data.playerId, playerToken: data.playerToken });
                if (_useAnonymousFallback && data.profile && data.profile.displayName) {
                    const fallbackProf = Storage.setPlayerProfile(data.profile.displayName);
                    this.playerDisplayName = fallbackProf.displayName;
                }
                if (switchedIdentity) {
                    Storage.clearModeRecords();
                    this.walletBalance = 0;
                    this.ownedItemIds = getDefaultItemIds();
                    this.playerLoadout = normalizeLoadout(DEFAULT_LOADOUT);
                    this.modeRecords = createEmptyModeRecords();
                    this.bestDistance = 0;
                    Storage.setAuthoritativeCoins(0);
                    Storage.setCachedLoadout(this.playerLoadout);
                    this.world.setTheme(this.playerLoadout.environment_theme);
                }
                if (data.profile && data.profile.stats && data.profile.stats.modeRecords) {
                    this._applyServerModeRecords(data.profile.stats.modeRecords, { replace: switchedIdentity });
                }
                if (data.bootstrap) {
                    this._applyBootstrapData(data.bootstrap);
                } else {
                    this.syncPlayerEconomy();
                }
            }
        } catch (e) {}
    }

    async syncPlayerEconomy(options = {}) {
        const forceCatalog = Boolean(options && options.forceCatalog);
        const needCatalog = forceCatalog && !this._catalogFetched;
        if (!this.playerToken && !needCatalog) return;
        const dedupeKey = needCatalog ? 'economy:sync:catalog' : 'economy:sync';
        return this._runDeduplicated(dedupeKey, async () => {
            try {
                const headers = this._getPlayerAuthHeaders();
                const tasks = [];
                if (this.playerToken) {
                    tasks.push(
                        this._fetchWithRetry('/api/player/bootstrap', { headers }, { maxRetries: 1 })
                            .then(r => r.resp)
                    );
                } else {
                    tasks.push(Promise.resolve(null));
                }
                if (needCatalog) {
                    tasks.push(
                        this._fetchWithRetry('/api/shop/catalog', {}, { maxRetries: 1 })
                            .then(r => r.resp)
                    );
                } else {
                    tasks.push(Promise.resolve(null));
                }
                const [bootResp, catResp] = await Promise.all(tasks);
                if (bootResp && bootResp.ok) {
                    const bData = await bootResp.json().catch(() => null);
                    if (bData && bData.success) {
                        this._applyBootstrapData(bData);
                    }
                }
                if (catResp && catResp.ok) {
                    const catData = await catResp.json().catch(() => null);
                    if (catData && catData.success && Array.isArray(catData.items)) {
                        // Merge server catalog metadata with local visual rendering config
                        this.shopCatalog = catData.items.map(srvItem => {
                            const localDef = getCatalogItem(srvItem.itemId);
                            return localDef ? { ...localDef, ...srvItem, visual: localDef.visual } : srvItem;
                        });
                        this._catalogFetched = true;
                    }
                }
            } catch (e) {}
        });
    }

    openShop() {
        this.shopConfirmItemId = null;
        this.shopStatusMessage = null;
        this.shopStatusError = false;
        this.shopScrollY = 0;
        this.state = SessionState.SHOP;
        if (spriteManager && typeof spriteManager.ensureLegacyAtlas === 'function') {
            spriteManager.ensureLegacyAtlas();
        }
        this.syncPlayerEconomy({ forceCatalog: !this._catalogFetched });
    }

    closeShop() {
        this.closePromoOverlay();
        this.shopConfirmItemId = null;
        this.shopStatusMessage = null;
        this.shopStatusError = false;
        this.state = SessionState.MENU;
    }

    openPromoOverlay() {
        if (this.promoOverlay && this.promoOverlay.isOpen()) return;
        this.promoOverlay = new PromoOverlay(
            i18n,
            (rawCode) => this.redeemPromoCode(rawCode),
            () => { this.promoOverlay = null; }
        );
        this.promoOverlay.mount();
    }

    closePromoOverlay() {
        if (this.promoOverlay && this.promoOverlay.isOpen()) {
            const ov = this.promoOverlay;
            this.promoOverlay = null;
            ov.unmount();
        }
    }

    async redeemPromoCode(rawCode) {
        const trimmed = String(rawCode || '').trim();
        if (!trimmed) {
            return { success: false, code: 'INVALID_PROMO_FORMAT', message: i18n.t('shop.promoErrEmpty') };
        }
        try {
            if (!this.playerToken && this._playerSessionPromise) {
                await Promise.race([this._playerSessionPromise, new Promise(r => setTimeout(r, 3000))]);
            }
            if (!this.playerToken) {
                await this.initPlayerSession();
            }
            if (!this.playerToken) {
                return { success: false, code: 'PLAYER_AUTH_REQUIRED', message: i18n.t('shop.promoErrServer') };
            }

            const resp = await fetch('/api/promo/redeem', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...this._getPlayerAuthHeaders()
                },
                body: JSON.stringify({ code: trimmed })
            });
            const data = await resp.json().catch(() => null);
            if (resp.ok && data && data.success) {
                // Strictly authoritative: ONLY update wallet balance AFTER server 200 OK commit!
                if (data.wallet && typeof data.wallet.balance === 'number') {
                    this.walletBalance = data.wallet.balance;
                    Storage.setAuthoritativeCoins(this.walletBalance);
                }
                if (data.rewardItemId && !this.ownedItemIds.includes(data.rewardItemId)) {
                    this.ownedItemIds = [...this.ownedItemIds, data.rewardItemId];
                }
                const fmtAmt = i18n.formatNumber(data.rewardAmount || 0);
                this.shopStatusMessage = i18n.t('shop.promoSuccess', { amount: fmtAmt });
                this.shopStatusError = false;
                if (this.audioManager && this.audioManager.playNewRecord) {
                    this.audioManager.playNewRecord();
                }
                // Refresh authoritative wallet/inventory in background to guarantee full sync
                this.syncPlayerEconomy();
                return { success: true, rewardAmount: data.rewardAmount, wallet: data.wallet };
            }

            const code = (data && data.error && data.error.code) ? data.error.code : `HTTP_${resp.status}`;
            let message = i18n.t('shop.promoErrServer');
            if (resp.status === 400 || code === 'INVALID_PROMO_FORMAT') {
                message = i18n.t('shop.promoErrInvalid');
            } else if (resp.status === 404 || code === 'PROMO_NOT_FOUND') {
                message = i18n.t('shop.promoErrNotFound');
            } else if (resp.status === 409 || code === 'PROMO_ALREADY_REDEEMED') {
                message = i18n.t('shop.promoErrAlreadyRedeemed');
            } else if (resp.status === 410 || code === 'PROMO_EXPIRED' || code === 'PROMO_INACTIVE' || code === 'PROMO_NOT_STARTED' || code === 'PROMO_LIMIT_REACHED') {
                message = i18n.t('shop.promoErrExpired');
            } else if (resp.status === 429 || code === 'RATE_LIMITED') {
                message = i18n.t('shop.promoErrRateLimit');
            }
            return { success: false, code, message };
        } catch (err) {
            return { success: false, code: 'NETWORK_ERROR', message: i18n.t('shop.promoErrServer') };
        }
    }

    async purchaseShopItem(itemId) {
        if (this.shopBusy || !itemId) return { success: false };
        this.shopBusy = true;
        this.shopStatusMessage = null;
        this.shopStatusError = false;

        try {
            if (!this.playerToken && this._playerSessionPromise) {
                await Promise.race([this._playerSessionPromise, new Promise(r => setTimeout(r, 3000))]);
            }
            if (!this.playerToken) {
                await this.initPlayerSession();
            }
            const idemKey = `ui_${itemId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            const resp = await fetch('/api/shop/purchase', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Idempotency-Key': idemKey,
                    ...this._getPlayerAuthHeaders()
                },
                body: JSON.stringify({ itemId, idempotencyKey: idemKey })
            });
            const data = await resp.json().catch(() => null);
            if (resp.ok && data && data.success) {
                // ONLY update authoritative balance and inventory AFTER server confirmation!
                if (data.wallet && typeof data.wallet.balance === 'number') {
                    this.walletBalance = data.wallet.balance;
                    Storage.setAuthoritativeCoins(this.walletBalance);
                }
                if (data.inventory && Array.isArray(data.inventory.ownedItemIds)) {
                    this.ownedItemIds = data.inventory.ownedItemIds;
                } else if (!this.ownedItemIds.includes(itemId)) {
                    this.ownedItemIds = [...this.ownedItemIds, itemId];
                }
                this.shopConfirmItemId = null;
                this.shopStatusMessage = i18n.t('shop.purchaseSuccess');
                this.shopStatusError = false;
                if (this.audioManager && this.audioManager.playNewRecord) {
                    this.audioManager.playNewRecord();
                }
                return { success: true, data };
            }

            const code = data && data.error ? data.error.code : 'NETWORK_ERROR';
            if (code === 'INSUFFICIENT_FUNDS') {
                if (data && data.error && typeof data.error.balance === 'number') {
                    this.walletBalance = data.error.balance;
                    Storage.setAuthoritativeCoins(this.walletBalance);
                }
                this.shopStatusMessage = i18n.t('shop.errInsufficient');
            } else if (code === 'ALREADY_OWNED') {
                if (!this.ownedItemIds.includes(itemId)) this.ownedItemIds = [...this.ownedItemIds, itemId];
                this.shopStatusMessage = i18n.t('shop.errAlreadyOwned');
            } else if (code === 'ITEM_UNAVAILABLE') {
                this.shopStatusMessage = i18n.t('shop.errUnavailable');
            } else {
                this.shopStatusMessage = i18n.t('shop.errNetwork');
            }
            this.shopConfirmItemId = null;
            this.shopStatusError = true;
            return { success: false, code };
        } catch (e) {
            this.shopConfirmItemId = null;
            this.shopStatusMessage = i18n.t('shop.errNetwork');
            this.shopStatusError = true;
            return { success: false, code: 'NETWORK_ERROR' };
        } finally {
            this.shopBusy = false;
        }
    }

    async equipCosmetic(itemId) {
        const item = getCatalogItem(itemId);
        if (!item || this.shopBusy) return { success: false };
        this.shopBusy = true;
        this.shopStatusMessage = null;
        this.shopStatusError = false;
        try {
            const resp = await fetch('/api/player/loadout', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...this._getPlayerAuthHeaders() },
                body: JSON.stringify({ [item.category]: item.itemId })
            });
            const data = await resp.json().catch(() => null);
            if (resp.ok && data && data.success && data.loadout) {
                this.playerLoadout = normalizeLoadout(data.loadout);
                Storage.setCachedLoadout(this.playerLoadout);
                this.world.setTheme(this.playerLoadout.environment_theme);
                this.shopStatusMessage = i18n.t('shop.equipSuccess');
                this.shopStatusError = false;
                if (this.audioManager && this.audioManager.playUiClick) this.audioManager.playUiClick();
                return { success: true, loadout: this.playerLoadout };
            }
            const code = data && data.error ? data.error.code : 'EQUIP_FAILED';
            this.shopStatusMessage = code === 'ITEM_NOT_OWNED' ? i18n.t('shop.errNotOwned') : i18n.t('shop.errNetwork');
            this.shopStatusError = true;
            return { success: false, code };
        } catch (e) {
            this.shopStatusMessage = i18n.t('shop.errNetwork');
            this.shopStatusError = true;
            return { success: false, code: 'NETWORK_ERROR' };
        } finally {
            this.shopBusy = false;
        }
    }

    async resetLoadoutToDefault() {
        if (this.shopBusy) return { success: false };
        this.shopBusy = true;
        this.shopStatusMessage = null;
        this.shopStatusError = false;
        try {
            const resp = await fetch('/api/player/loadout', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...this._getPlayerAuthHeaders() },
                body: JSON.stringify({ resetToDefault: true })
            });
            const data = await resp.json().catch(() => null);
            if (resp.ok && data && data.success && data.loadout) {
                this.playerLoadout = normalizeLoadout(data.loadout);
                Storage.setCachedLoadout(this.playerLoadout);
                this.world.setTheme(this.playerLoadout.environment_theme);
                this.shopStatusMessage = i18n.t('shop.resetSuccess');
                this.shopStatusError = false;
                if (this.audioManager && this.audioManager.playUiClick) this.audioManager.playUiClick();
                return { success: true };
            }
            this.shopStatusMessage = i18n.t('shop.errNetwork');
            this.shopStatusError = true;
            return { success: false };
        } catch (e) {
            this.shopStatusMessage = i18n.t('shop.errNetwork');
            this.shopStatusError = true;
            return { success: false };
        } finally {
            this.shopBusy = false;
        }
    }
    
    setDifficulty(mode) {
        if (!mode) return;
        const normalized = mode.toLowerCase();
        if (normalized !== 'cadet' && normalized !== 'pilot' && normalized !== 'ace') return;
        this.difficulty = normalized;
        Storage.setDifficulty(normalized);
        this.diffConfig = getDifficultyConfig(normalized);
        this.activeLeaderboardDifficulty = normalized;
        this._syncBestDistanceForActiveMode();
        this.fetchLeaderboard(this.activeLeaderboardTab, normalized);
    }
    
    async fetchDailyChallenge() {
        const diffParam = encodeURIComponent(this.difficulty || 'pilot');
        return this._runDeduplicated(`daily:${diffParam}`, async () => {
            this.dailyChallengeLoading = true;
            this.dailyChallengeError = false;
            try {
                const { resp } = await this._fetchWithRetry(
                    `/api/daily-challenge?difficulty=${diffParam}`,
                    { headers: this._getPlayerAuthHeaders() },
                    { maxRetries: 2 }
                );
                if (resp && resp.ok) {
                    const data = await resp.json().catch(() => null);
                    if (data && data.success && data.challenge) {
                        this.dailyChallenge = data.challenge;
                        this.dailyChallengeFetchedAtMs = Date.now();
                        this.playerChallengeResult = data.playerResult || null;
                        this.dailyChallengeError = false;
                        return;
                    }
                }
                this.dailyChallengeError = true;
            } catch (e) {
                this.dailyChallengeError = true;
            } finally {
                this.dailyChallengeLoading = false;
            }
        });
    }
    
    async completeOnboarding(callsign) {
        const clean = String(callsign || '').trim().replace(/\s+/g, ' ');
        if (Array.from(clean).length < 2 || Array.from(clean).length > 16) {
            return { success: false, error: i18n.t('onboarding.invalid') };
        }
        try {
            if (!this.playerToken && this._playerSessionPromise) {
                await Promise.race([
                    this._playerSessionPromise,
                    new Promise(resolve => {
                        const t = setTimeout(resolve, 3500);
                        if (t && typeof t.unref === 'function') t.unref();
                    })
                ]);
            }
            if (!this.playerToken) {
                let sessResp = null;
                let sessData = null;
                for (let attempt = 0; attempt < 2; attempt++) {
                    try {
                        sessResp = await fetch('/api/player/session', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ displayName: clean, includeBootstrap: true })
                        });
                        sessData = await sessResp.json().catch(() => null);
                        if (sessResp.status < 500) break;
                    } catch (netErr) {
                        sessResp = null;
                        sessData = null;
                    }
                    if (attempt === 0) {
                        await new Promise(resolve => setTimeout(resolve, 200));
                    }
                }
                if (sessResp && (sessResp.status === 409 || (sessData && sessData.error && sessData.error.code === 'USERNAME_TAKEN'))) {
                    return { success: false, code: 'USERNAME_TAKEN', error: i18n.t('onboarding.taken') };
                }
                if (sessResp && !sessResp.ok && sessResp.status >= 400 && sessResp.status < 500) {
                    return { success: false, error: i18n.t('onboarding.invalid') };
                }
                if (sessResp && sessResp.ok && sessData && sessData.success && sessData.playerId && sessData.playerToken) {
                    this.playerId = sessData.playerId;
                    this.playerToken = sessData.playerToken;
                    Storage.setPlayerIdentity({ playerId: sessData.playerId, playerToken: sessData.playerToken });
                    if (sessData.profile && sessData.profile.stats && sessData.profile.stats.modeRecords) {
                        this._applyServerModeRecords(sessData.profile.stats.modeRecords, { replace: true });
                    }
                    if (sessData.bootstrap) {
                        this._applyBootstrapData(sessData.bootstrap);
                    } else {
                        this.syncPlayerEconomy();
                    }
                }
            } else {
                const resp = await fetch('/api/player/profile', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json', ...this._getPlayerAuthHeaders() },
                    body: JSON.stringify({ displayName: clean })
                });
                const pData = await resp.json().catch(() => null);
                if (resp.status === 409 || (pData && pData.error && pData.error.code === 'USERNAME_TAKEN')) {
                    return { success: false, code: 'USERNAME_TAKEN', error: i18n.t('onboarding.taken') };
                }
                if (!resp.ok && resp.status >= 400 && resp.status < 500) {
                    return { success: false, error: i18n.t('onboarding.invalid') };
                }
            }
        } catch (e) {
            // Allow proceeding cleanly with local profile even if Edge network is temporarily unreachable
        }
        const profile = Storage.setPlayerProfile(clean);
        this.playerDisplayName = profile.displayName;
        Storage.markOnboardingCompleted();
        this.state = SessionState.MENU;
        this.fetchLeaderboard(this.activeLeaderboardTab, this.activeLeaderboardDifficulty);
        return { success: true };
    }

    async refreshLeaderboardManual() {
        if (this.leaderboardLoading) return;
        await this.flushPendingRuns();
        await this.fetchLeaderboard(this.activeLeaderboardTab, this.activeLeaderboardDifficulty, true);
    }

    scrollPortraitBy(deltaY, viewportH = 720) {
        if (this.state === SessionState.SHOP) {
            const maxShop = Math.max(0, (this.shopContentHeight || 900) - viewportH);
            this.shopScrollY = Math.max(0, Math.min(maxShop, this.shopScrollY + deltaY));
            return;
        }
        const maxScroll = Math.max(0, (this.menuContentHeight || 960) - viewportH);
        this.menuScrollY = Math.max(0, Math.min(maxScroll, this.menuScrollY + deltaY));
    }

    resetPointerDrag() {
        this._dragStartY = null;
        this._didDragScroll = false;
    }

    async fetchLeaderboard(type = this.activeLeaderboardTab, difficulty = this.activeLeaderboardDifficulty, manualRefresh = false) {
        this.activeLeaderboardTab = type;
        this.activeLeaderboardDifficulty = difficulty;
        const diffKey = difficulty || this.difficulty || 'pilot';
        const dedupeKey = `lb:${type}:${diffKey}:${manualRefresh ? '1' : '0'}`;
        return this._runDeduplicated(dedupeKey, async () => {
            const seq = ++this._leaderboardReqSeq;
            this.leaderboardLoading = true;
            this.leaderboardError = false;
            this.manualRefreshError = false;
            try {
                const challengeId = this.dailyChallenge ? this.dailyChallenge.id : 'daily';
                const diffParam = encodeURIComponent(diffKey);
                const refreshParam = manualRefresh ? '&refresh=1' : '';
                const endpoint = type === 'daily'
                    ? `/api/daily-challenge/leaderboard?difficulty=${diffParam}&challengeId=${encodeURIComponent(challengeId)}${refreshParam}`
                    : `/api/leaderboard?type=${encodeURIComponent(type)}&difficulty=${diffParam}&challengeId=${encodeURIComponent(challengeId)}${refreshParam}`;
                const { cancelled, resp } = await this._fetchWithRetry(
                    endpoint,
                    { headers: this._getPlayerAuthHeaders() },
                    { maxRetries: manualRefresh ? 1 : 2, isCancelled: () => seq !== this._leaderboardReqSeq }
                );
                if (cancelled || seq !== this._leaderboardReqSeq) return;
                if (resp && resp.ok) {
                    const data = await resp.json().catch(() => null);
                    if (seq !== this._leaderboardReqSeq) return;
                    const rows = data && (Array.isArray(data.leaderboard) ? data.leaderboard : (Array.isArray(data.results) ? data.results : null));
                    if (data && data.success && rows) {
                        this.edgeLeaderboard = rows;
                        this.leaderboardSource = data.source || 'cloudflare_d1';
                        this.playerRank = data.playerRank || data.playerResult || null;
                        if (type === 'daily' && data.playerResult) {
                            this.playerChallengeResult = data.playerResult;
                        }
                        this.leaderboardError = false;
                    } else {
                        if (!manualRefresh) this.edgeLeaderboard = [];
                        this.leaderboardError = true;
                        this.manualRefreshError = manualRefresh;
                    }
                } else {
                    if (!manualRefresh) this.edgeLeaderboard = [];
                    this.leaderboardError = true;
                    this.manualRefreshError = manualRefresh;
                }
            } catch (e) {
                if (seq !== this._leaderboardReqSeq) return;
                if (!manualRefresh) this.edgeLeaderboard = [];
                this.leaderboardError = true;
                this.manualRefreshError = manualRefresh;
            } finally {
                if (seq === this._leaderboardReqSeq) {
                    this.leaderboardLoading = false;
                }
            }
        });
    }
    
    async startRun(options = {}) {
        const skipIntro = Boolean(options && options.skipIntro);
        const mode = (options && options.mode === 'daily') ? 'daily' : 'standard';
        const reqSeq = ++this._runRequestSeq;
        this._runSessionLocked = false;
        this._runStartSettled = false;
        this._handoffWaitStartMs = 0;
        this._introCompletedAwaitingRunStart = false;
        this.runStartError = null;
        this._lastRunStartErrorCode = null;
        this.lastDeathCause = null;
        this.replayRecorder.reset();
        this.state = skipIntro ? SessionState.PLAYING : SessionState.INTRO;
        this.distancePx = 0;
        this.distanceMeters = 0;
        this.coinsCollected = 0;
        this.sessionDuration = 0;
        this.coinCombo = 0;
        this.coinComboTimer = 0;
        this.isNewRecord = false;
        this.activeRunMode = mode;
        this.bestDistance = this.getModeBestDistance(mode, this.difficulty);
        this.validationBadge = null;
        this.activeRunToken = null;
        this.activeRunId = null;
        
        this.player.reset();
        this.particleSystem.clear();
        
        const localDaily = this._computeLocalDailyChallengeMeta();
        const dailySeed = (this.dailyChallenge && this.dailyChallenge.seed) ? this.dailyChallenge.seed : localDaily.seed;
        const prevSeed = this.activeRunSeed;
        const initialSeed = mode === 'daily'
            ? dailySeed
            : this._generateCryptoSeedUint32([prevSeed, dailySeed]);
        this.activeRunSeed = initialSeed;
        this.activeChallengeId = mode === 'daily'
            ? ((this.dailyChallenge && this.dailyChallenge.id) ? this.dailyChallenge.id : localDaily.id)
            : `std-${localDaily.date}`;
        this.activeRulesetVersion = RULESET_VERSION;
        this.spawnDirector.reset(initialSeed, this.difficulty);
        this.projectileManager.reset(initialSeed);
        this.scientistManager.reset(initialSeed);
        this.powerUpManager.reset(initialSeed, this.difficulty);
        this.vehicleManager.reset(initialSeed, this.difficulty);
        this._prevThrusting = false;
        this._simTick = 0;
        if (skipIntro) {
            this.introSequence.abort();
        } else {
            this.introSequence.start(this.diffConfig.startVelocity, initialSeed);
        }
        
        this.entities.zappers = [];
        this.entities.missiles = [];
        this.entities.lasers = [];
        this.entities.coins = [];
        this.entities.powerUpPickups = [];
        this.entities.vehiclePickups = [];
        this.entities.scientists = this.scientistManager.scientists;
        
        if (this.audioManager) {
            if (this.audioManager.stopAllGameplayLoops) this.audioManager.stopAllGameplayLoops();
            if (this.audioManager.unlock) this.audioManager.unlock();
            if (this.audioManager.preloadGameplayAudio) this.audioManager.preloadGameplayAudio();
            if (this.audioManager.setMusicState) {
                this.audioManager.setMusicState(skipIntro ? 'gameplay' : 'silent');
            }
            if (this.audioManager.playUiWhoosh) this.audioManager.playUiWhoosh();
        }
        
        // Request signed run session from Edge (awaited cleanly before HANDOFF locks simTick=0 when slow)
        const inBrowserEnv = typeof window !== 'undefined' && typeof document !== 'undefined';
        const boundedTimeoutEnabled = Boolean(this._forceAwaitStartInTest || inBrowserEnv);
        const startPromise = (async () => {
            try {
                if (!this.playerToken && boundedTimeoutEnabled) {
                    await this._ensureAuthenticatedPlayerSession();
                    if (reqSeq !== this._runRequestSeq) return;
                }

                const fetchRunStart = async () => {
                    const controller = (boundedTimeoutEnabled && typeof AbortController !== 'undefined')
                        ? new AbortController()
                        : null;
                    const timer = controller
                        ? setTimeout(() => controller.abort(), 8000)
                        : null;
                    if (timer && typeof timer.unref === 'function') timer.unref();
                    try {
                        return await fetch('/api/run/start', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', ...this._getPlayerAuthHeaders() },
                            body: JSON.stringify({
                                challengeId: this.activeChallengeId,
                                difficulty: this.difficulty,
                                mode
                            }),
                            signal: controller ? controller.signal : undefined
                        });
                    } finally {
                        if (timer) clearTimeout(timer);
                    }
                };

                let resp = null;
                let data = null;
                let lastErrCode = 'EDGE_UNAVAILABLE';
                for (let attempt = 0; attempt < 2; attempt++) {
                    if (reqSeq !== this._runRequestSeq) return;
                    try {
                        resp = await fetchRunStart();
                    } catch (err) {
                        resp = null;
                        lastErrCode = (err && err.name === 'AbortError') ? 'START_TIMEOUT' : 'NETWORK_ERROR';
                    }
                    if (reqSeq !== this._runRequestSeq) return;

                    if (resp && resp.status === 401 && attempt === 0) {
                        // Self-heal missing/expired/revoked playerToken once before starting gameplay
                        lastErrCode = 'AUTH_EXPIRED';
                        Storage.clearPlayerIdentity();
                        this.playerId = null;
                        this.playerToken = null;
                        await this.initPlayerSession(true);
                        if (this.playerToken) continue;
                        break;
                    }
                    if (resp && resp.ok) {
                        data = await resp.json().catch(() => null);
                        if (data && data.success && data.run) break;
                        lastErrCode = 'INVALID_START_RESPONSE';
                    } else if (resp) {
                        const errJson = await resp.json().catch(() => null);
                        lastErrCode = (errJson && errJson.error && errJson.error.code) || `HTTP_${resp.status}`;
                    }
                    if ((!resp || resp.status >= 500) && attempt === 0 && boundedTimeoutEnabled) {
                        await new Promise(resolve => setTimeout(resolve, 250));
                        continue;
                    }
                    break;
                }

                if (reqSeq !== this._runRequestSeq) {
                    return;
                }

                if (resp && resp.ok && data && data.success && data.run) {
                    const serverSeed = (data.run.seed !== undefined && data.run.seed !== null)
                        ? data.run.seed
                        : (data.challenge ? data.challenge.seed : initialSeed);

                    // If gameplay already locked after intro, attach token iff seed matches!
                    if (this._runSessionLocked) {
                        if (serverSeed === this.activeRunSeed) {
                            this.activeRunToken = data.run.token;
                            this.activeRunId = data.run.runId;
                            this.activeChallengeId = data.challenge ? data.challenge.challengeId : this.activeChallengeId;
                            this.activeRulesetVersion = data.run.rulesetVersion || RULESET_VERSION;
                            this.isPracticeMode = false;
                        }
                        return;
                    }

                    this.activeRunToken = data.run.token;
                    this.activeRunId = data.run.runId;
                    this.activeRunSeed = serverSeed;
                    this.activeChallengeId = data.challenge ? data.challenge.challengeId : this.activeChallengeId;
                    this.activeRulesetVersion = data.run.rulesetVersion || RULESET_VERSION;
                    this.isPracticeMode = false;
                    this._lastRunStartErrorCode = null;

                    this.spawnDirector.reset(this.activeRunSeed, this.difficulty);
                    this.powerUpManager.reset(this.activeRunSeed, this.difficulty);
                    this.vehicleManager.reset(this.activeRunSeed, this.difficulty);
                    if (!this.introSequence.isActive() || !this.introSequence.wallBreached) {
                        this.projectileManager.reset(this.activeRunSeed);
                        this.scientistManager.reset(this.activeRunSeed);
                        this.entities.scientists = this.scientistManager.scientists;
                    }
                    return;
                }

                // Run session could not be established on server
                this.activeRunToken = null;
                this.activeRunId = null;
                this._lastRunStartErrorCode = lastErrCode;
                if (!boundedTimeoutEnabled && !this._runSessionLocked) {
                    this.isPracticeMode = true;
                    this.spawnDirector.reset(initialSeed, this.difficulty);
                    this.powerUpManager.reset(initialSeed, this.difficulty);
                    this.vehicleManager.reset(initialSeed, this.difficulty);
                }
            } catch (e) {
                if (reqSeq === this._runRequestSeq) {
                    this.activeRunToken = null;
                    this.activeRunId = null;
                    this._lastRunStartErrorCode = 'START_EXCEPTION';
                }
            } finally {
                if (reqSeq === this._runRequestSeq) {
                    this._runStartSettled = true;
                }
            }
        })();
        this._pendingStartPromise = startPromise;
        return startPromise;
    }
    
    calculateScrollSpeed() {
        const { startVelocity, endVelocity, speedMaxDistance, speedExponent } = this.diffConfig;
        if (this.distanceMeters <= 0) return startVelocity;
        if (this.distanceMeters >= speedMaxDistance) return endVelocity;
        const progress = Math.pow(this.distanceMeters / speedMaxDistance, speedExponent);
        return startVelocity + progress * (endVelocity - startVelocity);
    }
    
    update(dt, inputManager) {
        if (this.leaderboardLoading) {
            this.refreshSpinAngle = (this.refreshSpinAngle + dt * 6.5) % (Math.PI * 2);
        }

        if (this.state === SessionState.ONBOARDING) {
            return;
        }

        if (this.state === SessionState.SHOP) {
            if (this.promoOverlay && this.promoOverlay.isOpen()) {
                return;
            }
            if (inputManager && inputManager.consumeEscape && inputManager.consumeEscape()) {
                if (this.audioManager?.playUiBack) this.audioManager.playUiBack();
                this.closeShop();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
            }
            return;
        }

        if (this.state === SessionState.MENU) {
            if (this.runStartError && inputManager && inputManager.consumeEscape && inputManager.consumeEscape()) {
                this.runStartError = null;
                if (this.audioManager?.playUiBack) this.audioManager.playUiBack();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return;
            }
            if (inputManager && inputManager.consumeKeyboardStart && inputManager.consumeKeyboardStart()) {
                this.runStartError = null;
                this.audioManager.init();
                this.startRun({ mode: this.activeRunMode === 'daily' ? 'daily' : 'standard' });
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
            }
            return;
        }
        
        if (this.state === SessionState.GAMEOVER) {
            if (this.gameOverDelayTimer > 0) {
                this.gameOverDelayTimer -= dt;
                if (inputManager.consumeKeyboardStart) inputManager.consumeKeyboardStart();
                inputManager.consumeJustPressed();
                return;
            }
            if (inputManager.consumeKeyboardStart ? inputManager.consumeKeyboardStart() : inputManager.consumeJustPressed()) {
                this.startRun({ mode: this.activeRunMode === 'daily' ? 'daily' : 'standard' });
                if (inputManager.consumeAllPresses) inputManager.consumeAllPresses();
            } else {
                inputManager.consumeJustPressed();
            }
            return;
        }
        
        if (this.state === SessionState.SETTINGS) {
            if (this.settingsResetNoticeTimer > 0) {
                this.settingsResetNoticeTimer = Math.max(0, this.settingsResetNoticeTimer - dt);
            }
            if (inputManager && !inputManager.pointerDown) {
                this.activeSettingsSlider = null;
            }
            if (inputManager && inputManager.consumeEscape && inputManager.consumeEscape()) {
                if (this.audioManager?.playUiBack) this.audioManager.playUiBack();
                this.closeSettings();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
            } else if (inputManager && inputManager.consumePause && inputManager.consumePause()) {
                if (this.audioManager?.playUiBack) this.audioManager.playUiBack();
                this.closeSettings();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
            }
            return;
        }
        
        if (this.state === SessionState.PAUSED) {
            if (inputManager.consumePause()) {
                this.state = SessionState.PLAYING;
                if (this.audioManager) {
                    if (this.audioManager.playUiClick) this.audioManager.playUiClick();
                    if (this.audioManager.setMusicState) this.audioManager.setMusicState('gameplay');
                }
            }
            return;
        }
        
        if (this.state === SessionState.INTRO) {
            // Lock player gameplay/pause inputs while the cinematic breach sequence plays
            if (inputManager) {
                if (typeof inputManager.consumePause === 'function') inputManager.consumePause();
                if (typeof inputManager.consumeEscape === 'function') inputManager.consumeEscape();
                if (typeof inputManager.consumeAllPresses === 'function') inputManager.consumeAllPresses();
            }

            let handoffReady = this._introCompletedAwaitingRunStart;
            if (!this._introCompletedAwaitingRunStart) {
                handoffReady = this.introSequence.update(dt, {
                    player: this.player,
                    world: this.world,
                    audioManager: this.audioManager,
                    particleSystem: this.particleSystem,
                    projectileManager: this.projectileManager,
                    scientistManager: this.scientistManager
                });
                if (handoffReady) {
                    this._introCompletedAwaitingRunStart = true;
                }
            } else {
                const holdSpeed = (this.introSequence && this.introSequence.currentScrollSpeed) || this.diffConfig.startVelocity;
                this.world.update(dt, holdSpeed);
                this.player.update(dt, false, this.particleSystem, this.audioManager);
                this.scientistManager.update(dt, 0, 0, holdSpeed, this.player, false, this.entities, this.projectileManager, this.particleSystem, this.audioManager);
            }

            const introWeapon = this.player.isFiring ? this.player.getWeaponTransform(this.playerLoadout) : null;
            this.projectileManager.update(
                dt,
                this.introSequence.currentScrollSpeed,
                this.particleSystem,
                this.audioManager,
                introWeapon
            );
            this.particleSystem.update(dt);

            if (handoffReady) {
                const waitEnabled = Boolean(
                    this._forceAwaitStartInTest || (typeof window !== 'undefined' && typeof document !== 'undefined')
                );
                if (!this._runStartSettled && waitEnabled) {
                    if (!this._handoffWaitStartMs) {
                        this._handoffWaitStartMs = Date.now();
                    }
                    if ((Date.now() - this._handoffWaitStartMs) < 16500) {
                        return;
                    }
                }
                this._handoffWaitStartMs = 0;
                this._introCompletedAwaitingRunStart = false;
                if (waitEnabled && !this.activeRunToken) {
                    // Fail closed: NEVER silently enter active gameplay without an authoritative server Run Token!
                    this._runRequestSeq++;
                    this._runSessionLocked = false;
                    this._runStartSettled = true;
                    this.isPracticeMode = false;
                    this.runStartError = {
                        code: this._lastRunStartErrorCode || 'START_TIMEOUT',
                        mode: this.activeRunMode
                    };
                    if (this.introSequence) this.introSequence.abort();
                    if (this.audioManager) {
                        if (this.audioManager.stopAllGameplayLoops) this.audioManager.stopAllGameplayLoops();
                        if (this.audioManager.playUiBack) this.audioManager.playUiBack();
                        if (this.audioManager.setMusicState) this.audioManager.setMusicState('menu');
                    }
                    this.state = SessionState.MENU;
                    if (inputManager && typeof inputManager.consumeAllPresses === 'function') {
                        inputManager.consumeAllPresses();
                    }
                    return;
                }
                this.runStartError = null;
                this.sessionDuration = 0;
                this.distancePx = 0;
                this.distanceMeters = 0;
                this.replayRecorder.reset();
                this._prevThrusting = false;
                this._simTick = 0;
                this._runSessionLocked = true;
                this.entities.scientists = this.scientistManager.scientists;
                this.state = SessionState.PLAYING;
                if (inputManager && typeof inputManager.consumeAllPresses === 'function') {
                    inputManager.consumeAllPresses();
                }
            }
            return;
        }

        if (inputManager.consumePause()) {
            this.state = SessionState.PAUSED;
            if (this.audioManager) {
                if (this.audioManager.stopAllGameplayLoops) this.audioManager.stopAllGameplayLoops();
                else this.audioManager.stopThrust();
                if (this.audioManager.playUiPause) this.audioManager.playUiPause();
                if (this.audioManager.setMusicState) this.audioManager.setMusicState('paused');
            }
            if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
            return;
        }
        
        const baseScrollSpeed = this.calculateScrollSpeed();
        
        if (this.state === SessionState.PLAYING) {
            this._runSessionLocked = true;
            const isThrusting = Boolean(inputManager.isThrusting);
            const justPressed = isThrusting && !this._prevThrusting;
            this._prevThrusting = isThrusting;
            const currentTick = this._simTick++;
            this.replayRecorder.recordTick(isThrusting);

            // Authoritative deterministic Time Dilation + Vehicle speed scaling
            const worldScale = this.powerUpManager.getWorldTimeScale();
            const vehicleSpeedMul = this.vehicleManager.getSpeedMultiplier();
            const unscaledSpeed = baseScrollSpeed * vehicleSpeedMul;
            const effectiveScrollSpeed = unscaledSpeed * worldScale;
            const worldDt = dt * worldScale;
            const stepDx = effectiveScrollSpeed * dt;

            this.sessionDuration += dt;
            this.distancePx += stepDx;
            this.distanceMeters = Math.floor(this.distancePx / CONSTANTS.DISTANCE_DIVISOR);
            
            // Check best record in real-time
            if (this.distanceMeters > this.bestDistance) {
                this.isNewRecord = true;
            }
            
            // Update World and Spawns (using exact worldDt so Time Dilation slows hazards & world cleanly)
            this.world.update(worldDt, unscaledSpeed);
            if (this.introSequence.postHandoffActive) {
                this.introSequence.updatePostHandoff(worldDt, unscaledSpeed, this.particleSystem);
            }
            this.spawnDirector.update(worldDt, this.distancePx, this.distanceMeters, unscaledSpeed, this.entities);
            
            // Combo timer decay
            if (this.coinComboTimer > 0) {
                this.coinComboTimer -= dt;
                if (this.coinComboTimer <= 0) this.coinCombo = 0;
            }
            
            // 1. Movement & State Machines (Vehicle physics OR regular Player jetpack physics)
            const wasInsideVehicle = this.vehicleManager.isInsideVehicle();
            this.vehicleManager.stepMovement(dt, isThrusting, justPressed, currentTick, this.player, {
                projectileManager: this.projectileManager,
                scientistManager: this.scientistManager,
                entities: this.entities,
                distancePx: this.distancePx
            });
            if (!wasInsideVehicle) {
                this.player.update(dt, isThrusting, this.particleSystem, this.audioManager, this.projectileManager, this.playerLoadout);
            }

            // Active authoritative hitbox (Vehicle box when riding, 32x48 Player box otherwise)
            const activeBox = this.vehicleManager.getActiveHitbox(this.player);

            // 2. Deterministic Pickups (Rare Vehicle Crates & Concurrent Power-up Tokens)
            const lastPowerUpSpawnPx = this.powerUpManager.spawner.lastSpawnDistancePx;
            this.vehicleManager.stepPickups(dt, stepDx, this.distancePx, this.player, this.entities, {
                lastPowerUpSpawnPx
            });
            this.powerUpManager.stepTick(dt, stepDx, this.distancePx, this.entities, activeBox, {
                isPlaying: true,
                isInsideVehicle: this.vehicleManager.isInsideVehicle(),
                lastVehicleEventPx: this.vehicleManager.spawner.lastVehicleEventPx,
                distanceMeters: this.distanceMeters
            });

            // Re-resolve active boxes in case a vehicle was just boarded this tick
            const postPickupBox = this.vehicleManager.getActiveHitbox(this.player);
            const coinPickupBox = this.vehicleManager.getCoinPickupBox(this.player);

            // Update pooled projectiles (jetpack or vehicle weapons)
            const activeWeapon = (!this.vehicleManager.isInsideVehicle() && isThrusting)
                ? this.player.getWeaponTransform(this.playerLoadout)
                : null;
            this.projectileManager.update(dt, effectiveScrollSpeed, this.particleSystem, this.audioManager, activeWeapon);
            
            // Single-tick hazard damage deduplication (Energy Shield & Vehicle armor never double-consume)
            let hitHandledThisTick = false;
            const resolveHazardImpact = (cause, hazardObj = null) => {
                if (this.state !== SessionState.PLAYING || hitHandledThisTick) return;
                hitHandledThisTick = true;
                if (hazardObj && cause === 'missile') {
                    hazardObj.active = false;
                }
                if (this.vehicleManager.isInsideVehicle()) {
                    this.vehicleManager.handleVehicleHit(this.player, this.entities, this.distancePx);
                    return;
                }
                if (this.vehicleManager.isInvulnerable()) {
                    return;
                }
                if (this.powerUpManager.tryAbsorbFatalHit(postPickupBox)) {
                    return;
                }
                this.onPlayerDeath(effectiveScrollSpeed, cause);
                if (cause === 'missile') {
                    this.audioManager.playExplosion();
                    if (hazardObj) this.particleSystem.spawnExplosion(hazardObj.x, hazardObj.y);
                } else {
                    this.audioManager.playZapperBuzz();
                }
            };

            // 3. Zappers (move all first, then check collisions)
            for (let i = 0; i < this.entities.zappers.length; i++) {
                const z = this.entities.zappers[i];
                z.x -= stepDx;
                z.update(worldDt);
            }
            for (let i = 0; i < this.entities.zappers.length; i++) {
                const z = this.entities.zappers[i];
                if (z.checkCollision(postPickupBox)) {
                    resolveHazardImpact('zapper', z);
                    break;
                }
            }
            
            // 4. Missiles (check S.A.M. raised-arm deflection FIRST before body damage!)
            for (let i = 0; i < this.entities.missiles.length; i++) {
                const m = this.entities.missiles[i];
                m.update(worldDt, postPickupBox.y, unscaledSpeed, this.particleSystem, this.audioManager);
                if (this.vehicleManager.tryDeflectMissile(m)) {
                    continue;
                }
                if (m.checkCollision(postPickupBox)) {
                    resolveHazardImpact('missile', m);
                    if (this.state !== SessionState.PLAYING) break;
                }
            }
            
            // 5. Lasers
            for (let i = 0; i < this.entities.lasers.length; i++) {
                const l = this.entities.lasers[i];
                l.update(worldDt, this.audioManager);
                if (l.checkCollision(postPickupBox)) {
                    resolveHazardImpact('laser', l);
                    if (this.state !== SessionState.PLAYING) break;
                }
            }
            
            // 6. Coins (scroll, apply Coin Magnet attraction, apply Coin Rush multiplier & generous vehicle pickup box)
            for (let i = 0; i < this.entities.coins.length; i++) {
                const c = this.entities.coins[i];
                c.x -= stepDx;
                c.update(worldDt);
            }
            this.powerUpManager.applyCoinEffects(this.entities.coins, coinPickupBox, dt);
            const coinMult = this.powerUpManager.getCoinMultiplier();
            for (let i = 0; i < this.entities.coins.length; i++) {
                const c = this.entities.coins[i];
                if (c.checkCollision(coinPickupBox)) {
                    c.active = false;
                    const val = (c.value || 1) * coinMult;
                    this.coinsCollected += val;
                    this.coinCombo++;
                    this.coinComboTimer = 0.6;
                    if (this.vehicleManager.isInsideVehicle()) {
                        this.vehicleManager.onCoinEaten();
                    }
                    this.audioManager.playCoin(this.coinCombo);
                    const isCyan = (c.type === 'VOLT_CELL' || c.type === 'EDGE_CREST');
                    if (this.particleSystem && typeof this.particleSystem.spawnCoinPickup === 'function') {
                        this.particleSystem.spawnCoinPickup(c.x, c.y, isCyan);
                    } else if (this.particleSystem && typeof this.particleSystem.spawn === 'function') {
                        const pColor = isCyan ? '#00e5ff' : '#ffd700';
                        this.particleSystem.spawn(c.x, c.y, -30, -50, 0.2, 3, pColor);
                    }
                }
            }
            
            // Scientists (Floor-locked AI + panic + weapon collision)
            this.scientistManager.update(
                worldDt,
                this.distancePx,
                this.distanceMeters,
                effectiveScrollSpeed,
                this.player,
                inputManager.isThrusting,
                this.entities,
                this.projectileManager,
                this.particleSystem,
                this.audioManager
            );
            this.entities.scientists = this.scientistManager.scientists;
            
            // Filter inactive entities
            this.entities.zappers = this.entities.zappers.filter(z => z.x > -120);
            this.entities.missiles = this.entities.missiles.filter(m => m.active);
            this.entities.lasers = this.entities.lasers.filter(l => l.active);
            this.entities.coins = this.entities.coins.filter(c => c.active && c.x > -40);
        } else if (this.state === SessionState.DEAD) {
            // Post-mortem slide
            this.world.update(dt, this.player.vxDeath);
            this.projectileManager.update(dt, this.player.vxDeath, this.particleSystem, this.audioManager);
            this.scientistManager.update(dt, this.distancePx, this.distanceMeters, this.player.vxDeath, this.player, false, this.entities, this.projectileManager, this.particleSystem, this.audioManager);
            this.entities.scientists = this.scientistManager.scientists;
            this.player.update(dt, false, this.particleSystem, this.audioManager);
            
            if (this.player.state === PlayerState.FINAL_REST) {
                this.state = SessionState.GAMEOVER;
                this.gameOverDelayTimer = 0.5; // Grace period to eliminate accidental restart
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                const achievedNewBest = Storage.setBestDistance(this.distanceMeters, {
                    mode: this.activeRunMode,
                    difficulty: this.difficulty
                });
                this.modeRecords = Storage.getModeRecords();
                if (achievedNewBest) {
                    this.isNewRecord = true;
                }
                this._syncBestDistanceForActiveMode();
                if (achievedNewBest && this.audioManager && this.audioManager.playNewRecord) {
                    this.audioManager.playNewRecord();
                }
                // Authoritative wallet policy (v2.0.1): NEVER optimistically mutate spendable coins
                // before D1 commits the verified run; wallet balance syncs strictly from server responses.
                this.verifyRunOnEdge();
            }
        }
        
        this.particleSystem.update(dt);
    }
    
    returnToMenu() {
        this._runRequestSeq++;
        this._runSessionLocked = false;
        this.lastDeathCause = null;
        this.replayRecorder.reset();
        this.state = SessionState.MENU;
        this.activeRunToken = null;
        this.activeRunId = null;
        this.distancePx = 0;
        this.distanceMeters = 0;
        this.coinsCollected = 0;
        this.sessionDuration = 0;
        this.isNewRecord = false;
        this.validationBadge = null;
        this.player.reset();
        this.particleSystem.clear();
        this.projectileManager.reset();
        this.scientistManager.reset();
        this.powerUpManager.reset();
        this.vehicleManager.reset();
        this._prevThrusting = false;
        this._simTick = 0;
        if (this.introSequence) this.introSequence.abort();
        this.entities.zappers = [];
        this.entities.missiles = [];
        this.entities.lasers = [];
        this.entities.coins = [];
        this.entities.powerUpPickups = [];
        this.entities.vehiclePickups = [];
        this.entities.scientists = this.scientistManager.scientists;
        if (this.audioManager) {
            if (this.audioManager.stopAllGameplayLoops) this.audioManager.stopAllGameplayLoops();
            else this.audioManager.stopThrust();
            if (this.audioManager.setMusicState) this.audioManager.setMusicState('menu');
        }
        this.playerDisplayName = Storage.getPlayerName();
        this.flushPendingRuns();
        this.fetchDailyChallenge();
        this.fetchLeaderboard(this.activeLeaderboardTab, this.difficulty);
    }
    
    openSettings(fromState = this.state) {
        if (fromState === SessionState.INTRO) {
            if (this.introSequence) this.introSequence.abort();
            if (this.audioManager && this.audioManager.stopAllGameplayLoops) {
                this.audioManager.stopAllGameplayLoops();
            }
            this.settingsReturnState = SessionState.MENU;
        } else if (fromState === SessionState.PLAYING) {
            if (this.audioManager) {
                if (this.audioManager.stopAllGameplayLoops) this.audioManager.stopAllGameplayLoops();
                else this.audioManager.stopThrust();
                if (this.audioManager.setMusicState) this.audioManager.setMusicState('paused');
            }
            this.settingsReturnState = SessionState.PAUSED;
        } else if (fromState === SessionState.PAUSED) {
            this.settingsReturnState = SessionState.PAUSED;
        } else {
            this.settingsReturnState = SessionState.MENU;
        }
        this.activeSettingsSlider = null;
        this.settingsResetNoticeTimer = 0;
        this.state = SessionState.SETTINGS;
    }

    closeSettings() {
        this.activeSettingsSlider = null;
        this.state = this.settingsReturnState === SessionState.PAUSED ? SessionState.PAUSED : SessionState.MENU;
    }

    _applySliderValue(key, val) {
        if (!this.audioManager) return;
        if (key === 'master' && this.audioManager.setMasterVolume) {
            this.audioManager.setMasterVolume(val);
        } else if (key === 'music' && this.audioManager.setMusicVolume) {
            this.audioManager.setMusicVolume(val);
        } else if (key === 'sfx' && this.audioManager.setSfxVolume) {
            this.audioManager.setSfxVolume(val);
        }
    }

    handlePointerDrag(virtX, virtY, isPortrait = false, viewportH = 720) {
        if ((this.state === SessionState.MENU || this.state === SessionState.SHOP) && isPortrait) {
            if (this._dragStartY === null) {
                this._dragStartY = virtY;
                this._dragStartScrollY = this.state === SessionState.SHOP ? this.shopScrollY : this.menuScrollY;
                this._didDragScroll = false;
            } else {
                const delta = this._dragStartY - virtY;
                if (Math.abs(delta) > 8) {
                    this._didDragScroll = true;
                }
                if (this.state === SessionState.SHOP) {
                    const maxShop = Math.max(0, (this.shopContentHeight || 900) - viewportH);
                    this.shopScrollY = Math.max(0, Math.min(maxShop, this._dragStartScrollY + delta));
                } else {
                    const maxScroll = Math.max(0, (this.menuContentHeight || 960) - viewportH);
                    this.menuScrollY = Math.max(0, Math.min(maxScroll, this._dragStartScrollY + delta));
                }
            }
            return true;
        }
        if (this.state !== SessionState.SETTINGS || !this.activeSettingsSlider) return false;
        const isRtl = i18n.isRtl();
        const layout = Screens.getSettingsLayout(isRtl, isPortrait);
        const slider = layout.sliders.find(s => s.key === this.activeSettingsSlider);
        if (!slider) return false;
        const val = Screens.computeSliderValueFromX(slider, virtX, isRtl);
        this._applySliderValue(slider.key, val);
        return true;
    }

    handleClick(virtX, virtY, inputManager, isPortrait = false) {
        const isRtl = i18n.isRtl();
        if (this.state === SessionState.ONBOARDING) {
            return true;
        }
        if (this._didDragScroll) {
            this._didDragScroll = false;
            if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
            return true;
        }

        if (this.state === SessionState.SETTINGS) {
            const layout = Screens.getSettingsLayout(isRtl, isPortrait);

            if (Screens.hitTest(layout.backHeaderBtn, virtX, virtY) || Screens.hitTest(layout.backFooterBtn, virtX, virtY)) {
                if (this.audioManager?.playUiBack) this.audioManager.playUiBack();
                this.closeSettings();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }

            if (Screens.hitTest(layout.muteBtn, virtX, virtY)) {
                if (this.audioManager?.unlock) this.audioManager.unlock();
                const muted = this.audioManager?.toggleMute ? this.audioManager.toggleMute() : false;
                if (!muted) {
                    if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                    if (this.audioManager?.setMusicState) {
                        this.audioManager.setMusicState(this.settingsReturnState === SessionState.PAUSED ? 'paused' : 'menu');
                    }
                }
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }

            for (let i = 0; i < layout.sliders.length; i++) {
                const sl = layout.sliders[i];
                if (Screens.hitTest(sl.hit, virtX, virtY)) {
                    if (this.audioManager?.unlock) this.audioManager.unlock();
                    this.activeSettingsSlider = sl.key;
                    const val = Screens.computeSliderValueFromX(sl, virtX, isRtl);
                    this._applySliderValue(sl.key, val);
                    return true;
                }
            }

            if (Screens.hitTest(layout.previewBtn, virtX, virtY)) {
                if (this.audioManager?.playPreviewSound) this.audioManager.playPreviewSound();
                else if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }

            if (Screens.hitTest(layout.enBtn, virtX, virtY)) {
                if (i18n.getLanguage() !== 'en') {
                    i18n.setLanguage('en');
                }
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }

            if (Screens.hitTest(layout.faBtn, virtX, virtY)) {
                if (i18n.getLanguage() !== 'fa') {
                    i18n.setLanguage('fa');
                }
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }

            if (Screens.hitTest(layout.resetBtn, virtX, virtY)) {
                if (this.audioManager?.resetAudioSettings) this.audioManager.resetAudioSettings();
                i18n.setLanguage('fa');
                this.settingsResetNoticeTimer = 2.2;
                if (this.audioManager?.setMusicState) {
                    this.audioManager.setMusicState(this.settingsReturnState === SessionState.PAUSED ? 'paused' : 'menu');
                }
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }

            if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
            return true;
        }

        if (this.state === SessionState.SHOP) {
            if (this.promoOverlay && this.promoOverlay.isOpen()) {
                return true;
            }
            const hitY = isPortrait ? (virtY + (this.shopScrollY || 0)) : virtY;
            const ownedSet = new Set(this.ownedItemIds || []);
            const filtered = ShopScreen.getFilteredItems(this.shopCategory || 'featured', ownedSet, this.shopCatalog);
            const layout = ShopScreen.getLayout(isRtl, isPortrait, filtered.length, this.shopPage || 0);

            // Back button
            if (Screens.hitTest(layout.backBtn, virtX, hitY)) {
                if (this.audioManager?.playUiBack) this.audioManager.playUiBack();
                this.closeShop();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            // Promo Code Redeem button
            if (layout.promoBtn && Screens.hitTest(layout.promoBtn, virtX, hitY)) {
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                this.openPromoOverlay();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            // Reset Defaults button
            if (Screens.hitTest(layout.resetBtn, virtX, hitY)) {
                this.resetLoadoutToDefault();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            // Category tabs
            for (const tab of layout.categoryTabs) {
                if (Screens.hitTest(tab, virtX, hitY)) {
                    this.shopCategory = tab.id;
                    this.shopPage = 0;
                    this.shopConfirmItemId = null;
                    this.shopStatusMessage = null;
                    const nextList = ShopScreen.getFilteredItems(tab.id, ownedSet, this.shopCatalog);
                    if (nextList.length > 0) this.shopSelectedItemId = nextList[0].itemId;
                    if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                    if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                    return true;
                }
            }
            // Quick loadout slot chips
            for (const chip of layout.slotChips || []) {
                if (Screens.hitTest(chip, virtX, hitY)) {
                    this.shopCategory = chip.slot;
                    this.shopPage = 0;
                    this.shopConfirmItemId = null;
                    this.shopStatusMessage = null;
                    this.shopSelectedItemId = (this.playerLoadout && this.playerLoadout[chip.slot]) || this.shopSelectedItemId;
                    if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                    if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                    return true;
                }
            }
            // Pagination
            if (layout.prevPageBtn && layout.page > 0 && Screens.hitTest(layout.prevPageBtn, virtX, hitY)) {
                this.shopPage = Math.max(0, (this.shopPage || 0) - 1);
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            if (layout.nextPageBtn && layout.page < layout.totalPages - 1 && Screens.hitTest(layout.nextPageBtn, virtX, hitY)) {
                this.shopPage = Math.min(layout.totalPages - 1, (this.shopPage || 0) + 1);
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            // Item cards
            for (const card of layout.cards) {
                if (Screens.hitTest(card, virtX, hitY)) {
                    const picked = filtered[card.index];
                    if (picked) {
                        this.shopSelectedItemId = picked.itemId;
                        this.shopConfirmItemId = null;
                        this.shopStatusMessage = null;
                        if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                    }
                    if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                    return true;
                }
            }
            // Action buttons (Buy -> Confirm/Cancel, or Equip; Vehicles tab is showcase-only)
            const sel = ShopScreen.getItemOrVehicle(this.shopSelectedItemId) || filtered[0];
            if (sel && !sel.isVehicleShowcase && !this.shopBusy) {
                const isOwned = sel.isDefault || ownedSet.has(sel.itemId);
                const isEquipped = this.playerLoadout && this.playerLoadout[sel.category] === sel.itemId;
                const confirming = this.shopConfirmItemId === sel.itemId;

                if (confirming) {
                    if (Screens.hitTest(layout.confirmYesBtn, virtX, hitY)) {
                        this.purchaseShopItem(sel.itemId);
                        if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                        return true;
                    }
                    if (Screens.hitTest(layout.confirmNoBtn, virtX, hitY)) {
                        this.shopConfirmItemId = null;
                        if (this.audioManager?.playUiBack) this.audioManager.playUiBack();
                        if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                        return true;
                    }
                } else if (Screens.hitTest(layout.actionBtn, virtX, hitY)) {
                    if (isEquipped) {
                        // Already equipped
                    } else if (isOwned) {
                        this.equipCosmetic(sel.itemId);
                    } else if (sel.available === false) {
                        this.shopStatusMessage = i18n.t('shop.errUnavailable');
                        this.shopStatusError = true;
                        if (this.audioManager?.playUiBack) this.audioManager.playUiBack();
                    } else if ((this.walletBalance || 0) >= sel.price) {
                        this.shopConfirmItemId = sel.itemId;
                        this.shopStatusMessage = null;
                        if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                    } else {
                        this.shopStatusMessage = i18n.t('shop.errInsufficient');
                        this.shopStatusError = true;
                        if (this.audioManager?.playUiBack) this.audioManager.playUiBack();
                    }
                    if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                    return true;
                }
            }
            if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
            return true;
        }

        if (this.state === SessionState.MENU) {
            if (this.runStartError) {
                const errLayout = Screens.getRunStartErrorLayout(isPortrait);
                if (Screens.hitTest(errLayout.retryBtn, virtX, virtY)) {
                    this.runStartError = null;
                    if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                    this.startRun({ mode: this.activeRunMode === 'daily' ? 'daily' : 'standard' });
                    if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                    return true;
                }
                if (Screens.hitTest(errLayout.closeBtn, virtX, virtY)) {
                    this.runStartError = null;
                    if (this.audioManager?.playUiBack) this.audioManager.playUiBack();
                    if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                    return true;
                }
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            const layout = Screens.getMainMenuLayout(isRtl, isPortrait);
            const hitY = isPortrait ? (virtY + this.menuScrollY) : virtY;
            virtY = hitY;

            // 0a. Shop button in Header (Desktop) / Action Bar (Portrait)
            if (layout.shopBtn && Screens.hitTest(layout.shopBtn, virtX, virtY)) {
                if (this.audioManager?.init) this.audioManager.init();
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                this.openShop();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }

            // 0. Settings button in Header
            if (Screens.hitTest(layout.settingsBtn, virtX, virtY)) {
                if (this.audioManager?.init) this.audioManager.init();
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                this.openSettings(SessionState.MENU);
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }

            // 1. Header Pilot Handle Edit button
            if (Screens.hitTest(layout.profileBox, virtX, virtY)) {
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                try {
                    const prevName = this.playerDisplayName;
                    const entered = window.prompt(i18n.t('header.promptCallSign'), prevName);
                    if (entered !== null && entered.trim().length > 0) {
                        const cleanCandidate = entered.trim().replace(/\s+/g, ' ');
                        (async () => {
                            if (!this.playerToken && this._playerSessionPromise) {
                                await Promise.race([this._playerSessionPromise, new Promise(r => setTimeout(r, 2500))]);
                            }
                            if (this.playerToken) {
                                const resp = await fetch('/api/player/profile', {
                                    method: 'PATCH',
                                    headers: { 'Content-Type': 'application/json', ...this._getPlayerAuthHeaders() },
                                    body: JSON.stringify({ displayName: cleanCandidate })
                                });
                                if (resp.status === 409) {
                                    if (typeof window !== 'undefined' && typeof window.alert === 'function') {
                                        window.alert(i18n.t('onboarding.taken'));
                                    }
                                    return;
                                }
                                if (!resp.ok) {
                                    if (typeof window !== 'undefined' && typeof window.alert === 'function') {
                                        window.alert(i18n.t('onboarding.invalid'));
                                    }
                                    return;
                                }
                                const profile = Storage.setPlayerProfile(cleanCandidate);
                                this.playerDisplayName = profile.displayName;
                                this.fetchLeaderboard(this.activeLeaderboardTab, this.activeLeaderboardDifficulty);
                            } else {
                                const profile = Storage.setPlayerProfile(cleanCandidate);
                                this.playerDisplayName = profile.displayName;
                            }
                        })().catch(() => {});
                    }
                } catch (e) {}
                return true;
            }
            
            // 2. Difficulty Mode Cards
            for (let i = 0; i < layout.diffCards.length; i++) {
                const dc = layout.diffCards[i];
                if (Screens.hitTest(dc, virtX, virtY)) {
                    this.setDifficulty(dc.id);
                    if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                    if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                    return true;
                }
            }
            
            // 3. Leaderboard Tabs, Difficulty Filter & Error Retry
            if (Screens.hitTest(layout.tabGlobal, virtX, virtY)) {
                this.fetchLeaderboard('global', this.activeLeaderboardDifficulty);
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            if (Screens.hitTest(layout.tabDaily, virtX, virtY)) {
                this.fetchLeaderboard('daily', this.activeLeaderboardDifficulty);
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            if (layout.tabWeekly && Screens.hitTest(layout.tabWeekly, virtX, virtY)) {
                this.fetchLeaderboard('weekly', this.activeLeaderboardDifficulty);
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            if (layout.lbRefreshBtn && Screens.hitTest(layout.lbRefreshBtn, virtX, virtY)) {
                this.refreshLeaderboardManual();
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            if (this.leaderboardError && layout.lbRetryBtn && Screens.hitTest(layout.lbRetryBtn, virtX, virtY)) {
                this.fetchLeaderboard(this.activeLeaderboardTab, this.activeLeaderboardDifficulty);
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            if (Screens.hitTest(layout.modeFilterPill, virtX, virtY)) {
                const diffCycle = { cadet: 'pilot', pilot: 'ace', ace: 'cadet' };
                const nextDiff = diffCycle[this.activeLeaderboardDifficulty || 'pilot'] || 'pilot';
                this.activeLeaderboardDifficulty = nextDiff;
                this.fetchLeaderboard(this.activeLeaderboardTab, nextDiff);
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            
            // 4. Primary Launch Mission button (Normal Mode by default, or Daily Challenge if selected)
            if (Screens.hitTest(layout.playBtn, virtX, virtY)) {
                this.audioManager.init();
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                this.startRun({ mode: this.activeRunMode === 'daily' ? 'daily' : 'standard' });
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }

            // 4b. Daily Challenge Card toggles Daily Challenge mode selection, or retries on error when unavailable
            if (layout.missionCard && Screens.hitTest(layout.missionCard, virtX, virtY)) {
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (this.dailyChallengeError && !this.dailyChallenge) {
                    this.fetchDailyChallenge();
                } else {
                    this.setRunMode(this.activeRunMode === 'daily' ? 'standard' : 'daily');
                }
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            
            // Any other click or touch on empty background, cards, header, or footer does NOT start gameplay
            if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
            return true;
        }
        
        if (this.state === SessionState.INTRO) {
            if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
            return true;
        }

        if (this.state === SessionState.PLAYING) {
            // Check HUD Pause button (viewW - 84 to viewW - 50, Y: 14 to 42)
            const hudW = isPortrait ? 600 : CONSTANTS.VIEW_WIDTH;
            if (virtX >= hudW - 84 && virtX <= hudW - 50 &&
                virtY >= 14 && virtY <= 42) {
                this.state = SessionState.PAUSED;
                if (this.audioManager) {
                    if (this.audioManager.stopAllGameplayLoops) this.audioManager.stopAllGameplayLoops();
                    else this.audioManager.stopThrust();
                    if (this.audioManager.playUiPause) this.audioManager.playUiPause();
                    if (this.audioManager.setMusicState) this.audioManager.setMusicState('paused');
                }
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            return false;
        }
        
        if (this.state === SessionState.PAUSED) {
            const layout = Screens.getPauseLayout(isPortrait ? 600 : CONSTANTS.VIEW_WIDTH);
            // 1. Resume button
            if (Screens.hitTest(layout.resumeBtn, virtX, virtY)) {
                this.state = SessionState.PLAYING;
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                if (this.audioManager?.setMusicState) this.audioManager.setMusicState('gameplay');
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            // 2. Restart Run button
            if (Screens.hitTest(layout.restartBtn, virtX, virtY)) {
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                this.startRun({ mode: this.activeRunMode || 'standard' });
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            // 3. Settings button (preserves current paused run!)
            if (Screens.hitTest(layout.settingsBtn, virtX, virtY)) {
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                this.openSettings(SessionState.PAUSED);
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            // 4. Main Menu button
            if (Screens.hitTest(layout.menuBtn, virtX, virtY)) {
                if (this.audioManager?.playUiBack) this.audioManager.playUiBack();
                this.returnToMenu();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            return true;
        }
        
        if (this.state === SessionState.GAMEOVER) {
            if (this.gameOverDelayTimer > 0) {
                return false;
            }
            const layout = Screens.getGameOverLayout(isRtl, isPortrait ? 600 : CONSTANTS.VIEW_WIDTH);
            // 1. Play Again button
            if (Screens.hitTest(layout.playAgainBtn, virtX, virtY)) {
                if (this.audioManager?.playUiClick) this.audioManager.playUiClick();
                this.startRun({ mode: this.activeRunMode || 'standard' });
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            // 2. Main Menu button
            if (Screens.hitTest(layout.menuBtn, virtX, virtY)) {
                if (this.audioManager?.playUiBack) this.audioManager.playUiBack();
                this.returnToMenu();
                if (inputManager?.consumeAllPresses) inputManager.consumeAllPresses();
                return true;
            }
            return false;
        }
        
        return false;
    }
    
    onPlayerDeath(scrollSpeed, cause = 'generic') {
        this.state = SessionState.DEAD;
        this.lastDeathCause = cause || 'generic';
        if (this.audioManager) {
            if (this.audioManager.stopAllGameplayLoops) this.audioManager.stopAllGameplayLoops();
            else this.audioManager.stopThrust();
            this.audioManager.playExplosion();
            if (this.audioManager.playPlayerHurt) this.audioManager.playPlayerHurt();
            if (this.audioManager.setMusicState) this.audioManager.setMusicState('gameover');
        }
        this.player.kill(scrollSpeed, cause);
        this.particleSystem.spawnExplosion(this.player.x + 16, this.player.y + 24, 30);
    }
    
    async _submitRunPayload(payload, { isRetry = false } = {}) {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        // Crash-safe durability: persist pending run BEFORE network I/O so page reload mid-flight never loses a run.
        if (payload && payload.runId && payload.token) {
            const queuedList = Storage.upsertPendingRun({
                runId: payload.runId,
                payload,
                lastErrorCode: isRetry ? 'RETRYING' : 'IN_FLIGHT'
            });
            this.pendingRunsCount = queuedList.length;
        }

        const timer = controller ? setTimeout(() => controller.abort(), 12000) : null;
        try {
            const resp = await fetch('/api/verify-run', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...this._getPlayerAuthHeaders() },
                body: JSON.stringify(payload),
                signal: controller ? controller.signal : undefined
            });
            if (timer) clearTimeout(timer);

            let data = null;
            if (typeof resp.text === 'function') {
                const rawText = await resp.text();
                try {
                    data = rawText ? JSON.parse(rawText) : null;
                } catch (parseErr) {
                    data = null;
                }
            } else if (typeof resp.json === 'function') {
                try {
                    data = await resp.json();
                } catch (parseErr) {
                    data = null;
                }
            }

            if (resp.ok && data && data.success && data.verified) {
                Storage.removePendingRun(payload.runId);
                this.pendingRunsCount = Storage.getPendingRuns().length;
                if (data.playerToken && data.playerId) {
                    this.playerId = data.playerId;
                    this.playerToken = data.playerToken;
                    Storage.setPlayerIdentity({ playerId: data.playerId, playerToken: data.playerToken });
                }
                return { outcome: 'VERIFIED', data };
            }

            const errCode = (data && data.error && data.error.code) ? data.error.code : null;
            if (resp.status === 409 && errCode === 'RUN_ALREADY_CONSUMED') {
                Storage.removePendingRun(payload.runId);
                this.pendingRunsCount = Storage.getPendingRuns().length;
                return { outcome: 'DUPLICATE_RUN', code: errCode };
            }
            if (resp.status === 403 && errCode === 'RUN_TOKEN_EXPIRED') {
                Storage.removePendingRun(payload.runId);
                this.pendingRunsCount = Storage.getPendingRuns().length;
                return { outcome: 'TOKEN_EXPIRED', code: errCode };
            }
            if (resp.status === 429 || errCode === 'RATE_LIMITED') {
                const list = Storage.upsertPendingRun({ runId: payload.runId, payload, lastErrorCode: 'RATE_LIMITED' });
                this.pendingRunsCount = list.length;
                return { outcome: 'RATE_LIMITED', code: 'RATE_LIMITED', queued: true };
            }
            if (resp.status >= 500 || errCode === 'PERSISTENCE_UNAVAILABLE' || !data) {
                const code = (data && data.error && data.error.errorDetailCode) || errCode || `HTTP_${resp.status}`;
                const list = Storage.upsertPendingRun({ runId: payload.runId, payload, lastErrorCode: code });
                this.pendingRunsCount = list.length;
                return { outcome: 'D1_UNAVAILABLE', code, queued: true };
            }

            // Terminal 4xx validation rejection (SCORE_MISMATCH, IMPOSSIBLE_GAMEPLAY, TIMING_VIOLATION, etc.)
            Storage.removePendingRun(payload.runId);
            this.pendingRunsCount = Storage.getPendingRuns().length;
            return { outcome: 'REJECTED', code: errCode || `HTTP_${resp.status}` };
        } catch (err) {
            if (timer) clearTimeout(timer);
            const isTimeout = err && err.name === 'AbortError';
            const code = isTimeout ? 'CLIENT_TIMEOUT' : 'EDGE_OFFLINE';
            const list = Storage.upsertPendingRun({ runId: payload.runId, payload, lastErrorCode: code });
            this.pendingRunsCount = list.length;
            return { outcome: isTimeout ? 'CLIENT_TIMEOUT' : 'EDGE_OFFLINE', code, queued: true, isRetry };
        }
    }

    async flushPendingRuns() {
        if (this._flushPromise) return this._flushPromise;
        const pending = Storage.pruneExpiredPendingRuns();
        this.pendingRunsCount = pending.length;
        if (pending.length === 0) return { flushed: 0, remaining: 0 };

        this._flushingPending = true;
        this._flushPromise = (async () => {
            let flushed = 0;
            let syncedWalletFromRetry = false;
            try {
                for (const item of pending) {
                    const res = await this._submitRunPayload(item.payload, { isRetry: true });
                    if (res.outcome === 'VERIFIED') {
                        flushed++;
                        if (res.data) {
                            if (res.data.modeRecords) {
                                this._applyServerModeRecords(res.data.modeRecords);
                            } else if (typeof res.data.distance === 'number') {
                                Storage.setBestDistance(res.data.distance, {
                                    mode: res.data.mode || (item.payload && item.payload.mode) || 'standard',
                                    difficulty: res.data.difficulty || (item.payload && item.payload.difficulty) || this.difficulty
                                });
                                this.modeRecords = Storage.getModeRecords();
                                this._syncBestDistanceForActiveMode();
                            }
                            if (res.data.wallet && typeof res.data.wallet.balance === 'number') {
                                this.walletBalance = res.data.wallet.balance;
                                Storage.setAuthoritativeCoins(this.walletBalance);
                                syncedWalletFromRetry = true;
                            }
                        }
                    } else if (res.outcome === 'DUPLICATE_RUN') {
                        flushed++;
                    } else if (res.queued) {
                        // Stop flushing on transient network/DB error so we preserve order and avoid hammering
                        break;
                    }
                }
                if (flushed > 0) {
                    await this.fetchLeaderboard(this.activeLeaderboardTab, this.activeLeaderboardDifficulty, true);
                    if (!syncedWalletFromRetry) {
                        await this.syncPlayerEconomy();
                    }
                }
            } finally {
                this._flushingPending = false;
                this._flushPromise = null;
                this.pendingRunsCount = Storage.getPendingRuns().length;
            }
            return { flushed, remaining: this.pendingRunsCount };
        })();
        return this._flushPromise;
    }

    async verifyRunOnEdge() {
        const submittedSeq = this._runRequestSeq;
        // Wait briefly for in-flight /api/run/start or /api/player/session so slow Edge responses never degrade valid runs
        if (!this.activeRunToken && this._pendingStartPromise) {
            try {
                await Promise.race([this._pendingStartPromise, new Promise(r => setTimeout(r, 3500))]);
            } catch (e) {}
        }
        if (!this.playerToken && this._playerSessionPromise) {
            try {
                await Promise.race([this._playerSessionPromise, new Promise(r => setTimeout(r, 2500))]);
            } catch (e) {}
        }

        if (submittedSeq !== this._runRequestSeq) return;
        const isCurrentRun = () => this._runRequestSeq === submittedSeq;

        if (!this.activeRunToken) {
            if (isCurrentRun()) {
                this.validationBadge = {
                    verified: false,
                    status: 'PRACTICE',
                    text: 'OFFLINE / PRACTICE RUN'
                };
            }
            return;
        }

        const token = this.activeRunToken;
        const runId = this.activeRunId;
        const payload = {
            token,
            runId,
            mode: this.activeRunMode || 'standard',
            challengeId: this.activeChallengeId || (this.dailyChallenge ? this.dailyChallenge.id : 'daily'),
            difficulty: this.difficulty,
            gameVersion: CONSTANTS.GAME_VERSION,
            rulesetVersion: this.activeRulesetVersion || RULESET_VERSION,
            claimedDistance: this.distanceMeters,
            claimedCoins: this.coinsCollected,
            distance: this.distanceMeters,
            coins: this.coinsCollected,
            durationSeconds: Math.max(1, Math.round(this.sessionDuration)),
            playerName: this.playerDisplayName,
            replay: this.replayRecorder.exportPayload()
        };

        // Clear in-memory token after payload snapshot is built (idempotency & pending queue use runId + payload.token)
        this.activeRunToken = null;
        if (isCurrentRun()) {
            this.validationBadge = {
                verified: false,
                status: 'VERIFYING',
                text: 'PENDING SYNC · SAVED LOCALLY'
            };
        }

        let res = await this._submitRunPayload(payload, { isRetry: false });
        // Automatic single fast retry on transient Edge 5xx (e.g. cold-isolate drop) so players never lose a run
        if (res && res.outcome === 'D1_UNAVAILABLE' && typeof res.code === 'string' && /^HTTP_5\d\d$/.test(res.code)) {
            await new Promise(resolve => setTimeout(resolve, 250));
            res = await this._submitRunPayload(payload, { isRetry: true });
        }
        if (res.outcome === 'VERIFIED') {
            const data = res.data;
            if (isCurrentRun() && typeof data.distance === 'number') {
                this.distanceMeters = data.distance;
            }
            if (data.modeRecords) {
                this._applyServerModeRecords(data.modeRecords);
            } else if (typeof data.distance === 'number') {
                Storage.setBestDistance(data.distance, {
                    mode: data.mode || payload.mode || this.activeRunMode,
                    difficulty: data.difficulty || payload.difficulty || this.difficulty
                });
                this.modeRecords = Storage.getModeRecords();
                this._syncBestDistanceForActiveMode();
            }
            if (isCurrentRun() && typeof data.coins === 'number') this.coinsCollected = data.coins;
            if (data.wallet && typeof data.wallet.balance === 'number') {
                this.walletBalance = data.wallet.balance;
                Storage.setAuthoritativeCoins(this.walletBalance);
            } else {
                this.syncPlayerEconomy();
            }

            // Force cache-bypass refresh so newly committed rank & score appear immediately
            await this.fetchLeaderboard(this.activeLeaderboardTab, payload.difficulty || this.difficulty, true);
            await this.fetchDailyChallenge();

            if (isCurrentRun()) {
                if (this.leaderboardError) {
                    this.validationBadge = {
                        verified: true,
                        status: 'VERIFIED_REFRESH_FAILED',
                        rank: data.rank,
                        text: 'VERIFIED · LEADERBOARD REFRESH PENDING'
                    };
                } else {
                    const rankText = data.rank ? `✔ RANK #${data.rank} · ARVAN EDGE VERIFIED` : '✔ VERIFIED BY ARVAN EDGE';
                    this.validationBadge = {
                        verified: true,
                        status: 'VERIFIED',
                        rank: data.rank,
                        text: rankText
                    };
                }
            }
            return;
        }

        if (res.outcome === 'DUPLICATE_RUN') {
            if (isCurrentRun()) {
                this.validationBadge = { verified: true, status: 'DUPLICATE_RUN', text: 'RUN ALREADY RECORDED' };
            }
            // Recover authoritative wallet & leaderboard if a previous in-flight request committed before client timeout
            this.syncPlayerEconomy();
            this.fetchLeaderboard(this.activeLeaderboardTab, payload.difficulty || this.difficulty, true);
        } else if (isCurrentRun()) {
            if (res.outcome === 'TOKEN_EXPIRED') {
                this.validationBadge = { verified: false, status: 'TOKEN_EXPIRED', code: res.code, text: 'SESSION EXPIRED' };
            } else if (res.outcome === 'D1_UNAVAILABLE') {
                this.validationBadge = { verified: false, status: 'D1_UNAVAILABLE', code: res.code, text: 'DATABASE BUSY · QUEUED' };
            } else if (res.outcome === 'CLIENT_TIMEOUT') {
                this.validationBadge = { verified: false, status: 'CLIENT_TIMEOUT', code: res.code, text: 'REQUEST TIMED OUT · QUEUED' };
            } else if (res.outcome === 'RATE_LIMITED') {
                this.validationBadge = { verified: false, status: 'RATE_LIMITED', code: res.code, text: 'RATE LIMITED · QUEUED' };
            } else if (res.outcome === 'EDGE_OFFLINE') {
                this.validationBadge = { verified: false, status: 'OFFLINE', code: res.code, text: 'EDGE NETWORK OFFLINE · QUEUED' };
            } else {
                this.validationBadge = {
                    verified: false,
                    status: 'REJECTED',
                    code: res.code || 'UNVERIFIED',
                    text: `⚠ ${res.code || 'UNVERIFIED'}`
                };
            }
        }
    }
    
    render(ctx, corridorOffsetY = 0) {
        ctx.save();
        const introShake = this.introSequence ? this.introSequence.getCameraShakeOffset() : { x: 0, y: 0 };
        const vehShake = this.vehicleManager ? this.vehicleManager.getCameraShakeOffset() : { x: 0, y: 0 };
        const sx = (introShake.x || 0) + (vehShake.x || 0);
        const sy = (introShake.y || 0) + (vehShake.y || 0);
        if (sx || sy) {
            ctx.translate(sx, sy);
        }

        // 1. Parallax World
        this.world.render(ctx, corridorOffsetY);

        // 1a. Subtle polished laboratory floor energy reflections (clipped strictly below FLOOR_Y)
        this._renderFloorReflections(ctx);

        // 1b. Intro Chamber, Breached Wall, Debris & Intro Scientists
        const activeNpcPack = (this.playerLoadout && this.playerLoadout.npc_pack) || DEFAULT_LOADOUT.npc_pack;
        if (this.introSequence && this.introSequence.isVisible()) {
            this.introSequence.render(ctx, corridorOffsetY, activeNpcPack);
        }
        
        // 2. Scientists (Floor-locked NPC layer)
        this.scientistManager.render(ctx, activeNpcPack);
        
        // 3. Hazards (Render hazards before coins to avoid visual occlusion)
        for (const z of this.entities.zappers) z.render(ctx);
        for (const l of this.entities.lasers) l.render(ctx);
        for (const m of this.entities.missiles) m.render(ctx);
        
        // 4. Coins, Power-up Pickups & Vehicle Crates
        for (const c of this.entities.coins) c.render(ctx);
        if (this.entities.powerUpPickups) {
            for (const p of this.entities.powerUpPickups) p.render(ctx);
        }
        if (this.entities.vehiclePickups) {
            for (const vp of this.entities.vehiclePickups) vp.render(ctx);
        }
        
        // 5. Projectiles & Particles
        this.projectileManager.render(ctx);
        this.particleSystem.render(ctx);
        
        // 6. Active Vehicle OR Protagonist Player + Active Power-up Energy Aura
        const activeBox = this.vehicleManager ? this.vehicleManager.getActiveHitbox(this.player) : this.player;
        if (this.vehicleManager && this.vehicleManager.isInsideVehicle()) {
            this.vehicleManager.render(ctx, this.playerLoadout);
        } else {
            const flashGrace = this.vehicleManager && this.vehicleManager.isInvulnerable() && (Math.floor(this.vehicleManager.animTime * 20) % 2 === 0);
            ctx.save();
            if (flashGrace) ctx.globalAlpha = 0.55;
            this.player.render(ctx, this.playerLoadout);
            ctx.restore();
        }
        if (this.powerUpManager) {
            this.powerUpManager.renderActiveAura(ctx, activeBox);
            this.powerUpManager.renderWorldOverlay(ctx);
        }

        // 6b. Warm Explosion Screen Flash Overlay
        if (this.introSequence && this.introSequence.flashTimer > 0) {
            this.introSequence.renderFlashOverlay(ctx, corridorOffsetY);
        }

        // 6c. Non-intrusive Edge session sync indicator if slow /api/run/start holds briefly at HANDOFF
        if (
            this.state === SessionState.INTRO &&
            this._introCompletedAwaitingRunStart &&
            !this._runStartSettled &&
            this._handoffWaitStartMs &&
            (Date.now() - this._handoffWaitStartMs) > 350
        ) {
            Screens.renderSyncingSessionPill(ctx);
        }
        
        // 7. Development Debug Diagnostics (Disabled in production)
        if (CONSTANTS.DEBUG_GEOMETRY || (typeof window !== 'undefined' && window.__JET_RUSH_DEBUG__)) {
            this.renderDebugDiagnostics(ctx);
        }

        ctx.restore();
    }

    _ensureFloorGlowSprites() {
        if (this._floorGlowCache) return this._floorGlowCache;
        if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;

        const makeRadial = (innerColor, outerColor) => {
            const c = document.createElement('canvas');
            c.width = 128;
            c.height = 128;
            const gctx = c.getContext && c.getContext('2d');
            if (!gctx) return null;
            const g = gctx.createRadialGradient(64, 64, 3, 64, 64, 62);
            g.addColorStop(0, innerColor);
            g.addColorStop(1, outerColor);
            gctx.fillStyle = g;
            gctx.fillRect(0, 0, 128, 128);
            return c;
        };

        const laserWash = document.createElement('canvas');
        laserWash.width = 4;
        laserWash.height = 42;
        const lctx = laserWash.getContext && laserWash.getContext('2d');
        if (lctx) {
            const g = lctx.createLinearGradient(0, 0, 0, 42);
            g.addColorStop(0, 'rgba(255, 40, 75, 0.22)');
            g.addColorStop(1, 'rgba(255, 40, 75, 0)');
            lctx.fillStyle = g;
            lctx.fillRect(0, 0, 4, 42);
        }

        this._floorGlowCache = {
            amber: makeRadial('rgba(255, 196, 64, 1)', 'rgba(255, 120, 20, 0)'),
            zapStatic: makeRadial('rgba(255, 220, 50, 1)', 'rgba(0, 0, 0, 0)'),
            zapRotating: makeRadial('rgba(255, 115, 30, 1)', 'rgba(0, 0, 0, 0)'),
            laserWash
        };
        return this._floorGlowCache;
    }

    _renderFloorReflections(ctx) {
        const glows = this._ensureFloorGlowSprites();
        if (!glows) return;

        const floorY = CONSTANTS.FLOOR_Y;
        const W = CONSTANTS.VIEW_WIDTH;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, floorY, W, 54);
        ctx.clip();

        // Warm amber floor specular glow directly under jetpack thruster when firing
        if (this.player && this.player.isFiring && glows.amber) {
            const alt = Math.max(0, floorY - (this.player.y + this.player.height));
            const intensity = Math.max(0.06, 0.28 * (1 - alt / 400));
            const wtRef = this.player.getWeaponTransform();
            const gx = wtRef.nozzleX;
            const r = 44 + alt * 0.14;
            ctx.globalAlpha = intensity;
            ctx.drawImage(glows.amber, gx - r, floorY + 12 - r, r * 2, r * 2);
        }

        // Subtle electrical reflection sheen beneath nearby Zappers
        for (let i = 0; i < this.entities.zappers.length; i++) {
            const z = this.entities.zappers[i];
            if (!z.active || z.x < -80 || z.x > W + 80) continue;
            const distFloor = Math.max(0, floorY - z.y);
            if (distFloor > 270) continue;
            const sprite = z.isRotating ? glows.zapRotating : glows.zapStatic;
            if (!sprite) continue;
            const alpha = 0.18 * (1 - distFloor / 270);
            const r = 56;
            ctx.globalAlpha = alpha;
            ctx.drawImage(sprite, z.x - r, floorY + 12 - r, r * 2, r * 2);
        }

        // Crimson floor reflection wash during active firing Lasers
        if (glows.laserWash) {
            for (let i = 0; i < this.entities.lasers.length; i++) {
                const l = this.entities.lasers[i];
                if (l.active && l.state === 'FIRING') {
                    ctx.globalAlpha = 1;
                    ctx.drawImage(glows.laserWash, 0, floorY, W, 42);
                    break;
                }
            }
        }
        ctx.restore();
    }
    
    renderDebugDiagnostics(ctx) {
        ctx.save();
        
        // 1. Zapper collision geometry & safety margins
        for (let i = 0; i < this.entities.zappers.length; i++) {
            const z = this.entities.zappers[i];
            if (!z.active) continue;
            const geo = z.getCapsuleGeometry ? z.getCapsuleGeometry() : null;
            if (!geo) continue;
            
            if (geo.isRotating) {
                // Draw rotating disc swept boundary in translucent red
                ctx.strokeStyle = 'rgba(255, 50, 80, 0.6)';
                ctx.lineWidth = 1.5;
                ctx.setLineDash([4, 4]);
                ctx.beginPath();
                ctx.arc(geo.centerX, geo.centerY, geo.sweepRadius + 36.0, 0, Math.PI * 2);
                ctx.stroke();
                ctx.setLineDash([]);
            } else {
                // Draw fixed capsule safety margin corridor
                ctx.strokeStyle = 'rgba(255, 170, 0, 0.7)';
                ctx.lineWidth = 1.5;
                ctx.setLineDash([3, 3]);
                ctx.beginPath();
                ctx.arc(geo.x1, geo.y1, 12.0 + 36.0, 0, Math.PI * 2);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(geo.x2, geo.y2, 12.0 + 36.0, 0, Math.PI * 2);
                ctx.stroke();
                ctx.setLineDash([]);
            }
        }
        
        // 2. Coin collision circles
        for (let i = 0; i < this.entities.coins.length; i++) {
            const c = this.entities.coins[i];
            if (!c.active) continue;
            ctx.strokeStyle = 'rgba(0, 255, 150, 0.7)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(c.x, c.y, c.radius, 0, Math.PI * 2);
            ctx.stroke();
        }
        
        // 3. Accepted & Rejected spawn markers
        if (this.spawnDirector && this.spawnDirector.debugMarkers) {
            for (let i = 0; i < this.spawnDirector.debugMarkers.length; i++) {
                const marker = this.spawnDirector.debugMarkers[i];
                if (marker.accepted) {
                    ctx.strokeStyle = '#00ff88';
                    ctx.fillStyle = '#00ff88';
                    ctx.font = 'bold 9px monospace';
                    ctx.beginPath();
                    ctx.arc(marker.x, marker.y, 8, 0, Math.PI * 2);
                    ctx.stroke();
                    ctx.fillText('CLEAR', marker.x + 12, marker.y + 3);
                } else {
                    ctx.strokeStyle = '#ff3344';
                    ctx.fillStyle = '#ff3344';
                    ctx.font = 'bold 9px monospace';
                    ctx.beginPath();
                    ctx.moveTo(marker.x - 6, marker.y - 6);
                    ctx.lineTo(marker.x + 6, marker.y + 6);
                    ctx.moveTo(marker.x + 6, marker.y - 6);
                    ctx.lineTo(marker.x - 6, marker.y + 6);
                    ctx.stroke();
                    ctx.fillText('REJECTED', marker.x + 12, marker.y + 3);
                }
            }
        }
        
        // 4. Player Hitbox, Weapon Transform, Muzzle Anchor & Bullet Trajectory Vectors
        if (this.player && this.player.getWeaponTransform) {
            const wt = this.player.getWeaponTransform();
            ctx.strokeStyle = 'rgba(0, 229, 255, 0.85)';
            ctx.lineWidth = 1.2;
            ctx.strokeRect(this.player.x, this.player.y, this.player.width, this.player.height);

            // Player rotation pivot
            ctx.strokeStyle = '#ff44ee';
            ctx.beginPath();
            ctx.moveTo(wt.pivotX - 4, wt.pivotY);
            ctx.lineTo(wt.pivotX + 4, wt.pivotY);
            ctx.moveTo(wt.pivotX, wt.pivotY - 4);
            ctx.lineTo(wt.pivotX, wt.pivotY + 4);
            ctx.stroke();

            // Weapon mount & barrel spine -> muzzle exit
            ctx.strokeStyle = '#ff9900';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(wt.mountX, wt.mountY);
            ctx.lineTo(wt.muzzleX, wt.muzzleY);
            ctx.stroke();

            ctx.fillStyle = '#ffcc00';
            ctx.beginPath();
            ctx.arc(wt.mountX, wt.mountY, 2.5, 0, Math.PI * 2);
            ctx.fill();

            // Jetpack sprite bounding box (cyan dashed) + nozzle / flame / muzzle anchors
            if (wt.spriteCorners) {
                ctx.save();
                ctx.strokeStyle = '#00e5ff';
                ctx.lineWidth = 1;
                ctx.setLineDash([3, 2]);
                ctx.beginPath();
                ctx.moveTo(wt.spriteCorners[0].x, wt.spriteCorners[0].y);
                for (let ci = 1; ci < 4; ci++) ctx.lineTo(wt.spriteCorners[ci].x, wt.spriteCorners[ci].y);
                ctx.closePath();
                ctx.stroke();
                ctx.setLineDash([]);
                // Exhaust nozzle anchor (magenta diamond)
                ctx.strokeStyle = '#ff2bd6';
                ctx.beginPath();
                ctx.moveTo(wt.nozzleX, wt.nozzleY - 5);
                ctx.lineTo(wt.nozzleX + 5, wt.nozzleY);
                ctx.lineTo(wt.nozzleX, wt.nozzleY + 5);
                ctx.lineTo(wt.nozzleX - 5, wt.nozzleY);
                ctx.closePath();
                ctx.stroke();
                // Flame origin (orange crosshair)
                ctx.strokeStyle = '#ff8a00';
                ctx.beginPath();
                ctx.moveTo(wt.flameOriginX - 7, wt.flameOriginY);
                ctx.lineTo(wt.flameOriginX + 7, wt.flameOriginY);
                ctx.moveTo(wt.flameOriginX, wt.flameOriginY - 7);
                ctx.lineTo(wt.flameOriginX, wt.flameOriginY + 7);
                ctx.stroke();
                ctx.restore();
            }

            // Exact world muzzle point & firing direction vector
            ctx.strokeStyle = '#00ff66';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(wt.muzzleX, wt.muzzleY, 3.2, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(wt.muzzleX, wt.muzzleY);
            ctx.lineTo(wt.muzzleX + wt.dirX * 56, wt.muzzleY + wt.dirY * 56);
            ctx.stroke();

            ctx.fillStyle = '#00ff66';
            ctx.font = 'bold 9px monospace';
            ctx.fillText(`MUZZLE (${wt.muzzleX.toFixed(1)},${wt.muzzleY.toFixed(1)}) ${(wt.fireAngle * 180 / Math.PI).toFixed(1)}deg`, wt.muzzleX + 8, wt.muzzleY - 4);

            // Active projectile spawn anchors & trajectory vectors
            const activeProjs = this.projectileManager ? this.projectileManager.getActiveProjectiles() : [];
            ctx.strokeStyle = 'rgba(255, 255, 120, 0.75)';
            ctx.lineWidth = 1;
            for (let i = 0; i < activeProjs.length; i++) {
                const pr = activeProjs[i];
                ctx.beginPath();
                ctx.moveTo(pr.spawnX, pr.spawnY);
                ctx.lineTo(pr.x, pr.y);
                ctx.stroke();
            }
        }

        ctx.restore();
    }
}
