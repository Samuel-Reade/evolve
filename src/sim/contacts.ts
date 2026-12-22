import type { Ground } from './ground.ts';

/** Two contacts whose normals agree this well count as the same one, moved along. */
const SAME_DIRECTION = 0.9;

/**
 * Every place a body touches, or could reach, the ground in one step. A contact
 * holds one point: a joint, or a spot part-way along a bone resting on a corner.
 * The point belongs to joint `a` in proportion 1 - share and to `b` by share.
 */
export class Contacts {
  count = 0;
  readonly a: Int32Array;
  readonly b: Int32Array;
  readonly share: Float64Array;
  /** Which bone, or -1 when the point is a joint. */
  readonly bone: Int32Array;
  readonly nx: Float64Array;
  readonly ny: Float64Array;
  /** The point is clear of the ground while point . normal exceeds this. */
  readonly offset: Float64Array;
  readonly gap: Float64Array;
  readonly effMass: Float64Array;
  /** Impulses this step, and the raw ones from the step before; see keepSteadyPart. */
  readonly normal: Float64Array;
  readonly normalPrev: Float64Array;
  readonly tangent: Float64Array;
  readonly tangentPrev: Float64Array;
  private readonly claimed: Uint8Array;
  private readonly capacity: number;

  constructor(joints: number, bones: number) {
    const n = (this.capacity = 3 * joints + 6 * bones);
    this.a = new Int32Array(n);
    this.b = new Int32Array(n);
    this.bone = new Int32Array(n);
    this.share = new Float64Array(n);
    this.nx = new Float64Array(n);
    this.ny = new Float64Array(n);
    this.offset = new Float64Array(n);
    this.gap = new Float64Array(n);
    this.effMass = new Float64Array(n);
    this.normal = new Float64Array(n);
    this.normalPrev = new Float64Array(n);
    this.tangent = new Float64Array(n);
    this.tangentPrev = new Float64Array(n);
    this.claimed = new Uint8Array(n);
  }

  /** Forget the contacts but not the arrays. */
  clear(): void {
    this.count = 0;
    this.claimed.fill(0);
  }

  add(
    a: number, b: number, share: number, bone: number,
    nx: number, ny: number, offset: number, gap: number, effMass: number,
  ): void {
    if (this.count === this.capacity) return;
    const i = this.count++;
    this.a[i] = a;
    this.b[i] = b;
    this.share[i] = share;
    this.bone[i] = bone;
    this.nx[i] = nx;
    this.ny[i] = ny;
    this.offset[i] = offset;
    this.gap[i] = gap;
    this.effMass[i] = effMass;
    this.normal[i] = this.normalPrev[i] = this.tangent[i] = this.tangentPrev[i] = 0;
  }

  /** Carry impulses over from last step's contacts, each to at most one of these. */
  inherit(last: Contacts): void {
    for (let i = 0; i < this.count; i++) {
      let best = -1;
      let bestDot = SAME_DIRECTION;
      for (let j = 0; j < last.count; j++) {
        if (last.claimed[j] || last.bone[j] !== this.bone[i] || last.a[j] !== this.a[i]) continue;
        const dot = last.nx[j]! * this.nx[i]! + last.ny[j]! * this.ny[i]!;
        if (dot > bestDot) {
          best = j;
          bestDot = dot;
        }
      }
      if (best < 0) continue;
      last.claimed[best] = 1;
      this.normal[i] = last.normal[best]!;
      this.normalPrev[i] = last.normalPrev[best]!;
      this.tangent[i] = last.tangent[best]!;
      this.tangentPrev[i] = last.tangentPrev[best]!;
    }
  }

