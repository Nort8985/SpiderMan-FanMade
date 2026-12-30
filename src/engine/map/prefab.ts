import { cloneEntity } from './model';
import type { MapDoc, MapEntity, MapKind } from './schema';
import { validateMap } from './validate';
import { KIND_PREFIX, addWithPatch, type EntityPatch } from './edit';
import { cloneJson } from './model';

/**
 * Префаб — именованный набор сущностей карты, который вставляется одним действием:
 * «дом с крышей и вывеской», «фонарный столб с урной», «блокпост врагов» и т.п.
 *
 * Координаты сущностей префаба заданы относительно его начала (точки вставки).
 * Вставка не зависит от DOM и Three.js — её покрывает самопроверка.
 */
export interface Prefab {
  /** Устойчивый id: по нему префаб ищут в списке и в сохранённых пользовательских. */
  id: string;
  name: string;
  description?: string;
  /** Смещение вставляемых объектов относительно точки вставки. */
  entities: MapEntity[];
}

/** Результат вставки: новые сущности (уже в документе) и подсказка для выделения. */
export interface PrefabInsert {
  prefabId: string;
  entities: MapEntity[];
}

const round = (v: number): number => Math.round(v * 1e4) / 1e4;

/** Сдвигает сущность на dx, dy, dz (и для зданий/деталей — их baseY в data). */
export function shiftEntity(e: MapEntity, dx: number, dy: number, dz: number): void {
  e.transform.position.x = round(e.transform.position.x + dx);
  e.transform.position.y = round(e.transform.position.y + dy);
  e.transform.position.z = round(e.transform.position.z + dz);
  if ((e.kind === 'building' || e.kind === 'entity') && typeof e.data.baseY === 'number') {
    e.data.baseY = round(e.data.baseY + dy);
  }
  if (e.kind === 'bridge') {
    if (typeof e.data.x0 === 'number') e.data.x0 = round(e.data.x0 + dx);
    if (typeof e.data.x1 === 'number') e.data.x1 = round(e.data.x1 + dx);
  }
}

