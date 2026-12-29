import { Component } from './Component';
import { Transform } from './Transform';
import { vec3, vec3Clone, type Vec3 } from './math';

export type ComponentType<T extends Component> = abstract new (...args: never[]) => T;

let nextId = 1;

/**
 * Сущность сцены. Хранит компоненты по типу и образует иерархию через Transform.
 * Никаких ссылок на рендер или физику — только ядро.
 */
export class Entity {
  readonly id: number;
  name: string;
  active = true;
  readonly transform: Transform;
  readonly components = new Map<ComponentType<Component>, Component>();

  private _parent: Entity | null = null;
  private readonly _children: Entity[] = [];

  constructor(name = 'Entity', id = nextId++) {
    this.id = id;
    this.name = name;
    this.transform = new Transform(() => this._parent?.transform ?? null);
  }

  get parent(): Entity | null {
    return this._parent;
  }

  get children(): readonly Entity[] {
    return this._children;
  }

  /** Присоединяет дочернюю сущность. Позиция ребёнка остаётся локальной. */
  setParent(parent: Entity | null): this {
    if (parent === this) throw new Error('Сущность не может быть родителем самой себе');
    if (parent && this._isAncestorOf(parent)) throw new Error('Циклическая иерархия сущностей');
    if (this._parent === parent) return this;
    if (this._parent) {
      const i = this._parent._children.indexOf(this);
      if (i >= 0) this._parent._children.splice(i, 1);
    }
    this._parent = parent;
    if (parent) parent._children.push(this);
    return this;
  }

  private _isAncestorOf(node: Entity): boolean {
    for (let n: Entity | null = node; n; n = n._parent) if (n === this) return true;
    return false;
  }

  /** Добавляет компонент. Повторная установка компонента того же типа заменяет старый. */
  add<T extends Component>(component: T): T {
    const type = component.constructor as ComponentType<T>;
    const old = this.components.get(type);
    if (old) {
      old.onDetach(this);
      this.components.delete(type);
    }
    this.components.set(type, component);
    component.entity = this;
    component.onAttach(this);
    return component;
  }

  get<T extends Component>(type: ComponentType<T>): T | undefined {
    return this.components.get(type) as T | undefined;
  }

  /** То же, что get, но бросает ошибку — удобно там, где компонент обязателен. */
  require<T extends Component>(type: ComponentType<T>): T {
    const c = this.get(type);
    if (!c) throw new Error(`У сущности «${this.name}» нет компонента ${type.name}`);
    return c;
  }

  has<T extends Component>(type: ComponentType<T>): boolean {
    return this.components.has(type);
  }

  remove<T extends Component>(type: ComponentType<T>): boolean {
    const c = this.components.get(type);
    if (!c) return false;
    c.onDetach(this);
    this.components.delete(type);
    return true;
  }

  /** Все компоненты сущности (для сериализации и инспектора). */
  all(): Component[] {
    return [...this.components.values()];
  }

  /** Копия локального трансформа — для дублирования и префабов. */
  snapshotTransform(): { position: Vec3; rotation: Vec3; scale: Vec3 } {
    const t = this.transform;
    return { position: vec3Clone(t.position), rotation: vec3Clone(t.rotation), scale: vec3Clone(t.scale) };
  }

  setPosition(x: number, y: number, z: number): this {
    this.transform.position = vec3(x, y, z);
    return this;
  }

  setScale(x: number, y = x, z = x): this {
    this.transform.scale = vec3(x, y, z);
    return this;
  }
}
