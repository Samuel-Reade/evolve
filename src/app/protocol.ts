import type { FamilyTree } from '../evolve/pedigree.ts';
import type { Outcome, Result } from '../evolve/trial.ts';
import type { Blueprint } from '../sim/blueprint.ts';
import type { WorldSettings } from '../sim/world.ts';

/** Main thread to either worker: begin again with this creature. */
export interface StartMessage {
  type: 'start';
  /** Goes up by one each start. Lets everyone ignore messages still in flight from the last run. */
  run: number;
  blueprint: Blueprint;
  world: WorldSettings;
  seed: number;
  /** A brain to begin from, when the creature came from a link. */
  founder?: Float32Array;
}

/** Main thread to either worker: rest while nobody is watching. */
export interface PauseMessage {
  type: 'pause';
  paused: boolean;
}

/** Main thread to stage worker: send whole walks as still poses instead of playing them. */
export interface StillsMessage {
  type: 'stills';
  on: boolean;
}

/** Main thread to either worker: same creatures, different world. */
export interface WorldMessage {
  type: 'world';
  world: WorldSettings;
  /** Goes up by one each time. The stage repeats it, so that walks in an older world can be told apart. */
  change: number;
}

/** Main thread to either worker: the lab is open or shut, so its reports are or are not wanted. */
export interface LabMessage {
  type: 'lab';
  open: boolean;
}

/** Main thread to evolution worker: send me this member of the family tree. */
export interface PickMessage {
  type: 'pick';
  run: number;
  id: number;
}

/** Evolution worker to main thread: the one that was picked. */
export interface AncestorMessage {
  type: 'ancestor';
  run: number;
  id: number;
  /** The generation it was born in. */
  born: number;
  genome: Float32Array;
}

/** Evolution worker to main thread, after every generation. */
export interface GenerationMessage {
  type: 'generation';
  run: number;
  generation: number;
  best: { id: number } & Result;
  /** The best, then a sample of the crowd. */
  cast: Float32Array[];
}

/** Main thread to stage worker: who to put on show. */
export interface CastMessage {
  type: 'cast';
  run: number;
  /** What to call the first of the cast, which the camera follows. */
  title: string;
  /** Its id in the family tree. */
  id: number;
  cast: Float32Array[];
  /** Send them on now, and not once the present round is over. */
  atOnce: boolean;
}

/** Evolution worker to main thread, a few times a second while the lab is open. */
export interface LabReport {
  type: 'report';
  run: number;
  /** Three numbers per row: generation, pace of the best, pace of the median creature. See paceOf. */
  progress: Float32Array;
  /** Generations at which the visitor changed the world. */
  worldChanges: number[];
  /** Generations at which newcomers replaced islands that had stopped improving. */
  restarts: number[];
  tree: FamilyTree;
}

/** One brain caught in mid-thought. */
export interface Thought {
  genome: Float32Array;
  inputs: Float32Array;
  hidden: Float32Array;
  outputs: Float32Array;
}

/** The star's attempt so far. It stands still once decided, though the star may walk on for a moment. */
export interface Score {
  /** Seconds. It stops at the finish line. */
  clock: number;
  /** Body lengths. */
  distance: number;
  outcome: Outcome | null;
  /** Seconds since it crossed the finish line, or null before that. */
  sinceLine: number | null;
  /** The time to its credit: null until it crosses, and for good if it will fall or the world changed on the way. */
  time: number | null;
}

/** Stage worker to main thread: moments from the whole walk of the star, in order. */
export interface PosesMessage {
  type: 'poses';
  run: number;
  moments: FrameMessage[];
}

/** Stage worker to main thread, about 60 times a second. */
export interface FrameMessage {
  type: 'frame';
  run: number;
  /** What the star is called. */
  title: string;
  /** The star's id in the family tree. */
  id: number;
  /** The last world change the stage has heard of. */
  change: number;
  /** x, y of every joint of every performer, in cast order. */
  joints: Float32Array;
  /** One per performer: 1 if it has fallen or given up, or else 0. */
  down: Uint8Array;
  score: Score;
  /** While the lab is open: what the star is thinking. */
  thought?: Thought;
}
