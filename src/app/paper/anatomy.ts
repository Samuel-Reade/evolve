import { countBones, findFeet, pairedFeet, type Blueprint } from '../../sim/blueprint.ts';

export type Role = 'body' | 'near leg' | 'far leg';

export interface Anatomy {
  /** What each bone is part of. */
  roles: Role[];
  /** Triples of joints braced by three bones. They never change shape, so one piece of card covers them. */
  triangles: [number, number, number][];
  /** Bones on show: those that no triangle covers. */
  bare: number[];
  /** Where the eye goes: the head, or the front of anything without one. */
  face: number;
}

/** Sort a skeleton into the pieces someone would cut out of card to make it. */
export function dissect(bp: Blueprint): Anatomy {
  const degree = countBones(bp);
  const roles: Role[] = bp.bones.map(() => 'body');
  const far = new Set(pairedFeet(bp).map(([, second]) => second));
  for (const foot of findFeet(bp)) {
    if (degree[foot] !== 1) continue;
    // Up the leg, bone by bone, to the first joint where the skeleton branches or ends.
    let at = foot;
    let came = -1;
    do {
      const bone = bp.bones.findIndex((b, i) => i !== came && b.includes(at));
      if (bone < 0) break;
      roles[bone] = far.has(foot) ? 'far leg' : 'near leg';
      const [a, b] = bp.bones[bone]!;
      at = a === at ? b : a;
      came = bone;
    } while (degree[at] === 2);
  }

  const joined = (a: number, b: number) => bp.bones.findIndex((x) => x.includes(a) && x.includes(b));
  const triangles: [number, number, number][] = [];
  const covered = new Set<number>();
  bp.bones.forEach(([a, b], i) => {
    for (let c = Math.max(a, b) + 1; c < bp.joints.length; c++) {
      const p = joined(a, c);
      const q = joined(b, c);
      if (p < 0 || q < 0) continue;
      triangles.push([a, b, c]);
      for (const bone of [i, p, q]) covered.add(bone);
    }
  });

  let front = 0;
  bp.joints.forEach((j, i) => {
    if (j.x > bp.joints[front]!.x) front = i;
  });
  return {
    roles,
    triangles,
    bare: bp.bones.map((_, i) => i).filter((i) => !covered.has(i)),
    face: bp.head ?? front,
  };
}
