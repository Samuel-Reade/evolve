import type { Blueprint } from './blueprint.ts';

// Paired legs are drawn identical and overlapping. Nothing in the anatomy says
// which should lead, so any alternation between them has to be learned.

/** Two legs under a leaning body, balanced by a tail. The starter creature. */
export const strider: Blueprint = {
  name: 'Strider',
  joints: [
    { x: 0, y: 0.95 }, // 0 hip
    { x: 0.42, y: 1.15 }, // 1 chest
    { x: 0.62, y: 1.45 }, // 2 head
    { x: -0.5, y: 1.12 }, // 3 tail
    { x: 0.17, y: 0.5 }, // 4 knee, near
    { x: -0.03, y: 0.06 }, // 5 foot, near
    { x: 0.17, y: 0.5 }, // 6 knee, far
    { x: -0.03, y: 0.06 }, // 7 foot, far
  ],
  bones: [[0, 1], [1, 2], [0, 2], [0, 3], [1, 3], [0, 4], [4, 5], [0, 6], [6, 7]],
  muscles: [[0, 5], [3, 5], [5, 6], [0, 7], [3, 7], [7, 8]],
  pins: [],
  head: 2,
};

/** Four legs under a stiff back, with a head held out in front. */
export const scout: Blueprint = {
  name: 'Scout',
  joints: [
    { x: 0, y: 0.8 }, // 0 hip
    { x: 0.95, y: 0.82 }, // 1 shoulder
    { x: 1.3, y: 1.15 }, // 2 head
    { x: 0.5, y: 1.02 }, // 3 back
    { x: 0.14, y: 0.42 }, // 4 hind knee, near
    { x: -0.04, y: 0.06 }, // 5 hind foot, near
    { x: 0.14, y: 0.42 }, // 6 hind knee, far
    { x: -0.04, y: 0.06 }, // 7 hind foot, far
    { x: 0.8, y: 0.44 }, // 8 fore knee, near
    { x: 0.97, y: 0.06 }, // 9 fore foot, near
    { x: 0.8, y: 0.44 }, // 10 fore knee, far
    { x: 0.97, y: 0.06 }, // 11 fore foot, far
  ],
  bones: [
    [0, 1], [0, 3], [3, 1], [1, 2], [3, 2],
    [0, 4], [4, 5], [0, 6], [6, 7],
    [1, 8], [8, 9], [1, 10], [10, 11],
  ],
  muscles: [[0, 5], [5, 6], [0, 7], [7, 8], [0, 9], [9, 10], [0, 11], [11, 12]],
  pins: [],
  head: 2,
};

export const presets: readonly Blueprint[] = [strider, scout];
