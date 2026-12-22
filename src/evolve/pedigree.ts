import type { Evolution, Individual } from './evolution.ts';
import { paceOf } from './trial.ts';

/** Someone in the family tree. */
export interface Member {
  readonly self: Individual;
  /** The generation it was born in. */
  readonly born: number;
  readonly island: number;
  /** Its rank on that island when it was born; 0 is best. */
  readonly place: number;
}

/** The tree as plain columns, one row per member, parents always before their children. */
export interface FamilyTree {
  id: Int32Array;
  born: Int32Array;
  island: Uint8Array;
  place: Uint8Array;
  /** Row of the mother, or -1 for someone who came from nowhere. */
  mother: Int32Array;
  /** How it did when last tested: see paceOf. */
  pace: Float32Array;
  /** 1 for the living and their ancestors, 0 for families that died out. */
  survives: Uint8Array;
  /** Rows from the first ancestor of the record holder down to the holder. */
  line: Int32Array;
}

/** Generations between fossils: the best of every island, remembered even if their family dies out. */
const FOSSIL_EVERY = 10;

const mother = (m: Member): number | undefined => m.self.parents[0];

/**
 * Remembers who came from whom. It only watches: evolution goes the same way with or
 * without it. A child of two parents is filed under the first, which gave it its
 * mutation rate and at least half its genes. Nearly everyone who ever lived left no
 * descendants, and those are forgotten, or a long run would fill the memory. A few
 * become fossils, so that the tree also shows families that lost.
 */
export class Pedigree {
  /** Generations in which newcomers replaced the islands that were getting nowhere. */
  readonly restarts: number[] = [];
  /** Someone to remember even if their family dies out: whoever is on show. */
  pinned: number | null = null;
  private members = new Map<number, Member>();
  private living: number[] = [];
  private readonly fossils = new Set<number>();
  private leaders: number[] = [];
  private record = -1;
  private pruneAt = 2000;

  /** Call once at the start and once after every generation. */
  observe({ generation, islands, settled, record }: Evolution): void {
    this.record = record.id;
    if (generation > 0 && settled.includes(generation)) this.restarts.push(generation);
    islands.forEach((island, i) => {
      // Remember the last best of whoever lived here before.
      if (generation > 0 && settled[i] === generation) this.fossils.add(this.leaders[i]!);
      island.forEach((self, place) => {
        if (!this.members.has(self.id)) this.members.set(self.id, { self, born: generation, island: i, place });
      });
    });
    this.leaders = islands.map((island) => island[0]!.id);
    if (generation % FOSSIL_EVERY === 0) for (const id of this.leaders) this.fossils.add(id);
    this.living = islands.flat().map((ind) => ind.id);
    if (this.members.size > this.pruneAt) this.prune();
  }

  find(id: number): Member | undefined {
    return this.members.get(id);
  }

  /** From the first ancestor down to this one, mothers only. */
  lineage(id: number): Member[] {
    const line: Member[] = [];
    for (let m = this.members.get(id); m; m = this.members.get(mother(m) ?? -1)) line.push(m);
    return line.reverse();
  }

  tree(): FamilyTree {
    this.prune();
    const survivors = this.withAncestors(this.living);
    const all = [...this.members.values()];
    const row = new Map(all.map((m, i) => [m.self.id, i]));
    return {
      id: Int32Array.from(all, (m) => m.self.id),
      born: Int32Array.from(all, (m) => m.born),
      island: Uint8Array.from(all, (m) => m.island),
      place: Uint8Array.from(all, (m) => m.place),
      mother: Int32Array.from(all, (m) => row.get(mother(m) ?? -1) ?? -1),
      pace: Float32Array.from(all, (m) => paceOf(m.self)),
      survives: Uint8Array.from(all, (m) => (survivors.has(m.self.id) ? 1 : 0)),
      line: Int32Array.from(this.lineage(this.record), (m) => row.get(m.self.id)!),
    };
  }

  private withAncestors(ids: number[]): Set<number> {
    const found = new Set<number>();
    for (const id of ids) {
      for (let m = this.members.get(id); m && !found.has(m.self.id); m = this.members.get(mother(m) ?? -1)) {
        found.add(m.self.id);
      }
    }
    return found;
  }

  private prune(): void {
    const { living, fossils, record, pinned } = this;
    const kept = this.withAncestors([...living, ...fossils, record, ...(pinned === null ? [] : [pinned])]);
    this.members = new Map([...this.members].filter(([id]) => kept.has(id)));
    this.pruneAt = 2 * this.members.size + 2000;
  }
}
