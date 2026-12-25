import { useSyncExternalStore } from 'react';

export type Screen = 'loading' | 'menu' | 'play' | 'pause' | 'map' | 'upgrades' | 'settings' | 'help' | 'down' | 'error';
export interface Toast { id: number; title: string; text?: string; kind: 'info' | 'good' | 'bad' | 'reward' | 'story' }

export interface UiState {
  screen: Screen;
  /** Куда вернуться из настроек, карты и справки. */
  back: Screen;
  load: number;
  loadText: string;
  error: string;
  touch: boolean;
  hasSave: boolean;
  toasts: Toast[];
  dialogue: { who: string; text: string } | null;
  banner: { title: string; sub: string; good: boolean } | null;
  tracker: { title: string; tag: string; text: string; timed: boolean } | null;
  prompt: string | null;
  hint: string | null;
  combo: number;
  boss: string | null;
  /** Растёт при изменении профиля или настроек, чтобы меню перерисовались. */
  rev: number;
}

let state: UiState = {
  screen: 'loading', back: 'menu', load: 0, loadText: '', error: '', touch: false, hasSave: false, toasts: [], dialogue: null, banner: null, tracker: null, prompt: null, hint: null, combo: 0, boss: null, rev: 0,
};
const subs = new Set<() => void>();

export const ui = {
  get: () => state,
  set(p: Partial<UiState>) {
    let same = true;
    for (const k in p) if (state[k as keyof UiState] !== p[k as keyof UiState]) same = false;
    if (same) return;
    state = { ...state, ...p };
    for (const f of subs) f();
  },
  bump() {
    ui.set({ rev: state.rev + 1 });
  },
  open(screen: Screen) {
    ui.set({ back: state.screen === screen ? state.back : state.screen, screen });
  },
};

let toastId = 1;
export function toast(t: Omit<Toast, 'id'>, ms = 3600) {
  const id = toastId++;
  ui.set({ toasts: [...state.toasts.slice(-2), { ...t, id }] });
  window.setTimeout(() => ui.set({ toasts: state.toasts.filter((q) => q.id !== id) }), ms);
}

const sub = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
export function useUi<T>(sel: (s: UiState) => T): T {
  return useSyncExternalStore(sub, () => sel(state));
}
