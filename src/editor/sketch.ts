import {
  bodyLength, countBones, findFeet, findPieces, findProblem, LIMITS, mayTouch, nearestOn, type Blueprint,
} from '../sim/blueprint.ts';
import { canMove } from '../sim/mobility.ts';

export interface Point {
  x: number;
  y: number;
}

export type Part = { kind: 'joint' | 'bone' | 'muscle'; index: number };

/** Where one end of a stroke will go: onto a joint, onto the side of a bone, or neither (-1). */
export interface Landing {
  spot: Point;
  joint: number;
  bone: number;
}

/** A joint pinned part-way along a bone. */
interface Pin {
  joint: number;
  bone: number;
  /** Share of the way from the bone's first joint to its second. */
  at: number;
}

/** The sheet of paper, in metres. The ground is y = 0. */
export const PAGE = { left: -1.4, right: 1.4, top: 2 };

/** Something held up at least this high, as a share of its length, is a head worth protecting. */
const HEAD_HEIGHT = 0.25;
/** Metres by which two hand-drawn joints can differ and still be meant as the same. */
const LEVEL = 0.05;

/** Joints let go of this close to the ground are set down on it. */
const GROUND_SNAP = 0.07;

// Bones are drawn as strips of card about 0.16 m wide, so ends that miss each other can still
// look joined. These distances, in metres, make sure that what looks joined is joined.
/** A stroke that begins or ends this close to a joint or a bone is on it. */
const SNUG = 0.1;
/** Two loose pieces this close overlap, and get pinned together. */
const OVERLAP = 0.16;
/** A muscle always needs a bone at each end, so it can be picked from farther off. */
const MUSCLE_REACH = 0.2;

/**
 * A creature being drawn. Knows nothing about pointers or canvases: the editor
 * tells it what the visitor did, in metres, and asks it for the result.
 */
export class Sketch {
  joints: Point[] = [];
  bones: [number, number][] = [];
  muscles: [number, number][] = [];
  private pins: Pin[] = [];
  /** undefined: choose for me. null: the visitor wants no head. */
  private chosenHead: number | null | undefined;
  private history: string[] = [];

  /** Start from an existing creature, or a blank page. */
  load(bp: Blueprint | null): void {
    this.remember();
    const xs = bp?.joints.map((j) => j.x) ?? [0];
    const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
    const floor = bp ? Math.min(...bp.joints.map((j) => j.y)) : 0;
    this.joints = bp?.joints.map((j) => onGrid({ x: j.x - middle, y: j.y - floor })) ?? [];
    this.bones = bp?.bones.map(([a, b]) => [a, b]) ?? [];
    this.muscles = bp?.muscles.map(([p, q]) => [p, q]) ?? [];
    this.pins = bp?.pins.map(([joint, bone]) => ({ joint, bone, at: nearestOn(bp, bone, bp.joints[joint]!).at })) ?? [];
    this.chosenHead = bp ? (bp.head ?? null) : undefined;
    this.seatPins();
  }

  /** The drawing without its name, head or muscles. */
  private get skeleton(): Blueprint {
    const { joints, bones } = this;
    return { name: '', joints, bones, muscles: [], pins: this.pins.map(({ joint, bone }) => [joint, bone]) };
  }

  /**
   * The head, chosen or not: by default the highest joint of anything that stands up on
   * legs, or the one in front if two are about as high.
   */
  get head(): number | undefined {
    if (this.chosenHead === null || this.joints.length === 0) return undefined;
    if (this.chosenHead !== undefined) return this.chosenHead;
    const free = mayTouch(this.skeleton);
    const height = Math.max(...this.joints.map((j, i) => (free[i] ? -Infinity : j.y)));
    if (height < HEAD_HEIGHT * bodyLength(this.skeleton)) return undefined;
    let top: number | undefined;
    this.joints.forEach((j, i) => {
      if (free[i] || j.y < height - LEVEL) return;
      if (top === undefined || j.x > this.joints[top]!.x) top = i;
    });
    return top;
  }

