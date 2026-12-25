import {
  Color, DataTexture, LinearFilter, type Material, RedFormat, RGBAFormat, ShaderChunk, type Texture,
  UnsignedByteType, Vector3, Vector4, type WebGLProgramParametersWithUniforms,
} from 'three';

/** Кодирование высоты теней: корень даёт точность у земли, где она заметнее всего. */
export const SHADOW_MAX_H = 360;

const white = (() => {
  const t = new DataTexture(new Uint8Array([0]), 1, 1, RedFormat, UnsignedByteType);
  t.needsUpdate = true;
  return t;
})();
const openSky = (() => {
  const t = new DataTexture(new Uint8Array([255]), 1, 1, RedFormat, UnsignedByteType);
  t.needsUpdate = true;
  return t;
})();
const noLight = (() => {
  const t = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, RGBAFormat, UnsignedByteType);
  t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
})();

/** Общие униформы мира: одно изменение обновляет сразу все материалы. */
export const shared = {
  uTime: { value: 0 },
  uWet: { value: 0 },
  uNight: { value: 0 },
  uSunDir: { value: new Vector3(0.4, 0.7, 0.4).normalize() },
  uHazeColor: { value: new Color(0.62, 0.72, 0.85) },
  uHazeSun: { value: new Color(1, 0.86, 0.66) },
  /** x — плотность у земли, y — обратная высота слоя, z — равномерная плотность. */
  uHaze: { value: new Vector3(0.0011, 1 / 90, 0.00018) },
  uCityShadow: { value: white as Texture },
  uCityField: { value: openSky as Texture },
  uCityLight: { value: noLight as Texture },
  /** minX, minZ, 1/размер, размер текселя. */
  uCityRect: { value: new Vector4(-600, -600, 1 / 1200, 1.2) },
  /** Центр ближней карты теней и её радиус (0 — карты нет). */
  uNearShadow: { value: new Vector4(0, 0, 0, 0) },
  uNoise: { value: white as Texture },
};

export const HAZE_PARS = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uHazeColor;
uniform vec3 uHazeSun;
uniform vec3 uHaze;
vec3 applyHaze(vec3 col, vec3 wp) {
  vec3 v = wp - cameraPosition;
  float d = length(v);
  float k = uHaze.y;
  float dy = clamp(v.y * k, -6.0, 6.0);
  float layer = uHaze.x * exp(-max(cameraPosition.y, 0.0) * k) * d * (abs(dy) > 0.001 ? (1.0 - exp(-dy)) / dy : 1.0);
  float f = 1.0 - exp(-(layer + uHaze.z * d));
  float s = pow(max(dot(v / max(d, 0.001), uSunDir), 0.0), 6.0);
  return mix(col, mix(uHazeColor, uHazeSun, s * 0.7), clamp(f, 0.0, 1.0));
}
`;

const CITY_PARS = /* glsl */ `
uniform float uTime;
uniform float uWet;
uniform float uNight;
uniform sampler2D uCityShadow;
uniform sampler2D uCityField;
uniform sampler2D uCityLight;
uniform sampler2D uNoise;
uniform vec4 uCityRect;
uniform vec4 uNearShadow;
${HAZE_PARS}
float cityShadowTap(vec2 uv, float y) {
  float e = texture2D(uCityShadow, uv).r;
  float h = e * e * ${SHADOW_MAX_H.toFixed(1)};
  return smoothstep(h - 1.1, h + 0.25, y + 0.3);
}
float citySun(vec3 wp, vec3 wn) {
  vec2 uv = (wp.xz + wn.xz * uCityRect.w * 1.4 - uCityRect.xy) * uCityRect.z;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 1.0;
  float t = uCityRect.w * uCityRect.z * 0.5;
  return 0.25 * (cityShadowTap(uv + vec2(t, t * 0.4), wp.y) + cityShadowTap(uv + vec2(-t, -t * 0.4), wp.y)
    + cityShadowTap(uv + vec2(t * 0.4, -t), wp.y) + cityShadowTap(uv + vec2(-t * 0.4, t), wp.y));
}
float citySky(vec3 wp, vec3 wn) {
  vec2 uv = (wp.xz + wn.xz * uCityRect.w * 3.0 - uCityRect.xy) * uCityRect.z;
  float open = texture2D(uCityField, uv).r;
  return mix(open, 1.0, smoothstep(0.0, 1.0, wp.y / 85.0));
}
vec3 cityLamps(vec3 wp, vec3 wn) {
  vec2 uv = (wp.xz + wn.xz * 1.2 - uCityRect.xy) * uCityRect.z;
  vec3 l = texture2D(uCityLight, uv).rgb;
  return l * l * (uNight * 2.6 * exp(-max(wp.y - 4.5, 0.0) * 0.17) * (0.62 + 0.38 * wn.y));
}
`;

/** Направленный свет умножаем на тень города, которую считает CityField. */
const LIGHTS_BEGIN = (() => {
  const src = ShaderChunk.lights_fragment_begin;
  const mark = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
  const i = src.indexOf(mark);
  const head = src.slice(0, i);
  const tail = src.slice(i).replace('RE_Direct( directLight', 'directLight.color *= citySunFactor;\n\t\tRE_Direct( directLight');
  return (
    /* glsl */ `
vec3 cityWP = ((vec4(-vViewPosition, 1.0) - viewMatrix[3]) * viewMatrix).xyz;
vec3 cityWN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
float citySunFactor = 1.0;
{
  float nearW = uNearShadow.w > 0.0 ? smoothstep(uNearShadow.w * 0.78, uNearShadow.w * 0.96, length(cityWP - uNearShadow.xyz)) : 1.0;
  if (nearW > 0.0) citySunFactor = mix(1.0, citySun(cityWP, cityWN), nearW);
}
` +
    head +
    tail
  );
})();

const AFTER_AO = /* glsl */ `
#include <aomap_fragment>
{
  float cityOpen = citySky(cityWP, cityWN);
  reflectedLight.indirectDiffuse *= cityOpen;
  reflectedLight.indirectSpecular *= mix(cityOpen, 1.0, 0.2);
  totalEmissiveRadiance += diffuseColor.rgb * cityLamps(cityWP, cityWN);
}
`;

export type ShaderPatch = (shader: WebGLProgramParametersWithUniforms) => void;

/**
 * Подключает материал к общей атмосфере города: дымка, дальние тени зданий,
 * затенение «каньонов» улиц и ночной свет фонарей — всё без лишних источников света.
 */
export function enhance<T extends Material>(mat: T, key: string, patch?: ShaderPatch): T {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <fog_pars_fragment>', CITY_PARS)
      .replace('#include <lights_fragment_begin>', LIGHTS_BEGIN)
      .replace('#include <aomap_fragment>', AFTER_AO)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n\tgl_FragColor.rgb = applyHaze(gl_FragColor.rgb, cityWP);')
      .replace('#include <fog_fragment>', '');
    patch?.(shader);
  };
  mat.customProgramCacheKey = () => 'city:' + key;
  return mat;
}

/** Вставляет код после указанного include вершинного или фрагментного шейдера. */
export function after(src: string, include: string, code: string): string {
  const tag = `#include <${include}>`;
  if (!src.includes(tag)) throw new Error(`Шейдер не содержит ${tag}`);
  return src.replace(tag, `${tag}\n${code}`);
}
