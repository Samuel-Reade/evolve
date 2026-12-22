// Runs evolution as fast as one core allows. Knows nothing about drawing.
import { Evolution } from '../evolve/evolution.ts';
import { Pedigree } from '../evolve/pedigree.ts';
import { paceOf } from '../evolve/trial.ts';
import { makeWorld } from '../sim/world.ts';
import type {
  AncestorMessage, GenerationMessage, LabMessage, LabReport, PauseMessage, PickMessage, StartMessage, WorldMessage,
} from './protocol.ts';

/** Size of the crowd on stage, picked from all ranks but mostly from those that walk well. */
const CROWD = 10;
/** Milliseconds between reports to the lab, which has to redraw its charts for each. */
const REPORT_EVERY = 250;

let evolution: Evolution | null = null;
let run = 0;
let paused = false;
/** True while a wake-up is already in the post, so there is never more than one. */
let scheduled = false;

let pedigree = new Pedigree();
let progress: number[] = [];
let worldChanges: number[] = [];
let labOpen = false;
let lastReport = 0;

const inbox = new MessageChannel();
inbox.port1.onmessage = work;

function schedule(): void {
  if (scheduled || paused || !evolution) return;
  scheduled = true;
  inbox.port2.postMessage(null);
}

type Inbound = StartMessage | WorldMessage | PauseMessage | LabMessage | PickMessage;

self.onmessage = ({ data }: MessageEvent<Inbound>) => {
  switch (data.type) {
    case 'pause':
      paused = data.paused;
      return schedule();
    case 'lab':
      labOpen = data.open;
      return reportToLab();
    case 'pick':
      return pick(data);
    case 'world':
      return changeWorld(data);
    case 'start':
      return start(data);
  }
};

function start({ run: next, blueprint, world, seed, founder }: StartMessage): void {
  run = next;
  evolution = new Evolution(blueprint, makeWorld(world), seed, {}, founder);
  pedigree = new Pedigree();
  progress = [];
  worldChanges = [];
  record(evolution);
  reportToLab();
  schedule();
}

function changeWorld({ world }: WorldMessage): void {
  if (!evolution) return;
  evolution.setWorld(makeWorld(world));
  worldChanges.push(evolution.generation);
  record(evolution);
  reportToLab();
}

function pick({ run: asked, id }: PickMessage): void {
  const member = asked === run ? pedigree.find(id) : undefined;
  if (!evolution || !member) return;
  pedigree.pinned = id;
  const message: AncestorMessage = { type: 'ancestor', run, id, born: member.born, genome: member.self.genome };
  self.postMessage(message);
  reportToLab();
}

function work(): void {
  scheduled = false;
  if (!evolution || paused) return;
  evolution.advance();
  record(evolution);
  if (performance.now() - lastReport > REPORT_EVERY) reportToLab();
  // Yield between generations so a new start message can get in.
  schedule();
}

/** Note where things stand, for the lab, and tell the stage. */
function record(evo: Evolution): void {
  pedigree.observe(evo);
  const paces = evo.population.map(paceOf).sort((a, b) => a - b);
  progress.push(evo.generation, paceOf(evo.record), paces[paces.length >> 1]!);
  announce(evo);
}

function announce(evo: Evolution): void {
  const { record, population } = evo;
  const crowd = Array.from(
    { length: CROWD },
    (_, i) => population[Math.floor(((i + 1) / CROWD) ** 2 * (population.length - 1))]!.genome,
  );
  const message: GenerationMessage = {
    type: 'generation',
    run,
    generation: evo.generation,
    best: { id: record.id, distance: record.distance, time: record.time },
    cast: [record.genome, ...crowd],
  };
  self.postMessage(message);
}

function reportToLab(): void {
  if (!labOpen || !evolution) return;
  lastReport = performance.now();
  const message: LabReport = {
    type: 'report',
    run,
    progress: Float32Array.from(progress),
    worldChanges,
    restarts: pedigree.restarts,
    tree: pedigree.tree(),
  };
  self.postMessage(message);
}
