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

/** Стартовое качество по видеокарте; дальше его уточняет динамическая настройка. */
export function detectQuality(gl: WebGL2RenderingContext, touch: boolean): QualityName {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 'low';
  const mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 4;
  const cores = navigator.hardwareConcurrency ?? 4;
  if (touch) {
    if (/apple/i.test(name)) return 'high';
    if (/adreno.*\b(7[3-9]\d|8\d\d)\b/i.test(name) || /immortalis|mali-g7[1-9]\d|xclipse/i.test(name)) return 'high';
    if (mem <= 3 || cores <= 4 || /adreno.*\b[345]\d\d\b|mali-(4|t|g31|g5[0-7])|powervr/i.test(name)) return 'low';
    return 'medium';
  }
  if (/intel.*(hd|uhd)|gma/i.test(name) || cores <= 2) return 'medium';
  return 'high';
}