  get feet(): number[] {
    if (this.joints.length === 0) return [];
    return findFeet({ ...this.skeleton, head: this.head });
  }

  /** Every joint that is not part of the biggest piece. Empty once the creature is all one piece. */
  get loose(): number[] {
    const piece = findPieces(this.skeleton);
    const size = (p: number) => piece.filter((other) => other === p).length;
    const biggest = piece.reduce((best, p) => (size(p) > size(best) ? p : best), 0);
    return piece.flatMap((p, j) => (p === biggest ? [] : [j]));
  }

  // ---- Finding things ----

  /** What is under this point? Joints win over muscles, and muscles over the bones they cross. */
  find(at: Point, reach: number): Part | null {
    const joint = nearest(this.joints, (j) => distance(at, j), reach);
    if (joint >= 0) return { kind: 'joint', index: joint };
    const muscle = nearest(this.muscles, (m) => toSegment(at, this.middle(m[0]), this.middle(m[1])), reach);
    if (muscle >= 0) return { kind: 'muscle', index: muscle };
    const bone = this.findBone(at, Math.max(reach, SNUG));
    return bone >= 0 ? { kind: 'bone', index: bone } : null;
  }

  findJoint(at: Point, reach: number): number {
    return nearest(this.joints, (j) => distance(at, j), Math.max(reach, SNUG));
  }

  private findBone(at: Point, reach: number): number {
    return nearest(this.bones, ([a, b]) => toSegment(at, this.joints[a]!, this.joints[b]!), reach);
  }

  /** The bone a muscle would hold on to if it began or ended here. */
  findAnchor(at: Point, reach: number): number {
    return this.findBone(at, Math.max(reach, MUSCLE_REACH));
  }

  middle(bone: number): Point {
    return this.pointOn(bone, 0.5);
  }

  private pointOn(bone: number, at: number): Point {
    const [a, b] = this.bones[bone]!.map((j) => this.joints[j]!) as [Point, Point];
    return { x: a.x + at * (b.x - a.x), y: a.y + at * (b.y - a.y) };
  }

  // ---- Drawing ----

  /** Where the two ends of a bone drawn like this would go, or why it cannot be drawn. */
  planBone(from: Point, to: Point, reach: number): { start: Landing; end: Landing } | string {
    const tooShort = 'Too short for a bone. Drag farther.';
    if (distance(from, to) < LIMITS.shortestBone) return tooShort;
    const start = this.land(from, reach);
    let end = this.land(to, reach);
    if (this.bones.some((_, b) => this.isOn(start, b) && this.isOn(end, b))) {
      // One leg close beside another is fine. A bone on top of a bone is not.
      if (distance(onPage(to), end.spot) < LEVEL) return 'There is a bone there already.';
      end = { spot: onPage(to), joint: -1, bone: -1 };
    }
    return distance(start.spot, end.spot) < LIMITS.shortestBone ? tooShort : { start, end };
  }

  private land(at: Point, reach: number): Landing {
    const onJoint = (joint: number): Landing => ({ spot: this.joints[joint]!, joint, bone: -1 });
    const joint = this.findJoint(at, reach);
    if (joint >= 0) return onJoint(joint);
    const bone = this.findBone(at, SNUG);
    if (bone < 0) return { spot: onPage(at), joint, bone };
    const spot = onGrid(this.pointOn(bone, nearestOn(this.skeleton, bone, at).at));
    const end = this.bones[bone]!.find((j) => distance(spot, this.joints[j]!) < SNUG);
    return end === undefined ? { spot, joint, bone } : onJoint(end);
  }

  private isOn({ joint, bone }: Landing, b: number): boolean {
    return bone === b || this.bones[b]!.includes(joint) || this.pins.some((p) => p.joint === joint && p.bone === b);
  }