/** Уникальные id для сущностей префаба: префикс вида и следующий свободный номер. */
function freshId(kind: MapKind, taken: Set<string>): string {
  const base = KIND_PREFIX[kind] ?? kind;
  // На больших картах перебор с 1 был бы долгим: начинаем с максимального занятого номера.
  let max = 0;
  const prefix = base + "-";
  for (const id of taken) {
    if (!id.startsWith(prefix)) continue;
    const n = Number(id.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  for (let i = max + 1; ; i++) {
    const id = base + "-" + i;
    if (!taken.has(id)) { taken.add(id); return id; }
  }
}

/**
 * Вставляет префаб в документ в точку (x, y, z). Возвращает новые сущности.
 * Не бросает исключений на пустом префабе — просто ничего не вставляет.
 */
export function insertPrefab(doc: MapDoc, prefab: Prefab, at: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }): PrefabInsert {
  const inserted: MapEntity[] = [];
  const taken = new Set(doc.entities.map((x) => x.id));
  for (const src of prefab.entities) {
    const e = cloneEntity(src);
    e.id = freshId(e.kind, taken);
    // В префабе позиции локальные; при вставке прибавляем точку.
    e.transform.position.x = round(e.transform.position.x + at.x);
    e.transform.position.y = round(e.transform.position.y + at.y);
    e.transform.position.z = round(e.transform.position.z + at.z);
    if ((e.kind === 'building' || e.kind === 'entity') && typeof e.data.baseY === 'number') {
      e.data.baseY = round(e.data.baseY + at.y);
    }
    if (e.kind === 'bridge') {
      if (typeof e.data.x0 === 'number') e.data.x0 = round(e.data.x0 + at.x);
      if (typeof e.data.x1 === 'number') e.data.x1 = round(e.data.x1 + at.x);
    }
    doc.entities.push(e);
    inserted.push(e);
  }
  return { prefabId: prefab.id, entities: inserted };
}

/** Собирает префаб из выделенных сущностей: координаты становятся относительными (от первой). */
export function makePrefab(id: string, name: string, entities: MapEntity[], description?: string): Prefab {
  const first = entities[0];
  const ox = first ? first.transform.position.x : 0;
  // Начало префаба — низ по центру первого объекта: здание встаёт на поверхность,
  // реквизит и маркеры — точкой опоры.
  const oy = first
    ? ((first.kind === 'building' || first.kind === 'entity') && typeof first.data.baseY === 'number'
      ? first.data.baseY
      : first.transform.position.y)
    : 0;
  const oz = first ? first.transform.position.z : 0;
  const local = entities.map((src) => {
    const e = cloneEntity(src);
    // id в шаблоне не важны — при вставке выдаются новые; оставляем для читаемости.
    e.transform.position.x = round(e.transform.position.x - ox);
    e.transform.position.y = round(e.transform.position.y - oy);
    e.transform.position.z = round(e.transform.position.z - oz);
    if ((e.kind === 'building' || e.kind === 'entity') && typeof e.data.baseY === 'number') {
      e.data.baseY = round(e.data.baseY - oy);
    }
    if (e.kind === 'bridge') {
      if (typeof e.data.x0 === 'number') e.data.x0 = round(e.data.x0 - ox);
      if (typeof e.data.x1 === 'number') e.data.x1 = round(e.data.x1 - ox);
    }
    return e;
  });
  return { id, name, description, entities: local };
}

/** Проверяет, что префаб можно вставить: непустой список и корректные сущности. */
export function validatePrefab(p: unknown): { ok: boolean; error?: string } {
  if (!p || typeof p !== 'object') return { ok: false, error: 'Префаб должен быть объектом' };
  const obj = p as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return { ok: false, error: 'У префаба нет id' };
  if (typeof obj.name !== 'string' || !obj.name.trim()) return { ok: false, error: 'У префаба нет имени' };
  if (!Array.isArray(obj.entities) || !obj.entities.length) return { ok: false, error: 'Префаб пуст' };
  // Проверяем через обычную проверку карты: каждая сущность должна быть корректной.
  const fake: MapDoc = { format: 'SpiderMap/1', version: 1, metadata: { name: obj.name }, entities: obj.entities as MapEntity[] };
  const v = validateMap(fake);
  if (!v.ok) return { ok: false, error: v.issues[0]?.message ?? 'сущности префаба некорректны' };
  return { ok: true };
}

/** Сохранённые пользователем префабы: обычный JSON в localStorage. */
export interface PrefabStore {
  load(): Prefab[];
  save(list: Prefab[]): void;
}

const PREFAB_KEY = 'spider-map-editor.prefabs.v1';

export const prefabStore: PrefabStore = {
  load() {
    try {
      const raw = localStorage.getItem(PREFAB_KEY);
      if (!raw) return [];
      const list = JSON.parse(raw) as unknown;
      if (!Array.isArray(list)) return [];
      return list.filter((p) => validatePrefab(p).ok) as Prefab[];
    } catch {
      return [];
    }
  },
  save(list: Prefab[]) {
    try {
      localStorage.setItem(PREFAB_KEY, JSON.stringify(list));
    } catch {
      /* хранилище недоступно — префабы останутся только на этот сеанс */
    }
  },
};

/** Патч вставки префаба: отмена убирает все его сущности одним шагом. */
export interface PrefabPatch {
  prefabId: string;
  entities: MapEntity[];
  patches: EntityPatch[];
}

/** Вставляет префаб и возвращает патчи для истории (по одному на сущность). */
export function insertPrefabWithPatches(doc: MapDoc, prefab: Prefab, at: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }): PrefabPatch {
  const inserted: MapEntity[] = [];
  const taken = new Set(doc.entities.map((x) => x.id));
  const patches: EntityPatch[] = [];
  for (const src of prefab.entities) {
    const e = cloneEntity(src);
    e.id = freshId(e.kind, taken);
    e.transform.position.x = round(e.transform.position.x + at.x);
    e.transform.position.y = round(e.transform.position.y + at.y);
    e.transform.position.z = round(e.transform.position.z + at.z);
    if ((e.kind === 'building' || e.kind === 'entity') && typeof e.data.baseY === 'number') e.data.baseY = round(e.data.baseY + at.y);
    if (e.kind === 'bridge') {
      if (typeof e.data.x0 === 'number') e.data.x0 = round(e.data.x0 + at.x);
      if (typeof e.data.x1 === 'number') e.data.x1 = round(e.data.x1 + at.x);
    }
    patches.push(addWithPatch(doc, e));
    inserted.push(doc.entities[doc.entities.length - 1]);
  }
  return { prefabId: prefab.id, entities: inserted, patches };
}

/** Копия префаба с новым id (для пользовательских префабов из выделения). */
export function clonePrefab(src: Prefab, id: string, name: string, description?: string): Prefab {
  return { id, name, description, entities: src.entities.map((e) => cloneEntity(e)) };
}

export { cloneJson };
