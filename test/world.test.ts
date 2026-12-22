import { describe, expect, it } from 'vitest';
import { Evolution } from '../src/evolve/evolution.ts';
import { EnergyAudit } from '../src/sim/audit.ts';
import type { Blueprint } from '../src/sim/blueprint.ts';
import { Creature } from '../src/sim/creature.ts';
import { makeGround } from '../src/sim/ground.ts';
import { Body, DT } from '../src/sim/physics.ts';
import { presets, strider } from '../src/sim/presets.ts';
import { Rng } from '../src/sim/rng.ts';
import { EARTH, makeWorld, type World } from '../src/sim/world.ts';
import { drive, placeAt, randomBlueprint, randomGenome } from './helpers.ts';

const worlds: [string, World][] = [
  ['hills', makeWorld({ ...EARTH, hills: 1 })],
  ['narrow gaps', makeWorld({ ...EARTH, gaps: 0.1 })],
  ['wide gaps', makeWorld({ ...EARTH, gaps: 1 })],
  ['icy hills and gaps', makeWorld({ ...EARTH, hills: 1, gaps: 1, friction: 0.05 })],
  ['heavy hills and gaps', makeWorld({ ...EARTH, hills: 1, gaps: 1, gravity: 2 * EARTH.gravity })],
];

describe.each(worlds)('in a world with %s', (_, world) => {
  it.each(presets.map((bp): [string, Blueprint] => [bp.name, bp]))(
    '%s gains no free energy, stays in one piece and stays above ground',
    (_name, bp) => {
      const rng = new Rng(77);
      for (let k = 0; k < 20; k++) {
        const c = new Creature(bp, randomGenome(bp, rng), world);
        const { body } = c;
        placeAt(body, 1 + 1.3 * k);
        const audit = new EnergyAudit(c);
        let deepest = 0;
        let stretch = 0;
        while (c.steps < 6 / DT) {
          c.step();
          audit.check();
          stretch = Math.max(stretch, body.boneError());
          for (const [a, b] of bp.bones) {
            for (const t of [0, 0.25, 0.5, 0.75]) {
              const x = body.x[a]! * (1 - t) + body.x[b]! * t;
              const y = body.y[a]! * (1 - t) + body.y[b]! * t;
              deepest = Math.max(deepest, world.ground.heightAt(x) - y);
            }
          }
        }
        expect(audit.unexplained).toBeLessThan(0.025 * body.totalMass * world.gravity * body.length);
        expect(stretch).toBeLessThan(0.05);
        expect(deepest).toBe(0);
      }
    },
  );

  it('the same goes for any creature that can be drawn', () => {
    const rng = new Rng(78);
    for (let k = 0; k < 25; k++) {
      const bp = randomBlueprint(rng);
      const c = new Creature(bp, randomGenome(bp, rng), world);
      placeAt(c.body, 1 + 0.9 * k);
      const audit = new EnergyAudit(c);
      while (c.steps < 5 / DT) {
        c.step();
        audit.check();
        expect(c.body.boneError()).toBeLessThan(0.06);
      }
      expect(audit.unexplained).toBeLessThan(0.025 * c.body.totalMass * world.gravity * c.body.length);
      for (let i = 0; i < c.body.jointCount; i++) {
        expect(c.body.y[i]!).toBeGreaterThan(world.ground.heightAt(c.body.x[i]!));
      }
    }
  });
});

// Feet hold a slope exactly. A body balanced across a corner still rocks a little,
// so this asks only that a whole trial of it is worth less than 1% of a body length.
it.each([3, 4, 5, 6.2])('does not creep when lying on a hillside at %f m', (x) => {
  const body = new Body(strider, makeWorld({ ...EARTH, hills: 0.5 }));
  placeAt(body, x);
  for (let s = 0; s < 10 / DT; s++) body.step();
  const before = body.comX();
  for (let s = 0; s < 12 / DT; s++) body.step();
  expect(Math.abs(body.comX() - before) / body.length).toBeLessThan(0.01);
});

describe('ground', () => {
  it('starts level, and is entirely level when nothing is asked of it', () => {
    const rough = makeGround(1, 1);
    for (const x of [-50, -3, 0, 0.5]) expect(rough.heightAt(x)).toBe(0);
    expect(makeGround(0, 0).x.length).toBe(2);
  });

  it('gives the same height whichever side the search begins', () => {
    const ground = makeGround(0.7, 0.4);
    for (let x = -2; x < 40; x += 0.37) {
      expect(ground.segmentAt(x, ground.length.length - 1)).toBe(ground.segmentAt(x, 0));
    }
  });
});

describe('changing the world mid-run', () => {
  const run = () => {
    const evo = new Evolution(strider, EARTH, 6, { islands: 3, islandSize: 10 });
    for (let g = 0; g < 4; g++) evo.advance();
    const before = evo.population.map((p) => p.id).sort();
    evo.setWorld(makeWorld({ ...EARTH, hills: 0.5, friction: 0.4 }));
    const after = evo.population.map((p) => p.id).sort();
    for (let g = 0; g < 3; g++) evo.advance();
    return { evo, before, after };
  };

  it('keeps the same creatures but scores them afresh, and is repeatable', () => {
    const a = run();
    expect(a.after).toEqual(a.before);
    expect(run().evo.population).toEqual(a.evo.population);
  });

  it('lets gravity change under a moving creature', () => {
    const { body } = drive(strider, 1, () => 0);
    body.world = makeWorld({ ...EARTH, gravity: 2 });
    for (let s = 0; s < 5 / DT; s++) body.step();
    expect(body.boneError()).toBeLessThan(0.02);
  });
});
