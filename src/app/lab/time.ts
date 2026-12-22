import { FONT } from '../paper/scene.ts';
import { INK } from './ink.ts';

/** The progress graph and the family tree share one axis, so the same moment lines up in both. */
const LEFT = 30;
const RIGHT = 14;

export interface TimeAxis {
  left: number;
  right: number;
  toX: (generation: number) => number;
  toGeneration: (x: number) => number;
  now: number;
}

export function timeAxis(width: number, now: number): TimeAxis {
  const left = LEFT;
  const right = width - RIGHT;
  const span = Math.max(now, 10);
  return {
    left,
    right,
    now,
    toX: (g) => left + (g / span) * (right - left),
    toGeneration: (x) => Math.max(0, Math.min(now, Math.round(((x - left) / (right - left)) * span))),
  };
}

/** Round numbers from 0 to `most`, no more than `count` of them after 0. */
export function ticks(most: number, count: number): number[] {
  const rough = Math.max(1e-9, most) / count;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * size).find((s) => s >= rough)!);
  return Array.from({ length: Math.floor(most / step) + 1 }, (_, i) => i * step);
}

export function drawTime(ctx: CanvasRenderingContext2D, axis: TimeAxis, bottom: number): void {
  ctx.font = `12px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK.quiet;
  for (const g of ticks(Math.max(axis.now, 10), Math.min(6, (axis.right - axis.left) / 60))) {
    const x = axis.toX(g);
    ctx.textAlign = x > axis.right - 12 ? 'right' : 'center';
    ctx.fillText(String(g), Math.min(x, axis.right + RIGHT - 2), bottom + 15);
  }
  ctx.strokeStyle = INK.faint;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(axis.left, bottom + 0.5);
  ctx.lineTo(axis.right, bottom + 0.5);
  ctx.stroke();
}

/** The hairline under the pointer, drawn in both charts at once. */
export function drawCrosshair(
  ctx: CanvasRenderingContext2D, axis: TimeAxis, generation: number, top: number, bottom: number,
): void {
  const x = Math.round(axis.toX(generation)) + 0.5;
  ctx.strokeStyle = INK.quiet;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.lineTo(x, bottom);
  ctx.stroke();
}
