import type { Creature } from './creature.ts';

/**
 * Books of account for energy. Muscles are the only legitimate source, so
 * (mechanical energy - muscle work) may fall, through friction and impacts,
 * but must never rise. `unexplained` is the largest rise seen, in joules.
 */
export class EnergyAudit {
  unexplained = 0;
  private lowest: number;
  private readonly creature: Creature;

  constructor(creature: Creature) {
    this.creature = creature;
    this.lowest = this.balance();
  }

  private balance(): number {
    return this.creature.body.energy() - this.creature.body.muscleWork;
  }

  /** Call after every step. */
  check(): void {
    const now = this.balance();
    this.lowest = Math.min(this.lowest, now);
    this.unexplained = Math.max(this.unexplained, now - this.lowest);
  }
}
