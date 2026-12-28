export const RESOLUTIONS = [1280, 1600, 1920, 2560, 3840] as const;

/** Варианты ширины кадра. Высота всегда следует пропорциям окна. */
export function resolutionOptions(max: number): [string, string][] {
  return [
    ['native', 'Окно'],
    ...RESOLUTIONS.filter((w) => w <= max).map((w): [string, string] => [String(w), `${w} px`]),
    ['custom', 'Своя'],
  ];
}

/** Значение для подсветки кнопки: 0 — размер окна, иначе ширина из списка или «Своя». */
export function resolutionValue(width: number, max: number): string {
  if (width <= 0) return 'native';
  const w = Math.min(Math.round(width), max);
  return RESOLUTIONS.includes(w as (typeof RESOLUTIONS)[number]) ? String(w) : 'custom';
}

/** При выборе «Своя» подставляем ближайшее удобное значение, не совпадающее с готовыми. */
export function customResolution(current: number, max: number): number {
  const limit = Math.max(320, Math.floor(max / 2) * 2);
  const w = Math.round(Math.min(Math.max(320, current), limit) / 2) * 2;
  if (current > 0 && !RESOLUTIONS.includes(w as (typeof RESOLUTIONS)[number])) return w;
  for (const n of [1440, 1152, 1360, 1536, 960, 720, 640, 480, 320]) {
    if (n <= limit && !RESOLUTIONS.includes(n as (typeof RESOLUTIONS)[number])) return n;
  }
  return Math.min(320, limit);
}
