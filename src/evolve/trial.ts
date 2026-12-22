import type { Blueprint } from '../sim/blueprint.ts';
import { Creature } from '../sim/creature.ts';
import { STEPS_PER_SECOND } from '../sim/physics.ts';
import { EARTH, type World } from '../sim/world.ts';

/** The course: a finish line this many body lengths away, and this many seconds to get there. */
export const COURSE = 10;
export const TRIAL_SECONDS = 20;
/** A finish counts only for those still up this many seconds later. Otherwise they learn to dive over the line. */
const STAY_UP_SECONDS = 2;

export type Outcome = 'finished' | 'fell' | 'gave up' | 'out of time';

export interface Result {
  /** Body lengths travelled by the centre of mass, up to the finish line. */
  distance: number;
  /** Seconds taken to reach the finish line, or null for those who never did. */
  time: number | null;
}

/**
 * Average speed, in body lengths a second, with anyone who does not finish made to wait
 * for the end of the race. It ranks finishers by time, everyone else by distance, and
 * the slowest finisher above them all.
 */
export const paceOf = ({ distance, time }: Result): number => distance / (time ?? TRIAL_SECONDS);

/** The pace of someone who reaches the line just as time runs out. */
export const FINISHING_PACE = COURSE / TRIAL_SECONDS;

/** What a pace means: the result it came from. */
export function resultOf(pace: number): Result {
  return pace > FINISHING_PACE
    ? { distance: COURSE, time: COURSE / pace }
    : { distance: pace * TRIAL_SECONDS, time: null };
}

/*
 * Pace alone breeds knee-crawlers, one-legged skippers and creatures that fling
 * themselves forward and fall. These terms say what we would rather see. They
 * choose between gaits evolution finds; they never tell a muscle what to do.
 * All are proportions of the pace, so no cost can make standing still the
 * better choice for a creature that has only just begun to move.
 */
/** Weight of the cost of transport: energy spent per unit of weight and distance. */
const EFFORT_COST = 0.1;
/** Share of the score lost by scraping knees or belly the whole way. */
const SCRAPE_COST = 0.7;
/** Share lost if paired legs never take turns to lead. It is steep because a shuffle is so much easier to find. */
const LOPSIDED_COST = 0.95;
/** Lead changes per second that count as fully taking turns. */
const FULL_TURNS = 1.5;
/** Share lost by falling on its head or sitting down before the end. */
const QUIT_COST = 0.7;

/** One creature's attempt at the course. Trials and the stage share it, so what is shown is what is scored. */
export class Attempt implements Result {
  readonly creature: Creature;
  /** Seconds. It stops at the line. */
  clock = 0;
  distance = 0;
  /** Set on reaching the line, and taken back from anyone who falls just beyond it. */
  time: number | null = null;
  /** How it ended, or null while it goes on. */
  outcome: Outcome | null = null;

  constructor(bp: Blueprint, genome: Float32Array, world: World) {
    this.creature = new Creature(bp, genome, world);
  }

  /** The creature can walk on after its attempt has been decided, but that changes nothing. */
  step(): void {
    const c = this.creature;
    c.step();
    if (this.outcome) return;
    const now = c.steps / STEPS_PER_SECOND;
    if (this.time === null) {
      this.clock = now;
      this.distance = Math.min(COURSE, c.distance());
      if (this.distance === COURSE) this.time = now;
    }
    if (c.fallen || c.stalled) {
      this.time = null;
      this.outcome = c.fallen ? 'fell' : 'gave up';
    } else if (this.time !== null) {
      if (now >= this.time + STAY_UP_SECONDS) this.outcome = 'finished';
    } else if (now >= TRIAL_SECONDS) this.outcome = 'out of time';
  }
}

export interface TrialResult extends Result {
  /** Pace after the costs above. This is what selection sees. */
  fitness: number;
  /** Neither fell nor gave up. */
  lasted: boolean;
}

function score({ creature, distance, time, outcome }: Attempt): TrialResult {
  const { gait, body } = creature;
  const lasted = outcome === 'finished' || outcome === 'out of time';
  const pace = paceOf({ distance, time });
  if (distance <= 0) return { distance, time, fitness: pace, lasted };

  let credit = 1 - SCRAPE_COST * gait.scrapeFraction;
  if (gait.pairs.length > 0) {
    const turns = Math.min(1, gait.swapsPerSecond(STEPS_PER_SECOND) / FULL_TURNS);
    credit *= 1 - LOPSIDED_COST * (1 - turns);
  }
  if (!lasted) credit *= 1 - QUIT_COST;
  const effort = body.muscleEffort / (body.totalMass * EARTH.gravity * body.length);
  credit /= 1 + (EFFORT_COST * effort) / Math.max(distance, 0.5);
  return { distance, time, fitness: pace * credit, lasted };
}

/** Pure: the same arguments always give the same result. */
export function runTrial(bp: Blueprint, genome: Float32Array, world: World): TrialResult {
  const attempt = new Attempt(bp, genome, world);
  while (!attempt.outcome) attempt.step();
  return score(attempt);
}
