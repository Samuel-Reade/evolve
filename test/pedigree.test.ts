import { describe, expect, it } from 'vitest';
import { Evolution, type Individual } from '../src/evolve/evolution.ts';
import { Pedigree } from '../src/evolve/pedigree.ts';
import { strider } from '../src/sim/presets.ts';
import { EARTH } from '../src/sim/world.ts';

const SMALL = { islands: 3, islandSize: 10, visitEvery: 3, patience: 6 };

/** Evolve while the pedigree watches, and keep a full record of our own to check it against. */
function watch(seed: number, generations: number) {
  const evo = new Evolution(strider, EARTH, seed, SMALL);
  const pedigree = new Pedigree();
  const everyone = new Map<number, { ind: Individual; born: number }>();
  const cleared = new Set<number>();
  const note = () => {
    for (const ind of evo.population) {
      if (!everyone.has(ind.id)) everyone.set(ind.id, { ind, born: evo.generation });
    }
    for (const when of evo.settled) if (when > 0) cleared.add(when);
    pedigree.observe(evo);
  };
  note();
  while (evo.generation < generations) {
    evo.advance();
    note();
  }
  return { evo, pedigree, everyone, cleared };
}

describe('the family tree', () => {
  const { evo, pedigree, everyone, cleared } = watch(8, 40);
  const tree = pedigree.tree();

  it('traces the record holder back, mother by mother, to someone who came from nowhere', () => {
    const line = pedigree.lineage(evo.record.id);
    const expected: number[] = [];
    for (let id: number | undefined = evo.record.id; id !== undefined; id = everyone.get(id)!.ind.parents[0]) {
      expected.unshift(id);
    }
    expect(line.map((m) => m.self.id)).toEqual(expected);
    expect(line.length).toBeGreaterThan(5);
    expect(line[0]!.self.parents).toEqual([]);
    expect([...tree.line].map((row) => tree.id[row])).toEqual(expected);
  });

  it('keeps every ancestor of the living, with the right birthday', () => {
    const known = new Map([...tree.id].map((id, row) => [id, row]));
    for (const { id } of evo.population) {
      for (let at: number | undefined = id; at !== undefined; at = everyone.get(at)!.ind.parents[0]) {
        const row = known.get(at)!;
        expect(tree.born[row]).toBe(everyone.get(at)!.born);
        expect(tree.survives[row]).toBe(1);
        const mum = tree.mother[row]!;
        expect(mum < 0 ? undefined : tree.id[mum]).toBe(everyone.get(at)!.ind.parents[0]);
      }
    }
  });

  it('puts mothers before their children and forgets nearly everyone else', () => {
    tree.mother.forEach((mum, row) => expect(mum).toBeLessThan(row));
    expect(tree.id.length).toBeLessThan(everyone.size / 3);
  });

  it('remembers restarts, and leaves fossils of families that died out', () => {
    expect(cleared.size).toBeGreaterThan(0);
    expect(pedigree.restarts).toEqual([...cleared]);
    expect(tree.survives.includes(0)).toBe(true);
  });

  it('holds on to whoever is on show', () => {
    const shown = [...everyone.keys()].find((id) => !tree.id.includes(id) && everyone.get(id)!.born < 5);
    const again = watch(8, 0);
    again.pedigree.pinned = shown!;
    while (again.evo.generation < 40) {
      again.evo.advance();
      again.pedigree.observe(again.evo);
    }
    expect(again.pedigree.tree().id).toContain(shown);
  });

  it('does not change what evolves', () => {
    const alone = new Evolution(strider, EARTH, 8, SMALL);
    while (alone.generation < 40) alone.advance();
    expect(alone.population).toEqual(evo.population);
  });
});
