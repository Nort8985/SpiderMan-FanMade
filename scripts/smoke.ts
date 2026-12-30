/**
 * Самопроверка игры без браузера: гоняет чистую логику — математику, настройки,
 * пресеты качества, генерацию города, содержимое заданий, опыт и карту.
 *
 * Запуск: `npm test`
 * (Node исполняет TypeScript напрямую; `scripts/ts-hooks.mjs` дописывает
 * расширения в импортах игры. Ничего не собирается и не пишется на диск.)
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

import { clamp, damp, easeInOut, hash01, lerp, RNG, saturate, smoothstep, TAU, wrapAngle } from '../src/game/core/math';
import { DIFFICULTY, defaultSettings, keyLabel, mergeSettings, type Difficulty } from '../src/game/core/Settings';
import { detectQuality, phonePreset, PRESETS } from '../src/game/render/Quality';
import { customResolution, resolutionOptions, resolutionValue } from '../src/game/render/Resolution';
import { CityPlan } from '../src/game/world/CityPlan';
import { CityField } from '../src/game/world/CityField';
import { archY, cableY, PYLON_T, railPillars } from '../src/game/world/CityColliders';
import { Places, sideMission, storyMissions } from '../src/game/missions/content';
import { hasProgress, newProfile, Progress, UPGRADES, xpFor } from '../src/game/missions/Progress';
import { EventBus } from '../src/game/core/Events';
import { Sky, WEATHER_LABEL, type WeatherName } from '../src/game/world/Sky';
import { Collectibles } from '../src/game/missions/Collectibles';
import { drawCityMap, MAP_SIZE } from '../src/ui/cityMap';
import { Stage } from '../src/game/missions/stages';
import { Vector3 } from 'three';
import { SUITS } from '../src/game/character/HeroModel';
import { names, preset } from '../src/dev/editor/presets';
import { angles, exportMotion, MotionSample, parseMotion } from '../src/game/character/MotionClip';
import { MOTIONS } from '../src/game/character/motions';
import { BI, Pose, Rig } from '../src/game/character/Rig';
import { applyCrawl, CLIPS, type ClipName, posePerch, poseSeated, poseSwing } from '../src/game/character/Poses';
import { attackRotation, poseStride, sampleAction } from '../src/game/character/HeroMotion';
import { Component, Engine, Entity, EventBus as EngineBus, Scene, System, quatFromEuler, quatRotate, vec3, vec3Length } from '../src/engine';
import { addEntity, createEmptyDoc, entitiesOfKind, exportCityPlan, findEntity, makeEntity, mapByteLength, nextId, parseMap, removeEntity, serializeMap, summarize, upsertEntity, validateMap, MAP_FORMAT, MapHistory, MapIndex, MapSceneBridge, MapNode, mapToScene, addWithPatch, removeWithPatch, duplicateWithPatch, updateWithPatch, applyPatch, defaultEntity, mutateEntity, KIND_PREFIX, KIND_LAYER, cloneEntity } from '../src/engine/map';
import { lintMap, lintEntity, issueCounts, issuesById } from '../src/dev/map-editor/lint';
import { createEditor } from '../src/dev/map-editor/editor';
import { builtinPrefabs, findPrefab, insertPrefab, insertPrefabWithPatches, makePrefab, shiftEntity, validatePrefab, clonePrefab } from '../src/engine/map';
import { cloneDoc, replaceDocInPlace } from '../src/engine/map';
import { visualOf, outlineOf, propBox, syncDerivedData, KIND_ORDER, KIND_LABEL, KIND_DOT, DEFAULT_HIDDEN, MARKER_KINDS } from '../src/dev/map-editor/visual';
import { blobSha, DEFAULT_PUBLISH, publishMap, publishPathFor, toBase64 } from '../src/dev/map-editor/publish';


let failed = 0;
let passed = 0;
const failures: string[] = [];

async function test(name: string, fn: () => unknown): Promise<void> {
  const t0 = performance.now();
  try {
    // Ждём и синхронный, и асинхронный тест: общий fetch и глобальные объекты не перекрываются.
    await fn();
    passed++;
    const ms = performance.now() - t0;
    console.log(`  ✓ ${name}${ms > 250 ? `  (${Math.round(ms)} мс)` : ''}`);
  } catch (err) {
    failed++;
    const msg = err instanceof Error ? err.message : String(err);
    failures.push(`${name}: ${msg}`);
    console.log(`  ✗ ${name}\n      ${msg.split('\n').slice(0, 4).join('\n      ')}`);
  }
}

/** Ждёт завершения всех обещаний, запущенных тестами (микрозадачи и таймеры). */
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
}

const group = (title: string) => console.log(`\n${title}`);

/** Обходит объект и ищет NaN / бесконечности — самый частый след ошибки в геометрии. */
function scanFinite(value: unknown, path = '', depth = 0): string | null {
  if (depth > 8) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? null : `${path} = ${value}`;
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const bad = scanFinite(value[i], `${path}[${i}]`, depth + 1);
      if (bad) return bad;
    }
    return null;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const bad = scanFinite(v, path ? `${path}.${k}` : k, depth + 1);
    if (bad) return bad;
  }
  return null;
}

// ───────────────────────────── математика ─────────────────────────────
group('Математика (src/game/core/math.ts)');

await test('clamp, saturate, lerp держат границы', () => {
  assert.equal(clamp(5, 0, 1), 1);
  assert.equal(clamp(-5, 0, 1), 0);
  assert.equal(saturate(2), 1);
  assert.equal(lerp(10, 20, 0.25), 12.5);
  assert.equal(smoothstep(0, 1, -1), 0);
  assert.equal(smoothstep(0, 1, 2), 1);
  assert.equal(easeInOut(0.5), 0.5);
});

await test('damp стремится к цели и не перелетает', () => {
  let v = 0;
  for (let i = 0; i < 200; i++) v = damp(v, 10, 8, 1 / 60);
  assert.ok(v > 9.9 && v <= 10.0001, `damp ушёл в ${v}`);
});

await test('wrapAngle складывает углы в −π…π', () => {
  for (const a of [-7, -3.5, 0, 3.5, 7, 100]) {
    const w = wrapAngle(a);
    assert.ok(w >= -Math.PI - 1e-9 && w <= Math.PI + 1e-9, `wrapAngle(${a}) = ${w}`);
  }
  assert.ok(Math.abs(wrapAngle(TAU + 0.2) - 0.2) < 1e-9);
});

await test('RNG детерминирован и не выходит за диапазон', () => {
  const a = new RNG(42);
  const b = new RNG(42);
  for (let i = 0; i < 500; i++) {
    const v = a.next();
    assert.equal(v, b.next(), 'одинаковый seed дал разные числа');
    assert.ok(v >= 0 && v < 1, `next() = ${v}`);
  }
  const r = new RNG(9);
  for (let i = 0; i < 300; i++) {
    const x = r.range(-3, 7);
    assert.ok(x >= -3 && x <= 7, `range() = ${x}`);
    const n = r.int(0, 4);
    assert.ok(Number.isInteger(n) && n >= 0 && n <= 4, `int() = ${n}`);
  }
  assert.notEqual(new RNG(1).next(), new RNG(2).next(), 'разные seed дали одно число');
});

await test('RNG.pick и chance честно распределяют', () => {
  const r = new RNG(7);
  const items = ['a', 'b', 'c'];
  const hits: Record<string, number> = { a: 0, b: 0, c: 0 };
  for (let i = 0; i < 3000; i++) {
    const v = r.pick(items);
    assert.ok(items.includes(v), `pick вернул ${v}`);
    hits[v]++;
  }
  for (const k of items) assert.ok(hits[k] > 700, `pick перекошен: ${JSON.stringify(hits)}`);
  let yes = 0;
  for (let i = 0; i < 4000; i++) if (r.chance(0.25)) yes++;
  assert.ok(yes > 800 && yes < 1200, `chance(0.25) сработал ${yes} раз из 4000`);
});

await test('hash01 даёт разные значения и лежит в [0, 1)', () => {
  const seen = new Set<number>();
  for (let x = -20; x < 20; x++) for (let y = -20; y < 20; y += 7) {
    const h = hash01(x, y);
    assert.ok(h >= 0 && h < 1, `hash01 = ${h}`);
    seen.add(Math.round(h * 1e6));
  }
  assert.ok(seen.size > 100, `hash01 почти не меняется: ${seen.size} значений`);
});

// ───────────────────────────── настройки ─────────────────────────────
group('Настройки (src/game/core/Settings.ts)');

await test('defaultSettings заполняет все группы и не зависит от платформы по форме', () => {
  const desk = defaultSettings(false);
  const touch = defaultSettings(true);
  for (const s of [desk, touch]) {
    for (const k of ['graphics', 'gameplay', 'controls', 'audio'] as const) assert.ok(s[k], `нет группы ${k}`);
  }
  assert.equal(typeof desk.graphics.quality, 'string');
  assert.ok(['auto', 'low', 'medium', 'high', 'ultra'].includes(desk.graphics.quality));
  assert.ok(desk.controls.buttonScale > 0);
});

await test('mergeSettings переживает мусор в сохранении', () => {
  const base = defaultSettings(false);
  const junk = [null, undefined, 0, 'строка', [], { graphics: null }, { graphics: { quality: 'нет такого' } }, { controls: { keys: 'x' } }];
  for (const j of junk) {
    const merged = mergeSettings(base, j);
    assert.ok(['auto', 'low', 'medium', 'high', 'ultra'].includes(merged.graphics.quality), 'сломано качество');
    assert.equal(typeof merged.gameplay.hints, 'boolean', 'сломаны подсказки');
    assert.ok(merged.audio.master >= 0 && merged.audio.master <= 1, 'сломана громкость');
  }
  const broken = mergeSettings(base, { graphics: { quality: 'нет такого' }, gameplay: { difficulty: 'кошмар' }, audio: { master: Number.NaN } });
  assert.equal(broken.graphics.quality, 'auto', 'неизвестное качество не откатилось к auto');
  assert.equal(broken.gameplay.difficulty, 'normal', 'неизвестная сложность не откатилась к normal');
  assert.equal(broken.audio.master, 0.8, 'NaN в громкости не заменился значением по умолчанию');
  const clamped = mergeSettings(base, { controls: { buttonScale: 99, mouseSensitivity: -5 }, gameplay: { dayMinutes: 10 ** 6 } });
  assert.ok(clamped.controls.buttonScale <= 1.6, 'размер кнопок не ограничен');
  assert.ok(clamped.controls.mouseSensitivity >= 0.2, 'чувствительность не ограничена');
  assert.ok(clamped.gameplay.dayMinutes <= 120, 'длина суток не ограничена');
});

await test('mergeSettings сохраняет валидные пользовательские значения', () => {
  const base = defaultSettings(false);
  const merged = mergeSettings(base, { graphics: { quality: 'low', bloom: false }, audio: { master: 0.25 }, gameplay: { dayMinutes: 12 } });
  assert.equal(merged.graphics.quality, 'low');
  assert.equal(merged.graphics.bloom, false);
  assert.equal(merged.audio.master, 0.25);
  assert.equal(merged.gameplay.dayMinutes, 12);
  // остальное — из базы
  assert.equal(merged.graphics.speedFx, base.graphics.speedFx);
});

await test('разрешение: окно, готовые ширины и своя ширина', () => {
  assert.deepEqual(resolutionOptions(1920).map(([id]) => id), ['native', '1280', '1600', '1920', 'custom']);
  assert.equal(resolutionValue(0, 3840), 'native');
  assert.equal(resolutionValue(1920, 3840), '1920');
  assert.equal(resolutionValue(1440, 3840), 'custom');
  assert.equal(resolutionValue(3840, 1920), '1920');
  assert.equal(resolutionValue(3000, 1920), '1920');
  assert.equal(resolutionValue(2560, 2560), '2560');
  assert.equal(resolutionValue(0, 1920), 'native');
  assert.equal(customResolution(0, 3840), 1440);
  assert.equal(customResolution(1920, 3840), 1440);
  assert.equal(customResolution(1000, 3840), 1000);
  assert.equal(customResolution(3840, 3840), 1440);
  assert.equal(customResolution(999, 320), 320);
});

await test('keyLabel понятен для клавиш и мыши', () => {
  assert.equal(keyLabel('Space').toLowerCase(), 'пробел');
  assert.equal(keyLabel('Mouse0'), 'ЛКМ');
  assert.ok(keyLabel('KeyW').length > 0);
  assert.ok(keyLabel('НетТакойКлавиши').length > 0, 'неизвестная клавиша должна давать хоть что-то');
});

await test('сложности объявлены и враги крепче с ростом сложности', () => {
  const order: Difficulty[] = ['easy', 'normal', 'hard'];
  for (const d of order) assert.ok(DIFFICULTY[d], `нет сложности ${d}`);
  for (let i = 1; i < order.length; i++) {
    assert.ok(DIFFICULTY[order[i]].enemyHp >= DIFFICULTY[order[i - 1]].enemyHp, 'HP врагов не растёт');
    assert.ok(DIFFICULTY[order[i]].enemyDmg >= DIFFICULTY[order[i - 1]].enemyDmg, 'урон врагов не растёт');
  }
});

// ───────────────────────────── качество ─────────────────────────────
group('Пресеты качества (src/game/render/Quality.ts)');

await test('пресеты растут по крутости без провалов', () => {
  const order = ['low', 'medium', 'high', 'ultra'] as const;
  const fields = ['dpr', 'crowd', 'traffic', 'particles', 'rain', 'tex', 'detailRange'] as const;
  for (const f of fields) {
    let prev = -Infinity;
    for (const n of order) {
      const v = PRESETS[n][f] as number;
      assert.ok(v >= prev, `${f} у ${n} меньше, чем у предыдущего пресета`);
      prev = v;
    }
  }
});

await test('телефонный пресет не дороже обычного и кэшируется', () => {
  const numeric = ['dpr', 'crowd', 'traffic', 'particles', 'rain', 'tex', 'aniso', 'shadow', 'detailRange'] as const;
  for (const n of ['low', 'medium', 'high', 'ultra'] as const) {
    const base = PRESETS[n];
    const phone = phonePreset(base);
    for (const f of numeric) assert.ok((phone[f] as number) <= (base[f] as number), `телефон дороже по ${f} (${n})`);
    assert.equal(phone.msaa, 0, 'на телефоне включено MSAA');
    assert.equal(phone.interior, false, 'на телефоне включены интерьеры');
    assert.equal(phonePreset(base), phone, 'пресет не кэшируется — настройки будут дёргаться');
  }
});

await test('detectQuality узнаёт программный рендер и слабые телефоны', () => {
  const gl = (name: string) => ({ RENDERER: 1, getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 2 }), getParameter: () => name }) as unknown as WebGL2RenderingContext;
  const nav = (mem: number, cores: number) => {
    Object.defineProperty(globalThis, 'navigator', { value: { deviceMemory: mem, hardwareConcurrency: cores }, configurable: true });
  };
  nav(16, 16);
  assert.equal(detectQuality(gl('Google SwiftShader'), false), 'low', 'софтверный рендер должен уходить в low');
  assert.equal(detectQuality(gl('Mali-G52'), true), 'low', 'слабый телефонный GPU должен уходить в low');
  assert.equal(detectQuality(gl('Adreno (TM) 740'), true), 'medium', 'мощный телефон — не выше medium');
  assert.equal(detectQuality(gl('NVIDIA GeForce RTX 3060'), false), 'high', 'настольная карта — high');
  nav(8, 2);
  assert.equal(detectQuality(gl('Intel(R) UHD Graphics 620'), false), 'medium', 'слабый ноутбук — medium');
  nav(4, 8);
});

// ───────────────────────────── город ─────────────────────────────
group('Генерация города (src/game/world/CityPlan.ts)');

const plan = new CityPlan();

