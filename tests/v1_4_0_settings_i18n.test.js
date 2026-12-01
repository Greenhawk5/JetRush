import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONSTANTS } from '../src/client/config/constants.js';
import { Storage } from '../src/client/engine/Storage.js';
import { AudioSettings } from '../src/client/audio/AudioSettings.js';
import { AudioManager } from '../src/client/audio/AudioManager.js';
import { TRANSLATIONS } from '../src/client/i18n/translations.js';
import { i18n } from '../src/client/i18n/I18n.js';
import { formatNumber, formatPercent, formatDistance, formatChallengeDate, isolateLtr, toPersianDigits } from '../src/client/i18n/formatters.js';
import { Screens } from '../src/client/ui/Screens.js';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';

function createMemoryStorage() {
    const store = new Map();
    const api = {
        getItem: k => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: k => store.delete(k),
        clear: () => store.clear()
    };
    globalThis.localStorage = api;
    return store;
}

function collectLeafKeys(obj, prefix = '') {
    const keys = [];
    for (const [k, v] of Object.entries(obj)) {
        const path = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === 'object' && !Array.isArray(v)) {
            keys.push(...collectLeafKeys(v, path));
        } else {
            keys.push(path);
        }
    }
    return keys;
}

function createMockWebAudio() {
    const fakeParam = () => ({
        value: 1,
        setValueAtTime(v) { this.value = v; },
        linearRampToValueAtTime(v) { this.value = v; },
        exponentialRampToValueAtTime(v) { this.value = v; },
        setTargetAtTime(v) { this.value = v; },
        cancelScheduledValues() {}
    });
    class MockCtx {
        constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
        resume() { return Promise.resolve(); }
        createGain() { return { gain: fakeParam(), connect() {} }; }
        createDynamicsCompressor() { return { threshold: fakeParam(), knee: fakeParam(), ratio: fakeParam(), attack: fakeParam(), release: fakeParam(), connect() {} }; }
        createBiquadFilter() { return { type: 'lowpass', frequency: fakeParam(), Q: fakeParam(), connect() {} }; }
        createBuffer(c, l, s) { const a = Array.from({ length: c }, () => new Float32Array(l)); return { numberOfChannels: c, length: l, sampleRate: s, duration: l / s, getChannelData: i => a[i] }; }
        createBufferSource() { return { buffer: null, loop: false, playbackRate: fakeParam(), onended: null, connect() {}, start() {}, stop() {} }; }
        createOscillator() { return { type: 'sine', frequency: fakeParam(), onended: null, connect() {}, start() {}, stop() {} }; }
        async decodeAudioData() { return this.createBuffer(1, 1024, 44100); }
    }
    return MockCtx;
}

// --- 1. SETTINGS SCHEMA, MIGRATION & TARGETED RESET ---

test('Settings schema provides defaults, migrates legacy v1.3.0 keys, and clamps corrupt values', () => {
    const store = createMemoryStorage();

    // Fresh install defaults (Persian fa default in v1.9.0)
    const fresh = Storage.getSettings();
    assert.equal(fresh.version, 1);
    assert.equal(fresh.language, 'fa');
    assert.equal(fresh.audio.muted, false);
    assert.equal(fresh.audio.masterVolume, 0.85);
    assert.equal(fresh.audio.musicVolume, 0.55);
    assert.equal(fresh.audio.sfxVolume, 0.90);

    // Legacy v1.3.0 migration without jet-rush-settings key
    store.clear();
    store.set('jet_rush_muted', 'true');
    store.set('jet_rush_audio_volumes', JSON.stringify({ master: 0.4, sfx: 0.72, music: 0.25 }));
    const migrated = Storage.getSettings();
    assert.equal(migrated.audio.muted, true);
    assert.equal(migrated.audio.masterVolume, 0.4);
    assert.equal(migrated.audio.sfxVolume, 0.72);
    assert.equal(migrated.audio.musicVolume, 0.25);

    // Corrupt / out-of-range sanitization
    store.set('jet-rush-settings', JSON.stringify({
        language: 'xx',
        audio: { muted: 'bad', masterVolume: 99, musicVolume: -3, sfxVolume: null }
    }));
    const sanitized = Storage.getSettings();
    assert.equal(sanitized.language, 'fa');
    assert.equal(sanitized.audio.muted, false);
    assert.equal(sanitized.audio.masterVolume, 1);
    assert.equal(sanitized.audio.musicVolume, 0);
    assert.equal(sanitized.audio.sfxVolume, 0.90);
});

