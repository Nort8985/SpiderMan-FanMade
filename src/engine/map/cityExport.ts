import type { CityPlan as Plan, Rect } from '../../game/world/CityPlan';
import { MAP_FORMAT, type MapDoc, type MapEntity, type MapWorld } from './schema';
import { identityTransform } from './types';

/**
 * Экспорт процедурного города в MapDoc.
 *
 * Каждый объект плана становится сущностью с трансформом и данными компонента.
 * Позиции — центр объекта; у объёмов и деталей центр по Y уже в мировых координатах.
 * Идентификаторы детерминированные: volume-0, box-12, prop-3 и т.д., поэтому
 * повторный экспорт одного и того же города даёт побайтно одинаковый JSON.
 */
export function exportCityPlan(plan: Plan, name = 'Меридиан'): MapDoc {
  const entities: MapEntity[] = [];
  let n = 0;

  const push = (id: string, kind: MapEntity['kind'], name: string, layer: string, pos: { x: number; y: number; z: number }, rot: { x: number; y: number; z: number }, scale: { x: number; y: number; z: number }, data: Record<string, unknown>) => {
    entities.push({
      id: `${id}-${n++}`,
      name,
      kind,
      transform: { position: { ...pos }, rotation: { ...rot }, scale: { ...scale } },
      visible: true,
      layer,
      data,
    });
  };

  const rectData = (r: Rect) => ({ x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1 });
  const world: MapWorld = {
    grid: { cols: plan.roadsX.length - 1, rows: plan.roadsZ.length - 1 },
    bounds: rectData(plan.bounds),
    river: rectData(plan.river),
    park: rectData(plan.park),
    landmark: { ...plan.landmark },
    site: { ...plan.site },
    rail: { ...plan.rail, stations: [...plan.rail.stations] },
  };

  // Дороги: полосы движения как отдельные сущности (для редактора и трафика).
  for (const r of plan.roadsX) {
    push('road-x', 'road', `Проспект X ${r.c.toFixed(0)}`, 'roads', { x: r.c, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: r.hw * 2, y: 1, z: plan.bounds.z1 - plan.bounds.z0 }, { axis: 'x', index: plan.roadsX.indexOf(r), halfWidth: r.hw, lanes: r.lanes, avenue: r.avenue });
  }
  for (const r of plan.roadsZ) {
    push('road-z', 'road', `Улица Z ${r.c.toFixed(0)}`, 'roads', { x: 0, y: 0, z: r.c }, { x: 0, y: 0, z: 0 }, { x: plan.bounds.x1 - plan.bounds.x0, y: 1, z: r.hw * 2 }, { axis: 'z', index: plan.roadsZ.indexOf(r), halfWidth: r.hw, lanes: r.lanes, avenue: r.avenue });
  }

  // Кварталы.
  for (const b of plan.blocks) {
    push('block', 'block', `Квартал ${b.i}:${b.j}`, 'blocks', { x: (b.rect.x0 + b.rect.x1) / 2, y: 0, z: (b.rect.z0 + b.rect.z1) / 2 }, { x: 0, y: 0, z: 0 }, { x: b.rect.x1 - b.rect.x0, y: 1, z: b.rect.z1 - b.rect.z0 }, { i: b.i, j: b.j, district: b.district, rect: b.rect });
  }

  // Объёмы зданий: трансформ в центре объёма. Высоту и низ округляем до 4 знаков
  // до вычисления центра, чтобы повторный экспорт после загрузки давал те же байты.
  const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
  for (const v of plan.volumes) {
    const vh = r4(v.h), vy = r4(v.y);
    push('building', 'building', `Здание ${v.b}`, 'buildings', { x: v.x, y: vy + vh / 2, z: v.z }, { x: 0, y: 0, z: 0 }, { x: v.w, y: vh, z: v.d }, {
      style: v.style, seed: v.seed, lit: v.lit, tint: v.tint, glass: v.glass, metal: v.metal, block: v.b,
      size: { w: r4(v.w), h: vh, d: r4(v.d) }, baseY: vy,
    });
  }

  // Детали (парапеты, балконы, карнизы): центр уже в мировых координатах.
  for (const d of plan.boxes) {
    const dh = r4(d.h), dy = r4(d.y);
    push('detail', 'entity', 'Деталь', 'details', { x: d.x, y: dy + dh / 2, z: d.z }, { x: 0, y: 0, z: 0 }, { x: d.w, y: dh, z: d.d }, { color: d.color, solid: d.solid, size: { w: r4(d.w), h: dh, d: r4(d.d) }, baseY: dy });
  }

  // Реквизит: позиция — точка опоры, поворот вокруг Y.
  for (const p of plan.props) {
    push('prop', 'prop', `Реквизит ${p.t}`, 'props', { x: p.x, y: p.y, z: p.z }, { x: 0, y: p.ry, z: 0 }, { x: p.s, y: p.s, z: p.s }, { type: p.t, color: p.c, variant: p.v });
  }

  // Вывески.
  for (const s of plan.signs) {
    push('sign', 'sign', `Вывеска ${s.id}`, 'signs', { x: s.x, y: s.y, z: s.z }, { x: 0, y: s.ry, z: 0 }, { x: 1, y: 1, z: 1 }, { textId: s.id, w: s.w, h: s.h, vertical: s.vertical });
  }

  // Крыши: позиция — центр крыши на её высоте.
  for (const r of plan.roofs) {
    push('roof', 'roof', `Крыша ${r.b}`, 'roofs', { x: r.x, y: r.y, z: r.z }, { x: 0, y: 0, z: 0 }, { x: r.w, y: 1, z: r.d }, { district: r.district, block: r.b, open: r.open, parapetHeight: r.parapetHeight ?? null, size: { w: r.w, d: r.d } });
  }

  // Заплатки земли (мостовые, газоны, площади).
  for (const p of plan.patches) {
    push('patch', 'patch', `Покрытие ${p.kind}`, 'ground', { x: p.x, y: p.y, z: p.z }, { x: 0, y: 0, z: 0 }, { x: p.w, y: p.h, z: p.d }, { kind: p.kind, size: { w: p.w, h: p.h, d: p.d } });
  }

  // Мосты.
  for (const b of plan.bridges) {
    push('bridge', 'bridge', `Мост ${b.kind}`, 'bridges', { x: (b.x0 + b.x1) / 2, y: b.rise, z: b.z }, { x: 0, y: 0, z: 0 }, { x: b.x1 - b.x0, y: b.rise, z: b.hw * 2 }, { kind: b.kind, x0: b.x0, x1: b.x1, hw: b.hw, rise: b.rise });
  }

  // Точки, за которые можно зацепиться паутиной.
  for (const p of plan.perches) {
    push('perch', 'perch', 'Точка рывка', 'perches', { x: p.x, y: p.y, z: p.z }, { x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }, { nx: p.nx, nz: p.nz });
  }

  // Точки старта: крыша спавна, ориентир, стройплощадка.
  entities.push({
    id: `spawn-${n++}`, name: 'Старт на крыше', kind: 'spawn', transform: { ...identityTransform(), position: { x: plan.landmark.x, y: plan.landmark.top, z: plan.landmark.z } }, visible: true, layer: 'spawns',
    data: { role: 'landmark' },
  });

  return {
    format: MAP_FORMAT,
    version: 1,
    metadata: { name, description: 'Процедурный город Меридиан', world },
    entities,
  };
}