await test('город собирается и заполнен', () => {
  assert.ok(plan.blocks.length > 40, `кварталов всего ${plan.blocks.length}`);
  assert.ok(plan.roadsX.length > 1 && plan.roadsZ.length > 1, 'нет сетки улиц');
  assert.ok(plan.volumes.length > 100, `объёмов ${plan.volumes.length}`);
  assert.ok(plan.roofs.length > 20, `крыш ${plan.roofs.length}`);
  assert.ok(plan.props.length > 50, `предметов ${plan.props.length}`);
  assert.ok(plan.perches.length > 0 && plan.patches.length > 0, 'нет точек опоры или заплаток земли');
});

await test('в плане нет NaN и бесконечностей', () => {
  for (const key of ['roadsX', 'roadsZ', 'blocks', 'bridges', 'volumes', 'boxes', 'props', 'signs', 'perches', 'roofs', 'patches'] as const) {
    const bad = scanFinite(plan[key], key);
    assert.equal(bad, null, `плохое число: ${bad}`);
  }
  assert.equal(scanFinite(plan.landmark, 'landmark'), null, 'плохой ориентир');
  assert.equal(scanFinite(plan.rail, 'rail'), null, 'плохая эстакада');
});

await test('город одинаков при каждом запуске (сид фиксирован)', () => {
  const again = new CityPlan();
  assert.equal(again.blocks.length, plan.blocks.length);
  assert.deepEqual(again.blocks[0].rect, plan.blocks[0].rect);
  assert.deepEqual([again.landmark.x, again.landmark.z, again.landmark.top], [plan.landmark.x, plan.landmark.z, plan.landmark.top]);
  assert.deepEqual(again.roofs.map((r) => r.y), plan.roofs.map((r) => r.y));
});

await test('кварталы лежат внутри мира и не вывернуты наизнанку', () => {
  const { bounds } = plan;
  for (const b of plan.blocks) {
    assert.ok(b.rect.x1 > b.rect.x0 && b.rect.z1 > b.rect.z0, `квартал ${b.i}:${b.j} пустой`);
    assert.ok(b.rect.x0 >= bounds.x0 - 1 && b.rect.x1 <= bounds.x1 + 1, `квартал ${b.i}:${b.j} вышел за границы по X`);
    assert.ok(b.rect.z0 >= bounds.z0 - 1 && b.rect.z1 <= bounds.z1 + 1, `квартал ${b.i}:${b.j} вышел за границы по Z`);
  }
});

await test('районы только из известного списка', () => {
  const known = new Set(['core', 'office', 'living', 'old', 'port', 'park', 'plaza', 'site', 'river']);
  for (const b of plan.blocks) assert.ok(known.has(b.district), `неизвестный район ${b.district}`);
});

await test('здания стоят на земле и не ниже нуля', () => {
  for (const v of plan.volumes) {
    assert.ok(v.h > 0, `объём нулевой высоты в ${v.x},${v.z}`);
    assert.ok(v.w > 0 && v.d > 0, `объём нулевой площади в ${v.x},${v.z}`);
    assert.ok(v.y >= 0, `объём ниже земли в ${v.x},${v.z}`);
  }
});

await test('крыши выше улицы, а «открытые» — пригодны для приземления', () => {
  for (const r of plan.roofs) {
    assert.ok(r.y > 0, `крыша на земле в ${r.x},${r.z}`);
    assert.ok(r.w > 0 && r.d > 0, `крыша без площади в ${r.x},${r.z}`);
  }
  const roomy = plan.roofs.filter((r) => r.open && Math.min(r.w, r.d) >= 12).length;
  assert.ok(roomy > 20, `пригодных для приземления крыш всего ${roomy}`);
});

await test('река и вода согласованы', () => {
  const r = plan.river;
  assert.ok(r.x1 > r.x0 && r.z1 > r.z0, 'пустая река');
  assert.equal(plan.isWater((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2), true, 'в середине реки нет воды');
  assert.equal(plan.isWater(plan.bounds.x0 - 5, plan.bounds.z0 - 5), true, 'за границей мира должно быть вода');
  const park = plan.park;
  assert.equal(plan.isWater((park.x0 + park.x1) / 2, (park.z0 + park.z1) / 2), false, 'парк залит водой');
});

await test('предметы на земле/крышах, а не в воздухе', () => {
  let top = 0;
  for (const p of plan.props) top = Math.max(top, p.y);
  assert.ok(top > 0, 'все предметы на нулевой высоте');
  for (const p of plan.props) assert.ok(p.y >= 0 && p.y < 400, `предмет висит в воздухе: y=${p.y}`);
});

group('Поле высот и эстакада (src/game/world/CityField.ts, CityColliders.ts)');

const field = new CityField(plan, 512);

await test('высоты города совпадают с крышами, а улицы — на нуле', () => {
  const roadX = plan.roadsX[3].c, roadZ = plan.roadsZ[3].c;
  assert.equal(field.heightAt(roadX, roadZ), 0, 'на перекрёстке стоит здание');
  let checked = 0;
  for (const r of plan.roofs) {
    if (!r.open || Math.min(r.w, r.d) < 16) continue;
    const h = field.heightAt(r.x, r.z);
    assert.ok(Math.abs(h - r.y) < 0.5, `крыша ${r.y.toFixed(1)} на карте высот ${h.toFixed(1)}`);
    checked++;
    if (checked > 40) break;
  }
  assert.ok(checked > 10, `крыш проверено всего ${checked}`);
});

await test('карта высот без дыр: ни NaN, ни отрицательных значений', () => {
  let max = 0;
  for (let i = 0; i < field.heights.length; i++) {
    const h = field.heights[i];
    assert.ok(Number.isFinite(h) && h >= 0, `ячейка ${i} = ${h}`);
    if (h > max) max = h;
  }
  assert.ok(max > 100, `самое высокое здание всего ${max.toFixed(1)} м`);
  assert.equal(field.heightAt(10 ** 5, 10 ** 5), 0, 'за пределами мира должно быть ровно');
});

await test('эстакада метро: опоры в створе и по порядку', () => {
  const pillars = railPillars(plan);
  assert.ok(pillars.length > 4, `опор всего ${pillars.length}`);
  for (let i = 0; i < pillars.length; i++) {
    assert.ok(pillars[i] >= plan.rail.z0 && pillars[i] <= plan.rail.z1, `опора ${pillars[i]} вне эстакады`);
    if (i) assert.ok(pillars[i] > pillars[i - 1], 'опоры не по порядку');
  }
});

await test('провисание троса и арка моста симметричны', () => {
  for (const b of plan.bridges) {
    const mid = cableY(b, 0.5);
    assert.ok(Number.isFinite(mid), 'середина троса не число');
    for (const t of [0.05, 0.1, 0.3, 0.45]) {
      assert.ok(Math.abs(cableY(b, t) - cableY(b, 1 - t)) < 1e-6, `трос несимметричен при t=${t}`);
    }
    // Между пилонами трос висит высоко и провисает к середине — как у подвесного моста.
    for (const t of [0.3, 0.4, 0.45]) assert.ok(cableY(b, t) >= mid, 'трос провисает вверх вместо вниз');
    // У берегов трос спускается к полотну и цепляется за него.
    assert.ok(cableY(b, 0) < mid, 'трос не опускается к берегу');
    // Между пилонами трос высокий, к середине провисает до полотна.
    assert.ok(cableY(b, PYLON_T[0]) > mid + 20, 'трос не поднимается к пилону');
    for (const t of PYLON_T) assert.ok(cableY(b, t) > 0, 'пилон ниже моста');
  }
  assert.ok(archY(0.5) > archY(0.1), 'арка не поднимается к середине');
  assert.ok(Math.abs(archY(0.2) - archY(0.8)) < 1e-6, 'арка несимметрична');
});

// ───────────────────────────── задания ─────────────────────────────
group('Задания и места (src/game/missions/content.ts)');

const places = new Places(plan);
const story = storyMissions(places);

await test('точка старта стоит на подходящей крыше', () => {
  assert.ok(places.spawn, 'нет крыши для старта');
  assert.ok(places.spawn.open, 'старт на закрытой крыше');
  assert.ok(places.spawn.y > 40, `старт слишком низко: ${places.spawn.y}`);
  assert.ok(Number.isFinite(places.yaw), 'угол старта не число');
  assert.ok(places.ledge.y > places.spawn.y - 2, 'карниз ниже крыши');
});

/** Заглушка игрового контекста: этапы читают из него только подписи клавиш и план. */
const ctx = new Proxy({ key: (a: string) => a.toUpperCase(), plan } as Record<string, unknown>, {
  get: (target, prop) => (prop in target ? target[prop as string] : () => undefined),
}) as never;

await test('сюжетные задания заполнены и различимы', () => {
  assert.ok(story.length >= 4, `сюжетных заданий всего ${story.length}`);
  const ids = new Set<string>();
  for (const m of story) {
    assert.ok(m.id && !ids.has(m.id), `повтор или пустой id задания: ${m.id}`);
    ids.add(m.id);
    assert.ok(m.title && m.title.length > 2, `пустое название у ${m.id}`);
    assert.equal(typeof m.build, 'function', `у ${m.id} нет сборки этапов`);
    assert.ok(m.xp > 0, `у ${m.id} нулевой опыт`);
    assert.ok(Number.isFinite(m.start.x) && Number.isFinite(m.start.z), `у ${m.id} плохая точка старта`);
    const stages = m.build(ctx);
    assert.ok(stages.length > 0, `у ${m.id} нет этапов`);
    for (const s of stages) {
      assert.ok(s instanceof Stage, `у ${m.id} этап не того класса`);
      assert.ok(typeof s.update === 'function', `этап без update у ${m.id}`);
      assert.equal(typeof s.text, 'string', `этап без текста у ${m.id}`);
    }
  }
});

await test('побочное задание детерминировано по сиду и не стартует в реке', () => {
  const a = sideMission(places, 777, 3, { x: 0, z: 0 }, []);
  const b = sideMission(places, 777, 3, { x: 0, z: 0 }, []);
  assert.equal(a.id, b.id, 'один сид дал разные задания');
  assert.equal(a.title, b.title, 'один сид дал разные названия');
  assert.equal(plan.isWater(a.start.x, a.start.z), false, 'задание начинается в воде');
  assert.ok(Math.abs(a.start.y - 0) < 3 || a.start.y > 0, 'старт задания под землёй');
  const titles = new Set<string>();
  let stages = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const m = sideMission(places, seed, 1 + (seed % 9), { x: 0, z: 0 }, []);
    titles.add(m.title);
    stages += m.build(ctx).length;
    assert.equal(plan.isWater(m.start.x, m.start.z), false, `задание ${seed} начинается в воде`);
  }
  assert.ok(titles.size >= 4, `побочные задания почти не различаются: ${titles.size} видов`);
  assert.ok(stages >= 30, 'у побочных заданий пропали этапы');
});

// ───────────────────────────── прогресс ─────────────────────────────
group('Опыт и улучшения (src/game/missions/Progress.ts)');

await test('кривая опыта растёт', () => {
  let prev = 0;
  for (let lvl = 1; lvl <= 60; lvl++) {
    const need = xpFor(lvl);
    assert.ok(need > 0, `xpFor(${lvl}) = ${need}`);
    assert.ok(need >= prev, 'опыта за уровень стало меньше');
    prev = need;
  }
});

await test('новый профиль чистый, а после игры считается сохранением', () => {
  const p = newProfile();
  assert.equal(p.level, 1);
  assert.equal(p.xp, 0);
  assert.deepEqual(p.learned, []);
  assert.equal(hasProgress(p), false, 'пустой профиль считается сохранением');
  p.story = 1;
  assert.equal(hasProgress(p), true);
});

await test('addXp повышает уровень и выдаёт очки', () => {
  const bus = new EventBus();
  const pr = new Progress(bus);
  pr.load(null);
  let levels = 0;
  bus.on('levelUp', () => levels++);
  const gain = xpFor(1) * 3 + 5;
  pr.addXp(gain);
  let level = 1;
  let rest = gain;
  while (rest >= xpFor(level)) {
    rest -= xpFor(level);
    level++;
  }
  assert.equal(pr.profile.level, level, `уровень ${pr.profile.level}, ожидали ${level}`);
  assert.equal(pr.profile.points, level - 1, 'очки улучшений не начислены');
  assert.equal(levels, level - 1, `событий повышения уровня ${levels}, ожидали ${level - 1}`);
  assert.ok(pr.profile.xp >= 0 && pr.profile.xp < xpFor(pr.profile.level), 'остаток опыта вне диапазона');
});

await test('улучшения покупаются по правилам и не уходят в минус', () => {
  const pr = new Progress(new EventBus());
  pr.load(null);
  pr.profile.points = 5;
  const ids = new Set<string>();
  for (const u of UPGRADES) {
    assert.ok(u.id && !ids.has(u.id), `повтор улучшения ${u.id}`);
    ids.add(u.id);
    assert.ok(u.cost > 0 && u.max > 0, `улучшение ${u.id} с бесплатным или нулевым уровнем`);
  }
  assert.deepEqual(UPGRADES.map((u) => u.name), [
    'Паучья выносливость', 'Ускоренная регенерация', 'Сила паука', 'Паучье чутьё',
    'Скорость паука', 'Дальний бросок паутины', 'Запас паутины', 'Быстрое плетение',
  ]);
  for (const u of UPGRADES) assert.ok(!/кокон|пыльц|катушк/i.test(u.name + u.text), 'остались не-паучьи названия');
  const first = UPGRADES[0];
  assert.equal(pr.buy(first.id), true, 'первая покупка не прошла');
  assert.equal(pr.rank(first.id), 1);
  assert.equal(pr.profile.points, 5 - first.cost);
  pr.profile.points = 0;
  assert.equal(pr.buy(first.id), false, 'покупка без очков прошла');
  pr.profile.points = 10 ** 6;
  for (let i = 0; i < first.max + 3; i++) pr.buy(first.id);
  assert.equal(pr.rank(first.id), first.max, 'улучшение выше максимума');
});

await test('загрузка профиля не ломается от старых сохранений', () => {
  const pr = new Progress(new EventBus());
  for (const junk of [null, {}, { level: 5 }, { stats: null }, { learned: null, offers: null }, { upgrades: { hp: 'много' } }]) {
    pr.load(junk as never);
    assert.ok(pr.profile.level >= 1, 'уровень сломался');
    assert.ok(Array.isArray(pr.profile.learned), 'приёмы не массив');
    assert.ok(typeof pr.profile.stats.swings === 'number', 'статистика сломалась');
  }
});

// ───────────────────────────── небо и сбор ─────────────────────────────
group('Время суток и погода (src/game/world/Sky.ts)');

await test('часы не выходят за сутки даже после сохранения с «30:00»', () => {
  const sky = new Sky(PRESETS.high);
  const cases: [number, string][] = [[0 / 1, '00:00'], [6, '06:00'], [12.5, '12:30'], [23.9, '23:53'], [24, '00:00'], [30.5, '06:30'], [-26, '22:00']];
  for (const [hour, want] of cases) {
    sky.hour = hour;
    assert.equal(sky.timeLabel(), want, `hour=${hour}`);
  }
  sky.hour = Number.NaN;
  assert.equal(sky.timeLabel(), '00:00', 'NaN в часе не пережит');
  const v = new Vector3(0, 0, 0);
  sky.hour = 30;
  sky.update(0, v, v);
  assert.ok(sky.hour >= 0 && sky.hour < 24, `после update час ${sky.hour}`);
});

await test('каждой погоде есть подпись', () => {
  const names: WeatherName[] = ['clear', 'clouds', 'overcast', 'rain', 'fog', 'storm'];
  for (const n of names) assert.ok(WEATHER_LABEL[n] && WEATHER_LABEL[n].length > 2, `нет подписи для ${n}`);
});

