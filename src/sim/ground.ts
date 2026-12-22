import { sinTurns } from './dmath.ts';

/** Metres of level ground in front of the start line. */
const RUN_UP = 0.5;
/** Shaped ground ends here and runs flat for ever after: about a minute's sprint. */
const FAR = 150;
const HILL_HEIGHT = 0.25;
const HILL_STEP = 0.25;
const GAP_DEPTH = 0.3;
const GAP_MIN = 0.14; // just wider than a foot
const GAP_MAX = 0.5;
/** Horizontal run of a gap's walls, which keeps the ground a function of x. */
const WALL = 0.03;

/**
 * The ground as a line of straight segments, left to right. Straight pieces give
 * exact slopes, so a creature cannot gain energy from a normal that disagrees
 * with the surface. Creatures start with everything at x <= 0, on the level.
 */
export class Ground {
  /** Vertices. Segment i runs from vertex i to vertex i + 1. */
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** Unit normal of each segment, pointing out of the earth. */
  readonly nx: Float64Array;
  readonly ny: Float64Array;
  readonly length: Float64Array;
  /** 1 where the ground juts out, so that something can rest on the corner itself. */
  readonly convex: Uint8Array;
  readonly highest: number;

  constructor(points: readonly (readonly [number, number])[]) {
    const n = points.length;
    this.x = Float64Array.from(points, (p) => p[0]);
    this.y = Float64Array.from(points, (p) => p[1]);
    this.nx = new Float64Array(n - 1);
    this.ny = new Float64Array(n - 1);
    this.length = new Float64Array(n - 1);
    this.convex = new Uint8Array(n);
    this.highest = Math.max(...this.y);
    for (let i = 0; i < n - 1; i++) {
      const dx = this.x[i + 1]! - this.x[i]!;
      const dy = this.y[i + 1]! - this.y[i]!;
      if (!(dx > 0)) throw new Error('Ground must run left to right');
      const len = Math.sqrt(dx * dx + dy * dy);
      this.length[i] = len;
      this.nx[i] = -dy / len;
      this.ny[i] = dx / len;
      if (i > 0 && this.nx[i - 1]! * this.ny[i]! < this.nx[i]! * this.ny[i - 1]!) this.convex[i] = 1;
    }
  }

  /** Index of the segment under x. `hint` is a nearby index, which makes the search short. */
  segmentAt(x: number, hint = 0): number {
    let i = hint;
    while (i > 0 && this.x[i]! > x) i--;
    while (i < this.length.length - 1 && this.x[i + 1]! <= x) i++;
    return i;
  }

  heightAt(x: number): number {
    const i = this.segmentAt(x);
    return this.y[i]! - ((x - this.x[i]!) * this.nx[i]!) / this.ny[i]!;
  }
}

/** Build the ground. Both arguments run from 0 (none) to 1 (as bad as it gets). */
export function makeGround(hills: number, gaps: number): Ground {
  const hill = (x: number): number => {
    const swell = Math.min(1, Math.max(0, (x - RUN_UP) / 3)); // grow gently from the start line
    const shape = 0.6 * sinTurns((x - RUN_UP) / 5) + 0.4 * sinTurns((x - RUN_UP) / 2.3);
    return hills * HILL_HEIGHT * swell * shape;
  };

  const points: [number, number][] = [[-1000, 0]];
  let gapStart = gaps > 0 ? RUN_UP + 1 : Infinity;
  const width = GAP_MIN + (GAP_MAX - GAP_MIN) * gaps;
  if (hills > 0 || gaps > 0) points.push([RUN_UP, 0]);
  for (let i = 1, n = 0; (hills > 0 || gaps > 0) && RUN_UP + i * HILL_STEP < FAR; i++) {
    const x = RUN_UP + i * HILL_STEP;
    if (x >= gapStart) {
      const end = gapStart + width;
      const floor = Math.min(hill(gapStart), hill(end)) - GAP_DEPTH;
      points.push([gapStart, hill(gapStart)], [gapStart + WALL, floor], [end - WALL, floor], [end, hill(end)]);
      n++;
      gapStart = end + 2 + 0.7 * sinTurns(n * 0.37); // uneven, so one fixed stride will not do
    }
    if (hills > 0 && x > points.at(-1)![0] + 0.02) points.push([x, hill(x)]);
  }
  points.push([FAR + 1, 0], [1000, 0]);
  return new Ground(hills > 0 || gaps > 0 ? points : [[-1000, 0], [1000, 0]]);
}
