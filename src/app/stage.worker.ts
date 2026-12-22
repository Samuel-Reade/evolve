import { Attempt } from '../evolve/trial.ts';
import type { Blueprint } from '../sim/blueprint.ts';
import type { Creature } from '../sim/creature.ts';
import { STEPS_PER_SECOND } from '../sim/physics.ts';
import { makeWorld, type World } from '../sim/world.ts';
import type {
  CastMessage, FrameMessage, LabMessage, PauseMessage, PosesMessage, StartMessage, StillsMessage, Thought, WorldMessage,
} from './protocol.ts';

/** Plays a few creatures at real speed so they can be watched. */

/** How long everyone walks on once the star's attempt is decided, so that the ending can be seen. */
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
let labOpen = false;
/** Show whole walks as poses, for visitors who asked for less motion. */
let stills = false;
let nextStills = 0;
let paused = false;
/** Seconds since the star's attempt was decided. */
let encore = 0;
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
    for (const p of performers) for (let i = 0; i < STEPS_PER_FRAME; i++) p.step();
    if (performers[0]?.outcome) encore += FRAME_SECONDS;
  }
  if (performers.length > 0) sendFrame();
}, 4);

const roundIsOver = () => performers.length === 0 || encore > ENCORE_SECONDS;

/** Gravity and grip change under moving feet. New ground sends everyone back to the start line. */
function changeWorld(next: World): void {
  nextStills = 0;
  const sameGround = world?.hills === next.hills && world.gaps === next.gaps;
  world = next;
  if (sameGround) for (const p of performers) p.creature.body.world = next;
  else if (!stills) raiseCurtain();
}

function raiseCurtain(): void {
  if (!blueprint || !world || !waiting) return;
  const bp = blueprint;
  const w = world;
  const cast = stills ? waiting.cast.slice(0, 1) : waiting.cast;
  performers = cast.map((genome) => new Attempt(bp, genome, w));
  title = waiting.title;
  encore = 0;
}

/** Run the star's attempt from start to finish at once, and send a few moments from it. */
function sendPoses(): void {
  raiseCurtain();
  const star = performers[0]!;
  const walk = [snapshot()];
  while (!star.outcome) {
    for (let i = 0; i < STEPS_PER_FRAME; i++) star.step();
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
  const jointCount = star.creature.body.jointCount;
  const joints = new Float32Array(performers.length * jointCount * 2);
  let n = 0;
  for (const { creature: { body } } of performers) {
    for (let j = 0; j < jointCount; j++) {
      joints[n++] = body.x[j]!;
      joints[n++] = body.y[j]!;
    }
  }
  return {
    type: 'frame',
    run,
    title,
    joints,
    down: Uint8Array.from(performers, ({ creature: c }) => (c.fallen || c.stalled ? 1 : 0)),
    score: { clock: star.clock, distance: star.distance, outcome: star.outcome },
    ...(labOpen ? { thought: readThought(star.creature) } : {}),
  };
}

function readThought({ brain, body }: Creature): Thought {
  return {
    genome: brain.genome,
    inputs: Float32Array.from(brain.inputs),
    hidden: Float32Array.from(brain.hidden),
    outputs: Float32Array.from(body.command),
  };
}
