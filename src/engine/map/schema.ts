import type { TransformData } from './types';

/** Версия формата карты. Меняется только при несовместимых изменениях. */
export const MAP_FORMAT = 'SpiderMap/1' as const;

export type MapKind =
  | 'building' | 'prop' | 'sign' | 'roof' | 'patch' | 'bridge'
  | 'road' | 'block' | 'perch' | 'spawn' | 'enemy' | 'collectible' | 'missionPoint' | 'entity';

/** Общие поля любой сущности карты. */
export interface MapEntityBase {
  /** Устойчивый идентификатор в пределах карты. */
  id: string;
  name: string;
  kind: MapKind;
  transform: TransformData;
  /** Видимость в редакторе и игре. */
  visible: boolean;
  /** Слой для фильтрации в редакторе (например, «здания», «триггеры»). */
  layer: string;
  /** Произвольные параметры компонента: у каждого вида они свои. */
  data: Record<string, unknown>;
}

export interface MapMetadata {
  name: string;
  author?: string;
  /** ISO-дата создания/сохранения. */
  updatedAt?: string;
  description?: string;
  /** Настройки мира: границы, река, парк, ориентир, эстакада. */
  world?: MapWorld;
}

export interface MapWorld {
  /** Размеры сетки улиц: число ячеек по X и Z (для проверки дорог). */
  grid?: { cols: number; rows: number };
  bounds: RectData;
  river: RectData;
  park: RectData;
  landmark: { x: number; z: number; top: number };
  site: { x: number; z: number };
  rail: { x: number; z0: number; z1: number; stations: number[] };
  waterY?: number;
  curb?: number;
}

export interface RectData { x0: number; z0: number; x1: number; z1: number }

export interface MapDoc {
  format: typeof MAP_FORMAT;
  version: 1;
  metadata: MapMetadata;
  entities: MapEntity[];
  /** Свободные данные для будущих систем (погода, время суток и т.п.). */
  extra?: Record<string, unknown>;
}

/** Версия компактной формы (короткие ключи и строки-массивы). */
export const MAP_COMPACT_VERSION = 1 as const;

export interface MapCompact {
  format: typeof MAP_FORMAT;
  version: 1;
  compact: typeof MAP_COMPACT_VERSION;
  metadata: MapMetadata;
  columns: string[];
  entities: unknown[][];
  extra?: Record<string, unknown>;
}

/** Сущность карты: строгий набор полей плюс данные конкретного вида. */
export type MapEntity = MapEntityBase;

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
}
