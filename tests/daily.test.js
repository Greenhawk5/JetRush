import test from 'node:test';
import assert from 'node:assert/strict';

import {
    getAuthoritativeDailyChallenge
} from '../src/server/security.js';
import { PRNG } from '../src/client/engine/PRNG.js';

test('Authoritative daily challenge produces deterministic identical seed for same UTC date', () => {
    const c1 = getAuthoritativeDailyChallenge('2026-11-23');
    const c2 = getAuthoritativeDailyChallenge('2026-11-23');
    
    assert.equal(c1.id, 'daily-2026-11-23');
    assert.equal(c1.seed, c2.seed);
    assert.equal(c1.title, c2.title);
    assert.ok(typeof c1.seed === 'number' && c1.seed > 0);
});

test('Different calendar dates produce distinct challenge seeds and titles', () => {
    const c1 = getAuthoritativeDailyChallenge('2026-11-23');
    const c2 = getAuthoritativeDailyChallenge('2026-11-24');
    const c3 = getAuthoritativeDailyChallenge('2026-11-25');
    
    assert.notEqual(c1.seed, c2.seed);
    assert.notEqual(c2.seed, c3.seed);
    assert.notEqual(c1.id, c2.id);
});

test('Seeded PRNG generates perfectly reproducible sequences given same challenge seed', () => {
    const challenge = getAuthoritativeDailyChallenge('2026-11-23');
    
    const prngA = new PRNG(challenge.seed);
    const prngB = new PRNG(challenge.seed);
    
    const sequenceA = [];
    const sequenceB = [];
    
    for (let i = 0; i < 50; i++) {
        sequenceA.push(prngA.range(100, 500));
        sequenceB.push(prngB.range(100, 500));
    }
    
    assert.deepEqual(sequenceA, sequenceB);
});

test('PRNG with different seeds diverges immediately', () => {
    const prng1 = new PRNG(11111);
    const prng2 = new PRNG(22222);
    
    assert.notEqual(prng1.next(), prng2.next());
});

