import { AUDIO_LOOP_METADATA } from './AudioAssets.js';

// Two-deck seamless music controller with pause/gameover dynamics & procedural fallback sequencer
export class MusicController {
    constructor(getContextFn, getMusicGainNodeFn, getMusicFilterNodeFn, decodedBuffers, settings) {
        this.getContext = getContextFn;
        this.getMusicGainNode = getMusicGainNodeFn;
        this.getMusicFilterNode = getMusicFilterNodeFn;
        this.decodedBuffers = decodedBuffers;
        this.settings = settings;

        this.state = 'silent'; // 'silent' | 'menu' | 'gameplay' | 'paused' | 'gameover'
        this.activeTrackKey = null;
        this.activeSource = null;
        this.activeTrackGain = null;
        this._splicedBuffers = new Map();

        // Fallback procedural sequencer state (used until OGG decodes or on unsupported runtimes)
        this._fallbackTimer = null;
        this._fallbackStep = 0;
        this._usingFallback = false;
    }

    onAssetDecoded(assetKey) {
        if ((assetKey === 'music_gameplay' || assetKey === 'music_menu') && this._usingFallback) {
            const desiredKey = this._desiredTrackForState(this.state);
            if (desiredKey === assetKey && !this.settings.muted) {
                this._stopFallbackSequencer();
                this._startDecodedTrack(assetKey, 0.35);
            }
        }
    }

    _desiredTrackForState(state) {
        if (state === 'menu') return 'music_menu';
        if (state === 'gameplay' || state === 'paused') return 'music_gameplay';
        return null;
    }

    setState(nextState) {
        if (!nextState) nextState = 'silent';
        if (this.state === nextState) {
            this._applyStateMix(nextState);
            return;
        }
        this.state = nextState;

        if (this.settings.muted || nextState === 'silent') {
            this.stopAll(0.18);
            return;
        }

        if (nextState === 'gameover') {
            // Duck smoothly down to let death SFX and score jingle breathe cleanly
            this.stopAll(0.75);
            return;
        }

        const desiredTrack = this._desiredTrackForState(nextState);
        this._applyStateMix(nextState);

        if (!desiredTrack) {
            this.stopAll(0.35);
            return;
        }

        if (this.activeTrackKey === desiredTrack && (this.activeSource || this._usingFallback)) {
            return;
        }

        const ctx = this.getContext();
        if (!ctx || ctx.state !== 'running') {
            return;
        }

        if (this.decodedBuffers.has(desiredTrack)) {
            this._stopFallbackSequencer();
            this._startDecodedTrack(desiredTrack, 0.45);
        } else {
            this._startFallbackSequencer(desiredTrack);
        }
    }

    refreshMix() {
        if (this.settings.muted || this.state === 'silent' || this.state === 'gameover') {
            this.stopAll(0.10);
            return;
        }
        this._applyStateMix(this.state);
        const desiredTrack = this._desiredTrackForState(this.state);
        if (desiredTrack && !this.activeSource && !this._usingFallback) {
            const ctx = this.getContext();
            if (ctx && ctx.state === 'running') {
                if (this.decodedBuffers.has(desiredTrack)) {
                    this._startDecodedTrack(desiredTrack, 0.25);
                } else {
                    this._startFallbackSequencer(desiredTrack);
                }
            }
        }
    }

    _applyStateMix(state) {
        const ctx = this.getContext();
        const busGain = this.getMusicGainNode();
        const filter = this.getMusicFilterNode();
        if (!ctx || !busGain) return;

        const now = ctx.currentTime;
        const base = this.settings.getEffectiveMusicGain();
        let targetGain = base;
        let targetCutoff = 18000;

        if (state === 'paused') {
            targetGain = base * 0.34;
            targetCutoff = 680;
        } else if (state === 'menu') {
            targetGain = base * 0.72;
            targetCutoff = 16000;
        } else if (state === 'gameplay') {
            targetGain = base * 0.85;
            targetCutoff = 18000;
        } else if (state === 'gameover' || state === 'silent') {
            targetGain = 0;
        }

        busGain.gain.cancelScheduledValues(now);
        busGain.gain.setTargetAtTime(targetGain, now, 0.08);
        if (filter) {
            filter.frequency.cancelScheduledValues(now);
            filter.frequency.setTargetAtTime(targetCutoff, now, 0.09);
        }
    }

    _prepareSeamlessBuffer(assetKey, rawBuf) {
        if (this._splicedBuffers.has(assetKey)) {
            return this._splicedBuffers.get(assetKey);
        }
        const ctx = this.getContext();
        const meta = AUDIO_LOOP_METADATA[assetKey];
        if (!ctx || !meta || typeof ctx.createBuffer !== 'function') {
            return rawBuf;
        }

        const sr = rawBuf.sampleRate;
        const loopEndSamples = Math.min(rawBuf.length, Math.floor((meta.loopEnd || rawBuf.duration) * sr));
        const fadeSamples = Math.min(Math.floor((meta.crossfadeSec || 0.04) * sr), Math.floor(loopEndSamples * 0.1));
        const outLen = Math.max(1, loopEndSamples - fadeSamples);

        const outBuf = ctx.createBuffer(rawBuf.numberOfChannels, outLen, sr);
        for (let ch = 0; ch < rawBuf.numberOfChannels; ch++) {
            const src = rawBuf.getChannelData(ch);
            const dst = outBuf.getChannelData(ch);
            for (let i = 0; i < outLen; i++) {
                dst[i] = src[i];
            }
            // Equal-power raised-cosine crossfade between tail segment and start of loop
            for (let k = 0; k < fadeSamples; k++) {
                const t = k / fadeSamples;
                const wTail = Math.cos(t * Math.PI * 0.5);
                const wHead = Math.sin(t * Math.PI * 0.5);
                dst[k] = src[k] * wHead + src[outLen + k] * wTail;
            }
        }
        this._splicedBuffers.set(assetKey, outBuf);
        return outBuf;
    }

