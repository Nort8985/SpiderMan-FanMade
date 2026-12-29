import type { MapEntity, MapKind } from '../../engine/map';

/** Визуальное представление сущности на сцене редактора (не зависит от Three.js). */
export interface Visual {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  color: string;
}

/** Прямоугольник для рамки выделения и гизмо. */
export interface Box {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
}

export const KIND_LABEL: Record<MapKind, string> = {
  building: 'Здание', prop: 'Реквизит', sign: 'Вывеска', roof: 'Крыша', patch: 'Покрытие', bridge: 'Мост',
  road: 'Дорога', block: 'Квартал', perch: 'Точка рывка', spawn: 'Старт', enemy: 'Враг', collectible: 'Тайник',
  missionPoint: 'Точка задания', entity: 'Объект',
};

/** Порядок видов в интерфейсе: от крупного к мелкому. */
export const KIND_ORDER: MapKind[] = [
  'building', 'road', 'block', 'bridge', 'roof', 'patch', 'prop', 'sign', 'entity',
  'perch', 'spawn', 'enemy', 'collectible', 'missionPoint',
];

/** Виды, которые рисуются отдельными «самоцветами»-маркерами. */
export const MARKER_KINDS: ReadonlySet<MapKind> = new Set<MapKind>(['perch', 'spawn', 'enemy', 'collectible', 'missionPoint']);

/** Цвет точки вида в иерархии. */
export const KIND_DOT: Record<MapKind, string> = {
  building: '#e0b25a', prop: '#7fc6a4', sign: '#ff9e6a', roof: '#c58b6b', patch: '#7f9bb8', bridge: '#9aa8c2',
  road: '#8f9bb0', block: '#6f86b0', perch: '#4ad2ff', spawn: '#4cd964', enemy: '#ff5a4f', collectible: '#ffcf4a',
  missionPoint: '#b48cff', entity: '#b0a898',
};

/** Слои, скрытые по умолчанию: их слишком много и они заслоняют город. */
export const DEFAULT_HIDDEN: MapKind[] = ['block', 'perch'];

const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string): string => (typeof v === 'string' && v ? v : fallback);

const PATCH_COLOR: Record<string, string> = {
  pave: '#4b5261', plaza: '#6b5f78', grass: '#3d6b45', path: '#8a7a5e', dirt: '#6b5a44',
};
const ROOF_COLOR: Record<string, string> = {
  core: '#6d7a8a', office: '#697483', living: '#8a7865', old: '#7a5a48', port: '#756a58',
  park: '#66775a', plaza: '#8a8272', site: '#7b7b7b', river: '#607080',
};
const SIGN_COLORS = ['#ffd27a', '#ff9e6a', '#8fd3ff', '#c6a4ff', '#9be8a8'];

/** Высокий реквизит: рисуем столбиком, низкий — компактным ящиком. */
const TALL_PROPS = new Set(['lamp', 'tree', 'mast', 'billboard', 'signal', 'busStop', 'container', 'tank']);
const PROP_COLOR: Record<string, string> = {
  tree: '#3c7a4c', lamp: '#d8d2a8', signal: '#c86a5a', mast: '#b8c0cc', billboard: '#b06a9a', busStop: '#6a9ac8',
  tank: '#8a7a6a', container: '#8a5a4a', car: '#9a5a5a', ac: '#9aa4ae', solar: '#4a6a9a', hatch: '#6a6a72',
  vent: '#7a7e86', dish: '#c8c8c8', crate: '#a0805a', dumpster: '#4a7a5a', kiosk: '#b08a5a', bench: '#8a7a6a',
  planter: '#6a8a5a', umbrella: '#c85a5a', hydrant: '#c84a4a', bin: '#5a6a7a', bollard: '#8a8a92', awning: '#b07a5a',
};

/** Размеры и смещение визуального ящика реквизита относительно точки опоры. */
export function propBox(e: MapEntity): { w: number; h: number; color: string } {
  const k = Math.max(0.05, Math.abs(e.transform.scale.x) || 1);
  const type = str(e.data.type, 'crate');
  const tall = TALL_PROPS.has(type);
  const color = typeof e.data.color === 'string' && e.data.color ? e.data.color : (PROP_COLOR[type] ?? '#8a8f99');
  return tall ? { w: 1.8 * k, h: 4.2 * k, color } : { w: 1.6 * k, h: 1.6 * k, color };
}

