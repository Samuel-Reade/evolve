import { describe, expect, it } from 'vitest';
import { Evolution } from '../src/evolve/evolution.ts';
import { paceOf, runTrial } from '../src/evolve/trial.ts';
import { pairedFeet } from '../src/sim/blueprint.ts';
import { genomeSize } from '../src/sim/brain.ts';
import { scout, strider } from '../src/sim/presets.ts';
import { EARTH, makeWorld } from '../src/sim/world.ts';

const run = (seed: number, generations: number) => {
  const evo = new Evolution(strider, EARTH, seed, { islands: 3, islandSize: 10, visitEvery: 3 });
  while (evo.generation < generations) evo.advance();
  return evo;
};

describe('evolution', () => {
  it('repeats exactly from the same seed, and differs from another', () => {
    const a = run(42, 5);
    const b = run(42, 5);
    expect(a.population).toEqual(b.population);
    expect(a.best.fitness).toBe(Math.max(...a.population.map((p) => p.fitness)));
    expect(run(43, 5).best.genome).not.toEqual(a.best.genome);
  });

  it('never loses its champion while the world stays the same', () => {
    const evo = new Evolution(strider, EARTH, 8, { islands: 3, islandSize: 10, visitEvery: 3 });
    let last = evo.best.fitness;
    for (let g = 0; g < 8; g++) {
      evo.advance();
      expect(evo.best.fitness).toBeGreaterThanOrEqual(last);
      last = evo.best.fitness;
    }
  });

  it('keeps a record that only ever improves, until the world changes', () => {
    const evo = new Evolution(strider, EARTH, 7, { islands: 3, islandSize: 10 });
    const fastest = () => Math.max(...evo.population.map(paceOf));
    let seen = fastest();
    for (let g = 0; g < 25; g++) {
      expect(paceOf(evo.record)).toBe(seen);
      evo.advance();
      seen = Math.max(seen, fastest());
    }
    evo.setWorld(makeWorld({ ...EARTH, gravity: 20 }));
    expect(paceOf(evo.record)).toBe(fastest());
    expect(paceOf(evo.record)).toBeLessThan(seen);
  });

  it('starts over elsewhere only when progress has stopped, and keeps the champion', () => {
    const evo = new Evolution(strider, EARTH, 8, { islands: 3, islandSize: 10, patience: 6 });
    let resettled = 0;
    let recent = [evo.best.fitness];
    for (let g = 1; g <= 40; g++) {
      evo.advance();
      const cleared = evo.settled.filter((when) => when === g).length;
      if (cleared > 0) {
        resettled++;
        expect(cleared).toBe(2);
        expect(evo.population.filter((p) => p.parents.length === 0).length).toBeGreaterThanOrEqual(20);
        expect(recent.at(-1)!).toBeLessThanOrEqual(recent[0]! * 1.2001); // six generations, little gained
      }
      expect(evo.best.fitness).toBeGreaterThanOrEqual(recent.at(-1)!);
      recent = [...recent, evo.best.fitness].slice(-7);
    }
    expect(resettled).toBeGreaterThan(0);
  });

  it('starts from a given brain, however badly it does', () => {
    const limp = new Float32Array(genomeSize(strider)); // never moves a muscle
    const evo = new Evolution(strider, EARTH, 8, { islands: 2, islandSize: 6 }, limp);
    const guest = evo.population.find((p) => p.id === 0)!;
    expect(guest.genome).toEqual(limp);
    expect(guest.distance).toBe(runTrial(strider, limp, EARTH).distance);
  });

  it('records a parent from an earlier birth for every child', () => {
    for (const ind of run(5, 4).population) {
      for (const p of ind.parents) expect(p).toBeLessThan(ind.id);
    }
  });

  it('replays a champion to the same result', () => {
    const { best } = run(9, 4);
    expect(runTrial(strider, best.genome, EARTH).distance).toBe(best.distance);
  });
});

it('finds left and right legs in a drawing', () => {
  expect(pairedFeet(strider)).toEqual([[5, 7]]);
  expect(pairedFeet(scout)).toEqual([[5, 7], [9, 11]]);
});
