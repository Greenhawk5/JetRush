// LocalStorage persistence for stats, per-mode high scores, and sound settings
export const SUPPORTED_RUN_MODES = Object.freeze(['standard', 'daily']);
export const SUPPORTED_DIFFICULTIES = Object.freeze(['cadet', 'pilot', 'ace']);
const MODE_RECORDS_STORAGE_KEY = 'jet_rush_mode_records_v1';
const GLOBAL_BEST_STORAGE_KEY = 'jet_rush_best_dist';

export function normalizeRunMode(mode) {
    if (typeof mode === 'string' && mode.trim().toLowerCase() === 'daily') return 'daily';
    return 'standard';
}

export function normalizeDifficultyMode(difficulty) {
    const raw = typeof difficulty === 'string' ? difficulty.trim().toLowerCase() : '';
    if (raw === 'cadet' || raw === 'pilot' || raw === 'ace') return raw;
    return 'pilot';
}

export function createEmptyModeRecords() {
    return {
        standard: { cadet: 0, pilot: 0, ace: 0 },
        daily: { cadet: 0, pilot: 0, ace: 0 }
    };
}

export function normalizeModeRecords(raw) {
    const out = createEmptyModeRecords();
    if (!raw || typeof raw !== 'object') return out;
    for (const mode of SUPPORTED_RUN_MODES) {
        const bucket = raw[mode];
        if (!bucket || typeof bucket !== 'object') continue;
        for (const diff of SUPPORTED_DIFFICULTIES) {
            const val = Math.floor(Number(bucket[diff] || 0));
            out[mode][diff] = Number.isFinite(val) && val > 0 ? val : 0;
        }
    }
    return out;
}

export function getMaxModeRecord(records) {
    const normalized = normalizeModeRecords(records);
    let maxBest = 0;
    for (const mode of SUPPORTED_RUN_MODES) {
        for (const diff of SUPPORTED_DIFFICULTIES) {
            if (normalized[mode][diff] > maxBest) {
                maxBest = normalized[mode][diff];
            }
        }
    }
    return maxBest;
}

export class Storage {
    static getModeRecords() {
        try {
            const raw = localStorage.getItem(MODE_RECORDS_STORAGE_KEY);
            if (!raw) return createEmptyModeRecords();
            return normalizeModeRecords(JSON.parse(raw));
        } catch (e) {
            return createEmptyModeRecords();
        }
    }

    static getModeBestDistance(mode, difficulty) {
        const records = this.getModeRecords();
        return records[normalizeRunMode(mode)][normalizeDifficultyMode(difficulty)] || 0;
    }

    static setModeBestDistance(mode, difficulty, meters) {
        try {
            const normMode = normalizeRunMode(mode);
            const normDiff = normalizeDifficultyMode(difficulty);
            const safeMeters = Math.max(0, Math.floor(Number(meters) || 0));
            const records = this.getModeRecords();
            const prevBest = records[normMode][normDiff] || 0;
            const globalCurrent = parseInt(localStorage.getItem(GLOBAL_BEST_STORAGE_KEY) || '0', 10) || 0;
            if (safeMeters > globalCurrent) {
                localStorage.setItem(GLOBAL_BEST_STORAGE_KEY, safeMeters.toString());
            }
            if (safeMeters > prevBest) {
                records[normMode][normDiff] = safeMeters;
                localStorage.setItem(MODE_RECORDS_STORAGE_KEY, JSON.stringify(records));
                return true;
            }
        } catch (e) {}
        return false;
    }

    static mergeModeRecords(serverRecords, options = {}) {
        const normalizedServer = normalizeModeRecords(serverRecords);
        const replace = Boolean(options && options.replace);
        try {
            const base = replace ? createEmptyModeRecords() : this.getModeRecords();
            const merged = createEmptyModeRecords();
            for (const mode of SUPPORTED_RUN_MODES) {
                for (const diff of SUPPORTED_DIFFICULTIES) {
                    merged[mode][diff] = replace
                        ? normalizedServer[mode][diff]
                        : Math.max(base[mode][diff] || 0, normalizedServer[mode][diff] || 0);
                }
            }
            localStorage.setItem(MODE_RECORDS_STORAGE_KEY, JSON.stringify(merged));
            const overallMax = getMaxModeRecord(merged);
            const currentGlobal = parseInt(localStorage.getItem(GLOBAL_BEST_STORAGE_KEY) || '0', 10) || 0;
            if (replace || overallMax > currentGlobal) {
                localStorage.setItem(GLOBAL_BEST_STORAGE_KEY, String(overallMax));
            }
            return merged;
        } catch (e) {
            return normalizedServer;
        }
    }

