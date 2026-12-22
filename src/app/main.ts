import { COURSE, paceOf } from '../evolve/trial.ts';
import { decodeShared, encodeShared, type Shared } from '../share/link.ts';
import type { Blueprint } from '../sim/blueprint.ts';
import { presets } from '../sim/presets.ts';
import { EARTH, makeWorld, type World, type WorldSettings } from '../sim/world.ts';
import { Editor } from './editor.ts';
import { Lab } from './lab/lab.ts';
import { Landing } from './landing.ts';
import { Scene } from './paper/scene.ts';
import type {
  AncestorMessage, CastMessage, FrameMessage, GenerationMessage, LabMessage, LabReport, PauseMessage, PickMessage,
  PosesMessage, Score, StartMessage, StillsMessage, WorldMessage,
} from './protocol.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
const picker = $<HTMLSelectElement>('creature');
const sliders = {
  gravity: $<HTMLInputElement>('gravity'),
  ice: $<HTMLInputElement>('ice'),
  hills: $<HTMLInputElement>('hills'),
  gaps: $<HTMLInputElement>('gaps'),
};
const trySlider = $<HTMLInputElement>('try');

const evolution = new Worker(new URL('./evolution.worker.ts', import.meta.url), { type: 'module' });
const stage = new Worker(new URL('./stage.worker.ts', import.meta.url), { type: 'module' });
const tellBoth = (message: StartMessage | WorldMessage | PauseMessage | LabMessage) => {
  stage.postMessage(message);
  evolution.postMessage(message);
};

/** Presets, then anything drawn here or opened from a link. */
const creatures: Blueprint[] = [];
let world: World = EARTH;
let run = 0;
let seed = 0;
let latest: GenerationMessage | null = null;
let frame: FrameMessage | null = null;
/** The walk as still poses, for visitors who asked for less motion. */
let poses: FrameMessage[] | null = null;

/** A brain worth watching again. */
interface Try {
  /** Who it belongs to, in the family tree. */
  id: number;
  title: string;
  generation: number;
  genome: Float32Array;
}
/** Everyone who has been the best so far, in order. */
let tries: Try[] = [];
/** The earlier try on stage, or null while the stage keeps up with evolution. */
let past: Try | null = null;
/** The title of the first ever to finish, until it has been seen to cross the line. */
let firstFinisher: string | null = null;
/** World changes so far. */
let change = 0;
/** The best time anyone has been seen to set in this world. Evolution is usually ahead of it. */
let seenTime: number | null = null;
/** The best distance to show until then. */
let farthest = 0;

// ---- Runs ----

function start(newSeed: number, founder?: Float32Array): void {
  seed = newSeed;
  tries = [];
  trySlider.max = '0';
  latest = null;
  frame = null;
  poses = null;
  firstFinisher = null;
  forgetBest();
  lab.begin(current());
  tellBoth({ type: 'start', run: ++run, blueprint: current(), world: settingsOf(world), seed, founder });
  $('seed').textContent = String(seed);
  watch(null);
  if (!founder) return;
  // Whoever arrived in a link goes on first, alone. Evolution numbers a founder 0.
  const arrived: Try = { id: 0, title: `${current().name} as it arrived`, generation: 0, genome: founder };
  tries.push(arrived);
  perform(arrived.title, arrived.id, [arrived.genome], true);
}

/** The only unseeded choice on the page. */
const startAfresh = () => {
  history.replaceState(null, '', location.pathname + location.search);
  start(Math.floor(Math.random() * 1e6));
};

const current = () => creatures[picker.selectedIndex]!;

function addCreature(bp: Blueprint): void {
  creatures.push(bp);
  picker.add(new Option(bp.name));
  picker.selectedIndex = creatures.length - 1;
}

