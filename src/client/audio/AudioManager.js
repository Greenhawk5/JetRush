import { AUDIO_ASSET_MANIFEST, AUDIO_ASSET_URLS, decodeBase64ToArrayBuffer } from './AudioAssets.js';
import { AudioSettings } from './AudioSettings.js';
import { SOUND_REGISTRY, SoundCueId, PENTATONIC_SCALE_RATIOS } from './SoundRegistry.js';
import { MusicController } from './MusicController.js';

const MENU_AUDIO_KEYS = [
    'ui_click', 'ui_back', 'ui_pause', 'ui_hover', 'ui_whoosh', 'music_menu'
];

const GAMEPLAY_AUDIO_KEYS = [
    'wall_smash', 'coin_1', 'coin_2', 'jetpack_start', 'jetpack_loop', 'mg_fire_loop', 'jetpack_stop',
    'worker_pop', 'worker_trip', 'worker_bounce',
    'laser_warning', 'laser_start', 'laser_fire', 'laser_stop',
    'missile_warning', 'missile_launch', 'explosion', 'zapper_pop', 'zapper_hum',
    'player_land', 'footstep_1', 'player_hurt', 'player_slide', 'new_record', 'music_gameplay'
];

// Layered Web Audio Engine for Jet Rush v2.4.0
// Features: Bus hierarchy, limiter protection, voice limits & priority stealing,
// lazy tiered OGG SFX + seamless looping music, and zero-dependency procedural fallback.
export class AudioManager {
    constructor() {
        this.settings = new AudioSettings();
        this.ctx = null;
        this.masterGain = null;
        this.sfxGain = null;
        this.uiGain = null;
        this.musicGain = null;
        this.musicFilter = null;
        this.compressor = null;

        this.initialized = false;
        this.decodedBuffers = new Map();
        this._decodeStarted = false;
        this._wantGameplayAudio = false;
        this._gameplayAudioRequested = false;
        this._loadingAssets = new Set();
        this._noiseBuffer = null;

        // Continuous gameplay loop handles
        this.isThrusting = false;
        this._thrustStartMs = 0;
        this._thrustLoopNodes = null;
        this._laserLoopNodes = null;

        // Voice pooling & cooldown governance
        this._activeVoices = new Map(); // voiceId -> { cueId, priority, startedAt, stop }
        this._nextVoiceId = 1;
        this._maxConcurrentVoices = 24;
        this._lastTriggerMs = new Map();
        this._roundRobinIdx = new Map();

        this.musicController = new MusicController(
            () => this.ctx,
            () => this.musicGain,
            () => this.musicFilter,
            this.decodedBuffers,
            this.settings
        );
    }

    get isMuted() {
        return this.settings.muted;
    }

    set isMuted(val) {
        this.settings.setMuted(val);
    }

    init() {
        if (typeof window === 'undefined') return;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;

        if (!this.ctx) {
            try {
                this.ctx = new AudioCtx();
                this._buildBuses();
                this._noiseBuffer = this._createNoiseBuffer(1.0);
                this.initialized = true;
            } catch (e) {
                return;
            }
        }

        if (this.ctx.state === 'suspended') {
            this.ctx.resume().then(() => {
                this._applyBusGains();
                this.musicController.refreshMix();
            }).catch(() => {});
        } else {
            this._applyBusGains();
            this.musicController.refreshMix();
        }

        // Lazy audio loading: defer OGG fetches/decoding while muted or until active need
        if (!this.settings.muted && !this._decodeStarted) {
            this._decodeStarted = true;
            this._decodeKeyQueue(MENU_AUDIO_KEYS);
        }
    }

    unlock() {
        this.init();
    }

    preloadGameplayAudio() {
        this._wantGameplayAudio = true;
        if (this.settings.muted || !this.ctx) return;
        if (!this._decodeStarted) {
            this._decodeStarted = true;
            this._decodeKeyQueue(MENU_AUDIO_KEYS);
        }
        if (!this._gameplayAudioRequested) {
            this._gameplayAudioRequested = true;
            this._decodeKeyQueue(GAMEPLAY_AUDIO_KEYS);
        }
    }

    _buildBuses() {
        if (!this.ctx) return;
        // Limiter prevents digital clipping during simultaneous explosions, coins, laser & MG bursts
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-7, this.ctx.currentTime);
        this.compressor.knee.setValueAtTime(12, this.ctx.currentTime);
        this.compressor.ratio.setValueAtTime(4.5, this.ctx.currentTime);
        this.compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
        this.compressor.release.setValueAtTime(0.14, this.ctx.currentTime);
        this.compressor.connect(this.ctx.destination);

        this.masterGain = this.ctx.createGain();
        this.masterGain.connect(this.compressor);

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.connect(this.masterGain);

