export type QualityName = 'low' | 'medium' | 'high' | 'ultra';

/** Сложность: множители здоровья и урона врагов, а также здоровья и лечения героя. */
export type Difficulty = 'easy' | 'normal' | 'hard';

export interface DifficultySpec {
  name: string;
  enemyHp: number;
  enemyDmg: number;
  hp: number;
  regen: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultySpec> = {
  easy: { name: 'Лёгкая', enemyHp: 0.8, enemyDmg: 0.55, hp: 1.25, regen: 1.6 },
  normal: { name: 'Обычная', enemyHp: 1, enemyDmg: 1, hp: 1, regen: 1 },
  hard: { name: 'Сложная', enemyHp: 1.25, enemyDmg: 1.55, hp: 0.9, regen: 0.65 },
};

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
  web: 'Паутина: раскачивание (удерживать)',
  webAlt: 'Рывок к точке / подтянуться / притянуть врага',
  webLeft: 'Паутина левой рукой',
  webRight: 'Паутина правой рукой',
  interact: 'Взаимодействие',
  special: 'Выстрел паутиной / удержание — вихрь',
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
    /** Ширина кадра в физических пикселях; 0 — размер окна без ограничения. */
    resolutionWidth: number;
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
    /** Геймпад: стики и кнопки по стандартной раскладке. */
    gamepad: boolean;
    gamepadSensitivity: number;
    vibration: boolean;
    buttonScale: number;
    keys: Record<Action, string>;
  };
  audio: { master: number; music: number; sfx: number; ambience: number };
  gameplay: { hints: boolean; dayMinutes: number; difficulty: Difficulty; mapSource: 'auto' | 'procedural' | 'file'; mapId: string };
}

export function defaultSettings(touch: boolean): Settings {
  return {
    graphics: { quality: 'auto', resolutionWidth: 0, bloom: true, speedFx: true, cameraShake: true, showFps: false },
    controls: {
      mouseSensitivity: 1,
      touchSensitivity: 1,
      invertY: false,
      autoCamera: true,
      swingAssist: 0.75,
      autoChain: touch,
      gamepad: true,
      gamepadSensitivity: 1,
      vibration: true,
      buttonScale: 1,
      keys: { ...DEFAULT_KEYS },
    },
    audio: { master: 0.8, music: 0.55, sfx: 0.9, ambience: 0.6 },
    gameplay: { hints: true, dayMinutes: 24, difficulty: 'normal', mapSource: 'auto', mapId: '' },
  };
}

const QUALITIES: QualityName[] = ['low', 'medium', 'high', 'ultra'];
const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];

/**
 * Приводит сохранённые настройки в допустимый вид. Сохранение может прийти от
 * старой версии игры или оказаться испорченным; без этой чистки непонятное
 * качество графики или NaN в громкости ломают запуск и звук.
 */
function sanitize(s: Settings): Settings {
  const num = (v: number, lo: number, hi: number, fallback: number) =>
    Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
  const g = s.graphics;
  g.resolutionWidth = Number.isFinite(g.resolutionWidth) ? Math.round(Math.min(7680, Math.max(0, g.resolutionWidth))) : 0;
  g.resolutionWidth = Number.isFinite(g.resolutionWidth) ? Math.round(Math.min(7680, Math.max(0, g.resolutionWidth))) : 0;
  if (!['auto', ...QUALITIES].includes(g.quality)) g.quality = 'auto';
  const c = s.controls;
  c.mouseSensitivity = num(c.mouseSensitivity, 0.2, 3, 1);
  c.touchSensitivity = num(c.touchSensitivity, 0.2, 3, 1);
  c.gamepadSensitivity = num(c.gamepadSensitivity, 0.2, 3, 1);
  c.swingAssist = num(c.swingAssist, 0, 1, 0.75);
  c.buttonScale = num(c.buttonScale, 0.6, 1.6, 1);
  for (const a of ACTIONS) {
    const k = c.keys?.[a];
    if (typeof k !== 'string' || !k) c.keys[a] = DEFAULT_KEYS[a];
  }
  const a = s.audio;
  a.master = num(a.master, 0, 1, 0.8);
  a.music = num(a.music, 0, 1, 0.55);
  a.sfx = num(a.sfx, 0, 1, 0.9);
  a.ambience = num(a.ambience, 0, 1, 0.6);
  const p = s.gameplay;
  p.dayMinutes = num(p.dayMinutes, 4, 120, 24);
  if (!DIFFICULTIES.includes(p.difficulty)) p.difficulty = 'normal';
  if (!['auto', 'procedural', 'file'].includes(p.mapSource)) p.mapSource = 'auto';
  p.mapId = typeof p.mapId === 'string' ? p.mapId.slice(0, 60) : '';
  return s;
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
  return sanitize(out);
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
