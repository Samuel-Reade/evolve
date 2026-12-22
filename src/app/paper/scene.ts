import { COURSE, type Outcome, type Result } from '../../evolve/trial.ts';
import { bodyLength, type Blueprint } from '../../sim/blueprint.ts';
import type { World } from '../../sim/world.ts';
import { EARTH } from '../../sim/world.ts';
import type { FrameMessage } from '../protocol.ts';
import { card, CARD, TINTS, wobble } from './card.ts';
import { Puppet } from './puppet.ts';

export const FONT = '"Shantell Sans", system-ui, sans-serif';

/** Match a canvas to its size on screen and return a context that draws in CSS pixels. */
export function prepare(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ratio = Math.min(2, devicePixelRatio);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

export interface Show {
  blueprint: Blueprint;
  world: World;
  /** How the current best did in its trial. */
  best: Result | null;
}

interface Lane {
  ctx: CanvasRenderingContext2D;
  world: World;
  width: number;
  height: number;
  /** Body length, in metres. */
  size: number;
  scale: number;
  /** World x at the left edge. */
  left: number;
  /** Pixel height of the start line. */
  base: number;
  toX: (x: number) => number;
  toY: (y: number) => number;
}

/** Where the star stands on the stage, as a share of its width: the crowd trails behind. */
const STAR_AT = 0.62;

/** The stage: cut card hills with puppets walking over them. */
export class Scene {
  private puppet: Puppet | null = null;
  private blueprint: Blueprint | null = null;
  /** World x that the camera is looking at. */
  private camera = NaN;

  draw(canvas: HTMLCanvasElement, show: Show, frame: FrameMessage): void {
    const { blueprint, world } = show;
    const puppet = this.puppetOf(blueprint);
    const size = bodyLength(blueprint);
    const { clientWidth: width, clientHeight: height } = canvas;
    // A narrow screen sees less of the course, not a smaller creature.
    const span = Math.min(3.8, Math.max(2.6, (2 * width) / height));
    const scale = fit(height, size, world, width / (size * span));

    // Ease after the star, but cut straight to a new round.
    const n = blueprint.joints.length;
    let middle = 0;
    for (let j = 0; j < n; j++) middle += frame.joints[j * 2]! / n;
    const jumped = !(Math.abs(middle - this.camera) < size);
    this.camera = jumped ? middle : this.camera + (middle - this.camera) * 0.15;

    const lane = layOut(prepare(canvas), world, width, height, size, scale, this.camera - (width * STAR_AT) / scale);
    backdrop(lane);
    plantFlags(lane, show.best, frame.score.sinceLine);
    const crowd = Array.from({ length: frame.down.length - 1 }, (_, i) => i + 1);
    for (const who of crowd.filter((w) => frame.down[w])) this.perform(puppet, lane, frame, who, CARD.newsprint);
    for (const who of crowd.filter((w) => !frame.down[w])) {
      this.perform(puppet, lane, frame, who, TINTS[who % TINTS.length]!);
    }
    if (frame.score.sinceLine !== null) cheer(lane, frame.score.sinceLine);
    ground(lane);
    this.perform(puppet, lane, frame, 0);
    caption(lane, frame);
  }

  /** The star's walk as a row of poses, for anyone who would rather nothing moved. */
  drawStill(canvas: HTMLCanvasElement, show: Show, frames: FrameMessage[]): void {
    const { blueprint, world } = show;
    const puppet = this.puppetOf(blueprint);
    const size = bodyLength(blueprint);
    const { clientWidth: width, clientHeight: height } = canvas;
    const last = frames.at(-1)!;
    const reach = Math.max(1.5 * size, ...last.joints.filter((_, i) => i % 2 === 0)) / size + 1.8;
    const scale = fit(height, size, world, width / (size * reach));
    const lane = layOut(prepare(canvas), world, width, height, size, scale, -1.4 * size);
    backdrop(lane);
    plantFlags(lane, show.best);
    ground(lane);
    frames.forEach((frame, i) => {
      this.perform(puppet, lane, frame, 0, i === frames.length - 1 ? undefined : TINTS[i % TINTS.length]!);
    });
    caption(lane, last);
  }

  private puppetOf(bp: Blueprint): Puppet {
    if (bp !== this.blueprint || !this.puppet) {
      this.blueprint = bp;
      this.puppet = new Puppet(bp);
      this.camera = NaN;
    }
    return this.puppet;
  }

  private perform(puppet: Puppet, lane: Lane, frame: FrameMessage, who: number, plain?: string): void {
    const n = this.blueprint!.joints.length;
    puppet.draw(lane.ctx, {
      scale: lane.scale,
      toX: lane.toX,
      toY: lane.toY,
      joint: (j) => [frame.joints[(who * n + j) * 2]!, frame.joints[(who * n + j) * 2 + 1]!],
      asleep: frame.down[who] === 1,
      ...(plain === undefined ? {} : { plain }),
    });
  }
}

const CAPTION = 34;
const stripOfGround = (height: number) => Math.max(34, Math.min(90, height * 0.2));
const roomForHills = (world: World) => (world.hills || world.gaps ? 0.25 : 0);

/** Pixels per metre that leave room for the caption, the ground and any hills. */
function fit(height: number, size: number, world: World, widest: number): number {
  return Math.min((0.86 * (height - CAPTION - stripOfGround(height))) / (size + roomForHills(world)), widest);
}

function layOut(
  ctx: CanvasRenderingContext2D, world: World, width: number, height: number, size: number, scale: number, left: number,
): Lane {
  const base = height - stripOfGround(height) - (roomForHills(world) / 2) * scale;
  return {
    ctx, world, width, height, size, scale, left, base,
    toX: (x) => (x - left) * scale,
    toY: (y) => base - y * scale,
  };
}

/**
 * Two ranges of pale hills and some clouds, sliding by more slowly the farther off
 * they are. Above each cut edge is the pencil line that the scissors did not quite follow.
 */
function backdrop({ ctx, width, height, base, left, scale }: Lane): void {
  const range = (colour: string, speed: number, tall: number, stretch: number) => {
    const shift = left * scale * speed;
    const step = 14;
    const ridge = (lift: number, rough: number) => {
      for (let k = Math.floor(shift / step) - 1; k * step - shift < width + 2 * step; k++) {
        const u = (k * step) / stretch;
        const y = Math.sin(u) * 0.5 + Math.sin(u * 2.3 + 1) * 0.3 + Math.sin(u * 0.6 + 4) * 0.4;
        ctx.lineTo(k * step - shift, base - tall * (0.75 + 0.45 * y) - lift * (1 + Math.sin(u * 3.1)) + rough * wobble(k));
      }
    };
    ctx.beginPath();
    ctx.moveTo(-10, height);
    ridge(0, 1);
    ctx.lineTo(width + 10, height);
    ctx.closePath();
    ctx.fillStyle = card(ctx, colour);
    ctx.fill();
    ctx.beginPath();
    ridge(2.5, 0.4);
    pencil(ctx, 0.3);
  };
  const apart = Math.max(260, width * 0.45);
  const drift = left * scale * 0.08;
  for (let k = Math.floor(drift / apart) - 1; k * apart - drift < width + 120; k++) {
    cloud(ctx, k * apart - drift + 60 * wobble(k), height * (0.26 + 0.09 * wobble(k + 0.5)), height * 0.055, k);
  }
  range('#dbe3e1', 0.15, height * 0.34, 190);
  range('#ccd9d5', 0.35, height * 0.2, 120);
}

function pencil(ctx: CanvasRenderingContext2D, pressure: number): void {
  ctx.strokeStyle = `rgb(46 51 56 / ${pressure})`;
  ctx.lineWidth = 1;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function cloud(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, seed: number): void {
  const puffs = (dx: number, dy: number) => {
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const px = x + dx + (i - 1.5) * r * 1.25;
      const pr = r * (i === 0 || i === 3 ? 0.75 : 1.15 + 0.2 * wobble(seed + i));
      ctx.moveTo(px + pr, y + dy);
      ctx.arc(px, y + dy, pr, 0, 2 * Math.PI);
    }
    ctx.fill();
  };
  ctx.fillStyle = 'rgb(38 44 52 / 0.1)';
  puffs(2, 3);
  ctx.fillStyle = CARD.white;
  puffs(0, 0);
}

/** Metres between snips along the edge of the ground. */
const SNIP = 0.09;

/** The strip they walk on. Its top edge is the simulated ground, to within a pixel of scissor work. */
function ground(lane: Lane): void {
  const { ctx, world, width, height, left, scale, size, base, toX, toY } = lane;
  const g = world.ground;
  const right = left + width / scale;
  const edge = (lift: number) => {
    ctx.beginPath();
    ctx.moveTo(-10, height + 10);
    for (let i = g.segmentAt(left - SNIP); i < g.length.length && g.x[i]! < right + SNIP; i++) {
      const from = Math.max(g.x[i]!, left - SNIP);
      const to = Math.min(g.x[i + 1]!, right + SNIP);
      const slope = (g.y[i + 1]! - g.y[i]!) / (g.x[i + 1]! - g.x[i]!);
      ctx.lineTo(toX(from), toY(g.y[i]! + slope * (from - g.x[i]!)) + lift);
      for (let k = Math.ceil(from / SNIP); k * SNIP < to; k++) {
        ctx.lineTo(toX(k * SNIP), toY(g.y[i]! + slope * (k * SNIP - g.x[i]!)) + lift + 0.7 * wobble(k));
      }
      ctx.lineTo(toX(to), toY(g.y[i]! + slope * (to - g.x[i]!)) + lift);
    }
    if (g.x.at(-1)! < right) ctx.lineTo(width + 10, toY(g.y.at(-1)!) + lift);
    ctx.lineTo(width + 10, height + 10);
    ctx.closePath();
  };
  const ice = Math.min(1, Math.max(0, 1 - world.friction / EARTH.friction));
  edge(-2);
  ctx.fillStyle = 'rgb(38 44 52 / 0.14)';
  ctx.fill();
  edge(0);
  ctx.fillStyle = card(ctx, ice > 0.5 ? CARD.ice : CARD.leaf);
  ctx.fill();
  if (ice > 0 && ice <= 0.5) {
    ctx.globalAlpha = 2 * ice;
    ctx.fillStyle = card(ctx, CARD.ice);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // A darker strip pasted in front, with the distance in body lengths written on it.
  const deep = base + (height - base) * 0.45;
  ctx.beginPath();
  ctx.moveTo(-10, height + 10);
  const step = 22;
  const shift = left * scale;
  for (let k = Math.floor(shift / step) - 1; k * step - shift < width + 2 * step; k++) {
    ctx.lineTo(k * step - shift, deep + 2.5 * wobble(k + 0.7));
  }
  ctx.lineTo(width + 10, height + 10);
  ctx.closePath();
  ctx.save();
  ctx.translate(0, -2);
  ctx.fillStyle = 'rgb(38 44 52 / 0.18)';
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = card(ctx, ice > 0.5 ? CARD.deepIce : CARD.moss);
  ctx.fill();

  ctx.fillStyle = ice > 0.5 ? CARD.pencil : CARD.white;
  ctx.font = `600 13px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const every = [1, 2, 5, 10, 20].find((n) => n * size * scale > 30) ?? 50;
  for (let i = Math.max(0, Math.ceil(left / size / every) * every); toX(i * size) < width + 20; i += every) {
    ctx.fillText(String(i), toX(i * size), (deep + height) / 2 + 2);
  }
  const start = toX(0);
  if (start > -5 && start < width + 5) {
    ctx.fillRect(start - 1.5, toY(0) + 2, 3, deep - toY(0) - 3);
  }
  const end = toX(COURSE * size);
  const top = toY(g.heightAt(COURSE * size)) + 1;
  if (end > -20 && end < width + 20) chequers(ctx, end - 6, top, 2, Math.max(1, Math.round((deep - top) / 6)), 6);
}

function chequers(ctx: CanvasRenderingContext2D, x: number, y: number, across: number, down: number, size: number): void {
  ctx.fillStyle = CARD.white;
  ctx.fillRect(x, y, across * size, down * size);
  ctx.fillStyle = CARD.pencil;
  for (let i = 0; i < across; i++) {
    for (let j = i % 2; j < down; j += 2) ctx.fillRect(x + i * size, y + j * size, size, size);
  }
}

const finishPole = ({ size, scale, base }: Lane) => Math.min(1.35 * size * scale, base - CAPTION - 8);

const CHEER_SECONDS = 1.6;
const SCRAPS = [CARD.sun, CARD.tomato, CARD.sky, CARD.pink, CARD.teal];

/** A handful of card scraps, thrown from the top of the finishing pole. */
function cheer(lane: Lane, seconds: number): void {
  if (seconds > CHEER_SECONDS) return;
  const { ctx, size, scale, world, toX, toY } = lane;
  const unit = size * scale;
  const x = toX(COURSE * size);
  const y = toY(world.ground.heightAt(COURSE * size)) - finishPole(lane);
  ctx.save();
  ctx.globalAlpha = Math.min(1, (CHEER_SECONDS - seconds) / 0.4);
  for (let i = 0; i < 18; i++) {
    const across = 0.55 * wobble(i) * seconds;
    const up = (0.45 + 0.3 * wobble(i + 0.3)) * seconds - 0.65 * seconds * seconds;
    ctx.save();
    ctx.translate(x + across * unit, y - up * unit);
    ctx.rotate(3 * wobble(i + 0.6) * (1 + seconds));
    ctx.scale(1, Math.cos(7 * seconds + i)); // turning over as it falls
    ctx.fillStyle = SCRAPS[i % SCRAPS.length]!;
    ctx.fillRect(-4, -3, 8, 6);
    ctx.restore();
  }
  ctx.restore();
}

/** A chequered flag at the finish and, until someone gets there, a pennant at the farthest anyone has been. */
function plantFlags(lane: Lane, best: Result | null, sinceLine: number | null = null): void {
  const { ctx, size, scale } = lane;
  const tall = finishPole(lane);
  // It flicks as someone goes by, and settles.
  const flick = sinceLine === null ? 0 : 0.22 * Math.exp(-2.5 * sinceLine) * Math.sin(13 * sinceLine);
  plant(lane, COURSE, tall, 72, (x, y) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(0.05 + flick);
    ctx.fillStyle = 'rgb(38 44 52 / 0.2)';
    ctx.fillRect(2, 3, 66, 44);
    chequers(ctx, 0, 0, 6, 4, 11);
    ctx.restore();
  });
  if (!best || best.time !== null || best.distance < 0.5) return;
  plant(lane, best.distance, Math.max(46, 0.75 * size * scale), 56, (x, y) => {
    const pennant = (dx: number, dy: number) => {
      ctx.beginPath();
      ctx.moveTo(x + dx, y + dy);
      ctx.lineTo(x + 54 + dx, y + 11 + dy);
      ctx.lineTo(x + dx, y + 24 + dy);
      ctx.closePath();
      ctx.fill();
    };
    ctx.fillStyle = 'rgb(38 44 52 / 0.2)';
    pennant(2, 3);
    ctx.fillStyle = card(ctx, CARD.sun);
    pennant(0, 0);
    ctx.fillStyle = CARD.pencil;
    ctx.font = `700 12px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(best.distance.toFixed(1), x + 5, y + 12.5);
  });
}

