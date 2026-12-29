import { cloneTransform, identityTransform, type TransformData, type Vec3 } from './types';
import { MAP_FORMAT, type MapDoc, type MapEntity, type MapKind, type MapMetadata, type MapWorld } from './schema';

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isVec3 = (v: unknown): v is Vec3 => isObject(v) && [v.x, v.y, v.z].every((n) => typeof n === 'number' && Number.isFinite(n));

/** Глубокая копия JSON-совместимого значения. */
export function cloneJson<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => cloneJson(v)) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = cloneJson(v);
  return out as T;
}

function normalizeTransform(t: unknown): TransformData {
  const base = identityTransform();
  if (!isObject(t)) return base;
  if (isVec3(t.position)) base.position = { x: t.position.x, y: t.position.y, z: t.position.z };
  if (isVec3(t.rotation)) base.rotation = { x: t.rotation.x, y: t.rotation.y, z: t.rotation.z };
  if (isVec3(t.scale)) base.scale = { x: t.scale.x, y: t.scale.y, z: t.scale.z };
  return base;
}

/** Глубокая копия сущности карты. */
export function cloneEntity(e: MapEntity): MapEntity {
  return {
    id: e.id,
    name: e.name,
    kind: e.kind,
    transform: cloneTransform(e.transform),
    visible: e.visible,
    layer: e.layer,
    data: cloneJson(e.data),
  };
}

/** Глубокая копия документа карты. */
export function cloneDoc(doc: MapDoc): MapDoc {
  return {
    format: doc.format,
    version: doc.version,
    metadata: cloneJson(doc.metadata),
    entities: doc.entities.map(cloneEntity),
    extra: doc.extra ? cloneJson(doc.extra) : undefined,
  };
}

/** Пустая карта с корректной структурой. */
export function createEmptyDoc(metadata: MapMetadata = { name: 'Новая карта' }): MapDoc {
  return {
    format: MAP_FORMAT,
    version: 1,
    metadata: { ...metadata, name: metadata.name ?? 'Новая карта' },
    entities: [],
  };
}

/** Добавляет сущность в документ, проверяя уникальность id. Возвращает её. */
export function addEntity(doc: MapDoc, entity: MapEntity): MapEntity {
  if (doc.entities.some((e) => e.id === entity.id)) throw new Error(`Сущность с id «${entity.id}» уже есть в карте`);
  doc.entities.push(cloneEntity(entity));
  return doc.entities[doc.entities.length - 1];
}

/** Создаёт сущность с готовым трансформом. */
export function makeEntity(id: string, name: string, kind: MapKind, transform?: Partial<TransformData>, data: Record<string, unknown> = {}, layer = 'default'): MapEntity {
  const t = identityTransform();
  return {
    id,
    name,
    kind,
    transform: normalizeTransform({ ...t, ...(transform ?? {}) }),
    visible: true,
    layer,
    data: cloneJson(data),
  };
}

/** Находит сущность по id. */
export function findEntity(doc: MapDoc, id: string): MapEntity | undefined {
  return doc.entities.find((e) => e.id === id);
}

/** Удаляет сущность по id. Возвращает true, если она была. */
export function removeEntity(doc: MapDoc, id: string): boolean {
  const i = doc.entities.findIndex((e) => e.id === id);
  if (i < 0) return false;
  doc.entities.splice(i, 1);
  return true;
}

/** Заменяет сущность с тем же id (или добавляет новую). */
export function upsertEntity(doc: MapDoc, entity: MapEntity): void {
  const i = doc.entities.findIndex((e) => e.id === entity.id);
  if (i >= 0) doc.entities[i] = cloneEntity(entity);
  else doc.entities.push(cloneEntity(entity));
}

/** Все сущности указанного вида. */
export function entitiesOfKind(doc: MapDoc, kind: MapKind): MapEntity[] {
  return doc.entities.filter((e) => e.kind === kind);
}

/** Следующий свободный id с заданным префиксом: building-1, building-2… */
export function nextId(doc: MapDoc, prefix: string): string {
  const used = new Set(doc.entities.map((e) => e.id));
  for (let i = 1; ; i++) {
    const id = `${prefix}-${i}`;
    if (!used.has(id)) return id;
  }
}

/** Краткая сводка документа для логов и интерфейса. */
export function summarize(doc: MapDoc): { total: number; byKind: Record<string, number>; layers: string[] } {
  const byKind: Record<string, number> = {};
  const layers = new Set<string>();
  for (const e of doc.entities) {
    byKind[e.kind] = (byKind[e.kind] ?? 0) + 1;
    layers.add(e.layer);
  }
  return { total: doc.entities.length, byKind, layers: [...layers].sort() };
}

/** Проверяет и нормализует мировые настройки. */
export function normalizeWorld(world: Partial<MapWorld> | undefined): MapWorld | undefined {
  if (!world) return undefined;
  const rect = (r: unknown): { x0: number; z0: number; x1: number; z1: number } => {
    if (!isObject(r)) return { x0: 0, z0: 0, x1: 0, z1: 0 };
    return { x0: Number(r.x0) || 0, z0: Number(r.z0) || 0, x1: Number(r.x1) || 0, z1: Number(r.z1) || 0 };
  };
  const rail = isObject(world.rail) ? world.rail : {} as Record<string, unknown>;
  const landmark = isObject(world.landmark) ? world.landmark : {} as Record<string, unknown>;
  const site = isObject(world.site) ? world.site : {} as Record<string, unknown>;
  return {
    grid: isObject(world.grid) ? { cols: Number(world.grid.cols) || 0, rows: Number(world.grid.rows) || 0 } : undefined,
    bounds: rect(world.bounds),
    river: rect(world.river),
    park: rect(world.park),
    landmark: { x: Number(landmark.x) || 0, z: Number(landmark.z) || 0, top: Number(landmark.top) || 0 },
    site: { x: Number(site.x) || 0, z: Number(site.z) || 0 },
    rail: {
      x: Number(rail.x) || 0,
      z0: Number(rail.z0) || 0,
      z1: Number(rail.z1) || 0,
      stations: Array.isArray(rail.stations) ? rail.stations.map((n) => Number(n) || 0) : [],
    },
    waterY: world.waterY,
    curb: world.curb,
  };
}

export { normalizeTransform, isVec3, isObject };
