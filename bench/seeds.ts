/**
 * Does the starter creature learn to walk, whatever the seed?
 *
 *   node bench/seeds.ts [--creature Strider] [--seeds 20] [--jobs 4] [--generations 80] [--master N] [--limit 120]
 *
 * The world can be changed with --gravity, --friction, --hills and --gaps. With
 * --adapt N, creatures first evolve for N generations on flat Earth; the clock
 * starts when the world changes under them, as it does for a visitor.
 *
 * The goal is to go 5 body lengths without falling. The finish line is twice as far.
 * Each seed runs until it has done both or two minutes pass, and for at least
 * the given number of generations so that champions are compared fairly.
 * All times are CPU time on one core. Seeds are drawn from a fresh random master seed unless one is given, so the
 * figures cannot be tuned to a lucky set. Failures are printed, not hidden.
 */
import { randomInt } from 'node:crypto';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { Evolution } from '../src/evolve/evolution.ts';
import { Attempt, COURSE, TRIAL_SECONDS } from '../src/evolve/trial.ts';
import { EnergyAudit } from '../src/sim/audit.ts';
import { STEPS_PER_SECOND } from '../src/sim/physics.ts';
import { presets } from '../src/sim/presets.ts';
import { Rng } from '../src/sim/rng.ts';
import { EARTH, makeWorld, type WorldSettings } from '../src/sim/world.ts';

const GOAL = 5; // body lengths

const { values: args } = parseArgs({
  options: {
    creature: { type: 'string', default: 'Strider' },
    seeds: { type: 'string', default: '20' },
    jobs: { type: 'string', default: '4' },
    generations: { type: 'string', default: '80' },
    master: { type: 'string' },
    limit: { type: 'string', default: '120' },
    adapt: { type: 'string', default: '0' },
    gravity: { type: 'string', default: String(EARTH.gravity) },
    friction: { type: 'string', default: String(EARTH.friction) },
    hills: { type: 'string', default: '0' },
    gaps: { type: 'string', default: '0' },
  },
  args: isMainThread ? process.argv.slice(2) : [],
});

interface Row {
  seed: number;
  /** Best distance before any learning in this world. */
  distanceAtStart: number;
  secondsToGoal: number | null;
  generationAtGoal: number | null;
  secondsToLine: number | null;
  seconds: number;
  distance: number;
  /** The final champion's time over the course, if it finishes. */
  time: number | null;
  lasted: boolean;
  swaps: number;
  scrape: number;
  airborne: number;
  unexplained: number;
  work: number;
  /** Seconds the champion keeps walking when left running for a minute. */
  keepsGoing: number;
}

interface Job {
  creature: string;
  settings: WorldSettings;
  generations: number;
  limit: number;
  adapt: number;
}

/**
 * Time this thread has actually spent computing. On an idle machine it matches the
 * clock on the wall; on a busy one it does not blame a seed for waiting its turn.
 */
function cpuSeconds(): number {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1e6;
}

function bench(seed: number, { creature, settings, generations, limit, adapt }: Job): Row {
  const bp = presets.find((p) => p.name === creature)!;
  const world = makeWorld(settings);
  let start = cpuSeconds();
  const elapsed = () => cpuSeconds() - start;
  const evo = new Evolution(bp, adapt > 0 ? EARTH : world, seed);
  if (adapt > 0) {
    while (evo.generation < adapt) evo.advance();
    start = cpuSeconds();
    evo.setWorld(world);
  }
  const distanceAtStart = evo.record.distance;
  let secondsToGoal: number | null = null;
  let generationAtGoal: number | null = null;
  let secondsToLine: number | null = null;
  for (;;) {
    if (secondsToGoal === null && evo.record.distance >= GOAL && evo.record.lasted) {
      secondsToGoal = elapsed();
      generationAtGoal = evo.generation - adapt;
    }
    if (secondsToLine === null && evo.record.time !== null) secondsToLine = elapsed();
    const done = secondsToGoal !== null && secondsToLine !== null;
    if (elapsed() > limit || (done && evo.generation - adapt >= generations)) break;
    evo.advance();
  }
  const seconds = elapsed();

  // Replay the champion with every instrument attached.
  const attempt = new Attempt(bp, evo.record.genome, world);
  const c = attempt.creature;
  const audit = new EnergyAudit(c);
  while (!attempt.outcome) {
    attempt.step();
    audit.check();
  }
  const row = {
    seed, distanceAtStart, secondsToGoal, generationAtGoal, secondsToLine, seconds,
    distance: evo.record.distance,
    time: evo.record.time,
    lasted: evo.record.lasted,
    swaps: c.gait.swapsPerSecond(STEPS_PER_SECOND),
    scrape: c.gait.scrapeFraction,
    airborne: c.gait.airborneFraction,
    unexplained: audit.unexplained,
    work: c.body.muscleWork,
  };
  while (c.steps < 60 * STEPS_PER_SECOND && !c.fallen && !c.stalled) c.step();
  return { ...row, keepsGoing: c.steps / STEPS_PER_SECOND };
}

