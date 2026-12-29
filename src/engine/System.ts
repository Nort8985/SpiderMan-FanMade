/** Система: логика, работающая над сценой каждый кадр. */
export abstract class System {
  /** Чем меньше число, тем раньше выполняется система. */
  readonly priority: number;
  enabled = true;
  private _world: import('./Engine').Engine | null = null;

  constructor(priority = 0) {
    this.priority = priority;
  }

  /** Привязка к движку. Вызывается автоматически при addSystem(). */
  attach(world: import('./Engine').Engine): void {
    this._world = world;
  }

  detach(): void {
    this._world = null;
  }

  protected get world(): import('./Engine').Engine {
    if (!this._world) throw new Error(`Система ${this.constructor.name} не добавлена в движок`);
    return this._world;
  }

  /** Однократная инициализация после добавления в движок. */
  onInit(): void {}

  /** Обновление с фиксированным шагом. */
  abstract onUpdate(dt: number): void;

  /** Освобождение ресурсов при удалении из движка. */
  onDestroy(): void {}
}