  /** Draw a bone, joined to whatever it touches. Returns the reason if it cannot be drawn. */
  addBone(from: Point, to: Point, reach: number): string | null {
    const plan = this.planBone(from, to, reach);
    if (typeof plan === 'string') return plan;
    this.remember();
    this.bones.push([this.jointAt(plan.start), this.jointAt(plan.end)]);
    this.joinPieces();
    return null;
  }

  private jointAt({ spot, joint, bone }: Landing): number {
    if (joint >= 0) return joint;
    const made = this.joints.push({ ...spot }) - 1;
    if (bone >= 0) this.pinTo(made, bone);
    return made;
  }

  private pinTo(joint: number, bone: number): void {
    this.pins.push({ joint, bone, at: nearestOn(this.skeleton, bone, this.joints[joint]!).at });
  }

  /** Stretch a muscle between two bones. Returns the reason if it cannot be done. */
  addMuscle(from: Point, to: Point, reach: number): string | null {
    const p = this.findAnchor(from, reach);
    const q = this.findAnchor(to, reach);
    if (p < 0 || q < 0) return 'A muscle needs a bone at each end.';
    if (p === q) return 'A muscle has to join two different bones.';
    if (this.muscles.some((m) => m.includes(p) && m.includes(q))) return 'Those two bones share a muscle already.';
    this.remember();
    this.muscles.push([p, q]);
    return null;
  }

  // ---- Moving ----

  /** Call once when a drag begins, so that undo takes back the whole drag. */
  beginMove(): void {
    this.remember();
  }

  moveJoint(index: number, to: Point): void {
    this.joints[index] = onPage(to);
    this.seatPins(index);
  }

  /** Call when the joint is let go of. It comes off a bone it was pulled away from, and joins what it was dropped on. */
  endMove(index: number): void {
    this.pins = this.pins.filter((pin) => {
      if (pin.joint !== index) return true;
      const { at, off } = nearestOn(this.skeleton, pin.bone, this.joints[index]!);
      pin.at = at;
      return off <= SNUG;
    });
    this.seatPins();
    // Two bones pinned where they crossed may no longer cross.
    this.pins = this.pins.filter(
      ({ joint, bone }) => nearestOn(this.skeleton, bone, this.joints[joint]!).off <= LIMITS.pinSlack,
    );
    const held = this.keep(this.joints.map(() => true), this.bones.map(() => true), this.muscles.map(() => true))[index]!;
    this.joinPieces(held);
  }

  /** Pinned joints go where their bones go. One in hand is left alone. */
  private seatPins(inHand = -1): void {
    // A pinned joint can carry a bone that something else is pinned to, so go round more than once.
    for (let pass = 0; pass < this.pins.length; pass++) {
      for (const pin of this.pins) {
        if (pin.joint === inHand) continue;
        const other = this.pins.find((p) => p !== pin && p.joint === pin.joint);
        const cross = other && this.crossing(pin.bone, other.bone);
        if (cross) [pin.at, other.at] = cross;
        this.joints[pin.joint] = onGrid(this.pointOn(pin.bone, pin.at));
      }
    }
  }

  // ---- Joining ----

  /** Join up separate pieces that overlap, however they came to. `inHand` is a joint just dropped, if any. */
  private joinPieces(inHand = -1): void {
    for (let join = this.nearestJoin(inHand); join; join = this.nearestJoin(-1)) {
      join();
      this.seatPins();
    }
  }

