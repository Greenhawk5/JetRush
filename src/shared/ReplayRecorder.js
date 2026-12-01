// Deterministic client/server replay protocol constants and compact input recorder.
export const RULESET_VERSION = '2.3.0-r1';

export const REPLAY_LIMITS = {
    TICK_RATE: 60,
    MAX_TICKS: 54000, // 15 minutes at 60 Hz
    MAX_TOGGLES: 12000,
    MAX_BODY_BYTES: 65536, // 64 KB
    CLOCK_TOLERANCE_MS: 5000,
    CLAIM_DISTANCE_TOLERANCE: 1, // 1m cross-engine transcendental tolerance; server always awards authoritative value
    CLAIM_COINS_TOLERANCE: 2
};

/**
 * Compact deterministic input recorder for 60Hz fixed-timestep runs.
 * Records only initialThrust and strictly ascending tick indices where thrust state changes.
 * Rising edges (false -> true) deterministically encode tap events for Profit Bird, etc.
 */
export class ReplayRecorder {
    constructor() {
        this.reset();
    }

    reset() {
        this.tickCount = 0;
        this.initialThrust = false;
        this.lastThrust = false;
        this.toggles = [];
        this.started = false;
    }

    recordTick(isThrusting) {
        if (this.tickCount >= REPLAY_LIMITS.MAX_TICKS) {
            return false;
        }
        const t = Boolean(isThrusting);
        if (!this.started) {
            this.initialThrust = t;
            this.lastThrust = t;
            this.started = true;
        } else if (t !== this.lastThrust) {
            if (this.toggles.length < REPLAY_LIMITS.MAX_TOGGLES) {
                this.toggles.push(this.tickCount);
            }
            this.lastThrust = t;
        }
        this.tickCount++;
        return true;
    }

    exportPayload() {
        return {
            version: 1,
            tickRate: REPLAY_LIMITS.TICK_RATE,
            totalTicks: this.tickCount,
            initialThrust: this.initialThrust,
            toggles: this.toggles.slice()
        };
    }
}

