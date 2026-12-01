import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Storage } from '../src/client/engine/Storage.js';
import { i18n } from '../src/client/i18n/I18n.js';
import { TRANSLATIONS } from '../src/client/i18n/translations.js';
import { getDifficultyConfig, Difficulty } from '../src/client/config/difficulty.js';
import { RULESET_VERSION, simulateRun } from '../src/shared/SimulationCore.js';
import { validateAiChallengeOutput } from '../src/server/challenges/ChallengeValidator.js';
import { Screens } from '../src/client/ui/Screens.js';
import { IconRenderer } from '../src/client/ui/IconRenderer.js';
import { RenderHelpers } from '../src/client/engine/RenderHelpers.js';
import { GameSession, SessionState } from '../src/client/systems/GameSession.js';
import { ParticleSystem } from '../src/client/engine/ParticleSystem.js';
import { handleRequest } from '../src/server/worker.js';

function createMockLocalStorage() {
    const store = new Map();
    return {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear()
    };
}

function createStubAudio() {
    return {
        isMuted: false,
        init() {},
        unlock() {},
        setMuted() {},
        toggleMute() { return false; },
        playUiClick() {},
        playUiBack() {},
        playUiPause() {},
        playCoin() {},
        playExplosion() {},
        playZapperBuzz() {},
        playLaserWarning() {},
        playLaserFire() {},
        playMissileWarning() {},
        playMissileLaunch() {},
        playPlayerHurt() {},
        playNewRecord() {},
        startThrust() {},
        stopThrust() {},
        stopAllGameplayLoops() {},
        setMusicState() {}
    };
}

function createMockCanvasCtx() {
    return {
        save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
        beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {},
        quadraticCurveTo() {}, ellipse() {}, rect() {}, roundRect() {}, clip() {},
        fill() {}, stroke() {}, fillRect() {}, fillText() {},
        createLinearGradient() { return { addColorStop() {} }; },
        createRadialGradient() { return { addColorStop() {} }; },
        measureText(txt) { return { width: String(txt || '').length * 7 }; },
        font: '12px sans-serif', direction: 'ltr', textAlign: 'left',
        fillStyle: '#fff', strokeStyle: '#fff', lineWidth: 1, lineCap: 'round', lineJoin: 'round',
        globalAlpha: 1
    };
}

test('Phase 6 Task A & B: Default language is Persian (fa) and onboarding state detects first-launch vs returning players', async () => {
    const prevStorage = globalThis.localStorage;
    const prevFetch = globalThis.fetch;
    globalThis.localStorage = createMockLocalStorage();

    try {
        assert.equal(Storage.getDefaultSettings().language, 'fa');
        assert.equal(Storage.hasCompletedOnboarding(), false);
        assert.equal(
            TRANSLATIONS.fa.onboarding.settingsNotice,
            'زبان و تنظیمات صدا را هر زمان میتوانید از بخش تنظیمات تغییر دهید.'
        );

        // Returning player with existing identity bypasses onboarding
        Storage.setPlayerIdentity({ playerId: 'player-123', playerToken: 'tok-abc' });
        assert.equal(Storage.hasCompletedOnboarding(), true);

        // Clean storage + completeOnboarding flow
        globalThis.localStorage.clear();
        assert.equal(Storage.hasCompletedOnboarding(), false);

        const patchCalls = [];
        globalThis.fetch = async (url, opts) => {
            if (String(url).includes('/api/player/session')) {
                return { ok: true, json: async () => ({ success: true, playerId: 'p-new', playerToken: 'tok-new', profile: { displayName: 'Pilot-1' } }) };
            }
            if (String(url).includes('/api/player/profile')) {
                patchCalls.push({ url, body: JSON.parse(opts.body) });
                return { ok: true, json: async () => ({ success: true, player: { playerId: 'p-new', displayName: 'FalconFA' } }) };
            }
            return { ok: true, json: async () => ({ success: true, leaderboard: [], challenge: null }) };
        };

        const session = new GameSession(createStubAudio(), new ParticleSystem(32));
        const bad = await session.completeOnboarding('X');
        assert.equal(bad.success, false);

        const ok = await session.completeOnboarding('FalconFA');
        assert.equal(ok.success, true);
        assert.equal(Storage.hasCompletedOnboarding(), true);
        assert.equal(Storage.getPlayerName(), 'FalconFA');
        assert.equal(session.state, SessionState.MENU);
        assert.equal(patchCalls.length, 1);
        assert.equal(patchCalls[0].body.displayName, 'FalconFA');
    } finally {
        globalThis.localStorage = prevStorage;
        globalThis.fetch = prevFetch;
    }
});

test('Phase 6 Task C: Balanced CADET/PILOT/ACE progression & deterministic client-server parity', () => {
    assert.equal(RULESET_VERSION, '2.3.0-r1');
    const cadet = getDifficultyConfig(Difficulty.CADET);
    const pilot = getDifficultyConfig(Difficulty.PILOT);
    const ace = getDifficultyConfig(Difficulty.ACE);

    assert.ok(cadet.startVelocity < pilot.startVelocity && pilot.startVelocity < ace.startVelocity);
    assert.ok(cadet.endVelocity < pilot.endVelocity && pilot.endVelocity < ace.endVelocity);
    assert.ok(cadet.obstacleGapMin > pilot.obstacleGapMin && pilot.obstacleGapMin > ace.obstacleGapMin);
    assert.ok(cadet.missileWarningTime > pilot.missileWarningTime && pilot.missileWarningTime > ace.missileWarningTime);

    for (const diff of ['cadet', 'pilot', 'ace']) {
        const seed = 424242;
        const replay = {
            initialThrust: true,
            toggles: [35, 70, 110],
            totalTicks: 300
        };
        const simA = simulateRun({ seed, difficulty: diff, replay });
        const simB = simulateRun({ seed, difficulty: diff, replay });
        assert.equal(simA.distanceMeters, simB.distanceMeters);
        assert.equal(simA.coinsCollected, simB.coinsCollected);
        assert.ok(simA.distanceMeters >= 0);
    }
});

