import type { Blueprint } from './blueprint.ts';
import { Body, STEPS_PER_SECOND } from './physics.ts';
import { makeWorld } from './world.ts';

const WEIGHTLESS = makeWorld({ gravity: 0, friction: 0, hills: 0, gaps: 0 });
/** A second: a limb drawn almost straight takes about half of one to start folding. */
const PULL_STEPS = STEPS_PER_SECOND;
/** A muscle counts as working once it changes length by this share. */
const ENOUGH = 0.02;

/**
 * Can any muscle change the creature's shape? Not if its bones brace each other, as
 * in a triangle, and not if every muscle pulls straight along the bones it joins, as
 * in a worm drawn perfectly flat. Rather than reason about it, try each muscle.
 */
export function canMove(bp: Blueprint): boolean {
  return bp.muscles.some((_, m) => tugs(bp, m, -1) || tugs(bp, m, 1));
}

function tugs(bp: Blueprint, muscle: number, command: number): boolean {
  const body = new Body(bp, WEIGHTLESS);
  body.command[muscle] = command;
  const rest = body.muscleRest[muscle]!;
  for (let i = 0; i < PULL_STEPS; i++) {
    body.step();
    if (Math.abs(body.muscleLen[muscle]! - rest) > ENOUGH * rest) return true;
  }
  return false;
}
