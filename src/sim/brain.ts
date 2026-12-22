import type { Blueprint } from './blueprint.ts';
import { findFeet } from './blueprint.ts';
import { clamp, sinTurns, squash } from './dmath.ts';
import type { Body } from './physics.ts';

export const HIDDEN = 8;
/** Clock (2), body tilt, tilt rate. Then one per foot and one per muscle. */
const FIXED_INPUTS = 4;

/** Weights and biases, plus one gene for the speed of the inner clock. */
export function genomeSize(bp: Blueprint): number {
  const inputs = FIXED_INPUTS + findFeet(bp).length + bp.muscles.length;
  return 1 + HIDDEN * (inputs + 1) + bp.muscles.length * (HIDDEN + 1);
}

/** What each input senses, in the order `think` fills them. */
export function senseNames(bp: Blueprint): string[] {
  return [
    'Clock', 'Clock, later', 'Tilt', 'Tilting',
    ...findFeet(bp).map((_, i) => `Foot ${i + 1}`),
    ...bp.muscles.map((_, i) => `Muscle ${i + 1}`),
  ];
}

/** Gene holding the weight from input `i` to hidden cell `h`, in a brain with this many inputs. */
export const weightIn = (inputs: number, i: number, h: number): number => 2 + h * (inputs + 1) + i;

/** Gene holding the weight from hidden cell `h` to muscle `m`. */
export const weightOut = (inputs: number, h: number, m: number): number =>
  2 + HIDDEN * (inputs + 1) + m * (HIDDEN + 1) + h;

/** Clock frequency in Hz encoded by gene 0: 0.4 to 2.4. */
export function clockHz(genome: Float32Array): number {
  return 1.4 + squash(genome[0]!);
}

/**
 * A small feed-forward network with an inner clock. It senses the clock, how far
 * the body has tilted, which feet touch the ground, and how stretched each
 * muscle is. It outputs a target length for each muscle.
 */
export class Brain {
  readonly genome: Float32Array;
  readonly inputs: Float64Array;
  readonly hidden = new Float64Array(HIDDEN);
  private phase = 0;
  private readonly hz: number;
  private readonly restDx: number;
  private readonly restDy: number;
  private readonly spine: [number, number];
  private readonly spineLen2: number;
  private lastTilt = 0;

  constructor(genome: Float32Array, body: Body) {
    const bp = body.blueprint;
    if (genome.length !== genomeSize(bp)) throw new Error('Genome does not fit this creature');
    this.genome = genome;
    this.inputs = new Float64Array(FIXED_INPUTS + body.feet.length + body.muscleCount);
    this.hz = clockHz(genome);
    // The first bone drawn is the creature's sense of up.
    this.spine = bp.bones[0]!;
    this.restDx = body.x[this.spine[1]]! - body.x[this.spine[0]]!;
    this.restDy = body.y[this.spine[1]]! - body.y[this.spine[0]]!;
    this.spineLen2 = this.restDx * this.restDx + this.restDy * this.restDy;
  }

  /** Read the body's senses, think once, and set its muscle commands. */
  think(body: Body, dt: number): void {
    const { inputs, hidden, genome } = this;
    this.phase += this.hz * dt;
    const [a, b] = this.spine;
    const dx = body.x[b]! - body.x[a]!;
    const dy = body.y[b]! - body.y[a]!;
    const tilt = (this.restDx * dy - this.restDy * dx) / this.spineLen2; // sine of the angle
    let n = 0;
    inputs[n++] = sinTurns(this.phase);
    inputs[n++] = sinTurns(this.phase + 0.25);
    inputs[n++] = 2 * tilt;
    inputs[n++] = clamp(((tilt - this.lastTilt) / dt) * 0.3, -2, 2);
    this.lastTilt = tilt;
    for (const f of body.feet) inputs[n++] = body.touching[f] ? 1 : 0;
    for (let i = 0; i < body.muscleCount; i++) {
      inputs[n++] = 3 * (body.muscleLen[i]! / body.muscleRest[i]! - 1);
    }

    let g = 1;
    for (let h = 0; h < HIDDEN; h++) {
      let sum = genome[g++]!;
      for (let i = 0; i < inputs.length; i++) sum += inputs[i]! * genome[g++]!;
      hidden[h] = squash(sum);
    }
    for (let m = 0; m < body.muscleCount; m++) {
      let sum = genome[g++]!;
      for (let h = 0; h < HIDDEN; h++) sum += hidden[h]! * genome[g++]!;
      body.command[m] = squash(sum);
    }
  }
}
