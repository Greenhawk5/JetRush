import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUDIO_ASSET_MANIFEST, decodeBase64ToArrayBuffer } from '../src/client/audio/AudioAssets.js';
import { AudioSettings } from '../src/client/audio/AudioSettings.js';
import { SOUND_REGISTRY, SoundCueId, PENTATONIC_SCALE_RATIOS } from '../src/client/audio/SoundRegistry.js';
import { AudioManager } from '../src/client/audio/AudioManager.js';

function installMockStorage() {
    const map = new Map();
    globalThis.localStorage = {
        getItem: k => map.get(k) ?? null,
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: k => map.delete(k),
        clear: () => map.clear()
    };
    return map;
}

function createMockAudioEnv() {
    const createdSources = [];
    const createdOscs = [];
    const fakeGainParam = () => ({
        value: 1,
        setValueAtTime(v) { this.value = v; },
        linearRampToValueAtTime(v) { this.value = v; },
        exponentialRampToValueAtTime(v) { this.value = v; },
        setTargetAtTime(v) { this.value = v; },
        cancelScheduledValues() {}
    });
    class MockAudioContext {
        constructor() {
            this.state = 'running';
            this.currentTime = 1.0;
            this.sampleRate = 44100;
            this.destination = { node: 'dest' };
        }
        resume() { return Promise.resolve(); }
        createGain() { return { gain: fakeGainParam(), connect() {} }; }
        createDynamicsCompressor() {
            return {
                threshold: fakeGainParam(), knee: fakeGainParam(), ratio: fakeGainParam(),
                attack: fakeGainParam(), release: fakeGainParam(), connect() {}
            };
        }
        createBiquadFilter() {
            return { type: 'lowpass', frequency: fakeGainParam(), Q: fakeGainParam(), connect() {} };
        }
        createBuffer(ch, len, sr) {
            const arrs = Array.from({ length: ch }, () => new Float32Array(len));
            return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: i => arrs[i] };
        }
        createBufferSource() {
            const node = {
                buffer: null, loop: false, playbackRate: fakeGainParam(), onended: null,
                started: false, stopped: false,
                connect() {}, start() { this.started = true; },
                stop() { this.stopped = true; if (this.onended) this.onended(); }
            };
            createdSources.push(node);
            return node;
        }
        createOscillator() {
            const osc = {
                type: 'sine', frequency: fakeGainParam(), onended: null, stopped: false,
                connect() {}, start() {}, stop() { this.stopped = true; if (this.onended) this.onended(); }
            };
            createdOscs.push(osc);
            return osc;
        }
        async decodeAudioData(buf) {
            return this.createBuffer(1, 4410, 44100);
        }
    }
    return { MockAudioContext, createdSources, createdOscs };
}

test('Phase B: AudioAssets manifest contains 31 valid OggS Vorbis base64 payloads', () => {
    const keys = Object.keys(AUDIO_ASSET_MANIFEST);
    assert.equal(keys.length, 31, 'Expected 29 SFX + 2 music tracks');
    for (const k of keys) {
        const ab = decodeBase64ToArrayBuffer(AUDIO_ASSET_MANIFEST[k]);
        const hdr = Buffer.from(ab).subarray(0, 4).toString('ascii');
        assert.equal(hdr, 'OggS', `Asset ${k} must begin with valid OggS container signature`);
    }
});

test('Phase B: AudioSettings clamps bounds, computes bus gains, and persists to Storage', () => {
    installMockStorage();
    const s = new AudioSettings();
    s.setMasterVolume(1.5);
    assert.equal(s.masterVolume, 1.0);
    s.setSfxVolume(-0.2);
    assert.equal(s.sfxVolume, 0);
    s.setMusicVolume(0.6);
    assert.equal(s.musicVolume, 0.6);
    s.setMuted(true);
    assert.equal(s.getEffectiveMasterGain(), 0);
    assert.equal(s.getEffectiveMusicGain(), 0);
    s.setMuted(false);
    assert.equal(s.getEffectiveMusicGain(), 0.6);

    const s2 = new AudioSettings();
    assert.equal(s2.musicVolume, 0.6);
    assert.equal(s2.muted, false);
});

test('Phase B: SoundRegistry pentatonic scale is strictly ascending and covers all cues', () => {
    for (let i = 1; i < PENTATONIC_SCALE_RATIOS.length; i++) {
        assert.ok(PENTATONIC_SCALE_RATIOS[i] > PENTATONIC_SCALE_RATIOS[i - 1]);
    }
    for (const cueId of Object.values(SoundCueId)) {
        assert.ok(SOUND_REGISTRY[cueId], `Missing cue definition for ${cueId}`);
    }
});

test('Phase B: AudioManager layers jetpack + MG thrust, enforces voice limits, and cleanly stops on pause/mute', async () => {
    installMockStorage();
    const { MockAudioContext, createdSources } = createMockAudioEnv();
    globalThis.window = { AudioContext: MockAudioContext };

    const audio = new AudioManager();
    audio.init();
    assert.equal(audio.initialized, true);

    // Seed decoded loop buffers directly to verify OGG layered buffer playback deterministically
    const dummyBuf = audio.ctx.createBuffer(1, 22050, 44100);
    audio.decodedBuffers.set('jetpack_start', dummyBuf);
    audio.decodedBuffers.set('jetpack_loop', dummyBuf);
    audio.decodedBuffers.set('mg_fire_loop', dummyBuf);
    audio.decodedBuffers.set('jetpack_stop', dummyBuf);
    audio.decodedBuffers.set('coin_1', dummyBuf);
    audio.decodedBuffers.set('coin_2', dummyBuf);
    audio.decodedBuffers.set('music_gameplay', dummyBuf);
    audio.decodedBuffers.set('music_menu', dummyBuf);

    // Music state transitions + pause lowpass ducking
    audio.setMusicState('menu');
    assert.equal(audio.musicController.activeTrackKey, 'music_menu');
    audio.setMusicState('gameplay');
    assert.equal(audio.musicController.activeTrackKey, 'music_gameplay');
    audio.setMusicState('paused');
    assert.equal(audio.musicFilter.frequency.value, 680);
    audio.setMusicState('gameplay');
    assert.equal(audio.musicFilter.frequency.value, 18000);

    // Layered Thrust Start (idempotent) -> ignition + turbine loop + MG fire loop
    const beforeCount = createdSources.length;
    audio.startThrust();
    audio.startThrust(); // Second call must not duplicate loops
    assert.equal(audio.isThrusting, true);
    assert.equal(createdSources.length - beforeCount, 3, 'Must start jetpack_start + jetpack_loop + mg_fire_loop exactly once');

    // Voice cap governance against coin/panic flood
    for (let i = 0; i < 40; i++) {
        audio.playCoin(i % 7);
        audio.playBulletGroundHit();
        audio.playScientistPanic();
    }
    assert.ok(audio.getActiveVoiceCount() <= 24, `Active voices (${audio.getActiveVoiceCount()}) must never exceed cap 24`);

    // Mute must stop all active loops and mute master gain
    audio.setMuted(true);
    assert.equal(audio.isThrusting, false);
    assert.equal(audio.masterGain.gain.value, 0);

    audio.musicController.stopAll(0);
    delete globalThis.window;
});

