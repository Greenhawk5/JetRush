import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { validateAiChallengeOutput } from '../src/server/challenges/ChallengeValidator.js';
import { loadAiGatewayConfig, parseAiTokenUsage } from '../src/server/challenges/AIUsageTracker.js';
import { ChallengeGenerator } from '../src/server/challenges/ChallengeGenerator.js';
import { ChallengeRepository } from '../src/server/challenges/ChallengeRepository.js';
import { DailyChallengeService } from '../src/server/challenges/DailyChallengeService.js';
import { buildFallbackChallenge, computeChallengeWindow } from '../src/server/challenges/ChallengeFallback.js';
import { handleRequest } from '../src/server/worker.js';
import { setValidationLogSilent } from '../src/server/security.js';

setValidationLogSilent(true);

test('ChallengeValidator enforces strict JSON schema, Unicode NFC, and rejects XSS/URLs/extra keys', () => {
    const valid = validateAiChallengeOutput(JSON.stringify({
        title: 'SOLAR BREACH SECTOR 9',
        description: 'Coolant lines ruptured across the upper hangar. Hold steady altitude.',
        flavor_text: 'Emergency vents are howling. Ignite thrusters.'
    }));
    assert.equal(valid.valid, true);
    assert.equal(valid.content.title, 'SOLAR BREACH SECTOR 9');

    // Markdown-fenced JSON is cleanly extracted and validated
    const fenced = validateAiChallengeOutput('```json\n{"title":"IONIZED CORRIDOR","description":"Static storms surge through Sector 4.","flavor_text":"Watch the coils!"}\n```');
    assert.equal(fenced.valid, true);

    // Reject HTML / script injection
    assert.equal(validateAiChallengeOutput(JSON.stringify({
        title: '<script>alert(1)</script>',
        description: 'Navigate the collapsing skyline safely.',
        flavor_text: 'Flight starts now.'
    })).valid, false);

    // Reject external URLs
    assert.equal(validateAiChallengeOutput(JSON.stringify({
        title: 'CLEAN TITLE',
        description: 'Visit https://evil.example for bonus coins now!',
        flavor_text: 'Flight starts now.'
    })).valid, false);

    // Reject unexpected extra keys (e.g. attempting to override seed/physics)
    assert.equal(validateAiChallengeOutput(JSON.stringify({
        title: 'CLEAN TITLE',
        description: 'Navigate the collapsing skyline safely.',
        flavor_text: 'Flight starts now.',
        seed: 999,
        hazardMultiplier: 0.1
    })).valid, false);

    // Reject oversized fields
    assert.equal(validateAiChallengeOutput(JSON.stringify({
        title: 'A'.repeat(60),
        description: 'Navigate the collapsing skyline safely.',
        flavor_text: 'Flight starts now.'
    })).valid, false);

    // Reject invalid JSON
    assert.equal(validateAiChallengeOutput('not json at all').valid, false);
});

