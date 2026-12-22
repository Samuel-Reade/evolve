import type { FamilyTree } from '../../evolve/pedigree.ts';
import { FONT, prepare } from '../paper/scene.ts';
import { INK } from './ink.ts';
import { drawCrosshair, drawTime, timeAxis } from './time.ts';

const TOP = 4;
const BOTTOM = 22;
const LANE_GAP = 10;

/** Row of the champion's forebear alive at a generation: the last one born by then. */
export function forebearAt(tree: FamilyTree, generation: number): number {
  let found = tree.line[0]!;
  for (const row of tree.line) if (tree.born[row]! <= generation) found = row;
  return found;
}

/**
 * Time runs to the right and each island is a band, best at the top. Everyone sits
 * where they were born, joined to their mother, so nothing moves about as the tree grows.
 */
export function drawFamily(
  canvas: HTMLCanvasElement,
  tree: FamilyTree,
  now: number,
  shown: number,
  hover: number | null,
): void {
  const ctx = prepare(canvas);
  const axis = timeAxis(canvas.clientWidth, now);
  const bottom = canvas.clientHeight - BOTTOM;
  const islands = Math.max(...tree.island) + 1;
  const crowd = Math.max(...tree.place) + 1;
  const lane = (bottom - TOP) / islands;
  const x = (row: number) => axis.toX(tree.born[row]!);
  const y = (row: number) =>
    TOP + tree.island[row]! * lane + LANE_GAP / 2 + ((tree.place[row]! + 0.5) / crowd) * (lane - LANE_GAP);

  ctx.font = `12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < islands; i++) {
    ctx.fillStyle = '#f6f6f6';
    ctx.fillRect(axis.left, TOP + i * lane + 1, axis.right - axis.left, lane - 2);
    ctx.fillStyle = INK.quiet;
    ctx.fillText(String(i + 1), axis.left - 14, TOP + (i + 0.5) * lane);
  }
  drawTime(ctx, axis, bottom);

  const branches = (survives: number, colour: string) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1;
    ctx.beginPath();
    tree.mother.forEach((mum, row) => {
      if (mum < 0 || tree.survives[row] !== survives) return;
      ctx.moveTo(x(mum), y(mum));
      ctx.lineTo(x(row), y(row));
    });
    ctx.stroke();
  };
  branches(0, '#dcdcdc');
  branches(1, '#a5a5a5');

  // The champion's own line, carried on to today because nobody has beaten it.
  const champion = tree.line.at(-1)!;
  ctx.strokeStyle = ctx.fillStyle = INK.best;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (const row of tree.line) ctx.lineTo(x(row), y(row));
  ctx.lineTo(axis.toX(now), y(champion));
  ctx.stroke();
  if ((axis.right - axis.left) / tree.line.length > 9) {
    for (const row of tree.line) {
      ctx.beginPath();
      ctx.arc(x(row), y(row), 2.5, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  if (hover !== null) drawCrosshair(ctx, axis, hover, TOP, bottom);

  const dot = (px: number, py: number, fill: string, stroke: string, r: number) => {
    ctx.beginPath();
    ctx.arc(px, py, r, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
  };
  dot(axis.toX(now), y(champion), INK.best, '#fff', 5);
  const star = tree.id.indexOf(shown);
  if (star >= 0) dot(x(star), y(star), '#ffd76a', INK.text, 6);
}