        this.uiGain = this.ctx.createGain();
        this.uiGain.connect(this.masterGain);

        this.musicGain = this.ctx.createGain();
        this.musicGain.connect(this.masterGain);

        this.musicFilter = this.ctx.createBiquadFilter();
        this.musicFilter.type = 'lowpass';
        this.musicFilter.frequency.setValueAtTime(18000, this.ctx.currentTime);
        this.musicFilter.Q.setValueAtTime(0.7, this.ctx.currentTime);
        this.musicFilter.connect(this.musicGain);

        this._applyBusGains();
    }

    _applyBusGains() {
        if (!this.ctx || !this.masterGain) return;
        const now = this.ctx.currentTime;
        const master = this.settings.getEffectiveMasterGain();
        this.masterGain.gain.setTargetAtTime(master, now, 0.02);
        this.sfxGain.gain.setTargetAtTime(this.settings.sfxVolume, now, 0.02);
        // Ensure Sound Effects slider (0..100%) controls ALL non-music sounds including UI
        this.uiGain.gain.setTargetAtTime(this.settings.sfxVolume, now, 0.02);
        this.musicController.refreshMix();
    }

    _createNoiseBuffer(seconds = 1.0) {
        if (!this.ctx || typeof this.ctx.createBuffer !== 'function') return null;
        const sr = this.ctx.sampleRate || 44100;
        const len = Math.floor(sr * seconds);
        const buf = this.ctx.createBuffer(1, len, sr);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
            data[i] = Math.random() * 2 - 1;
        }
        return buf;
    }

    async _loadAndDecodeSingleAsset(key) {
        if (!this.ctx || typeof this.ctx.decodeAudioData !== 'function') return;
        if (this.decodedBuffers.has(key) || this._loadingAssets.has(key)) return;
        this._loadingAssets.add(key);
        try {
            let arrayBuf = null;
            const inlineB64 = AUDIO_ASSET_MANIFEST && AUDIO_ASSET_MANIFEST[key];
            if (inlineB64) {
                arrayBuf = decodeBase64ToArrayBuffer(inlineB64);
            } else if (AUDIO_ASSET_URLS && AUDIO_ASSET_URLS[key] && typeof fetch === 'function') {
                const resp = await fetch(AUDIO_ASSET_URLS[key], { cache: 'force-cache' });
                if (!resp || !resp.ok) return;
                arrayBuf = await resp.arrayBuffer();
            }
            if (!arrayBuf || !this.ctx) return;
            const audioBuf = await this.ctx.decodeAudioData(arrayBuf);
            this.decodedBuffers.set(key, audioBuf);
            this.musicController.onAssetDecoded(key);
        } catch (e) {
            // Procedural fallback handles this cue cleanly if asset or OGG decode is unavailable
        } finally {
            this._loadingAssets.delete(key);
        }
    }

    async _decodeKeyQueue(keys) {
        if (!this.ctx || typeof this.ctx.decodeAudioData !== 'function') return;
        const queue = keys.slice();
        const workerCount = Math.min(3, queue.length);
        const runWorker = async () => {
            while (queue.length > 0 && !this.settings.muted && this.ctx) {
                const key = queue.shift();
                await this._loadAndDecodeSingleAsset(key);
                await new Promise(resolve => {
                    const t = setTimeout(resolve, 4);
                    if (t && typeof t.unref === 'function') t.unref();
                });
            }
        };
        await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    }

    async _decodeAssetsProgressively() {
        if (!this.settings.muted) {
            this._decodeStarted = true;
            await this._decodeKeyQueue([...MENU_AUDIO_KEYS, ...GAMEPLAY_AUDIO_KEYS]);
        }
    }

    // --- Public Volume & Mute Controls ---
    setMuted(muted) {
        const nextMuted = this.settings.setMuted(muted);
        if (nextMuted) {
            this.stopAllGameplayLoops();
        } else if (this.ctx) {
            this._decodeStarted = true;
            this._decodeKeyQueue(MENU_AUDIO_KEYS);
            if (this._wantGameplayAudio) {
                this._gameplayAudioRequested = true;
                this._decodeKeyQueue(GAMEPLAY_AUDIO_KEYS);
            }
        }
        this._applyBusGains();
        return nextMuted;
    }

    toggleMute() {
        return this.setMuted(!this.settings.muted);
    }

    setMasterVolume(v) {
        const res = this.settings.setMasterVolume(v);
        this._applyBusGains();
        return res;
    }

    setSfxVolume(v) {
        const res = this.settings.setSfxVolume(v);
        this._applyBusGains();
        return res;
    }

    setMusicVolume(v) {
        const res = this.settings.setMusicVolume(v);
        this._applyBusGains();
        return res;
    }

    getVolumeSettings() {
        return this.settings.toSnapshot();
    }

    resetAudioSettings() {
        this.settings.resetToDefaults();
        this._applyBusGains();
        return this.settings.toSnapshot();
    }

    playPreviewSound() {
        this.unlock();
        if (this.settings.muted || this.settings.masterVolume <= 0 || this.settings.sfxVolume <= 0) {
            return null;
        }
        return this.playCoin(2);
    }

    setMusicState(state) {
        this.musicController.setState(state);
    }

    // --- Core Voice Management & Cue Triggering ---
    _getNowMs() {
        return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    }

    _getBusNode(busName) {
        if (busName === 'ui') return this.uiGain;
        if (busName === 'music') return this.musicGain;
        return this.sfxGain;
    }

    _evictVoicesIfNeeded(cueId, cue) {
        const sameCueVoices = [];
        for (const [vid, v] of this._activeVoices.entries()) {
            if (v.cueId === cueId) sameCueVoices.push([vid, v]);
        }
        if (cue.maxVoices && sameCueVoices.length >= cue.maxVoices) {
            sameCueVoices.sort((a, b) => a[1].startedAt - b[1].startedAt);
            const [oldestId, oldest] = sameCueVoices[0];
            this._activeVoices.delete(oldestId);
            if (oldest.stop) oldest.stop();
        }

        if (this._activeVoices.size >= this._maxConcurrentVoices) {
            let lowestEntry = null;
            for (const entry of this._activeVoices.entries()) {
                if (!lowestEntry || entry[1].priority < lowestEntry[1].priority ||
                    (entry[1].priority === lowestEntry[1].priority && entry[1].startedAt < lowestEntry[1].startedAt)) {
                    lowestEntry = entry;
                }
            }
            if (lowestEntry && lowestEntry[1].priority <= (cue.priority || 5)) {
                this._activeVoices.delete(lowestEntry[0]);
                if (lowestEntry[1].stop) lowestEntry[1].stop();
            } else {
                return false;
            }
        }
        return true;
    }

    _registerVoice(cueId, priority, stopFn) {
        const id = this._nextVoiceId++;
        this._activeVoices.set(id, {
            cueId,
            priority,
            startedAt: this._getNowMs(),
            stop: stopFn
        });
        return id;
    }

    _releaseVoice(voiceId) {
        this._activeVoices.delete(voiceId);
    }

    playCue(cueId, opts = {}) {
        const cue = SOUND_REGISTRY[cueId];
        if (!cue || this.settings.muted || !this.ctx || this.ctx.state !== 'running') {
            return null;
        }

        const nowMs = this._getNowMs();
        if (cue.cooldownMs) {
            const last = this._lastTriggerMs.get(cueId);
            if (last !== undefined && nowMs - last < cue.cooldownMs) return null;
        }

        if (!this._evictVoicesIfNeeded(cueId, cue)) return null;
        this._lastTriggerMs.set(cueId, nowMs);

        const busNode = this._getBusNode(cue.bus);
        if (!busNode) return null;

        const basePitch = (cue.pitchMin || 1.0) + Math.random() * ((cue.pitchMax || 1.0) - (cue.pitchMin || 1.0));
        const pitch = basePitch * (opts.pitchMultiplier || 1.0);
        const gain = Math.max(0.001, (cue.gain || 0.5) * (opts.gainScale ?? 1.0));

        // Pick an asset buffer if decoded
        let chosenBuffer = null;
        if (cue.assets && cue.assets.length > 0) {
            const rr = this._roundRobinIdx.get(cueId) || 0;
            this._roundRobinIdx.set(cueId, rr + 1);
            const primaryKey = cue.assets[rr % cue.assets.length];
            chosenBuffer = this.decodedBuffers.get(primaryKey) || null;
            if (!chosenBuffer && cue.assets.length > 1) {
                for (const alt of cue.assets) {
                    if (this.decodedBuffers.has(alt)) {
                        chosenBuffer = this.decodedBuffers.get(alt);
                        break;
                    }
                }
            }
        }

        if (chosenBuffer) {
            return this._playBufferVoice(cueId, cue, chosenBuffer, busNode, gain, pitch, !!opts.loop);
        }
        return this._playSynthCue(cueId, cue, busNode, gain, pitch, opts);
    }

    _playBufferVoice(cueId, cue, buffer, busNode, gainValue, pitch, loop = false) {
        try {
            const now = this.ctx.currentTime;
            const src = this.ctx.createBufferSource();
            src.buffer = buffer;
            src.playbackRate.setValueAtTime(Math.max(0.25, Math.min(4.0, pitch)), now);
            src.loop = loop;

            const vGain = this.ctx.createGain();
            vGain.gain.setValueAtTime(0.0001, now);
            vGain.gain.linearRampToValueAtTime(gainValue, now + 0.006);

            src.connect(vGain);
            vGain.connect(busNode);

            let stopped = false;
            const voiceId = this._registerVoice(cueId, cue.priority || 5, () => {
                if (stopped) return;
                stopped = true;
                try {
                    const t = this.ctx.currentTime;
                    vGain.gain.cancelScheduledValues(t);
                    vGain.gain.setValueAtTime(vGain.gain.value || gainValue, t);
                    vGain.gain.linearRampToValueAtTime(0.0001, t + 0.02);
                    src.stop(t + 0.025);
                } catch (e) {}
            });

            src.onended = () => {
                stopped = true;
                this._releaseVoice(voiceId);
            };
            src.start(now);
            return { voiceId, source: src, gainNode: vGain };
        } catch (e) {
            return null;
        }
    }

    // --- Procedural Synth Fallback & Custom Expressive Cues ---
    _playSynthCue(cueId, cue, busNode, gainValue, pitch, opts = {}) {
        const now = this.ctx.currentTime;
        const dur = opts.duration || 0.25;
        let stopFn = () => {};
        const voiceId = this._registerVoice(cueId, cue.priority || 5, () => stopFn());

        try {
            if (cue.synth === 'coin_pickup') {
                const f = 987.77 * pitch;
                const osc = this.ctx.createOscillator();
                const shimmer = this.ctx.createOscillator();
                const g = this.ctx.createGain();
                osc.type = 'sine';
                shimmer.type = 'triangle';
                osc.frequency.setValueAtTime(f, now);
                osc.frequency.setValueAtTime(f * 1.334, now + 0.055);
                shimmer.frequency.setValueAtTime(f * 2.0, now);
                shimmer.frequency.setValueAtTime(f * 2.668, now + 0.055);
                g.gain.setValueAtTime(0.001, now);
                g.gain.linearRampToValueAtTime(gainValue * 0.45, now + 0.008);
                g.gain.exponentialRampToValueAtTime(0.0008, now + 0.19);
                osc.connect(g);
                shimmer.connect(g);
                g.connect(busNode);
                osc.start(now);
                shimmer.start(now);
                osc.stop(now + 0.20);
                shimmer.stop(now + 0.20);
                osc.onended = () => this._releaseVoice(voiceId);
                stopFn = () => { try { osc.stop(); shimmer.stop(); } catch {} };
                return { voiceId };
            }

            if (cue.synth === 'scientist_panic') {
                // Comic two-formant startled vocal yelp ("Wah!" / "Hup!")
                const osc = this.ctx.createOscillator();
                const formant = this.ctx.createBiquadFilter();
                const g = this.ctx.createGain();
                osc.type = 'sawtooth';
                const baseHz = 360 * pitch;
                osc.frequency.setValueAtTime(baseHz, now);
                osc.frequency.exponentialRampToValueAtTime(baseHz * 1.95, now + 0.07);
                osc.frequency.exponentialRampToValueAtTime(baseHz * 1.25, now + 0.20);
                formant.type = 'bandpass';
                formant.frequency.setValueAtTime(1050 * pitch, now);
                formant.Q.setValueAtTime(3.2, now);
                g.gain.setValueAtTime(0.001, now);
                g.gain.linearRampToValueAtTime(gainValue * 0.7, now + 0.015);
                g.gain.exponentialRampToValueAtTime(0.0008, now + 0.21);
                osc.connect(formant);
                formant.connect(g);
                g.connect(busNode);
                osc.start(now);
                osc.stop(now + 0.22);
                osc.onended = () => this._releaseVoice(voiceId);
                stopFn = () => { try { osc.stop(); } catch {} };
                return { voiceId };
            }

            if (cue.synth === 'bullet_ground_hit') {
                const osc = this.ctx.createOscillator();
                const g = this.ctx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(2100 * pitch, now);
                osc.frequency.exponentialRampToValueAtTime(750 * pitch, now + 0.035);
                g.gain.setValueAtTime(gainValue * 0.5, now);
                g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
                osc.connect(g);
                g.connect(busNode);
                osc.start(now);
                osc.stop(now + 0.045);
                osc.onended = () => this._releaseVoice(voiceId);
                stopFn = () => { try { osc.stop(); } catch {} };
                return { voiceId };
            }

            if (cue.synth === 'wall_smash') {
                // Multi-layered concrete breach + glass/debris crackle + sub punch
                const noise = this.ctx.createBufferSource();
                noise.buffer = this._noiseBuffer;
                const filt = this.ctx.createBiquadFilter();
                const g = this.ctx.createGain();
                filt.type = 'bandpass';
                filt.frequency.setValueAtTime(1900 * pitch, now);
                filt.frequency.exponentialRampToValueAtTime(220 * pitch, now + 0.48);
                filt.Q.setValueAtTime(0.85, now);
                g.gain.setValueAtTime(gainValue * 0.92, now);
                g.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
                noise.connect(filt);
                filt.connect(g);
                g.connect(busNode);
                noise.start(now);
                noise.stop(now + 0.54);

                const subOsc = this.ctx.createOscillator();
                const subGain = this.ctx.createGain();
                subOsc.type = 'triangle';
                subOsc.frequency.setValueAtTime(145 * pitch, now);
                subOsc.frequency.exponentialRampToValueAtTime(38, now + 0.30);
                subGain.gain.setValueAtTime(gainValue * 0.65, now);
                subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
                subOsc.connect(subGain);
                subGain.connect(busNode);
                subOsc.start(now);
                subOsc.stop(now + 0.34);

                noise.onended = () => this._releaseVoice(voiceId);
                stopFn = () => { try { noise.stop(); subOsc.stop(); } catch {} };
                return { voiceId };
            }

            if (cue.synth === 'explosion' || cue.synth === 'zapper_buzz' || cue.synth === 'player_slide') {
                const noise = this.ctx.createBufferSource();
                noise.buffer = this._noiseBuffer;
                const filt = this.ctx.createBiquadFilter();
                const g = this.ctx.createGain();
                const length = cue.synth === 'explosion' ? 0.55 : cue.synth === 'zapper_buzz' ? 0.36 : 0.22;
                filt.type = cue.synth === 'zapper_buzz' ? 'bandpass' : 'lowpass';
                filt.frequency.setValueAtTime(cue.synth === 'zapper_buzz' ? 1400 : 750, now);
                filt.frequency.exponentialRampToValueAtTime(cue.synth === 'zapper_buzz' ? 320 : 85, now + length);
                g.gain.setValueAtTime(gainValue, now);
                g.gain.exponentialRampToValueAtTime(0.001, now + length);
                noise.connect(filt);
                filt.connect(g);
                g.connect(busNode);
                noise.start(now);
                noise.stop(now + length + 0.01);
                noise.onended = () => this._releaseVoice(voiceId);
                stopFn = () => { try { noise.stop(); } catch {} };
                return { voiceId };
            }

            // Crisp melodic / pitch-envelope synth for remaining UI, weapon & hazard fallbacks
            const osc = this.ctx.createOscillator();
            const g = this.ctx.createGain();
            let fStart = 520, fEnd = 280, len = 0.14, wave = 'triangle';
            if (cue.synth === 'missile_warning') { fStart = 1280; fEnd = 1020; len = 0.14; wave = 'square'; }
            else if (cue.synth === 'laser_warning') { fStart = 280; fEnd = 1240; len = 0.70; wave = 'sawtooth'; }
            else if (cue.synth === 'laser_start') { fStart = 680; fEnd = 140; len = 0.25; wave = 'sawtooth'; }
            else if (cue.synth === 'ui_click') { fStart = 760; fEnd = 980; len = 0.06; wave = 'triangle'; }
            else if (cue.synth === 'ui_back') { fStart = 520; fEnd = 330; len = 0.08; wave = 'triangle'; }
            else if (cue.synth === 'ui_hover') { fStart = 920; fEnd = 960; len = 0.03; wave = 'sine'; }
            else if (cue.synth === 'ui_pause') { fStart = 620; fEnd = 420; len = 0.11; wave = 'triangle'; }
            else if (cue.synth === 'new_record') { fStart = 523.25; fEnd = 1046.5; len = 0.45; wave = 'triangle'; }
            else if (cue.synth === 'scientist_hit') { fStart = 390; fEnd = 135; len = 0.14; wave = 'square'; }
            else if (cue.synth === 'scientist_bounce' || cue.synth === 'scientist_trip' || cue.synth === 'player_land' || cue.synth === 'footstep') {
                fStart = 175 * pitch; fEnd = 68; len = 0.075; wave = 'sine';
            } else if (cue.synth === 'powerup_activate') {
                fStart = opts.powerUpId === 'time_dilation' ? 680 : 480;
                fEnd = opts.powerUpId === 'time_dilation' ? 320 : 1280;
                len = 0.24; wave = 'triangle';
            } else if (cue.synth === 'powerup_expire') {
                fStart = 720; fEnd = 240; len = 0.22; wave = 'sine';
            } else if (cue.synth === 'shield_activate') {
                fStart = 360; fEnd = 960; len = 0.28; wave = 'sine';
            } else if (cue.synth === 'shield_hit') {
                fStart = 1320; fEnd = 190; len = 0.26; wave = 'sawtooth';
            } else if (cue.synth === 'vehicle_enter') {
                fStart = 190; fEnd = 820; len = 0.34; wave = 'sawtooth';
            } else if (cue.synth === 'vehicle_action') {
                const act = opts.action || 'jump';
                if (act === 'deflect') { fStart = 1540; fEnd = 480; len = 0.16; wave = 'square'; }
                else if (act === 'stomp') { fStart = 160; fEnd = 42; len = 0.22; wave = 'triangle'; }
                else if (act === 'flap') { fStart = 340; fEnd = 690; len = 0.10; wave = 'sine'; }
                else if (act === 'arm_raise') { fStart = 240; fEnd = 490; len = 0.14; wave = 'sawtooth'; }
                else if (act === 'armor_hit') { fStart = 420; fEnd = 95; len = 0.20; wave = 'square'; }
                else { fStart = 220; fEnd = 520; len = 0.13; wave = 'triangle'; }
            } else if (cue.synth === 'vehicle_weapon') {
                if (opts.vehicleId === 'mr_cuddles') { fStart = 320; fEnd = 110; len = 0.11; wave = 'sawtooth'; }
                else { fStart = 240; fEnd = 65; len = 0.15; wave = 'square'; }
            } else if (cue.synth === 'weapon_shot') {
                const wq = opts.shotCue || 'weapon_laser';
                if (wq === 'weapon_laser') { fStart = 1480; fEnd = 460; len = 0.075; wave = 'sawtooth'; }
                else if (wq === 'weapon_cryo') { fStart = 1850; fEnd = 1120; len = 0.07; wave = 'sine'; }
                else if (wq === 'weapon_thunder') { fStart = 1120; fEnd = 290; len = 0.08; wave = 'square'; }
                else if (wq === 'weapon_plasma') { fStart = 640; fEnd = 260; len = 0.10; wave = 'triangle'; }
                else if (wq === 'weapon_flame') { fStart = 290; fEnd = 130; len = 0.09; wave = 'sawtooth'; }
                else if (wq === 'weapon_quantum') { fStart = 880; fEnd = 1560; len = 0.09; wave = 'sine'; }
                else if (wq === 'weapon_heavy') { fStart = 210; fEnd = 75; len = 0.11; wave = 'square'; }
                else { fStart = 960; fEnd = 640; len = 0.07; wave = 'triangle'; }
            }
            osc.type = wave;
            osc.frequency.setValueAtTime(fStart * pitch, now);
            osc.frequency.exponentialRampToValueAtTime(Math.max(40, fEnd * pitch), now + len);
            g.gain.setValueAtTime(0.001, now);
            g.gain.linearRampToValueAtTime(gainValue * 0.42, now + 0.008);
            g.gain.exponentialRampToValueAtTime(0.0008, now + len);
            osc.connect(g);
            g.connect(busNode);
            osc.start(now);
            osc.stop(now + len + 0.01);
            osc.onended = () => this._releaseVoice(voiceId);
            stopFn = () => { try { osc.stop(); } catch {} };
            return { voiceId };
        } catch (e) {
            this._releaseVoice(voiceId);
            return null;
        }
    }

    // --- Layered Jetpack + Weapon Thrust Control ---
    startThrust(soundProfile = 'mg_classic') {
        if (this.isThrusting || this.settings.muted || !this.ctx || this.ctx.state !== 'running') return;
        this.isThrusting = true;
        this._thrustStartMs = this._getNowMs();

        // Layer 1: Ignition punch transient
        this.playCue(SoundCueId.JETPACK_START);

        const now = this.ctx.currentTime;
        const loopGain = this.ctx.createGain();
        loopGain.gain.setValueAtTime(0.0001, now);
        loopGain.gain.linearRampToValueAtTime(1.0, now + 0.032);
        loopGain.connect(this.sfxGain);

        const activeSources = [];
        const jetBuf = this.decodedBuffers.get('jetpack_loop');
        const mgBuf = this.decodedBuffers.get('mg_fire_loop');
        const isClassicMg = (!soundProfile || soundProfile === 'mg_classic');
        const jetPitch = soundProfile === 'laser_pulse' ? 1.32
            : soundProfile === 'cryo_shard' ? 1.22
            : soundProfile === 'quantum_phase' ? 1.28
            : soundProfile === 'plasma_orb' ? 0.88
            : soundProfile === 'heavy_flak' ? 0.82
            : soundProfile === 'flame_stream' ? 0.90
            : 1.0;

        if (jetBuf) {
            const jSrc = this.ctx.createBufferSource();
            jSrc.buffer = jetBuf;
            jSrc.loop = true;
            jSrc.playbackRate.setValueAtTime(jetPitch, now);
            const jg = this.ctx.createGain();
            jg.gain.setValueAtTime(SOUND_REGISTRY[SoundCueId.JETPACK_LOOP].gain, now);
            jSrc.connect(jg);
            jg.connect(loopGain);
            jSrc.start(now);
            activeSources.push(jSrc);
        } else if (this._noiseBuffer) {
            // Layered synth turbine noise fallback
            const nSrc = this.ctx.createBufferSource();
            nSrc.buffer = this._noiseBuffer;
            nSrc.loop = true;
            const lp = this.ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.setValueAtTime(420 * jetPitch, now);
            const jg = this.ctx.createGain();
            jg.gain.setValueAtTime(0.16, now);
            nSrc.connect(lp);
            lp.connect(jg);
            jg.connect(loopGain);
            nSrc.start(now);
            activeSources.push(nSrc);
        }

        if (isClassicMg && mgBuf) {
            // Layer 2: Restored v1.9.1 machine-gun rapid firing percussion loop (Standard & Legacy MG)
            const mSrc = this.ctx.createBufferSource();
            mSrc.buffer = mgBuf;
            mSrc.loop = true;
            const mg = this.ctx.createGain();
            mg.gain.setValueAtTime(SOUND_REGISTRY[SoundCueId.MG_FIRE_LOOP].gain, now);
            mSrc.connect(mg);
            mg.connect(loopGain);
            mSrc.start(now);
            activeSources.push(mSrc);
        } else if (isClassicMg && this._noiseBuffer) {
            const pulseOsc = this.ctx.createOscillator();
            pulseOsc.type = 'sawtooth';
            pulseOsc.frequency.setValueAtTime(95, now);
            const mg = this.ctx.createGain();
            mg.gain.setValueAtTime(0.08, now);
            pulseOsc.connect(mg);
            mg.connect(loopGain);
            pulseOsc.start(now);
            activeSources.push(pulseOsc);
        }

        this._thrustLoopNodes = { loopGain, activeSources };
    }

    playPowerUpActivate(powerUpId) {
        this.playCue(SoundCueId.POWERUP_ACTIVATE, { powerUpId });
    }
    playPowerUpExpire(powerUpId) {
        this.playCue(SoundCueId.POWERUP_EXPIRE, { powerUpId });
    }
    playShieldActivate() {
        this.playCue(SoundCueId.SHIELD_ACTIVATE);
    }
    playShieldHit() {
        this.playCue(SoundCueId.SHIELD_HIT);
    }
    playVehicleEnter(vehicleId) {
        this.playCue(SoundCueId.VEHICLE_ENTER, { vehicleId });
    }
    playVehicleDestroy(vehicleId) {
        this.playCue(SoundCueId.VEHICLE_DESTROY, { vehicleId });
    }
    playVehicleAction(vehicleId, action) {
        this.playCue(SoundCueId.VEHICLE_ACTION, { vehicleId, action });
    }
    playVehicleWeapon(vehicleId) {
        this.playCue(SoundCueId.VEHICLE_WEAPON, { vehicleId });
    }
    playJetpackWeaponShot(shotCue) {
        this.playCue(SoundCueId.WEAPON_SHOT, { shotCue });
    }

    stopThrust() {
        const wasThrusting = this.isThrusting;
        this.isThrusting = false;

        if (this._thrustLoopNodes && this.ctx) {
            const { loopGain, activeSources } = this._thrustLoopNodes;
            this._thrustLoopNodes = null;
            try {
                const now = this.ctx.currentTime;
                loopGain.gain.cancelScheduledValues(now);
                loopGain.gain.setValueAtTime(loopGain.gain.value || 0.8, now);
                loopGain.gain.linearRampToValueAtTime(0.0001, now + 0.045);
                for (const s of activeSources) {
                    try { s.stop(now + 0.055); } catch (e) {}
                }
            } catch (e) {}
        }

        if (wasThrusting && this._getNowMs() - this._thrustStartMs >= 50) {
            this.playCue(SoundCueId.JETPACK_STOP);
        }
    }

    startLaserBeam() {
        if (this._laserLoopNodes || this.settings.muted || !this.ctx || this.ctx.state !== 'running') return;
        this.playCue(SoundCueId.LASER_START);

        const fireBuf = this.decodedBuffers.get('laser_fire');
        if (fireBuf) {
            const now = this.ctx.currentTime;
            const src = this.ctx.createBufferSource();
            src.buffer = fireBuf;
            src.loop = true;
            const lg = this.ctx.createGain();
            lg.gain.setValueAtTime(0.0001, now);
            lg.gain.linearRampToValueAtTime(SOUND_REGISTRY[SoundCueId.LASER_FIRE].gain, now + 0.04);
            src.connect(lg);
            lg.connect(this.sfxGain);
            src.start(now);
            this._laserLoopNodes = { src, lg };
        }
    }

    stopLaserBeam() {
        if (this._laserLoopNodes && this.ctx) {
            const { src, lg } = this._laserLoopNodes;
            this._laserLoopNodes = null;
            try {
                const now = this.ctx.currentTime;
                lg.gain.cancelScheduledValues(now);
                lg.gain.setValueAtTime(lg.gain.value || 0.4, now);
                lg.gain.linearRampToValueAtTime(0.0001, now + 0.06);
                src.stop(now + 0.07);
                this.playCue(SoundCueId.LASER_STOP);
            } catch (e) {}
        }
    }

    stopAllGameplayLoops() {
        this.isThrusting = false;
        if (this._thrustLoopNodes && this.ctx) {
            const { loopGain, activeSources } = this._thrustLoopNodes;
            this._thrustLoopNodes = null;
            try {
                const now = this.ctx.currentTime;
                loopGain.gain.cancelScheduledValues(now);
                loopGain.gain.linearRampToValueAtTime(0.0001, now + 0.03);
                for (const s of activeSources) { try { s.stop(now + 0.04); } catch (e) {} }
            } catch (e) {}
        }
        if (this._laserLoopNodes && this.ctx) {
            const { src, lg } = this._laserLoopNodes;
            this._laserLoopNodes = null;
            try {
                const now = this.ctx.currentTime;
                lg.gain.cancelScheduledValues(now);
                lg.gain.linearRampToValueAtTime(0.0001, now + 0.03);
                src.stop(now + 0.04);
            } catch (e) {}
        }
    }

    // --- Gameplay, Hazard, NPC & UI Cue Methods ---
    playCoin(comboIndex = 0) {
        const idx = Math.max(0, Math.min(PENTATONIC_SCALE_RATIOS.length - 1, Math.floor(comboIndex)));
        const pitchMult = PENTATONIC_SCALE_RATIOS[idx];
        return this.playCue(SoundCueId.COIN_PICKUP, { pitchMultiplier: pitchMult });
    }

    playFootstep() { return this.playCue(SoundCueId.FOOTSTEP); }
    playPlayerLand() { return this.playCue(SoundCueId.PLAYER_LAND); }
    playBulletGroundHit() { return this.playCue(SoundCueId.BULLET_GROUND_HIT); }

    playMissileWarning() { return this.playCue(SoundCueId.MISSILE_WARNING); }
    playMissileLaunch() { return this.playCue(SoundCueId.MISSILE_LAUNCH); }
    playZapperBuzz() { return this.playCue(SoundCueId.ZAPPER_BUZZ); }
    playExplosion() { return this.playCue(SoundCueId.EXPLOSION); }
    playWallSmash() { return this.playCue(SoundCueId.WALL_SMASH); }
    playLaserCharge() { return this.playCue(SoundCueId.LASER_WARNING); }
    playLaserStart() { return this.startLaserBeam(); }
    playLaserStop() { return this.stopLaserBeam(); }

    playPlayerHurt() { return this.playCue(SoundCueId.PLAYER_HURT); }
    playPlayerSlide() { return this.playCue(SoundCueId.PLAYER_SLIDE); }
    playNewRecord() { return this.playCue(SoundCueId.NEW_RECORD); }

    playScientistPanic() { return this.playCue(SoundCueId.SCIENTIST_PANIC); }
    playScientistTrip() { return this.playCue(SoundCueId.SCIENTIST_TRIP); }
    playScientistHit() { return this.playCue(SoundCueId.SCIENTIST_HIT); }
    playScientistBounce() { return this.playCue(SoundCueId.SCIENTIST_BOUNCE); }

    playUiClick() { return this.playCue(SoundCueId.UI_CLICK); }
    playUiBack() { return this.playCue(SoundCueId.UI_BACK); }
    playUiHover() { return this.playCue(SoundCueId.UI_HOVER); }
    playUiPause() { return this.playCue(SoundCueId.UI_PAUSE); }
    playUiWhoosh() { return this.playCue(SoundCueId.UI_WHOOSH); }

    getActiveVoiceCount() {
        return this._activeVoices.size;
    }

    getDiagnostics() {
        const totalAssets = Math.max(
            AUDIO_ASSET_MANIFEST ? Object.keys(AUDIO_ASSET_MANIFEST).length : 0,
            AUDIO_ASSET_URLS ? Object.keys(AUDIO_ASSET_URLS).length : 0
        );
        return {
            initialized: this.initialized,
            contextState: this.ctx ? this.ctx.state : 'uninitialized',
            decodedCount: this.decodedBuffers.size,
            totalAssets,
            activeVoices: this._activeVoices.size,
            isThrusting: this.isThrusting,
            settings: this.settings.toSnapshot(),
            music: this.musicController.getStateSnapshot()
        };
    }
}

