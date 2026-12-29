import type { MapDoc, MapEntity } from '../../engine/map/schema';
import type { Block, Bridge, DetailBox, District, Patch, Perch, Prop, PropType, Rect, Road, Roof, Sign, Volume } from './CityPlan';

/** Данные плана, восстановленные из документа карты. */
export interface PlanData {
  roadsX: Road[];
  roadsZ: Road[];
  blocks: Block[];
  bridges: Bridge[];
  bounds: Rect;
  river: Rect;
  park: Rect;
  volumes: Volume[];
  boxes: DetailBox[];
  props: Prop[];
  signs: Sign[];
  perches: Perch[];
  roofs: Roof[];
  patches: Patch[];
  landmark: { x: number; z: number; top: number };
  site: { x: number; z: number };
  rail: { x: number; z0: number; z1: number; stations: number[] };
}

const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const bool = (v: unknown, fallback = false): boolean => (typeof v === 'boolean' ? v : fallback);

function rectOf(v: unknown): Rect {
  const r = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { x0: num(r.x0), z0: num(r.z0), x1: num(r.x1), z1: num(r.z1) };
}

/**
 * Восстанавливает план города из документа карты.
 * Обратная операция к exportCityPlan: сущности снова становятся объёмами,
 * реквизитом, крышами и т.д. Числа после сериализации округлены до 1e-4,
 * поэтому позиции могут отличаться от исходной генерации в пределах точности.
 */
export function planFromDoc(doc: MapDoc): PlanData {
  const data: PlanData = {
    roadsX: [], roadsZ: [], blocks: [], bridges: [],
    bounds: { x0: 0, z0: 0, x1: 0, z1: 0 },
    river: { x0: 0, z0: 0, x1: 0, z1: 0 },
    park: { x0: 0, z0: 0, x1: 0, z1: 0 },
    volumes: [], boxes: [], props: [], signs: [], perches: [], roofs: [], patches: [],
    landmark: { x: 0, z: 0, top: 0 },
    site: { x: 0, z: 0 },
    rail: { x: 0, z0: 0, z1: 0, stations: [] },
  };

  const world = doc.metadata.world;
  if (world) {
    data.bounds = rectOf(world.bounds);
    data.river = rectOf(world.river);
    data.park = rectOf(world.park);
    data.landmark = { x: num(world.landmark?.x), z: num(world.landmark?.z), top: num(world.landmark?.top) };
    data.site = { x: num(world.site?.x), z: num(world.site?.z) };
    data.rail = { x: num(world.rail?.x), z0: num(world.rail?.z0), z1: num(world.rail?.z1), stations: Array.isArray(world.rail?.stations) ? world.rail!.stations.map((n) => num(n)) : [] };
  }

  const roadsX: { index: number; road: Road }[] = [];
  const roadsZ: { index: number; road: Road }[] = [];

  for (const e of doc.entities) {
    const d = e.data;
    const p = e.transform.position;
    const s = e.transform.scale;
    switch (e.kind) {
      case 'road': {
        const road: Road = { c: num(d.axis === 'x' ? p.x : p.z), hw: num(d.halfWidth), lanes: num(d.lanes, 1), avenue: bool(d.avenue) };
        const idx = num(d.index, -1);
        if (d.axis === 'x') roadsX.push({ index: idx, road });
        else roadsZ.push({ index: idx, road });
        break;
      }
      case 'block': {
        // Порядок ключей как в CityPlan: x0, x1, z0, z1 — иначе пересериализация меняет байты.
        const r = rectOf(d.rect);
        const rect: Rect = { x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 };
        data.blocks.push({ i: num(d.i), j: num(d.j), rect, district: str(d.district, 'living') as District });
        break;
      }
      case 'building': {
        const size = (d.size ?? {}) as Record<string, unknown>;
        const h = num(size.h, num(s.y));
        // Низ объёма берём из baseY: центр в карте округлён до 4 знаков, и
        // p.y - h/2 дал бы дрейф в 1e-4 при каждом круговороте.
        const y = num(d.baseY, 0);
        data.volumes.push({
          x: p.x, y, z: p.z,
          w: num(size.w, num(s.x)), h, d: num(size.d, num(s.z)),
          style: num(d.style), seed: num(d.seed), lit: num(d.lit, 0.35),
          tint: str(d.tint, '#888888'), glass: str(d.glass, '#6c8290'), metal: num(d.metal, 0.25),
          b: num(d.block),
        });
        break;
      }
      case 'entity': {
        if (e.layer !== 'details') break;
        const h = num(s.y);
        const y = num(d.baseY, p.y - h / 2);
        data.boxes.push({ x: p.x, y, z: p.z, w: num(s.x), h, d: num(s.z), color: str(d.color, '#888888'), solid: bool(d.solid, true) });
        break;
      }
      case 'prop': {
        data.props.push({ t: str(d.type, 'crate') as PropType, x: p.x, y: p.y, z: p.z, ry: num(e.transform.rotation.y), s: num(s.x, 1), c: typeof d.color === 'string' ? d.color : undefined, v: typeof d.variant === 'number' ? d.variant : undefined });
        break;
      }
      case 'sign': {
        data.signs.push({ x: p.x, y: p.y, z: p.z, ry: num(e.transform.rotation.y), w: num(d.w, 1), h: num(d.h, 1), id: num(d.textId), vertical: bool(d.vertical) });
        break;
      }
      case 'roof': {
        data.roofs.push({
          x: p.x, z: p.z, w: num(s.x), d: num(s.z), y: p.y,
          district: str(d.district, 'living') as District, b: num(d.block), open: bool(d.open, true),
          parapetHeight: typeof d.parapetHeight === 'number' ? d.parapetHeight : undefined,
        });
        break;
      }
      case 'patch': {
        data.patches.push({ x: p.x, y: p.y, z: p.z, w: num(s.x), h: num(s.y), d: num(s.z), kind: str(d.kind, 'pave') as Patch['kind'] });
        break;
      }
      case 'bridge': {
        data.bridges.push({ z: p.z, hw: num(d.hw), x0: num(d.x0), x1: num(d.x1), rise: num(d.rise), kind: str(d.kind, 'beam') as Bridge['kind'] });
        break;
      }
      case 'perch': {
        data.perches.push({ x: p.x, y: p.y, z: p.z, nx: num(d.nx), nz: num(d.nz) });
        break;
      }
      case 'spawn': {
        if (d.role === 'landmark') {
          // Ориентир уже есть в world.landmark; сущность нужна только для редактора.
        }
        break;
      }
      default:
        break;
    }
  }

  // Дороги восстанавливаем по индексам, чтобы совпали с сеткой кварталов.
  const order = (list: { index: number; road: Road }[]) => list.sort((a, b) => a.index - b.index || a.road.c - b.road.c).map((x) => x.road);
  data.roadsX = order(roadsX);
  data.roadsZ = order(roadsZ);
  return data;
}

/** Проверяет, что документ содержит минимально необходимое для города. */
export function isCityMap(doc: MapDoc): boolean {
  const has = (kind: MapEntity['kind']) => doc.entities.some((e) => e.kind === kind);
  return has('building') && has('road') && has('block') && !!doc.metadata.world;
}