evolution.onmessage = ({ data }: MessageEvent<GenerationMessage | AncestorMessage | LabReport>) => {
  if (data.run !== run) return;
  if (data.type === 'report') return lab.receive(data);
  if (data.type === 'ancestor') {
    return watch({ id: data.id, title: `Ancestor from generation ${data.born}`, generation: data.born, genome: data.genome });
  }
  const { generation, best, cast } = data;
  const firstFinish = best.time !== null && latest?.best.time === null;
  if (firstFinish) firstFinisher = titleOf(generation);
  else if (best.time === null) firstFinisher = null; // the world has changed
  latest = data;
  $('generation').textContent = String(generation);
  if (best.time === null) farthest = Math.max(0, best.distance);
  showBest();
  if (tries.at(-1)?.id !== best.id) {
    tries.push({ id: best.id, title: titleOf(generation), generation, genome: cast[0]! });
    trySlider.max = String(tries.length - 1);
  }
  if (!past) keepUp(data, firstFinish); // which is worth cutting a round short for
};
stage.onmessage = ({ data }: MessageEvent<FrameMessage | PosesMessage>) => {
  if (data.run !== run) return;
  if (data.type === 'poses') poses = data.moments;
  else frame = data;
  const { title, id, score, change: at } = data.type === 'poses' ? data.moments.at(-1)! : data;
  lab.show(id);
  if (at === change) credit(score);
  if (title === firstFinisher && score.distance >= COURSE) {
    firstFinisher = null;
    say('First finish! Now the fastest time wins.', 2600); // gone before the next round sets off
  }
};

// ---- The best so far, as seen on stage ----

function forgetBest(): void {
  seenTime = null;
  farthest = 0;
}

/** A time goes up when its owner crosses the line on stage, and not when evolution finds it. */
function credit({ time, distance }: Score): void {
  if (time !== null && (seenTime === null || time < seenTime)) seenTime = time;
  // Evolution has a finisher that has yet to be seen, so go by what can be seen.
  else if (seenTime === null && latest && latest.best.time !== null && distance > farthest) farthest = distance;
  else return;
  showBest();
}

function showBest(): void {
  const finished = seenTime !== null;
  $('best-name').textContent = finished ? 'Best time' : 'Best';
  $('best').textContent = (seenTime ?? farthest).toFixed(1);
  $('best-unit').textContent = finished ? 'seconds' : `of ${COURSE}`;
  $('best-of').hidden = finished;
  lab.see(paceOf(seenTime === null ? { distance: farthest, time: null } : { distance: COURSE, time: seenTime }));
}

// ---- Then and now ----

const titleOf = (generation: number) => `Best of generation ${generation}`;

function perform(title: string, id: number, cast: Float32Array[], atOnce: boolean): void {
  const message: CastMessage = { type: 'cast', run, title, id, cast, atOnce };
  stage.postMessage(message);
}

/** Show the present: the best so far and its crowd. */
function keepUp({ generation, best, cast }: GenerationMessage, atOnce: boolean): void {
  perform(titleOf(generation), best.id, cast, atOnce);
}

/** Put an earlier try on stage by itself, or go back to the present. */
function watch(which: Try | null): void {
  const returning = past !== null && which === null;
  past = which;
  $('past').hidden = !past;
  $('earlier').textContent = past ? 'Back to now' : 'Earlier tries';
  if (past) {
    perform(past.title, past.id, [past.genome], true);
    // An ancestor picked in the lab may never have been the best: point at whoever was, at the time.
    const { generation } = past;
    const at = tries.includes(past) ? tries.indexOf(past) : tries.filter((t) => t.generation <= generation).length - 1;
    trySlider.value = String(at);
    trySlider.ariaValueText = past.title;
  } else if (returning && latest) keepUp(latest, true);
}

$('earlier').onclick = () => watch(past ? null : (tries[0] ?? null));
trySlider.oninput = () => watch(tries[Number(trySlider.value)] ?? null);

// ---- World ----

function readSliders(): WorldSettings {
  return {
    gravity: EARTH.gravity * Number(sliders.gravity.value),
    friction: EARTH.friction * (1 - 0.95 * Number(sliders.ice.value)),
    hills: Number(sliders.hills.value),
    gaps: Number(sliders.gaps.value),
  };
}

function showOnSliders({ gravity, friction, hills, gaps }: WorldSettings): void {
  sliders.gravity.value = String(gravity / EARTH.gravity);
  sliders.ice.value = String((1 - friction / EARTH.friction) / 0.95);
  sliders.hills.value = String(hills);
  sliders.gaps.value = String(gaps);
}

/** The part of a world that can be posted; workers rebuild the ground themselves. */
function settingsOf({ gravity, friction, hills, gaps }: World): WorldSettings {
  return { gravity, friction, hills, gaps };
}

let settling = 0;
for (const slider of Object.values(sliders)) {
  slider.oninput = () => {
    // Wait for a dragged slider to pause: evolution re-tests everyone on each change.
    clearTimeout(settling);
    settling = window.setTimeout(() => {
      world = makeWorld(readSliders());
      forgetBest();
      tellBoth({ type: 'world', world: settingsOf(world), change: ++change });
    }, 150);
  };
}

