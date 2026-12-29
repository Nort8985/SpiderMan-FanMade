import { Component } from '../Component';
import { Entity } from '../Entity';
import { Scene } from '../Scene';
import { applyPatch as applyDocPatch, type EntityPatch } from './edit';
import { cloneEntity } from './model';
import type { MapDoc, MapEntity, MapKind } from './schema';

/**
 * Мост между картой (MapDoc) и сценой ядра движка (Scene/Entity).
 *
 * Каждая сущность карты становится сущностью сцены с компонентом MapNode.
 * Карта остаётся источником данных (её сохраняют и публикуют), а сцена — «живой»
 * моделью: системы двигают сущности, мост переносит изменения обратно в карту.
 */

/** Компонент сущности движка: к какому объекту карты она относится. */
export class MapNode extends Component {
  readonly mapId: string;
  kind: MapKind;
  layer: string;
  data: Record<string, unknown>;
  visible: boolean;
  /** Имя из карты (дублируется, чтобы не искать запись в документе). */
  name: string;

  constructor(record: MapEntity) {
    super();
    this.mapId = record.id;
    this.kind = record.kind;
    this.layer = record.layer;
    this.data = record.data;
    this.visible = record.visible;
    this.name = record.name;
  }

  /** Обновляет поля компонента из записи карты (после правки или undo/redo). */
  syncFrom(record: MapEntity): void {
    this.kind = record.kind;
    this.layer = record.layer;
    this.data = record.data;
    this.visible = record.visible;
    this.name = record.name;
  }
}

/** Записывает transform сущности движка в запись карты. Возвращает true, если что-то изменилось. */
export function writeTransformToRecord(entity: Entity, record: MapEntity): boolean {
  const t = entity.transform, p = record.transform.position, r = record.transform.rotation, s = record.transform.scale;
  const changed = p.x !== t.position.x || p.y !== t.position.y || p.z !== t.position.z
    || r.x !== t.rotation.x || r.y !== t.rotation.y || r.z !== t.rotation.z
    || s.x !== t.scale.x || s.y !== t.scale.y || s.z !== t.scale.z;
  if (changed) {
    p.x = t.position.x; p.y = t.position.y; p.z = t.position.z;
    r.x = t.rotation.x; r.y = t.rotation.y; r.z = t.rotation.z;
    s.x = t.scale.x; s.y = t.scale.y; s.z = t.scale.z;
  }
  return changed;
}

/** Читает transform из записи карты в сущность движка. */
export function readTransformFromRecord(entity: Entity, record: MapEntity): void {
  const t = entity.transform, p = record.transform.position, r = record.transform.rotation, s = record.transform.scale;
  t.position.x = p.x; t.position.y = p.y; t.position.z = p.z;
  t.rotation.x = r.x; t.rotation.y = r.y; t.rotation.z = r.z;
  t.scale.x = s.x; t.scale.y = s.y; t.scale.z = s.z;
}

/** Двусторонняя связь документа карты и сцены движка. */
export class MapSceneBridge {
  readonly scene: Scene;
  private readonly entities = new Map<string, Entity>();
  private readonly ids = new Map<number, string>();
  private readonly records = new Map<string, MapEntity>();

  constructor(scene: Scene = new Scene('Map')) {
    this.scene = scene;
  }

  /** Строит сцену из документа карты (прежняя сцена очищается). */
  load(doc: MapDoc): this {
    this.scene.clear();
    this.entities.clear();
    this.ids.clear();
    this.records.clear();
    for (const record of doc.entities) this.spawn(record);
    return this;
  }

  private spawn(record: MapEntity): Entity {
    const entity = this.scene.createEntity(record.name);
    readTransformFromRecord(entity, record);
    entity.active = record.visible;
    entity.add(new MapNode(record));
    this.entities.set(record.id, entity);
    this.ids.set(entity.id, record.id);
    this.records.set(record.id, record);
    return entity;
  }

  /** Сущность движка, соответствующая записи карты. */
  entity(mapId: string): Entity | undefined {
    return this.entities.get(mapId);
  }

  /** Id записи карты для сущности движка. */
  mapIdOf(entity: Entity): string | undefined {
    return this.ids.get(entity.id);
  }

  /** Запись карты, связанная с сущностью (актуальная после патчей). */
  record(mapId: string): MapEntity | undefined {
    return this.records.get(mapId);
  }

