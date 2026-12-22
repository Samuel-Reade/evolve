import { describe, expect, it } from 'vitest';
import { EnergyAudit } from '../src/sim/audit.ts';
import { Creature } from '../src/sim/creature.ts';
import { Body, DT, JOINT_RADIUS } from '../src/sim/physics.ts';
import { presets, strider } from '../src/sim/presets.ts';
import { Rng } from '../src/sim/rng.ts';
import { EARTH, makeWorld } from '../src/sim/world.ts';
import { drive, pinned, randomGenome } from './helpers.ts';

/** Largest rise the energy audit may show: 2.5% of the energy to lift a creature its own length. */
const tolerance = (b: Body) => 0.025 * b.totalMass * EARTH.gravity * b.length;

describe.each([...presets, pinned])('$name obeys physics', (bp) => {
  it('gains no energy except from its muscles, whatever its brain does', () => {
    const rng = new Rng(2024);
    for (let k = 0; k < 40; k++) {
      const c = new Creature(bp, randomGenome(bp, rng), EARTH);
      const audit = new EnergyAudit(c);
      while (c.steps < 12 / DT) {
        c.step(); // deliberately carries on after a fall: landings are the hard part
        audit.check();
      }
      expect(audit.unexplained).toBeLessThan(tolerance(c.body));
    }
  });

  it('cannot travel by vibrating', () => {
    const rng = new Rng(7);
    const toppling = drive(bp, 12, () => 0).farthest;
    for (const hz of [120, 60, 30, 15]) {
      const half = 120 / hz;
      for (let k = 0; k < 12; k++) {
        const sign = bp.muscles.map(() => rng.int(3) - 1);
        const run = drive(bp, 12, (s, m) => (Math.floor(s / half) % 2 ? 1 : -1) * sign[m]!);
        expect(run.farthest).toBeLessThan(toppling + 0.2);
      }
    }
  });

  it('cannot launch itself: the best of many two-pose jumps stays low', () => {
    const rng = new Rng(11);
    for (let k = 0; k < 200; k++) {
      const crouch = bp.muscles.map(() => rng.int(3) - 1);
      const extend = bp.muscles.map(() => rng.int(3) - 1);
      const run = drive(bp, 2, (s, m) => (s < 120 ? crouch : extend)[m]!);
      expect(run.rise).toBeLessThan(0.25);
    }
  });

  it('goes nowhere without friction, however it kicks', () => {
    const run = drive(bp, 10, (s, m) => (Math.floor(s / 40 + m / 2) % 2 ? 1 : -1), makeWorld({ ...EARTH, friction: 0 }));
    expect(run.farthest).toBeLessThan(1e-9);
  });

  it('lies still once it has settled', () => {
    const { body } = drive(bp, 10, () => 0);
    const before = body.comX();
    const workBefore = body.muscleWork;
    for (let s = 0; s < 60 / DT; s++) body.step();
    expect(Math.abs(body.comX() - before)).toBeLessThan(1e-3);
    expect(Math.abs(body.muscleWork - workBefore)).toBeLessThan(1e-2);
  });

  it('keeps bones rigid and joints above ground', () => {
    const rng = new Rng(3);
    for (let k = 0; k < 20; k++) {
      const c = new Creature(bp, randomGenome(bp, rng), EARTH);
      while (c.steps < 5 / DT) {
        c.step();
        expect(c.body.boneError()).toBeLessThan(0.03);
        expect(Math.min(...c.body.y)).toBeGreaterThan(JOINT_RADIUS - 1e-3);
      }
    }
  });
});

describe('the energy audit itself', () => {
  const quiet = () => new Creature(strider, randomGenome(strider, new Rng(1), 0), EARTH);

  it('catches a single planted kick', () => {
    const c = quiet();
    const audit = new EnergyAudit(c);
    for (let s = 0; s < 480; s++) {
      if (s === 240) for (let i = 0; i < c.body.jointCount; i++) c.body.vy[i]! += 1.2;
      c.step();
      audit.check();
    }
    expect(audit.unexplained).toBeGreaterThan(tolerance(c.body));
  });

  it('catches a slow planted lift that never touches velocity', () => {
    const c = quiet();
    const audit = new EnergyAudit(c);
    for (let s = 0; s < 960; s++) {
      for (let i = 0; i < c.body.jointCount; i++) c.body.y[i]! += 0.0003 + 0.5 * 9.81 * DT * DT;
      c.body.vy.fill(0);
      c.step();
      audit.check();
    }
    expect(audit.unexplained).toBeGreaterThan(tolerance(c.body));
  });
});

it('falls as Galileo says it should', () => {
  const body = new Body(strider, EARTH);
  for (let i = 0; i < body.jointCount; i++) body.y[i]! += 10;
  const start = body.comY();
  for (let s = 0; s < 1 / DT; s++) body.step();
  expect(start - body.comY()).toBeCloseTo(9.81 / 2, 1);
});
