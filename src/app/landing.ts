import type { Blueprint } from '../sim/blueprint.ts';
import { presets } from '../sim/presets.ts';
import { card, CARD } from './paper/card.ts';
import { Puppet } from './paper/puppet.ts';
import { prepare } from './paper/scene.ts';

/** Metres each picture has room for. The same for all, so that sizes compare. */
const ROOM = { width: 2.2, height: 1.9 };
const GROUND = 14;

/** A drawing half done, for the card that invites you to finish one. Its last bone is still being drawn. */
const DOODLE = {
  joints: [[-0.55, 0.8], [0.35, 0.85], [0.75, 1.45], [-0.7, 0.06], [-0.2, 0.06], [0.2, 0.06], [0.65, 0.06]],
  bones: [[0, 1], [1, 2], [0, 3], [0, 4], [1, 5]],
  unfinished: [1, 6],
} as const;

/** The opening screen: one card for each preset, and one for a creature of your own. */
export class Landing {
  private readonly panel = document.getElementById('landing')!;

  /** `onChoose` is given a preset's place in the list, or null to build a new creature. */
  constructor(onChoose: (preset: number | null) => void) {
    for (const button of this.panel.querySelectorAll<HTMLButtonElement>('.choice')) {
      const preset = presets.findIndex((bp) => bp.name === button.dataset.preset);
      const canvas = button.querySelector('canvas')!;
      const puppet = preset < 0 ? null : new Puppet(presets[preset]!);
      button.onclick = () => onChoose(preset < 0 ? null : preset);
      // Also fires when the screen is first shown.
      new ResizeObserver(() => {
        if (canvas.clientWidth === 0) return;
        if (puppet) drawPreset(canvas, presets[preset]!, puppet);
        else drawDoodle(canvas);
      }).observe(canvas);
    }
  }
}

function layOut(canvas: HTMLCanvasElement) {
  const ctx = prepare(canvas);
  const w = canvas.clientWidth;
  const ground = canvas.clientHeight - GROUND;
  return { ctx, w, ground, scale: Math.min(w / ROOM.width, ground / ROOM.height) };
}

function drawPreset(canvas: HTMLCanvasElement, { joints }: Blueprint, puppet: Puppet): void {
  const { ctx, w, ground, scale } = layOut(canvas);
  ctx.fillStyle = card(ctx, CARD.moss);
  ctx.fillRect(0, ground, w, GROUND);
  const xs = joints.map((j) => j.x);
  const middle = (Math.min(...xs) + Math.max(...xs)) / 2 + 0.08; // the beak sticks out in front
  puppet.draw(ctx, {
    scale,
    joint: (j) => [joints[j]!.x, joints[j]!.y],
    toX: (x) => w / 2 + (x - middle) * scale,
    toY: (y) => ground - y * scale,
  });
}

/** As it would look on the drawing page: squared paper, pencil, and yellow rings on the stroke being made. */
function drawDoodle(canvas: HTMLCanvasElement): void {
  const { ctx, w, ground, scale } = layOut(canvas);
  const at = (j: number) => {
    const [x, y] = DOODLE.joints[j]!;
    return [w / 2 + x * scale, ground - y * scale] as const;
  };
  const line = (from: readonly [number, number], to: readonly [number, number]) => {
    ctx.beginPath();
    ctx.moveTo(...from);
    ctx.lineTo(...to);
    ctx.stroke();
  };
  const ring = (j: number, radius: number, width: number, colour: string) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = colour;
    ctx.beginPath();
    ctx.arc(...at(j), radius, 0, 2 * Math.PI);
    ctx.stroke();
  };

  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgb(59 134 201 / 0.2)';
  const square = 0.2 * scale;
  for (let x = (w / 2) % square; x < w; x += square) line([x, 0], [x, ground]);
  for (let y = ground - square; y > 0; y -= square) line([0, y], [w, y]);
  ctx.fillStyle = card(ctx, CARD.moss);
  ctx.fillRect(0, ground, w, GROUND);

  ctx.lineCap = 'round';
  ctx.strokeStyle = CARD.pencil;
  ctx.lineWidth = Math.max(2.5, 0.035 * scale);
  for (const [a, b] of DOODLE.bones) line(at(a), at(b));
  const [from, to] = DOODLE.unfinished;
  ctx.setLineDash([7, 8]);
  line(at(from), at(to));
  ctx.setLineDash([]);

  const r = Math.max(4, 0.05 * scale);
  DOODLE.joints.forEach((_, j) => {
    ctx.fillStyle = CARD.white;
    ctx.beginPath();
    ctx.arc(...at(j), r, 0, 2 * Math.PI);
    ctx.fill();
    ring(j, r, 2, CARD.pencil);
  });
  for (const j of DOODLE.unfinished) {
    ring(j, r * 1.5, 6, CARD.pencil);
    ring(j, r * 1.5, 3.5, CARD.sun);
  }
}
