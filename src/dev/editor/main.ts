import { BONE_NAMES, type BoneName } from '../../game/character/Rig';
import { angles, exportMotion, MotionSample, parseMotion, type MotionData, type MotionKey } from '../../game/character/MotionClip';
import { names, preset } from './presets';
import { labels, stage } from './stage';

const $ = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);
const select = (id: string) => $<HTMLSelectElement>(id);
const paths: Record<string, string> = {
  check: 'M4 13l5 5L20 6', close: 'M5 5l14 14M5 19L19 5', plus: 'M12 4v16M4 12h16',
  undo: 'M9 5L3 11l6 6M3 11h11q7 0 7 8', redo: 'M15 5l6 6-6 6M21 11H10q-7 0-7 8',
  import: 'M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5', save: 'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
  bones: 'M4 16l6-8 9 6M4 14a2 2 0 1 0 .1 0M10 6a2 2 0 1 0 .1 0M19 12a2 2 0 1 0 .1 0',
  reset: 'M4 5v6h6M4 11a8 8 0 1 1 2 7', home: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M10 12h4',
  mirror: 'M12 2v20M3 17h6V6L3 17Zm18 0h-6V6l6 11Z', loop: 'M3 11V9a3 3 0 0 1 3-3h14m-4-4 4 4-4 4m5 3v2a3 3 0 0 1-3 3H4m4-4-4 4 4 4',
  play: 'M6 4v16l13-8Z', pause: 'M8 5v14m8-14v14', prev: 'M5 5v14m14-14L9 12l10 7Z', next: 'M19 5v14M5 5l10 7-10 7Z',
  copy: 'M8 8h12v13H8zM4 16V3h12', paste: 'M8 5H5v16h14V5h-3M9 3h6v4H9zM9 13h6m-6 4h4',
  key: 'M10 4l8 8-8 8-8-8Z M19 2v6m-3-3h6', bin: 'M4 6h16M9 6V3h6v3m-9 0 1 15h10l1-15M10 10v7m4-7v7',
};
function icon(el: HTMLElement, id: string) {
  el.querySelector('svg')?.remove();
  el.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="${id === 'pause' ? 4 : 1.8}" stroke-linecap="round" stroke-linejoin="round" fill="${id === 'play' ? 'currentColor' : 'none'}" aria-hidden="true"><path d="${paths[id]}"/></svg>`);
  if (el.title) el.setAttribute('aria-label', el.title);
}
document.querySelectorAll<HTMLElement>('[data-icon]').forEach(el => icon(el, el.dataset.icon!));
const storageKey = 'SpiderMotion.editor.v1';
let data = preset('run');
try {
  const draft = localStorage.getItem(storageKey);
  if (draft) data = parseMotion(draft);
} catch { $('status').textContent = 'Черновик недоступен'; }
const past: string[] = [], future: string[] = [];
let tick = 0, playing = false, previous = 0, request = 0;
let copied: MotionKey | undefined;
const sample = new MotionSample();
const bone = select('bone'), source = select('preset');
for (const [id, label] of Object.entries(names)) source.add(new Option(label, id));
bone.add(new Option('Всё тело · вращение', 'pivot'));
for (const id of BONE_NAMES) bone.add(new Option(labels[id], id));
bone.value = 'knL';
const scene = stage(name => { stop(); bone.value = name; render(); }, snapshot, editKey);
scene.ready.then(() => {
  $('loading').hidden = true; render();
  if ($('status').textContent === 'Загрузка модели…') $('status').textContent = 'Черновик сохраняется локально';
}).catch(() => { $('loading').textContent = 'Не удалось загрузить модель. Обновите страницу.'; });

function snapshot() {
  stop();
  past.push(JSON.stringify({ data, tick }));
  if (past.length > 60) past.shift();
  future.length = 0;
}
function restore(from: string[], to: string[]) {
  stop();
  const item = from.pop();
  if (!item) return;
  to.push(JSON.stringify({ data, tick }));
  ({ data, tick } = JSON.parse(item));
  refresh(); save();
}
function save() {
  $('undo').disabled = !past.length; $('redo').disabled = !future.length;
  try {
    localStorage.setItem(storageKey, JSON.stringify(data));
    $('status').textContent = 'Черновик сохранён';
  } catch { $('status').textContent = 'Нет автосохранения — сохраните текст'; }
}
function replace(next: MotionData) {
  snapshot(); data = next; tick = 0; refresh(); save();
}
function refresh() {
  source.value = data.target;
  input('name').value = data.name;
  input('seconds').value = String(data.durationMs / 1000);
  select('ease').value = data.ease;
  $('loop').setAttribute('aria-pressed', String(data.loop));
  $('undo').disabled = !past.length; $('redo').disabled = !future.length;
  $('ruler').replaceChildren();
  for (let i = 0; i <= 10; i++) {
    const n = document.createElement('span');
    n.textContent = (data.durationMs * i / 10000).toFixed(2);
    n.style.left = `${i * 10}%`; $('ruler').append(n);
  }
  markers(); render();
}
function markers() {
  $('keys').replaceChildren();
  for (const k of data.keys) {
    const b = document.createElement('button'); b.className = 'key'; b.dataset.at = String(k.at);
    b.title = `Ключ · ${seconds(k.at)} с`; b.style.left = `${k.at / 10}%`;
    b.onclick = e => { if (!e.detail) seek(k.at); };
    $('keys').append(b);
  }
  $('count').textContent = `Ключей: ${data.keys.length}`;
}
const seconds = (at: number) => (data.durationMs * at / 1000000).toFixed(3);
const current = () => data.keys.find(k => k.at === tick);
const readouts: (() => void)[] = [];
function render() {
  sample.sample(data, tick / 1000);
  scene.show(sample, bone.value, playing);
  $('cursor').style.left = $('bar').style.width = `${tick / 10}%`;
  $('time').textContent = `${seconds(tick)} / ${seconds(1000)} с`;
  $('timeline').setAttribute('aria-valuenow', String(Math.round(tick)));
  $('timeline').setAttribute('aria-valuetext', seconds(tick) + ' с');
  const frame = current();
  $('add').disabled = !!frame || playing;
  $('delete').disabled = !frame || !tick || playing;
  for (const marker of $('keys').children) marker.classList.toggle('active', marker.getAttribute('data-at') === String(tick));
  if (!playing) readouts.forEach(fn => fn());
}
function editKey(change: (k: MotionKey) => void) {
  stop();
  let frame = current();
  if (!frame) {
    if (data.keys.length >= 128) { $('status').textContent = 'Предел: 128 ключей'; return; }
    frame = sample.sample(data, tick / 1000).key(tick);
    data.keys.push(frame); data.keys.sort((a, b) => a.at - b.at); markers();
  }
  change(frame); render(); save();
}
function modify(change: (k: MotionKey) => void) { snapshot(); editKey(change); }
function removeKey() {
  if (!tick || !current()) return;
  snapshot(); data.keys.splice(data.keys.indexOf(current()!), 1); markers(); render(); save();
}
function seek(at: number) { stop(); tick = Math.max(0, Math.min(1000, Math.round(at))); render(); }
function stop() {
  if (!playing) return;
  playing = false; cancelAnimationFrame(request); tick = Math.round(tick);
  $('play').title = 'Воспроизвести (Пробел)'; icon($('play'), 'play'); render();
}
function animate(now: number) {
  const next = tick + Math.max(0, now - previous) * Number(select('rate').value) * 1000 / data.durationMs;
  previous = now;
  if (next >= 1000 && !data.loop) { tick = 1000; stop(); return; }
  tick = next % 1000; render(); request = requestAnimationFrame(animate);
}
function toggle() {
  if (playing) return stop();
  if (tick >= 1000) tick = 0;
  playing = true; previous = performance.now();
  $('play').title = 'Пауза (Пробел)'; icon($('play'), 'pause');
  request = requestAnimationFrame(animate);
}
$('play').onclick = toggle;
$('prev').onclick = () => seek([...data.keys].reverse().find(k => k.at < tick)?.at ?? data.keys[data.keys.length - 1].at);
$('next').onclick = () => seek(data.keys.find(k => k.at > tick)?.at ?? 0);
$('loop').onclick = () => { snapshot(); data.loop = !data.loop; refresh(); save(); };
$('add').onclick = () => modify(() => {});
$('delete').onclick = removeKey;
$('copyPose').onclick = () => {
  stop(); copied = structuredClone(current() ?? sample.key(tick)); $('pastePose').disabled = false;
  $('status').textContent = 'Поза скопирована';
};
$('pastePose').onclick = () => { if (copied) modify(k => Object.assign(k, structuredClone(copied!), { at: tick })); };
$('undo').onclick = () => restore(past, future);
$('redo').onclick = () => restore(future, past);
$('new').onclick = () => { replace(preset('custom')); input('name').select(); };
source.onchange = () => replace(preset(source.value));
bone.onchange = () => { stop(); render(); };
input('name').onchange = () => { snapshot(); data.name = input('name').value.trim() || names[data.target]; input('name').value = data.name; save(); };
input('seconds').onchange = () => {
  snapshot(); data.durationMs = Math.max(100, Math.min(30000, Math.round(Number(input('seconds').value) * 1000) || data.durationMs));
  refresh(); save();
};
select('ease').onchange = () => { snapshot(); data.ease = select('ease').value as MotionData['ease']; render(); save(); };
$('reset').onclick = () => modify(k => { if (bone.value === 'pivot') k.pivot = [0, 0, 0]; else delete k.rot[bone.value as BoneName]; });
$('mirror').onclick = () => modify(k => {
  const next: MotionKey['rot'] = {};
  for (const id of BONE_NAMES) {
    const r = k.rot[id]; if (!r) continue;
    const other = id.replace(/[LR]$/, s => s === 'L' ? 'R' : 'L') as BoneName;
    next[other] = [r[0], -r[1], -r[2]];
  }
  k.rot = next; k.mm[0] *= -1; k.pivot[1] *= -1; k.pivot[2] *= -1;
  const [l, r, a, b] = k.hands; k.hands = [r, l, b, a];
});

function axis(container: string, label: string, min: number, max: number, get: () => number,
              set: (k: MotionKey, v: number) => void, color?: string) {
  const row = document.createElement('label'); row.className = 'axis'; row.textContent = label;
  if (color) row.style.setProperty('--accent', color);
  const slider = document.createElement('input'), number = document.createElement('input');
  slider.type = 'range'; number.type = 'number';
  const caption = ({ angles: 'Поворот', translation: 'Смещение', grip: 'Пальцы' } as Record<string, string>)[container];
  for (const field of [slider, number]) {
    field.min = String(min); field.max = String(max); field.step = container === 'angles' ? '0.1' : '1';
    field.setAttribute('aria-label', `${caption} ${label}${field === number ? ' значение' : ''}`);
    row.append(field);
  }
  $(container).append(row);
  let editing = false;
  slider.oninput = () => {
    if (!editing) { const v = slider.value; snapshot(); slider.value = v; editing = true; }
    editKey(k => set(k, Number(slider.value)));
  };
  slider.onchange = () => { editing = false; };
  number.onchange = () => {
    const n = number.valueAsNumber;
    if (Number.isFinite(n)) modify(k => set(k, Math.max(Number(slider.min), Math.min(Number(slider.max), n))));
    number.value = String(get());
  };
  number.onkeydown = e => { if (e.key === 'Enter') number.blur(); };
  readouts.push(() => {
    if (container === 'angles') {
      const limit = bone.value === 'pivot' ? 1440 : 180;
      slider.min = number.min = String(-limit); slider.max = number.max = String(limit);
    }
    slider.value = String(get());
    if (document.activeElement !== number) number.value = slider.value;
  });
}
const colors = ['#fa7883', '#71d4a0', '#75adff'];
for (const [i, label] of ['X', 'Y', 'Z'].entries()) {
  axis('angles', label, -180, 180, () => {
    const b = bone.value as BoneName;
    if (bone.value === 'pivot') return current()?.pivot[i] ?? sample.pivot[i];
    return (current()?.rot[b] ?? angles(sample.pose, b))[i];
  }, (k, v) => {
    const b = bone.value as BoneName;
    if (bone.value === 'pivot') k.pivot[i] = v;
    else (k.rot[b] ??= [0, 0, 0])[i] = v;
  }, colors[i]);
  axis('translation', label, -3000, 3000, () => Math.round(sample.pose.hip.toArray()[i] * 1000), (k, v) => { k.mm[i] = v; }, colors[i]);
}
['Хват Л', 'Хват П', 'Паутина Л', 'Паутина П'].forEach((label, i) => axis('grip', label, 0, 100, () => Math.round(sample.hands[i]), (k, v) => { k.hands[i] = v; }));

const timeline = $('timeline');
timeline.onpointerdown = e => {
  if (e.button !== 0) return;
  const bounds = timeline.getBoundingClientRect();
  const at = (x: number) => Math.round(1000 * (x - bounds.left) / bounds.width);
  const marker = (e.target as HTMLElement).closest<HTMLElement>('.key');
  seek(marker ? Number(marker.dataset.at) : at(e.clientX));
  const frame = marker && current(), index = frame ? data.keys.indexOf(frame) : -1;
  const initial = tick;
  let dragging = false;
  timeline.setPointerCapture(e.pointerId);
  timeline.onpointermove = move => {
    if (!timeline.hasPointerCapture(move.pointerId)) return;
    if (!frame) return seek(at(move.clientX));
    if (!index || (!dragging && Math.abs(e.clientX - move.clientX) < 3)) return;
    if (!dragging) { dragging = true; snapshot(); }
    const dest = initial + at(move.clientX) - at(e.clientX);
    frame.at = tick = Math.max(data.keys[index - 1].at + 1, Math.min((data.keys[index + 1]?.at ?? 1001) - 1, dest));
    markers(); render(); save();
  };
  timeline.onlostpointercapture = () => { timeline.onpointermove = null; };
};
const modal = $<HTMLDialogElement>('modal'), text = $<HTMLTextAreaElement>('text');
async function copyText() {
  try {
    await navigator.clipboard.writeText(text.value);
    $('message').textContent = 'Текст скопирован. Вставьте его в чат с помощью Ctrl+V и отправьте.';
  } catch {
    text.focus(); text.select();
    $('message').textContent = 'Выделил текст. Нажмите Ctrl+C или выберите «Копировать», затем вставьте его в чат.';
  }
}
function dialog(output: boolean) {
  stop();
  $('dialogTitle').textContent = output ? 'Анимация готова' : 'Импорт анимации';
  $('message').textContent = output ? 'Скопируйте текст и отправьте его в чат.' : 'Вставьте текст, полученный по кнопке «Готово». Текущую правку можно будет вернуть через отмену.';
  text.readOnly = output; text.value = output ? exportMotion(data) : '';
  $('download').hidden = !output;
  $('confirm').textContent = output ? 'Скопировать' : 'Открыть в редакторе';
  $('confirm').onclick = output ? copyText : () => {
    try {
      const next = parseMotion(text.value);
      if (!Object.hasOwnProperty.call(names, next.target)) throw Error('Неизвестный тип движения');
      replace(next); modal.close();
    } catch { $('message').textContent = 'Не удалось прочитать анимацию. Вставьте текст полностью, включая фигурные скобки.'; }
  };
  modal.showModal(); text.focus();
  if (output) { text.select(); void copyText(); }
}
$('done').onclick = () => dialog(true);
$('import').onclick = () => dialog(false);
$('close').onclick = () => modal.close();
$('download').onclick = () => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text.value], { type: 'text/plain;charset=utf-8' }));
  a.download = `SpiderMotion-${data.target}.txt`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
window.addEventListener('keydown', e => {
  if (modal.open || (e.target as HTMLElement).matches('input,select,textarea')) return;
  if (e.code === 'Space') { e.preventDefault(); toggle(); }
  if (e.key === 'Delete') removeKey();
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); seek(tick + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1)); }
  if (e.ctrlKey || e.metaKey) {
    if (e.code === 'KeyZ' || e.code === 'KeyY') { e.preventDefault(); if (e.shiftKey || e.code === 'KeyY') restore(future, past); else restore(past, future); }
  }
});
refresh();