    static clearModeRecords() {
        try {
            localStorage.removeItem(MODE_RECORDS_STORAGE_KEY);
            localStorage.removeItem(GLOBAL_BEST_STORAGE_KEY);
        } catch (e) {}
    }

    static getBestDistance(options = null) {
        try {
            if (options && (options.mode !== undefined || options.difficulty !== undefined)) {
                return this.getModeBestDistance(options.mode, options.difficulty);
            }
            return parseInt(localStorage.getItem(GLOBAL_BEST_STORAGE_KEY) || '0', 10) || 0;
        } catch (e) {
            return 0;
        }
    }

    static setBestDistance(meters, options = null) {
        try {
            if (options && (options.mode !== undefined || options.difficulty !== undefined)) {
                return this.setModeBestDistance(options.mode, options.difficulty, meters);
            }
            const safeMeters = Math.max(0, Math.floor(Number(meters) || 0));
            const current = this.getBestDistance();
            if (safeMeters > current) {
                localStorage.setItem(GLOBAL_BEST_STORAGE_KEY, safeMeters.toString());
                return true;
            }
        } catch (e) {}
        return false;
    }
    
    static getTotalCoins() {
        try {
            return parseInt(localStorage.getItem('jet_rush_coins') || '0', 10);
        } catch (e) {
            return 0;
        }
    }
    
    static addCoins(coins) {
        try {
            const total = this.getTotalCoins() + coins;
            localStorage.setItem('jet_rush_coins', total.toString());
            return total;
        } catch (e) {
            return coins;
        }
    }

    static setAuthoritativeCoins(balance) {
        try {
            const clean = Math.max(0, Math.floor(Number(balance) || 0));
            localStorage.setItem('jet_rush_coins', clean.toString());
            return clean;
        } catch (e) {
            return 0;
        }
    }

