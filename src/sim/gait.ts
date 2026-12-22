import { mayTouch, pairedFeet } from './blueprint.ts';
import type { Body } from './physics.ts';

/** A foot leads once it is this far ahead of its partner, in body lengths. */
const LEAD_MARGIN = 0.07;

/** Watches a body move and measures how it moves. Never influences the physics. */
export class GaitMeter {
  steps = 0;
  /** Steps with some part other than a foot on the ground. */
  scrapedSteps = 0;
  /** Steps with nothing on the ground. */
  airborneSteps = 0;
  /** Times a foot overtook its partner, summed over pairs. */
  leadSwaps = 0;
  readonly pairs: [number, number][];
  private readonly body: Body;
  private readonly isFoot: boolean[];
  /** Bones that end in a foot: a shin may brush the lip of a gap without that being a scrape. */
  private readonly isShin: boolean[];
  private readonly lead: Int8Array;

  constructor(body: Body) {
    const bp = body.blueprint;
    this.body = body;
    this.pairs = pairedFeet(bp);
    this.lead = new Int8Array(this.pairs.length);
    this.isFoot = mayTouch(bp);
    this.isShin = bp.bones.map(([a, b]) => this.isFoot[a]! || this.isFoot[b]!);
  }

  observe(): void {
    const { body } = this;
    this.steps++;
    let touching = false;
    let scraping = false;
    for (let i = 0; i < body.jointCount; i++) {
      if (!body.touching[i]) continue;
      touching = true;
      if (!this.isFoot[i]) scraping = true;
    }
    for (let i = 0; i < this.isShin.length; i++) {
      if (!body.boneTouching[i]) continue;
      touching = true;
      if (!this.isShin[i]) scraping = true;
    }
    if (!touching) this.airborneSteps++;
    if (scraping) this.scrapedSteps++;

    const margin = LEAD_MARGIN * body.length;
    for (let p = 0; p < this.pairs.length; p++) {
      const [a, b] = this.pairs[p]!;
      const ahead = body.x[a]! - body.x[b]!;
      const now = ahead > margin ? 1 : ahead < -margin ? -1 : 0;
      if (now === 0 || now === this.lead[p]) continue;
      if (this.lead[p] !== 0) this.leadSwaps++;
      this.lead[p] = now;
    }
  }

  get scrapeFraction(): number {
    return this.scrapedSteps / Math.max(1, this.steps);
  }

  get airborneFraction(): number {
    return this.airborneSteps / Math.max(1, this.steps);
  }

  /** Average lead changes per second for one pair of legs; 0 if there are no pairs. */
  swapsPerSecond(stepsPerSecond: number): number {
    if (this.pairs.length === 0 || this.steps === 0) return 0;
    return (this.leadSwaps / this.pairs.length / this.steps) * stepsPerSecond;
  }
}
