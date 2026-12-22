import { findFeet, type Blueprint } from '../../sim/blueprint.ts';
import { JOINT_RADIUS } from '../../sim/physics.ts';
import { dissect } from './anatomy.ts';
import { card, CARD, coatFor, wobble, type Coat } from './card.ts';

/** One piece of card. It is pinned to joint `a` and points at joint `b`. */
interface Piece {
  path: Path2D;
  a: number;
  b: number;
  colour: string;
}

export interface Look {
  /** Pixels per metre. */
  scale: number;
  /** Where the joints are, in metres, y up. */
  joint: (index: number) => readonly [number, number];
  toX: (x: number) => number;
  toY: (y: number) => number;
  /** Cut everything from one sheet of this colour: for the crowd. */
  plain?: string;
  /** Eyes shut: it has fallen, or given up. */
  asleep?: boolean;
  /** Leave the muscles off, for whoever wants to draw their own. */
  noThread?: boolean;
}

const SHADOW = 'rgb(38 44 52 / 0.2)';
const THIGH = 0.085;
const HEAD = 0.13;

/**
 * A creature cut out of card, joined with split pins and strung with thread. Every
 * piece is a real part of the simulation: a bone, a braced triangle of bones, a joint
 * or a muscle. Pieces are cut once and then only turned and moved.
 */
export class Puppet {
  private readonly bp: Blueprint;
  private readonly coat: Coat;
  private readonly back: Piece[] = [];
  private readonly front: Piece[] = [];
  /** The bone that carries the head, and how the head is turned against it. */
  private readonly neck: { a: number; b: number; turn: number };
  private readonly face: number;
  private readonly hasHead: boolean;
  /** Joints that turn, and so need a pin. */
  private readonly pinned: number[];

  constructor(bp: Blueprint) {
    this.bp = bp;
    this.coat = coatFor(bp.name);
    const { roles, triangles, bare, face } = dissect(bp);
    const feet = new Set(findFeet(bp));
    this.face = face;
    this.hasHead = bp.head !== undefined;
    this.pinned = bp.joints.map((_, j) => j).filter((j) => j !== face && !feet.has(j));

    bare.forEach((bone) => {
      const [a, b] = bp.bones[bone]!;
      const role = roles[bone]!;
      const thick = (j: number) => (feet.has(j) ? JOINT_RADIUS : role === 'body' ? 0.075 : THIGH);
      const piece = {
        path: strip(this.length(a, b), thick(a), thick(b), bone),
        a, b,
        colour: role === 'body' ? this.coat.body : role === 'near leg' ? this.coat.near : this.coat.far,
      };
      (role === 'near leg' ? this.front : this.back).push(piece);
    });
    // Far legs at the very back, then loose body parts, then the braced body, then near legs.
    this.back.sort((p, q) => Number(q.colour === this.coat.far) - Number(p.colour === this.coat.far));
    for (const [a, b, c] of triangles) {
      this.back.push({ path: this.cutTriangle(a, b, c), a, b, colour: this.coat.body });
    }

    const carrier = bp.bones.find((x) => x.includes(face));
    const a = carrier ? (carrier[0] === face ? carrier[1] : carrier[0]) : face;
    const [ja, jb] = [bp.joints[a], bp.joints[face]];
    this.neck = { a, b: face, turn: ja && jb ? Math.atan2(ja.y - jb.y, jb.x - ja.x) : 0 };
  }

  private length(a: number, b: number): number {
    const p = this.bp.joints[a]!;
    const q = this.bp.joints[b]!;
    return Math.hypot(p.x - q.x, p.y - q.y);
  }

  /** In the frame of its first side: pinned at a, with b along the x axis, y down. */
  private cutTriangle(a: number, b: number, c: number): Path2D {
    const [p, q, r] = [a, b, c].map((j) => this.bp.joints[j]!) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
    const long = this.length(a, b);
    const ux = (q.x - p.x) / long, uy = (q.y - p.y) / long;
    const along = (r.x - p.x) * ux + (r.y - p.y) * uy;
    const across = (r.x - p.x) * uy - (r.y - p.y) * ux;
    return rounded([[0, 0], [long, 0], [along, across]], 0.075, a * 31 + b * 7 + c);
  }