    static getCachedLoadout() {
        try {
            const raw = localStorage.getItem('jet-rush-cached-loadout');
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') return parsed;
            }
        } catch (e) {}
        return null;
    }

    static setCachedLoadout(loadout) {
        try {
            if (loadout && typeof loadout === 'object') {
                localStorage.setItem('jet-rush-cached-loadout', JSON.stringify(loadout));
            }
        } catch (e) {}
    }
    
    static isMuted() {
        return !!this.getSettings().audio.muted;
    }
    
    static setMuted(muted) {
        const current = this.getSettings();
        const nextMuted = !!muted;
        current.audio.muted = nextMuted;
        this.saveSettings(current);
        return nextMuted;
    }
    
    static getPlayerProfile() {
        try {
            const raw = localStorage.getItem('jet-rush-player-profile');
            if (raw) {
                const profile = JSON.parse(raw);
                if (profile && profile.displayName && typeof profile.displayName === 'string') {
                    return profile;
                }
            }
            
            // Migration from legacy key
            const legacyName = localStorage.getItem('jet_rush_player_name');
            const now = Date.now();
            let initialName = legacyName;
            
            if (!initialName || typeof initialName !== 'string' || initialName.trim().length === 0) {
                const randSuffix = Math.floor(1000 + Math.random() * 9000);
                initialName = `Pilot-${randSuffix}`;
            } else {
                initialName = initialName.slice(0, 16).replace(/[<>&"']/g, '').trim();
            }
            
            const profile = {
                displayName: initialName,
                createdAt: now,
                updatedAt: now
            };
            
            localStorage.setItem('jet-rush-player-profile', JSON.stringify(profile));
            localStorage.setItem('jet_rush_player_name', initialName);
            return profile;
        } catch (e) {
            const now = Date.now();
            return { displayName: 'Pilot-1001', createdAt: now, updatedAt: now };
        }
    }
    
    static setPlayerProfile(name) {
        try {
            if (name && typeof name === 'string') {
                // Strip HTML injection characters, enforce 1-16 trimmed chars
                const clean = name.replace(/[<>&"']/g, '').trim().slice(0, 16);
                if (clean.length >= 1) {
                    const current = this.getPlayerProfile();
                    const updated = {
                        displayName: clean,
                        createdAt: current.createdAt || Date.now(),
                        updatedAt: Date.now()
                    };
                    localStorage.setItem('jet-rush-player-profile', JSON.stringify(updated));
                    localStorage.setItem('jet_rush_player_name', clean);
                    return updated;
                }
            }
        } catch (e) {}
        return this.getPlayerProfile();
    }
    
    static getPlayerName() {
        return this.getPlayerProfile().displayName;
    }
    
    static setPlayerName(name) {
        return this.setPlayerProfile(name).displayName;
    }

    static getPlayerIdentity() {
        try {
            const raw = localStorage.getItem('jet-rush-player-identity');
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed.playerId === 'string' && typeof parsed.playerToken === 'string') {
                    return {
                        playerId: parsed.playerId,
                        playerToken: parsed.playerToken
                    };
                }
            }
        } catch (e) {}
        return null;
    }

    static setPlayerIdentity(identity) {
        try {
            if (identity && typeof identity.playerId === 'string' && typeof identity.playerToken === 'string') {
                const saved = {
                    playerId: identity.playerId,
                    playerToken: identity.playerToken
                };
                localStorage.setItem('jet-rush-player-identity', JSON.stringify(saved));
                return saved;
            }
        } catch (e) {}
        return null;
    }

    static clearPlayerIdentity() {
        try {
            localStorage.removeItem('jet-rush-player-identity');
            localStorage.removeItem(MODE_RECORDS_STORAGE_KEY);
            localStorage.removeItem(GLOBAL_BEST_STORAGE_KEY);
        } catch (e) {}
    }
    
    static getOrientationPreference() {
        try {
            return localStorage.getItem('jet-rush-orientation-preference');
        } catch (e) {
            return null;
        }
    }
    
    static setOrientationPreference(pref) {
        try {
            localStorage.setItem('jet-rush-orientation-preference', pref);
        } catch (e) {}
    }
    
    static getDifficulty() {
        try {
            const val = localStorage.getItem('jet-rush-difficulty');
            if (val === 'cadet' || val === 'pilot' || val === 'ace') {
                return val;
            }
        } catch (e) {}
        return 'pilot';
    }
    
    static setDifficulty(diff) {
        try {
            if (diff === 'cadet' || diff === 'pilot' || diff === 'ace') {
                localStorage.setItem('jet-rush-difficulty', diff);
                return diff;
            }
        } catch (e) {}
        return this.getDifficulty();
    }

    static hasCompletedOnboarding() {
        try {
            if (localStorage.getItem('jet-rush-onboarding-complete') === '1') {
                return true;
            }
            // Existing returning players who already have a saved identity, profile, or progress skip onboarding
            const identity = this.getPlayerIdentity();
            if (identity && identity.playerId && identity.playerToken) {
                return true;
            }
            const rawProfile = localStorage.getItem('jet-rush-player-profile');
            if (rawProfile) {
                const parsed = JSON.parse(rawProfile);
                if (parsed && typeof parsed.displayName === 'string' && parsed.displayName.trim() && !/^Pilot-\d+$/.test(parsed.displayName.trim())) {
                    return true;
                }
            }
            if (this.getBestDistance() > 0 || this.getTotalCoins() > 0) {
                return true;
            }
        } catch (e) {}
        return false;
    }

    static markOnboardingCompleted() {
        try {
            localStorage.setItem('jet-rush-onboarding-complete', '1');
        } catch (e) {}
    }

    static getDefaultSettings() {
        return {
            version: 1,
            language: 'fa',
            audio: {
                muted: false,
                masterVolume: 0.85,
                musicVolume: 0.55,
                sfxVolume: 0.90
            }
        };
    }

    static _clamp01(value, fallback) {
        if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
        return Math.max(0, Math.min(1, value));
    }

    static getSettings() {
        const defaults = this.getDefaultSettings();
        try {
            const raw = localStorage.getItem('jet-rush-settings');
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') {
                    const lang = parsed.language === 'en' ? 'en' : (parsed.language === 'fa' ? 'fa' : defaults.language);
                    const a = parsed.audio && typeof parsed.audio === 'object' ? parsed.audio : {};
                    return {
                        version: 1,
                        language: lang,
                        audio: {
                            muted: typeof a.muted === 'boolean' ? a.muted : defaults.audio.muted,
                            masterVolume: this._clamp01(a.masterVolume, defaults.audio.masterVolume),
                            musicVolume: this._clamp01(a.musicVolume, defaults.audio.musicVolume),
                            sfxVolume: this._clamp01(a.sfxVolume, defaults.audio.sfxVolume)
                        }
                    };
                }
            }

            // Migrate legacy v1.3.0 audio & language keys without losing user preferences
            const migrated = this.getDefaultSettings();
            let hasLegacy = false;
            const legacyMuted = localStorage.getItem('jet_rush_muted');
            if (legacyMuted === 'true' || legacyMuted === 'false') {
                migrated.audio.muted = legacyMuted === 'true';
                hasLegacy = true;
            }
            const legacyVolRaw = localStorage.getItem('jet_rush_audio_volumes');
            if (legacyVolRaw) {
                try {
                    const lv = JSON.parse(legacyVolRaw);
                    if (lv && typeof lv === 'object') {
                        migrated.audio.masterVolume = this._clamp01(lv.master, migrated.audio.masterVolume);
                        migrated.audio.musicVolume = this._clamp01(lv.music, migrated.audio.musicVolume);
                        migrated.audio.sfxVolume = this._clamp01(lv.sfx, migrated.audio.sfxVolume);
                        hasLegacy = true;
                    }
                } catch (e) {}
            }
            const legacyLang = localStorage.getItem('jet-rush-language');
            if (legacyLang === 'fa' || legacyLang === 'en') {
                migrated.language = legacyLang;
                hasLegacy = true;
            }
            if (hasLegacy) {
                this.saveSettings(migrated);
            }
            return migrated;
        } catch (e) {
            return defaults;
        }
    }

    static saveSettings(settings) {
        const defaults = this.getDefaultSettings();
        const input = settings && typeof settings === 'object' ? settings : {};
        const a = input.audio && typeof input.audio === 'object' ? input.audio : {};
        const normalized = {
            version: 1,
            language: input.language === 'fa' ? 'fa' : 'en',
            audio: {
                muted: typeof a.muted === 'boolean' ? a.muted : defaults.audio.muted,
                masterVolume: this._clamp01(a.masterVolume, defaults.audio.masterVolume),
                musicVolume: this._clamp01(a.musicVolume, defaults.audio.musicVolume),
                sfxVolume: this._clamp01(a.sfxVolume, defaults.audio.sfxVolume)
            }
        };
        try {
            localStorage.setItem('jet-rush-settings', JSON.stringify(normalized));
            // Keep legacy keys synchronized cleanly
            localStorage.setItem('jet_rush_muted', normalized.audio.muted ? 'true' : 'false');
            localStorage.setItem('jet_rush_audio_volumes', JSON.stringify({
                master: normalized.audio.masterVolume,
                sfx: normalized.audio.sfxVolume,
                music: normalized.audio.musicVolume
            }));
            localStorage.setItem('jet-rush-language', normalized.language);
        } catch (e) {}
        return normalized;
    }

    static resetSettings() {
        return this.saveSettings(this.getDefaultSettings());
    }

    static getLanguage() {
        return this.getSettings().language;
    }

    static setLanguage(lang) {
        const current = this.getSettings();
        current.language = lang === 'fa' ? 'fa' : 'en';
        return this.saveSettings(current).language;
    }

    static getAudioVolumes() {
        const a = this.getSettings().audio;
        return {
            master: a.masterVolume,
            sfx: a.sfxVolume,
            music: a.musicVolume
        };
    }

    static setAudioVolumes(volumes) {
        const current = this.getSettings();
        const v = volumes && typeof volumes === 'object' ? volumes : {};
        current.audio.masterVolume = this._clamp01(v.master ?? v.masterVolume, current.audio.masterVolume);
        current.audio.sfxVolume = this._clamp01(v.sfx ?? v.sfxVolume, current.audio.sfxVolume);
        current.audio.musicVolume = this._clamp01(v.music ?? v.musicVolume, current.audio.musicVolume);
        const saved = this.saveSettings(current);
        return {
            master: saved.audio.masterVolume,
            sfx: saved.audio.sfxVolume,
            music: saved.audio.musicVolume
        };
    }

    static getPendingRuns() {
        try {
            const raw = localStorage.getItem('jet-rush-pending-runs');
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.filter(item => item && item.runId && item.payload) : [];
        } catch (e) {
            return [];
        }
    }

    static _savePendingRuns(list) {
        try {
            localStorage.setItem('jet-rush-pending-runs', JSON.stringify(list.slice(-10)));
        } catch (e) {}
    }

    static upsertPendingRun(entry) {
        if (!entry || !entry.runId || !entry.payload) return [];
        const list = this.getPendingRuns().filter(item => item.runId !== entry.runId);
        list.push({
            runId: entry.runId,
            payload: entry.payload,
            status: 'PENDING',
            attempts: Number(entry.attempts || 1),
            lastErrorCode: entry.lastErrorCode || null,
            createdAtMs: Number(entry.createdAtMs || Date.now()),
            expiresAtMs: Number(entry.expiresAtMs || (Date.now() + 900000)),
            updatedAtMs: Date.now()
        });
        this._savePendingRuns(list);
        return list;
    }

    static removePendingRun(runId) {
        if (!runId) return;
        const list = this.getPendingRuns().filter(item => item.runId !== runId);
        this._savePendingRuns(list);
    }

    static pruneExpiredPendingRuns(nowMs = Date.now()) {
        const list = this.getPendingRuns().filter(item => !item.expiresAtMs || item.expiresAtMs > nowMs);
        this._savePendingRuns(list);
        return list;
    }
}

