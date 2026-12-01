import { Storage } from '../engine/Storage.js';

// Centralized persistent audio bus settings backed by unified jet-rush-settings schema
export class AudioSettings {
    constructor() {
        this.reloadFromStorage();
    }

    reloadFromStorage() {
        const settings = Storage.getSettings();
        this.masterVolume = settings.audio.masterVolume;
        this.sfxVolume = settings.audio.sfxVolume;
        this.musicVolume = settings.audio.musicVolume;
        this.muted = settings.audio.muted;
    }

    clamp01(v, fallback = 0.85) {
        if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
        return Math.max(0, Math.min(1, v));
    }

    setMasterVolume(v) {
        this.masterVolume = this.clamp01(v, this.masterVolume);
        this.persist();
        return this.masterVolume;
    }

    setSfxVolume(v) {
        this.sfxVolume = this.clamp01(v, this.sfxVolume);
        this.persist();
        return this.sfxVolume;
    }

    setMusicVolume(v) {
        this.musicVolume = this.clamp01(v, this.musicVolume);
        this.persist();
        return this.musicVolume;
    }

    setMuted(muted) {
        this.muted = !!muted;
        Storage.setMuted(this.muted);
        return this.muted;
    }

    toggleMute() {
        return this.setMuted(!this.muted);
    }

    resetToDefaults() {
        const defaults = Storage.getDefaultSettings().audio;
        this.masterVolume = defaults.masterVolume;
        this.sfxVolume = defaults.sfxVolume;
        this.musicVolume = defaults.musicVolume;
        this.muted = defaults.muted;
        this.persist();
    }

    persist() {
        const current = Storage.getSettings();
        current.audio = {
            muted: this.muted,
            masterVolume: this.masterVolume,
            musicVolume: this.musicVolume,
            sfxVolume: this.sfxVolume
        };
        Storage.saveSettings(current);
    }

    getEffectiveMasterGain() {
        return this.muted ? 0 : this.masterVolume;
    }

    getEffectiveSfxGain() {
        return this.muted ? 0 : this.masterVolume * this.sfxVolume;
    }

    getEffectiveMusicGain() {
        return this.muted ? 0 : this.masterVolume * this.musicVolume;
    }

    toSnapshot() {
        return {
            muted: this.muted,
            masterVolume: this.masterVolume,
            sfxVolume: this.sfxVolume,
            musicVolume: this.musicVolume
        };
    }
}
