import { COURSE, FINISHING_PACE, paceOf } from '../../evolve/trial.ts';
import { FONT, prepare } from '../paper/scene.ts';
import { INK } from './ink.ts';
import { drawCrosshair, drawTime, timeAxis } from './time.ts';

const TOP = 14;
const BOTTOM = 22;

/** Rows of three, as they arrive in a LabReport. */
export class Progress {
  readonly rows: number;
  private readonly data: Float32Array;

  constructor(data: Float32Array) {
    this.data = data;
    this.rows = data.length / 3;
  }

  generation = (row: number): number => this.data[3 * row]!;
  best = (row: number): number => this.data[3 * row + 1]!;
  typical = (row: number): number => this.data[3 * row + 2]!;

  get now(): number {
    return this.generation(this.rows - 1);
  }

  /** The last row at or before a generation: where things stood once it had been tested. */
  rowAt(generation: number): number {
    let row = this.rows - 1;
    while (row > 0 && this.generation(row) > generation) row--;
    return row;
  }
}

/**
 * One scale of pace, marked in the words used everywhere else: distances up to the
 * finish line, then times.
 */
const MARKS = [
  { pace: 0, label: '0' },
  { pace: FINISHING_PACE / 2, label: String(COURSE / 2) },
  { pace: FINISHING_PACE, label: String(COURSE) },
  ...[15, 12, 10, 8, 6, 5, 4, 3, 2].map((time) => ({ pace: paceOf({ distance: COURSE, time }), label: `${time} s` })),
];

/** Something that made the lines jump. */
export interface Event {
  generation: number;
  label: string;
}

export function drawProgress(
  canvas: HTMLCanvasElement, progress: Progress, events: Event[], hover: number | null,
): void {
  const ctx = prepare(canvas);
  const height = canvas.clientHeight;
  const axis = timeAxis(canvas.clientWidth, progress.now);
  let most = 0.2 * FINISHING_PACE;
  let least = 0;
  for (let i = 0; i < progress.rows; i++) {
    most = Math.max(most, progress.best(i), progress.typical(i));
    least = Math.min(least, progress.best(i), progress.typical(i));
  }
  const bottom = height - BOTTOM;
  const toY = (pace: number) => bottom - ((pace - least) / (most - least)) * (bottom - TOP);

  ctx.font = `12px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.lineWidth = 1;
  const line = toY(FINISHING_PACE);
  let above = Infinity;
  for (const { pace, label } of MARKS) {
    const y = Math.round(toY(pace)) + 0.5;
    const atLine = pace === FINISHING_PACE;
    if (y < TOP - 1 || above - y < 16 || (!atLine && Math.abs(y - line) < 16)) continue;
    above = y;
    ctx.strokeStyle = atLine ? INK.faint : INK.grid;
    ctx.beginPath();
    ctx.moveTo(axis.left, y);
    ctx.lineTo(axis.right, y);
    ctx.stroke();
    ctx.fillStyle = INK.quiet;
    ctx.fillText(label, axis.left - 6, y);
  }
  drawTime(ctx, axis, bottom);

  // Say why the lines jumped, wherever there is room to say it.
  ctx.textBaseline = 'alphabetic';
  let clear = Infinity;
  for (const { generation, label } of [...events].sort((a, b) => b.generation - a.generation)) {
    const x = Math.round(axis.toX(generation)) + 0.5;
    ctx.strokeStyle = INK.faint;
    ctx.beginPath();
    ctx.moveTo(x, TOP);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    const width = ctx.measureText(label).width;
    const left = Math.min(x, axis.right - width);
    if (left + width + 8 > clear) continue;
    ctx.fillStyle = INK.quiet;
    ctx.textAlign = 'left';
    ctx.fillText(label, left, TOP - 4);
    clear = left;
  }

  const curve = (value: (row: number) => number, colour: string) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < progress.rows; i++) ctx.lineTo(axis.toX(progress.generation(i)), toY(value(i)));
    ctx.stroke();
  };
  curve(progress.typical, INK.typical);
  curve(progress.best, INK.best);

  if (hover !== null) drawCrosshair(ctx, axis, hover, TOP, bottom);
  const row = hover === null ? progress.rows - 1 : progress.rowAt(hover);
  for (const [value, colour] of [[progress.typical, INK.typical], [progress.best, INK.best]] as const) {
    ctx.beginPath();
    ctx.arc(axis.toX(progress.generation(row)), toY(value(row)), 4, 0, 2 * Math.PI);
    ctx.fillStyle = colour;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fill();
  }
}