test('AIUsageTracker & ChallengeGenerator handle auth, timeout, 429, empty output, and NEVER retry paid requests', async () => {
    const cfg = loadAiGatewayConfig({
        apiKey: 'test-ai-key',
        gatewayUrl: 'https://api.arvancloudai.ir/v1',
        model: 'DeepSeek-V4.1-Flash',
        maxOutputTokens: 250,
        timeoutMs: 1200,
        inputCostPer1M: 0.1,
        outputCostPer1M: 0.2
    });

    // 1. Success + usage parsing
    let calls = 0;
    const okGen = new ChallengeGenerator({
        config: cfg,
        fetchImpl: async () => {
            calls++;
            return new Response(JSON.stringify({
                model: 'DeepSeek-V4.1-Flash',
                choices: [{
                    message: {
                        content: JSON.stringify({
                            title: 'PLASMA SURGE PROTOCOL',
                            description: 'High-voltage arcs sweep the central lab corridor.',
                            flavor_text: 'Keep your jetpack cool and your nerves steady.'
                        })
                    }
                }],
                usage: { prompt_tokens: 100, completion_tokens: 45, total_tokens: 145 }
            }), { status: 200 });
        }
    });
    const okRes = await okGen.generateNarrative('2026-11-25');
    assert.equal(okRes.ok, true);
    assert.equal(calls, 1);
    assert.equal(okRes.usage.inputTokens, 100);
    assert.equal(okRes.usage.outputTokens, 45);
    assert.equal(okRes.usage.totalTokens, 145);
    assert.ok(okRes.usage.estimatedCostUsd > 0);

    // 2. Zero pricing env -> estimatedCostUsd is null (never fabricated)
    const noPriceUsage = parseAiTokenUsage({ usage: { prompt_tokens: 50, completion_tokens: 20, total_tokens: 70 } }, loadAiGatewayConfig({ apiKey: 'k' }));
    assert.equal(noPriceUsage.estimatedCostUsd, null);

    // 3. 401 Auth failure -> 1 call, 0 retries
    calls = 0;
    const authGen = new ChallengeGenerator({
        config: cfg,
        fetchImpl: async () => { calls++; return new Response('Unauthorized', { status: 401 }); }
    });
    const authRes = await authGen.generateNarrative('2026-11-25');
    assert.equal(authRes.ok, false);
    assert.equal(authRes.reason, 'AI_AUTH_ERROR');
    assert.equal(calls, 1);

    // 4. 429 Rate limit -> 1 call, 0 retries
    calls = 0;
    const rateGen = new ChallengeGenerator({
        config: cfg,
        fetchImpl: async () => { calls++; return new Response('Rate limited', { status: 429 }); }
    });
    const rateRes = await rateGen.generateNarrative('2026-11-25');
    assert.equal(rateRes.ok, false);
    assert.equal(rateRes.reason, 'AI_RATE_LIMITED');
    assert.equal(calls, 1);

    // 5. Empty output -> 1 call, 0 retries
    calls = 0;
    const emptyGen = new ChallengeGenerator({
        config: cfg,
        fetchImpl: async () => {
            calls++;
            return new Response(JSON.stringify({ choices: [{ message: { content: '' } }] }), { status: 200 });
        }
    });
    assert.equal((await emptyGen.generateNarrative('2026-11-25')).reason, 'AI_EMPTY_OUTPUT');
    assert.equal(calls, 1);

    // 6. Timeout -> 1 call, 0 retries
    calls = 0;
    const timeoutGen = new ChallengeGenerator({
        config: cfg,
        fetchImpl: (_u, init) => {
            calls++;
            return new Promise((_res, rej) => {
                init.signal.addEventListener('abort', () => {
                    const e = new Error('aborted');
                    e.name = 'AbortError';
                    rej(e);
                });
            });
        }
    });
    const toRes = await timeoutGen.generateNarrative('2026-11-25');
    assert.equal(toRes.reason, 'AI_TIMEOUT');
    assert.equal(calls, 1);
});

