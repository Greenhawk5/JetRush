import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import { CONSTANTS } from '../src/client/config/constants.js';
import { Player, PlayerState } from '../src/client/entities/Player.js';
import { ProjectileManager } from '../src/client/systems/ProjectileManager.js';

const G = Player.JETPACK_GEOMETRY;

test('v2.4.0 version sync & production debug flag disabled', () => {
    assert.equal(CONSTANTS.GAME_VERSION, '2.4.0');
    assert.equal(CONSTANTS.DEBUG_GEOMETRY, false);
    const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
    assert.equal(pkg.version, '2.4.0');
});

test('Single source of truth: nozzle === muzzle === flame origin across poses, rotations and recoil', () => {
    const player = new Player();
    const states = [PlayerState.RUNNING, PlayerState.THRUSTING, PlayerState.FALLING];
    for (const st of states) {
        for (const rot of [-0.25, 0, 0.15, 0.25]) {
            for (const recoil of [-1, 0, 1]) {
                player.state = st;
                player.isFiring = st === PlayerState.THRUSTING;
                player.rotation = rot;
                player.jetpackRecoilY = recoil;
                player.runCycle = 0.7;
                const wt = player.getWeaponTransform();
                assert.equal(wt.nozzleX, wt.muzzleX);
                assert.equal(wt.nozzleY, wt.muzzleY);
                assert.equal(wt.flameOriginX, wt.muzzleX);
                assert.equal(wt.flameOriginY, wt.muzzleY);
                const len = Math.hypot(wt.muzzleX - wt.mountX, wt.muzzleY - wt.mountY);
                assert.ok(Math.abs(len - G.barrelLength) < 1e-6);
                assert.ok(wt.mountX < wt.pivotX, 'mount stays behind torso');
                assert.ok(wt.muzzleY > wt.pivotY, 'muzzle below jetpack mount / pivot');
                assert.equal(wt.spriteCorners.length, 4);
            }
        }
    }
});

test('Nozzle lies on the bottom edge region of the transformed jetpack sprite box', () => {
    const player = new Player();
    player.isFiring = true;
    player.state = PlayerState.THRUSTING;
    const L = player.getJetpackLocalLayout();
    assert.ok(L.nozzleLocalX > L.spriteX && L.nozzleLocalX < L.spriteX + L.spriteW);
    const bottom = L.spriteY + L.spriteH;
    // Nozzle texel row 35.5 / 44 of the sprite -> inside the lower 25% of the box
    assert.ok(L.nozzleLocalY > L.spriteY + L.spriteH * 0.7 && L.nozzleLocalY < bottom);
    // Matches measured texel -> pixel conversion exactly
    assert.ok(Math.abs(L.nozzleLocalX - (G.spriteOffsetX + (16.5 / 32) * G.drawW)) < 1e-9);
    assert.ok(Math.abs(L.nozzleLocalY - (G.spriteOffsetY + (35.5 / 44) * G.drawH + (player.jetpackRecoilY || 0))) < 1e-9);
});

test('Projectiles spawn at the visual nozzle and gameplay constants are unchanged', () => {
    const player = new Player();
    player.x = 160; player.y = 220; player.rotation = -0.2;
    player.isFiring = true; player.state = PlayerState.THRUSTING;
    const pm = new ProjectileManager(32);
    const wt = player.getWeaponTransform();
    pm.spawnBurst(wt.muzzleX, wt.muzzleY, 3, wt);
    for (const p of pm.pool.filter(p => p.active)) {
        assert.ok(Math.hypot(p.spawnX - wt.nozzleX, p.spawnY - wt.nozzleY) < 1e-9);
        assert.ok(Math.hypot(p.x - wt.nozzleX, p.y - wt.nozzleY) <= 3.5);
        const speed = Math.hypot(p.vx, p.vy);
        assert.ok(speed >= 840 && speed <= 960, `speed ${speed}`);
    }
    assert.ok(Math.abs(G.fireLocalAngle - (Math.PI * 0.5 + 0.087266)) < 1e-9, 'fire direction unchanged');
});

test('Rendering is atlas-driven without a duplicate procedural barrel and v1.6.0 baseline preserved', () => {
    const src = fs.readFileSync(path.resolve('src/client/entities/Player.js'), 'utf8');
    assert.ok(!src.includes('_renderRotaryBarrelAssembly'), 'duplicate detached barrel removed');
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.resolve('dist/bundle.v1.6.0-release.js'))).digest('hex').toUpperCase();
    assert.equal(hash, 'B01953BFD2E84D5723595F6D277FA0ADB7778EF20C7B0EA26B736CB1085B5E15');
});

