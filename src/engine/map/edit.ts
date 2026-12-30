import { cloneEntity, nextId } from './model';
import type { MapDoc, MapEntity, MapKind } from './schema';
import { cloneDoc } from './model';
import { identityTransform, type TransformData } from './types';

/** Обратимое изменение одной сущности: было/стало и позиция в списке. */
export interface EntityPatch {
  id: string;
  before: MapEntity | null;
  after: MapEntity | null;
  /** Индекс вставки/удаления в entities (для add/remove). */
  index: number;
}

/** Применяет патч к документу: forward — вперёд, reverse — откат. */
export function applyPatch(doc: MapDoc, patch: EntityPatch, reverse = false): void {
  const target = reverse ? patch.before : patch.after;
  const i = doc.entities.findIndex((e) => e.id === patch.id);
  if (target) {
    const copy = cloneEntity(target);
    if (i >= 0) doc.entities[i] = copy;
    else doc.entities.splice(Math.min(patch.index, doc.entities.length), 0, copy);
  } else if (i >= 0) {
    doc.entities.splice(i, 1);
  }
}

/** Шаг истории: либо правка одной сущности, либо снимок всего документа (импорт, новая карта, метаданные). */
export type HistoryEntry =
  | { kind: 'patch'; patch: EntityPatch }
  | { kind: 'batch'; patches: EntityPatch[]; label: string }
  | { kind: 'snapshot'; before: MapDoc; after: MapDoc; label: string };

/** История изменений карты: стек патчей и снимков, отмена и повтор. */
export class MapHistory {
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  readonly limit: number;

  constructor(limit = 200) {
    this.limit = limit;
  }

  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
  get undoCount(): number { return this.past.length; }

  /** Записывает уже применённое изменение. Новое изменение очищает стек повтора. */
  record(patch: EntityPatch): void {
    this.push({ kind: 'patch', patch });
  }

  /** Записывает смену всего документа (снимки «до» и «после» должны быть независимыми копиями). */
  recordSnapshot(before: MapDoc, after: MapDoc, label = 'замена карты'): void {
    this.push({ kind: 'snapshot', before, after, label });
  }

  /** Записывает группу патчей как один шаг истории (например, вставка префаба). */
  recordBatch(patches: EntityPatch[], label = 'вставка префаба'): void {
    if (!patches.length) return;
    this.push({ kind: 'batch', patches, label });
  }

  private push(entry: HistoryEntry): void {
    this.past.push(entry);
    if (this.past.length > this.limit) this.past.shift();
    this.future.length = 0;
  }

  undo(doc: MapDoc): EntityPatch | null {
    return this.apply(doc, 'undo');
  }

  redo(doc: MapDoc): EntityPatch | null {
    return this.apply(doc, 'redo');
  }

  /** Последний шаг без применения — для подсказки «Отменить: …». */
  peekUndoLabel(): string | null {
    const e = this.past[this.past.length - 1];
    if (!e) return null;
    return e.kind === 'patch' ? 'правка объекта' : e.label;
  }

  private apply(doc: MapDoc, dir: 'undo' | 'redo'): EntityPatch | null {
    const from = dir === 'undo' ? this.past : this.future;
    const to = dir === 'undo' ? this.future : this.past;
    const entry = from.pop();
    if (!entry) return null;
    to.push(entry);
    if (entry.kind === 'snapshot') {
      replaceDocInPlace(doc, dir === 'undo' ? entry.before : entry.after);
      return null;
    }
    if (entry.kind === 'batch') {
      // Откат — в обратном порядке, повтор — в прямом.
      const list = dir === 'undo' ? [...entry.patches].reverse() : entry.patches;
      for (const p of list) applyPatch(doc, p, dir === 'undo');
      return null;
    }
    applyPatch(doc, entry.patch, dir === 'undo');
    return entry.patch;
  }

  clear(): void {
    this.past.length = 0;
    this.future.length = 0;
  }
}

/** Заменяет содержимое документа, сохраняя ссылку на него (её держат редактор и сцена). */
export function replaceDocInPlace(doc: MapDoc, source: MapDoc): void {
  const copy = cloneDoc(source);
  doc.format = copy.format;
  doc.version = copy.version;
  doc.metadata = copy.metadata;
  doc.entities = copy.entities;
  if (copy.extra !== undefined) doc.extra = copy.extra; else delete doc.extra;
}

/** Префикс id для новых сущностей каждого вида. */
export const KIND_PREFIX: Record<MapKind, string> = {
  building: 'building', prop: 'prop', sign: 'sign', roof: 'roof', patch: 'patch', bridge: 'bridge',
  road: 'road', block: 'block', perch: 'perch', spawn: 'spawn', enemy: 'enemy', collectible: 'collectible',
  missionPoint: 'missionPoint', entity: 'entity',
};

/** Слой по умолчанию для нового объекта. */
export const KIND_LAYER: Record<MapKind, string> = {
  building: 'buildings', prop: 'props', sign: 'signs', roof: 'roofs', patch: 'ground', bridge: 'bridges',
  road: 'roads', block: 'blocks', perch: 'perches', spawn: 'spawns', enemy: 'markers', collectible: 'markers',
  missionPoint: 'markers', entity: 'details',
};

