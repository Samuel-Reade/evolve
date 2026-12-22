import { describe, expect, it } from 'vitest';
import { Sketch } from '../src/editor/sketch.ts';
import { findFeet, findPieces, findProblem } from '../src/sim/blueprint.ts';
import { presets } from '../src/sim/presets.ts';
import { Body } from '../src/sim/physics.ts';
import { Rng } from '../src/sim/rng.ts';
import { EARTH } from '../src/sim/world.ts';

const REACH = 0.1;

/** A body with two straight legs, drawn stroke by stroke. */
function drawTable(): Sketch {
  const s = new Sketch();
  s.addBone({ x: -0.4, y: 0.8 }, { x: 0.4, y: 0.8 }, REACH);
  s.addBone({ x: -0.41, y: 0.79 }, { x: -0.5, y: 0.03 }, REACH); // starts near a joint, ends near the ground
  s.addBone({ x: 0.4, y: 0.8 }, { x: 0.5, y: 0 }, REACH);
  s.addMuscle({ x: 0.1, y: 0.8 }, { x: -0.45, y: 0.4 }, REACH);
  s.addMuscle({ x: 0.1, y: 0.8 }, { x: 0.45, y: 0.4 }, REACH);
  return s;
}

describe('drawing', () => {
  it('joins strokes at joints and sets feet on the ground', () => {
    const s = drawTable();
    expect(s.joints).toHaveLength(4);
    expect(s.bones).toEqual([[0, 1], [0, 2], [1, 3]]);
    expect(s.joints[2]!.y).toBe(0);
    expect(s.feet).toEqual([2, 3]);
    expect(findProblem(s.toBlueprint('Table'))).toBeNull();
  });

  it('refuses specks, doubled bones and muscles to nowhere', () => {
    const s = drawTable();
    const before = JSON.stringify(s);
    expect(s.addBone({ x: 0, y: 1.5 }, { x: 0.02, y: 1.5 }, REACH)).toMatch(/Too short/);
    expect(s.addBone({ x: -0.4, y: 0.8 }, { x: 0.4, y: 0.8 }, REACH)).toMatch(/already/);
    expect(s.addMuscle({ x: 0.1, y: 0.8 }, { x: 0, y: 1.9 }, REACH)).toMatch(/each end/);
    expect(s.addMuscle({ x: 0.1, y: 0.8 }, { x: 0.1, y: 0.82 }, REACH)).toMatch(/two different/);
    expect(s.addMuscle({ x: 0.1, y: 0.8 }, { x: 0.45, y: 0.4 }, REACH)).toMatch(/already/);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('picks the highest joint as the head until told otherwise', () => {
    const s = drawTable();
    s.addBone({ x: 0.4, y: 0.8 }, { x: 0.6, y: 1.3 }, REACH);
    expect(s.head).toBe(4);
    s.toggleHead(4);
    expect(s.head).toBeUndefined();
    s.toggleHead(0);
    expect(s.head).toBe(0);
  });

  it('puts the head in front when two joints are about as high', () => {
    const s = drawTable();
    expect(s.head).toBe(1);
    s.moveJoint(1, { x: 0.4, y: 0.78 }); // a slightly unsteady hand makes no difference
    expect(s.head).toBe(1);
  });

  it('gives no head to a worm, which lies on the ground all over', () => {
    const s = new Sketch();
    for (let i = 0; i < 4; i++) s.addBone({ x: i * 0.3, y: 0 }, { x: (i + 1) * 0.3, y: 0 }, 0.05);
    expect(s.head).toBeUndefined();
    expect(s.feet).toHaveLength(5);
    s.moveJoint(1, { x: 0.3, y: 0.15 }); // arching its back does not give it one
    expect(s.head).toBeUndefined();
  });

  it('says so when no muscle can bend anything', () => {
    const worm = new Sketch();
    for (let i = 0; i < 4; i++) worm.addBone({ x: i * 0.3, y: 0 }, { x: (i + 1) * 0.3, y: 0 }, 0.05);
    for (let i = 0; i < 3; i++) worm.addMuscle({ x: i * 0.3 + 0.15, y: 0 }, { x: i * 0.3 + 0.45, y: 0 }, 0.05);
    expect(worm.problem).toMatch(/nothing to bend/);
    worm.moveJoint(2, { x: 0.6, y: 0.1 });
    expect(worm.problem).toBeNull();

    const triangle = new Sketch();
    const [a, b, c] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0.5, y: 0.8 }];
    triangle.addBone(a, b, REACH);
    triangle.addBone(b, c, REACH);
    triangle.addMuscle({ x: 0.5, y: 0 }, { x: 0.75, y: 0.4 }, REACH);
    expect(triangle.problem).toBeNull();
    triangle.addBone(c, a, REACH);
    expect(triangle.problem).toMatch(/nothing to bend/);
  });

  it('accepts a limb that is almost straight, since it can still fold', () => {
    const s = new Sketch();
    s.addBone({ x: 0, y: 0 }, { x: 0.11, y: 0.74 }, 0.05);
    s.addBone({ x: 0.11, y: 0.74 }, { x: 0.2, y: 1.19 }, 0.05);
    s.addMuscle({ x: 0.055, y: 0.37 }, { x: 0.155, y: 0.965 }, 0.05);
    expect(s.problem).toBeNull();
  });

  it('rubs out a joint with its bones, their muscles and any loose ends', () => {
    const s = drawTable();
    s.erase({ kind: 'joint', index: 0 });
    expect(s.joints).toHaveLength(2);
    expect(s.bones).toEqual([[0, 1]]);
    expect(s.muscles).toEqual([]);
  });

  it('undoes everything, one step at a time', () => {
    const s = drawTable();
    const before = JSON.stringify(s.toBlueprint(''));
    s.erase({ kind: 'bone', index: 1 });
    s.beginMove();
    s.moveJoint(0, { x: 0.1, y: 1.5 });
    s.moveJoint(0, { x: 0.2, y: 1.6 });
    s.toggleHead(0);
    for (let i = 0; i < 3; i++) s.undo();
    expect(JSON.stringify(s.toBlueprint(''))).toBe(before);
    while (s.canUndo) s.undo();
    expect(s.joints).toEqual([]);
  });

  it.each(presets)('opens $name for editing and gives the same creature back', (bp) => {
    const s = new Sketch();
    s.load(bp);
    const again = s.toBlueprint(bp.name);
    expect(s.problem).toBeNull();
    expect(again.head).toBe(bp.head);
    expect(findFeet(again)).toEqual(findFeet(bp));
    expect(new Body(again, EARTH).totalMass).toBeCloseTo(new Body(bp, EARTH).totalMass, 3);
  });

  it('never breaks, however it is scribbled on', () => {
    const rng = new Rng(31);
    const s = new Sketch();
    const at = () => ({ x: rng.next() * 4 - 2, y: rng.next() * 3 - 0.5 });
    let creatures = 0;
    let pinned = 0;
    for (let k = 0; k < 4000; k++) {
      const what = rng.int(20);
      const part = s.find(at(), 0.3);
      // Mostly strokes that begin on a joint, as people draw, or nothing would ever join up.
      const from = s.joints.length > 0 && rng.next() < 0.95 ? s.joints[rng.int(s.joints.length)]! : at();
      if (what < 7) s.addBone(from, at(), 0.2);
      else if (what < 14) s.addMuscle(at(), at(), 0.4);
      else if (what < 16 && part) s.erase(part);
      else if (what === 16) s.undo();
      else if (what === 17 && part?.kind === 'joint') s.toggleHead(part.index);
      else if (part?.kind === 'joint') {
        s.beginMove();
        s.moveJoint(part.index, at());
        s.endMove(part.index);
      }
      const bp = s.toBlueprint('');
      expect(bp.bones.flat().every((j) => j >= 0 && j < bp.joints.length)).toBe(true);
      expect(bp.muscles.flat().every((b) => b >= 0 && b < bp.bones.length)).toBe(true);
      expect(String(findProblem(bp))).not.toMatch(/pin has/);
      pinned += bp.pins.length;
      if (bp.head !== undefined) expect(bp.head).toBeLessThan(bp.joints.length);
      if (findProblem(bp) === null) {
        creatures++;
        new Body(bp, EARTH).step();
      }
      if (s.bones.length > 25) s.load(null);
    }
    expect(creatures).toBeGreaterThan(20);
    expect(pinned).toBeGreaterThan(100);
  });
});

