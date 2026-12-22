/** The drawing of a creature: what the editor edits and a link stores. Metres, y up. */
export interface Blueprint {
  name: string;
  joints: { x: number; y: number }[];
  /** Pairs of joint indices. */
  bones: [number, number][];
  /** Pairs of bone indices; a muscle runs between the two bone midpoints. */
  muscles: [number, number][];
  /**
   * Joints pinned part-way along a bone, as [joint, bone]. The bone stays in one stiff
   * piece, and whatever else meets at the joint can swing from it.
   */
  pins: [number, number][];
  /** Joint that must stay off the ground; touching down ends the trial. */
  head?: number;
}

/** Longest distance between any two joints at rest. The unit for all distances we report. */
export function bodyLength(bp: Blueprint): number {
  let best = 0;
  for (const a of bp.joints) {
    for (const b of bp.joints) best = Math.max(best, (a.x - b.x) ** 2 + (a.y - b.y) ** 2);
  }
  return Math.sqrt(best);
}

/** Joints drawn within this much of the lowest one count as standing on the ground. */
const STANDING = 0.1;

/** A creature's feet are whatever it was drawn standing on. A raised tail or arm is not a foot. */
export function findFeet(bp: Blueprint): number[] {
  const floor = Math.min(...bp.joints.map((j) => j.y));
  return bp.joints.flatMap((j, i) => (i !== bp.head && j.y <= floor + STANDING ? [i] : []));
}

/** How many bones lead away from each joint. One it is pinned along leads away twice. */
export function countBones(bp: Blueprint): number[] {
  const degree = bp.joints.map(() => 0);
  for (const [a, b] of bp.bones) {
    degree[a]!++;
    degree[b]!++;
  }
  for (const [j] of bp.pins) degree[j]! += 2;
  return degree;
}

/** The point of a bone nearest to a joint: how far along (0 to 1), and how far away in metres. */
export function nearestOn(bp: Blueprint, bone: number, p: { x: number; y: number }): { at: number; off: number } {
  const [a, b] = bp.bones[bone]!.map((j) => bp.joints[j]!) as [typeof p, typeof p];
  const dx = b.x - a.x, dy = b.y - a.y;
  const at = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return { at, off: Math.hypot(a.x + at * dx - p.x, a.y + at * dy - p.y) };
}

/** Which piece each joint belongs to, named after its first joint. A finished creature is all one piece. */
export function findPieces({ joints, bones, pins }: Blueprint): number[] {
  const piece = joints.map((_, j) => j);
  const links = [...bones, ...pins.map(([j, bone]) => [j, bones[bone]![0]] as const)];
  for (let changed = true; changed; ) {
    changed = false;
    for (const [a, b] of links) {
      if (piece[a] === piece[b]) continue;
      piece[a] = piece[b] = Math.min(piece[a]!, piece[b]!);
      changed = true;
    }
  }
  return piece;
}

/**
 * Which joints may touch the ground without it counting as a scrape: the feet, or
 * anything at all for a creature with no legs to stand on, such as a hoop.
 */
export function mayTouch(bp: Blueprint): boolean[] {
  const feet = findFeet(bp);
  const degree = countBones(bp);
  const hasLegs = feet.some((f) => degree[f] === 1);
  return bp.joints.map((_, i) => !hasLegs || feet.includes(i));
}

/** Feet whose limbs grow from the same joint: a left and right leg, seen from the side. */
export function pairedFeet(bp: Blueprint): [number, number][] {
  const neighbours: number[][] = bp.joints.map(() => []);
  for (const [a, b] of bp.bones) {
    neighbours[a]!.push(b);
    neighbours[b]!.push(a);
  }
  for (const [j, bone] of bp.pins) neighbours[j]!.push(...bp.bones[bone]!);
  /** Walk up the limb from its tip to the first joint where the skeleton branches. */
  const hipOf = (foot: number): number => {
    let from = foot;
    let at = neighbours[foot]![0];
    while (at !== undefined && neighbours[at]!.length === 2) {
      const on = neighbours[at]!.find((n) => n !== from)!;
      from = at;
      at = on;
    }
    return at ?? foot;
  };
  const waiting = new Map<number, number>();
  const pairs: [number, number][] = [];
  for (const foot of findFeet(bp)) {
    if (neighbours[foot]!.length !== 1) continue;
    const hip = hipOf(foot);
    const other = waiting.get(hip);
    if (other === undefined) waiting.set(hip, foot);
    else {
      pairs.push([other, foot]);
      waiting.delete(hip);
    }
  }
  return pairs;
}

