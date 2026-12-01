import test from 'node:test';
import assert from 'node:assert/strict';

export function pointToSegmentDistanceSquared(px, py, x1, y1, x2, y2) {
    const l2 = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1);
    if (l2 === 0) {
        return (px - x1) * (px - x1) + (py - y1) * (py - y1);
    }
    let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
    t = Math.max(0, Math.min(1, t));
    const projX = x1 + t * (x2 - x1);
    const projY = y1 + t * (y2 - y1);
    return (px - projX) * (px - projX) + (py - projY) * (py - projY);
}

export function testCapsuleVsBox(x1, y1, x2, y2, capsuleRadius, boxX, boxY, boxW, boxH) {
    // Check if capsule segment intersects box expanded by capsule radius
    const boxCenterX = boxX + boxW / 2;
    const boxCenterY = boxY + boxH / 2;
    const boxHalfDiag = Math.sqrt((boxW / 2) * (boxW / 2) + (boxH / 2) * (boxH / 2));
    
    const distSq = pointToSegmentDistanceSquared(boxCenterX, boxCenterY, x1, y1, x2, y2);
    const effectiveRadius = capsuleRadius + Math.min(boxW, boxH) / 2;
    return distSq <= effectiveRadius * effectiveRadius;
}

export function testCircleVsAABB(cx, cy, r, bx, by, bw, bh) {
    const closestX = Math.max(bx, Math.min(cx, bx + bw));
    const closestY = Math.max(by, Math.min(cy, by + bh));
    const dx = cx - closestX;
    const dy = cy - closestY;
    return (dx * dx + dy * dy) <= (r * r);
}

export function testAABBvsAABB(x1, y1, w1, h1, x2, y2, w2, h2) {
    return (
        x1 < x2 + w2 &&
        x1 + w1 > x2 &&
        y1 < y2 + h2 &&
        y1 + h1 > y2
    );
}

test('Capsule vs box collision detects direct intersection and near-misses correctly', () => {
    // Player box at x=140, y=200, w=32, h=48 (center is 156, 224)
    const player = { x: 140, y: 200, w: 32, h: 48 };
    
    // Zapper directly intersecting player center
    const directHit = testCapsuleVsBox(100, 224, 200, 224, 8, player.x, player.y, player.w, player.h);
    assert.equal(directHit, true);
    
    // Zapper far away (y=100)
    const farZapper = testCapsuleVsBox(100, 100, 200, 100, 8, player.x, player.y, player.w, player.h);
    assert.equal(farZapper, false);
    
    // Zapper just barely missing
    const nearMiss = testCapsuleVsBox(100, 260, 200, 260, 8, player.x, player.y, player.w, player.h);
    assert.equal(nearMiss, false);
});

test('Circle vs AABB correctly detects missile hit and coin pickup', () => {
    const player = { x: 140, y: 200, w: 32, h: 48 };
    
    // Coin at x=145, y=210, r=10 (inside player)
    assert.equal(testCircleVsAABB(145, 210, 10, player.x, player.y, player.w, player.h), true);
    
    // Coin outside player
    assert.equal(testCircleVsAABB(300, 210, 10, player.x, player.y, player.w, player.h), false);
    
    // Missile at x=165, y=220, r=14 (colliding with player boundary)
    assert.equal(testCircleVsAABB(165, 220, 14, player.x, player.y, player.w, player.h), true);
});

test('AABB vs AABB detects full-screen laser beam collision', () => {
    const player = { x: 140, y: 200, w: 32, h: 48 };
    
    // Active laser beam from x=0 to 960 at y=210 with height 24
    assert.equal(testAABBvsAABB(player.x, player.y, player.w, player.h, 0, 210, 960, 24), true);
    
    // Active laser beam safely above player at y=100
    assert.equal(testAABBvsAABB(player.x, player.y, player.w, player.h, 0, 100, 960, 24), false);
});

