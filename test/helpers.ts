import { genomeSize } from '../src/sim/brain.ts';
import { findProblem, LIMITS, type Blueprint } from '../src/sim/blueprint.ts';
import { Body, JOINT_RADIUS } from '../src/sim/physics.ts';
import type { Rng } from '../src/sim/rng.ts';
import { EARTH, type World } from '../src/sim/world.ts';

export function randomGenome(bp: Blueprint, rng: Rng, scale = 1): Float32Array {
  return Float32Array.from({ length: genomeSize(bp) }, () => rng.normal() * scale);
}

/** What visitors tend to draw: a plain body with legs that start part-way along it, and arms pinned across a neck. */
export const pinned: Blueprint = {
  name: 'Pinned',
  joints: [
    { x: -0.5, y: 0.8 }, { x: 0.5, y: 0.8 }, // 0, 1 body
    { x: -0.2, y: 0.8 }, { x: -0.1, y: 0.4 }, { x: -0.3, y: 0 }, // 2 to 4 hind leg
    { x: 0.2, y: 0.8 }, { x: 0.3, y: 0.4 }, { x: 0.1, y: 0 }, // 5 to 7 fore leg
    { x: 0.5, y: 1.4 }, // 8 head
    { x: 0.2, y: 1.1 }, { x: 0.8, y: 1.1 }, { x: 0.5, y: 1.1 }, // 9 to 11 arms, and where they cross the neck
  ],
  bones: [[0, 1], [2, 3], [3, 4], [5, 6], [6, 7], [1, 8], [9, 10]],
  muscles: [[0, 1], [1, 2], [0, 3], [3, 4], [0, 5], [0, 6]],
  pins: [[2, 0], [5, 0], [11, 5], [11, 6]],
  head: 8,
};

/** Drive a body's muscles directly, with no brain, and record what happens. */
export function drive(
  bp: Blueprint,
  seconds: number,
  command: (step: number, muscle: number) => number,
  world: World = EARTH,
) {
  const body = new Body(bp, world);
  const startX = body.comX();
  const startY = body.comY();
  let rise = 0;
  let farthest = 0;
  for (let s = 0; s < seconds * 240; s++) {
    for (let m = 0; m < body.muscleCount; m++) body.command[m] = command(s, m);
    body.step();
    rise = Math.max(rise, body.comY() - startY);
    farthest = Math.max(farthest, Math.abs(body.comX() - startX));
  }
  return { body, rise: rise / body.length, farthest: farthest / body.length };
}

/** A random legal drawing: a tangle of up to `most` bones with muscles thrown at it, some of them pinned mid-bone. */
export function randomBlueprint(rng: Rng, most = 12, pinned = 0): Blueprint {
  for (;;) {
    const mm = (n: number) => Math.round(n * 1000) / 1000;
    const joints = [{ x: 0, y: mm(rng.next()) }];
    const bones: [number, number][] = [];
    const pins: [number, number][] = [];
    for (let i = 2 + rng.int(most - 1); i > 0; i--) {
      let from = rng.int(joints.length);
      if (joints.length > 2 && rng.next() < 0.2) {
        const to = rng.int(joints.length);
        if (to !== from) bones.push([from, to]); // a brace between two joints
        continue;
      }
      if (bones.length > 0 && pinned > 0 && rng.next() < pinned) {
        // Grow from somewhere along a bone, not from its end.
        const bone = rng.int(bones.length);
        const [a, b] = bones[bone]!.map((j) => joints[j]!) as [(typeof joints)[0], (typeof joints)[0]];
        const at = rng.next();
        from = joints.push({ x: mm(a.x + at * (b.x - a.x)), y: mm(a.y + at * (b.y - a.y)) }) - 1;
        pins.push([from, bone]);
      }
      joints.push({ x: mm(rng.next() * 1.6 - 0.8), y: mm(rng.next() * 1.4) });
      bones.push([from, joints.length - 1]);
    }
    const muscles: [number, number][] = [];
    for (let i = 1 + rng.int(LIMITS.muscles); i > 0; i--) {
      const p = rng.int(bones.length);
      const q = rng.int(bones.length);
      if (p !== q && !muscles.some((m) => m.includes(p) && m.includes(q))) muscles.push([p, q]);
    }
    const bp: Blueprint = { name: 'Tangle', joints, bones, muscles, pins };
    if (rng.next() < 0.5) bp.head = rng.int(joints.length);
    if (findProblem(bp) === null) return bp;
  }
}

/** Drop a creature part-way along the course, just clear of whatever is under it. */
export function placeAt(body: Body, x: number): void {
  const { ground } = body.world;
  let lift = -Infinity;
  for (const [a, b] of body.blueprint.bones) {
    for (let t = 0; t <= 1; t += 0.05) {
      const px = x + body.x[a]! * (1 - t) + body.x[b]! * t;
      const py = body.y[a]! * (1 - t) + body.y[b]! * t;
      for (let dx = -0.08; dx <= 0.08; dx += 0.01) {
        lift = Math.max(lift, ground.heightAt(px + dx) + JOINT_RADIUS + 0.01 - py);
      }
    }
  }
  for (let i = 0; i < body.jointCount; i++) {
    body.x[i]! += x;
    body.y[i]! += lift;
  }
}
