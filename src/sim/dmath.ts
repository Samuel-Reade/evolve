/**
 * Deterministic maths.
 *
 * IEEE 754 fixes the result of + - * / and sqrt to the last bit, but leaves
 * sin, tanh, exp and friends to the implementation. The simulator uses only
 * the exact operations, so a seed or a shared link does not depend on which
 * browser's maths library happens to run it.
 */

/** Sine of an angle given in turns (1 = full circle). Max error about 2e-4. */
export function sinTurns(turns: number): number {
  let t = turns - Math.floor(turns); // [0, 1)
  let sign = 1;
  if (t >= 0.5) {
    t -= 0.5;
    sign = -1;
  }
  if (t > 0.25) t = 0.5 - t; // fold onto the first quarter
  const x = t * 6.283185307179586;
  const x2 = x * x;
  return sign * x * (1 - (x2 / 6) * (1 - (x2 / 20) * (1 - x2 / 42)));
}

/** A rational stand-in for tanh: same shape, reaches exactly +-1 at +-3. */
export function squash(x: number): number {
  if (x >= 3) return 1;
  if (x <= -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}
