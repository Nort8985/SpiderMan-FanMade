import type { QualityName } from '../core/Settings';

export interface Preset {
  name: QualityName;
  /** Предел плотности пикселей. */
  dpr: number;
  /** Размер карты теней (0 — только дальние тени города). */
  shadow: number;
  shadowRadius: number;
  msaa: number;
  /** HDR-буфер и постобработка. */
  post: boolean;
  bloom: boolean;
  /** Комнаты за стёклами и отражённый силуэт города. */
  interior: boolean;
  tex: number;
  /** Разрешение карты дальних теней. */
  field: number;
  env: number;
  propRange: number;
  detailRange: number;
  crowd: number;
  traffic: number;
  particles: number;
  rain: number;
  aniso: number;
}

export const PRESETS: Record<QualityName, Preset> = {
  low: { name: 'low', dpr: 1, shadow: 0, shadowRadius: 0, msaa: 0, post: false, bloom: false, interior: false, tex: 128, field: 512, env: 32, propRange: 0.55, detailRange: 260, crowd: 16, traffic: 14, particles: 160, rain: 350, aniso: 1 },
  medium: { name: 'medium', dpr: 1.35, shadow: 1024, shadowRadius: 42, msaa: 0, post: true, bloom: true, interior: false, tex: 256, field: 512, env: 64, propRange: 0.8, detailRange: 420, crowd: 30, traffic: 24, particles: 300, rain: 800, aniso: 2 },
  high: { name: 'high', dpr: 1.6, shadow: 2048, shadowRadius: 64, msaa: 4, post: true, bloom: true, interior: true, tex: 256, field: 1024, env: 64, propRange: 1, detailRange: 620, crowd: 50, traffic: 36, particles: 500, rain: 1500, aniso: 8 },
  ultra: { name: 'ultra', dpr: 2, shadow: 4096, shadowRadius: 90, msaa: 4, post: true, bloom: true, interior: true, tex: 512, field: 1024, env: 128, propRange: 1.35, detailRange: 900, crowd: 60, traffic: 46, particles: 700, rain: 2400, aniso: 16 },
};

/** Телефонные пресеты кэшируются: у настроек важна стабильная ссылка на объект. */
const PHONE = new Map<QualityName, Preset>();

/**
 * Пресет для телефона: то же качество, но экономнее по заполнению кадра.
 * Телефон тянет меньше людей, машин, дождя и частиц; MSAA и интерьеры за
 * стеклом отключены, плотность пикселей ограничена — это главный источник
 * нагрева и просадок на мобильных GPU.
 */
export function phonePreset(p: Preset): Preset {
  const cached = PHONE.get(p.name);
  if (cached) return cached;
  const t: Preset = {
    ...p,
    dpr: Math.min(p.dpr, p.name === 'low' ? 1 : 1.25),
    msaa: 0,
    interior: false,
    shadow: p.shadow > 0 ? Math.min(1024, p.shadow) : 0,
    propRange: p.propRange * 0.85,
    detailRange: Math.round(p.detailRange * 0.85),
    crowd: Math.round(p.crowd * 0.7),
    traffic: Math.round(p.traffic * 0.7),
    particles: Math.round(p.particles * 0.7),
    rain: Math.round(p.rain * 0.6),
    tex: Math.min(p.tex, 256),
    field: Math.min(p.field, 512),
    env: Math.min(p.env, 64),
    aniso: Math.min(p.aniso, 4),
  };
  PHONE.set(p.name, t);
  return t;
}

/** Стартовое качество по видеокарте; дальше его уточняет динамическая настройка. */
export function detectQuality(gl: WebGL2RenderingContext, touch: boolean): QualityName {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 'low';
  const mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 4;
  const cores = navigator.hardwareConcurrency ?? 4;
  if (touch) {
    // На телефоне «высоко» не включаем: тени 2048, MSAA и интерьеры греют корпус
    // и роняют кадры быстрее, чем заметна разница в картинке.
    if (mem <= 3 || cores <= 3 || /adreno.*\b[345]\d\d\b|mali-(4|t|g31|g5[0-7])|powervr|sgx/i.test(name)) return 'low';
    return 'medium';
  }
  if (/intel.*(hd|uhd)|gma/i.test(name) || cores <= 2) return 'medium';
  return 'high';
}