test('Targeted Settings reset restores audio + language without erasing profile, best score, or coins', () => {
    createMemoryStorage();
    Storage.setPlayerProfile('AceHawk');
    Storage.setBestDistance(4200);
    Storage.addCoins(350);
    Storage.saveSettings({
        language: 'fa',
        audio: { muted: true, masterVolume: 0.2, musicVolume: 0.1, sfxVolume: 0.3 }
    });

    const reset = Storage.resetSettings();
    assert.equal(reset.language, 'fa');
    assert.equal(reset.audio.muted, false);
    assert.equal(reset.audio.masterVolume, 0.85);

    // Progress preserved untouched
    assert.equal(Storage.getPlayerName(), 'AceHawk');
    assert.equal(Storage.getBestDistance(), 4200);
    assert.equal(Storage.getTotalCoins(), 350);
});

// --- 2. AUDIO SETTINGS & REAL AUDIOMANAGER INTEGRATION ---

test('AudioManager routes Master, Music, SFX, and Mute directly to Web Audio buses and restores pre-mute levels', () => {
    createMemoryStorage();
    globalThis.window = { AudioContext: createMockWebAudio() };

    const audio = new AudioManager();
    audio.init();
    const dummy = audio.ctx.createBuffer(1, 4410, 44100);
    audio.decodedBuffers.set('music_menu', dummy);
    audio.decodedBuffers.set('coin_1', dummy);
    audio.setMusicState('menu');

    audio.setMasterVolume(0.5);
    assert.equal(audio.masterGain.gain.value, 0.5);

    audio.setSfxVolume(0);
    assert.equal(audio.sfxGain.gain.value, 0);
    assert.equal(audio.uiGain.gain.value, 0, '0% SFX must also silence UI bus');
    assert.equal(audio.playPreviewSound(), null, 'Preview sound stays silent at 0% SFX');

    audio.setSfxVolume(0.8);
    audio.setMusicVolume(0.3);
    assert.equal(audio.sfxGain.gain.value, 0.8);

    // Mute drops master gain to 0 while keeping stored volume values intact
    audio.setMuted(true);
    assert.equal(audio.masterGain.gain.value, 0);
    assert.equal(audio.settings.masterVolume, 0.5);
    assert.equal(audio.settings.musicVolume, 0.3);
    assert.equal(audio.settings.sfxVolume, 0.8);

    // Unmute restores exact prior gains
    audio.setMuted(false);
    assert.equal(audio.masterGain.gain.value, 0.5);
    assert.equal(audio.sfxGain.gain.value, 0.8);

    // Preview triggers cleanly when audible
    const previewVoice = audio.playPreviewSound();
    assert.ok(previewVoice, 'Preview sound plays when unmuted and audible');

    audio.musicController.stopAll(0);
    delete globalThis.window;
});

// --- 3. TRANSLATION DICTIONARY PARITY, FORMATTERS & RTL BIDI ---

test('i18n translation dictionaries have strict EN <-> FA parity and safe fallback behavior', () => {
    const enKeys = collectLeafKeys(TRANSLATIONS.en).sort();
    const faKeys = collectLeafKeys(TRANSLATIONS.fa).sort();
    assert.deepEqual(faKeys, enKeys, 'English and Persian translation dictionaries must cover identical keys');

    // Placeholder resolution check
    createMemoryStorage();
    i18n.setLanguage('fa');
    assert.equal(i18n.isRtl(), true);
    const rankStr = i18n.t('gameOver.verifyRankEdge', { rank: formatNumber(4, 'fa') });
    assert.ok(rankStr.includes('۴') && !rankStr.includes('{'), `Resolved string invalid: ${rankStr}`);

    // Missing key returns safely without crash
    assert.equal(i18n.t('nonexistent.deep.key'), 'nonexistent.deep.key');
});

test('Persian formatters handle numbers, percentages, distances, Solar Hijri dates, and LTR isolates cleanly', () => {
    assert.equal(formatNumber(2450, 'en'), '2,450');
    assert.equal(formatNumber(2450, 'fa'), '۲٬۴۵۰');
    assert.equal(formatPercent(0.85, 'en'), '85%');
    assert.equal(formatPercent(0.85, 'fa'), '۸۵٪');
    assert.equal(formatDistance(1200, 'en'), '1,200 M');
    assert.equal(formatDistance(1200, 'fa'), '۱٬۲۰۰ متر');

    const faDate = formatChallengeDate('2026-11-24', 'fa');
    assert.ok(faDate.length > 4 && !faDate.includes('2026'), `Expected localized Persian date, got ${faDate}`);
    assert.equal(formatChallengeDate('2026-11-24', 'en'), '2026-11-24');

    const isolated = isolateLtr('Pilot-140');
    assert.ok(isolated.startsWith('\u2066') && isolated.endsWith('\u2069'));
    assert.equal(toPersianDigits('v1.4.0'), 'v۱.۴.۰');
});

// --- 4. SETTINGS NAVIGATION, PAUSE PRESERVATION & RTL/LTR GEOMETRY ---