if (!isMainThread) {
  parentPort!.on('message', (seed: number) =>
    parentPort!.postMessage(bench(seed, workerData as Job)),
  );
} else {
  const job: Job = {
    creature: args.creature,
    settings: {
      gravity: Number(args.gravity),
      friction: Number(args.friction),
      hills: Number(args.hills),
      gaps: Number(args.gaps),
    },
    generations: Number(args.generations),
    limit: Number(args.limit),
    adapt: Number(args.adapt),
  };
  const master = args.master ? Number(args.master) : randomInt(2 ** 31);
  const rng = new Rng(master);
  const queue = Array.from({ length: Number(args.seeds) }, () => rng.int(1e6));
  const rows: Row[] = [];
  console.log(`${args.creature}, ${queue.length} seeds, master seed ${master}, at least ${args.generations} generations each`);
  console.log(`World: ${JSON.stringify(job.settings)}${job.adapt ? `, after ${job.adapt} generations on flat Earth` : ''}`);
  console.log(' seed  start    to 5 BL  to line    dist    time  lasted  swaps/s  scrape  air   unexplained  keeps going');

  await Promise.all(
    Array.from({ length: Math.min(Number(args.jobs), queue.length) }, async () => {
      const worker = new Worker(new URL(import.meta.url), {
        workerData: job,
      });
      for (let seed = queue.shift(); seed !== undefined; seed = queue.shift()) {
        const r = await new Promise<Row>((resolve, reject) => {
          worker.once('message', resolve);
          worker.once('error', reject);
          worker.postMessage(seed);
        });
        rows.push(r);
        const goal = r.secondsToGoal === null ? 'NEVER' : `${r.secondsToGoal.toFixed(1)}s g${r.generationAtGoal}`;
        console.log(
          `${String(r.seed).padStart(6)}  ${r.distanceAtStart.toFixed(1).padStart(4)}  ${goal.padStart(10)}  ` +
            `${(r.secondsToLine === null ? 'NEVER' : `${r.secondsToLine.toFixed(1)}s`).padStart(7)}  ${r.distance.toFixed(1).padStart(6)}  ` +
            `${(r.time === null ? '-' : `${r.time.toFixed(1)}s`).padStart(6)}  ` +
            `${r.lasted ? 'yes   ' : 'no    '}  ${r.swaps.toFixed(1).padStart(6)}  ${(100 * r.scrape).toFixed(0).padStart(5)}%  ` +
            `${(100 * r.airborne).toFixed(0).padStart(3)}%  ${r.unexplained.toFixed(2).padStart(6)} of ${r.work.toFixed(0)} J  ` +
            `${r.keepsGoing.toFixed(0).padStart(3)}s`,
        );
      }
      await worker.terminate();
    }),
  );

  const passed = rows.filter((r) => r.secondsToGoal !== null && r.secondsToGoal <= job.limit);
  const sorted = (f: (r: Row) => number) => rows.map(f).sort((a, b) => a - b);
  const mid = (xs: number[]) => (xs[Math.floor((xs.length - 1) / 2)]! + xs[Math.floor(xs.length / 2)]!) / 2;
  const times = passed.map((r) => r.secondsToGoal!).sort((a, b) => a - b);
  console.log(`\nReached ${GOAL} body lengths without falling, within ${job.limit}s: ${passed.length} of ${rows.length}`);
  if (times.length) console.log(`Time to goal: median ${mid(times).toFixed(1)}s, worst ${times.at(-1)!.toFixed(1)}s`);
  const lines = rows.filter((r) => r.secondsToLine !== null && r.secondsToLine <= job.limit).map((r) => r.secondsToLine!);
  lines.sort((a, b) => a - b);
  console.log(`Reached the finish line, ${COURSE} body lengths in ${TRIAL_SECONDS}s, within ${job.limit}s: ${lines.length} of ${rows.length}`);
  if (lines.length) console.log(`Time to the first finish: median ${mid(lines).toFixed(1)}s, worst ${lines.at(-1)!.toFixed(1)}s`);
  const finals = rows.flatMap((r) => (r.time === null ? [] : [r.time])).sort((a, b) => a - b);
  if (finals.length) {
    console.log(`Final champion's time: worst ${finals.at(-1)!.toFixed(1)}s, median ${mid(finals).toFixed(1)}s, best ${finals[0]!.toFixed(1)}s (${finals.length} finish)`);
  }
  const d = sorted((r) => r.distance);
  console.log(`Final distance: worst ${d[0]!.toFixed(1)}, median ${mid(d).toFixed(1)}, best ${d.at(-1)!.toFixed(1)}`);
  console.log(`Final champion itself at ${GOAL} or more, without falling: ${rows.filter((r) => r.distance >= GOAL && r.lasted).length}`);
  console.log(`Legs barely alternate (under 0.5 swaps/s): ${rows.filter((r) => r.swaps < 0.5).length}`);
  console.log(`Still walking after 60s: ${rows.filter((r) => r.keepsGoing >= 60).length}`);
}
