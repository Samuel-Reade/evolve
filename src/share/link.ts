import { findProblem, type Blueprint } from '../sim/blueprint.ts';
import { genomeSize } from '../sim/brain.ts';
import type { WorldSettings } from '../sim/world.ts';

/** Everything needed to see again exactly what someone else saw. */
export interface Shared {
  blueprint: Blueprint;
  genome: Float32Array;
  world: WorldSettings;
  /** Seed for carrying on evolving from here. */
  seed: number;
}

const VERSION = 2;
const NO_HEAD = 255;
const LONGEST_NAME = 24; // characters

/*
 * Layout, little endian: version u8, seed u32, world 4 x f64, name (u8 length,
 * UTF-8), joints (u8 count, i16 millimetres), bones, muscles and pins (u8 count,
 * u8 pairs), head u8, genome (u16 count, f32), checksum u32.
 *
 * Weights are stored as the exact 32-bit floats the brain runs on. Rounding them
 * would save a few hundred characters and give the creature a different walk.
 */

export function encodeShared({ blueprint: bp, genome, world, seed }: Shared): string {
  const name = new TextEncoder().encode(cleanName(bp.name));
  const size =
    1 + 4 + 32 + 1 + name.length + 1 + 4 * bp.joints.length + 1 + 2 * bp.bones.length +
    1 + 2 * bp.muscles.length + 1 + 2 * bp.pins.length + 1 + 2 + 4 * genome.length + 4;
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  let at = 0;
  const u8 = (n: number) => view.setUint8(at++, n);
  const pairs = (list: [number, number][]) => {
    u8(list.length);
    for (const [a, b] of list) {
      u8(a);
      u8(b);
    }
  };

  u8(VERSION);
  view.setUint32(at, seed, true);
  at += 4;
  for (const n of [world.gravity, world.friction, world.hills, world.gaps]) {
    view.setFloat64(at, n, true);
    at += 8;
  }
  u8(name.length);
  bytes.set(name, at);
  at += name.length;
  u8(bp.joints.length);
  for (const n of bp.joints.flatMap((j) => [j.x, j.y])) {
    view.setInt16(at, Math.round(n * 1000), true);
    at += 2;
  }
  pairs(bp.bones);
  pairs(bp.muscles);
  pairs(bp.pins);
  u8(bp.head ?? NO_HEAD);
  view.setUint16(at, genome.length, true);
  at += 2;
  for (const w of genome) {
    view.setFloat32(at, w, true);
    at += 4;
  }
  view.setUint32(at, checksum(bytes.subarray(0, at)), true);
  return toBase64Url(bytes);
}

/** Read a link. Null if it is damaged, cut short, or was never one of ours. */
export function decodeShared(text: string): Shared | null {
  try {
    return parse(fromBase64Url(text));
  } catch {
    return null; // a read past the end, or text that is not base64
  }
}

function parse(bytes: Uint8Array): Shared | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 4;
  if (view.getUint32(end, true) !== checksum(bytes.subarray(0, end))) return null;
  let at = 0;
  const u8 = () => view.getUint8(at++);
  const f64 = () => view.getFloat64((at += 8) - 8, true);
  const metres = () => view.getInt16((at += 2) - 2, true) / 1000;
  const pair = (): [number, number] => [u8(), u8()];
  const list = <T>(item: () => T): T[] => Array.from({ length: u8() }, item);

  if (u8() !== VERSION) return null;
  const seed = view.getUint32((at += 4) - 4, true);
  const world: WorldSettings = { gravity: f64(), friction: f64(), hills: f64(), gaps: f64() };
  const nameLength = u8();
  const name = cleanName(new TextDecoder().decode(bytes.subarray(at, at + nameLength)));
  at += nameLength;
  const blueprint: Blueprint = {
    name,
    joints: list(() => ({ x: metres(), y: metres() })),
    bones: list(pair),
    muscles: list(pair),
    pins: list(pair),
  };
  const head = u8();
  if (head !== NO_HEAD) blueprint.head = head;

  // The checksum catches accidents. These catch links made by hand.
  const within = (n: number, lo: number, hi: number) => n >= lo && n <= hi; // false for NaN
  if (!within(world.gravity, 0.1, 30) || !within(world.friction, 0, 1)) return null;
  if (!within(world.hills, 0, 1) || !within(world.gaps, 0, 1)) return null;
  if (findProblem(blueprint) !== null) return null;
  const count = view.getUint16((at += 2) - 2, true);
  if (count !== genomeSize(blueprint) || at + 4 * count !== end) return null;
  const genome = Float32Array.from({ length: count }, () => view.getFloat32((at += 4) - 4, true));
  if (!genome.every((w) => within(w, -1e6, 1e6))) return null;
  return { blueprint, genome, world, seed };
}

/** Printable, trimmed and short. */
export function cleanName(name: string): string {
  const printable = name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim();
  return [...printable].slice(0, LONGEST_NAME).join('') || 'Nameless';
}

/** FNV-1a. */
function checksum(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const b of bytes) hash = Math.imul(hash ^ b, 0x01000193);
  return hash >>> 0;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
