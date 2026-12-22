import { makeGround, type Ground } from './ground.ts';

/** Everything a visitor can change. Plain data, so it can be posted to a worker. */
export interface WorldSettings {
  /** m/s^2, positive is down. */
  gravity: number;
  /** Coulomb coefficient; near zero is ice. */
  friction: number;
  /** 0 is flat, 1 is as hilly as it gets. */
  hills: number;
  /** 0 is unbroken ground, 1 has the widest gaps. */
  gaps: number;
}

export interface World extends WorldSettings {
  readonly ground: Ground;
}

export function makeWorld(settings: WorldSettings): World {
  const { gravity, friction, hills, gaps } = settings;
  return { gravity, friction, hills, gaps, ground: makeGround(hills, gaps) };
}

export const EARTH: World = makeWorld({ gravity: 9.81, friction: 0.9, hills: 0, gaps: 0 });