  /** Add contacts for one joint of the given radius. `hint` is its last segment; returns the new one. */
  touchJoint(
    ground: Ground, j: number, px: number, py: number, mass: number,
    radius: number, reach: number, hint: number,
  ): number {
    const near = radius + reach;
    const here = ground.segmentAt(px, hint);
    if (py - near > ground.highest) return here;
    let i = here;
    while (i > 0 && ground.x[i]! > px - near) i--;
    let pastEnd = false; // the joint lies beyond the end of the previous segment
    for (; i < ground.length.length && ground.x[i]! <= px + near; i++) {
      const nx = ground.nx[i]!, ny = ground.ny[i]!;
      const dx = px - ground.x[i]!, dy = py - ground.y[i]!;
      const along = dx * ny - dy * nx;
      if (along < 0) {
        // Off the end of one face and not yet over the next: only the corner is in reach.
        if (pastEnd && ground.convex[i]) {
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < near && d > 1e-9) {
            const cx = dx / d, cy = dy / d;
            const offset = ground.x[i]! * cx + ground.y[i]! * cy + radius;
            this.add(j, j, 0, -1, cx, cy, offset, d - radius, mass);
          }
        }
        pastEnd = false;
        continue;
      }
      pastEnd = along > ground.length[i]!;
      if (pastEnd) continue;
      const d = dx * nx + dy * ny;
      // Behind the face means round the corner from it: centres never get inside the earth.
      if (d < near && d > 0) {
        const offset = ground.x[i]! * nx + ground.y[i]! * ny + radius;
        this.add(j, j, 0, -1, nx, ny, offset, d - radius, mass);
      }
    }
    return here;
  }

  /** Add contacts for corners of the ground pressing on the middle of a bone. */
  touchBone(
    ground: Ground, bone: number, a: number, b: number,
    x: Float64Array, y: Float64Array, invMass: Float64Array,
    radius: number, reach: number, hint: number,
  ): void {
    const ax = x[a]!, ay = y[a]!;
    const dx = x[b]! - ax, dy = y[b]! - ay;
    const near = radius + reach;
    if (Math.min(ay, ay + dy) - near > ground.highest) return;
    const right = Math.max(ax, ax + dx) + near;
    const len2 = dx * dx + dy * dy;
    const inv = 1 / Math.sqrt(len2);
    for (let i = ground.segmentAt(Math.min(ax, ax + dx) - near, hint) + 1; ground.x[i]! < right; i++) {
      if (!ground.convex[i]) continue;
      const vx = ground.x[i]!, vy = ground.y[i]!;
      const share = ((vx - ax) * dx + (vy - ay) * dy) / len2;
      if (share <= 0 || share >= 1) continue; // past an end, where the joint does the touching
      let nx = -dy * inv, ny = dx * inv;
      if (nx * (ground.nx[i - 1]! + ground.nx[i]!) + ny * (ground.ny[i - 1]! + ground.ny[i]!) < 0) {
        nx = -nx;
        ny = -ny;
      }
      // A corner can only push in a direction between the normals of its two faces.
      // Otherwise the bone points into the earth here, and one of its ends is what touches.
      if (nx * ground.ny[i - 1]! < ny * ground.nx[i - 1]! || nx * ground.ny[i]! > ny * ground.nx[i]!) continue;
      const d = (ax - vx) * nx + (ay - vy) * ny;
      if (d > near || d <= 0) continue;
      const eff = 1 / ((1 - share) * (1 - share) * invMass[a]! + share * share * invMass[b]!);
      this.add(a, b, share, bone, nx, ny, vx * nx + vy * ny + radius, d - radius, eff);
    }
  }
}

/**
 * Replace each impulse in `last` with the part it shares with the step before.
 * Resting weight persists from step to step; the spike of an impact does not, and
 * replaying a spike would kick the creature upwards for free on every landing.
 */
export function keepSteadyPart(last: Float64Array, before: Float64Array, count: number): void {
  for (let i = 0; i < count; i++) {
    const p = last[i]!;
    const q = before[i]!;
    before[i] = p;
    last[i] = p > 0 ? Math.max(0, Math.min(p, q)) : Math.min(0, Math.max(p, q));
  }
}
