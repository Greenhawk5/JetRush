import test from 'node:test';
import assert from 'node:assert/strict';

import {
    signRunToken,
    verifyRunToken,
    base64UrlEncode,
    base64UrlDecode,
    generateRandomHex,
    utf8ToUint8Array,
    uint8ArrayToUtf8
} from '../src/server/security.js';

test('Base64URL round-trip encoding and decoding preserves arbitrary byte arrays', () => {
    const original = utf8ToUint8Array('JetRush-ArvanEdge-Test-Payload-12345!@#$%^&*()');
    const encoded = base64UrlEncode(original);
    assert.ok(!encoded.includes('+') && !encoded.includes('/') && !encoded.includes('='));
    
    const decoded = base64UrlDecode(encoded);
    assert.equal(uint8ArrayToUtf8(decoded), 'JetRush-ArvanEdge-Test-Payload-12345!@#$%^&*()');
});

test('Cryptographic random hex generator produces distinct random values of specified length', () => {
    const hex1 = generateRandomHex(16);
    const hex2 = generateRandomHex(16);
    assert.equal(hex1.length, 32);
    assert.equal(hex2.length, 32);
    assert.notEqual(hex1, hex2);
});

test('HMAC-SHA256 signs valid token and verifies successfully', async () => {
    const now = Math.floor(Date.now() / 1000);
    const payload = {
        runId: 'r_test_001',
        nonce: 'n_test_abc',
        issuedAt: now,
        expiresAt: now + 900,
        challengeId: 'daily-2026-11-23',
        challengeSeed: 89417231,
        gameVersion: '1.0.0',
        tokenVersion: 1
    };
    
    const token = await signRunToken(payload, 'v1');
    assert.ok(token.includes('.'));
    
    const result = await verifyRunToken(token);
    assert.equal(result.valid, true);
    assert.equal(result.payload.runId, 'r_test_001');
    assert.equal(result.payload.challengeSeed, 89417231);
});

test('Tampered token payload is cryptographically rejected', async () => {
    const now = Math.floor(Date.now() / 1000);
    const payload = {
        runId: 'r_test_tamper',
        nonce: 'n_test_123',
        issuedAt: now,
        expiresAt: now + 900,
        challengeId: 'daily-2026-11-23',
        challengeSeed: 12345
    };
    const token = await signRunToken(payload, 'v1');
    const [payloadB64, sigB64] = token.split('.');
    
    // Modify payload to change seed
    const tamperedPayload = JSON.parse(uint8ArrayToUtf8(base64UrlDecode(payloadB64)));
    tamperedPayload.challengeSeed = 999999;
    const tamperedPayloadB64 = base64UrlEncode(utf8ToUint8Array(JSON.stringify(tamperedPayload)));
    
    const tamperedToken = `${tamperedPayloadB64}.${sigB64}`;
    const result = await verifyRunToken(tamperedToken);
    assert.equal(result.valid, false);
    assert.equal(result.error, 'INVALID_SIGNATURE');
});

test('Expired token is rejected with RUN_TOKEN_EXPIRED', async () => {
    const past = Math.floor(Date.now() / 1000) - 1000;
    const payload = {
        runId: 'r_expired',
        nonce: 'n_expired',
        issuedAt: past - 900,
        expiresAt: past, // Expired in the past
        challengeId: 'daily-test'
    };
    const token = await signRunToken(payload, 'v1');
    const result = await verifyRunToken(token);
    assert.equal(result.valid, false);
    assert.equal(result.error, 'RUN_TOKEN_EXPIRED');
});

test('Token with future issue timestamp is rejected', async () => {
    const future = Math.floor(Date.now() / 1000) + 500;
    const payload = {
        runId: 'r_future',
        nonce: 'n_future',
        issuedAt: future,
        expiresAt: future + 900,
        challengeId: 'daily-test'
    };
    const token = await signRunToken(payload, 'v1');
    const result = await verifyRunToken(token);
    assert.equal(result.valid, false);
    assert.equal(result.error, 'FUTURE_TOKEN');
});

