import { describe, expect, it } from 'vitest';
import { Evolution } from '../src/evolve/evolution.ts';
import { runTrial } from '../src/evolve/trial.ts';
import { cleanName, decodeShared, encodeShared, type Shared } from '../src/share/link.ts';
import { LIMITS } from '../src/sim/blueprint.ts';
import { presets, strider } from '../src/sim/presets.ts';
import { Rng } from '../src/sim/rng.ts';
import { EARTH, makeWorld } from '../src/sim/world.ts';
import { pinned, randomBlueprint, randomGenome } from './helpers.ts';

const { ground: _, ...earth } = EARTH;
const rough = { gravity: EARTH.gravity * 0.7, friction: EARTH.friction * (1 - 0.95 * 0.35), hills: 0.55, gaps: 0.2 };
const parcel = (seed = 1): Shared => ({
  blueprint: strider,
  genome: randomGenome(strider, new Rng(seed)),
  world: earth,
  seed: 0xfffffffe,
});

describe('a shared link', () => {
  it('carries creature, brain, world and seed without changing a bit', () => {
    const rng = new Rng(5);
    const drawings = [...presets, pinned, ...Array.from({ length: 60 }, () => randomBlueprint(rng, LIMITS.joints - 2))];
    for (const blueprint of drawings) {
      const sent: Shared = { blueprint, genome: randomGenome(blueprint, rng), world: rough, seed: rng.int(2 ** 32) };
      expect(decodeShared(encodeShared(sent))).toEqual(sent);
    }
  });

  it('gives the same walk, to the last digit, after real evolution', () => {
    const world = makeWorld(rough);
    const evo = new Evolution(strider, world, 12, { islands: 2, islandSize: 12 });
    for (let g = 0; g < 6; g++) evo.advance();
    const got = decodeShared(encodeShared({ blueprint: strider, genome: evo.best.genome, world: rough, seed: 12 }))!;
    const walk = runTrial(got.blueprint, got.genome, makeWorld(got.world));
    const { distance, time, fitness } = evo.best;
    expect(walk).toMatchObject({ distance, time, fitness });
  });

  it('starts the next run from the brain that arrived', () => {
    const { genome } = parcel(3);
    const evo = new Evolution(strider, EARTH, 4, { islands: 2, islandSize: 6 }, genome);
    expect(evo.population.some((p) => p.genome.every((w, i) => w === genome[i]))).toBe(true);
    expect(evo.best.fitness).toBeGreaterThanOrEqual(runTrial(strider, genome, EARTH).fitness);
  });

  it('uses only characters that survive being pasted into a message, and stays short', () => {
    const text = encodeShared(parcel());
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(text.length).toBeLessThan(1100);
  });

  it('is refused when cut short, mistyped or nonsense', () => {
    const text = encodeShared(parcel());
    for (const n of [0, 1, 5, 40, text.length - 1]) expect(decodeShared(text.slice(0, n))).toBeNull();
    for (const nonsense of ['hello', '%%%', 'AAAA', '💥', 'A'.repeat(5000)]) expect(decodeShared(nonsense)).toBeNull();
    const rng = new Rng(8);
    for (let k = 0; k < 300; k++) {
      const at = rng.int(text.length - 2);
      const other = text[at] === 'A' ? 'B' : 'A';
      expect(decodeShared(text.slice(0, at) + other + text.slice(at + 1))).toBeNull();
    }
  });

  it('is refused when well formed but hostile', () => {
    const bad = (change: (p: Shared) => void) => {
      const p = structuredClone(parcel());
      change(p);
      return decodeShared(encodeShared(p));
    };
    expect(bad(() => {})).not.toBeNull();
    expect(bad((p) => (p.genome[7] = NaN))).toBeNull();
    expect(bad((p) => (p.genome[7] = Infinity))).toBeNull();
    expect(bad((p) => (p.genome = p.genome.slice(1)))).toBeNull();
    expect(bad((p) => (p.world.gravity = -5))).toBeNull();
    expect(bad((p) => (p.world.gaps = NaN))).toBeNull();
    expect(bad((p) => (p.blueprint.bones[0] = [0, 200]))).toBeNull();
    expect(bad((p) => (p.blueprint.bones[0] = [1, 1]))).toBeNull();
    expect(bad((p) => (p.blueprint.muscles[0] = [0, 99]))).toBeNull();
    expect(bad((p) => (p.blueprint.head = 77))).toBeNull();
    expect(bad((p) => p.blueprint.pins.push([4, 99]))).toBeNull(); // no such bone
    expect(bad((p) => p.blueprint.pins.push([0, 0]))).toBeNull(); // on the end of its own bone
    expect(bad((p) => p.blueprint.pins.push([5, 0]))).toBeNull(); // nowhere near it
    expect(bad((p) => p.blueprint.joints.push({ x: 0, y: 1 }))).toBeNull();
  });
});

it('tidies names', () => {
  expect(cleanName('  Bob\u0000\u202e ')).toBe('Bob');
  expect(cleanName('')).toBe('Nameless');
  expect([...cleanName('🦖'.repeat(40))]).toHaveLength(24);
});
