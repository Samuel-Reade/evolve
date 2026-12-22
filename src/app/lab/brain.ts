import { HIDDEN, senseNames, weightIn, weightOut } from '../../sim/brain.ts';
import { bodyLength, findFeet, type Blueprint } from '../../sim/blueprint.ts';
import { FONT, prepare } from '../paper/scene.ts';
import type { Thought } from '../protocol.ts';
import { INK } from './ink.ts';

/** A cell of the network: which layer, and which one in it. */
export interface Cell {
  layer: 'sense' | 'middle' | 'muscle';
  index: number;
}

const ROW = 20;
const RADIUS = 7;
/** Signals at least this strong are drawn at full width. */
const LOUD = 1.5;

/** Tall enough for a row per sense, so nothing overlaps however many feet someone draws. */
export const brainHeight = (bp: Blueprint): number => Math.max(260, ROW * (senseNames(bp).length + 1));

/** Where everything goes: senses, middle cells and muscles in columns, then the body. */
function layout(bp: Blueprint, width: number, height: number) {
  const counts = { sense: senseNames(bp).length, middle: HIDDEN, muscle: bp.muscles.length };
  const columns = { sense: 92, middle: 92 + (width - 92) * 0.27, muscle: 92 + (width - 92) * 0.54 };
  const at = ({ layer, index }: Cell) => {
    const gap = Math.min(34, (height - 2 * RADIUS - 6) / counts[layer]);
    return { x: columns[layer], y: height / 2 + (index - (counts[layer] - 1) / 2) * gap };
  };
  return { counts, at, body: { left: columns.muscle + 24, right: width - 6 } };
}

export function findCell(bp: Blueprint, canvas: HTMLCanvasElement, x: number, y: number): Cell | null {
  const { counts, at } = layout(bp, canvas.clientWidth, canvas.clientHeight);
  let found: Cell | null = null;
  let closest = 18;
  for (const layer of ['sense', 'middle', 'muscle'] as const) {
    for (let index = 0; index < counts[layer]; index++) {
      const p = at({ layer, index });
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < closest) {
        closest = d;
        found = { layer, index };
      }
    }
  }
  return found;
}

/** One line of plain words about a cell and what it is doing right now. */
export function describeCell(bp: Blueprint, { layer, index }: Cell, thought: Thought): string {
  if (layer === 'middle') {
    const v = thought.hidden[index]!;
    return `Middle cell ${index + 1} adds up its senses. Now ${percent(v)} ${v < 0 ? 'low' : 'high'}.`;
  }
  if (layer === 'muscle') {
    const v = thought.outputs[index]!;
    return `Muscle ${index + 1} is told to ${v < 0 ? 'shorten' : 'lengthen'}, ${percent(v)} of the way.`;
  }
  const v = thought.inputs[index]!;
  const name = senseNames(bp)[index]!;
  if (name.startsWith('Clock')) return `${name}: a steady beat inside the brain, which evolution sets the speed of.`;
  if (name === 'Tilt') return `Tilt: leaning ${Math.abs(v) < 0.1 ? 'hardly at all' : v < 0 ? 'forward' : 'back'}.`;
  if (name === 'Tilting') return `Tilting: how fast it is tipping ${v < 0 ? 'forward' : 'back'}.`;
  if (name.startsWith('Foot')) return `${name} is ${v > 0 ? 'on the ground' : 'in the air'}.`;
  return `${name} feels ${Math.abs(v) < 0.05 ? 'neither stretched nor squeezed' : v < 0 ? 'squeezed' : 'stretched'}.`;
}

const percent = (v: number) => `${Math.round(100 * Math.min(1, Math.abs(v)))}%`;