  draw(ctx: CanvasRenderingContext2D, look: Look): void {
    const { scale, joint, toX, toY, plain } = look;
    const base = ctx.getTransform();
    const drop = Math.max(1, scale * 0.018);
    const at = (j: number) => {
      const [x, y] = joint(j);
      return [toX(x), toY(y)] as const;
    };
    const place = (a: number, b: number, dx: number, dy: number, turn = 0) => {
      const [ax, ay] = at(a);
      const [bx, by] = at(b);
      const angle = Math.atan2(by - ay, bx - ax) + turn;
      const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
      ctx.setTransform(base);
      ctx.transform(c, s, -s, c, ax + dx, ay + dy);
    };
    const sheets = new Map<string, CanvasPattern>();
    const fill = (colour: string) => {
      const use = plain ?? colour;
      if (!sheets.has(use)) sheets.set(use, card(ctx, use, scale));
      return sheets.get(use)!;
    };
    const paste = ({ path, a, b, colour }: Piece) => {
      place(a, b, drop, drop * 1.6);
      ctx.fillStyle = SHADOW;
      ctx.fill(path);
      place(a, b, 0, 0);
      ctx.fillStyle = fill(colour);
      ctx.fill(path);
      if (plain) return;
      // The white core of the card, catching the light along the cut.
      ctx.strokeStyle = 'rgb(255 255 255 / 0.4)';
      ctx.lineWidth = 1 / scale;
      ctx.stroke(path);
    };

    this.back.forEach(paste);
    ctx.setTransform(base);
    if (!plain && !look.noThread) this.sew(ctx, at, scale);
    this.front.forEach(paste);
    ctx.setTransform(base);
    if (!plain) this.pin(ctx, at, scale);
    if (this.hasHead) this.pasteHead(ctx, place, at, fill, look, drop, base);
    else this.giveEye(ctx, at, look, 0.05);
  }

  private pasteHead(
    ctx: CanvasRenderingContext2D,
    place: (a: number, b: number, dx: number, dy: number, turn?: number) => void,
    at: (j: number) => readonly [number, number],
    fill: (colour: string) => CanvasPattern,
    look: Look,
    drop: number,
    base: DOMMatrix,
  ): void {
    const { a, b, turn } = this.neck;
    const long = this.length(a, b);
    const parts = [
      [BEAK, this.coat.beak],
      [SKULL, this.coat.body],
    ] as const;
    for (const [path, colour] of parts) {
      for (const shadow of [true, false]) {
        // Stand at the head joint, turned the way it was drawn.
        place(a, b, shadow ? drop : 0, shadow ? drop * 1.6 : 0);
        ctx.translate(long, 0);
        ctx.rotate(-turn);
        ctx.fillStyle = shadow ? SHADOW : fill(colour);
        ctx.fill(path);
      }
    }
    ctx.setTransform(base);
    this.giveEye(ctx, at, look, 0.055);
  }

