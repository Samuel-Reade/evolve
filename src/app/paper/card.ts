import { Rng } from '../../sim/rng.ts';

/** Sheets of coloured card, and the pencil. */
export const CARD = {
  page: '#f3f4f0',
  white: '#fbfbf8',
  pencil: '#2e3338',
  tomato: '#e4502f',
  sun: '#f7b92f',
  sky: '#3b86c9',
  leaf: '#5aa85c',
  moss: '#3f8248',
  ice: '#a9d3e6',
  deepIce: '#7fb4cf',
  plum: '#7d52a3',
  pink: '#f08fa9',
  navy: '#2b4370',
  teal: '#259087',
  thread: '#b3261e',
  brass: '#c2952f',
  newsprint: '#d5d9d6',
};

/** A creature's outfit: body, near legs, far legs, beak. */
export interface Coat {
  body: string;
  near: string;
  far: string;
  beak: string;
}

const COATS: Coat[] = [
  { body: CARD.tomato, near: CARD.navy, far: '#5b6f96', beak: CARD.sun },
  { body: CARD.sky, near: CARD.sun, far: '#cf9a2a', beak: CARD.tomato },
  { body: CARD.sun, near: CARD.teal, far: '#1c6b65', beak: CARD.tomato },
  { body: CARD.plum, near: CARD.pink, far: '#c56d86', beak: CARD.sun },
  { body: CARD.teal, near: CARD.tomato, far: '#aa3d25', beak: CARD.sun },
];

/** Pale tracing-paper tints for the crowd, so that the best stands out in front. */
export const TINTS = ['#f3c9bd', '#c9dcec', '#f6dfa8', '#d8cbe4', '#bfdedb', '#f5cfd9', '#cfe2c9'];

/** The same name always gets the same coat. */
export function coatFor(name: string): Coat {
  let sum = 0;
  for (const c of name) sum = (sum * 31 + c.codePointAt(0)!) % 9973;
  return name === 'Strider' ? COATS[0]! : name === 'Scout' ? COATS[1]! : COATS[sum % COATS.length]!;
}

const TILE = 128;
const sheets = new Map<string, HTMLCanvasElement>();

/** A tile of card with a little grain and a few fibres in it. */
function sheet(colour: string): HTMLCanvasElement {
  const ready = sheets.get(colour);
  if (ready) return ready;
  const tile = document.createElement('canvas');
  tile.width = tile.height = TILE;
  const ctx = tile.getContext('2d')!;
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, TILE, TILE);
  const rng = new Rng(7);
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = rng.next() < 0.5 ? 'rgb(255 255 255 / 0.07)' : 'rgb(0 0 0 / 0.04)';
    ctx.fillRect(rng.next() * TILE, rng.next() * TILE, 1 + rng.next(), 1 + rng.next());
  }
  ctx.lineWidth = 0.7;
  for (let i = 0; i < 26; i++) {
    const x = 8 + rng.next() * (TILE - 16);
    const y = 8 + rng.next() * (TILE - 16);
    ctx.strokeStyle = rng.next() < 0.6 ? 'rgb(255 255 255 / 0.22)' : 'rgb(0 0 0 / 0.12)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + rng.next() * 8 - 4, y + rng.next() * 8 - 4, x + rng.next() * 14 - 7, y + rng.next() * 14 - 7);
    ctx.stroke();
  }
  sheets.set(colour, tile);
  return tile;
}

/**
 * Card to fill with. `scale` is how many pixels one unit of the current drawing
 * covers, so that the grain stays the same size however large the piece.
 */
export function card(ctx: CanvasRenderingContext2D, colour: string, scale = 1): CanvasPattern {
  const pattern = ctx.createPattern(sheet(colour), 'repeat')!;
  if (scale !== 1) pattern.setTransform(new DOMMatrix([1 / scale, 0, 0, 1 / scale, 0, 0]));
  return pattern;
}

/** A repeatable wobble between -1 and 1, for edges cut by hand. */
export function wobble(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return 2 * (s - Math.floor(s)) - 1;
}