describe('what looks joined is joined', () => {
  const fine = 0.04; // a mouse is precise, so the sketch has to do the forgiving
  const inOnePiece = (s: Sketch) => {
    expect(s.loose).toEqual([]);
    expect(String(findProblem(s.toBlueprint('')))).not.toMatch(/pieces|pin/);
  };

  it('pins legs that start half way along the body, and keeps the body stiff', () => {
    const s = new Sketch();
    s.addBone({ x: -0.5, y: 0.8 }, { x: 0.5, y: 0.8 }, fine);
    s.addBone({ x: -0.2, y: 0.83 }, { x: -0.3, y: 0 }, fine);
    s.addBone({ x: 0.2, y: 0.75 }, { x: 0.3, y: 0 }, fine);
    s.addMuscle({ x: 0, y: 0.8 }, { x: -0.25, y: 0.4 }, fine);
    s.addMuscle({ x: 0, y: 0.8 }, { x: 0.25, y: 0.4 }, fine);
    inOnePiece(s);
    expect(s.problem).toBeNull();
    expect(s.bones).toHaveLength(3);
    const bp = s.toBlueprint('Table');
    expect(bp.pins).toHaveLength(2);
    expect(bp.bones[0]).toEqual([0, 1]);
    for (const [joint] of bp.pins) expect(bp.joints[joint]!.y).toBeCloseTo(0.8, 3);
  });

  it('joins a stroke that begins anywhere on the card around a joint', () => {
    for (let angle = 0; angle < 2 * Math.PI; angle += 0.3) {
      const s = new Sketch();
      s.addBone({ x: -0.5, y: 0.8 }, { x: 0.5, y: 0.8 }, fine);
      s.addBone({ x: 0.5 + 0.09 * Math.cos(angle), y: 0.8 + 0.09 * Math.sin(angle) }, { x: 0.6, y: 0 }, fine);
      inOnePiece(s);
      expect(s.joints).toHaveLength(3);
    }
  });

  it('joins legs drawn before the body that goes across them', () => {
    const s = new Sketch();
    s.addBone({ x: -0.2, y: 0.85 }, { x: -0.3, y: 0 }, fine);
    s.addBone({ x: 0.2, y: 0.7 }, { x: 0.3, y: 0 }, fine);
    expect(s.loose).toHaveLength(2);
    s.addBone({ x: -0.6, y: 0.8 }, { x: 0.6, y: 0.8 }, fine);
    inOnePiece(s);
  });

  it('pins two bones together where they cross, both still in one piece', () => {
    const s = new Sketch();
    s.addBone({ x: 0, y: 0.5 }, { x: 0, y: 1.5 }, fine);
    s.addBone({ x: -0.4, y: 1.1 }, { x: 0.4, y: 1.2 }, fine);
    inOnePiece(s);
    expect(s.bones).toHaveLength(2);
    expect(s.joints).toHaveLength(5);
    expect(s.joints[4]!.x).toBeCloseTo(0, 3);
    expect(s.joints[4]!.y).toBeCloseTo(1.15, 3);
    // The pin goes with the crossing, and is gone with either bone.
    s.beginMove();
    s.moveJoint(2, { x: -0.4, y: 1.3 });
    s.endMove(2);
    expect(s.joints[4]!.y).toBeCloseTo(1.25, 3);
    s.erase({ kind: 'bone', index: 1 });
    expect(s.joints).toHaveLength(2);
  });

  it('joins a joint dropped on another, on a bone, or near enough to overlap', () => {
    for (const [to, joints] of [[{ x: -0.5, y: 0.9 }, 4], [{ x: -0.38, y: 0.98 }, 4], [{ x: 0, y: 0.8 }, 5]] as const) {
      const s = new Sketch();
      s.addBone({ x: -0.5, y: 0.9 }, { x: 0.5, y: 0.9 }, fine);
      s.addBone({ x: 0.5, y: 0.9 }, { x: 0.5, y: 0 }, fine);
      s.addBone({ x: -0.8, y: 0.6 }, { x: -0.6, y: 0 }, fine);
      expect(s.loose).toEqual([3, 4]);
      s.beginMove();
      s.moveJoint(3, to);
      expect(s.loose).toEqual([3, 4]); // not until it is let go
      s.endMove(3);
      inOnePiece(s);
      expect(s.joints).toHaveLength(joints);
      s.undo();
      expect(s.loose).toEqual([3, 4]);
    }
  });

  it('carries a pinned leg along when the body moves, and lets it be pulled off', () => {
    const s = new Sketch();
    s.addBone({ x: -0.5, y: 0.8 }, { x: 0.5, y: 0.8 }, fine);
    s.addBone({ x: 0, y: 0.8 }, { x: 0, y: 0 }, fine);
    s.beginMove();
    for (let i = 0; i <= 50; i++) s.moveJoint(1, { x: 0.5, y: 0.8 + i * 0.01 });
    s.endMove(1);
    expect(s.joints[2]!.x).toBeCloseTo(0, 2);
    expect(s.joints[2]!.y).toBeCloseTo(1.05, 2);
    s.beginMove();
    s.moveJoint(2, { x: 0.2, y: 1.2 }); // along the body: it slides
    s.endMove(2);
    inOnePiece(s);
    s.beginMove();
    s.moveJoint(2, { x: 0.2, y: 0.5 }); // well away from it
    s.endMove(2);
    expect(s.loose).toHaveLength(2);
  });

  it('allows one leg close beside another from the same hip', () => {
    const s = new Sketch();
    s.addBone({ x: -0.5, y: 0.8 }, { x: 0.5, y: 0.8 }, fine);
    s.addBone({ x: 0.5, y: 0.8 }, { x: 0.5, y: 0 }, fine);
    s.addBone({ x: 0.5, y: 0.8 }, { x: 0.58, y: 0 }, fine);
    expect(s.feet).toHaveLength(2);
    inOnePiece(s);
  });

  it('never leaves overlapping bones apart, whatever order they are drawn in', () => {
    const rng = new Rng(17);
    const at = () => ({ x: rng.next() * 2.4 - 1.2, y: rng.next() * 1.8 });
    let whole = 0;
    let gap = Infinity;
    for (let k = 0; k < 400; k++) {
      const s = new Sketch();
      for (let i = 0; i < 6; i++) s.addBone(at(), at(), fine);
      const piece = findPieces(s.toBlueprint(''));
      if (piece.every((p) => p === 0)) whole++;
      const spots = s.bones.map(([a, b]) => {
        const [p, q] = [s.joints[a]!, s.joints[b]!];
        return Array.from({ length: 41 }, (_, i) => [p.x + (i / 40) * (q.x - p.x), p.y + (i / 40) * (q.y - p.y)] as const);
      });
      spots.forEach((u, i) => spots.forEach((v, j) => {
        if (piece[s.bones[i]![0]] === piece[s.bones[j]![0]]) return;
        for (const [ux, uy] of u) for (const [vx, vy] of v) gap = Math.min(gap, Math.hypot(ux - vx, uy - vy));
      }));
    }
    expect(gap).toBeGreaterThan(0.15); // the card is 0.15 to 0.17 wide
    expect(whole).toBeGreaterThan(100);
  });
});