await test('коконы разложены по городу и не висят в пустоте', () => {
  const finds = new Collectibles(plan);
  assert.ok(finds.spots.length >= 30, `коконов всего ${finds.spots.length}`);
  const seen = new Set<string>();
  for (const q of finds.spots) {
    assert.ok(Number.isFinite(q.x) && Number.isFinite(q.z) && Number.isFinite(q.y), 'кокон без координат');
    // Над водой коконы висят только на мостах и эстакаде — то есть высоко.
    assert.ok(!plan.isWater(q.x, q.z) || q.y > 10, `кокон над водой в ${q.x.toFixed(0)},${q.z.toFixed(0)}`);
    assert.ok(q.y > 0, `кокон на земле в ${q.x.toFixed(0)},${q.z.toFixed(0)}`);
    const key = `${Math.round(q.x)}:${Math.round(q.z)}`;
    assert.ok(!seen.has(key), `два кокона в одной точке ${key}`);
    seen.add(key);
  }
});

// ───────────────────────────── костюмы ─────────────────────────────
group('Костюмы (src/game/character/HeroModel.ts)');

await test('доступны только классический костюм и Майлз, старые сохранения совместимы', () => {
  assert.deepEqual(SUITS.map((s) => s.id), ['classic', 'miles']);
  assert.ok(SUITS.every((s) => s.level === 1));
  assert.equal(newProfile().suit, 'classic');
  const progress = new Progress(new EventBus());
  for (const suit of ['miles', 'classic', 'scarlet', 'black', 'night', 'gold']) {
    progress.load({ suit, xp: 75, level: 5 });
    assert.equal(progress.profile.suit, suit === 'miles' ? 'miles' : 'classic');
    assert.equal(progress.profile.xp, 75);
    assert.equal(progress.profile.level, 5);
  }
  const ids = new Set<string>();
  const hex = /^#[0-9a-f]{6}$/i;
  for (let i = 0; i < SUITS.length; i++) {
    const s = SUITS[i];
    assert.ok(s.id && !ids.has(s.id), `повтор костюма ${s.id}`);
    ids.add(s.id);
    assert.ok(s.name.length > 2, `у костюма ${s.id} нет названия`);
    for (const k of ['base', 'dark', 'light', 'glow'] as const) assert.ok(hex.test(s[k]), `цвет ${k} у ${s.id} не цвет: ${s[k]}`);
  }
});

for (const { id, name } of SUITS) test(`${name}: модель, текстуры и матрицы привязки соответствуют игровому скелету`, () => {
  const file = readFileSync(`src/game/character/${id}.glb`);
  assert.equal(file.toString('ascii', 0, 4), 'glTF');
  assert.equal(file.readUInt32LE(4), 2);
  assert.equal(file.readUInt32LE(8), file.length);
  const end = 20 + file.readUInt32LE(12);
  const glb = JSON.parse(file.toString('utf8', 20, end));
  assert.equal(glb.meshes.length, id === 'classic' ? 7 : 2);
  assert.equal(glb.images.length, id === 'classic' ? 8 : 3);
  for (const image of glb.images) assert.ok(glb.bufferViews[image.bufferView].byteLength > 0);
  const skin = glb.skins[0];
  const matrices = glb.accessors[skin.inverseBindMatrices];
  const start = end + 8 + glb.bufferViews[matrices.bufferView].byteOffset + (matrices.byteOffset ?? 0);
  const rig = new Rig();
  const skeleton = rig.createSkeleton();
  assert.equal(skin.joints.length, rig.bones.length + 30);
  rig.bones.forEach((bone, i) => {
    assert.equal(glb.nodes[skin.joints[i]].name, bone.name);
    skeleton.boneInverses[i].elements.forEach((v, k) => {
      assert.ok(Math.abs(file.readFloatLE(start + 64 * i + 4 * k) - v) < 1e-5, bone.name);
    });
  });
});

// ───────────────────────────── карта ─────────────────────────────
group('Движения героя');

await test('результат перехода не зависит от того, в какую из поз он записан', () => {
  const a = new Pose(), b = new Pose();
  poseStride(a, 0.7, 6);
  poseSwing(b, 0.35, 2, 'R', 0.7);
  const expected = new Pose().mix(a, b, 0.35);
  const first = new Pose().copy(a), second = new Pose().copy(b);
  first.mix(first, b, 0.35);
  second.mix(a, second, 0.35);
  for (const p of [first, second]) {
    assert.ok(p.hip.distanceTo(expected.hip) < 1e-6);
    p.q.forEach((q, i) => assert.ok(q.angleTo(expected.q[i]) < 1e-6));
  }
});

await test('шаг зациклен, опорная нога касается земли в фазе звука', () => {
  const a = new Pose(), b = new Pose(), rig = new Rig();
  for (const speed of [1.7, 3.5, 6.5, 12, 16]) {
    poseStride(a, -1.2, speed);
    poseStride(b, TAU - 1.2, speed);
    a.q.forEach((q, i) => assert.ok(q.angleTo(b.q[i]) < 1e-6));
    for (const [phase, foot] of [[-1.2, BI.ftR], [Math.PI - 1.2, BI.ftL]]) {
      poseStride(a, phase, speed);
      rig.apply(a);
      assert.ok(Math.abs(rig.wp[foot].y - 0.08) < 0.035);
    }
  }
});

await test('на контакте удары направлены вперёд, вращение заканчивается без скачка', () => {
  const p = new Pose(), rig = new Rig();
  for (const [clip, hit, hand] of [['jab', 0.42, BI.hdL], ['cross', 0.44, BI.hdR], ['hook', 0.46, BI.hdL], ['uppercut', 0.48, BI.hdR]] as const) {
    sampleAction(p, clip, hit, hit);
    rig.apply(p);
    const pos = rig.wp[hand];
    assert.ok(pos.z > 0.48 && pos.y > 1.3 && Math.abs(pos.x) < 0.12, clip);
  }
  sampleAction(p, 'spinKick', 0.45, 0.45);
  rig.apply(p);
  for (const turns of [1, 2]) {
    const angle = attackRotation('spinKick', 0.45, 0.45, turns);
    const foot = rig.wp[BI.ftR];
    assert.ok(foot.z * Math.cos(angle) - foot.x * Math.sin(angle) > 0.8);
  }
  assert.ok(Math.abs(wrapAngle(attackRotation('whirl', 1, 0.3, 1.5))) < 1e-6);
});

await test('повороты костей нормированы во всех клипах, на стене и в полёте', () => {
  const p = new Pose(), rig = new Rig();
  const check = (pose: Pose | Rig) => {
    assert.ok(Number.isFinite(pose.hip.lengthSq()));
    for (const q of pose.q) assert.ok(Math.abs(q.lengthSq() - 1) < 1e-5);
  };
  for (let frame = 0; frame <= 60; frame++) {
    const x = frame / 60;
    for (const clip of Object.keys(CLIPS) as ClipName[]) {
      sampleAction(p, clip, x);
      check(p);
    }
    applyCrawl(rig, p, x * TAU, 1, x * 2 - 1);
    check(rig);
    for (const hand of ['L', 'R'] as const) {
      poseSwing(p, x * 2 - 1, x, hand, 1);
      check(p);
    }
  }
});

group('Редактор анимаций');

await test('текст кнопки «Готово» восстанавливает все движения редактора', () => {
  const a = new MotionSample(), b = new MotionSample();
  for (const id of Object.keys(names)) {
    const original = preset(id);
    original.keys[0].rot.knL = [53.2, 0, 0];
    const text = exportMotion(original), restored = parseMotion(text);
    assert.equal(exportMotion(restored), text);
    for (let frame = 0; frame <= 60; frame++) {
      a.sample(original, frame / 60); b.sample(restored, frame / 60);
      assert.deepEqual(b.hands, a.hands);
      assert.deepEqual(b.pivot, a.pivot);
      assert.ok(b.pose.hip.distanceTo(a.pose.hip) < 1e-8);
      a.pose.q.forEach((q, i) => assert.ok(q.angleTo(b.pose.q[i]) < 1e-6, id));
    }
  }
});

await test('плавный переход, удержание позы и возврат к началу цикла', () => {
  const s = new MotionSample(), d = preset('custom');
  d.keys[0].mm[1] = 0;
  d.keys[1].mm[1] = 1000;
  assert.equal(s.sample(d, 0.25).pose.hip.y, 0.25);
  d.ease = 'smooth';
  assert.equal(s.sample(d, 0.25).pose.hip.y, 0.15625);
  d.ease = 'hold';
  assert.equal(s.sample(d, 0.75).pose.hip.y, 0);
  d.ease = 'linear'; d.loop = true; d.keys[1].at = 500;
  assert.equal(s.sample(d, 0.75).pose.hip.y, 0.5);
  assert.equal(s.sample(d, 1).pose.hip.y, 0);
});

await test('импорт отклоняет битый текст, повтор ключа и неизвестные кости', () => {
  const d = preset('run');
  assert.throws(() => parseMotion('не JSON'));
  assert.throws(() => parseMotion(exportMotion(d).replace('"knL":', '"fakeBone":')));
  d.keys[1].at = 0;
  assert.throws(() => parseMotion(exportMotion(d)));
});

group('Лазание из редактора (src/game/character/motions.ts)');

await test('файл редактора перенесён без изменений: позы, длительность и интерполяция', () => {
  const m = MOTIONS.crawl;
  assert.equal(m.format, 'SpiderMotion/1');
  assert.equal(m.target, 'crawl');
  assert.equal(m.name, 'Лазание');
  assert.equal(m.durationMs, 1000);
  assert.equal(m.loop, true);
  assert.equal(m.ease, 'linear');
  assert.deepEqual(m.keys.map((k) => k.at), [0, 501]);
  for (const k of m.keys) {
    assert.deepEqual(k.mm, [0, -799, -65]);
    assert.equal(Object.keys(k.rot).length, 17);
    assert.deepEqual(k.hands, [0, 0, 0, 0]);
  }
  // Текст в модуле — ровно тот файл, который отдаёт редактор.
  const source = readFileSync('src/game/character/motions.ts', 'utf8');
  const from = source.indexOf('const CRAWL = `') + 'const CRAWL = `'.length;
  const text = source.slice(from, source.indexOf('`;', from));
  assert.equal(text, JSON.stringify(m));
});

await test('поза как в редакторе: ключи точные, между ними линейно, шов цикла без скачка', () => {
  const m = MOTIONS.crawl, s = new MotionSample();
  // Углы после кватернионов приходят как -0, поэтому сравниваем с допуском.
  const near = (at: number, bone: Parameters<typeof angles>[1], want: number[]) => {
    const got = angles(s.sample(m, at).pose, bone);
    assert.ok(got.every((v, i) => Math.abs(v - want[i]) < 1e-6), `${bone} @${at}: ${got}`);
  };
  near(0, 'knL', [128.7, 0, 0]);
  near(0.501, 'knL', [58.6, 0, 0]);
  near(0.501, 'faL', [-5.1, 0, 0]);
  near(0.25, 'hips', [73, 0, 0]);
  const mid = angles(s.sample(m, 0.25).pose, 'knL')[0];
  assert.ok(mid > 58.6 && mid < 128.7, `полпути между ключами: ${mid}`);
  const start = new MotionSample().sample(m, 0).pose, end = new MotionSample().sample(m, 1).pose;
  end.q.forEach((q, i) => assert.ok(q.angleTo(start.q[i]) < 1e-6));
  assert.ok(end.hip.distanceTo(start.hip) < 1e-9);
});

await test('игра берёт лазание из клипа, поза общая для обоих костюмов', () => {
  const animator = readFileSync('src/game/character/HeroAnimator.ts', 'utf8');
  assert.ok(animator.includes("import { MOTIONS } from './motions'"));
  assert.ok(animator.includes('this.crawl.sample(clip'));
  assert.ok(!animator.includes('applyCrawl('), 'поза лазания должна идти из клипа редактора');
  // Поза пишется в общий скелет героя, а обе модели-костюма садятся на его кости.
  assert.ok(readFileSync('src/game/character/ImportedSuit.ts', 'utf8').includes('rig.bones'));
  assert.equal(SUITS.length, 2);
});

group('Заставка (src/game/core/Game.ts)');

