import type { MapDoc, MapEntity } from './schema';
import type { Prefab } from './prefab';
import { cloneEntity } from './model';

function house(x: number, y: number, z: number, w: number, h: number, d: number, name: string, tint: string, glass: string, block = 0): MapEntity {
  return {
    id: 'building-1', name, kind: 'building',
    transform: { position: { x, y: y + h / 2, z }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: w, y: h, z: d } },
    visible: true, layer: 'buildings',
    data: { style: 2, seed: 0.42, lit: 0.55, tint, glass, metal: 0.25, block, size: { w, h, d }, baseY: y },
  };
}
function roof(x: number, y: number, z: number, w: number, d: number, name: string, district = 'living'): MapEntity {
  return {
    id: 'roof-1', name, kind: 'roof',
    transform: { position: { x, y: y + 0.09, z }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: w, y: 1, z: d } },
    visible: true, layer: 'roofs',
    data: { district, block: 0, open: true, parapetHeight: 0.8, size: { w, d } },
  };
}
function sign(x: number, y: number, z: number, w: number, h: number, textId: number, vertical = false): MapEntity {
  return {
    id: 'sign-1', name: `Вывеска ${textId}`, kind: 'sign',
    transform: { position: { x, y, z }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: w, y: h, z: 0.22 } },
    visible: true, layer: 'signs', data: { textId, w, h, vertical },
  };
}
function prop(type: string, x: number, y: number, z: number, name: string, scale = 1): MapEntity {
  return {
    id: `prop-${type}`, name, kind: 'prop',
    transform: { position: { x, y, z }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: scale, y: scale, z: scale } },
    visible: true, layer: 'props', data: { type },
  };
}
function marker(kind: 'spawn' | 'enemy' | 'collectible' | 'missionPoint' | 'perch', x: number, y: number, z: number, name: string, data: Record<string, unknown>): MapEntity {
  return {
    id: `${kind}-1`, name, kind,
    transform: { position: { x, y, z }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } },
    visible: true, layer: kind === 'perch' ? 'perches' : kind === 'spawn' ? 'spawns' : 'markers', data,
  };
}
function patch(kind: string, x: number, y: number, z: number, w: number, h: number, d: number, name: string, n = 1): MapEntity {
  return {
    id: `patch-${n}`, name, kind: 'patch',
    transform: { position: { x, y: y + h / 2, z }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: w, y: h, z: d } },
    visible: true, layer: 'ground', data: { kind, size: { w, h, d } },
  };
}

/**
 * Готовые префабы для панели «Префабы» в редакторе карт.
 * Начало каждого — низ по центру: удобно ставить на крышу или землю.
 */
export function builtinPrefabs(): Prefab[] {
  return [
    {
      id: 'house-sign',
      name: 'Дом с крышей и вывеской',
      description: 'Здание 16×24×14, крыша с парапетом и вывеска на фасаде',
      entities: [
        house(0, 0, 0, 16, 24, 14, 'Дом', '#b99c78', '#58666c'),
        roof(0, 24, 0, 16, 14, 'Крыша дома'),
        sign(0, 8, 7.2, 3.2, 0.9, 1),
      ],
    },
    {
      id: 'tower',
      name: 'Небоскрёб',
      description: 'Высокое здание 20×90×20 с крышей',
      entities: [
        house(0, 0, 0, 20, 90, 20, 'Небоскрёб', '#6c8290', '#9fb4c8'),
        roof(0, 90, 0, 20, 20, 'Крыша небоскрёба', 'office'),
      ],
    },
    {
      id: 'street-lamp',
      name: 'Фонарь с урной',
      description: 'Уличный фонарь и урна рядом (на землю или тротуар)',
      entities: [prop('lamp', 0, 0, 0, 'Фонарь'), prop('bin', 1.2, 0, 0, 'Урна')],
    },
    {
      id: 'bench-tree',
      name: 'Скамья и дерево',
      description: 'Скамья и дерево рядом — для парка или двора',
      entities: [prop('bench', 0, 0, 0, 'Скамья'), prop('tree', 2.4, 0, 0.4, 'Дерево')],
    },
    {
      id: 'spawn-point',
      name: 'Точка старта',
      description: 'Точка появления героя (spawn)',
      entities: [marker('spawn', 0, 0, 0, 'Точка старта', { role: 'start' })],
    },
    {
      id: 'enemy-post',
      name: 'Пост врага',
      description: 'Точка врага-хулигана (enemy)',
      entities: [marker('enemy', 0, 0, 0, 'Точка врага', { type: 'thug' })],
    },
    {
      id: 'collectible',
      name: 'Паучий тайник',
      description: 'Тайник с наградой (collectible)',
      entities: [marker('collectible', 0, 0, 0, 'Паучий тайник', { reward: 18 })],
    },
    {
      id: 'mission-point',
      name: 'Точка задания',
      description: 'Точка задания (missionPoint)',
      entities: [marker('missionPoint', 0, 0, 0, 'Точка задания', { mission: 's1', stage: 0 })],
    },
    {
      id: 'perch',
      name: 'Точка рывка',
      description: 'Точка, за которую цепляется паутина (perch)',
      entities: [marker('perch', 0, 0, 0, 'Точка рывка', { nx: 0, nz: 0 })],
    },
    {
      id: 'park-patch',
      name: 'Газон с дорожкой',
      description: 'Газон 20×14 и дорожка через него',
      entities: [
        patch('grass', 0, 0, 0, 20, 0.12, 14, 'Газон'),
        patch('path', 0, 0.06, 0, 20, 0.08, 2.4, 'Дорожка', 2),
      ],
    },
    {
      id: 'plaza-patch',
      name: 'Площадь',
      description: 'Мощёная площадка 30×30',
      entities: [patch('plaza', 0, 0, 0, 30, 0.18, 30, 'Площадь')],
    },
    {
      id: 'cafe',
      name: 'Кафе у дома',
      description: 'Небольшой дом, крыша, вывеска и два столика с зонтами',
      entities: [
        house(0, 0, 0, 12, 10, 10, 'Кафе', '#c8b08c', '#6c8290'),
        roof(0, 10, 0, 12, 10, 'Крыша кафе'),
        sign(0, 5, 5.2, 2.6, 0.8, 4),
        prop('umbrella', -3, 0, 7, 'Зонт'),
        prop('bench', 0, 0, 7, 'Скамья'),
      ],
    },
  ];
}

/** Находит префаб по id среди встроенных (и, если передан список, среди пользовательских). */
export function findPrefab(id: string, extra: Prefab[] = []): Prefab | null {
  const all = [...builtinPrefabs(), ...extra];
  return all.find((p) => p.id === id) ?? null;
}

/** Копии сущностей префаба — вставка не делит объекты с шаблоном. */
export function clonePrefabEntities(p: Prefab): MapEntity[] {
  return p.entities.map((e) => cloneEntity(e));
}

export type { MapDoc };