    _startDecodedTrack(trackKey, fadeSec = 0.4) {
        const ctx = this.getContext();
        const busFilter = this.getMusicFilterNode();
        const rawBuf = this.decodedBuffers.get(trackKey);
        if (!ctx || !busFilter || !rawBuf) return;

        this._fadeOutCurrentSource(Math.min(0.35, fadeSec));

        try {
            const seamlessBuf = this._prepareSeamlessBuffer(trackKey, rawBuf);
            const src = ctx.createBufferSource();
            src.buffer = seamlessBuf;
            src.loop = true;

            const trackGain = ctx.createGain();
            const now = ctx.currentTime;
            trackGain.gain.setValueAtTime(0.0001, now);
            trackGain.gain.linearRampToValueAtTime(1.0, now + fadeSec);

            src.connect(trackGain);
            trackGain.connect(busFilter);
            src.start(now);

            this.activeSource = src;
            this.activeTrackGain = trackGain;
            this.activeTrackKey = trackKey;
            this._usingFallback = false;
        } catch (e) {}
    }

    _fadeOutCurrentSource(fadeSec = 0.25) {
        const ctx = this.getContext();
        if (!ctx || !this.activeSource) return;

        const oldSrc = this.activeSource;
        const oldGain = this.activeTrackGain;
        this.activeSource = null;
        this.activeTrackGain = null;

        try {
            const now = ctx.currentTime;
            if (oldGain) {
                oldGain.gain.cancelScheduledValues(now);
                oldGain.gain.setValueAtTime(oldGain.gain.value || 0.001, now);
                oldGain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
            }
            oldSrc.stop(now + fadeSec + 0.03);
        } catch (e) {}
    }

    _startFallbackSequencer(trackKey) {
        this._stopFallbackSequencer();
        this._fadeOutCurrentSource(0.2);

        this.activeTrackKey = trackKey;
        this._usingFallback = true;
        this._fallbackStep = 0;

        const stepMs = trackKey === 'music_gameplay' ? 245 : 750;
        const tick = () => {
            const ctx = this.getContext();
            const busFilter = this.getMusicFilterNode();
            if (!ctx || ctx.state !== 'running' || !busFilter || this.settings.muted || !this._usingFallback) {
                return;
            }
            if (this.state === 'silent' || this.state === 'gameover') return;

            const now = ctx.currentTime;
            if (this.activeTrackKey === 'music_gameplay') {
                // Driving retro lab bass & crisp synth pluck
                const bassNotes = [110, 110, 130.81, 146.83, 110, 110, 164.81, 146.83];
                const leadNotes = [440, 0, 523.25, 587.33, 659.25, 0, 587.33, 523.25];
                const idx = this._fallbackStep % bassNotes.length;

                const osc = ctx.createOscillator();
                const g = ctx.createGain();
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(bassNotes[idx], now);
                g.gain.setValueAtTime(0.001, now);
                g.gain.linearRampToValueAtTime(0.14, now + 0.015);
                g.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
                osc.connect(g);
                g.connect(busFilter);
                osc.start(now);
                osc.stop(now + 0.22);

                const leadHz = leadNotes[idx];
                if (leadHz > 0) {
                    const lo = ctx.createOscillator();
                    const lg = ctx.createGain();
                    lo.type = 'triangle';
                    lo.frequency.setValueAtTime(leadHz, now);
                    lg.gain.setValueAtTime(0.001, now);
                    lg.gain.linearRampToValueAtTime(0.09, now + 0.01);
                    lg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
                    lo.connect(lg);
                    lg.connect(busFilter);
                    lo.start(now);
                    lo.stop(now + 0.19);
                }
            } else {
                // Subtle warm futuristic lab ambient pad chord pulse
                const padChord = [146.83, 220.0, 261.63, 329.63];
                const hz = padChord[this._fallbackStep % padChord.length];
                const osc = ctx.createOscillator();
                const g = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(hz, now);
                g.gain.setValueAtTime(0.001, now);
                g.gain.linearRampToValueAtTime(0.08, now + 0.18);
                g.gain.exponentialRampToValueAtTime(0.001, now + 0.70);
                osc.connect(g);
                g.connect(busFilter);
                osc.start(now);
                osc.stop(now + 0.72);
            }
            this._fallbackStep++;
        };

        tick();
        this._fallbackTimer = setInterval(tick, stepMs);
    }

    _stopFallbackSequencer() {
        this._usingFallback = false;
        if (this._fallbackTimer !== null) {
            clearInterval(this._fallbackTimer);
            this._fallbackTimer = null;
        }
    }

    stopAll(fadeSec = 0.2) {
        this._stopFallbackSequencer();
        this._fadeOutCurrentSource(fadeSec);
        this.activeTrackKey = null;
    }

    getStateSnapshot() {
        return {
            state: this.state,
            activeTrackKey: this.activeTrackKey,
            usingFallback: this._usingFallback,
            hasDecodedTrack: !!this.activeTrackKey && this.decodedBuffers.has(this.activeTrackKey)
        };
    }
}

