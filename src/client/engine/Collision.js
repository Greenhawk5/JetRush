// Collision detection primitives
export class Collision {
    static pointToSegmentDistanceSquared(px, py, x1, y1, x2, y2) {
        const l2 = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1);
        if (l2 === 0) return (px - x1) * (px - x1) + (py - y1) * (py - y1);
        let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
        t = Math.max(0, Math.min(1, t));
        const projX = x1 + t * (x2 - x1);
        const projY = y1 + t * (y2 - y1);
        return (px - projX) * (px - projX) + (py - projY) * (py - projY);
    }
    
    static capsuleVsBox(x1, y1, x2, y2, capsuleRadius, boxX, boxY, boxW, boxH) {
        const boxCenterX = boxX + boxW / 2;
        const boxCenterY = boxY + boxH / 2;
        const distSq = this.pointToSegmentDistanceSquared(boxCenterX, boxCenterY, x1, y1, x2, y2);
        const effectiveRadius = capsuleRadius + Math.min(boxW, boxH) * 0.45;
        return distSq <= effectiveRadius * effectiveRadius;
    }

    /**
     * Exact circle vs capsule collision clearance test
     * Calculates shortest Euclidean distance squared from coin center (cx, cy) to capsule line segment (x1, y1)-(x2, y2).
     * Accounts for coin radius, capsule thickness, node caps, and safety clearance.
     */
    static isCircleClearOfCapsule(cx, cy, cr, x1, y1, x2, y2, capsuleRadius = 8.0, nodeRadius = 12.0, safetyMargin = 42.0) {
        const distSq = this.pointToSegmentDistanceSquared(cx, cy, x1, y1, x2, y2);
        const effectiveZapperRadius = Math.max(capsuleRadius, nodeRadius);
        const minSafeDist = effectiveZapperRadius + cr + safetyMargin;
        return distSq >= (minSafeDist * minSafeDist);
    }

    /**
     * Exact circle vs rotating disc sweep clearance test
     * For rotating obstacles, the full swept area is a circle of radius (length/2 + nodeRadius)
     */
    static isCircleClearOfRotatingDisc(cx, cy, cr, centerX, centerY, sweepRadius, safetyMargin = 42.0) {
        const dx = cx - centerX;
        const dy = cy - centerY;
        const distSq = dx * dx + dy * dy;
        const minSafeDist = sweepRadius + cr + safetyMargin;
        return distSq >= (minSafeDist * minSafeDist);
    }
    
    static circleVsAABB(cx, cy, r, bx, by, bw, bh) {
        const closestX = Math.max(bx, Math.min(cx, bx + bw));
        const closestY = Math.max(by, Math.min(cy, by + bh));
        const dx = cx - closestX;
        const dy = cy - closestY;
        return (dx * dx + dy * dy) <= (r * r);
    }
    
    static AABBvsAABB(x1, y1, w1, h1, x2, y2, w2, h2) {
        return (
            x1 < x2 + w2 &&
            x1 + w1 > x2 &&
            y1 < y2 + h2 &&
            y1 + h1 > y2
        );
    }
}

