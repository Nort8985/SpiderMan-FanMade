import type { MapDoc, MapEntity, MapKind, RectData } from '../../engine/map';

export type IssueLevel = 'error' | 'warning';

export interface MapIssue {
  /** Уровень: ошибка (карта сломается в игре) или предупреждение. */
  level: IssueLevel;
  /** Код правила: duplicate-id, outside-world, bad-number, empty-name, negative-scale, zero-size, no-world. */
  code: string;
  /** Сущность, к которой относится замечание (если есть). */
  id?: string;
  /** Человекочитаемое описание. */
  message: string;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Виды, которые обязаны лежать внутри границ города (мир — прямоугольник bounds). */
const IN_WORLD: ReadonlySet<MapKind> = new Set<MapKind>([
  'building', 'road', 'block', 'bridge', 'roof', 'patch', 'prop', 'sign', 'entity', 'spawn',
]);

/** Виды без «размера»: у них трансформ — просто точка. */
const POINT_KINDS: ReadonlySet<MapKind> = new Set<MapKind>(['perch', 'spawn', 'enemy', 'collectible', 'missionPoint', 'road', 'block']);

/** Виды с обязательным ненулевым размером. */
const SIZED_KINDS: ReadonlySet<MapKind> = new Set<MapKind>(['building', 'roof', 'patch', 'entity', 'bridge']);

/** Допуск выхода за границы мира, м: мосты и крупные объекты у края карты не считаются ошибкой. */
const BOUNDS_MARGIN = 2;

function checkEntity(e: MapEntity, duplicate: boolean, bounds: RectData | undefined, issues: MapIssue[]): void {
  if (duplicate) {
    issues.push({ level: 'error', code: 'duplicate-id', id: e.id, message: `Повторяющийся id «${e.id}»` });
  }
  if (!e.name || !e.name.trim()) {
    issues.push({ level: 'warning', code: 'empty-name', id: e.id, message: `Пустое имя у «${e.id}»` });
  }
  const t = e.transform;
  const nums = [t.position.x, t.position.y, t.position.z, t.rotation.x, t.rotation.y, t.rotation.z, t.scale.x, t.scale.y, t.scale.z];
  if (!nums.every(isNum)) {
    issues.push({ level: 'error', code: 'bad-number', id: e.id, message: `Некорректные числа в трансформе «${e.name}»` });
    return;
  }
  if (t.scale.x < 0 || t.scale.y < 0 || t.scale.z < 0) {
    issues.push({ level: 'warning', code: 'negative-scale', id: e.id, message: `Отрицательный масштаб у «${e.name}»` });
  }
  if (SIZED_KINDS.has(e.kind) && (t.scale.x <= 0 || t.scale.y <= 0 || t.scale.z <= 0)) {
    issues.push({ level: 'warning', code: 'zero-size', id: e.id, message: `Нулевой размер у «${e.name}» — объект не будет виден` });
  }
  if (bounds && IN_WORLD.has(e.kind) && !POINT_KINDS.has(e.kind)) {
    const halfX = Math.abs(t.scale.x) / 2, halfZ = Math.abs(t.scale.z) / 2;
    const minX = Math.min(bounds.x0, bounds.x1) - BOUNDS_MARGIN, maxX = Math.max(bounds.x0, bounds.x1) + BOUNDS_MARGIN;
    const minZ = Math.min(bounds.z0, bounds.z1) - BOUNDS_MARGIN, maxZ = Math.max(bounds.z0, bounds.z1) + BOUNDS_MARGIN;
    if (t.position.x + halfX < minX || t.position.x - halfX > maxX || t.position.z + halfZ < minZ || t.position.z - halfZ > maxZ) {
      issues.push({ level: 'warning', code: 'outside-world', id: e.id, message: `«${e.name}» (${e.id}) за пределами города` });
    }
  }
}

/**
 * Проверяет карту как редактор: дубли id, объекты вне границ мира, некорректные числа,
 * пустые имена, отрицательный масштаб и нулевые размеры.
 * Не зависит от DOM и Three.js — покрывается самопроверкой.
 */
export function lintMap(doc: MapDoc): MapIssue[] {
  const issues: MapIssue[] = [];
  const world = doc.metadata.world;
  if (!world) {
    issues.push({ level: 'warning', code: 'no-world', message: 'В карте нет настроек мира (metadata.world): игра не примет её как город' });
  }
  const counts = new Map<string, number>();
  for (const e of doc.entities) counts.set(e.id, (counts.get(e.id) ?? 0) + 1);
  const bounds = world?.bounds;
  for (const e of doc.entities) checkEntity(e, (counts.get(e.id) ?? 0) > 1, bounds, issues);
  return issues;
}

/** Сводка по проблемам: сколько ошибок и предупреждений. */
export function issueCounts(issues: MapIssue[]): { errors: number; warnings: number } {
  let errors = 0, warnings = 0;
  for (const i of issues) if (i.level === 'error') errors++; else warnings++;
  return { errors, warnings };
}

/** Индекс проблем по id сущности — для подсветки в иерархии и инспекторе. */
export function issuesById(issues: MapIssue[]): Map<string, MapIssue[]> {
  const out = new Map<string, MapIssue[]>();
  for (const i of issues) {
    if (!i.id) continue;
    const list = out.get(i.id);
    if (list) list.push(i); else out.set(i.id, [i]);
  }
  return out;
}

/** Проверяет одну сущность (быстро, при правке в инспекторе). */
export function lintEntity(doc: MapDoc, e: MapEntity): MapIssue[] {
  const issues: MapIssue[] = [];
  let dup = false;
  for (const x of doc.entities) if (x.id === e.id && x !== e) { dup = true; break; }
  checkEntity(e, dup, doc.metadata.world?.bounds, issues);
  return issues;
}
