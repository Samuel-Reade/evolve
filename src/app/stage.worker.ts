import { Attempt, COURSE, runTrial } from '../evolve/trial.ts';
import type { Blueprint } from '../sim/blueprint.ts';
import type { Creature } from '../sim/creature.ts';
import { STEPS_PER_SECOND } from '../sim/physics.ts';
import { makeWorld, type World } from '../sim/world.ts';
import type {
  CastMessage, FrameMessage, LabMessage, PauseMessage, PosesMessage, StartMessage, StillsMessage, Thought, WorldMessage,
} from './protocol.ts';

/** Plays a few creatures at real speed so they can be watched. */

/** Body lengths that anyone may walk on past the finish line. */
const RUN_OFF = 1;
/** How long the round goes on once the star's attempt is decided, so that the ending can be seen. */
const ENCORE_SECONDS = 2;
const FRAME_SECONDS = 1 / 60;
const STEPS_PER_FRAME = STEPS_PER_SECOND * FRAME_SECONDS;
/** Milliseconds a set of still poses stays up before newer walkers replace it. */
const STILLS_STAY = 6000;
/** Still poses to show from one walk. */
const POSES = 9;

let blueprint: Blueprint | null = null;
let world: World | null = null;
let waiting: CastMessage | null = null;
/** The star, then the crowd. */
let performers: Attempt[] = [];
let run = 0;
let title = '';
let id = 0;
let labOpen = false;
/** Show whole walks as poses, for visitors who asked for less motion. */
let stills = false;
let nextStills = 0;
let paused = false;
/** Seconds since the star's attempt was decided. */
let encore = 0;
/** Seconds since the star crossed the line, or null before that. */
let sinceLine: number | null = null;
/** The time the star is about to earn, if any. Known beforehand, so that a dive over the line is never credited. */
let due: number | null = null;
/** The last world change heard of. */
let change = 0;
/** The star's joints where it stopped at the end of the run-off. */
let parked: Float32Array | null = null;
let clock = 0;
let last = performance.now();

type Inbound = StartMessage | WorldMessage | PauseMessage | LabMessage | StillsMessage | CastMessage;

self.onmessage = (event: MessageEvent<Inbound>) => {
  const message = event.data;
  if (message.type === 'pause') {
    paused = message.paused;
  } else if (message.type === 'lab') {
    labOpen = message.open;
    nextStills = 0;
  } else if (message.type === 'stills') {
    stills = message.on;
    nextStills = 0;
    performers = [];
  } else if (message.type === 'start') {
    ({ blueprint, run } = message);
    world = makeWorld(message.world);
    performers = [];
    waiting = null;
    nextStills = 0;
  } else if (message.type === 'world') {
    change = message.change;
    changeWorld(makeWorld(message.world));
  } else if (message.run === run) {
    waiting = message;
    if (message.atOnce) {
      nextStills = 0;
      if (!stills) raiseCurtain();
    }
  }
};

setInterval(() => {
  const now = performance.now();
  // After a stall, slow down rather than try to catch up.
  clock += Math.min(0.05, (now - last) / 1000);
  last = now;
  if (paused) return;
  if (stills) {
    if (now > nextStills && waiting) {
      nextStills = now + STILLS_STAY;
      sendPoses();
    }
    return;
  }
  if (clock < FRAME_SECONDS) return;
  if (roundIsOver()) raiseCurtain();
  while (clock >= FRAME_SECONDS) {
    clock -= FRAME_SECONDS;
    performers.forEach(advance);
    const star = performers[0];
    if (star?.outcome) encore += FRAME_SECONDS;
    if (star?.distance === COURSE) sinceLine = (sinceLine ?? 0) + FRAME_SECONDS;
  }
  if (performers.length > 0) sendFrame();
}, 4);

/** Move one performer on by a frame, but not beyond the run-off. */
function advance(p: Attempt): void {
  const isStar = p === performers[0];
  for (let i = 0; i < STEPS_PER_FRAME; i++) {
    if (isStar && parked) return;
    if (p.creature.distance() < COURSE + RUN_OFF) p.step();
    else if (isStar) {
      parked = jointsOf(p);
      // Out of sight, let the referee see whether it stays up for long enough.
      while (!p.outcome) p.step();
    }
  }
}

const roundIsOver = () => performers.length === 0 || encore > ENCORE_SECONDS;

/** Gravity and grip change under moving feet. New ground sends everyone back to the start line. */
function changeWorld(next: World): void {
  nextStills = 0;
  const sameGround = world?.hills === next.hills && world.gaps === next.gaps;
  world = next;
  if (sameGround) {
    for (const p of performers) p.creature.body.world = next;
    due = null; // a walk through two worlds is a record in neither
  } else if (!stills) raiseCurtain();
}

function raiseCurtain(): void {
  if (!blueprint || !world || !waiting) return;
  const bp = blueprint;
  const w = world;
  const cast = stills ? waiting.cast.slice(0, 1) : waiting.cast;
  performers = cast.map((genome) => new Attempt(bp, genome, w));
  ({ title, id } = waiting);
  due = runTrial(bp, cast[0]!, w).time;
  encore = 0;
  sinceLine = null;
  parked = null;
}

/** Run the star's attempt from start to finish at once, and send a few moments from it. */
function sendPoses(): void {
  raiseCurtain();
  const star = performers[0]!;
  const walk = [snapshot()];
  while (!star.outcome) {
    advance(star);
    walk.push(snapshot());
  }
  const moments = Array.from({ length: POSES }, (_, i) => walk[Math.round((i / (POSES - 1)) * (walk.length - 1))]!);
  const message: PosesMessage = { type: 'poses', run, moments };
  self.postMessage(message);
}

function sendFrame(): void {
  const message = snapshot();
  self.postMessage(message, { transfer: [message.joints.buffer] });
}

function snapshot(): FrameMessage {
  const star = performers[0]!;
  const perPerformer = star.creature.body.jointCount * 2;
  const joints = new Float32Array(performers.length * perPerformer);
  performers.forEach((p, i) => joints.set((p === star && parked) || jointsOf(p), i * perPerformer));
  return {
    type: 'frame',
    run,
    title,
    id,
    change,
    joints,
    down: Uint8Array.from(performers, (p) => (!(p === star && parked) && (p.creature.fallen || p.creature.stalled) ? 1 : 0)),
    score: { clock: star.clock, distance: star.distance, outcome: star.outcome, sinceLine, time: star.distance === COURSE ? due : null },
    ...(labOpen ? { thought: readThought(star.creature) } : {}),
  };
}

/** x, y of every joint. */
function jointsOf({ creature: { body } }: Attempt): Float32Array {
  return Float32Array.from({ length: body.jointCount * 2 }, (_, i) => (i % 2 ? body.y : body.x)[i >> 1]!);
}

function readThought({ brain, body }: Creature): Thought {
  return {
    genome: brain.genome,
    inputs: Float32Array.from(brain.inputs),
    hidden: Float32Array.from(brain.hidden),
    outputs: Float32Array.from(body.command),
  };
}
