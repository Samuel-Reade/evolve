import { describe, expect, it } from 'vitest';
import { Attempt, COURSE, FINISHING_PACE, paceOf, resultOf, runTrial, TRIAL_SECONDS } from '../src/evolve/trial.ts';
import type { Blueprint } from '../src/sim/blueprint.ts';
import { genomeSize } from '../src/sim/brain.ts';
import { strider } from '../src/sim/presets.ts';
import { Rng } from '../src/sim/rng.ts';
import { EARTH } from '../src/sim/world.ts';
import { randomGenome } from './helpers.ts';

/** Stands wherever it is put, for as long as it likes. */
const stool: Blueprint = {
  name: 'Stool',
  joints: [{ x: -0.4, y: 0.05 }, { x: 0.4, y: 0.05 }, { x: 0, y: 0.6 }],
  bones: [[0, 1], [1, 2], [2, 0]],
  muscles: [[0, 1]],
  pins: [],
};

const limp = (bp: Blueprint) => new Attempt(bp, new Float32Array(genomeSize(bp)), EARTH);

/** Carry a creature forward by hand, in body lengths. */
function carry({ creature: { body } }: Attempt, lengths: number): void {
  for (let i = 0; i < body.jointCount; i++) body.x[i]! += lengths * body.length;
}

const finish = (attempt: Attempt) => {
  while (!attempt.outcome) attempt.step();
  return attempt;
};

describe('the referee', () => {
  it('times a finish at the line, once the creature has stayed up beyond it', () => {
    const attempt = limp(stool);
    for (let s = 0; s < 240; s++) attempt.step();
    carry(attempt, COURSE + 0.1);
    attempt.step();
    expect(attempt.outcome).toBeNull(); // not yet
    finish(attempt);
    expect(attempt).toMatchObject({ outcome: 'finished', time: 241 / 240, clock: 241 / 240, distance: COURSE });
    expect(attempt.creature.steps).toBe(241 + 480);
  });

  it('gives nothing for falling over the line', () => {
    const attempt = limp(strider); // no muscle moves, so it topples on its head
    carry(attempt, COURSE - 0.05);
    finish(attempt);
    expect(attempt).toMatchObject({ outcome: 'fell', time: null, distance: COURSE });
    expect(paceOf(attempt)).toBeLessThanOrEqual(FINISHING_PACE);
  });

  it('gives up on a creature that stands still, and stops one that is too slow', () => {
    expect(finish(limp(stool)).outcome).toBe('gave up');
    const slow = limp(stool);
    while (!slow.outcome) {
      carry(slow, 0.3 / 240);
      slow.step();
    }
    expect(slow).toMatchObject({ outcome: 'out of time', time: null, clock: TRIAL_SECONDS });
    expect(slow.distance).toBeCloseTo(0.3 * TRIAL_SECONDS, 1);
  });

  it('is not swayed by anything that happens afterwards, so the stage can let them walk on', () => {
    const attempt = finish(limp(stool));
    const { outcome, distance, clock, time } = attempt;
    carry(attempt, COURSE);
    for (let s = 0; s < 1000; s++) attempt.step();
    expect(attempt).toMatchObject({ outcome, distance, clock, time });
  });

  it('reaches the same verdict on stage as in a trial', () => {
    const genome = randomGenome(strider, new Rng(4));
    const { distance, time } = finish(new Attempt(strider, genome, EARTH));
    expect(runTrial(strider, genome, EARTH)).toMatchObject({ distance, time });
  });
});

describe('pace', () => {
  it('ranks finishers by time, everyone else by distance, and any finisher above the rest', () => {
    const order = [
      { distance: COURSE, time: 8 },
      { distance: COURSE, time: 8.1 },
      { distance: COURSE, time: TRIAL_SECONDS - 0.1 },
      { distance: COURSE - 0.1, time: null },
      { distance: 2, time: null },
      { distance: -1, time: null },
    ];
    const paces = order.map(paceOf);
    expect(paces).toEqual([...paces].sort((a, b) => b - a));
    expect(new Set(paces).size).toBe(order.length);
    for (const [i, { distance, time }] of order.entries()) {
      const back = resultOf(paces[i]!);
      expect(back.distance).toBeCloseTo(distance, 9);
      if (time === null) expect(back.time).toBeNull();
      else expect(back.time).toBeCloseTo(time, 9);
    }
  });
});