/** Размеры и данные нового объекта по умолчанию (для панели «Добавить»). */
export function defaultEntity(kind: MapKind, doc: MapDoc, at: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }): MapEntity {
  const id = nextId(doc, KIND_PREFIX[kind]);
  const t: TransformData = { ...identityTransform(), position: { ...at } };
  const base = (name: string, layer: string, data: Record<string, unknown>, scale: [number, number, number] = [1, 1, 1]): MapEntity => ({
    id, name, kind, transform: { ...t, scale: { x: scale[0], y: scale[1], z: scale[2] } }, visible: true, layer, data,
  });
  switch (kind) {
    case 'building': return { ...base('Новое здание', 'buildings', { style: 2, seed: 0.5, lit: 0.4, tint: '#b5a690', glass: '#6c8290', metal: 0.25, block: 0, size: { w: 16, h: 40, d: 16 }, baseY: at.y }, [16, 40, 16]), transform: { ...t, position: { ...at, y: at.y + 20 }, scale: { x: 16, y: 40, z: 16 } } };
    case 'road': return base('Новая дорога', 'roads', { axis: 'x', index: 0, halfWidth: 7, lanes: 1, avenue: false }, [14, 1, 120]);
    case 'prop': return base('Новый реквизит', 'props', { type: 'lamp' });
    case 'sign': return base('Новая вывеска', 'signs', { textId: 0, w: 3, h: 1, vertical: false });
    case 'roof': return base('Новая крыша', 'roofs', { district: 'living', block: 0, open: true, parapetHeight: 0.8, size: { w: 16, d: 16 } }, [16, 1, 16]);
    case 'patch': return base('Новое покрытие', 'ground', { kind: 'pave', size: { w: 20, h: 0.18, d: 20 } }, [20, 0.18, 20]);
    case 'bridge': return base('Новый мост', 'bridges', { kind: 'beam', x0: -40, x1: 40, hw: 11, rise: 4 }, [80, 4, 22]);
    case 'spawn': return base('Точка старта', 'spawns', { role: 'start' });
    case 'enemy': return base('Точка врага', 'markers', { type: 'thug' });
    case 'collectible': return base('Паучий тайник', 'markers', { reward: 18 });
    case 'missionPoint': return base('Точка задания', 'markers', { mission: 's1', stage: 0 });
    case 'entity': return { ...base('Новый объект', 'details', { color: '#888888', solid: true, size: { w: 4, h: 4, d: 4 }, baseY: at.y }, [4, 4, 4]), transform: { ...t, position: { ...at, y: at.y + 2 }, scale: { x: 4, y: 4, z: 4 } } };
    default: return base('Новый объект', 'default', {}, [4, 4, 4]);
  }
}

/** Добавляет сущность и возвращает патч для истории. */
export function addWithPatch(doc: MapDoc, entity: MapEntity): EntityPatch {
  const copy = cloneEntity(entity);
  const index = doc.entities.length;
  doc.entities.push(copy);
  return { id: copy.id, before: null, after: cloneEntity(copy), index };
}

/** Удаляет сущность по id и возвращает патч (или null, если её нет). */
export function removeWithPatch(doc: MapDoc, id: string): EntityPatch | null {
  const i = doc.entities.findIndex((e) => e.id === id);
  if (i < 0) return null;
  const before = cloneEntity(doc.entities[i]);
  doc.entities.splice(i, 1);
  return { id, before, after: null, index: i };
}

/** Копирует сущность рядом (со сдвигом) и возвращает патч новой сущности. */
export function duplicateWithPatch(doc: MapDoc, id: string, offset = 4): EntityPatch | null {
  const src = doc.entities.find((e) => e.id === id);
  if (!src) return null;
  const copy = cloneEntity(src);
  copy.id = nextId(doc, KIND_PREFIX[src.kind]);
  copy.name = src.name + ' (копия)';
  copy.transform.position.x += offset;
  const index = doc.entities.length;
  doc.entities.push(copy);
  return { id: copy.id, before: null, after: cloneEntity(copy), index };
}

/**
 * Меняет сущность и возвращает патч «до/после».
 * Если mutate вернул false — изменение не записывается.
 */
export function updateWithPatch(doc: MapDoc, id: string, mutate: (e: MapEntity) => void | boolean): EntityPatch | null {
  const e = doc.entities.find((x) => x.id === id);
  if (!e) return null;
  const before = cloneEntity(e);
  if (mutate(e) === false) {
    // Мутатор отказался от правки — возвращаем сущность в исходное состояние.
    Object.assign(e, cloneEntity(before));
    return null;
  }
  return { id, before, after: cloneEntity(e), index: 0 };
}

/** Применяет изменение к сущности без записи в историю (для перетаскивания). */
export function mutateEntity(doc: MapDoc, id: string, mutate: (e: MapEntity) => void): MapEntity | null {
  const e = doc.entities.find((x) => x.id === id);
  if (!e) return null;
  mutate(e);
  return e;
}

/** Индекс сущности в списке entities (или -1). Нужен истории правок для ускорения. */
export function entityIndex(doc: MapDoc, id: string): number {
  return doc.entities.findIndex((e) => e.id === id);
}

/**
 * Быстрый поиск сущностей по id для больших карт (32 000+ объектов).
 * Индекс поддерживается вручную после add/remove/undo — см. rebuild().
 */
export class MapIndex {
  private map = new Map<string, number>();
  constructor(doc: MapDoc) { this.rebuild(doc); }
  rebuild(doc: MapDoc): void {
    this.map.clear();
    for (let i = 0; i < doc.entities.length; i++) this.map.set(doc.entities[i].id, i);
  }
  /** Индекс сущности в doc.entities или -1. */
  get(id: string): number { return this.map.get(id) ?? -1; }
  has(id: string): boolean { return this.map.has(id); }
  /** Переиндексирует карту после вставки/удаления (from — подсказка, откуда менять; для простоты пересобираем). */
  reindexFrom(doc: MapDoc, _from: number): void {
    this.rebuild(doc);
  }
}
