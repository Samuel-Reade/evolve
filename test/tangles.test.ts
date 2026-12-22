import { expect, it } from 'vitest';
import { Rng } from '../src/sim/rng.ts';
import { drive, randomBlueprint } from './helpers.ts';

/** Every other drawing has limbs pinned part-way along other bones. */
const draw = (rng: Rng, k: number) => randomBlueprint(rng, 12, k % 2 ? 0.6 : 0);

// Visitors can draw anything, so the cheats have to be shut for everything, not only for the presets.

it('no drawing can travel by vibrating', () => {
  const rng = new Rng(21);
  for (let k = 0; k < 60; k++) {
    const bp = draw(rng, k);
    const sign = bp.muscles.map(() => rng.int(3) - 1);
    const still = drive(bp, 8, () => 0).farthest;
    const shaking = drive(bp, 8, (s, m) => (Math.floor(s / 4) % 2 ? 1 : -1) * sign[m]!).farthest;
    expect(shaking).toBeLessThan(still + 0.25);
  }
});

it('no drawing can launch itself', () => {
  const rng = new Rng(22);
  for (let k = 0; k < 150; k++) {
    const bp = draw(rng, k);
    const crouch = bp.muscles.map(() => rng.int(3) - 1);
    const extend = bp.muscles.map(() => rng.int(3) - 1);
    expect(drive(bp, 2, (s, m) => (s < 120 ? crouch : extend)[m]!).rise).toBeLessThan(0.2);
  }
});
