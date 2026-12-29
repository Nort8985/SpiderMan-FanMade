import { useSyncExternalStore } from 'react';

/**
 * Мост к Android-оболочке (APK). В браузере его нет — тогда вся эта часть просто
 * не показывается. Оболочка открывает игру с внутреннего https-адреса и умеет
 * скачивать свежий HTML с сайта, поэтому игру можно обновить, не переставляя APK.
 */

export interface ShellInfo {
  /** 'update' — игра скачана заново, 'bundled' — та, что внутри APK. */
  mode: 'bundled' | 'update';
  bytes: number;
  /** Когда скачано, мс. */
  savedAt: number;
  /** 'update' — карта скачана вместе с игрой, 'bundled' — из APK. */
  mapMode?: 'bundled' | 'update';
  mapBytes?: number;
  mapSavedAt?: number;
  /** Когда последний раз проверяли, мс. */
  checkedAt: number;
  hash: string;
  mapHash?: string;
  shellVersion: string;
  url: string;
}

export type ShellEvent =
  | { kind: 'start' }
  | { kind: 'progress'; value: number; text: string }
  | { kind: 'done'; ok: boolean; changed: boolean; text: string; info: ShellInfo };

interface Bridge {
  info(): string;
  update(): void;
  resetContent(): void;
  reload(): void;
  openExternal(url: string): void;
}

interface ShellWindow {
  SpiderShell?: Bridge;
  __shell?: (json: string) => void;
  __shellBack?: () => boolean;
}

const win = () => window as unknown as ShellWindow;
const bridge = () => win().SpiderShell ?? null;

export interface ShellState {
  info: ShellInfo | null;
  busy: boolean;
  /** 0…1, −1 — размер неизвестен. */
  progress: number;
  text: string;
  /** Итог последней проверки: 'ok' | 'fail' | null. */
  result: 'ok' | 'fail' | null;
}

let state: ShellState = { info: null, busy: false, progress: -1, text: '', result: null };
const subs = new Set<() => void>();
const put = (p: Partial<ShellState>) => {
  state = { ...state, ...p };
  for (const f of subs) f();
};

/** Есть ли оболочка (то есть игра открыта из APK, а не в браузере). */
export const hasShell = () => bridge() !== null;

export const shellState = () => state;

export function useShellState(): ShellState {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
  );
}

function readInfo(): ShellInfo | null {
  try {
    const b = bridge();
    return b ? (JSON.parse(b.info()) as ShellInfo) : null;
  } catch {
    return null;
  }
}

/** Подключает приём событий от оболочки. Вызывается один раз при запуске игры. */
export function initShell() {
  if (!bridge()) return;
  put({ info: readInfo() });
  win().__shell = (json: string) => {
    let e: ShellEvent;
    try {
      e = JSON.parse(json) as ShellEvent;
    } catch {
      return;
    }
    if (e.kind === 'start') put({ busy: true, progress: -1, text: 'Проверяем обновление…', result: null });
    else if (e.kind === 'progress') put({ busy: true, progress: e.value, text: e.text });
    else put({ busy: false, progress: -1, text: e.text, info: e.info ?? readInfo(), result: e.ok ? 'ok' : 'fail' });
  };
}

export function updateGame() {
  const b = bridge();
  if (!b || state.busy) return;
  put({ busy: true, progress: -1, text: 'Связываемся с сайтом игры…', result: null });
  b.update();
}

export function resetGame() {
  bridge()?.resetContent();
}

export function openExternal(url: string) {
  const b = bridge();
  if (b) b.openExternal(url);
  else window.open(url, '_blank', 'noopener');
}

/** Человеческая дата: 25.12, 14:32. */
export function when(ms: number): string {
  if (!ms) return '—';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function megabytes(bytes: number): string {
  return bytes > 0 ? `${(bytes / 1024 / 1024).toFixed(1)} МБ` : '—';
}