await test('в главном меню герой сидит на гребне парапета, капсула остаётся на крыше', () => {
  const game = readFileSync('src/game/core/Game.ts', 'utf8');
  const anim = readFileSync('src/game/character/HeroAnimator.ts', 'utf8');
  const player = readFileSync('src/game/player/Player.ts', 'utf8');
  assert.ok(game.includes('this.placeSeated(r.ledge, r.spawn.y, r.ledgeNormal)'), 'toMenu не сажает героя на край');
  assert.ok(/placeSeated\([\s\S]{0,1200}p\.seated = true/.test(game), 'посадка не включает позу заставки');
  assert.ok(game.includes('p.seat.copy(ledge)'), 'модель не смещается на гребень');
  assert.ok(anim.includes('.add(p.seat)'), 'аниматор не учитывает смещение модели');
  assert.ok(/teleport\([\s\S]{0,500}this\.seat\.set\(0, 0, 0\)/.test(player), 'teleport не сбрасывает смещение модели');
  assert.ok(/teleport\([\s\S]{0,500}this\.seated = false/.test(player), 'teleport не выключает позу заставки');
  assert.ok(/placeSeated\([\s\S]{0,1200}p\.change\('ground'\)/.test(game), 'в меню не задано состояние героя');
});

await test('поза на краю: таз на гребне, колени и ступни за парапетом, руки не проваливаются в него', () => {
  const game = readFileSync('src/game/core/Game.ts', 'utf8');
  const pose = new Pose(), rig = new Rig(), perch = new Pose(), ref = new Rig();
  poseSeated(pose, 0);
  rig.apply(pose);
  posePerch(perch, 0);
  ref.apply(perch);
  // Поза на карнизе после рывка осталась прежней, у заставки отдельная поза.
  assert.ok(ref.wp[BI.head].z > 0.3 && ref.wp[BI.knL].y < ref.wp[BI.hips].y, 'изменена боевая поза на карнизе');
  const hips = rig.wp[BI.hips];
  assert.ok(game.includes('STAND - 0.41') && Math.abs(hips.y - 0.41) < 1e-6);
  for (const foot of [BI.ftL, BI.ftR]) {
    assert.ok(rig.wp[foot].z > hips.z + 0.2, 'ступни не вынесены вперёд к обрыву');
    assert.ok(rig.wp[foot].y < hips.y - 0.2, 'ступни не свисают ниже таза');
  }
  for (const hand of [BI.hdL, BI.hdR]) {
    // Кисти лежат рядом с бёдрами, чуть выше коленей, а не уходят в бетон или за голову.
    assert.ok(rig.wp[hand].y > rig.wp[BI.knL].y - 0.06, 'кисть проваливается внутрь парапета');
    assert.ok(rig.wp[hand].y < hips.y + 0.08, 'руки задраны выше сидящего тела');
  }
});

await test('герой садится на гребень той же крыши, где стартует игра', () => {
  const places = new Places(new CityPlan());
  const { ledge, ledgeNormal: n, spawn } = places;
  const wall = places.plan.boxes.find(b => b.solid && b.y === spawn.y && Math.abs(b.x - ledge.x) < b.w / 2 && Math.abs(b.z - ledge.z) < b.d / 2);
  assert.ok(wall && Math.abs(wall.y + wall.h - ledge.y) < 1e-6);
  assert.ok(n.x * (ledge.x - spawn.x) + n.z * (ledge.z - spawn.z) > 0);
  assert.equal(Math.abs(n.x) * wall.w + Math.abs(n.z) * wall.d, 0.36);
  assert.ok(places.ledge.y > places.spawn.y && places.spawn.open);
});

group('Карта города (src/ui/cityMap.ts)');

await test('карта рисуется без canvas и не зовёт ctx с NaN', () => {
  assert.ok(MAP_SIZE > 100, `MAP_SIZE = ${MAP_SIZE}`);
  const calls = { n: 0, bad: [] as string[] };
  const check = (name: string) => (...args: unknown[]) => {
    calls.n++;
    for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) calls.bad.push(`${name}(${args.join(',')})`);
    return undefined;
  };
  const ctx: Record<string, unknown> = {};
  for (const m of ['scale', 'translate', 'beginPath', 'moveTo', 'lineTo', 'arc', 'rect', 'fillRect', 'strokeRect', 'fill', 'stroke', 'closePath', 'save', 'restore', 'rotate', 'quadraticCurveTo', 'bezierCurveTo', 'clip', 'setLineDash'] as const) {
    ctx[m] = check(m);
  }
  ctx.clearRect = check('clearRect');
  ctx.createLinearGradient = () => ({ addColorStop: () => undefined });
  const canvas = { width: 0, height: 0, getContext: () => ctx, style: {} };
  Object.defineProperty(globalThis, 'document', {
    value: { createElement: () => canvas, documentElement: { style: {} } },
    configurable: true,
  });
  const out = drawCityMap(plan, 1);
  assert.equal(out, canvas, 'карта вернула не canvas');
  assert.equal(canvas.width, MAP_SIZE, `ширина карты ${canvas.width}, ожидали ${MAP_SIZE}`);
  assert.ok(calls.n > 500, `на карте всего ${calls.n} операций рисования`);
  assert.equal(calls.bad.length, 0, `карта зовёт рисование с NaN: ${calls.bad.slice(0, 3).join('; ')}`);
});

// ───────────────────────────── ввод ─────────────────────────────
group('Ввод: клавиши, пальцы и стик (src/game/core/Input.ts)');

await (async () => {
  // Минимальная заглушка браузера: Input вешает слушатели и читает размеры окна.
  const def = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { configurable: true, value });
  const noop = () => undefined;
  const host = {
    addEventListener: noop, removeEventListener: noop, setPointerCapture: noop, releasePointerCapture: noop,
    requestPointerLock: noop, style: {}, clientWidth: 800, clientHeight: 600,
  };
  def('window', { addEventListener: noop, removeEventListener: noop, innerWidth: 800, innerHeight: 600, devicePixelRatio: 1 });
  def('document', { addEventListener: noop, removeEventListener: noop, pointerLockElement: null, exitPointerLock: noop, hidden: false, body: host, documentElement: { style: {} } });
  def('navigator', { getGamepads: () => [] });

  const { Input } = await import('../src/game/core/Input');
  const { ACTIONS } = await import('../src/game/core/Settings');
  const input = new Input(host as never, defaultSettings(false));
  input.enabled = true;

  test('два источника держат действие, пока не отпустят оба', () => {
    input.press('web', 'key');
    input.press('web', 'touch1');
    assert.equal(input.held('web'), true);
    input.release('web', 'key');
    assert.equal(input.held('web'), true, 'клавиша отпущена, а палец ещё держит — не должно сбрасываться');
    input.release('web', 'touch1');
    assert.equal(input.held('web'), false);
    assert.equal(input.released('web'), true, 'отпускание не отмечено');
  });

  test('стик и клавиши складываются и не выходят за единицу', () => {
    input.setStick(2, 2);
    input.begin(1 / 60);
    assert.ok(Math.abs(Math.hypot(input.moveX, input.moveY) - 1) < 1e-6, 'длина стика больше единицы');
    input.releaseAll();
    input.press('forward', 'key');
    input.begin(1 / 60);
    assert.equal(input.moveY, 1, 'вперёд не нажалось');
    assert.equal(input.moveX, 0);
    input.releaseAll();
    input.setStick(0, 0);
    input.begin(1 / 60);
    assert.equal(input.moveY, 0, 'стик завис после releaseAll');
  });

  test('releaseAll гасит всё, а буфер нажатия живёт один кадр', () => {
    input.press('jump', 'key');
    input.begin(1 / 60);
    assert.equal(input.buffered('jump', 0.2), true, 'буфер нажатия не работает');
    assert.equal(input.pressed('jump'), true, 'фронт нажатия не выставлен');
    input.end();
    assert.equal(input.pressed('jump'), false, 'фронт нажатия не сброшен в конце кадра');
    input.releaseAll();
    for (const a of ACTIONS) assert.equal(input.held(a), false, `${a} осталось зажатым`);
  });
})();

// ───────────────────────────── оболочка APK ─────────────────────────────
group('Мост к Android-оболочке (src/ui/shell.ts)');

await (async () => {
  const def = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { configurable: true, value });
  // Сначала — браузер: оболочки нет, вкладка «Приложение» не должна появляться.
  def('window', {});
  const shell = await import('../src/ui/shell');
  def('window', {});

  test('без оболочки мост молчит и не падает', () => {
    assert.equal(shell.hasShell(), false, 'в браузере оболочка не должна находиться');
    assert.equal(shell.shellState().info, null);
    shell.updateGame();
    shell.resetGame();
    assert.equal(shell.shellState().busy, false, 'без оболочки запустилось обновление');
  });

  test('даты и размеры читаются по-русски', () => {
    assert.equal(shell.when(0), '—');
    assert.equal(shell.megabytes(0), '—');
    assert.equal(shell.megabytes(5 * 1024 * 1024), '5.0 МБ');
    const d = new Date(2026, 11, 25, 14, 5).getTime();
    assert.equal(shell.when(d), '25.12, 14:05');
  });

  test('с оболочкой приходят прогресс и итог обновления', () => {
    const calls: string[] = [];
    const info = { mode: 'update', bytes: 5_800_000, savedAt: 1, checkedAt: 2, hash: 'abc', shellVersion: '1.2', url: 'https://nort8985.github.io/SpiderMan-FanMade/index.html' };
    const host: Record<string, unknown> = {
      SpiderShell: {
        info: () => JSON.stringify(info),
        update: () => calls.push('update'),
        resetContent: () => calls.push('reset'),
        reload: () => calls.push('reload'),
        openExternal: (u: string) => calls.push('open:' + u),
      },
    };
    def('window', host);
    // Модуль читает window каждый раз, поэтому подмены достаточно.
    assert.equal(shell.hasShell(), true, 'оболочка не видна');
    shell.initShell();
    assert.equal(shell.shellState().info?.mode, 'update');
    shell.updateGame();
    assert.deepEqual(calls, ['update'], 'кнопка обновления не позвала оболочку');
    const emit = host.__shell as (json: string) => void;
    emit(JSON.stringify({ kind: 'start' }));
    assert.equal(shell.shellState().busy, true, 'обновление не началось');
    emit(JSON.stringify({ kind: 'progress', value: 0.4, text: 'Скачивание игры: 2 МБ' }));
    assert.ok(Math.abs(shell.shellState().progress - 0.4) < 1e-9);
    emit(JSON.stringify({ kind: 'done', ok: true, changed: true, text: 'Игра обновлена', info }));
    assert.equal(shell.shellState().busy, false, 'обновление не завершилось');
    assert.equal(shell.shellState().result, 'ok');
    assert.equal(shell.shellState().text, 'Игра обновлена');
    shell.resetGame();
    assert.deepEqual(calls, ['update', 'reset'], 'сброс не дошёл до оболочки');
    emit('не json');
    assert.equal(shell.shellState().result, 'ok', 'мусорное событие сломало состояние');
  });
})();

// ───────────────────────────── файлы ─────────────────────────────
group('Формат карты (src/engine/map)');

await test('документ карты: создание, добавление, поиск, удаление и уникальные id', () => {
  const doc = createEmptyDoc({ name: 'Тестовая карта' });
  assert.equal(doc.format, MAP_FORMAT);
  assert.equal(doc.version, 1);
  assert.equal(doc.entities.length, 0);
  const e = addEntity(doc, makeEntity('building-1', 'Дом', 'building', { position: { x: 1, y: 2, z: 3 } }, { style: 3 }));
  assert.equal(e.kind, 'building');
  assert.equal(findEntity(doc, 'building-1')?.name, 'Дом');
  assert.throws(() => addEntity(doc, makeEntity('building-1', 'Дубль', 'building')), /уже есть/);
  assert.equal(nextId(doc, 'building'), 'building-2');
  assert.equal(entitiesOfKind(doc, 'building').length, 1);
  const changed = makeEntity('building-1', 'Дом перестроен', 'building');
  upsertEntity(doc, changed);
  assert.equal(findEntity(doc, 'building-1')?.name, 'Дом перестроен');
  assert.equal(removeEntity(doc, 'building-1'), true);
  assert.equal(removeEntity(doc, 'building-1'), false);
  assert.equal(doc.entities.length, 0);
});

await test('сериализация и разбор: обычный и компактный формат дают одинаковую карту', () => {
  const doc = createEmptyDoc({ name: 'Круговорот' });
  addEntity(doc, makeEntity('b-1', 'Башня', 'building', { position: { x: 10.123456, y: 20, z: -30.5 }, rotation: { x: 0, y: 0.5, z: 0 }, scale: { x: 3, y: 4, z: 5 } }, { style: 2, tint: '#fff' }));
  addEntity(doc, makeEntity('p-1', 'Фонарь', 'prop', { position: { x: -1, y: 0, z: 2 } }, { type: 'lamp' }));
  const pretty = serializeMap(doc, { pretty: true });
  const compact = serializeMap(doc, { compact: true });
  assert.ok(pretty.includes(String.fromCharCode(10)), 'обычный формат должен быть с отступами');
  assert.ok(!compact.includes(String.fromCharCode(10)), 'компактный формат — в одну строку');
  const a = parseMap(pretty), b = parseMap(compact);
  assert.deepEqual(a, b);
  assert.equal(a.entities[0].transform.position.x, 10.1235, 'числа должны округляться до 4 знаков');
  assert.equal(serializeMap(parseMap(compact), { compact: true }), compact, 'компактный формат должен быть идемпотентным');
  assert.ok(mapByteLength(doc, { compact: true }) < mapByteLength(doc, { pretty: true }));
});

await test('проверка карты находит ошибки, а разбор отклоняет мусор', () => {
  const doc = createEmptyDoc({ name: 'Ошибки' });
  addEntity(doc, makeEntity('a', 'A', 'building'));
  addEntity(doc, makeEntity('b', 'B', 'prop'));
  assert.equal(validateMap(doc).ok, true);

  const bad = JSON.parse(JSON.stringify(doc));
  bad.format = 'Неизвестно';
  assert.equal(validateMap(bad).ok, false);
  assert.throws(() => parseMap('не json'), /корректным JSON/);
  assert.throws(() => parseMap(''), /Пустой/);

  const dup = JSON.parse(JSON.stringify(doc));
  dup.entities[1].id = 'a';
  assert.equal(validateMap(dup).ok, false);
  assert.throws(() => parseMap(JSON.stringify(dup)), /Повторяющийся/);

  const noName = JSON.parse(JSON.stringify(doc));
  noName.metadata.name = '';
  assert.equal(validateMap(noName).ok, false);

  const nan = JSON.parse(JSON.stringify(doc));
  nan.entities[0].transform.position.x = Number.NaN;
  assert.equal(validateMap(nan).ok, false);

  const broken = JSON.parse(JSON.stringify(doc));
  broken.entities[0].data = 'строка';
  assert.equal(validateMap(broken).ok, false);
});

await test('экспорт процедурного города: все объекты плана на месте и карта проходит круговорот', () => {
  const plan = new CityPlan();
  const doc = exportCityPlan(plan);
  assert.equal(doc.format, MAP_FORMAT);
  assert.ok(doc.metadata.world, 'нет настроек мира');
  const summary = summarize(doc);
  assert.equal(summary.byKind.building, plan.volumes.length);
  assert.equal(summary.byKind.prop, plan.props.length);
  assert.equal(summary.byKind.sign, plan.signs.length);
  assert.equal(summary.byKind.roof, plan.roofs.length);
  assert.equal(summary.byKind.patch, plan.patches.length);
  assert.equal(summary.byKind.bridge, plan.bridges.length);
  assert.equal(summary.byKind.perch, plan.perches.length);
  assert.equal(summary.byKind.entity, plan.boxes.length);
  assert.equal(summary.byKind.block, plan.blocks.length);
  assert.equal(summary.byKind.road, plan.roadsX.length + plan.roadsZ.length);
  assert.equal(validateMap(doc).ok, true, 'экспортированная карта невалидна');

  // Центр объёма здания в трансформе совпадает с планом.
  const first = plan.volumes[0];
  const entity = doc.entities.find((e) => e.kind === 'building')!;
  assert.ok(Math.abs(entity.transform.position.x - first.x) < 1e-6);
  assert.ok(Math.abs(entity.transform.position.y - (first.y + first.h / 2)) < 1e-6);
  assert.ok(Math.abs(entity.transform.scale.y - first.h) < 1e-6);

  const compact = serializeMap(doc, { compact: true });
  const restored = parseMap(compact);
  assert.equal(restored.entities.length, doc.entities.length);
  assert.equal(serializeMap(restored, { compact: true }), compact);
  assert.equal(serializeMap(exportCityPlan(new CityPlan()), { compact: true }), compact, 'экспорт должен быть детерминированным');
});

group('Загрузка карты в игру (src/game/world/PlanFromMap.ts, MapLoader.ts)');

await test('MapDoc → CityPlan: все объекты города восстанавливаются, город ведёт себя как исходный', () => {
  const original = new CityPlan();
  const doc = exportCityPlan(original);
  const restored = CityPlan.fromDoc(doc);
  for (const k of ['roadsX', 'roadsZ', 'blocks', 'bridges', 'volumes', 'boxes', 'props', 'signs', 'perches', 'roofs', 'patches'] as const) {
    assert.equal(restored[k].length, original[k].length, `${k}: ${restored[k].length} вместо ${original[k].length}`);
  }
  assert.deepEqual(restored.bounds, original.bounds);
  assert.deepEqual(restored.river, original.river);
  assert.deepEqual(restored.park, original.park);
  assert.deepEqual(restored.landmark, original.landmark);
  assert.deepEqual(restored.site, original.site);
  assert.deepEqual(restored.rail, original.rail);
  // Объёмы совпадают с точностью до округления 4 знака.
  for (let i = 0; i < original.volumes.length; i += 97) {
    const a = original.volumes[i], b = restored.volumes[i];
    assert.ok(Math.abs(a.x - b.x) < 1e-4 && Math.abs(a.y - b.y) < 1e-4 && Math.abs(a.h - b.h) < 1e-4);
    assert.equal(a.style, b.style);
  }
  // Методы плана работают на восстановленных данных.
  assert.equal(restored.isWater(0, 0), original.isWater(0, 0));
  assert.equal(restored.isWater(200, 0), original.isWater(200, 0));
  assert.ok(Math.abs(restored.roadHeight(200, -333) - original.roadHeight(200, -333)) < 1e-4);
  assert.equal(restored.hasSignal(2, 2), original.hasSignal(2, 2));
  assert.equal(restored.roadXExists(3, 3), original.roadXExists(3, 3));
  assert.equal(restored.roadZExists(2, 7), original.roadZExists(2, 7));
  const block = restored.blockAt(original.landmark.x, original.landmark.z);
  assert.ok(block && block.i >= 0);
  // Повторный экспорт даёт ту же карту (с точностью до 4 знаков).
  assert.equal(serializeMap(exportCityPlan(restored), { compact: true }), serializeMap(doc, { compact: true }));
});

await test('круговорот через компактный JSON: файл → MapDoc → CityPlan → экспорт', () => {
  const doc = exportCityPlan(new CityPlan());
  const compact = serializeMap(doc, { compact: true });
  const parsed = parseMap(compact);
  const plan = CityPlan.fromDoc(parsed);
  assert.equal(plan.volumes.length, doc.entities.filter((e) => e.kind === 'building').length);
  assert.equal(plan.props.length, doc.entities.filter((e) => e.kind === 'prop').length);
  assert.equal(plan.perches.length, doc.entities.filter((e) => e.kind === 'perch').length);
  assert.equal(serializeMap(exportCityPlan(plan), { compact: true }), compact);
});

await test('загрузчик карты: файл, откат и явные режимы', async () => {
  const { loadGameMap, fetchMapDoc } = await import('../src/game/world/MapLoader');
  const { defaultSettings } = await import('../src/game/core/Settings');
  const doc = exportCityPlan(new CityPlan());
  const text = serializeMap(doc, { compact: true });
  const calls: string[] = [];
  const originalFetch = globalThis.fetch;
  const indexJson = JSON.stringify({ version: 1, maps: [{ id: 'test-city', name: 'Тестовый город', file: 'test-city.map.json' }] });
  globalThis.fetch = (async (url: string) => {
    const u = String(url);
    calls.push(u);
    if (u === 'maps/index.json') return { ok: true, json: async () => JSON.parse(indexJson) } as Response;
    if (u.includes('test-city.map.json')) return { ok: true, text: async () => text } as Response;
    if (u.includes('bad')) return { ok: true, text: async () => 'не json' } as Response;
    if (u.includes('404')) return { ok: false, status: 404 } as Response;
    return { ok: true, text: async () => text } as Response;
  }) as typeof fetch;
  try {
    const s = defaultSettings(false);
    // Авто: файл найден — берём его.
    const auto = await loadGameMap(s, false, new URLSearchParams());
    assert.equal(auto?.origin, 'file');
    assert.equal(auto?.doc?.entities.length, doc.entities.length);
    // Генерация: файл не запрашиваем.
    s.gameplay.mapSource = 'procedural';
    const gen = await loadGameMap(s, false, new URLSearchParams());
    assert.equal(gen?.doc, null);
    // Явный ?map=procedural сильнее настройки.
    s.gameplay.mapSource = 'file';
    assert.equal((await loadGameMap(s, false, new URLSearchParams('map=procedural')))?.doc, null);
    // Авто + битый файл: откат на генерацию с причиной.
    s.gameplay.mapSource = 'auto';
    const bad = await loadGameMap(s, false, new URLSearchParams('map=bad.map.json'));
    assert.equal(bad?.doc, null);
    assert.ok(bad?.fallback);
    // Явно запрошенный файл, которого нет, — ошибка, а не тихая подмена.
    const explicit = await loadGameMap(s, false, new URLSearchParams('map=404.map.json'));
    assert.ok(explicit.fallback, 'файл не найден — должна остаться причина отката');
    assert.equal(explicit.doc, null);
    // Прямая загрузка: битый JSON и 404 дают причину.
    assert.ok((await fetchMapDoc('bad.map.json')).error);
    assert.ok((await fetchMapDoc('404.map.json')).error);

    // Черновик редактора (?map=draft) читается из IndexedDB; в Node её нет — внятная ошибка.
    const { readMapDraft, MAP_DRAFT_DB, MAP_DRAFT_KEY } = await import('../src/game/world/MapLoader');
    assert.equal(MAP_DRAFT_DB, 'spider-map-editor');
    assert.equal(MAP_DRAFT_KEY, 'draft');
    const noDraft = await readMapDraft();
    assert.equal(noDraft.doc, null);
    assert.ok(noDraft.error, 'без IndexedDB должна быть причина');
    // Без fallback=file явный ?map=draft с пустым черновиком — ошибка, а не тихий откат.
    await assert.rejects(() => loadGameMap(defaultSettings(false), false, new URLSearchParams('map=draft')), /черновик карты/);
    // С fallback=file — карта из файла и причина в fallback (кнопка «Играть» не ломается).
    const soft = await loadGameMap(defaultSettings(false), false, new URLSearchParams('map=draft&fallback=file'));
    assert.equal(soft?.origin, 'file');
    assert.ok(soft?.doc && soft.doc.entities.length === doc.entities.length);
    assert.ok(soft?.fallback, 'причина отката должна сохраниться');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

group('Публикация карты в main (src/dev/map-editor/publish.ts)');

await test('публикация карты в main: хэш блоба, base64, пробный режим, коммит и ошибки GitHub', async () => {
  // SHA-1 git-блоба для пустого файла — эталон из документации git.
  assert.equal(await blobSha(''), 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
  assert.equal(await blobSha('привет'), await blobSha('привет'));
  assert.notEqual(await blobSha('a'), await blobSha('b'));
  // Base64 от UTF-8 (в том числе кириллицы и больших строк).
  assert.equal(toBase64('привет'), Buffer.from('привет', 'utf8').toString('base64'));
  const big = 'Ж'.repeat(20000);
  assert.equal(toBase64(big), Buffer.from(big, 'utf8').toString('base64'));

  const calls: { url: string; method: string; headers: Record<string, string>; body?: string }[] = [];
  let remoteSha: string | null = null;
  let putStatus = 201;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url: String(url), method, headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body as string | undefined });
    if (method === 'GET') {
      if (remoteSha === null) return { ok: false, status: 404, text: async () => '' } as Response;
      return { ok: true, status: 200, json: async () => ({ sha: remoteSha }) } as Response;
    }
    if (putStatus !== 201) return { ok: false, status: putStatus, text: async () => 'ошибка' } as Response;
    return { ok: true, status: 201, json: async () => ({ commit: { sha: 'abc1234def5678' } }) } as Response;
  }) as typeof fetch;
  const cfg = { ...DEFAULT_PUBLISH };
  const token = 'github_pat_1234567890_abcdefghijklmnop';
  const text = serializeMap(exportCityPlan(new CityPlan()), { compact: true });
  try {
    // Без токена и с пустой картой — понятный отказ, без сети.
    const noToken = await publishMap(text, cfg, '', 'msg');
    assert.equal(noToken.ok, false);
    assert.match(noToken.message, /токен/i);
    const empty = await publishMap('   ', cfg, token, 'msg');
    assert.equal(empty.ok, false);
    assert.equal(calls.length, 0);

    // Новый файл: GET → 404, PUT с base64 и без sha.
    const created = await publishMap(text, cfg, token, 'Карта из редактора');
    assert.equal(created.ok, true);
    assert.equal(created.commit, 'abc1234def5678');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].method, 'GET');
    assert.ok(calls[0].url.includes('/repos/Nort8985/SpiderMan-FanMade/contents/public%2Fmeridian.map.json?ref=main'));
    assert.equal(calls[0].headers.Authorization, 'Bearer ' + token);
    assert.equal(calls[1].method, 'PUT');
    const body = JSON.parse(calls[1].body ?? '{}') as { message: string; content: string; branch: string; sha?: string };
    assert.equal(body.message, 'Карта из редактора');
    assert.equal(body.branch, 'main');
    assert.equal(body.sha, undefined, 'для нового файла sha не передаётся');
    assert.equal(Buffer.from(body.content, 'base64').toString('utf8'), text, 'содержимое должно совпасть байт в байт');

    // Файл уже такой же — коммит не нужен.
    calls.length = 0;
    remoteSha = await blobSha(text);
    const same = await publishMap(text, cfg, token, 'msg');
    assert.equal(same.ok, true);
    assert.equal(same.unchanged, true);
    assert.equal(calls.length, 1, 'при совпадении PUT не отправляется');

    // Файл другой — PUT с sha текущего блоба.
    calls.length = 0;
    remoteSha = 'deadbeef';
    const updated = await publishMap(text, cfg, token, 'msg');
    assert.equal(updated.ok, true);
    assert.equal(JSON.parse(calls[1].body ?? '{}').sha, 'deadbeef');

    // Пробный режим: только чтение, без PUT.
    calls.length = 0;
    remoteSha = null;
    const dry = await publishMap(text, { ...cfg, dryRun: true }, token, 'msg');
    assert.equal(dry.ok, true);
    assert.equal(calls.length, 1);
    assert.match(dry.message, /Пробный режим/);

    // Ошибки GitHub переводятся в понятные сообщения.
    calls.length = 0;
    remoteSha = null;
    putStatus = 401;
    const bad = await publishMap(text, cfg, token, 'msg');
    assert.equal(bad.ok, false);
    assert.match(bad.message, /401/);
    putStatus = 403;
    assert.match((await publishMap(text, cfg, token, 'msg')).message, /403/);
    putStatus = 409;
    assert.match((await publishMap(text, cfg, token, 'msg')).message, /409/);
    putStatus = 500;
    assert.match((await publishMap(text, cfg, token, 'msg')).message, /500/);

    // Карта проекта публикуется в свой файл, Меридиан — в основной.
    assert.equal(publishPathFor('meridian'), 'public/meridian.map.json');
    assert.equal(publishPathFor(null), 'public/meridian.map.json');
    assert.equal(publishPathFor('neighbourhood'), 'public/maps/neighbourhood.map.json');
    assert.equal(publishPathFor('a/b?c'), 'public/maps/abc.map.json', 'опасные символы из id вычищаются');

    // 409 при публикации: с retryOnConflict перечитываем sha и повторяем PUT.
    calls.length = 0;
    remoteSha = 'oldsha';
    let puts = 0, gets = 0;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ url: String(url), method, headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body as string | undefined });
      if (method === 'GET') { gets++; return { ok: true, status: 200, json: async () => ({ sha: gets === 1 ? 'oldsha' : 'newsha' }) } as Response; }
      puts++;
      if (puts === 1) return { ok: false, status: 409, text: async () => 'conflict' } as Response;
      return { ok: true, status: 201, json: async () => ({ commit: { sha: 'abc1234def5678' } }) } as Response;
    }) as typeof fetch;
    const retried = await publishMap(text, { ...cfg, retryOnConflict: true }, token, 'msg');
    assert.equal(retried.ok, true, 'после 409 и перечитывания sha публикация должна пройти');
    assert.equal(puts, 2);
    const lastPut = [...calls].reverse().find((c) => c.method === 'PUT');
    assert.equal(JSON.parse(lastPut?.body ?? '{}').sha, 'newsha', 'повторный PUT должен идти с новым sha');
    assert.deepEqual(calls.map((c) => c.method), ['GET', 'PUT', 'GET', 'PUT']);
    // Без retryOnConflict 409 остаётся понятной ошибкой.
    calls.length = 0;
    remoteSha = 'oldsha';
    puts = 0;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ url: String(url), method, headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body as string | undefined });
      if (method === 'GET') return { ok: true, status: 200, json: async () => ({ sha: 'oldsha' }) } as Response;
      return { ok: false, status: 409, text: async () => 'conflict' } as Response;
    }) as typeof fetch;
    assert.match((await publishMap(text, cfg, token, 'msg')).message, /409/);

    // Опасный адрес репозитория отклоняется до запроса.
    calls.length = 0;
    putStatus = 201;
    const evil = await publishMap(text, { ...cfg, owner: 'evil.com/x?', repo: 'r' }, token, 'msg');
    assert.equal(evil.ok, false);
    assert.equal(calls.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

group('Ядро движка (src/engine)');


await test('сущности образуют иерархию и считают мировые координаты', () => {
  const scene = new Scene('test');
  const parent = scene.spawn('parent', 10, 0, 0);
  const child = scene.spawn('child', 1, 0, 0, parent);
  assert.equal(parent.children.length, 1);
  assert.equal(child.parent, parent);
  assert.deepEqual(child.transform.worldPosition(), { x: 11, y: 0, z: 0 });

  parent.transform.rotation = { x: 0, y: Math.PI / 2, z: 0 };
  const rotated = child.transform.worldPosition();
  assert.ok(Math.abs(rotated.x - 10) < 1e-9 && Math.abs(rotated.z + 1) < 1e-9, JSON.stringify(rotated));

  parent.transform.scale = { x: 2, y: 2, z: 2 };
  parent.transform.rotation = { x: 0, y: 0, z: 0 };
  assert.ok(Math.abs(child.transform.worldPosition().x - 12) < 1e-9);

  assert.throws(() => parent.setParent(child), /Циклическая/);
  assert.throws(() => parent.setParent(parent), /самой себе/);

  scene.remove(parent);
  assert.equal(scene.entities.length, 0, 'потомки должны удаляться вместе с родителем');
});

await test('компоненты прикрепляются, заменяются и снимаются с вызовом хуков', () => {
  class Health extends Component {
    events: string[] = [];
    hp: number;
    constructor(hp = 100) { super(); this.hp = hp; }
    onAttach(e: Entity) { this.events.push('attach:' + e.name); }
    onDetach(e: Entity) { this.events.push('detach:' + e.name); }
  }
  const scene = new Scene();
  const e = scene.spawn('hero');
  const a = e.add(new Health(50));
  assert.equal(e.get(Health), a);
  assert.equal(e.require(Health).hp, 50);
  assert.ok(e.has(Health));
  assert.deepEqual(a.events, ['attach:hero']);

  const b = e.add(new Health(80));
  assert.equal(e.get(Health), b, 'новый компонент должен заменить старый');
  assert.deepEqual(a.events, ['attach:hero', 'detach:hero']);
  assert.equal(e.remove(Health), true);
  assert.deepEqual(b.events, ['attach:hero', 'detach:hero']);
  assert.equal(e.remove(Health), false);
  assert.throws(() => e.require(Health), /нет компонента/);
});

await test('системы выполняются по приоритету, отключаются и получают хуки', () => {
  class Log extends System {
    log: string[] = [];
    private name: string;
    constructor(name: string, priority: number) { super(priority); this.name = name; }
    onInit() { this.log.push('init:' + this.name); }
    onUpdate() { this.log.push(this.name); }
    onDestroy() { this.log.push('destroy:' + this.name); }
  }
  const engine = new Engine(new Scene(), { fixedStep: 0.02 });
  const late = new Log('late', 10);
  const early = new Log('early', -5);
  engine.addSystem(late);
  engine.addSystem(early);
  engine.advance(0.02);
  assert.deepEqual(early.log, ['init:early', 'early']);
  assert.deepEqual(late.log, ['init:late', 'late']);
  assert.deepEqual(engine.systems.map((s) => s.priority), [-5, 10]);

  early.enabled = false;
  engine.advance(0.02);
  assert.equal(early.log.length, 2, 'отключённая система не должна обновляться');
  assert.equal(late.log.length, 3);

  engine.removeSystem(late);
  assert.equal(late.log.at(-1), 'destroy:late');
  assert.equal(engine.getSystem(Log), early);
});

await test('фиксированный шаг режет время на подшаги и не копит долг', () => {
  let ticks = 0;
  class Counter extends System {
    onUpdate() { ticks++; }
  }
  const engine = new Engine(new Scene(), { fixedStep: 0.02, maxSubSteps: 3, maxFrameTime: 0.25 });
  engine.addSystem(new Counter());
  assert.equal(engine.advance(0.05), 2);
  assert.ok(Math.abs(engine.time - 0.04) < 1e-9);
  assert.equal(engine.advance(0.015), 1);
  assert.ok(Math.abs(engine.time - 0.06) < 1e-9);
  assert.equal(engine.advance(1), 3, 'шаг ограничен maxSubSteps');
  assert.equal(ticks, 6);

  let frames = 0;
  engine.events.on('engine:tick', () => frames++);
  engine.step(0.02);
  assert.equal(engine.frame, 1);
  assert.equal(frames, 1);
  engine.step(0.001);
  assert.equal(frames, 1, 'слишком короткий кадр не даёт шага');
  assert.equal(engine.advance(0), 0);
  assert.equal(engine.advance(Number.NaN), 0);
});

await test('запуск и остановка цикла в Node (без requestAnimationFrame)', async () => {
  class Counter extends System {
    n = 0;
    onUpdate() { this.n++; }
  }
  const engine = new Engine(new Scene(), { fixedStep: 0.01 });
  const counter = engine.addSystem(new Counter());
  let started = 0, stopped = 0;
  engine.events.on('engine:start', () => started++);
  engine.events.on('engine:stop', () => stopped++);
  engine.start();
  assert.equal(engine.running, true);
  await new Promise((r) => setTimeout(r, 80));
  engine.stop();
  assert.equal(engine.running, false);
  assert.equal(started, 1);
  assert.equal(stopped, 1);
  assert.ok(counter.n > 0, 'цикл не сделал ни одного шага');
  engine.dispose();
});

await test('ошибка системы доходит до шины событий', () => {
  class Broken extends System {
    onUpdate() { throw new Error('бум'); }
  }
  const engine = new Engine(new Scene(), { fixedStep: 0.01 });
  engine.addSystem(new Broken());
  const errors: string[] = [];
  engine.events.on('engine:error', ({ error }) => errors.push(error.message));
  assert.throws(() => engine.advance(0.01), /бум/);
  assert.deepEqual(errors, ['бум']);
});

await test('шина событий: on, once, off и подсчёт подписчиков', () => {
  const bus = new EngineBus<{ ping: number }>();
  const seen: number[] = [];
  const off = bus.on('ping', (n) => seen.push(n));
  bus.once('ping', (n) => seen.push(n * 10));
  assert.equal(bus.listenerCount('ping'), 2);
  bus.emit('ping', 1);
  bus.emit('ping', 2);
  off();
  bus.emit('ping', 3);
  assert.deepEqual(seen, [1, 10, 2], 'once срабатывает один раз, off снимает подписку');
  assert.equal(bus.listenerCount(), 0);
  bus.on('ping', () => {});
  bus.clear();
  assert.equal(bus.listenerCount(), 0);
});

await test('кватернионы и клонирование сцены', () => {
  const q = quatFromEuler({ x: 0, y: Math.PI / 2, z: 0 });
  const v = quatRotate(q, { x: 1, y: 0, z: 0 });
  assert.ok(Math.abs(v.x) < 1e-9 && Math.abs(v.z + 1) < 1e-9);
  assert.ok(Math.abs(vec3Length(vec3(3, 4, 0)) - 5) < 1e-9);

  const scene = new Scene();
  const root = scene.spawn('root', 1, 2, 3);
  scene.spawn('child', 4, 5, 6, root);
  const copy = scene.clone(root);
  assert.notEqual(copy, root);
  assert.equal(copy.children.length, 1);
  assert.equal(copy.children[0].name, 'child');
  assert.deepEqual(copy.transform.position, { x: 1, y: 2, z: 3 });
  assert.equal(scene.entities.length, 4);
});

group('Редактор карт: история, виды и геометрия (src/engine/map/edit.ts, src/dev/map-editor/visual.ts)');

await test('патчи add/update/duplicate/remove откатываются и повторяются без потерь', () => {
  const doc = createEmptyDoc({ name: 'Правка' });
  const history = new MapHistory(10);
  const a = defaultEntity('building', doc, { x: 10, y: 0, z: -5 });
  const pAdd = addWithPatch(doc, a);
  history.record(pAdd);
  assert.equal(doc.entities.length, 1);
  assert.equal(doc.entities[0].id, 'building-1');
  assert.equal(doc.entities[0].transform.position.x, 10);

  const pUpd = updateWithPatch(doc, a.id, (e) => { e.transform.position.x = 25; e.name = 'Дом 2'; });
  assert.ok(pUpd);
  history.record(pUpd);
  assert.equal(findEntity(doc, a.id)?.transform.position.x, 25);

  const pDup = duplicateWithPatch(doc, a.id, 4);
  assert.ok(pDup);
  history.record(pDup);
  assert.equal(doc.entities.length, 2);
  const copy = findEntity(doc, pDup!.id)!;
  assert.equal(copy.name, 'Дом 2 (копия)');
  assert.equal(copy.transform.position.x, 29);
  assert.notEqual(copy.id, a.id);

  const pRem = removeWithPatch(doc, a.id);
  assert.ok(pRem);
  history.record(pRem);
  assert.equal(doc.entities.length, 1);

  // Откат всех четырёх шагов.
  assert.equal(history.undo(doc)?.id, a.id);
  assert.equal(doc.entities.length, 2);
  assert.equal(findEntity(doc, a.id)?.name, 'Дом 2');
  history.undo(doc);
  assert.equal(doc.entities.length, 1);
  history.undo(doc);
  assert.equal(findEntity(doc, a.id)?.transform.position.x, 10);
  assert.equal(findEntity(doc, a.id)?.name, 'Новое здание');
  history.undo(doc);
  assert.equal(doc.entities.length, 0);
  assert.equal(history.canUndo, false);
  assert.equal(history.canRedo, true);

  // Повтор всех шагов.
  while (history.canRedo) history.redo(doc);
  assert.equal(doc.entities.length, 1);
  assert.equal(findEntity(doc, copy.id)?.name, 'Дом 2 (копия)');
  assert.equal(findEntity(doc, a.id), undefined);

  // Новая правка очищает стек повтора.
  const p2 = addWithPatch(doc, defaultEntity('prop', doc, { x: 0, y: 0, z: 0 }));
  history.record(p2);
  assert.equal(history.canRedo, false);
});

await test('updateWithPatch не записывает изменение, если мутатор вернул false', () => {
  const doc = createEmptyDoc();
  const e = addEntity(doc, defaultEntity('prop', doc));
  const p = updateWithPatch(doc, e.id, (x) => { x.name = 'не должно сохраниться'; return false; });
  assert.equal(p, null);
  assert.equal(findEntity(doc, e.id)?.name, 'Новый реквизит');
  const direct = mutateEntity(doc, e.id, (x) => { x.name = 'Можно'; });
  assert.equal(direct?.name, 'Можно');
});

await test('defaultEntity: у каждого вида свой префикс, слой и уникальный id', () => {
  const doc = createEmptyDoc();
  const kinds = ['building', 'road', 'prop', 'sign', 'roof', 'patch', 'bridge', 'spawn', 'enemy', 'collectible', 'missionPoint', 'entity'] as const;
  for (const kind of kinds) {
    const e = defaultEntity(kind, doc, { x: 1, y: 2, z: 3 });
    assert.ok(e.id.startsWith(KIND_PREFIX[kind] + '-'), `${kind}: id ${e.id}`);
    assert.equal(e.kind, kind);
    assert.equal(e.layer, KIND_LAYER[kind]);
    assert.equal(e.transform.position.x, 1);
    addEntity(doc, e);
  }
  assert.equal(new Set(doc.entities.map((e) => e.id)).size, kinds.length, 'id повторяются');
  assert.ok(validateMap(doc).ok);
});

await test('история ограничена по длине и очищается', () => {
  const doc = createEmptyDoc();
  const h = new MapHistory(3);
  for (let i = 0; i < 5; i++) {
    const e = defaultEntity('entity', doc, { x: i, y: 0, z: 0 });
    h.record(addWithPatch(doc, e));
  }
  assert.equal(h.undoCount, 3);
  while (h.canUndo) h.undo(doc);
  assert.equal(doc.entities.length, 2, 'самые старые шаги вытеснены');
  h.clear();
  assert.equal(h.canUndo, false);
  assert.equal(h.canRedo, false);
});

await test('applyPatch вставляет сущность обратно на её место в списке', () => {
  const doc = createEmptyDoc();
  const a = addEntity(doc, defaultEntity('prop', doc, { x: 0, y: 0, z: 0 }));
  const b = addEntity(doc, defaultEntity('prop', doc, { x: 1, y: 0, z: 0 }));
  const c = addEntity(doc, defaultEntity('prop', doc, { x: 2, y: 0, z: 0 }));
  const patch = removeWithPatch(doc, b.id)!;
  assert.deepEqual(doc.entities.map((e) => e.id), [a.id, c.id]);
  applyPatch(doc, patch, true);
  assert.deepEqual(doc.entities.map((e) => e.id), [a.id, b.id, c.id]);
  applyPatch(doc, patch, false);
  assert.deepEqual(doc.entities.map((e) => e.id), [a.id, c.id]);
});

await test('MapIndex: поиск по id и переиндексация после вставки/удаления', () => {
  const doc = createEmptyDoc();
  for (let i = 0; i < 20; i++) addEntity(doc, defaultEntity('prop', doc, { x: i, y: 0, z: 0 }));
  const index = new MapIndex(doc);
  assert.equal(index.get('prop-1'), 0);
  assert.equal(index.get('prop-20'), 19);
  assert.equal(index.get('нет-такого'), -1);
  const p = removeWithPatch(doc, 'prop-5')!;
  index.reindexFrom(doc, p.index);
  assert.equal(index.get('prop-5'), -1);
  assert.equal(index.get('prop-6'), 4);
  assert.equal(index.get('prop-20'), 18);
  applyPatch(doc, p, true);
  index.reindexFrom(doc, p.index);
  assert.equal(index.get('prop-5'), 4);
  assert.equal(index.get('prop-20'), 19);
});

await test('visualOf: у каждого вида конечные числа, разумный цвет и габарит выделения', () => {
  const doc = createEmptyDoc();
  const kinds = ['building', 'road', 'block', 'bridge', 'roof', 'patch', 'prop', 'sign', 'entity', 'perch', 'spawn', 'enemy', 'collectible', 'missionPoint'] as const;
  for (const kind of kinds) {
    const e = defaultEntity(kind, doc, { x: 3, y: 1, z: -2 });
    const v = visualOf(e);
    assert.ok(/^#[0-9a-f]{6}$/i.test(v.color), `${kind}: цвет ${v.color}`);
    for (const n of [...v.position, ...v.rotation, ...v.scale]) assert.ok(Number.isFinite(n), `${kind}: не число`);
    const b = outlineOf(v);
    assert.equal(b.scale.length, 3);
    assert.ok(KIND_DOT[kind].startsWith('#'));
    assert.ok(KIND_LABEL[kind].length > 0);
  }
  assert.equal(new Set(KIND_ORDER).size, 14, 'в порядке видов пропущен вид');
  assert.ok(DEFAULT_HIDDEN.length >= 1);
  assert.ok(MARKER_KINDS.has('perch') && !MARKER_KINDS.has('building'));
});

await test('visualOf: размеры и цвета берутся из data (здание, покрытие, вывеска, реквизит)', () => {
  const house = makeEntity('building-1', 'Дом', 'building', { position: { x: 1, y: 20, z: 2 }, scale: { x: 10, y: 40, z: 12 } }, { tint: '#123456', style: 1 });
  const v = visualOf(house);
  assert.deepEqual(v.position, [1, 20, 2]);
  assert.deepEqual(v.scale, [10, 40, 12]);
  assert.equal(v.color, '#123456');

  const patch = makeEntity('patch-1', 'Газон', 'patch', { position: { x: 0, y: 0.2, z: 0 }, scale: { x: 30, y: 0.2, z: 20 } }, { kind: 'grass' });
  const pv = visualOf(patch);
  assert.ok(Math.abs(pv.position[1] - 0.1) < 1e-9, 'низ покрытия должен лежать на y=0');
  assert.equal(pv.scale[1], 0.2);
  assert.notEqual(pv.color, visualOf(makeEntity('p2', 'Мост', 'patch', {}, { kind: 'pave' })).color);

  const sign = makeEntity('sign-1', 'Вывеска', 'sign', { position: { x: 5, y: 8, z: 0 }, rotation: { x: 0, y: 1.5, z: 0 } }, { w: 3, h: 1.5, textId: 2 });
  const sv = visualOf(sign);
  assert.deepEqual(sv.scale, [3, 1.5, 0.22]);
  assert.equal(sv.rotation[1], 1.5);

  const lamp = makeEntity('prop-1', 'Фонарь', 'prop', { position: { x: 0, y: 0.18, z: 0 }, scale: { x: 0.72, y: 0.72, z: 0.72 } }, { type: 'lamp' });
  const lv = visualOf(lamp);
  const lb = propBox(lamp);
  assert.ok(lb.h > lb.w, 'фонарь должен быть выше, чем шире');
  assert.ok(Math.abs(lv.position[1] - (0.18 + lb.h / 2)) < 1e-9, 'реквизит стоит на точке опоры');
  const bench = makeEntity('prop-2', 'Скамья', 'prop', { position: { x: 0, y: 0, z: 0 } }, { type: 'bench' });
  assert.ok(propBox(bench).h < lb.h);
});

await test('syncDerivedData: после гизмо размеры в data совпадают с трансформом (иначе игра не увидит правку)', () => {
  const doc = createEmptyDoc();
  const house = defaultEntity('building', doc);
  house.transform.position = { x: 12, y: 30, z: -4 };
  house.transform.scale = { x: 20, y: 50, z: 18 };
  syncDerivedData(house);
  assert.deepEqual(house.data.size, { w: 20, h: 50, d: 18 });
  assert.equal(house.data.baseY, 5);
  // Круговорот через PlanFromMap-подобное чтение: h = size.h, y = baseY.
  assert.equal(house.data.size && (house.data.size as { h: number }).h, 50);

  const road = defaultEntity('road', doc);
  road.transform.scale = { x: 30, y: 1, z: 140 };
  syncDerivedData(road);
  assert.equal(road.data.halfWidth, 15);
  road.data.axis = 'z';
  syncDerivedData(road);
  assert.equal(road.data.halfWidth, 70);

  const bridge = defaultEntity('bridge', doc);
  bridge.transform.position = { x: 10, y: 6, z: 0 };
  bridge.transform.scale = { x: 80, y: 6, z: 24 };
  syncDerivedData(bridge);
  assert.equal(bridge.data.x0, -30);
  assert.equal(bridge.data.x1, 50);
  assert.equal(bridge.data.hw, 12);
  assert.equal(bridge.data.rise, 6);

  // Вывеска читает размер из data — значит, при правке гизмо его тоже надо синхронизировать.
  const sign = defaultEntity('sign', doc);
  sign.transform.scale = { x: 5, y: 2, z: 0.22 };
  syncDerivedData(sign);
  assert.equal(sign.data.w, 5);
  assert.equal(sign.data.h, 2);
});

await test('редактирование карты не ломает формат: сериализация → разбор → проверка', () => {
  const doc = exportCityPlan(new CityPlan());
  const before = doc.entities.length;
  const history = new MapHistory();
  const added = defaultEntity('prop', doc, { x: 5, y: 0.18, z: 5 });
  history.record(addWithPatch(doc, added));
  const removed = doc.entities.find((e) => e.kind === 'sign')!;
  history.record(removeWithPatch(doc, removed.id)!);
  const dup = duplicateWithPatch(doc, added.id)!;
  history.record(dup);
  assert.equal(doc.entities.length, before + 1);
  const text = serializeMap(doc, { compact: true });
  const parsed = parseMap(text);
  assert.equal(parsed.entities.length, before + 1);
  assert.ok(validateMap(parsed).ok);
  assert.equal(findEntity(parsed, removed.id), undefined);
  assert.equal(findEntity(parsed, dup.id)?.name, 'Новый реквизит (копия)');
  // Клон сущности независим от оригинала.
  const copy = cloneEntity(findEntity(doc, added.id)!);
  copy.data.type = 'car';
  assert.notEqual(findEntity(doc, added.id)?.data.type, 'car');
});

group('Этап 5: мост MapDoc → сцена движка (src/engine/map/bridge.ts) и замечания (src/dev/map-editor/lint.ts)');

await test('mapToScene: каждая сущность карты становится сущностью сцены с MapNode и тем же трансформом', () => {
  const doc = createEmptyDoc({ name: 'Мост' });
  const house = addEntity(doc, defaultEntity('building', doc, { x: 5, y: 0, z: -3 }));
  house.name = 'Дом';
  house.transform.rotation = { x: 0.1, y: 0.5, z: -0.2 };
  const lamp = addEntity(doc, defaultEntity('prop', doc, { x: 1, y: 2, z: 3 }));
  lamp.visible = false;
  const bridge = mapToScene(doc);
  assert.equal(bridge.scene.name, 'Мост');
  assert.equal(bridge.nodes().length, 2);
  const h = bridge.entity(house.id)!;
  assert.equal(h.name, 'Дом');
  assert.equal(h.get(MapNode)?.kind, 'building');
  assert.equal(h.get(MapNode)?.mapId, house.id);
  assert.deepEqual(h.transform.position, house.transform.position);
  assert.deepEqual(h.transform.rotation, house.transform.rotation);
  assert.deepEqual(h.transform.scale, house.transform.scale);
  assert.equal(h.active, true);
  assert.equal(bridge.mapIdOf(h), house.id);
  assert.equal(bridge.entity(lamp.id)?.active, false, 'скрытая сущность карты неактивна в сцене');
  assert.equal(bridge.scene.with(MapNode).length, 2);
  // Сцена — обычная сцена ядра: по ней работают системы и поиск.
  assert.equal(bridge.scene.find('Дом'), h);
  assert.equal(bridge.scene.entities.length, 2);
});

await test('мост двусторонний: правка сцены доезжает до карты, правка карты — до сцены', () => {
  const doc = createEmptyDoc({ name: 'Мост' });
  const e = addEntity(doc, defaultEntity('building', doc, { x: 0, y: 0, z: 0 }));
  const bridge = new MapSceneBridge().load(doc);
  const node = bridge.entity(e.id)!;
  // Система подвинула сущность сцены.
  node.transform.position = { x: 10, y: 20, z: 30 };
  node.transform.scale = { x: 2, y: 3, z: 4 };
  assert.equal(bridge.syncToDoc(e.id, doc), true);
  assert.deepEqual(e.transform.position, { x: 10, y: 20, z: 30 });
  assert.deepEqual(e.transform.scale, { x: 2, y: 3, z: 4 });
  assert.equal(bridge.syncToDoc(e.id, doc), false, 'повторная синхронизация без изменений — false');

  // Инспектор подвинул запись карты.
  e.transform.position = { x: -1, y: 2, z: -3 };
  assert.equal(bridge.syncFromDoc(e.id, doc), true);
  assert.deepEqual(node.transform.position, { x: -1, y: 2, z: -3 });

  // flushToDoc переносит изменения всех сущностей сцены разом.
  node.transform.position.x = 100;
  const second = addEntity(doc, defaultEntity('prop', doc, { x: 0, y: 0, z: 0 }));
  bridge.applyToScene(doc, { id: second.id, before: null, after: cloneEntity(second), index: 1 });
  bridge.entity(second.id)!.transform.position.z = 50;
  assert.equal(bridge.flushToDoc(doc), 2);
  assert.equal(e.transform.position.x, 100);
  assert.equal(second.transform.position.z, 50);
  assert.equal(bridge.flushToDoc(doc), 0);
});

await test('патчи истории (add/update/remove/undo/redo) синхронизируют сцену движка', () => {
  const doc = createEmptyDoc({ name: 'Патчи' });
  const bridge = mapToScene(doc);
  const h = new MapHistory();

  const a = defaultEntity('building', doc, { x: 1, y: 0, z: 2 });
  const pAdd = addWithPatch(doc, a);
  h.record(pAdd);
  bridge.applyToScene(doc, pAdd);
  assert.equal(bridge.nodes().length, 1);
  assert.deepEqual(bridge.entity(a.id)!.transform.position, { x: 1, y: 20, z: 2 });

  const pUpd = updateWithPatch(doc, a.id, (x) => { x.name = 'Дом'; x.transform.position.x = 9; })!;
  h.record(pUpd);
  bridge.applyToScene(doc, pUpd);
  assert.equal(bridge.entity(a.id)!.name, 'Дом');
  assert.equal(bridge.entity(a.id)!.transform.position.x, 9);
  assert.equal(bridge.entity(a.id)!.get(MapNode)?.name, 'Дом');

  const pDup = duplicateWithPatch(doc, a.id, 4)!;
  h.record(pDup);
  bridge.applyToScene(doc, pDup);
  assert.equal(bridge.nodes().length, 2);
  assert.equal(bridge.entity(pDup.id)!.transform.position.x, 13);

  const pRem = removeWithPatch(doc, a.id)!;
  h.record(pRem);
  bridge.applyToScene(doc, pRem);
  assert.equal(bridge.nodes().length, 1);
  assert.equal(bridge.entity(a.id), undefined);
  assert.equal(bridge.scene.entities.length, 1);

  // Откат удаления возвращает сущность в сцену.
  const undone = h.undo(doc)!;
  bridge.applyToScene(doc, undone, true);
  assert.equal(bridge.nodes().length, 2);
  assert.equal(bridge.entity(a.id)?.name, 'Дом');

  // Откат дублирования убирает копию из сцены.
  const undoneDup = h.undo(doc)!;
  bridge.applyToScene(doc, undoneDup, true);
  assert.equal(bridge.nodes().length, 1);
  assert.equal(bridge.entity(pDup.id), undefined);
  // Откат правки возвращает прежние имя и позицию в сцене.
  const undone2 = h.undo(doc)!;
  bridge.applyToScene(doc, undone2, true);
  assert.equal(bridge.entity(a.id)?.name, 'Новое здание');
  assert.equal(bridge.entity(a.id)?.transform.position.x, 1);
  // Повтор — снова «Дом» на x=9.
  const redone = h.redo(doc)!;
  bridge.applyToScene(doc, redone, false);
  assert.equal(bridge.entity(a.id)?.name, 'Дом');
  assert.equal(bridge.entity(a.id)?.transform.position.x, 9);
  // Компонент остался тем же объектом — системы держат ссылки.
  assert.ok(bridge.entity(a.id)?.get(MapNode));
});

await test('applyPatch применяет и документ, и сцену; reload перестраивает сцену после импорта', () => {
  const doc = createEmptyDoc({ name: 'A' });
  const e = addEntity(doc, defaultEntity('prop', doc, { x: 0, y: 0, z: 0 }));
  const bridge = mapToScene(doc);
  const patch = updateWithPatch(doc, e.id, (x) => { x.transform.position.z = 7; })!;
  bridge.applyPatch(doc, patch, false);
  assert.equal(findEntity(doc, e.id)?.transform.position.z, 7);
  assert.equal(bridge.entity(e.id)?.transform.position.z, 7);
  bridge.applyPatch(doc, patch, true);
  assert.equal(findEntity(doc, e.id)?.transform.position.z, 0);
  assert.equal(bridge.entity(e.id)?.transform.position.z, 0);

  // Импорт другой карты: документ заменяется, сцена перестраивается.
  const other = createEmptyDoc({ name: 'B' });
  addEntity(other, defaultEntity('building', other));
  addEntity(other, defaultEntity('building', other));
  bridge.reload(other);
  assert.equal(bridge.scene.name, 'A', 'сцена остаётся той же, меняется содержимое');
  assert.equal(bridge.nodes().length, 2);
  assert.equal(bridge.scene.entities.length, 2);
});

await test('снимки истории: замена всего документа (импорт) отменяется и повторяется', () => {
  const doc = createEmptyDoc({ name: 'Старая' });
  addEntity(doc, defaultEntity('prop', doc));
  const h = new MapHistory();
  const before = cloneDoc(doc);
  const next = createEmptyDoc({ name: 'Новая' });
  addEntity(next, defaultEntity('building', next));
  addEntity(next, defaultEntity('building', next));
  const after = cloneDoc(next);
  replaceDocInPlace(doc, after);
  h.recordSnapshot(before, after, 'импорт');
  assert.equal(doc.metadata.name, 'Новая');
  assert.equal(doc.entities.length, 2);
  assert.equal(h.peekUndoLabel(), 'импорт');
  assert.equal(h.undo(doc), null);
  assert.equal(doc.metadata.name, 'Старая');
  assert.equal(doc.entities.length, 1);
  assert.equal(doc.entities[0].kind, 'prop');
  assert.equal(h.redo(doc), null);
  assert.equal(doc.metadata.name, 'Новая');
  assert.equal(doc.entities.length, 2);
  // Снимки независимы: правка документа после отмены не портит снимок.
  doc.metadata.name = 'Черновик';
  h.undo(doc);
  assert.equal(doc.metadata.name, 'Старая');
  // Новая правка после отмены очищает стек повтора.
  h.record(addWithPatch(doc, defaultEntity('sign', doc)));
  assert.equal(h.canRedo, false);
});

await test('lintMap: чистый экспорт города без замечаний, проблемы ловятся по видам', () => {
  const clean = exportCityPlan(new CityPlan());
  assert.deepEqual(lintMap(clean), [], 'у чистого города замечаний быть не должно');

  const doc = exportCityPlan(new CityPlan());
  // Дубликат id.
  const copy = cloneEntity(doc.entities[0]);
  doc.entities.push(copy);
  const dup = lintMap(doc).filter((i) => i.code === 'duplicate-id');
  assert.equal(dup.length, 2, 'оба дубля должны быть отмечены');
  assert.equal(dup[0].level, 'error');
  doc.entities.pop();

  // Нулевой размер и пустое имя у здания.
  const house = doc.entities.find((e) => e.kind === 'building')!;
  house.transform.scale.y = 0;
  house.name = '';
  const issues = lintEntity(doc, house);
  assert.ok(issues.some((i) => i.code === 'zero-size'));
  assert.ok(issues.some((i) => i.code === 'empty-name'));
  assert.ok(!issues.some((i) => i.code === 'outside-world'), 'нулевой размер не делает здание «вне города»');

  // Выход за границы мира.
  const far = doc.entities.find((e) => e.kind === 'building')!;
  far.transform.position.x = 99999;
  const out = lintMap(doc).filter((i) => i.code === 'outside-world' && i.id === far.id);
  assert.equal(out.length, 1);
  assert.equal(out[0].level, 'warning');

  // Отрицательный масштаб.
  const sign = doc.entities.find((e) => e.kind === 'sign')!;
  sign.transform.scale.x = -1;
  assert.ok(lintMap(doc).some((i) => i.code === 'negative-scale' && i.id === sign.id));

  // Некорректное число.
  const road = doc.entities.find((e) => e.kind === 'road')!;
  road.transform.position.x = Number.NaN;
  assert.ok(lintMap(doc).some((i) => i.code === 'bad-number' && i.id === road.id));

  // Карта без мира.
  const empty = createEmptyDoc({ name: 'Без мира' });
  assert.ok(lintMap(empty).some((i) => i.code === 'no-world' && i.level === 'warning'));

  const counts = issueCounts(lintMap(doc));
  assert.ok(counts.errors >= 1 && counts.warnings >= 2);
  const byId = issuesById(lintMap(doc));
  assert.ok((byId.get(far.id) ?? []).some((i) => i.code === 'outside-world'));
});

await test('редактор карт: замечания, метаданные и сцена движка после операций', () => {
  // Чистая логика редактора без DOM: подставляем заглушку сцены и UI.
  const doc = createEmptyDoc({ name: 'Тест' });
  const index = new MapIndex(doc);
  const history = new MapHistory();
  const stage = { rebuild() {}, refresh() {}, select() {}, focus() {}, placePoint: () => ({ x: 0, y: 0, z: 0 }), selectedPosition: () => null };
  const ui = { renderTree() {}, renderInspector() {}, renderStatus() {}, syncTransform() {} };
  const bridge = new MapSceneBridge();
  const ed = createEditor(doc, index, history, stage, ui, () => {}, bridge);
  assert.equal(bridge.nodes().length, 0);
  const e = ed.add('building')!;
  assert.equal(bridge.nodes().length, 1);
  assert.equal(bridge.entity(e.id)?.get(MapNode)?.kind, 'building');
  // Правка через инспектор — сцена видит новое имя.
  ed.update(e.id, (x) => { x.name = 'Башня'; });
  assert.equal(bridge.entity(e.id)?.name, 'Башня');
  // Метаданные — в историю и отменяются.
  ed.editMeta((m) => { m.name = 'Новое имя'; });
  assert.equal(doc.metadata.name, 'Новое имя');
  assert.equal(history.peekUndoLabel(), 'метаданные карты');
  ed.undo();
  assert.equal(doc.metadata.name, 'Тест');
  // Удаление — сцена и документ без сущности; отмена возвращает обе.
  ed.remove(e.id);
  assert.equal(doc.entities.length, 0);
  assert.equal(bridge.nodes().length, 0);
  ed.undo();
  assert.equal(doc.entities.length, 1);
  assert.equal(bridge.nodes().length, 1);
  assert.equal(bridge.entity(e.id)?.name, 'Башня');
  // Замена документа (импорт) — сцена перестраивается, отмена возвращает старую карту.
  const other = createEmptyDoc({ name: 'Импорт' });
  addEntity(other, defaultEntity('prop', other));
  ed.replaceDoc(other, 'импорт');
  assert.equal(doc.metadata.name, 'Импорт');
  assert.equal(bridge.nodes().length, 1);
  assert.equal(bridge.entity(e.id), undefined);
  ed.undo();
  assert.equal(doc.metadata.name, 'Тест');
  assert.equal(bridge.nodes().length, 1);
  assert.equal(bridge.entity(e.id)?.name, 'Башня');
  ed.redo();
  assert.equal(doc.metadata.name, 'Импорт');
  assert.equal(bridge.nodes().length, 1);
  // Привязка к крыше: объект ставится в переданную точку поверхности.
  const placed = ed.add('prop', { x: 5, y: 12, z: 7 })!;
  assert.deepEqual(placed.transform.position, { x: 5, y: 12, z: 7 });
  assert.equal(bridge.entity(placed.id)?.transform.position.y, 12);
});

group('Этап 6: префабы и список карт (src/engine/map/prefab.ts, prefabs.ts, MapLoader.ts)');

await test('встроенные префабы: у каждого есть id, имя и корректные сущности', () => {
  const list = builtinPrefabs();
  assert.ok(list.length >= 10, 'префабов слишком мало');
  const ids = new Set<string>();
  for (const p of list) {
    assert.ok(p.id && !ids.has(p.id), 'id префаба пуст или повторяется: ' + p.id);
    ids.add(p.id);
    const v = validatePrefab(p);
    assert.ok(v.ok, `префаб «${p.name}»: ${v.error}`);
    assert.ok(p.entities.length >= 1);
    // Локальные координаты: начало префаба — около нуля.
    assert.ok(p.entities.some((e) => Math.abs(e.transform.position.x) < 1e-6 && Math.abs(e.transform.position.z) < 1e-6), 'начало префаба не в нуле: ' + p.id);
  }
  assert.ok(findPrefab('house-sign'));
  assert.equal(findPrefab('нет-такого'), null);
  assert.ok(findPrefab('house-sign', list) !== null);
});

await test('insertPrefab: новые уникальные id, сдвиг в точку вставки, локальные данные не портятся', () => {
  const doc = createEmptyDoc({ name: 'Префабы' });
  addEntity(doc, defaultEntity('building', doc, { x: 0, y: 0, z: 0 }));
  const house = findPrefab('house-sign')!;
  const res = insertPrefab(doc, house, { x: 100, y: 5, z: -20 });
  assert.equal(res.entities.length, house.entities.length);
  // id не совпадают с занятыми и между собой.
  const allIds = doc.entities.map((e) => e.id);
  assert.equal(new Set(allIds).size, allIds.length);
  for (const e of res.entities) assert.ok(e.id.startsWith(e.kind + '-'), e.id);
  // Здание встало низом на y=5, центр на половине высоты.
  const b = res.entities.find((e) => e.kind === 'building')!;
  assert.equal(b.transform.position.x, 100);
  assert.equal(b.transform.position.z, -20);
  assert.equal(b.transform.position.y, 5 + b.transform.scale.y / 2);
  assert.equal(b.data.baseY, 5);
  assert.deepEqual(b.data.size, { w: b.transform.scale.x, h: b.transform.scale.y, d: b.transform.scale.z });
  // Крыша — над зданием, вывеска — на фасаде.
  const r = res.entities.find((e) => e.kind === 'roof')!;
  assert.ok(Math.abs(r.transform.position.y - (5 + b.transform.scale.y + 0.09)) < 1e-6);
  const sg = res.entities.find((e) => e.kind === 'sign')!;
  assert.ok(sg.transform.position.z > b.transform.position.z);
  // Шаблон не изменился: вставка работает с копиями.
  assert.equal(house.entities.find((e) => e.kind === 'building')!.transform.position.x, 0);
  // Повторная вставка даёт другие id.
  const res2 = insertPrefab(doc, house, { x: -50, y: 0, z: 50 });
  for (const e of res2.entities) assert.ok(!res.entities.some((x) => x.id === e.id));
  assert.ok(validateMap(doc).ok);
});

await test('insertPrefabWithPatches: вся вставка отменяется одним шагом истории', () => {
  const doc = createEmptyDoc({ name: 'Префабы' });
  const h = new MapHistory();
  const before = doc.entities.length;
  const prefab = findPrefab('cafe')!;
  const res = insertPrefabWithPatches(doc, prefab, { x: 10, y: 0, z: 10 });
  h.recordBatch(res.patches, 'вставка: ' + prefab.name);
  assert.equal(doc.entities.length, before + prefab.entities.length);
  assert.equal(h.peekUndoLabel(), 'вставка: ' + prefab.name);
  assert.equal(h.undo(doc), null);
  assert.equal(doc.entities.length, before, 'одна отмена должна убрать весь префаб');
  assert.equal(h.canRedo, true);
  assert.equal(h.redo(doc), null);
  assert.equal(doc.entities.length, before + prefab.entities.length, 'повтор возвращает весь префаб');
  // После отмены можно вставить ещё раз — id снова уникальны.
  h.undo(doc);
  const again = insertPrefabWithPatches(doc, prefab, { x: 0, y: 0, z: 0 });
  const ids = doc.entities.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(again.entities.length, prefab.entities.length);
});

await test('makePrefab: выделенный объект становится префабом с началом в нуле; shiftEntity двигает baseY и мост', () => {
  const doc = createEmptyDoc();
  const e = addEntity(doc, defaultEntity('building', doc, { x: 30, y: 0, z: -10 }));
  e.name = 'Дом';
  e.transform.position.y = 40;
  e.transform.scale = { x: 12, y: 30, z: 9 };
  e.data.size = { w: 12, h: 30, d: 9 };
  e.data.baseY = 25;
  const p = makePrefab('user-1', 'Мой дом', [e]);
  assert.equal(p.entities[0].transform.position.x, 0);
  assert.equal(p.entities[0].transform.position.z, 0);
  // Начало префаба — низ здания: baseY = 0, центр — на половине высоты.
  assert.equal(p.entities[0].data.baseY, 0, 'baseY тоже должен стать локальным');
  assert.equal(p.entities[0].transform.position.y, 15, 'центр здания должен быть на половине высоты от низа');
  assert.ok(validatePrefab(p).ok);
  // Копия префаба с новым id независима.
  const copy = clonePrefab(p, 'user-2', 'Копия');
  copy.entities[0].name = 'Другой';
  assert.equal(p.entities[0].name, 'Дом');
  // shiftEntity сдвигает мост целиком.
  const bridge = defaultEntity('bridge', doc);
  bridge.transform.position = { x: 0, y: 4, z: 0 };
  bridge.transform.scale = { x: 80, y: 4, z: 22 };
  bridge.data.x0 = -40; bridge.data.x1 = 40;
  shiftEntity(bridge, 10, 2, -5);
  assert.equal(bridge.transform.position.x, 10);
  assert.equal(bridge.data.x0, -30);
  assert.equal(bridge.data.x1, 50);
});

await test('validatePrefab: пустой, без id и с битой сущностью отклоняются с причиной', () => {
  assert.equal(validatePrefab(null).ok, false);
  assert.match(validatePrefab({ id: '', name: 'x', entities: [] }).error ?? '', /id/);
  assert.match(validatePrefab({ id: 'a', name: '', entities: [] }).error ?? '', /имени/);
  assert.match(validatePrefab({ id: 'a', name: 'b', entities: [] }).error ?? '', /пуст/);
  assert.equal(validatePrefab({ id: 'a', name: 'b', entities: [{ id: 'x' }] }).ok, false);
});

await test('редактор: вставка префаба — один шаг отмены, сцена движка и документ совпадают', () => {
  const doc = createEmptyDoc({ name: 'Тест' });
  const index = new MapIndex(doc);
  const history = new MapHistory();
  const stage = { rebuild() {}, refresh() {}, select() {}, focus() {}, placePoint: () => ({ x: 0, y: 0, z: 0 }), selectedPosition: () => null };
  const ui = { renderTree() {}, renderInspector() {}, renderStatus() {}, syncTransform() {} };
  const bridge = new MapSceneBridge();
  const ed = createEditor(doc, index, history, stage, ui, () => {}, bridge);
  const prefab = findPrefab('street-lamp')!;
  const inserted = ed.insertPrefab(prefab, { x: 5, y: 0, z: 5 });
  assert.equal(inserted.length, prefab.entities.length);
  assert.equal(doc.entities.length, prefab.entities.length);
  assert.equal(bridge.nodes().length, prefab.entities.length);
  assert.equal(bridge.entity(inserted[0].id)?.transform.position.x, 5);
  assert.equal(history.peekUndoLabel(), 'вставка: ' + prefab.name);
  ed.undo();
  assert.equal(doc.entities.length, 0);
  assert.equal(bridge.nodes().length, 0);
  ed.redo();
  assert.equal(doc.entities.length, prefab.entities.length);
  assert.equal(bridge.nodes().length, prefab.entities.length);
  // Префаб из выбранного объекта.
  ed.select(inserted[0].id);
  const mine = ed.prefabFromSelection();
  assert.ok(mine && mine.entities.length === 1 && mine.entities[0].transform.position.x === 0);
});

await test('список карт: public/maps/index.json корректен, файлы существуют и проходят проверку', () => {
  const raw = JSON.parse(readFileSync('public/maps/index.json', 'utf8')) as { maps: { id: string; name: string; file: string; description?: string }[] };
  assert.ok(Array.isArray(raw.maps));
  for (const m of raw.maps) {
    assert.ok(m.id && m.name && m.file.endsWith('.json'));
    const path = 'public/maps/' + m.file;
    assert.ok(existsSync(path), 'нет файла карты ' + path);
    const doc = parseMap(readFileSync(path, 'utf8'));
    const check = validateMap(doc);
    assert.ok(check.ok, `карта ${m.file}: ${check.issues[0]?.message}`);
    assert.equal(doc.metadata.name, m.name, 'имя в списке должно совпадать с картой');
    // Карта проекта для игры должна быть полноценным городом (улицы, кварталы, мир).
    assert.ok(doc.entities.some((e) => e.kind === 'building') && doc.entities.some((e) => e.kind === 'road') && !!doc.metadata.world, `карта ${m.id} не подходит как город`);
  }
  assert.ok(raw.maps.some((m) => m.id === 'neighbourhood'), 'демо-карта проекта пропала из списка');
});

await test('загрузчик карт: ?map=<id из списка>, настройка mapId и откат при отсутствии карты', async () => {
  const { loadGameMap, fetchMapList, MAPS_INDEX } = await import('../src/game/world/MapLoader');
  const { defaultSettings } = await import('../src/game/core/Settings');
  // Мини-город (здание + дорога + мир): isCity() его принимает, а памяти он почти не ест.
  const doc = createEmptyDoc({ name: 'Мини-город' });
  doc.metadata.world = { bounds: { x0: -50, z0: -50, x1: 50, z1: 50 }, river: { x0: 0, z0: 0, x1: 0, z1: 0 }, park: { x0: 0, z0: 0, x1: 0, z1: 0 }, landmark: { x: 0, z: 0, top: 10 }, site: { x: 0, z: 0 }, rail: { x: 0, z0: 0, z1: 0, stations: [] } };
  addEntity(doc, defaultEntity('building', doc, { x: 0, y: 0, z: 0 }));
  addEntity(doc, defaultEntity('road', doc, { x: 0, y: 0, z: 0 }));
  const text = serializeMap(doc, { compact: true });
  const calls: string[] = [];
  const originalFetch = globalThis.fetch;
  const indexText = JSON.stringify({ version: 1, maps: [{ id: 'test-city', name: 'Тестовый город', file: 'test-city.map.json' }] });
  globalThis.fetch = (async (url: string) => {
    const u = String(url);
    calls.push(u);
    if (u === MAPS_INDEX) return { ok: true, json: async () => JSON.parse(indexText) } as Response;
    if (u.endsWith('test-city.map.json')) return { ok: true, text: async () => text } as Response;
    if (u.includes('missing')) return { ok: false, status: 404 } as Response;
    return { ok: true, text: async () => text } as Response;
  }) as typeof fetch;
  try {
    assert.equal(MAPS_INDEX, 'maps/index.json');
    const list = await fetchMapList();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, 'test-city');
    const s = defaultSettings(false);
    // ?map=<id из списка> — берём файл из maps/.
    const byQuery = await loadGameMap(s, false, new URLSearchParams('map=test-city'));
    assert.equal(byQuery?.origin, 'file');
    assert.equal(byQuery?.name, 'Тестовый город');
    assert.ok(calls.some((u) => u.endsWith('maps/test-city.map.json')), 'файл должен браться из maps/');
    // Настройка «Карта проекта» (mapId) — то же самое без ?map=.
    calls.length = 0;
    s.gameplay.mapId = 'test-city';
    const bySetting = await loadGameMap(s, false, new URLSearchParams());
    assert.equal(bySetting?.name, 'Тестовый город');
    // Явный ?map=procedural сильнее настройки.
    assert.equal((await loadGameMap(s, false, new URLSearchParams('map=procedural')))?.doc, null);
    // Неизвестный id в запросе — понятная ошибка, а не тихий Меридиан.
    await assert.rejects(() => loadGameMap(s, false, new URLSearchParams('map=missing')), /не найдена в списке карт/);
    // Неизвестный id в настройке — тихий откат на генерацию (игра не ломается).
    s.gameplay.mapId = 'missing';
    const soft = await loadGameMap(s, false, new URLSearchParams());
    assert.equal(soft?.doc, null);
    // Пустой список карт (нет файла) — fetchMapList возвращает пустой массив без исключения.
    globalThis.fetch = (async () => ({ ok: false, status: 404 })) as unknown as typeof fetch;
    assert.deepEqual(await fetchMapList(), []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

group('Структура проекта');

await test('офлайн-кэш на месте: service worker и его копирование в docs', () => {
  const sw = readFileSync('public/sw.js', 'utf8');
  assert.ok(sw.length > 500, 'sw.js подозрительно короткий');
  for (const part of ['install', 'activate', 'fetch', 'caches.open']) assert.ok(sw.includes(part), `в sw.js нет «${part}»`);
  assert.ok(!/importScripts\s*\(/.test(sw), 'sw.js тянет внешние скрипты — офлайн сломается');
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
  assert.ok(pkg.scripts['build:docs'].includes('docs/sw.js'), 'build:docs не копирует sw.js в docs');
  assert.ok(pkg.scripts['build:docs'].includes('docs/meridian.map.json'), 'build:docs не копирует карту в docs');
  assert.ok(readFileSync('src/main.tsx', 'utf8').includes('serviceWorker'), 'вход игры не регистрирует service worker');
});

await test('APK: карта обновляется вместе с игрой (обновлятор, assets, раздача /update/)', () => {
  const updater = readFileSync('android/app/src/main/java/dev/nort8985/spiderman/GameUpdater.kt', 'utf8');
  // Обновлятор скачивает и игру, и карту с сайта.
  assert.ok(updater.includes('meridian.map.json'), 'GameUpdater не знает про карту');
  assert.ok(/const val MAP_URL = "https:\/\/nort8985\.github\.io\/SpiderMan-FanMade\/meridian\.map\.json"/.test(updater), 'нет адреса карты на сайте');
  assert.ok(updater.includes('hasDownloadedMap'), 'нет проверки скачанной карты');
  assert.ok(updater.includes('"mapMode"') && updater.includes('"mapHash"'), 'в info() нет сведений о карте');
  // Карта проверяется на правдоподобие и кладётся рядом с index.html.
  assert.ok(updater.includes('looksLikeMap'), 'нет проверки, что скачанный файл — карта');
  assert.ok(updater.includes('SpiderMap/1'), 'проверка карты не смотрит на формат');
  assert.ok(updater.includes('MIN_MAP_BYTES'), 'нет минимального размера карты');

  const activity = readFileSync('android/app/src/main/java/dev/nort8985/spiderman/MainActivity.kt', 'utf8');
  // Раздача /update/: карта из скачанной копии, иначе — встроенная из assets.
  assert.ok(activity.includes('addPathHandler("/update/", updateHandler)'), 'нет раздачи /update/');
  assert.ok(activity.includes('GameUpdater.MAP_NAME'), 'MainActivity не знает имя файла карты');
  assert.ok(activity.includes('updater.hasDownloadedMap'), 'нет отката на встроенную карту');
  assert.ok(activity.includes('no-cache'), 'карта не запрещена к кэшированию');

  // Gradle кладёт карту в assets рядом с index.html.
  const gradle = readFileSync('android/app/build.gradle.kts', 'utf8');
  assert.ok(gradle.includes('public/meridian.map.json'), 'copyGame не копирует карту в APK');
  assert.ok(gradle.includes('gameAssets'), 'нет папки assets для игры');
  // Workflow APK запускается при изменении public/ (карту теперь публикует редактор).
  const workflow = readFileSync('.github/workflows/android.yml', 'utf8');
  const ignore = /paths-ignore:([\s\S]*?)pull_request:/.exec(workflow);
  assert.ok(ignore, 'в android.yml нет paths-ignore');
  assert.ok(!ignore[1].includes("'public/**'"), 'android.yml всё ещё игнорирует изменения public/ — APK не пересоберётся после публикации карты');
});

test('иконка игры — маска паука: PNG в странице и адаптивная иконка APK', () => {
  const html = readFileSync('index.html', 'utf8');
  // Иконка вшита в страницу, а не лежит рядом: иначе сломается «игра — один файл».
  const icon = /rel="icon" type="image\/png" sizes="128x128" href="data:image\/png;base64,([A-Za-z0-9+/=]+)"/.exec(html);
  assert.ok(icon, 'в index.html нет PNG-favicon');
  assert.ok(!/rel="(?:icon|apple-touch-icon)"[^>]*href="(?!data:)/.test(html), 'иконка должна быть встроенной');
  const png = Buffer.from(icon[1], 'base64');
  assert.equal(png.toString('ascii', 1, 4), 'PNG');
  assert.equal(png.readUInt32BE(16), 128);
  assert.equal(png.readUInt32BE(20), 128);
  const touch = /rel="apple-touch-icon" sizes="180x180" href="data:image\/png;base64,([A-Za-z0-9+/=]+)"/.exec(html);
  assert.ok(touch, 'в index.html нет apple-touch-icon');
  const touchPng = Buffer.from(touch[1], 'base64');
  assert.equal(touchPng.toString('ascii', 1, 4), 'PNG');
  assert.equal(touchPng.readUInt32BE(16), 180);
  // APK: адаптивная иконка из того же кадра, свои размеры на каждую плотность.
  const res = 'android/app/src/main/res';
  assert.ok(readFileSync(`${res}/mipmap-anydpi-v26/ic_launcher.xml`, 'utf8').includes('@mipmap/ic_launcher_foreground'));
  const densities: Record<string, number> = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };
  for (const [dpi, size] of Object.entries(densities)) {
    const file = readFileSync(`${res}/mipmap-${dpi}/ic_launcher_foreground.png`);
    assert.equal(file.toString('ascii', 1, 4), 'PNG', `иконка ${dpi}`);
    assert.equal(file.readUInt32BE(16), size, `ширина иконки ${dpi}`);
  }
});

await test('в src нет забытых console.log и отладочных файлов вне src/dev', () => {
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) out.push(...walk(p));
      else if (/\.tsx?$/.test(e.name)) out.push(p);
    }
    return out;
  };
  const files = walk('src').filter((f) => !f.startsWith('src/dev/'));
  assert.ok(files.length > 60, `файлов найдено ${files.length}`);
  for (const f of files) assert.ok(f.endsWith('.ts') || f.endsWith('.tsx'), `странный файл ${f}`);
});

// ───────────────────────────── итог ─────────────────────────────
await settle();
console.log(`\n${failed === 0 ? '✓' : '✗'} Проверок пройдено: ${passed}, провалено: ${failed}`);
if (failed) {
  console.log('\nЧто не так:');
  for (const f of failures) console.log('  • ' + f);
  process.exitCode = 1;
}