/** Put up a pole, if it is in view, and hang something `wide` pixels across from its top. */
function plant(lane: Lane, distance: number, tall: number, wide: number, hang: (x: number, y: number) => void): void {
  const { ctx, size, world, width, toX, toY } = lane;
  const x = toX(distance * size);
  if (x < -wide || x > width + 10) return;
  const foot = toY(world.ground.heightAt(distance * size)) + 6;
  ctx.fillStyle = 'rgb(38 44 52 / 0.2)';
  ctx.fillRect(x + 1, foot - tall + 2, 3, tall);
  ctx.fillStyle = CARD.white;
  ctx.fillRect(x - 1.5, foot - tall - 3, 3, tall + 3);
  hang(x, foot - tall);
}

const ENDINGS: Record<Exclude<Outcome, 'finished'>, string> = {
  fell: 'fell at ',
  'gave up': 'gave up at ',
  'out of time': 'out of time at ',
};

/** Who is on stage and how it is getting on, with the clock in the other corner. */
function caption({ ctx, width }: Lane, { title, score }: FrameMessage): void {
  const { clock, distance, outcome } = score;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = CARD.pencil;
  ctx.font = `750 23px ${FONT}`;
  ctx.textAlign = 'right';
  const time = `${clock.toFixed(1)} s`;
  ctx.fillText(time, width - 16, 29);
  const room = width - 16 - ctx.measureText(time).width - 12;

  ctx.textAlign = 'left';
  ctx.font = `650 16px ${FONT}`;
  ctx.fillText(title, 16, 26);
  const after = 16 + ctx.measureText(`${title} `).width + 5;
  ctx.font = `450 16px ${FONT}`;
  const far = Math.max(0, distance).toFixed(1);
  const words =
    outcome === null ? `${far} of ${COURSE}`
    : outcome === 'finished' ? 'finished'
    : distance === COURSE ? 'fell over the line'
    : ENDINGS[outcome] + far;
  const full = outcome && distance === COURSE ? words : `${words} body lengths`;
  ctx.fillText(after + ctx.measureText(full).width < room ? full : words, after, 26);
}