/** The network with its signals flowing, wired to the body it is driving. */
export function drawBrain(
  canvas: HTMLCanvasElement,
  bp: Blueprint,
  thought: Thought,
  /** x, y of every joint of this creature. */
  joints: Float32Array,
  focus: Cell | null,
): void {
  const ctx = prepare(canvas);
  const { counts, at, body } = layout(bp, canvas.clientWidth, canvas.clientHeight);
  const { genome, inputs, hidden, outputs } = thought;
  const isFocus = (layer: Cell['layer'], index: number) => focus?.layer === layer && focus.index === index;

  // Wires. What each carries is the cell it leaves times its weight.
  const wire = (from: Cell, to: Cell, signal: number) => {
    const strength = Math.min(1, Math.abs(signal) / LOUD);
    if (focus && !isFocus(from.layer, from.index) && !isFocus(to.layer, to.index)) return;
    const a = at(from);
    const b = at(to);
    ctx.globalAlpha = 0.12 + 0.88 * strength;
    ctx.lineWidth = 0.5 + 3 * strength;
    ctx.strokeStyle = signal < 0 ? INK.down : INK.up;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };
  ctx.lineCap = 'round';
  for (let h = 0; h < counts.middle; h++) {
    const middle: Cell = { layer: 'middle', index: h };
    for (let i = 0; i < counts.sense; i++) {
      wire({ layer: 'sense', index: i }, middle, inputs[i]! * genome[weightIn(counts.sense, i, h)]!);
    }
    for (let m = 0; m < counts.muscle; m++) {
      wire(middle, { layer: 'muscle', index: m }, hidden[h]! * genome[weightOut(counts.sense, h, m)]!);
    }
  }
  ctx.globalAlpha = 1;

  const place = fitBody(bp, joints, body.left, body.right, canvas.clientHeight);
  drawBody(ctx, bp, place, outputs, inputs, focus);

  // A thread from each muscle cell to the muscle it pulls.
  ctx.lineWidth = 1;
  for (let m = 0; m < counts.muscle; m++) {
    ctx.strokeStyle = isFocus('muscle', m) ? INK.text : INK.faint;
    const from = at({ layer: 'muscle', index: m });
    const to = middleOfMuscle(bp, place, m);
    ctx.beginPath();
    ctx.moveTo(from.x + RADIUS, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }

  const cell = (layer: Cell['layer'], index: number, value: number) => {
    const p = at({ layer, index });
    ctx.beginPath();
    ctx.arc(p.x, p.y, RADIUS, 0, 2 * Math.PI);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.globalAlpha = Math.min(1, Math.abs(value));
    ctx.fillStyle = value < 0 ? INK.down : INK.up;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = INK.text;
    ctx.lineWidth = isFocus(layer, index) ? 3 : 1.25;
    ctx.stroke();
    return p;
  };
  ctx.font = `13px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  senseNames(bp).forEach((name, i) => {
    const p = cell('sense', i, inputs[i]!);
    ctx.fillStyle = isFocus('sense', i) ? INK.text : INK.quiet;
    ctx.fillText(name, p.x - RADIUS - 6, p.y + 1);
  });
  hidden.forEach((v, h) => cell('middle', h, v));
  outputs.forEach((v, m) => cell('muscle', m, v));
}

type Place = (joint: number) => { x: number; y: number };

/** Hold the walker still in its box, the right way up and always the same size. */
function fitBody(bp: Blueprint, joints: Float32Array, left: number, right: number, height: number): Place {
  const n = bp.joints.length;
  let cx = 0, cy = 0;
  for (let j = 0; j < n; j++) {
    cx += joints[2 * j]! / n;
    cy += joints[2 * j + 1]! / n;
  }
  const scale = Math.min(right - left, height * 0.8) / (bodyLength(bp) * 1.15);
  return (j) => ({
    x: (left + right) / 2 + (joints[2 * j]! - cx) * scale,
    y: height / 2 - (joints[2 * j + 1]! - cy) * scale,
  });
}

function middleOfMuscle(bp: Blueprint, place: Place, m: number) {
  const ends = bp.muscles[m]!.flatMap((b) => bp.bones[b]!).map(place);
  return {
    x: ends.reduce((sum, p) => sum + p.x, 0) / 4,
    y: ends.reduce((sum, p) => sum + p.y, 0) / 4,
  };
}

function drawBody(
  ctx: CanvasRenderingContext2D,
  bp: Blueprint,
  place: Place,
  outputs: Float32Array,
  inputs: Float32Array,
  focus: Cell | null,
): void {
  const middle = (bone: number) => {
    const [a, b] = bp.bones[bone]!.map(place) as [ReturnType<Place>, ReturnType<Place>];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  const line = (a: ReturnType<Place>, b: ReturnType<Place>) => {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#d5d5d5';
  for (const [a, b] of bp.bones) line(place(a), place(b));

  const feet = findFeet(bp);
  const firstFoot = 4;
  const firstMuscle = firstFoot + feet.length;
  bp.muscles.forEach(([p, q], m) => {
    const v = outputs[m]!;
    const chosen =
      (focus?.layer === 'muscle' && focus.index === m) || (focus?.layer === 'sense' && focus.index === firstMuscle + m);
    ctx.strokeStyle = v < 0 ? INK.down : INK.up;
    ctx.globalAlpha = 0.25 + 0.75 * Math.abs(v);
    ctx.lineWidth = chosen ? 6 : 3;
    line(middle(p), middle(q));
  });
  ctx.globalAlpha = 1;
  feet.forEach((f, i) => {
    const at = place(f);
    const chosen = focus?.layer === 'sense' && focus.index === firstFoot + i;
    ctx.beginPath();
    ctx.arc(at.x, at.y, chosen ? 8 : 5, 0, 2 * Math.PI);
    ctx.fillStyle = inputs[firstFoot + i]! > 0 ? INK.up : '#fff';
    ctx.fill();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = INK.text;
    ctx.stroke();
  });
}