  private giveEye(
    ctx: CanvasRenderingContext2D, at: (j: number) => readonly [number, number], look: Look, size: number,
  ): void {
    if (this.bp.joints.length === 0) return;
    const [x, y] = at(this.face);
    const r = size * look.scale;
    const ex = x + 0.03 * look.scale;
    const ey = y - 0.02 * look.scale;
    ctx.strokeStyle = CARD.pencil;
    if (look.asleep) {
      ctx.lineWidth = Math.max(1, r * 0.4);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(ex, ey - r * 0.3, r * 0.8, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      return;
    }
    ctx.fillStyle = CARD.white;
    ctx.beginPath();
    ctx.arc(ex, ey, r, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = CARD.pencil;
    ctx.beginPath();
    ctx.arc(ex + r * 0.35, ey + r * 0.1, r * 0.5, 0, 2 * Math.PI);
    ctx.fill();
  }

  private sew(ctx: CanvasRenderingContext2D, at: (j: number) => readonly [number, number], scale: number): void {
    ctx.strokeStyle = CARD.thread;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1, 0.018 * scale);
    ctx.beginPath();
    for (const [p, q] of this.bp.muscles) {
      for (const [end, bone] of [p, q].entries()) {
        const [a, b] = this.bp.bones[bone]!.map(at) as [readonly [number, number], readonly [number, number]];
        const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
        if (end === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }

  /** Split pins, in brass. */
  private pin(ctx: CanvasRenderingContext2D, at: (j: number) => readonly [number, number], scale: number): void {
    const r = 0.024 * scale;
    if (r < 1.2) return;
    for (const j of this.pinned) {
      const [x, y] = at(j);
      ctx.fillStyle = CARD.brass;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.fill();
      ctx.fillStyle = 'rgb(255 255 255 / 0.65)';
      ctx.beginPath();
      ctx.arc(x - r * 0.3, y - r * 0.35, r * 0.35, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}

type Spot = readonly [number, number];

/** A limb: rounded ends, sides that bow a little, and no two cut quite alike. */
function strip(long: number, ra: number, rb: number, seed: number): Path2D {
  const spots: Spot[] = [];
  const end = (cx: number, r: number, from: number) => {
    for (let i = 0; i <= 4; i++) {
      const angle = from + (i / 4) * Math.PI;
      const rough = r * (1 + 0.07 * wobble(seed * 13 + cx * 7 + i));
      spots.push([cx + rough * Math.cos(angle), rough * Math.sin(angle)]);
    }
  };
  const bow = 0.012 * wobble(seed + 0.5);
  end(0, ra, Math.PI / 2);
  spots.push([long / 2, -(ra + rb) / 2 + bow]);
  end(long, rb, -Math.PI / 2);
  spots.push([long / 2, (ra + rb) / 2 + bow]);
  return snip(spots);
}

/** Three corners, grown outwards by r and rounded off. */
function rounded(corners: Spot[], r: number, seed: number): Path2D {
  const [a, b, c] = corners as [Spot, Spot, Spot];
  const clockwise = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
  const ring = clockwise ? [a, b, c] : [a, c, b];
  const spots: Spot[] = [];
  ring.forEach((p, i) => {
    const before = ring[(i + 2) % 3]!;
    const after = ring[(i + 1) % 3]!;
    const from = Math.atan2(p[1] - before[1], p[0] - before[0]) - Math.PI / 2;
    let to = Math.atan2(after[1] - p[1], after[0] - p[0]) - Math.PI / 2;
    while (to < from) to += 2 * Math.PI;
    for (let k = 0; k <= 3; k++) {
      const angle = from + (k / 3) * (to - from);
      const rough = r * (1 + 0.08 * wobble(seed + i * 5 + k));
      spots.push([p[0] + rough * Math.cos(angle), p[1] + rough * Math.sin(angle)]);
    }
  });
  return snip(spots);
}

/** Scissors go round in short straight cuts with the corners just taken off. */
function snip(spots: Spot[]): Path2D {
  const path = new Path2D();
  spots.forEach(([x, y], i) => {
    const [nx, ny] = spots[(i + 1) % spots.length]!;
    const mx = (x + nx) / 2, my = (y + ny) / 2;
    if (i === 0) {
      const [lx, ly] = spots.at(-1)!;
      path.moveTo((lx + x) / 2, (ly + y) / 2);
    }
    path.quadraticCurveTo(x, y, mx, my);
  });
  path.closePath();
  return path;
}

const SKULL = snip(
  Array.from({ length: 11 }, (_, i): Spot => {
    const angle = (i / 11) * 2 * Math.PI;
    const r = HEAD * (1 + 0.05 * wobble(i + 0.3));
    return [r * Math.cos(angle), r * Math.sin(angle)];
  }),
);
const BEAK = snip([
  [HEAD * 0.5, -HEAD * 0.55], [HEAD * 2.05, HEAD * 0.15], [HEAD * 1.9, HEAD * 0.3], [HEAD * 0.5, HEAD * 0.6],
]);