// ---- Lab ----

const lab = new Lab((id) => {
  const message: PickMessage = { type: 'pick', run, id };
  evolution.postMessage(message);
});

$('look').onclick = () => {
  lab.toggle(!lab.isOpen);
  $('look').setAttribute('aria-pressed', String(lab.isOpen));
  tellBoth({ type: 'lab', open: lab.isOpen });
};

// ---- Links ----

function openLink(): boolean {
  if (!location.hash.startsWith('#c=')) return false;
  const found = decodeShared(location.hash.slice(3));
  if (!found) {
    if (screen === 'landing') $('landing-note').textContent = 'That link is damaged, but you can start a new creature here.';
    else say('That link is damaged, so nothing has changed.');
    return false;
  }
  world = makeWorld(found.world);
  showOnSliders(found.world);
  addCreature(found.blueprint);
  start(found.seed, found.genome);
  say(`${found.blueprint.name} arrived from a link, brain and all.`);
  return true;
}

$('copy').onclick = async () => {
  // What you see is what you send.
  const chosen = past ?? (latest && { genome: latest.cast[0]!, generation: latest.generation });
  if (!chosen) return;
  const parcel: Shared = { blueprint: current(), genome: chosen.genome, world: settingsOf(world), seed };
  const hash = `#c=${encodeShared(parcel)}`;
  history.replaceState(null, '', hash);
  try {
    await navigator.clipboard.writeText(location.href);
    say(`Link copied. It holds ${current().name} and its brain from generation ${chosen.generation}.`);
  } catch {
    say('The link is in the address bar. This browser would not let me copy it.');
  }
};

window.onhashchange = () => {
  if (openLink()) goTo('show');
};

// ---- Screens ----

let screen: 'landing' | 'show' | 'editor' = 'landing';

function goTo(next: typeof screen): void {
  screen = next;
  $('landing').hidden = next !== 'landing';
  $('show').hidden = next !== 'show';
  if (next !== 'editor') editor.close();
  rest();
}

new Landing((preset) => {
  if (preset === null) return draw(null);
  picker.selectedIndex = preset;
  startAfresh();
  goTo('show');
});

const editor = new Editor((bp) => {
  addCreature(bp);
  startAfresh();
  goTo('show');
}, () => goTo(run === 0 ? 'landing' : 'show')); // with nobody walking yet, there is no show to go back to

function draw(from: Blueprint | null): void {
  goTo('editor');
  editor.open(from);
}
$('draw').onclick = () => draw(current());

/** Evolving is hard work for a phone, so stop while drawing or out of sight. */
function rest(): void {
  tellBoth({ type: 'pause', paused: screen !== 'show' || document.hidden });
}
document.onvisibilitychange = rest;

// ---- Less motion ----

const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
let stills = false;

function setStills(on: boolean): void {
  stills = on;
  frame = null;
  poses = null;
  const message: StillsMessage = { type: 'stills', on };
  stage.postMessage(message);
  $('play').hidden = !lessMotion.matches;
  $('play').textContent = on ? 'Play the walks' : 'Hold still';
}
$('play').onclick = () => setStills(!stills);
lessMotion.onchange = () => setStills(lessMotion.matches);

// ---- Page ----

const scene = new Scene();

let quiet = 0;
function say(text: string, milliseconds = 8000): void {
  $('message').textContent = text;
  clearTimeout(quiet);
  quiet = window.setTimeout(() => ($('message').textContent = ''), milliseconds);
}

function paint(): void {
  requestAnimationFrame(paint);
  if (screen !== 'show') return;
  const show = { blueprint: current(), world, best: latest?.best ?? null };
  if (stills) {
    if (!poses) return;
    scene.drawStill(canvas, show, poses);
    lab.think(poses[1]!);
  } else if (frame) {
    scene.draw(canvas, show, frame);
    lab.think(frame);
  }
}

for (const bp of presets) addCreature(bp);
picker.selectedIndex = 0;
picker.onchange = startAfresh;
$('again').onclick = startAfresh;
// A link or a seed asks for a particular run, so it goes straight there.
const asked = Number(new URLSearchParams(location.search).get('seed'));
if (openLink()) goTo('show');
else if (asked) {
  start(asked);
  goTo('show');
} else goTo('landing');
if (lessMotion.matches) setStills(true);
paint();