  /** Все сущности сцены, пришедшие из карты (с компонентом MapNode). */
  nodes(): Entity[] {
    return this.scene.with(MapNode);
  }

  /** Переносит transform из сцены в карту. Возвращает true, если запись изменилась. */
  syncToDoc(mapId: string, doc?: MapDoc): boolean {
    const entity = this.entities.get(mapId);
    if (!entity) return false;
    // Если передан документ, берём живую запись из него (после undo/redo ссылка могла смениться).
    const record = doc ? doc.entities.find((e) => e.id === mapId) : this.records.get(mapId);
    if (!record) return false;
    this.records.set(mapId, record);
    return writeTransformToRecord(entity, record);
  }

  /** Переносит transform из карты в сцену. */
  syncFromDoc(mapId: string, doc?: MapDoc): boolean {
    const entity = this.entities.get(mapId);
    if (!entity) return false;
    const record = doc ? doc.entities.find((e) => e.id === mapId) : this.records.get(mapId);
    if (!record) return false;
    this.records.set(mapId, record);
    readTransformFromRecord(entity, record);
    return true;
  }

  /** Обновляет одну сущность сцены из документа (имя, видимость, компонент, transform). */
  refresh(mapId: string, doc?: MapDoc): void {
    const entity = this.entities.get(mapId);
    if (!entity) return;
    const record = doc ? doc.entities.find((e) => e.id === mapId) : this.records.get(mapId);
    if (!record) {
      // Запись удалена из документа — убираем и сущность сцены.
      this.scene.remove(entity);
      this.entities.delete(mapId);
      this.ids.delete(entity.id);
      this.records.delete(mapId);
      return;
    }
    this.records.set(mapId, record);
    entity.name = record.name;
    entity.active = record.visible;
    readTransformFromRecord(entity, record);
    const node = entity.get(MapNode);
    if (node) node.syncFrom(record);
  }

  /** Применяет патч истории правок к документу и сцене (forward или reverse). */
  applyPatch(doc: MapDoc, patch: EntityPatch, reverse = false): void {
    applyDocPatch(doc, patch, reverse);
    this.applyToScene(doc, patch, reverse);
  }

  /**
   * Двусторонняя синхронизация: системы могли подвинуть сущности сцены — переносим их
   * transform в записи документа. Возвращает число изменённых записей.
   */
  flushToDoc(doc: MapDoc): number {
    // Индекс по id: на 32 000 объектов поиск перебором был бы O(n²).
    const byId = new Map<string, MapEntity>();
    for (const e of doc.entities) byId.set(e.id, e);
    let changed = 0;
    for (const [mapId, entity] of this.entities) {
      const record = byId.get(mapId);
      if (!record) continue;
      if (writeTransformToRecord(entity, record)) changed++;
    }
    return changed;
  }

  /** Синхронизирует сцену с документом после того, как патч уже применён к doc. */
  applyToScene(doc: MapDoc, patch: EntityPatch, reverse = false): void {
    const target = reverse ? patch.before : patch.after;
    if (target) {
      // Важно взять живую запись из doc.entities: в неё будет писать syncToDoc.
      const record = doc.entities.find((e) => e.id === patch.id) ?? cloneEntity(target);
      this.records.set(patch.id, record);
      const entity = this.entities.get(patch.id);
      if (entity) {
        entity.name = record.name;
        entity.active = record.visible;
        readTransformFromRecord(entity, record);
        const node = entity.get(MapNode);
        if (node) node.syncFrom(record); else entity.add(new MapNode(record));
      } else {
        this.spawn(record);
      }
    } else {
      const entity = this.entities.get(patch.id);
      if (entity) {
        this.scene.remove(entity);
        this.entities.delete(patch.id);
        this.ids.delete(entity.id);
      }
      this.records.delete(patch.id);
    }
  }

  /** Перестраивает сцену из документа (после массовых правок). */
  reload(doc: MapDoc): void {
    this.load(doc);
  }
}

/** Короткая форма: сцена движка, построенная из карты. */
export function mapToScene(doc: MapDoc, scene?: Scene): MapSceneBridge {
  return new MapSceneBridge(scene ?? new Scene(doc.metadata.name || 'Map')).load(doc);
}
