import type { Vector3 } from 'three';
import type { Action } from './Settings';

/** Что модулям нужно знать о вводе (реализует Input, в тестах — бот). */
export interface Controls {
  moveX: number;
  moveY: number;
  now: number;
  held(a: Action): boolean;
  pressed(a: Action): boolean;
  released(a: Action): boolean;
  heldFor(a: Action): number;
  buffered(a: Action, window: number): boolean;
  consume(a: Action): void;
}

export interface View {
  /** Направление взгляда камеры. */
  forward: Vector3;
  /** Горизонтальная проекция взгляда. */
  flat: Vector3;
  right: Vector3;
  eye: Vector3;
}

export type SoundName =
  | 'shot' | 'attach' | 'release' | 'zip' | 'fail' | 'splat'
  | 'jump' | 'flip' | 'landSoft' | 'landHard' | 'step' | 'stepWall' | 'roll' | 'grab' | 'splash'
  | 'swing' | 'punch' | 'kick' | 'heavy' | 'block' | 'hurt' | 'alert' | 'dodge' | 'counter' | 'ko' | 'whirl'
  | 'bolt' | 'boltHit' | 'slam' | 'glass' | 'metal' | 'horn' | 'thunder'
  | 'ui' | 'uiBack' | 'success' | 'failMission' | 'collect' | 'checkpoint' | 'levelUp' | 'notify' | 'heal';

export interface Sfx {
  play(name: SoundName, opts?: { vol?: number; rate?: number; at?: Vector3 }): void;
}

export interface Effects {
  dust(at: Vector3, normal: Vector3, power: number): void;
  sparks(at: Vector3, dir: Vector3, power: number, color?: string): void;
  ring(at: Vector3, normal: Vector3, radius: number, color?: string): void;
  splat(at: Vector3, normal: Vector3, size: number): void;
  splash(at: Vector3, power: number): void;
  shake(power: number): void;
  hitStop(seconds: number): void;
  slowmo(seconds: number, scale: number): void;
}

const noop = () => {};
export const SILENT: Sfx = { play: noop };
export const NO_FX: Effects = { dust: noop, sparks: noop, ring: noop, splat: noop, splash: noop, shake: noop, hitStop: noop, slowmo: noop };