export const LIMITS = {
  joints: 24,
  bones: 32,
  muscles: 16,
  /** Metres. Shorter bones and muscles are too light and too twitchy to simulate well. */
  shortestBone: 0.1,
  shortestMuscle: 0.05,
  /** Metres a pin may miss its bone by: drawings are kept in whole millimetres. */
  pinSlack: 0.002,
  smallest: 0.3,
  largest: 3,
};

/**
 * What, if anything, stops this drawing from being a creature. The answer is shown
 * to whoever drew it. Links are checked here too, so nothing in a blueprint that
 * passes may be able to crash the simulator.
 */
export function findProblem(bp: Blueprint): string | null {
  const { joints, bones, muscles, pins, head } = bp;
  const isIndex = (n: number, list: unknown[]) => Number.isInteger(n) && n >= 0 && n < list.length;
  const repeats = (pairs: [number, number][]) =>
    new Set(pairs.map(([a, b]) => `${Math.min(a, b)},${Math.max(a, b)}`)).size < pairs.length;

  if (bones.length < 2) return 'Draw at least two bones.';
  if (joints.length > LIMITS.joints) return `That is too many joints. The most is ${LIMITS.joints}.`;
  if (bones.length > LIMITS.bones) return `That is too many bones. The most is ${LIMITS.bones}.`;
  if (muscles.length > LIMITS.muscles) return `That is too many muscles. The most is ${LIMITS.muscles}.`;
  if (joints.some((j) => !Number.isFinite(j.x) || !Number.isFinite(j.y))) return 'A joint is nowhere.';
  if (head !== undefined && !isIndex(head, joints)) return 'The head is missing.';

  for (const [a, b] of bones) {
    if (!isIndex(a, joints) || !isIndex(b, joints)) return 'A bone has lost a joint.';
    const length = Math.hypot(joints[a]!.x - joints[b]!.x, joints[a]!.y - joints[b]!.y);
    if (a === b || length < LIMITS.shortestBone) return 'One bone is too short. Drag its ends apart.';
  }
  if (repeats(bones)) return 'Two bones join the same joints.';
  if (pins.length > LIMITS.joints) return `That is too many pins. The most is ${LIMITS.joints}.`;
  for (const [j, bone] of pins) {
    if (!isIndex(j, joints) || !isIndex(bone, bones) || bones[bone]!.includes(j)) return 'A pin has lost its bone.';
    if (nearestOn(bp, bone, joints[j]!).off > LIMITS.pinSlack) return 'A pin has missed its bone.';
  }

  const size = bodyLength(bp);
  if (size < LIMITS.smallest) return 'Too small. Draw it bigger.';
  if (size > LIMITS.largest) return 'Too big. Draw it smaller.';

  if (findPieces(bp).some((piece) => piece !== 0)) return 'It is in pieces. Draw a bone to join them up.';

  if (muscles.length === 0) return 'It needs a muscle. Drag from one bone to another.';
  for (const [p, q] of muscles) {
    if (!isIndex(p, bones) || !isIndex(q, bones) || p === q) return 'A muscle has lost a bone.';
    const mid = (i: number, axis: 'x' | 'y') => (joints[bones[i]![0]]![axis] + joints[bones[i]![1]]![axis]) / 2;
    const length = Math.hypot(mid(p, 'x') - mid(q, 'x'), mid(p, 'y') - mid(q, 'y'));
    if (length < LIMITS.shortestMuscle) return 'One muscle has no length. Move its bones apart.';
  }
  if (repeats(muscles)) return 'Two muscles join the same bones.';
  return null;
}
