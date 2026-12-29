import { Entity } from './Entity';
import { vec3 } from './math';

/** Контейнер сущностей. Не знает о рендере и физике. */
export class Scene {
  readonly name: string;
  private readonly _entities: Entity[] = [];
  private readonly _roots: Entity[] = [];
  private _byId = new Map<number, Entity>();

  constructor(name = 'Scene') {
    this.name = name;
  }

  get entities(): readonly Entity[] {
    return this._entities;
  }

  get roots(): readonly Entity[] {
    return this._roots;
  }

  /** Создаёт сущность и добавляет её в сцену (корнем или ребёнком parent). */
  createEntity(name = 'Entity', parent: Entity | null = null): Entity {
    const e = new Entity(name);
    if (parent) e.setParent(parent);
    this._entities.push(e);
    this._byId.set(e.id, e);
    if (!parent) this._roots.push(e);
    return e;
  }

  /** Добавляет уже созданную сущность (например, из префаба). */
  addEntity(entity: Entity, parent: Entity | null = null): Entity {
    if (this._byId.has(entity.id)) return entity;
    if (parent) entity.setParent(parent);
    this._entities.push(entity);
    this._byId.set(entity.id, entity);
    if (!entity.parent) this._roots.push(entity);
    return entity;
  }

  get(id: number): Entity | undefined {
    return this._byId.get(id);
  }

  find(name: string): Entity | undefined {
    return this._entities.find((e) => e.name === name);
  }

  /** Все сущности, у которых есть компонент указанного типа. */
  with<T extends import('./Component').Component>(type: import('./Entity').ComponentType<T>): Entity[] {
    return this._entities.filter((e) => e.has(type));
  }

  /** Удаляет сущность вместе со всеми потомками. */
  remove(entity: Entity): void {
    const kill = (e: Entity) => {
      for (const child of [...e.children]) kill(child);
      for (const c of e.all()) c.onDetach(e);
      e.components.clear();
      e.setParent(null);
      this._entities.splice(this._entities.indexOf(e), 1);
      this._roots.splice(this._roots.indexOf(e), 1);
      this._byId.delete(e.id);
    };
    if (this._byId.has(entity.id)) kill(entity);
  }

  /** Очищает сцену. */
  clear(): void {
    for (const e of [...this._entities]) this.remove(e);
  }

  /** Создаёт сущность с именем и позицией — короткая форма для редактора. */
  spawn(name: string, x = 0, y = 0, z = 0, parent: Entity | null = null): Entity {
    const e = this.createEntity(name, parent);
    e.transform.position = vec3(x, y, z);
    return e;
  }

  /** Глубокая копия сущности с потомками (без компонентов, которые не умеют клонироваться). */
  clone(entity: Entity): Entity {
    const copy = (src: Entity, parent: Entity | null): Entity => {
      const dst = this.createEntity(src.name, parent);
      dst.active = src.active;
      dst.transform.position = vec3(src.transform.position.x, src.transform.position.y, src.transform.position.z);
      dst.transform.rotation = vec3(src.transform.rotation.x, src.transform.rotation.y, src.transform.rotation.z);
      dst.transform.scale = vec3(src.transform.scale.x, src.transform.scale.y, src.transform.scale.z);
      for (const child of src.children) copy(child, dst);
      return dst;
    };
    return copy(entity, entity.parent);
  }
}
