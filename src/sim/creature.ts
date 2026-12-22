import type { Blueprint } from './blueprint.ts';
import { Brain } from './brain.ts';
import { GaitMeter } from './gait.ts';
import { Body, DT, STEPS_PER_SECOND } from './physics.ts';
import type { World } from './world.ts';

/** Physics steps per brain update: the brain thinks 30 times a second. */
export const THINK_EVERY = 8;

/** A creature that gains less than this many body lengths between two checks has given up. */
const STALL_PROGRESS = 0.15;
const STALL_STEPS = 2.5 * STEPS_PER_SECOND;

/** A body and brain running together. The only place where the two meet. */
export class Creature {
  readonly body: Body;
  readonly brain: Brain;
  readonly gait: GaitMeter;
  readonly startX: number;
  steps = 0;
  /** Set for good once the head touches the ground. */
  fallen = false;
  /** Set for good once it stops getting anywhere, for instance by sitting down on its tail. */
  stalled = false;
  private checkpoint = 0;

  constructor(bp: Blueprint, genome: Float32Array, world: World) {
    this.body = new Body(bp, world);
    this.brain = new Brain(genome, this.body);
    this.gait = new GaitMeter(this.body);
    this.startX = this.body.comX();
  }

  step(): void {
    if (this.steps % THINK_EVERY === 0) this.brain.think(this.body, THINK_EVERY * DT);
    this.body.step();
    this.steps++;
    this.gait.observe();
    const head = this.body.blueprint.head;
    if (head !== undefined && this.body.touching[head]) this.fallen = true;
    if (this.steps % STALL_STEPS === 0) {
      const now = this.distance();
      if (now < this.checkpoint + STALL_PROGRESS) this.stalled = true;
      this.checkpoint = now;
    }
  }

  /** How far the centre of mass has moved, in body lengths. */
  distance(): number {
    return (this.body.comX() - this.startX) / this.body.length;
  }
}
