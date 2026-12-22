import { expect, it } from 'vitest';
import { dissect } from '../src/app/paper/anatomy.ts';
import { scout, strider } from '../src/sim/presets.ts';
import { Rng } from '../src/sim/rng.ts';
import { pinned, randomBlueprint } from './helpers.ts';

it('cuts the Strider into a braced body, a near leg and a far leg', () => {
  const { roles, triangles, bare, face } = dissect(strider);
  expect(roles).toEqual([...Array(5).fill('body'), 'near leg', 'near leg', 'far leg', 'far leg']);
  expect(triangles).toEqual([[0, 1, 2], [0, 1, 3]]);
  expect(bare).toEqual([5, 6, 7, 8]);
  expect(face).toBe(strider.head);
});

it('finds two near and two far legs on the Scout', () => {
  expect(dissect(scout).roles.slice(5)).toEqual([
    'near leg', 'near leg', 'far leg', 'far leg', 'near leg', 'near leg', 'far leg', 'far leg',
  ]);
});

it('knows legs that start part-way along the body', () => {
  expect(dissect(pinned).roles).toEqual(['body', ...Array(4).fill('near leg'), 'body', 'body']);
});

it('shows every bone of anything that can be drawn, and gives it a face', () => {
  const rng = new Rng(6);
  for (let i = 0; i < 300; i++) {
    const bp = randomBlueprint(rng, 12, i % 2 ? 0.6 : 0);
    const { triangles, bare, face } = dissect(bp);
    bp.bones.forEach(([a, b], bone) => {
      const underCard = triangles.some((t) => t.includes(a) && t.includes(b));
      expect(underCard || bare.includes(bone)).toBe(true);
    });
    expect(bp.joints[face]).toBeDefined();
  }
});
