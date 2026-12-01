// Deterministic 32-bit Mulberry32 Pseudo-Random Number Generator
// Produces identical sequences on all platforms given the same seed
export class PRNG {
    constructor(seed = 123456789) {
        this.setSeed(seed);
    }
    
    setSeed(seed) {
        if (typeof seed === 'string') {
            // Hash string seed to 32-bit integer
            let h = 2166136261 >>> 0;
            for (let i = 0; i < seed.length; i++) {
                h ^= seed.charCodeAt(i);
                h = Math.imul(h, 16777619);
            }
            this.state = h >>> 0;
        } else {
            this.state = (seed >>> 0) || 1;
        }
    }
    
    // Returns float in [0, 1)
    next() {
        let t = (this.state += 0x6D2B79F5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    
    // Returns float in [min, max)
    range(min, max) {
        return min + this.next() * (max - min);
    }
    
    // Returns integer in [min, max]
    rangeInt(min, max) {
        return Math.floor(this.range(min, max + 1));
    }
    
    // Returns random element from array
    pick(array) {
        if (!array || array.length === 0) return null;
        return array[Math.floor(this.next() * array.length)];
    }
    
    // Returns boolean with given probability of true (default 0.5)
    boolean(p = 0.5) {
        return this.next() < p;
    }
}

