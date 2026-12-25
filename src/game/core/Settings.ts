export type QualityName = 'low' | 'medium' | 'high' | 'ultra';

export type Action =
  | 'forward' | 'back' | 'left' | 'right'
  | 'jump' | 'sprint' | 'attack' | 'web' | 'webAlt'
  | 'webLeft' | 'webRight'
  | 'interact' | 'special' | 'dodge'
  | 'map' | 'upgrades' | 'pause';

export const ACTIONS: Action[] = [
  'forward', 'back', 'left', 'right', 'jump', 'sprint', 'attack', 'web', 'webAlt',
  'webLeft', 'webRight', 'interact', 'special', 'dodge', 'map', 'upgrades', 'pause',
];

export const ACTION_LABELS: Record<Action, string> = {
  forward: 'Вперёд',
  back: 'Назад',
  left: 'Влево',
  right: 'Вправо',
  jump: 'Прыжок / двойной прыжок',
  sprint: 'Ускорение, бег по стенам, пике',
  attack: 'Атака / контратака',
  web: 'Нить: раскачивание (удерживать)',
  webAlt: 'Рывок к точке / подтянуться / притянуть врага',
  webLeft: 'Нить левой рукой',
  webRight: 'Нить правой рукой',
  interact: 'Взаимодействие',
  special: 'Выстрел нитью / удержание — вихрь',
  dodge: 'Уклонение, перекат, спрыгнуть со стены',
  map: 'Карта города',
  upgrades: 'Улучшения',
  pause: 'Пауза',
};

export const DEFAULT_KEYS: Record<Action, string> = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  sprint: 'ShiftLeft',
  attack: 'Mouse0',
  web: 'Mouse2',
  webAlt: 'KeyQ',
  webLeft: 'KeyZ',
  webRight: 'KeyX',
  interact: 'KeyE',
  special: 'KeyF',
  dodge: 'KeyC',
  map: 'KeyM',
  upgrades: 'KeyU',
  pause: 'Escape',
};

export interface Settings {
  graphics: {
    quality: 'auto' | QualityName;
    dynamicResolution: boolean;
    bloom: boolean;
    speedFx: boolean;
    cameraShake: boolean;
    showFps: boolean;
  };
  controls: {
    mouseSensitivity: number;
    touchSensitivity: number;
    invertY: boolean;
    autoCamera: boolean;
    /** 0 — чистая физика маятника, 1 — максимальная помощь в полёте. */
    swingAssist: number;
    /** Удержание кнопки нити само перецепляет нити в верхней точке. */
    autoChain: boolean;
    vibration: boolean;
    buttonScale: number;
    keys: Record<Action, string>;
  };
  audio: { master: number; music: number; sfx: number; ambience: number };
  gameplay: { hints: boolean; dayMinutes: number };
}

export function defaultSettings(touch: boolean): Settings {
  return {
    graphics: { quality: 'auto', dynamicResolution: true, bloom: true, speedFx: true, cameraShake: true, showFps: false },
    controls: {
      mouseSensitivity: 1,
      touchSensitivity: 1,
      invertY: false,
      autoCamera: true,
      swingAssist: 0.75,
      autoChain: touch,
      vibration: true,
      buttonScale: 1,
      keys: { ...DEFAULT_KEYS },
    },
    audio: { master: 0.8, music: 0.55, sfx: 0.9, ambience: 0.6 },
    gameplay: { hints: true, dayMinutes: 24 },
  };
}

/** Аккуратно подмешивает сохранённые настройки, чтобы новые поля получали значения по умолчанию. */
export function mergeSettings(base: Settings, saved: unknown): Settings {
  const out = structuredClone(base);
  const mix = (dst: Record<string, unknown>, src: unknown) => {
    if (!src || typeof src !== 'object') return;
    for (const key of Object.keys(dst)) {
      const v = (src as Record<string, unknown>)[key];
      if (v === undefined) continue;
      if (dst[key] && typeof dst[key] === 'object') mix(dst[key] as Record<string, unknown>, v);
      else if (typeof v === typeof dst[key]) dst[key] = v;
    }
  };
  mix(out as unknown as Record<string, unknown>, saved);
  return out;
}

const KEY_NAMES: Record<string, string> = {
  Space: 'Пробел', ShiftLeft: 'Shift', ShiftRight: 'Shift пр.', ControlLeft: 'Ctrl', ControlRight: 'Ctrl пр.',
  AltLeft: 'Alt', AltRight: 'Alt пр.', Escape: 'Esc', Tab: 'Tab', Enter: 'Enter', Backspace: 'Backspace',
  Mouse0: 'ЛКМ', Mouse1: 'СКМ', Mouse2: 'ПКМ', Mouse3: 'Мышь 4', Mouse4: 'Мышь 5',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', CapsLock: 'Caps',
};

export function keyLabel(code: string): string {
  if (!code) return '—';
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  return code;
}
