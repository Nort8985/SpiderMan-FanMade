import type { Player, StateName } from '../Player';

/** Состояние героя. `frame` читает нажатия раз в кадр, `step` интегрирует физику с шагом ≤ 1/120 с. */
export abstract class PlayerState {
  abstract readonly name: StateName;
  protected p: Player;
  constructor(p: Player) {
    this.p = p;
  }
  enter(_args?: unknown): void {}
  exit(_next: StateName): void {}
  frame(_dt: number): void {}
  abstract step(dt: number): void;
}
