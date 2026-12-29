import type { MapDoc } from '../../engine/map/schema';
import { parseMap, serializeMap } from '../../engine/map/serialize';
import { validateMap } from '../../engine/map/validate';
import { exportCityPlan } from '../../engine/map/cityExport';
import type { Settings } from '../core/Settings';

export type MapSource = 'auto' | 'procedural' | 'file';

/** Черновик карты из редактора (`map.html`) лежит в IndexedDB под этим именем. */
export const MAP_DRAFT_DB = 'spider-map-editor';
export const MAP_DRAFT_KEY = 'draft';

export interface LoadedMap {
  /** Документ карты; null — использовать процедурную генерацию. */
  doc: MapDoc | null;
  /** Откуда взята карта. */
  origin: 'file' | 'procedural' | 'draft';
  name: string;
  /** Причина отката на генерацию, если файл не подошёл. */
  fallback?: string;
}

/** Где лежит опубликованная карта (относительно base="./" — работает на Pages и в APK). */
export const MAP_FILE = 'meridian.map.json';

/**
 * Читает карту из файла. Путь относительный: сайт, подпапка GitHub Pages и file://
 * работают одинаково. При ошибке возвращает причину, чтобы игра могла откатиться.
 */
export async function fetchMapDoc(path = MAP_FILE, timeoutMs = 8000): Promise<{ doc: MapDoc | null; error?: string }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(path, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return { doc: null, error: `HTTP ${res.status}` };
    const text = await res.text();
    const doc = parseMap(text);
    const check = validateMap(doc);
    if (!check.ok) return { doc: null, error: check.issues[0]?.message ?? 'карта не прошла проверку' };
    if (!isCity(doc)) return { doc: null, error: 'в карте нет города' };
    return { doc };
  } catch (error) {
    return { doc: null, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Минимальная проверка, что документ — город, а не пустая карта редактора. */
export function isCity(doc: MapDoc): boolean {
  return doc.entities.some((e) => e.kind === 'building') && doc.entities.some((e) => e.kind === 'road') && !!doc.metadata.world;
}

/** Читает черновик, сохранённый редактором карт (`map.html`). */
export async function readMapDraft(): Promise<{ doc: MapDoc | null; error?: string }> {
  try {
    const db = await new Promise<IDBDatabase | null>((resolve) => {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const rq = indexedDB.open(MAP_DRAFT_DB, 1);
      rq.onupgradeneeded = () => { if (!rq.result.objectStoreNames.contains('kv')) rq.result.createObjectStore('kv'); };
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => resolve(null);
      rq.onblocked = () => resolve(null);
    });
    if (!db) return { doc: null, error: 'черновик недоступен (IndexedDB не открылась)' };
    const value = await new Promise<unknown>((resolve) => {
      try {
        const rq = db.transaction('kv', 'readonly').objectStore('kv').get(MAP_DRAFT_KEY);
        rq.onsuccess = () => resolve(rq.result ?? null);
        rq.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
    const text = value && typeof value === 'object' && typeof (value as { text?: unknown }).text === 'string' ? (value as { text: string }).text : null;
    if (!text) return { doc: null, error: 'черновик пуст' };
    const doc = parseMap(text);
    const check = validateMap(doc);
    if (!check.ok) return { doc: null, error: check.issues[0]?.message ?? 'черновик не прошёл проверку' };
    if (!isCity(doc)) return { doc: null, error: 'в черновике нет города' };
    return { doc };
  } catch (error) {
    return { doc: null, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Выбирает карту для игры:
 *  - `auto` и `file` — пробуют файл и откатываются на генерацию, если его нет или он битый;
 *  - `procedural` — всегда генерирует город заново;
 *  - явный параметр `?map=...` (для тестов и будущего выбора карт) имеет приоритет.
 */
export async function loadGameMap(settings: Settings, _touch: boolean, query?: URLSearchParams): Promise<LoadedMap> {
  const q = query ?? (typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams());
  const asked = q.get('map');
  const procedural: LoadedMap = { doc: null, origin: 'procedural', name: 'Процедурный город' };
  if (asked === 'procedural' || asked === 'off' || asked === '0') return procedural;
  // ?map=draft — карта, которую сейчас правили в редакторе (черновик в IndexedDB).
  // Если черновика нет (например, его удалили), ?map=draft&fallback=file открывает карту из файла.
  const fallbackFile = q.get('fallback') === 'file';
  if (asked === 'draft') {
    const draft = await readMapDraft();
    if (draft.doc) return { doc: draft.doc, origin: 'draft', name: draft.doc.metadata.name + ' (черновик)' };
    if (fallbackFile) {
      const fromFile = await fetchMapDoc(MAP_FILE);
      if (fromFile.doc) return { doc: fromFile.doc, origin: 'file', name: fromFile.doc.metadata.name, fallback: `черновик недоступен: ${draft.error ?? 'черновик пуст'}` };
    }
    throw new Error(`Не удалось загрузить черновик карты: ${draft.error ?? 'черновик пуст'}`);
  }
  const source: MapSource = asked === 'file' ? 'file' : (settings.gameplay.mapSource ?? 'auto');
  if (source === 'procedural') return procedural;

  const path = asked && asked !== 'file' && asked !== 'auto' ? asked : MAP_FILE;
  const loaded = await fetchMapDoc(path);
  if (loaded.doc) return { doc: loaded.doc, origin: 'file', name: loaded.doc.metadata.name };
  if (asked === 'file') {
    // Явно просили файл — молча подменять карту нельзя.
    throw new Error(`Не удалось загрузить карту «${path}»: ${loaded.error ?? 'файл не найден'}`);
  }
  // Файл не найден или повреждён — в режиме «авто» тихо возвращаемся к генерации,
  // но сохраняем причину, чтобы показать её в меню/логе.
  return { doc: null, origin: 'procedural', name: 'Процедурный город', fallback: loaded.error ?? 'файл не найден' };
}

/** Экспортирует текущий город в файл (для кнопки «Сохранить карту» и тестов). */
export function mapFromCity(city: unknown, name?: string): string {
  return serializeMap(exportCityPlan(city as never, name), { compact: true });
}
