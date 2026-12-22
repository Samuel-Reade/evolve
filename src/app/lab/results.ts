/**
 * Rows of three, as they arrive in a LabReport. Evolution runs ahead of the stage, so
 * from generation `since`, when the world last changed, nothing is let past `seen`:
 * the best pace anyone has watched.
 */
export class Progress {
  readonly rows: number;
  private readonly data: Float32Array;
  private readonly seen: number;
  private readonly since: number;

  constructor(data: Float32Array, seen: number, since: number) {
    this.data = data;
    this.seen = seen;
    this.since = since;
    this.rows = data.length / 3;
  }

  generation = (row: number): number => this.data[3 * row]!;
  best = (row: number): number => this.asSeen(row, this.data[3 * row + 1]!);
  typical = (row: number): number => this.asSeen(row, this.data[3 * row + 2]!);

  private asSeen(row: number, pace: number): number {
    return this.generation(row) < this.since ? pace : Math.min(pace, this.seen);
  }

  get now(): number {
    return this.generation(this.rows - 1);
  }

  /** The last row at or before a generation: where things stood once it had been tested. */
  rowAt(generation: number): number {
    let row = this.rows - 1;
    while (row > 0 && this.generation(row) > generation) row--;
    return row;
  }
}
