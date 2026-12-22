import { expect, it } from 'vitest';
import { Brain, genomeSize, HIDDEN, senseNames, weightIn, weightOut } from '../src/sim/brain.ts';
import { squash } from '../src/sim/dmath.ts';
import { Body } from '../src/sim/physics.ts';
import { presets } from '../src/sim/presets.ts';
import { Rng } from '../src/sim/rng.ts';
import { EARTH } from '../src/sim/world.ts';

it.each(presets)("the wiring drawn in the lab is the wiring $name thinks with", (bp) => {
  const rng = new Rng(4);
  const genome = Float32Array.from({ length: genomeSize(bp) }, () => rng.normal());
  const body = new Body(bp, EARTH);
  const { inputs, hidden } = new Brain(genome, body);
  const brain = new Brain(genome, body);
  for (let i = 0; i < 40; i++) {
    if (i % 8 === 0) brain.think(body, 1 / 30);
    body.step();
  }
  brain.think(body, 1 / 30);
  const n = inputs.length;
  expect(senseNames(bp)).toHaveLength(n);
  for (let h = 0; h < HIDDEN; h++) {
    let sum = genome[weightIn(n, 0, h) - 1]!; // the bias sits just before the weights
    for (let i = 0; i < n; i++) sum += brain.inputs[i]! * genome[weightIn(n, i, h)]!;
    expect(squash(sum)).toBe(brain.hidden[h]);
  }
  for (let m = 0; m < body.muscleCount; m++) {
    let sum = genome[weightOut(n, 0, m) - 1]!;
    for (let h = 0; h < HIDDEN; h++) sum += brain.hidden[h]! * genome[weightOut(n, h, m)]!;
    expect(squash(sum)).toBe(body.command[m]);
  }
  expect(weightOut(n, HIDDEN - 1, body.muscleCount - 1)).toBe(genome.length - 1);
  expect(hidden).toHaveLength(HIDDEN);
});
