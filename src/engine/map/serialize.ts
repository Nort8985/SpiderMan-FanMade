import { isObject, normalizeTransform } from './model';
import { MAP_FORMAT, type MapDoc, type MapEntity, type MapKind, type MapMetadata } from './schema';

export interface SerializeOptions {
  /** Форматировать JSON с отступами (для файла и git). */
  pretty?: boolean;
  /** Округлить числа до знаков после запятой, чтобы файл не пух от 17 цифр. */
  digits?: number;
  /** Компактная запись: короткие ключи и общие поля массивом. */
  compact?: boolean;
}

const KINDS: MapKind[] = [
  'building', 'prop', 'sign', 'roof', 'patch', 'bridge', 'road', 'block', 'perch',
  'spawn', 'enemy', 'collectible', 'missionPoint', 'entity',
];

function round(value: number, digits: number): number {
  if (!Number.isFinite(value)) return 0;
  const k = 10 ** digits;
  const r = Math.round(value * k) / k;
  return Object.is(r, -0) ? 0 : r;
}

/** Округляет все числа в JSON-значении. */
function roundDeep<T>(value: T, digits: number): T {
  if (typeof value === 'number') return round(value, digits) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => roundDeep(v, digits)) as unknown as T;
  if (isObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = roundDeep(v, digits);
    return out as T;
  }
  return value;
}

/** Приводит сущность к каноническому виду: только известные поля и конечные числа. */
export function normalizeEntity(raw: unknown): MapEntity | null {
  if (!isObject(raw)) return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : null;
  const kind = typeof raw.kind === 'string' && (KINDS as string[]).includes(raw.kind) ? (raw.kind as MapKind) : null;
  if (!id || !kind) return null;
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : id;
  return {
    id,
    name,
    kind,
    transform: normalizeTransform(raw.transform),
    visible: raw.visible !== false,
    layer: typeof raw.layer === 'string' && raw.layer ? raw.layer : 'default',
    data: isObject(raw.data) ? (raw.data as Record<string, unknown>) : {},
  };
}

/** Канонизирует документ: проверяет формат, чистит сущности и дубликаты id. */
export function normalizeDoc(raw: unknown): MapDoc {
  if (!isObject(raw)) throw new Error('Карта должна быть объектом');
  if (raw.format !== MAP_FORMAT) throw new Error(`Неизвестный формат карты: ${String(raw.format)}`);
  if (raw.version !== 1) throw new Error(`Неподдерживаемая версия карты: ${String(raw.version)}`);
  const meta: Partial<MapMetadata> = isObject(raw.metadata) ? (raw.metadata as unknown as Partial<MapMetadata>) : {};
  const entities: MapEntity[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(raw.entities)) throw new Error('В карте нет списка сущностей');
  for (const item of raw.entities) {
    const e = normalizeEntity(item);
    if (!e) continue;
    if (seen.has(e.id)) throw new Error(`Повторяющийся id сущности: ${e.id}`);
    seen.add(e.id);
    entities.push(e);
  }
  const doc: MapDoc = {
    format: MAP_FORMAT,
    version: 1,
    metadata: { ...meta, name: typeof meta.name === 'string' && meta.name ? meta.name : 'Карта' },
    entities,
  };
  if (isObject(raw.extra)) doc.extra = raw.extra as Record<string, unknown>;
  return doc;
}

/** Сериализует документ в JSON. */
export function serializeMap(doc: MapDoc, options: SerializeOptions = {}): string {
  const { pretty = false, digits = 4, compact = false } = options;
  const clean = normalizeDoc(roundDeep(doc, digits));
  if (compact) return JSON.stringify(compactDoc(clean));
  return JSON.stringify(clean, null, pretty ? 2 : 0);
}

/** Компактное представление: [id, name, kind, px,py,pz, rx,ry,rz, sx,sy,sz, visible, layer, data]. */
function compactDoc(doc: MapDoc): unknown {
  return {
    format: doc.format,
    version: doc.version,
    compact: 1,
    metadata: doc.metadata,
    columns: ['id', 'name', 'kind', 'px', 'py', 'pz', 'rx', 'ry', 'rz', 'sx', 'sy', 'sz', 'visible', 'layer', 'data'],
    entities: doc.entities.map((e) => [
      e.id, e.name, e.kind,
      e.transform.position.x, e.transform.position.y, e.transform.position.z,
      e.transform.rotation.x, e.transform.rotation.y, e.transform.rotation.z,
      e.transform.scale.x, e.transform.scale.y, e.transform.scale.z,
      e.visible, e.layer, e.data,
    ]),
    extra: doc.extra,
  };
}

/** Разворачивает компактное представление обратно в обычный MapDoc. */
function expandDoc(raw: Record<string, unknown>): MapDoc {
  const list = raw.entities;
  if (!Array.isArray(list)) throw new Error('В компактной карте нет списка сущностей');
  const entities: MapEntity[] = list.map((row) => {
    if (!Array.isArray(row) || row.length < 15) throw new Error('Строка компактной карты повреждена');
    return {
      id: String(row[0]), name: String(row[1]), kind: row[2] as MapEntity['kind'],
      transform: {
        position: { x: Number(row[3]), y: Number(row[4]), z: Number(row[5]) },
        rotation: { x: Number(row[6]), y: Number(row[7]), z: Number(row[8]) },
        scale: { x: Number(row[9]), y: Number(row[10]), z: Number(row[11]) },
      },
      visible: row[12] !== false, layer: String(row[13] ?? 'default'), data: (row[14] ?? {}) as Record<string, unknown>,
    };
  });
  const meta = (raw.metadata ?? {}) as Partial<MapMetadata>;
  return { format: MAP_FORMAT, version: 1, metadata: { ...meta, name: meta.name ?? 'Карта' }, entities, extra: raw.extra as Record<string, unknown> | undefined };
}

/** Разбирает JSON карты. Бросает понятную ошибку при повреждённых данных. */
export function parseMap(text: string): MapDoc {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Пустой текст карты');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Карта не является корректным JSON');
  }
  if (isObject(raw) && raw.compact !== undefined) {
    if (raw.compact !== 1) throw new Error(`Неподдерживаемая версия компактной карты: ${String(raw.compact)}`);
    return normalizeDoc(expandDoc(raw));
  }
  return normalizeDoc(raw);
}

/** Размер карты в байтах (UTF-8). */
export function mapByteLength(doc: MapDoc, options?: SerializeOptions): number {
  return new TextEncoder().encode(serializeMap(doc, options)).length;
}