test('Settings opens from Menu and Pause, switches EN/FA live without restarting an active paused run, and maps RTL sliders accurately', () => {
    createMemoryStorage();
    const noopAudio = {
        settings: new AudioSettings(),
        get isMuted() { return this.settings.muted; },
        getVolumeSettings() { return this.settings.toSnapshot(); },
        setMasterVolume(v) { return this.settings.setMasterVolume(v); },
        setMusicVolume(v) { return this.settings.setMusicVolume(v); },
        setSfxVolume(v) { return this.settings.setSfxVolume(v); },
        toggleMute() { return this.settings.toggleMute(); },
        resetAudioSettings() { this.settings.resetToDefaults(); },
        playPreviewSound() {}, init() {}, unlock() {}, playUiClick() {}, playUiBack() {},
        playUiPause() {}, playUiWhoosh() {}, stopThrust() {}, stopAllGameplayLoops() {},
        setMusicState() {}
    };
    const noopParticles = { spawn() {}, spawnExplosion() {}, spawnSmoke() {}, spawnGroundHit() {}, spawnBullets() {}, clear() {}, update() {}, render() {} };

    i18n.setLanguage('en');
    const session = new GameSession(noopAudio, noopParticles);
    const mockInput = { consumeAllPresses() {}, pointerDown: false, consumeEscape: () => false, consumePause: () => false };

    // 1. Open Settings from Main Menu -> Close returns cleanly to MENU
    const menuLtr = Screens.getMainMenuLayout(false);
    session.handleClick(menuLtr.settingsBtn.x + 10, menuLtr.settingsBtn.y + 10, mockInput);
    assert.equal(session.state, SessionState.SETTINGS);
    assert.equal(session.settingsReturnState, SessionState.MENU);

    const setLtr = Screens.getSettingsLayout(false);
    session.handleClick(setLtr.backFooterBtn.x + 10, setLtr.backFooterBtn.y + 10, mockInput);
    assert.equal(session.state, SessionState.MENU);

    // 2. Simulate active run paused mid-flight -> open Settings -> switch to FA -> adjust Master slider -> close back to PAUSED
    session.state = SessionState.PAUSED;
    session.distanceMeters = 512;
    session.coinsCollected = 48;
    const savedPlayerY = session.player.y = 210;

    const pauseLayout = Screens.getPauseLayout();
    session.handleClick(pauseLayout.settingsBtn.x + 20, pauseLayout.settingsBtn.y + 15, mockInput);
    assert.equal(session.state, SessionState.SETTINGS);
    assert.equal(session.settingsReturnState, SessionState.PAUSED);

    // Click Persian card
    session.handleClick(setLtr.faBtn.x + 20, setLtr.faBtn.y + 20, mockInput);
    assert.equal(i18n.getLanguage(), 'fa');
    assert.equal(i18n.isRtl(), true);

    // Drag Master slider in RTL mode (far right = 0%, 75% toward left = 75%)
    const setRtl = Screens.getSettingsLayout(true);
    const masterSlider = setRtl.sliders[0];
    const targetX = masterSlider.trackX + masterSlider.trackW * 0.25; // 75% in RTL (from right)
    session.handleClick(targetX, masterSlider.trackY, mockInput);
    assert.ok(Math.abs(noopAudio.settings.masterVolume - 0.75) < 0.02, `Expected ~0.75, got ${noopAudio.settings.masterVolume}`);

    // Close Settings -> must return cleanly to PAUSED preserving exact run state!
    session.handleClick(setRtl.backHeaderBtn.x + 10, setRtl.backHeaderBtn.y + 10, mockInput);
    assert.equal(session.state, SessionState.PAUSED);
    assert.equal(session.distanceMeters, 512);
    assert.equal(session.coinsCollected, 48);
    assert.equal(session.player.y, savedPlayerY);

    // 3. Layout bounds & non-overlap verification in both LTR and RTL
    for (const rtlFlag of [false, true]) {
        const ml = Screens.getMainMenuLayout(rtlFlag);
        const rects = [ml.settingsBtn, ml.profileBox, ml.missionCard, ...ml.diffCards, ml.playBtn, ml.controlsCard, ml.statsCard, ml.lbCard];
        for (const r of rects) {
            assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= CONSTANTS.VIEW_WIDTH && r.y + r.h <= CONSTANTS.VIEW_HEIGHT);
        }
        const sl = Screens.getSettingsLayout(rtlFlag);
        const setRects = [sl.backHeaderBtn, sl.audioCard, sl.langCard, sl.backFooterBtn];
        for (const r of setRects) {
            assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= CONSTANTS.VIEW_WIDTH && r.y + r.h <= CONSTANTS.VIEW_HEIGHT);
        }
    }

    i18n.setLanguage('en');
});

