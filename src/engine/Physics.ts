import type { Rect, Vec2 } from '../types';

export interface CircleRectResolution {
  pos: Vec2;
  collided: boolean;
  normal: Vec2;
  penetration: number;
}

export interface CircleCircleResolution {
  aPos: Vec2;
  bPos: Vec2;
  collided: boolean;
  normal: Vec2;
  penetration: number;
}

export interface SegmentCircleHit {
  hit: boolean;
  closestPoint: Vec2;
  t: number;
  distSq: number;
}

export const EPSILON = 1e-6;

export function vec2(x = 0, y = 0): Vec2 {
  return { x, y };
}

export function cloneVec2(v: Vec2): Vec2 {
  return { x: v.x, y: v.y };
}

export function addVec2(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function subVec2(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function scaleVec2(v: Vec2, scalar: number): Vec2 {
  return { x: v.x * scalar, y: v.y * scalar };
}

export function dotVec2(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

export function lengthSq(v: Vec2): number {
  return v.x * v.x + v.y * v.y;
}

export function length(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

export function distanceSq(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function normalize(v: Vec2, fallback: Vec2 = { x: 1, y: 0 }): Vec2 {
  const len = Math.hypot(v.x, v.y);
  if (len <= EPSILON) {
    return { x: fallback.x, y: fallback.y };
  }
  return { x: v.x / len, y: v.y / len };
}

export function angleOf(v: Vec2): number {
  return Math.atan2(v.y, v.x);
}

export function fromAngle(angle: number, magnitude = 1): Vec2 {
  return {
    x: Math.cos(angle) * magnitude,
    y: Math.sin(angle) * magnitude,
  };
}

export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpVec2(a: Vec2, b: Vec2, t: number): Vec2 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

/** Wraps an angle into (-PI, PI]. */
export function normalizeAngle(angle: number): number {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

/** Signed shortest angular delta from angle `a` to angle `b` in (-PI, PI]. */
export function angleDiff(a: number, b: number): number {
  return normalizeAngle(b - a);
}

export function rectCenter(rect: Rect): Vec2 {
  return {
    x: rect.x + rect.w * 0.5,
    y: rect.y + rect.h * 0.5,
  };
}

export function rectContainsPoint(rect: Rect, point: Vec2): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.w &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.h
  );
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

/**
 * Tests whether a circle intersects an axis-aligned rectangle.
 */
export function circleIntersectsRect(pos: Vec2, radius: number, rect: Rect): boolean {
  const closestX = clamp(pos.x, rect.x, rect.x + rect.w);
  const closestY = clamp(pos.y, rect.y, rect.y + rect.h);
  const dx = pos.x - closestX;
  const dy = pos.y - closestY;
  return dx * dx + dy * dy < radius * radius;
}

/**
 * Resolves Circle vs AABB collision with smooth radial corner sliding.
 * Pushing along the vector from the closest corner point ensures entities
 * glide around pillars and doorway edges instead of snagging.
 */
export function resolveCircleAABB(
  pos: Vec2,
  radius: number,
  rect: Rect,
): CircleRectResolution {
  const minX = rect.x;
  const maxX = rect.x + rect.w;
  const minY = rect.y;
  const maxY = rect.y + rect.h;

  const closestX = clamp(pos.x, minX, maxX);
  const closestY = clamp(pos.y, minY, maxY);

  const dx = pos.x - closestX;
  const dy = pos.y - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= radius * radius) {
    return {
      pos: { x: pos.x, y: pos.y },
      collided: false,
      normal: { x: 0, y: 0 },
      penetration: 0,
    };
  }

  // Circle center is outside the AABB (normal & corner-slide case)
  if (distSq > EPSILON) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    const penetration = radius - dist;
    return {
      pos: {
        x: pos.x + nx * penetration,
        y: pos.y + ny * penetration,
      },
      collided: true,
      normal: { x: nx, y: ny },
      penetration,
    };
  }

  // Degenerate case: circle center lies inside the AABB — eject via shallowest face
  const distLeft = pos.x - minX;
  const distRight = maxX - pos.x;
  const distTop = pos.y - minY;
  const distBottom = maxY - pos.y;

  const minEdge = Math.min(distLeft, distRight, distTop, distBottom);

  if (minEdge === distLeft) {
    const penetration = distLeft + radius;
    return {
      pos: { x: minX - radius, y: pos.y },
      collided: true,
      normal: { x: -1, y: 0 },
      penetration,
    };
  }
  if (minEdge === distRight) {
    const penetration = distRight + radius;
    return {
      pos: { x: maxX + radius, y: pos.y },
      collided: true,
      normal: { x: 1, y: 0 },
      penetration,
    };
  }
  if (minEdge === distTop) {
    const penetration = distTop + radius;
    return {
      pos: { x: pos.x, y: minY - radius },
      collided: true,
      normal: { x: 0, y: -1 },
      penetration,
    };
  }

  const penetration = distBottom + radius;
  return {
    pos: { x: pos.x, y: maxY + radius },
    collided: true,
    normal: { x: 0, y: 1 },
    penetration,
  };
}

/**
 * Iteratively resolves a circle against multiple AABB obstacles so tight corners
 * and doorways resolve cleanly without oscillation.
 */
export function resolveCircleObstacles(
  pos: Vec2,
  radius: number,
  obstacles: readonly Rect[],
  iterations = 2,
): CircleRectResolution {
  let currentX = pos.x;
  let currentY = pos.y;
  let collided = false;
  let lastNormal: Vec2 = { x: 0, y: 0 };
  let maxPenetration = 0;

  const passes = Math.max(1, iterations);
  for (let pass = 0; pass < passes; pass++) {
    let passCollided = false;
    for (let i = 0; i < obstacles.length; i++) {
      const res = resolveCircleAABB(
        { x: currentX, y: currentY },
        radius,
        obstacles[i],
      );
      if (res.collided) {
        currentX = res.pos.x;
        currentY = res.pos.y;
        collided = true;
        passCollided = true;
        lastNormal = res.normal;
        if (res.penetration > maxPenetration) {
          maxPenetration = res.penetration;
        }
      }
    }
    if (!passCollided) break;
  }

  return {
    pos: { x: currentX, y: currentY },
    collided,
    normal: lastNormal,
    penetration: maxPenetration,
  };
}

/**
 * Clamps a circle center cleanly inside the world rectangle.
 */
export function clampToWorldBounds(
  pos: Vec2,
  radius: number,
  worldWidth: number,
  worldHeight: number,
  margin = 0,
): Vec2 {
  const pad = radius + margin;
  const maxX = Math.max(pad, worldWidth - pad);
  const maxY = Math.max(pad, worldHeight - pad);
  return {
    x: clamp(pos.x, pad, maxX),
    y: clamp(pos.y, pad, maxY),
  };
}

/**
 * Tests whether two circles overlap.
 */
export function circleIntersectsCircle(
  aPos: Vec2,
  aRadius: number,
  bPos: Vec2,
  bRadius: number,
): boolean {
  const sum = aRadius + bRadius;
  return distanceSq(aPos, bPos) <= sum * sum;
}

/**
 * Resolves overlap between two circles.
 * `aWeight` is the fraction of separation applied to circle A (0 = A immovable, 0.5 = equal, 1 = A moves fully).
 */
export function resolveCircleCircle(
  aPos: Vec2,
  aRadius: number,
  bPos: Vec2,
  bRadius: number,
  aWeight = 0.5,
): CircleCircleResolution {
  const dx = aPos.x - bPos.x;
  const dy = aPos.y - bPos.y;
  const minDist = aRadius + bRadius;
  const distSq = dx * dx + dy * dy;

  if (distSq >= minDist * minDist) {
    return {
      aPos: { x: aPos.x, y: aPos.y },
      bPos: { x: bPos.x, y: bPos.y },
      collided: false,
      normal: { x: 0, y: 0 },
      penetration: 0,
    };
  }

  let nx: number;
  let ny: number;
  let dist: number;

  if (distSq <= EPSILON) {
    nx = 1;
    ny = 0;
    dist = 0;
  } else {
    dist = Math.sqrt(distSq);
    nx = dx / dist;
    ny = dy / dist;
  }

  const penetration = minDist - dist;
  const wA = clamp(aWeight, 0, 1);
  const wB = 1 - wA;

  return {
    aPos: {
      x: aPos.x + nx * penetration * wA,
      y: aPos.y + ny * penetration * wA,
    },
    bPos: {
      x: bPos.x - nx * penetration * wB,
      y: bPos.y - ny * penetration * wB,
    },
    collided: true,
    normal: { x: nx, y: ny },
    penetration,
  };
}

/**
 * Exact line-segment vs circle intersection (used for boss lasers, dash strikes, pendulum sweeps).
 */
export function segmentIntersectsCircle(
  segStart: Vec2,
  segEnd: Vec2,
  center: Vec2,
  radius: number,
): SegmentCircleHit {
  const vx = segEnd.x - segStart.x;
  const vy = segEnd.y - segStart.y;
  const lenSq = vx * vx + vy * vy;

  let t = 0;
  if (lenSq > EPSILON) {
    t = ((center.x - segStart.x) * vx + (center.y - segStart.y) * vy) / lenSq;
    t = clamp(t, 0, 1);
  }

  const closestX = segStart.x + vx * t;
  const closestY = segStart.y + vy * t;
  const dx = center.x - closestX;
  const dy = center.y - closestY;
  const distSq = dx * dx + dy * dy;

  return {
    hit: distSq <= radius * radius,
    closestPoint: { x: closestX, y: closestY },
    t,
    distSq,
  };
}

/**
 * Slab method segment vs AABB intersection test.
 */
export function segmentIntersectsRect(
  segStart: Vec2,
  segEnd: Vec2,
  rect: Rect,
): boolean {
  const dx = segEnd.x - segStart.x;
  const dy = segEnd.y - segStart.y;

  let tMin = 0;
  let tMax = 1;

  // X slab
  if (Math.abs(dx) <= EPSILON) {
    if (segStart.x < rect.x || segStart.x > rect.x + rect.w) {
      return false;
    }
  } else {
    const invDx = 1 / dx;
    let t1 = (rect.x - segStart.x) * invDx;
    let t2 = (rect.x + rect.w - segStart.x) * invDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  // Y slab
  if (Math.abs(dy) <= EPSILON) {
    if (segStart.y < rect.y || segStart.y > rect.y + rect.h) {
      return false;
    }
  } else {
    const invDy = 1 / dy;
    let t1 = (rect.y - segStart.y) * invDy;
    let t2 = (rect.y + rect.h - segStart.y) * invDy;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return tMax >= tMin && tMax >= 0 && tMin <= 1;
}

/**
 * Returns true if the line segment from `from` to `to` does not intersect any blocking rectangle.
 */
export function hasLineOfSight(
  from: Vec2,
  to: Vec2,
  blockingRects: readonly Rect[],
): boolean {
  for (let i = 0; i < blockingRects.length; i++) {
    if (segmentIntersectsRect(from, to, blockingRects[i])) {
      return false;
    }
  }
  return true;
}

/**
 * Exact cone / arc vs circle intersection (for sword sweeps, boss cleaves, shockwave cones).
 * Widens the angular check by the target circle's apparent angular radius so grazing hits register fairly.
 */
export function arcIntersectsCircle(
  origin: Vec2,
  directionAngle: number,
  arcHalfAngle: number,
  range: number,
  targetPos: Vec2,
  targetRadius: number,
): boolean {
  const dx = targetPos.x - origin.x;
  const dy = targetPos.y - origin.y;
  const distSq = dx * dx + dy * dy;
  const maxDist = range + targetRadius;

  if (distSq > maxDist * maxDist) {
    return false;
  }

  // Circle overlaps the origin point directly
  if (distSq <= targetRadius * targetRadius || arcHalfAngle >= Math.PI) {
    return true;
  }

  const dist = Math.sqrt(distSq);
  const targetAngle = Math.atan2(dy, dx);
  const delta = Math.abs(angleDiff(directionAngle, targetAngle));
  const angularMargin = Math.asin(clamp(targetRadius / dist, 0, 1));

  return delta <= arcHalfAngle + angularMargin;
}

/**
 * Tests whether a circle intersects an expanding ring / shockwave annulus.
 */
export function ringIntersectsCircle(
  origin: Vec2,
  innerRadius: number,
  outerRadius: number,
  targetPos: Vec2,
  targetRadius: number,
): boolean {
  const dist = distance(origin, targetPos);
  return dist + targetRadius >= innerRadius && dist - targetRadius <= outerRadius;
}