  /** The best way to join two pieces that touch: joint to joint, else joint to bone, else bone across bone. */
  private nearestJoin(inHand: number): (() => void) | undefined {
    const { joints, bones } = this;
    const piece = findPieces(this.skeleton);
    const pieceOf = (bone: number) => piece[bones[bone]![0]]!;
    const pinned = joints.map((_, j) => this.pins.some((p) => p.joint === j));
    let gap = OVERLAP;
    let best: (() => void) | undefined;
    const offer = (distance: number, join: () => void) => {
      if (distance > gap) return;
      gap = distance;
      best = join;
    };
    joints.forEach((p, i) => {
      if (pinned[i]) return;
      joints.forEach((q, j) => {
        if (piece[i] === piece[j]) return;
        // The one in hand moves, or else the newer one.
        const yields = pinned[j] || i === inHand || (j !== inHand && i > j);
        if (yields) offer(distance(p, q), () => this.merge(i, j));
      });
    });
    if (best) return best;
    joints.forEach((p, i) => {
      if (pinned[i]) return;
      bones.forEach((_, b) => {
        if (piece[i] !== pieceOf(b)) offer(nearestOn(this.skeleton, b, p).off, () => this.pinTo(i, b));
      });
    });
    if (best) return best;
    bones.forEach((_, b) => {
      for (let c = 0; c < b; c++) {
        const cross = pieceOf(b) === pieceOf(c) ? null : this.crossing(b, c);
        if (!cross) continue;
        best = () => {
          const joint = joints.push(onGrid(this.pointOn(b, cross[0]))) - 1;
          this.pins.push({ joint, bone: b, at: cross[0] }, { joint, bone: c, at: cross[1] });
        };
      }
    });
    return best;
  }

  /** How far along each of two bones the other crosses it. */
  private crossing(p: number, q: number): [number, number] | null {
    const [a, b] = this.bones[p]!.map((j) => this.joints[j]!) as [Point, Point];
    const [c, d] = this.bones[q]!.map((j) => this.joints[j]!) as [Point, Point];
    const across = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
    if (across === 0) return null;
    const s = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / across;
    const t = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / across;
    return s >= 0 && s <= 1 && t >= 0 && t <= 1 ? [s, t] : null;
  }

  /** Make two joints one, where the second is. */
  private merge(from: number, into: number): void {
    const swap = (j: number) => (j === from ? into : j);
    this.bones = this.bones.map(([a, b]) => [swap(a), swap(b)]);
    if (this.chosenHead === from) this.chosenHead = into;
    this.keep(this.joints.map((_, j) => j !== from), this.bones.map(() => true), this.muscles.map(() => true));
  }

  // ---- Rubbing out ----

  /** Make this joint the head, or take the head away if it already is. */
  toggleHead(index: number): void {
    const next = this.head === index ? null : index;
    this.remember();
    this.chosenHead = next;
  }

  /** Rub out a part and whatever cannot exist without it. */
  erase(part: Part): void {
    this.remember();
    const stays = (kind: Part['kind'], i: number) => part.kind !== kind || part.index !== i;
    this.keep(
      this.joints.map((_, i) => stays('joint', i)),
      this.bones.map((ends, i) => stays('bone', i) && ends.every((j) => stays('joint', j))),
      this.muscles.map((_, i) => stays('muscle', i)),
    );
  }

  /**
   * Drop every part marked false, and anything left holding on to nothing. Returns the
   * new number of each joint, or -1 for those that went.
   */
  private keep(joints: boolean[], bones: boolean[], muscles: boolean[]): number[] {
    const pins = this.pins.filter((p) => joints[p.joint] && bones[p.bone]);
    // A joint needs a bone of its own, or two to pin together.
    joints = joints.map((stays, j) => {
      const own = this.bones.some((ends, b) => bones[b] && ends.includes(j));
      return stays && (own || pins.filter((p) => p.joint === j).length > 1);
    });
    const newJoint = renumber(joints);
    const newBone = renumber(bones);
    this.pins = pins
      .filter((p) => joints[p.joint])
      .map(({ joint, bone, at }) => ({ joint: newJoint[joint]!, bone: newBone[bone]!, at }));
    this.muscles = this.muscles
      .filter((m, i) => muscles[i] && m.every((b) => bones[b]))
      .map(([p, q]) => [newBone[p]!, newBone[q]!]);
    this.bones = this.bones.filter((_, i) => bones[i]).map(([a, b]) => [newJoint[a]!, newJoint[b]!]);
    this.joints = this.joints.filter((_, j) => joints[j]);
    if (typeof this.chosenHead === 'number') {
      this.chosenHead = joints[this.chosenHead] ? newJoint[this.chosenHead]! : undefined;
    }
    return newJoint;
  }

