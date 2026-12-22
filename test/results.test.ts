import { expect, test } from 'vitest';
import { Progress } from '../src/app/lab/results.ts';

// Generation, best pace, typical pace. The world changes at generation 2.
const rows = Float32Array.from([0, 0.25, 0.125, 1, 1, 0.5, 2, 0.25, 0.125, 3, 0.75, 0.625]);

test('the graph gives away nothing that has not been seen on stage', () => {
  const progress = new Progress(rows, 0.5, 2);
  expect(progress.best(2)).toBe(0.25);
  expect(progress.best(3)).toBe(0.5);
  expect(progress.typical(3)).toBe(0.5);
});

test('results from before the world changed are left alone', () => {
  expect(new Progress(rows, 0.5, 2).best(1)).toBe(1);
});

test('once seen, a result is shown in full', () => {
  expect(new Progress(rows, 0.75, 2).best(3)).toBe(0.75);
});
