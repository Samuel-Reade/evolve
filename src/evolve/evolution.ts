import type { Blueprint } from '../sim/blueprint.ts';
import { genomeSize } from '../sim/brain.ts';
import { Rng } from '../sim/rng.ts';
import type { World } from '../sim/world.ts';
import { paceOf, runTrial, type TrialResult } from './trial.ts';

export interface Individual extends TrialResult {
  id: number;
  /** Ids of the parents; empty in generation 0. The second is present only after a cross. */
  parents: number[];
  genome: Float32Array;
  /** This individual's own mutation step size, which is inherited and mutates too. */
  sigma: number;
}

export interface EvolutionConfig {
  /** Groups that breed apart, so one early lucky gait cannot take over everywhere. */
  islands: number;
  /** Creatures on each island. */
  islandSize: number;
  /** Generations between visits, when each island's best is copied to the next. */
  visitEvery: number;
  /** After this many generations without a 20% gain, all islands but the best start afresh. */
  patience: number;
  /** Best of each island that survive unchanged. */
  elites: number;
  tournament: number;
  crossRate: number;
  /** Most of its genes a child can have changed, as a fraction. */
  maxGeneRate: number;
  initialSigma: number;
}

export const DEFAULTS: EvolutionConfig = {
  islands: 4,
  islandSize: 25,
  visitEvery: 20,
  patience: 25,
  elites: 2,
  tournament: 3,
  crossRate: 0.3,
  maxGeneRate: 0.5,
  initialSigma: 0.4,
};

/**
 * A generational genetic algorithm: on every island keep the few best and fill
 * the rest with mutated children of tournament winners. Deterministic given seed
 * and world: it never looks at the clock.
 */
export class Evolution {
  readonly blueprint: Blueprint;
  readonly config: EvolutionConfig;
  private world!: World; // set, with everyone's scores, by setWorld
  generation = 0;
  /** Each island is sorted best first. */
  islands: Individual[][];
  /**
   * Whoever has gone farthest or, once someone finishes, fastest since the world last changed. It may be
   * long dead, and need not be `best`, since breeding also weighs how tidily they walk.
   */
  record!: Individual; // set by setWorld
  /** The generation in which each island was last given over to newcomers. */
  readonly settled: number[];
  private readonly rng: Rng;
  private nextId = 0;
  /** Newcomers are left alone until this generation, or the old guard would overrun them. */
  private quarantineEnds = 0;
  private lastProgress = { generation: 0, fitness: 0 };

  /** `founder` is a brain to start from, for instance one that arrived in a link. */
  constructor(
    bp: Blueprint,
    world: World,
    seed: number,
    config: Partial<EvolutionConfig> = {},
    founder?: Float32Array,
  ) {
    this.blueprint = bp;
    this.config = { ...DEFAULTS, ...config };
    this.rng = new Rng(seed);
    this.islands = Array.from({ length: this.config.islands }, () => this.newcomers());
    this.settled = this.islands.map(() => 0);
    if (founder) this.islands[0]![0]!.genome = founder.slice();
    this.setWorld(world);
  }

  /** Everyone alive, best first. */
  get population(): Individual[] {
    return this.islands.flat().sort(byFitness);
  }

  /** The one that selection likes most. */
  get best(): Individual {
    return this.islands.map((island) => island[0]!).sort(byFitness)[0]!;
  }

  /** Breed, test and rank one new generation. */
  advance(): void {
    const { elites, crossRate, visitEvery } = this.config;
    this.generation++;
    if (this.isStuck()) this.resettle();
    else if (this.generation % visitEvery === 0 && this.generation >= this.quarantineEnds) this.visit();
    const born: Individual[] = [];
    this.islands = this.islands.map((island, i) => {
      if (this.settled[i] === this.generation) {
        born.push(...island); // new arrivals are tested before they breed
        return island;
      }
      const next = island.slice(0, elites);
      while (next.length < island.length) {
        const mum = this.pick(island);
        const dad = this.rng.next() < crossRate ? this.pick(island) : mum;
        const child = this.breed(mum, dad);
        next.push(child);
        born.push(child);
      }
      return next;
    });
    this.evaluate(born);
  }