  get canUndo(): boolean {
    return this.history.length > 0;
  }

  undo(): void {
    const last = this.history.pop();
    if (last === undefined) return;
    const { joints, bones, muscles, pins, head } = JSON.parse(last);
    this.joints = joints;
    this.bones = bones;
    this.muscles = muscles;
    this.pins = pins;
    this.chosenHead = head === 'auto' ? undefined : head;
  }

  private remember(): void {
    const { joints, bones, muscles, pins, chosenHead } = this;
    const head = chosenHead === undefined ? 'auto' : chosenHead;
    this.history.push(JSON.stringify({ joints, bones, muscles, pins, head }));
    if (this.history.length > 100) this.history.shift();
  }

  // ---- The result ----

  /** What still stops this drawing from learning anything, in words for whoever drew it. */
  get problem(): string | null {
    const bp = this.toBlueprint('');
    const broken = findProblem(bp);
    if (broken !== null) return broken;
    if (canMove(bp)) return null;
    return 'Its muscles have nothing to bend. Move a joint out of line, or join two parts that can swing.';
  }

  /** The finished drawing. Not fit to simulate while there is a problem. */
  toBlueprint(name: string): Blueprint {
    const { joints, head } = this;
    const bp: Blueprint = {
      name,
      joints: joints.map((j) => ({ ...j })),
      bones: this.bones.map(([a, b]) => [a, b]),
      muscles: this.muscles.map(([p, q]) => [p, q]),
      pins: this.pins.map(({ joint, bone }) => [joint, bone]),
      ...(head === undefined ? {} : { head }),
    };
    putSpineFirst(bp);
    return bp;
  }
}

/** The brain feels the tilt of bone 0, so that should be the longest bone that is not a leg. */
function putSpineFirst(bp: Blueprint): void {
  const feet = findFeet(bp);
  const degree = countBones(bp);
  let spine = 0;
  let longest = 0;
  bp.bones.forEach(([a, b], i) => {
    if ([a, b].some((j) => feet.includes(j) && degree[j] === 1)) return;
    const length = distance(bp.joints[a]!, bp.joints[b]!);
    if (length > longest) {
      longest = length;
      spine = i;
    }
  });
  if (spine === 0) return;
  bp.bones.unshift(...bp.bones.splice(spine, 1));
  const moved = (i: number) => (i === spine ? 0 : i < spine ? i + 1 : i);
  bp.muscles = bp.muscles.map(([p, q]) => [moved(p), moved(q)]);
  bp.pins = bp.pins.map(([joint, bone]) => [joint, moved(bone)]);
}

/** Whole millimetres, which a link can store exactly. */
function onGrid(p: Point): Point {
  return { x: Math.round(p.x * 1000) / 1000 + 0, y: Math.round(p.y * 1000) / 1000 + 0 };
}

function onPage(p: Point): Point {
  const y = Math.min(PAGE.top, Math.max(0, p.y));
  return onGrid({ x: Math.min(PAGE.right, Math.max(PAGE.left, p.x)), y: y < GROUND_SNAP ? 0 : y });
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
  const u = Math.min(1, Math.max(0, t));
  return distance(p, { x: a.x + u * dx, y: a.y + u * dy });
}

function nearest<T>(items: T[], measure: (item: T) => number, reach: number): number {
  let best = -1;
  let closest = reach;
  items.forEach((item, i) => {
    const d = measure(item);
    if (d <= closest) {
      closest = d;
      best = i;
    }
  });
  return best;
}

/** Old index to new index, once the parts marked false are gone. */
function renumber(kept: boolean[]): number[] {
  let next = 0;
  return kept.map((k) => (k ? next++ : -1));
}
