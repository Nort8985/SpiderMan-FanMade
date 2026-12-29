import { EventBus } from './EventBus';
import { Scene } from './Scene';
import { System } from './System';
import type { Entity } from './Entity';

/** События жизненного цикла движка. */
export interface EngineEvents extends Record<string, unknown> {
  'engine:start': { time: number };
  'engine:stop': { time: number };
  'engine:tick': { dt: number; time: number; frame: number };
  'engine:error': { error: Error };
}

export interface EngineOptions {
  /** Максимальный шаг симуляции, с. Большие паузы режутся на несколько шагов. */
  fixedStep?: number;
  /** Сколько шагов максимум делать за один кадр (защита от спирали смерти). */
  maxSubSteps?: number;
  /** Потолок dt кадра, с. */
  maxFrameTime?: number;
}

/**
 * Ядро движка: сцена, системы, события и фиксированный шаг симуляции.
 * Не зависит от браузера и рендера; время можно подавать вручную через step().
 */
export class Engine {
  readonly scene: Scene;
  readonly events = new EventBus<EngineEvents>();
  readonly fixedStep: number;
  readonly maxSubSteps: number;
  readonly maxFrameTime: number;

  /** Время симуляции, с. */
  time = 0;
  /** Номер кадра. */
  frame = 0;
  /** Последняя измеренная частота кадров. */
  fps = 0;
  private _running = false;
  private _accumulator = 0;
  private _lastTime = 0;
  private _raf = 0;
  private _timer: ReturnType<typeof setInterval> | null = null;
  private _systems: System[] = [];
  private _fpsAcc = 0;
  private _fpsFrames = 0;
  private _frameWaiters: (() => void)[] = [];

  constructor(scene: Scene = new Scene(), options: EngineOptions = {}) {
    this.scene = scene;
    this.fixedStep = options.fixedStep ?? 1 / 60;
    this.maxSubSteps = options.maxSubSteps ?? 5;
    this.maxFrameTime = options.maxFrameTime ?? 0.25;
  }

  get running(): boolean {
    return this._running;
  }

  get systems(): readonly System[] {
    return this._systems;
  }

  /** Добавляет систему и сортирует по приоритету (меньше — раньше). */
  addSystem<T extends System>(system: T): T {
    if (this._systems.includes(system)) return system;
    system.attach(this);
    this._systems.push(system);
    this._systems.sort((a, b) => a.priority - b.priority);
    system.onInit();
    return system;
  }

  removeSystem(system: System): boolean {
    const i = this._systems.indexOf(system);
    if (i < 0) return false;
    system.onDestroy();
    system.detach();
    this._systems.splice(i, 1);
    return true;
  }

  getSystem<T extends System>(type: abstract new (...args: never[]) => T): T | undefined {
    return this._systems.find((s) => s instanceof type) as T | undefined;
  }

  /** Создаёт сущность в сцене. */
  spawn(name = 'Entity', parent: Entity | null = null): Entity {
    return this.scene.createEntity(name, parent);
  }

  /** Один шаг симуляции фиксированной длины. */
  private stepFixed(): void {
    this.time += this.fixedStep;
    for (const s of this._systems) {
      if (!s.enabled) continue;
      try {
        s.onUpdate(this.fixedStep);
      } catch (error) {
        this.events.emit('engine:error', { error: error instanceof Error ? error : new Error(String(error)) });
        throw error;
      }
    }
  }

  /**
   * Продвигает симуляцию на dt секунд. Внутри режет на фиксированные шаги.
   * Возвращает число сделанных шагов.
   */
  advance(dt: number): number {
    if (!Number.isFinite(dt) || dt <= 0) return 0;
    this._accumulator += Math.min(dt, this.maxFrameTime);
    let steps = 0;
    while (this._accumulator >= this.fixedStep && steps < this.maxSubSteps) {
      this._accumulator -= this.fixedStep;
      this.stepFixed();
      steps++;
    }
    // Если не успели догнать — сбрасываем остаток, чтобы не копить долг.
    if (steps === this.maxSubSteps) this._accumulator = 0;
    return steps;
  }

  /** Полный кадр: симуляция + событие тика. dt — время кадра в секундах. */
  step(dt: number): void {
    this.frame++;
    const steps = this.advance(dt);
    if (steps > 0) this.events.emit('engine:tick', { dt: this.fixedStep * steps, time: this.time, frame: this.frame });
    if (dt > 0 && dt < this.maxFrameTime) {
      this._fpsAcc += dt;
      this._fpsFrames++;
      if (this._fpsAcc >= 0.5) {
        this.fps = this._fpsFrames / this._fpsAcc;
        this._fpsAcc = 0;
        this._fpsFrames = 0;
      }
    }
    const waiters = this._frameWaiters.splice(0);
    for (const w of waiters) w();
  }

  /**
   * Запускает цикл. В браузере — requestAnimationFrame; если его нет (Node, тесты),
   * кадры идут через setInterval с частотой fixedStep, чтобы движок был переносимым.
   */
  start(): void {
    if (this._running) return;
    this._running = true;
    this._lastTime = 0;
    this.events.emit('engine:start', { time: this.time });
    const hasRaf = typeof requestAnimationFrame === 'function';
    if (hasRaf) {
      const loop = (t: number) => {
        if (!this._running) return;
        const dt = this._lastTime ? (t - this._lastTime) / 1000 : this.fixedStep;
        this._lastTime = t;
        this.step(dt);
        this._raf = requestAnimationFrame(loop);
      };
      this._raf = requestAnimationFrame(loop);
    } else {
      this._timer = setInterval(() => this.step(this.fixedStep), this.fixedStep * 1000);
    }
  }

  /** Останавливает цикл, не сбрасывая состояние сцены. */
  stop(): void {
    if (!this._running) return;
    this._running = false;
    if (this._raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._raf);
    this._raf = 0;
    if (this._timer !== null) clearInterval(this._timer);
    this._timer = null;
    this.events.emit('engine:stop', { time: this.time });
  }

  /** Ждёт следующего кадра (для тестов и пошаговых сценариев). */
  nextFrame(): Promise<void> {
    return new Promise((resolve) => this._frameWaiters.push(resolve));
  }

  /** Полная остановка и освобождение систем. */
  dispose(): void {
    this.stop();
    for (const s of [...this._systems]) this.removeSystem(s);
    this.events.clear();
    this.scene.clear();
  }
}