test('Phase 6 Task D: Zero player-facing Cloudflare, D1, DBaaS, or Edge Cache strings in translations', () => {
    const serialized = JSON.stringify(TRANSLATIONS);
    const forbidden = ['Cloudflare', 'CLOUDFLARE', 'DBaaS', 'EDGE CACHE', 'دیتابیس D1', 'دیتابیس آروان', 'حافظه لبه'];
    for (const term of forbidden) {
        assert.equal(serialized.includes(term), false, `Forbidden internal term "${term}" found in TRANSLATIONS`);
    }
});

test('Phase 6 Task E: Manual leaderboard refresh sends refresh=1 and Edge returns no-store', async () => {
    const req = new Request('https://jet-rush.alifaniani-w4asp.arvanedge.ir/api/leaderboard?type=global&difficulty=pilot&refresh=1');
    const res = await handleRequest(req, '');
    assert.ok(res.status === 200 || res.status === 503);
    const cacheHdr = res.headers.get('Cache-Control') || '';
    assert.ok(cacheHdr.includes('no-store'), `Expected no-store Cache-Control for ?refresh=1, got "${cacheHdr}"`);
});

test('Phase 6 Task F: AI Daily Mission strict char limits (32/100/120) & bilingual localization', () => {
    const valid = validateAiChallengeOutput(JSON.stringify({
        title: 'OPERATION SKYLINE',
        description: 'High-voltage arcs active in sector four. Maintain steady altitude.',
        flavor_text: 'Turbines howling across the upper corridor.',
        title_fa: 'عملیات خط افق',
        description_fa: 'قوس‌های ولتاژ بالا در بخش چهار فعال است. ارتفاع را ثابت نگه دارید.',
        flavor_text_fa: 'توربین‌ها در راهروی بالایی فعال شده‌اند.'
    }));
    assert.equal(valid.valid, true);
    assert.equal(valid.content.titleFa, 'عملیات خط افق');

    const tooLongTitle = validateAiChallengeOutput({
        title: 'A'.repeat(33),
        description: 'Valid mission description length here.'
    });
    assert.equal(tooLongTitle.valid, false);
    assert.equal(tooLongTitle.reason, 'AI_TITLE_LENGTH_OUT_OF_BOUNDS');

    const tooLongDesc = validateAiChallengeOutput({
        title: 'VALID TITLE',
        description: 'B'.repeat(101)
    });
    assert.equal(tooLongDesc.valid, false);
    assert.equal(tooLongDesc.reason, 'AI_DESCRIPTION_LENGTH_OUT_OF_BOUNDS');

    const prevLang = i18n.getLanguage();
    i18n.setLanguage('fa');
    const loc = i18n.localizeChallenge({
        title: valid.content.title,
        titleFa: valid.content.titleFa,
        generationSource: 'ai',
        date: '2026-11-25',
        rules: {
            description: valid.content.description,
            descriptionFa: valid.content.descriptionFa
        }
    });
    assert.equal(loc.title, 'عملیات خط افق');
    assert.equal(loc.desc, valid.content.descriptionFa);
    i18n.setLanguage(prevLang);
});

test('Phase 6 Task G & H: Portrait 420-wide layout, text wrapping, IconRenderer, and zero functional emojis', () => {
    const ctx = createMockCanvasCtx();
    const lines = RenderHelpers.wrapTextLines(ctx, 'A long mission briefing that should wrap across multiple lines cleanly without clipping.', 180, 3);
    assert.ok(lines.length >= 2 && lines.length <= 3);

    const portraitLayout = Screens.getMainMenuLayout(true, true);
    assert.equal(portraitLayout.isPortrait, true);
    assert.ok(portraitLayout.playBtn.w <= 420);
    assert.ok(portraitLayout.lbRefreshBtn && portraitLayout.lbRefreshBtn.w >= 24);

    for (const icon of ['play', 'pause', 'volume_on', 'volume_off', 'settings', 'refresh', 'restart', 'menu', 'back_ltr', 'back_rtl', 'edit', 'spark', 'trophy', 'check', 'gamepad', 'alert']) {
        IconRenderer.draw(ctx, icon, 12, 12, 16, '#ffffff');
    }

    const screensSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/ui/Screens.js'), 'utf8');
    const transSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/i18n/translations.js'), 'utf8');
    const forbiddenEmojis = ['⏸', '🔊', '🔇', '⚙', '🎮', '▶', '◀', '🥇', '🥈', '🥉', '📱'];
    for (const em of forbiddenEmojis) {
        assert.equal(screensSrc.includes(em), false, `Functional emoji "${em}" must not appear in Screens.js`);
        assert.equal(transSrc.includes(em), false, `Functional emoji "${em}" must not appear in translations.js`);
    }
});