  /** Change the world. Old scores no longer mean anything, so everyone is tested again. */
  setWorld(world: World): void {
    this.world = world;
    this.record = this.islands[0]![0]!;
    this.evaluate(this.islands.flat());
    this.lastProgress = { generation: this.generation, fitness: this.best.fitness };
  }

  private evaluate(untested: Individual[]): void {
    for (const ind of untested) {
      Object.assign(ind, runTrial(this.blueprint, ind.genome, this.world));
      if (paceOf(ind) > paceOf(this.record)) this.record = ind;
    }
    for (const island of this.islands) island.sort(byFitness);
  }

  private newcomers(): Individual[] {
    const size = genomeSize(this.blueprint);
    return Array.from({ length: this.config.islandSize }, () => {
      const genome = Float32Array.from({ length: size }, () => this.rng.normal() * 0.6);
      return this.newborn(genome, this.config.initialSigma, []);
    });
  }

  /**
   * Asking for a sizeable gain matters. An unlucky founding population creeps
   * forward a little for ever, and that must not count as getting somewhere.
   */
  private isStuck(): boolean {
    const { fitness } = this.best;
    if (fitness > this.lastProgress.fitness * 1.2) {
      this.lastProgress = { generation: this.generation, fitness };
    }
    return this.generation - this.lastProgress.generation >= this.config.patience;
  }

  /** Empty every island but the best one and fill it with random newcomers. */
  private resettle(): void {
    const { best } = this;
    this.islands = this.islands.map((island, i) => {
      if (island[0] === best) return island;
      this.settled[i] = this.generation;
      return this.newcomers();
    });
    this.lastProgress = { generation: this.generation, fitness: best.fitness };
    this.quarantineEnds = this.generation + this.config.patience;
  }

  /** Each island's worst makes way for the best of the one before. */
  private visit(): void {
    if (this.islands.length < 2) return;
    const travellers = this.islands.map((island) => island[0]!);
    this.islands.forEach((island, i) => {
      const from = (i + travellers.length - 1) % travellers.length;
      island[island.length - 1] = travellers[from]!;
      island.sort(byFitness);
    });
  }

  private pick(island: Individual[]): Individual {
    let best = this.rng.int(island.length);
    for (let i = 1; i < this.config.tournament; i++) {
      best = Math.min(best, this.rng.int(island.length)); // sorted, so lower wins
    }
    return island[best]!;
  }

  private breed(mum: Individual, dad: Individual): Individual {
    const { rng } = this;
    const step = rng.next();
    const sigma = Math.min(1, Math.max(0.02, mum.sigma * (step < 1 / 3 ? 1.25 : step < 2 / 3 ? 0.8 : 1)));
    // Mostly small edits that polish a gait, now and then a big one that escapes a rut.
    const u = rng.next();
    const geneRate = 0.02 + this.config.maxGeneRate * u * u;
    const genome = mum.genome.slice();
    for (let i = 0; i < genome.length; i++) {
      if (dad !== mum && rng.next() < 0.5) genome[i] = dad.genome[i]!;
      if (rng.next() < geneRate) genome[i]! += rng.normal() * sigma;
    }
    return this.newborn(genome, sigma, dad === mum ? [mum.id] : [mum.id, dad.id]);
  }

  private newborn(genome: Float32Array, sigma: number, parents: number[]): Individual {
    return { id: this.nextId++, parents, genome, sigma, distance: 0, time: null, fitness: 0, lasted: false };
  }
}

/** Best first. Ties break by age, so the order never depends on the sort. */
function byFitness(a: Individual, b: Individual): number {
  return b.fitness - a.fitness || a.id - b.id;
}