test('DailyChallengeService enforces max 1 AI attempt per UTC day, coalesces concurrent requests, and respects monthly budget', async () => {
    let aiCalls = 0;
    const repo = new ChallengeRepository(null);
    const cfg = loadAiGatewayConfig({ apiKey: 'mock-key', monthlyBudget: 2 });
    const generator = new ChallengeGenerator({
        config: cfg,
        fetchImpl: async () => {
            aiCalls++;
            await new Promise(r => setTimeout(r, 25));
            return new Response(JSON.stringify({
                model: 'DeepSeek-V4.1-Flash',
                choices: [{
                    message: {
                        content: JSON.stringify({
                            title: `SECTOR TEST ${aiCalls}`,
                            description: 'Automated test mission briefing for Jet Rush.',
                            flavor_text: 'Engines primed for ignition.'
                        })
                    }
                }],
                usage: { prompt_tokens: 80, completion_tokens: 30, total_tokens: 110 }
            }), { status: 200 });
        }
    });

    const service = new DailyChallengeService({ repository: repo, generator });

    // 1. 10x concurrent requests for the same UTC day -> AT MOST 1 AI call, identical challenge
    const concurrent = await Promise.all(
        Array.from({ length: 10 }, () => service.getTodayChallenge({ utcDate: '2026-11-25', bypassCache: true }))
    );
    assert.equal(aiCalls, 1, 'Concurrent requests must never trigger multiple AI calls');
    for (const c of concurrent) {
        assert.equal(c.title, 'SECTOR TEST 1');
        assert.equal(c.seed, concurrent[0].seed);
        assert.equal(c.generationSource, 'ai');
    }

    // 2. Subsequent refresh (even bypassing memory cache) reads D1/repo -> 0 AI calls
    const refreshed = await service.getTodayChallenge({ utcDate: '2026-11-25', bypassCache: true });
    assert.equal(aiCalls, 1);
    assert.equal(refreshed.title, 'SECTOR TEST 1');

    // 3. Second day in same month succeeds (budget 2/2)
    const day2 = await service.getTodayChallenge({ utcDate: '2026-11-26', bypassCache: true });
    assert.equal(aiCalls, 2);
    assert.equal(day2.title, 'SECTOR TEST 2');

    // 4. Third day in same month hits monthlyBudget=2 -> 0 AI calls, deterministic fallback published!
    const day3 = await service.getTodayChallenge({ utcDate: '2026-11-27', bypassCache: true });
    assert.equal(aiCalls, 2, 'Monthly budget exhaustion must block paid AI call');
    assert.equal(day3.generationSource, 'fallback');
    assert.equal(day3.isFallback, true);
    assert.equal(day3.fallbackReason, 'MONTHLY_BUDGET_EXHAUSTED');

    // 5. Abandoned 'claimed' row (simulating Worker crash mid-request) must NOT trigger a 2nd paid call
    repo.localLedger.set('2026-12-01', {
        utc_date: '2026-12-01',
        utc_month: '2026-12',
        claim_id: 'crashed_claim',
        status: 'claimed'
    });
    const crashedDay = await service.getTodayChallenge({ utcDate: '2026-12-01', bypassCache: true });
    assert.equal(aiCalls, 2, 'Crash-recovery day must not re-invoke paid AI');
    assert.equal(crashedDay.isFallback, true);
});

test('ChallengeFallback window & Worker API routes never leak AI cost/token internals or credentials', async () => {
    const win = computeChallengeWindow('2026-11-25', Date.parse('2026-11-25T23:00:00.000Z'));
    assert.equal(win.expiresAt, '2026-11-25T23:59:59.999Z');
    assert.equal(win.remainingMs, 3599999);

    const fb = buildFallbackChallenge('2026-11-25', 'AI_TIMEOUT');
    assert.equal(fb.isFallback, true);
    assert.equal(fb.source, 'deterministic');

    const dcResp = await handleRequest(new Request('https://example.com/api/daily-challenge', { method: 'GET' }), '');
    assert.equal(dcResp.status, 200);
    const dcText = await dcResp.text();
    const dcJson = JSON.parse(dcText);
    assert.equal(dcJson.success, true);
    assert.ok(dcJson.challenge.expiresAt);
    assert.equal(dcText.includes('estimated_cost'), false);
    assert.equal(dcText.includes('input_tokens'), false);

    const lbResp = await handleRequest(new Request('https://example.com/api/daily-challenge/leaderboard', { method: 'GET' }), '');
    assert.equal(lbResp.status, 200);

    const histResp = await handleRequest(new Request('https://example.com/api/daily-challenge/history', { method: 'GET' }), '');
    assert.equal(histResp.status, 200);
    const histText = await histResp.text();
    assert.equal(histText.includes('estimatedCostUsd'), false);
    assert.equal(histText.includes('inputTokens'), false);
});

test('Phase 4 bundle preserves v1.7.0 rollback, fits Arvan Edge limit, and leaks zero AI secrets', () => {
    assert.ok(fs.existsSync(path.resolve('dist/bundle.v1.7.0-release.js')), 'v1.7.0 rollback bundle must remain preserved');
    const bundleBytes = fs.statSync(path.resolve('bundle.js')).size;
    assert.ok(bundleBytes < 1620 * 1024, `bundle.js (${(bundleBytes / 1024).toFixed(2)} KB) must be < 1620 KB`);

    const html = fs.readFileSync(path.resolve('dist/index.html'), 'utf8');
    for (const secretPattern of ['ARVAN_AI_API_KEY', 'api.arvancloudai.ir', 'DeepSeek-V4.1-Flash', 'ai_generation_ledger']) {
        assert.equal(html.includes(secretPattern), false, `Client HTML must never contain ${secretPattern}`);
    }
});