/** Как выглядит сущность в 3D-вьюпорте редактора. */
export function visualOf(e: MapEntity): Visual {
  const t = e.transform, p = t.position, r = t.rotation, s = t.scale, d = e.data;
  switch (e.kind) {
    case 'building':
      return { position: [p.x, p.y, p.z], rotation: [r.x, r.y, r.z], scale: [s.x, s.y, s.z], color: str(d.tint, '#b5a690') };
    case 'entity':
      return { position: [p.x, p.y, p.z], rotation: [r.x, r.y, r.z], scale: [s.x, s.y, s.z], color: str(d.color, '#94908a') };
    case 'road':
      return { position: [p.x, 0.04, p.z], rotation: [0, r.y, 0], scale: [s.x, 0.08, s.z], color: d.avenue ? '#2c3545' : '#333d4d' };
    case 'block':
      return { position: [p.x, 0.015, p.z], rotation: [0, r.y, 0], scale: [s.x, 0.03, s.z], color: '#2a3a55' };
    case 'bridge':
      return { position: [p.x, p.y, p.z], rotation: [r.x, r.y, r.z], scale: [s.x, s.y, s.z], color: '#5a6472' };
    case 'roof':
      return { position: [p.x, p.y + 0.09, p.z], rotation: [0, r.y, 0], scale: [s.x, 0.18, s.z], color: ROOF_COLOR[str(d.district, 'living')] ?? '#7a7062' };
    case 'patch': {
      const h = Math.max(0.02, s.y);
      return { position: [p.x, p.y - h / 2, p.z], rotation: [0, r.y, 0], scale: [s.x, h, s.z], color: PATCH_COLOR[str(d.kind, 'pave')] ?? '#4b5261' };
    }
    case 'sign': {
      const w = Math.max(0.1, num(d.w, 1)), h = Math.max(0.1, num(d.h, 1));
      const id = Math.abs(Math.trunc(num(d.textId, 0)));
      return { position: [p.x, p.y, p.z], rotation: [0, r.y, 0], scale: [w, h, 0.22], color: SIGN_COLORS[id % SIGN_COLORS.length] };
    }
    case 'prop': {
      const b = propBox(e);
      return { position: [p.x, p.y + b.h / 2, p.z], rotation: [0, r.y, 0], scale: [b.w, b.h, b.w], color: b.color };
    }
    case 'perch':
      return { position: [p.x, p.y, p.z], rotation: [0, 0, 0], scale: [2.6 * s.x, 2.6 * s.y, 2.6 * s.z], color: '#4ad2ff' };
    case 'spawn':
      return { position: [p.x, p.y, p.z], rotation: [0, 0, 0], scale: [4.5 * s.x, 4.5 * s.y, 4.5 * s.z], color: '#4cd964' };
    case 'enemy':
      return { position: [p.x, p.y, p.z], rotation: [0, 0, 0], scale: [3.6 * s.x, 3.6 * s.y, 3.6 * s.z], color: '#ff5a4f' };
    case 'collectible':
      return { position: [p.x, p.y, p.z], rotation: [0, 0, 0], scale: [3.6 * s.x, 3.6 * s.y, 3.6 * s.z], color: '#ffcf4a' };
    case 'missionPoint':
      return { position: [p.x, p.y, p.z], rotation: [0, 0, 0], scale: [4.0 * s.x, 4.0 * s.y, 4.0 * s.z], color: '#b48cff' };
    default:
      return { position: [p.x, p.y, p.z], rotation: [r.x, r.y, r.z], scale: [s.x, s.y, s.z], color: '#9aa2ab' };
  }
}

/** Габарит рамки выделения для сущности. */
export function outlineOf(v: Visual): Box {
  return { position: [...v.position], rotation: [...v.rotation], scale: [...v.scale] };
}

/**
 * Синхронизирует производные поля data с трансформом после правок в редакторе.
 * Игра читает часть размеров из data (размер здания, половина ширины дороги, мост),
 * поэтому без этого изменения в редакторе не доехали бы до игры.
 */
export function syncDerivedData(e: MapEntity): void {
  const t = e.transform, d = e.data;
  // Округление до 4 знаков — та же точность, что у serializeMap: файл не пухнет
  // и круговорот «сохранить → открыть» не даёт дрейфа.
  const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
  switch (e.kind) {
    case 'building':
      d.size = { w: r4(t.scale.x), h: r4(t.scale.y), d: r4(t.scale.z) };
      d.baseY = r4(t.position.y - t.scale.y / 2);
      break;
    case 'entity':
      if (e.layer === 'details' || d.size !== undefined) {
        d.size = { w: r4(t.scale.x), h: r4(t.scale.y), d: r4(t.scale.z) };
        d.baseY = r4(t.position.y - t.scale.y / 2);
      }
      break;
    case 'road':
      d.halfWidth = r4((d.axis === 'z' ? t.scale.z : t.scale.x) / 2);
      break;
    case 'sign':
      d.w = r4(t.scale.x);
      d.h = r4(t.scale.y);
      break;
    case 'bridge':
      d.x0 = r4(t.position.x - t.scale.x / 2);
      d.x1 = r4(t.position.x + t.scale.x / 2);
      d.hw = r4(t.scale.z / 2);
      d.rise = r4(t.position.y);
      break;
    default:
      break;
  }
}
