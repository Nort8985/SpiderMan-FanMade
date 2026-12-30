import {
  MapHistory, MapIndex, builtinPrefabs, createEmptyDoc, parseMap, prefabStore, serializeMap, summarize, validateMap,
  type MapDoc, type MapEntity, type MapKind, type Prefab,
} from '../../engine/map';
import { createEditor, ADD_LABEL, ADDABLE_KINDS } from './editor';
import { createStage, type GizmoMode } from './stage';
import { clearDraft, loadDraft, saveDraft } from './draft';
import { DEFAULT_PUBLISH, publishMap, publishPathFor } from './publish';
import { DEFAULT_HIDDEN, KIND_DOT, KIND_LABEL, KIND_ORDER, syncDerivedData } from './visual';
import { issueCounts, issuesById, lintMap, type MapIssue } from './lint';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);
const btn = (id: string) => $<HTMLButtonElement>(id);

const ICONS: Record<string, string> = {
  check: 'M4 13l5 5L20 6', close: 'M5 5l14 14M5 19L19 5', plus: 'M12 4v16M4 12h16',
  undo: 'M9 5L3 11l6 6M3 11h11q7 0 7 8', redo: 'M15 5l6 6-6 6M21 11H10q-7 0-7 8',
  import: 'M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5', save: 'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
  copy: 'M8 8h12v13H8zM4 16V3h12',
};
document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
  const id = el.dataset.icon!;
  el.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="${ICONS[id] ?? ''}"/></svg>`);
  if (el.title) el.setAttribute('aria-label', el.title);
});

const statusEl = $('status');
const loadingEl = $('loading');
const canvas = $<HTMLCanvasElement>('scene');
const treeEl = $('tree');
const searchEl = input('search');
const inspectorEl = $('inspector');
const modal = $<HTMLDialogElement>('modal');
const pubDialog = $<HTMLDialogElement>('pubDialog');
const TOKEN_KEY = 'spider-map-editor.github-token';
const MERIDIAN_BASE = 'meridian.map.json';

let doc: MapDoc = createEmptyDoc();
let index = new MapIndex(doc);
const history = new MapHistory(150);
let stage: ReturnType<typeof createStage>;
let editor: ReturnType<typeof createEditor>;
let currentMode: GizmoMode = 'translate';
let snapOn = false;
let dirty = false;
let baseName = 'meridian.map.json';
let draftTimer = 0;
let lastDraftSave = 0;
let draftFailed = false;
let query = '';
let showProblems = false;
let issuesDirty = true;
let issues: MapIssue[] = [];
let issueIndex = new Map<string, MapIssue[]>();
/** Режим «привязать к крыше»: следующий клик по сцене ставит объект на поверхность. */
let placeKind: MapKind | null = null;
/** Последний вид, выбранный в панели «Добавить» — его поставит кнопка «На крышу». */
let lastAddKind: MapKind = 'prop';
/** Свои префабы пользователя (localStorage) поверх встроенных. */
let userPrefabs: Prefab[] = prefabStore.load();
/** Префаб, который ставится кликом по поверхности (режим «На поверхность»). */
let placePrefab: Prefab | null = null;
let expanded = new Set<MapKind>(['building', 'road', 'bridge', 'roof', 'patch', 'prop', 'sign', 'entity', 'spawn']);
const hiddenKinds = new Set<MapKind>(DEFAULT_HIDDEN);

function setStatus(text: string, isDirty = false): void {
  statusEl.textContent = text;
  statusEl.classList.toggle('dirty', isDirty);
}

function markDirty(): void {
  dirty = true;
  issuesDirty = true;
  setStatus('Есть несохранённые изменения · черновик сохраняется автоматически', true);
  scheduleDraft();
}

function scheduleDraft(): void {
  window.clearTimeout(draftTimer);
  draftTimer = window.setTimeout(() => { void saveDraftNow(); }, 700);
}

async function saveDraftNow(): Promise<void> {
  const now = Date.now();
  // Большая карта сериализуется небыстро — не чаще раза в секунду.
  if (now - lastDraftSave < 900) { scheduleDraft(); return; }
  lastDraftSave = now;
  const text = serializeMap(doc, { compact: true });
  // Основная карта — «draft» (её читает игра с ?map=draft); другие карты проекта — свой ключ.
  const ok = await saveDraft({ text, base: baseName, savedAt: now }, baseName === MERIDIAN_BASE ? undefined : `map:${currentMapId}`);
  draftFailed = !ok;
  if (!ok) setStatus('Черновик не сохранён (нет места в браузере) — скачайте файл', true);
  else if (dirty) setStatus(`Черновик сохранён · ${new Date(now).toLocaleTimeString('ru-RU')}`, true);
}

/** Пересчитывает замечания по всей карте (дубли id, выход за границы мира, нулевые размеры). */
function refreshIssues(): void {
  issues = lintMap(doc);
  issuesDirty = false;
  issueIndex = issuesById(issues);
  const { errors, warnings } = issueCounts(issues);
  const btnIssues = btn('issuesBtn');
  btnIssues.textContent = errors || warnings ? `Замечания: ${errors + warnings}` : 'Замечания';
  btnIssues.classList.toggle('has-errors', errors > 0);
  btnIssues.classList.toggle('has-warnings', errors === 0 && warnings > 0);
  btnIssues.disabled = errors + warnings === 0;
  btnIssues.title = errors + warnings ? `Ошибок: ${errors}, предупреждений: ${warnings} — показать` : 'Замечаний нет';
}

function validateNow(): boolean {
  const check = validateMap(doc);
  if (!check.ok) {
    const first = check.issues[0];
    setStatus(`Карта с ошибкой: ${first ? first.path + ' — ' + first.message : 'неизвестно'}`, true);
  }
  return check.ok;
}

// ── Иерархия ──
function renderTree(): void {
  if (issuesDirty) refreshIssues();
  const q = query.trim().toLowerCase();
  const selected = editor.selected();
  const byKind = new Map<MapKind, MapEntity[]>();
  for (const e of doc.entities) {
    if (q && !e.name.toLowerCase().includes(q) && !e.id.toLowerCase().includes(q)) continue;
    if (showProblems && !issueIndex.has(e.id)) continue;
    const list = byKind.get(e.kind);
    if (list) list.push(e); else byKind.set(e.kind, [e]);
  }
  const parts: string[] = [];
  for (const kind of KIND_ORDER) {
    const list = byKind.get(kind);
    if (!list || !list.length) continue;
    const open = q ? true : expanded.has(kind);
    const hidden = hiddenKinds.has(kind);
    parts.push(`<details class="group${hidden ? ' off' : ''}" data-kind="${kind}"${open ? ' open' : ''}>`);
    parts.push(`<summary><span class="dot" style="background:${KIND_DOT[kind]}"></span><span class="name">${KIND_LABEL[kind]}</span><span class="count">${list.length.toLocaleString('ru-RU')}</span><button class="eye" data-eye="${kind}" title="${hidden ? 'Показать слой' : 'Скрыть слой'}">${hidden ? '◌' : '●'}</button></summary>`);
    parts.push('<div class="items">');
    const LIMIT = 300;
    for (let i = 0; i < Math.min(list.length, LIMIT); i++) {
      const e = list[i];
      const active = e.id === selected ? ' active' : '';
      const vis = e.visible ? '' : ' hidden-item';
      const mine = issueIndex.get(e.id);
      const hasErr = !!mine?.some((i) => i.level === 'error');
      const mark = mine ? `<span class="warn ${hasErr ? 'err' : ''}" title="${escapeAttr(mine.map((i) => i.message).join('; '))}">${hasErr ? '✕' : '!'}</span>` : '';
      parts.push(`<div class="item${active}${vis}${mine ? ' has-issue' : ''}" role="treeitem" data-id="${escapeAttr(e.id)}" title="${escapeAttr(e.name)} · ${escapeAttr(e.id)}${mine ? ' — ' + escapeAttr(mine.map((i) => i.message).join('; ')) : ''}"><span class="name">${escapeHtml(e.name)}</span>${mark}<span class="id">${escapeHtml(e.id)}</span></div>`);
    }
    if (list.length > LIMIT) parts.push(`<div class="empty">…и ещё ${(list.length - LIMIT).toLocaleString('ru-RU')} — уточните поиск</div>`);
    parts.push('</div></details>');
  }
  treeEl.innerHTML = parts.length ? parts.join('') : `<div class="empty">${showProblems ? 'Замечаний нет — карта в порядке' : 'Ничего не найдено'}</div>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
}
const escapeAttr = escapeHtml;

treeEl.addEventListener('click', (ev) => {
  const target = ev.target as HTMLElement;
  const eye = target.closest<HTMLElement>('[data-eye]');
  if (eye) {
    ev.preventDefault();
    ev.stopPropagation();
    const kind = eye.dataset.eye as MapKind;
    const next = !hiddenKinds.has(kind);
    if (next) hiddenKinds.add(kind); else hiddenKinds.delete(kind);
    stage.setKindVisible(kind, !next);
    if (!next) expanded.add(kind);
    renderTree();
    return;
  }
  const item = target.closest<HTMLElement>('.item[data-id]');
  if (item) {
    editor.select(item.dataset.id ?? null);
    return;
  }
  // Раскрытие/сворачивание групп отслеживает обработчик toggle ниже.
});

searchEl.addEventListener('input', () => { query = searchEl.value; renderTree(); });

// ── Инспектор ──

function renderInspector(): void {
  const active = document.activeElement as HTMLElement | null;
  const activeId = active && inspectorEl.contains(active) ? active.id : '';
  const scrollTop = inspectorEl.scrollTop;
  const id = editor.selected();
  const e = id ? doc.entities[index.get(id)] : null;
  if (!e) {
    const s = summarize(doc);
    const chips = KIND_ORDER.filter((k) => s.byKind[k]).map((k) => `<span>${KIND_LABEL[k]}: ${(s.byKind[k] ?? 0).toLocaleString('ru-RU')}</span>`).join('');
    inspectorEl.innerHTML = `
      <div class="muted">Выберите объект кликом на сцене или в иерархии.<br>Гизмо двигает, вращает и масштабирует выбранное; изменения сразу попадают в документ карты.</div>
      <div class="insp-sec"><h3>Карта</h3>
        <div class="meta-grid">
          <label class="field"><span>Название</span><input id="metaName" value="${escapeAttr(doc.metadata.name)}" maxlength="80"></label>
          <label class="field"><span>Описание</span><input id="metaDesc" value="${escapeAttr(doc.metadata.description ?? '')}" maxlength="160"></label>
        </div>
        <div class="totals"><span>Всего: ${s.total.toLocaleString('ru-RU')}</span>${chips}</div>
      </div>
      <div class="insp-sec"><h3>Замечания</h3>
        ${issueCounts(issues).errors + issueCounts(issues).warnings === 0
          ? '<div class="muted">Карта в порядке: дублей id, объектов вне города и нулевых размеров нет.</div>'
          : `<div class="issues">${issues.slice(0, 12).map((i) => `<div class="issue ${i.level}">${escapeHtml(i.message)}${i.id ? ` <button class="link" data-goto="${escapeAttr(i.id)}">выбрать</button>` : ''}</div>`).join('')}${issues.length > 12 ? `<div class="muted">…и ещё ${issues.length - 12}</div>` : ''}</div>`}
      </div>
      <div class="insp-sec"><h3>Файл</h3>
        <div class="muted">Формат SpiderMap/1. «Сохранить» скачивает компактный JSON — его можно положить в public/meridian.map.json и загрузить в игру.</div>
      </div>`;
    const nameInput = $<HTMLInputElement>('metaName');
    nameInput.addEventListener('change', () => {
      const v = nameInput.value.trim() || 'Карта';
      editor.editMeta((m) => { m.name = v; });
      renderTree();
    });
    const descInput = $<HTMLInputElement>('metaDesc');
    descInput.addEventListener('change', () => {
      const v = descInput.value.trim() || undefined;
      editor.editMeta((m) => { m.description = v; });
    });
    for (const b of inspectorEl.querySelectorAll<HTMLElement>('[data-goto]')) {
      b.addEventListener('click', () => { editor.select(b.dataset.goto ?? null); stage.focus(); });
    }
    return;
  }
  const t = e.transform;
  const kinds = KIND_ORDER.map((k) => `<option value="${k}"${k === e.kind ? ' selected' : ''}>${KIND_LABEL[k]}</option>`).join('');
  inspectorEl.innerHTML = `
    <div class="insp-head"><span class="kinddot" style="background:${KIND_DOT[e.kind]}"></span><span class="kind">${KIND_LABEL[e.kind]}</span></div>
    <div class="insp-id">${escapeHtml(e.id)}</div>
    ${(issueIndex.get(e.id) ?? []).map((i) => `<div class="issue ${i.level}">${escapeHtml(i.message)}</div>`).join('')}
    <label class="field"><span>Имя</span><input id="fName" value="${escapeAttr(e.name)}" maxlength="80"></label>
    <label class="field"><span>Вид</span><select id="fKind">${kinds}</select></label>
    <label class="field"><span>Слой</span><input id="fLayer" value="${escapeAttr(e.layer)}" maxlength="40"></label>
    <label class="field"><span>Видимость</span><input id="fVisible" type="checkbox"${e.visible ? ' checked' : ''} style="justify-self:start;width:18px;height:18px;min-height:0"></label>

    <div class="insp-sec"><h3>Позиция</h3><div class="vec">
      <label><b>X</b><input id="px" type="number" step="0.1" value="${fmt(t.position.x)}"></label>
      <label><b>Y</b><input id="py" type="number" step="0.1" value="${fmt(t.position.y)}"></label>
      <label><b>Z</b><input id="pz" type="number" step="0.1" value="${fmt(t.position.z)}"></label>
    </div></div>
    <div class="insp-sec"><h3>Поворот, градусы</h3><div class="vec">
      <label><b>X</b><input id="rx" type="number" step="1" value="${fmt(deg(t.rotation.x))}"></label>
      <label><b>Y</b><input id="ry" type="number" step="1" value="${fmt(deg(t.rotation.y))}"></label>
      <label><b>Z</b><input id="rz" type="number" step="1" value="${fmt(deg(t.rotation.z))}"></label>
    </div></div>
    <div class="insp-sec"><h3>Масштаб</h3><div class="vec">
      <label><b>X</b><input id="sx" type="number" step="0.1" value="${fmt(t.scale.x)}"></label>
      <label><b>Y</b><input id="sy" type="number" step="0.1" value="${fmt(t.scale.y)}"></label>
      <label><b>Z</b><input id="sz" type="number" step="0.1" value="${fmt(t.scale.z)}"></label>
    </div></div>
    <div class="insp-sec"><h3>Данные объекта</h3>
      <textarea id="data" spellcheck="false">${escapeHtml(JSON.stringify(e.data, null, 2))}</textarea>
      <div id="dataError" class="data-error"></div>
    </div>
    <div class="actions">
      <button id="dupBtn" title="Дублировать (Ctrl+D)">Дублировать</button>
      <button id="focusBtn2" title="Навести камеру (F)">В камеру</button>
      <button id="resetTransform" title="Вернуть позицию/поворот/масштаб">Сбросить</button>
      <button id="delBtn" class="danger" title="Удалить (Delete)">Удалить</button>
    </div>`;

  const commit = (mutate: (x: MapEntity) => void | boolean) => editor.update(e.id, mutate);
  $('fName').addEventListener('change', () => { const v = input('fName').value.trim() || e.id; commit((x) => { x.name = v; }); });
  $<HTMLSelectElement>('fKind').addEventListener('change', () => { const v = $<HTMLSelectElement>('fKind').value as MapKind; lastAddKind = v; syncRoofButton(); commit((x) => { x.kind = v; }); });
  $('fLayer').addEventListener('change', () => { const v = input('fLayer').value.trim() || 'default'; commit((x) => { x.layer = v; }); });
  $('fVisible').addEventListener('change', () => { const v = input('fVisible').checked; commit((x) => { x.visible = v; }); });
  // Трансформ: при изменении любого поля собираем все девять значений и применяем разом.
  const applyVec = () => {
    const p = { x: num(input('px').value, t.position.x), y: num(input('py').value, t.position.y), z: num(input('pz').value, t.position.z) };
    const r = { x: rad(num(input('rx').value, deg(t.rotation.x))), y: rad(num(input('ry').value, deg(t.rotation.y))), z: rad(num(input('rz').value, deg(t.rotation.z))) };
    const sc = { x: num(input('sx').value, t.scale.x), y: num(input('sy').value, t.scale.y), z: num(input('sz').value, t.scale.z) };
    commit((x) => { x.transform.position = p; x.transform.rotation = r; x.transform.scale = sc; syncDerivedData(x); });
  };
  for (const idv of ['px', 'py', 'pz', 'rx', 'ry', 'rz', 'sx', 'sy', 'sz']) input(idv).addEventListener('change', applyVec);
  const dataEl = $<HTMLTextAreaElement>('data');
  const errEl = $('dataError');
  dataEl.addEventListener('change', () => {
    let parsed: unknown;
    try { parsed = JSON.parse(dataEl.value); } catch (err) { errEl.textContent = 'JSON с ошибкой: ' + (err instanceof Error ? err.message : String(err)); return; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { errEl.textContent = 'Данные объекта должны быть JSON-объектом'; return; }
    errEl.textContent = '';
    commit((x) => { x.data = parsed as Record<string, unknown>; });
  });
  dataEl.addEventListener('input', () => { errEl.textContent = ''; });
  $('dupBtn').addEventListener('click', () => editor.duplicate());
  $('delBtn').addEventListener('click', () => editor.remove());
  $('focusBtn2').addEventListener('click', () => stage.focus());
  $('resetTransform').addEventListener('click', () => {
    commit((x) => {
      x.transform.position = { x: 0, y: 0, z: 0 };
      x.transform.rotation = { x: 0, y: 0, z: 0 };
      x.transform.scale = { x: 1, y: 1, z: 1 };
      syncDerivedData(x);
    });
  });
  inspectorEl.scrollTop = scrollTop;
  if (activeId) {
    const again = document.getElementById(activeId) as HTMLElement | null;
    if (again && inspectorEl.contains(again)) again.focus({ preventScroll: true });
  }
}

/** Обновляет только девять полей трансформа во время перетаскивания гизмо. */
function syncTransformInputs(e: MapEntity): void {
  const t = e.transform;
  const set = (id: string, v: number) => { const el = document.getElementById(id) as HTMLInputElement | null; if (el && document.activeElement !== el) el.value = fmt(v); };
  set('px', t.position.x); set('py', t.position.y); set('pz', t.position.z);
  set('rx', deg(t.rotation.x)); set('ry', deg(t.rotation.y)); set('rz', deg(t.rotation.z));
  set('sx', t.scale.x); set('sy', t.scale.y); set('sz', t.scale.z);
}

const fmt = (v: number): string => String(Math.round(v * 1000) / 1000);
const deg = (r: number): number => r * 180 / Math.PI;
const rad = (d: number): number => d * Math.PI / 180;
const num = (s: string, fallback: number): number => { const v = Number(s); return Number.isFinite(v) ? v : fallback; };

function renderStatus(): void {
  issuesDirty = true;
  const h = editor.history();
  btn('undo').disabled = !h.canUndo;
  btn('redo').disabled = !h.canRedo;
  btn('undo').title = h.canUndo ? `Отменить: ${h.peekUndoLabel() ?? 'правка'} (Ctrl+Z)` : 'Отменить (Ctrl+Z)';
  btn('redo').title = 'Повторить (Ctrl+Y)';
  if (dirty) setStatus(`Есть несохранённые изменения · ${doc.entities.length.toLocaleString('ru-RU')} объектов`, true);
  else setStatus(`${baseName} · ${doc.entities.length.toLocaleString('ru-RU')} объектов · изменений нет`);
  void draftFailed;
}

// ── Панель добавления ──
const addList = $('addList');
for (const kind of ADDABLE_KINDS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.kind = kind;
  b.innerHTML = `<span style="--dot:${KIND_DOT[kind]}"></span>${ADD_LABEL[kind] ?? KIND_LABEL[kind]}`;
  b.style.setProperty('--dot', KIND_DOT[kind]);
  b.addEventListener('click', () => { lastAddKind = kind; syncRoofButton(); editor.add(kind); refreshIssues(); renderTree(); });
  b.addEventListener('contextmenu', (ev) => { ev.preventDefault(); lastAddKind = kind; syncRoofButton(); startPlaceOnSurface(kind); });
  addList.appendChild(b);
}

// ── Префабы ──
const prefabList = $<HTMLSelectElement>('prefabList');
const prefabInfo = $('prefabInfo');
function allPrefabs(): Prefab[] { return [...builtinPrefabs(), ...userPrefabs]; }
function renderPrefabs(): void {
  const all = allPrefabs();
  // По умолчанию выбран первый встроенный префаб — кнопка «Вставить» работает сразу.
  const cur = prefabList.value || (all[0]?.id ?? '');
  prefabList.replaceChildren();
  for (const p of all) {
    const o = document.createElement('option');
    o.value = p.id;
    o.textContent = p.name + (userPrefabs.some((u) => u.id === p.id) ? ' · мой' : '');
    prefabList.appendChild(o);
  }
  if (cur && all.some((p) => p.id === cur)) prefabList.value = cur;
  syncPrefabInfo();
}
function currentPrefab(): Prefab | null {
  return allPrefabs().find((p) => p.id === prefabList.value) ?? null;
}
function syncPrefabInfo(): void {
  const p = currentPrefab();
  prefabInfo.textContent = p ? `${p.description ?? ''} · объектов: ${p.entities.length}` : 'Нет префабов';
  btn('prefabDelete').disabled = !p || !userPrefabs.some((u) => u.id === p.id);
}
prefabList.addEventListener('change', syncPrefabInfo);
function insertCurrentPrefab(at?: { x: number; y: number; z: number }): void {
  const p = currentPrefab();
  if (!p) return;
  const list = editor.insertPrefab(p, at);
  refreshIssues();
  renderTree();
  if (list.length) setStatus(`Вставлен префаб «${p.name}»: ${list.length} об.`, true);
}
btn('prefabInsert').addEventListener('click', () => insertCurrentPrefab());
btn('prefabSurface').addEventListener('click', () => {
  const p = currentPrefab();
  if (!p) return;
  placePrefab = p;
  placeKind = null;
  setPlaceHint();
  setStatus(`Кликните по крыше или поверхности, чтобы поставить «${p.name}» · Esc — отмена`, true);
});
btn('prefabDelete').addEventListener('click', () => {
  const p = currentPrefab();
  if (!p) return;
  userPrefabs = userPrefabs.filter((u) => u.id !== p.id);
  prefabStore.save(userPrefabs);
  renderPrefabs();
  setStatus(`Свой префаб «${p.name}» удалён`);
});
btn('prefabSave').addEventListener('click', () => {
  const p = editor.prefabFromSelection();
  if (!p) { setStatus('Сначала выберите объект, из которого собрать префаб', true); return; }
  // id из выделения уникален по времени; имя можно поправить в диалоге не обязательно — пишем как есть.
  userPrefabs.push(p);
  prefabStore.save(userPrefabs);
  renderPrefabs();
  prefabList.value = p.id;
  syncPrefabInfo();
  setStatus(`Сохранён свой префаб «${p.name}» (${p.entities.length} об.)`, true);
});
renderPrefabs();

// ── Режимы гизмо ──
function setMode(mode: GizmoMode): void {
  currentMode = mode;
  for (const m of ['translate', 'rotate', 'scale'] as const) {
    const b = btn(m === 'translate' ? 'modeTranslate' : m === 'rotate' ? 'modeRotate' : 'modeScale');
    b.setAttribute('aria-pressed', String(m === mode));
  }
  stage.setMode(mode);
}
for (const m of ['translate', 'rotate', 'scale'] as const) {
  const b = btn(m === 'translate' ? 'modeTranslate' : m === 'rotate' ? 'modeRotate' : 'modeScale');
  b.addEventListener('click', () => setMode(m));
}
btn('snap').addEventListener('click', () => {
  snapOn = !snapOn;
  btn('snap').setAttribute('aria-pressed', String(snapOn));
  stage.setSnap(snapOn);
});

// ── Привязать к крыше: правый клик по кнопке вида или кнопка «На крышу» ──
function setPlaceHint(): void {
  const hint = document.getElementById('hint');
  if (!hint) return;
  if (placeKind) hint.textContent = `Кликните по крыше или поверхности, чтобы поставить: ${KIND_LABEL[placeKind]} · Esc — отмена`;
  else if (placePrefab) hint.textContent = `Кликните по крыше или поверхности, чтобы поставить префаб «${placePrefab.name}» · Esc — отмена`;
  else hint.textContent = 'Клик — выбрать · гизмо — двигать · колесо — масштаб · правая кнопка — камера';
  canvas.style.cursor = placeKind || placePrefab ? 'crosshair' : '';
}
function startPlaceOnSurface(kind: MapKind): void {
  placeKind = kind;
  setPlaceHint();
  setStatus(`Выберите место на крыше или земле для «${KIND_LABEL[kind]}» (Esc — отмена)`, true);
}
function cancelPlace(): void {
  if (!placeKind && !placePrefab) return;
  placeKind = null;
  placePrefab = null;
  setPlaceHint();
  renderStatus();
}
// В режиме привязки клик по сцене ставит объект, а не выбирает существующий:
// pointerdown в фазе захвата срабатывает раньше OrbitControls и гизмо, поэтому просто
// запоминаем точку, а на pointerup ставим объект и гасим выбор.
let placeDown: { x: number; y: number } | null = null;
canvas.addEventListener('pointerdown', (ev) => {
  if ((!placeKind && !placePrefab) || ev.button !== 0) return;
  placeDown = { x: ev.clientX, y: ev.clientY };
}, true);
canvas.addEventListener('pointerup', (ev) => {
  if ((!placeKind && !placePrefab) || ev.button !== 0 || !placeDown) return;
  const moved = Math.hypot(ev.clientX - placeDown.x, ev.clientY - placeDown.y);
  placeDown = null;
  if (moved > 6) return;
  ev.stopImmediatePropagation();
  const hit = stage.surfaceAt(ev.clientX, ev.clientY);
  if (!hit) { cancelPlace(); return; }
  const kind = placeKind;
  const prefab = placePrefab;
  placeKind = null;
  placePrefab = null;
  setPlaceHint();
  if (prefab) {
    insertCurrentPrefab(hit.point);
    if (prefab) setStatus(`Префаб «${prefab.name}» поставлен: ${hit.surface === 'ground' ? 'земля' : 'поверхность'} y=${hit.point.y.toFixed(2)}`, true);
    return;
  }
  if (!kind) return;
  const e = editor.add(kind, hit.point);
  refreshIssues();
  renderTree();
  if (e) setStatus(`Добавлено: ${KIND_LABEL[kind]} · ${hit.surface === 'ground' ? 'земля' : 'поверхность'} y=${hit.point.y.toFixed(2)}`, true);
}, true);

// ── Модальное окно JSON ──
let modalMode: 'export' | 'new' | 'import' = 'export';
function openModal(mode: 'export' | 'new' | 'import', title: string, message: string, text: string, confirmLabel: string): void {
  modalMode = mode;
  $('dialogTitle').textContent = title;
  $('message').textContent = message;
  $<HTMLTextAreaElement>('text').value = text;
  $('confirm').textContent = confirmLabel;
  $('apply').hidden = mode === 'export' ? false : true;
  $('message').textContent = message;
  modal.showModal();
}
btn('close').addEventListener('click', () => modal.close());
modal.addEventListener('click', (ev) => { if (ev.target === modal) modal.close(); });

function parseImport(text: string): MapDoc {
  const next = parseMap(text);
  const check = validateMap(next);
  if (!check.ok) throw new Error(check.issues[0] ? `${check.issues[0].path}: ${check.issues[0].message}` : 'карта невалидна');
  return next;
}

function applyModalText(mode: 'new' | 'import'): void {
  try {
    const next = parseImport($<HTMLTextAreaElement>('text').value);
    editor.replaceDoc(next, mode === 'new' ? 'новая карта' : 'импорт');
    baseName = next.metadata.name ? `${next.metadata.name}.map.json` : 'map.json';
    dirty = true;
    editor.refreshUi();
    void saveDraftNow();
    modal.close();
  } catch (err) {
    $('message').textContent = 'Не удалось загрузить карту: ' + (err instanceof Error ? err.message : String(err));
  }
}
$('confirm').addEventListener('click', () => {
  if (modalMode === 'export') { modal.close(); return; }
  applyModalText(modalMode);
});
// В окне экспорта текст можно поправить и загрузить обратно в редактор.
$('apply').addEventListener('click', () => applyModalText('import'));

btn('exportBtn').addEventListener('click', () => {
  const text = serializeMap(doc, { compact: true });
  openModal('export', 'JSON карты', `Формат SpiderMap/1, компактная запись: ${(new Blob([text]).size / 1048576).toFixed(2)} МБ, ${doc.entities.length.toLocaleString('ru-RU')} объектов. Этот текст можно сохранить в meridian.map.json.`, text, 'Готово');
});
$('copy').addEventListener('click', async () => {
  const text = $<HTMLTextAreaElement>('text');
  try { await navigator.clipboard.writeText(text.value); $('message').textContent = 'Скопировано в буфер обмена.'; }
  catch {
    text.select();
    $('message').textContent = 'Буфер недоступен — текст выделен, нажмите Ctrl+C.';
  }
});
function downloadCurrent(): void {
  const text = serializeMap(doc, { compact: true });
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = baseName.endsWith('.json') ? baseName : 'meridian.map.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  dirty = false;
  renderStatus();
  setStatus(`Скачан ${a.download} · ${(blob.size / 1048576).toFixed(2)} МБ`);
}
$('download').addEventListener('click', () => { downloadCurrent(); modal.close(); });
btn('saveBtn').addEventListener('click', () => {
  if (!validateNow()) return;
  downloadCurrent();
});

btn('newBtn').addEventListener('click', () => {
  const next = createEmptyDoc({ name: 'Новая карта', description: 'Карта из редактора' });
  openModal('new', 'Новая карта', 'Текущая карта будет заменена пустой. Несохранённые изменения пропадут (черновик перезапишется).', JSON.stringify(next, null, 2), 'Создать');
});

// ── Открыть / импорт файла ──
btn('openBtn').addEventListener('click', () => input('file').click());
input('file').addEventListener('change', async () => {
  const file = input('file').files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const next = parseImport(text);
    editor.replaceDoc(next, file.name);
    baseName = file.name.endsWith('.json') ? file.name : `${file.name}.json`;
    dirty = true;
    editor.refreshUi();
    setStatus(`Открыт ${file.name} · ${next.entities.length.toLocaleString('ru-RU')} объектов`, true);
    void saveDraftNow();
  } catch (err) {
    setStatus('Ошибка файла: ' + (err instanceof Error ? err.message : String(err)), true);
    window.alert('Не удалось открыть карту: ' + (err instanceof Error ? err.message : String(err)));
  } finally {
    input('file').value = '';
  }
});

// ── Кнопки сцены ──
btn('undo').addEventListener('click', () => { editor.undo(); refreshIssues(); renderTree(); });
btn('redo').addEventListener('click', () => { editor.redo(); refreshIssues(); renderTree(); });
btn('focusBtn').addEventListener('click', () => stage.focus());
btn('topBtn').addEventListener('click', () => stage.topView());
btn('resetViewBtn').addEventListener('click', () => stage.resetView());
btn('showAll').addEventListener('click', () => {
  for (const kind of KIND_ORDER) { hiddenKinds.delete(kind); stage.setKindVisible(kind, true); }
  renderTree();
});
btn('issuesBtn').addEventListener('click', () => {
  showProblems = !showProblems;
  btn('issuesBtn').setAttribute('aria-pressed', String(showProblems));
  for (const kind of KIND_ORDER) { hiddenKinds.delete(kind); stage.setKindVisible(kind, true); }
  renderTree();
});
btn('roofBtn').addEventListener('click', () => startPlaceOnSurface(lastAddKind));
/** Подпись кнопки «На крышу» показывает, какой вид будет поставлен. */
function syncRoofButton(): void { btn('roofBtn').textContent = `На крышу: ${ADD_LABEL[lastAddKind] ?? KIND_LABEL[lastAddKind]}`; }
syncRoofButton();
const leftPanel = document.querySelector<HTMLElement>('aside.left')!;
const rightPanel = document.querySelector<HTMLElement>('aside.right')!;
// На узком экране панели — выдвижные шторки поверх сцены; открываем по одной.
$('panelLeft').addEventListener('click', () => { const open = !leftPanel.classList.contains('open'); leftPanel.classList.toggle('open', open); if (open) rightPanel.classList.remove('open'); });
$('panelRight').addEventListener('click', () => { const open = !rightPanel.classList.contains('open'); rightPanel.classList.toggle('open', open); if (open) leftPanel.classList.remove('open'); });

// ── Клавиатура ──
function typing(ev: KeyboardEvent): boolean {
  const t = ev.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}
window.addEventListener('keydown', (ev) => {
  const mod = ev.ctrlKey || ev.metaKey;
  if (mod && ev.code === 'KeyZ' && !ev.shiftKey) { if (typing(ev)) return; ev.preventDefault(); editor.undo(); refreshIssues(); renderTree(); return; }
  if (mod && (ev.code === 'KeyY' || (ev.code === 'KeyZ' && ev.shiftKey))) { if (typing(ev)) return; ev.preventDefault(); editor.redo(); refreshIssues(); renderTree(); return; }
  if (mod && ev.code === 'KeyS') { ev.preventDefault(); btn('saveBtn').click(); return; }
  if (mod && ev.code === 'KeyD') { ev.preventDefault(); editor.duplicate(); return; }
  if (typing(ev)) return;
  if (ev.code === 'Escape' && (placeKind || placePrefab)) { cancelPlace(); return; }
  if (ev.code === 'Delete' || ev.code === 'Backspace') { ev.preventDefault(); editor.remove(); refreshIssues(); renderTree(); }
  else if (ev.code === 'KeyF') { stage.focus(); }
  else if (ev.code === 'KeyW') { setMode('translate'); }
  else if (ev.code === 'KeyE') { setMode('rotate'); }
  else if (ev.code === 'KeyR') { setMode('scale'); }
  else if (ev.code === 'Escape') { editor.select(null); }
});

window.addEventListener('beforeunload', () => {
  if (dirty && !draftFailed) void saveDraftNow();
});

// ── Играть текущей картой и публикация в main ──
/** Ссылка на игру рядом с редактором: index.html в той же папке (dev и build/map). */
function gameUrl(): string {
  return new URL('./index.html?map=draft&fallback=file', location.href).href;
}

btn('playBtn').addEventListener('click', async (ev) => {
  // Сначала дожидаемся записи черновика, иначе игра возьмёт старую версию карты.
  window.clearTimeout(draftTimer);
  const text = serializeMap(doc, { compact: true });
  const ok = await saveDraft({ text, base: baseName, savedAt: Date.now() });
  if (!ok) { setStatus('Не удалось сохранить черновик для игры', true); return; }
  // После ручного сохранения черновика сообщение «Есть несохранённые изменения» больше не врёт.
  setStatus(`Черновик для игры сохранён · ${new Date().toLocaleTimeString('ru-RU')}`, true);
  // Ctrl/⌘+клик открывает игру в текущей вкладке (удобно на телефоне), обычный клик — в новой.
  if (ev.ctrlKey || ev.metaKey) location.href = gameUrl();
  else window.open(gameUrl(), '_blank', 'noopener');
});

function openPublish(): void {
  if (!validateNow()) return;
  const s = summarize(doc);
  const pubPath = publishPathFor(currentMapId);
  $('pubInfo').innerHTML = `Карта уйдёт одним коммитом в <b>${escapeHtml(pubPath)}</b> ветки <b>main</b> репозитория <b>${DEFAULT_PUBLISH.owner}/${DEFAULT_PUBLISH.repo}</b>. После этого GitHub Pages сам пересоберёт игру.`;
  $('pubDiff').textContent = `В карте ${s.total.toLocaleString('ru-RU')} объектов (${Object.entries(s.byKind).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${KIND_LABEL[k as MapKind] ?? k}: ${n}`).join(', ')}…). Файл: ${(new Blob([serializeMap(doc, { compact: true })]).size / 1048576).toFixed(2)} МБ.`;
  $('pubGo').textContent = 'Опубликовать';
  const token = $<HTMLInputElement>('pubToken');
  try { token.value = localStorage.getItem(TOKEN_KEY) ?? ''; } catch { /* хранилище недоступно */ }
  $('pubStatus').textContent = '';
  $('pubStatus').className = '';
  btn('pubGo').disabled = false;
  pubDialog.showModal();
}

btn('publishBtn').addEventListener('click', openPublish);
$('pubClose').addEventListener('click', () => pubDialog.close());
$('pubCancel').addEventListener('click', () => pubDialog.close());
pubDialog.addEventListener('click', (ev) => { if (ev.target === pubDialog) pubDialog.close(); });

$('pubGo').addEventListener('click', async () => {
  const token = $<HTMLInputElement>('pubToken').value.trim();
  const message = $<HTMLInputElement>('pubMessage').value.trim() || 'Карта из редактора';
  const remember = $<HTMLInputElement>('pubRemember').checked;
  const status = $('pubStatus');
  const go = btn('pubGo');
  if (!token) { status.className = 'err'; status.textContent = 'Введите токен GitHub (fine-grained, Contents: read/write на этот репозиторий). Токен хранится только в этом браузере.'; $<HTMLInputElement>('pubToken').focus(); return; }
  go.disabled = true;
  status.className = '';
  status.textContent = 'Отправляем карту в main…';
  try {
    if (remember) { try { localStorage.setItem(TOKEN_KEY, token); } catch { /* не запоминается */ } }
    else { try { localStorage.removeItem(TOKEN_KEY); } catch { /* ок */ } }
    const text = serializeMap(doc, { compact: true });
    const res = await publishMap(text, { ...DEFAULT_PUBLISH, path: publishPathFor(currentMapId), retryOnConflict: true }, token, message);
    status.className = res.ok ? 'ok' : 'err';
    status.textContent = res.message;
    if (res.ok) {
      dirty = false;
      renderStatus();
      if (res.commit) {
        // Ссылка на коммит в GitHub — чтобы сразу увидеть, что ушло в main.
        status.insertAdjacentHTML('beforeend', ` <a href="https://github.com/${DEFAULT_PUBLISH.owner}/${DEFAULT_PUBLISH.repo}/commit/${res.commit}" target="_blank" rel="noopener" style="color:#8fb4ff">открыть коммит</a>`);
      }
      setTimeout(() => { if (pubDialog.open && res.ok) pubDialog.close(); }, res.unchanged ? 900 : 1800);
    }
  } finally {
    go.disabled = false;
  }
});

// ── Карты проекта (public/maps/index.json) ──
interface MapEntry { id: string; name: string; file: string; description?: string }
const mapsDialog = $<HTMLDialogElement>('mapsDialog');
let mapList: MapEntry[] = [];
let currentMapId = 'meridian';
async function loadMapIndex(): Promise<MapEntry[]> {
  try {
    const res = await fetch('maps/index.json', { cache: 'no-store' });
    if (!res.ok) return [];
    const data = await res.json() as { maps?: unknown };
    const list = Array.isArray(data.maps) ? data.maps : [];
    return list.filter((m): m is MapEntry => !!m && typeof m === 'object' && typeof (m as MapEntry).id === 'string' && typeof (m as MapEntry).file === 'string');
  } catch { return []; }
}
function mapUrl(entry: MapEntry): string { return 'maps/' + entry.file; }
/** Основная карта всегда первая: она лежит в корне (meridian.map.json), а не в public/maps/. */
function allMaps(): MapEntry[] {
  const main: MapEntry = { id: 'meridian', name: 'Меридиан', file: 'meridian.map.json', description: 'Основная карта проекта' };
  return [main, ...mapList.filter((m) => m.id !== 'meridian')];
}
function renderMaps(): void {
  const listEl = $('mapsList');
  const rows: string[] = [];
  for (const m of allMaps()) {
    const cur = m.id === currentMapId ? ' cur' : '';
    rows.push(`<button type="button" class="${cur}" data-map="${escapeAttr(m.id)}"><span>${escapeHtml(m.name)}${cur ? ' · открыта' : ''}<small>${escapeHtml(m.file)}</small></span><small>${escapeHtml(m.description ?? '')}</small></button>`);
  }
  if (mapList.filter((m) => m.id !== 'meridian').length === 0) rows.push('<div class="muted">Других карт пока нет: добавьте файл в <b>public/maps/</b> и строку в <b>public/maps/index.json</b> — карта появится здесь и в настройках игры.</div>');
  listEl.innerHTML = rows.join('');
  for (const b of listEl.querySelectorAll<HTMLElement>('[data-map]')) {
    b.addEventListener('click', () => { void openProjectMap(b.dataset.map ?? ''); });
  }
}
async function openProjectMap(id: string): Promise<void> {
  const entry = allMaps().find((m) => m.id === id);
  if (!entry) return;
  try {
    const res = await fetch(id === 'meridian' ? 'meridian.map.json' : mapUrl(entry), { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const next = parseImport(await res.text());
    editor.replaceDoc(next, entry.name);
    baseName = entry.file;
    currentMapId = entry.id;
    dirty = true;
    editor.refreshUi();
    void saveDraftNow();
    // Адрес помечает открытую карту: перезагрузка вкладки вернёт её же.
    try { window.history.replaceState(null, '', `${location.pathname}?map=${encodeURIComponent(entry.id)}`); } catch { /* адрес не меняем */ }
    setStatus(`Открыта карта «${entry.name}» · ${next.entities.length.toLocaleString('ru-RU')} объектов`, true);
    mapsDialog.close();
  } catch (err) {
    $('mapsInfo').textContent = 'Не удалось открыть карту: ' + (err instanceof Error ? err.message : String(err));
  }
}
btn('mapsBtn').addEventListener('click', async () => {
  mapList = await loadMapIndex();
  renderMaps();
  mapsDialog.showModal();
});
$('mapsClose').addEventListener('click', () => mapsDialog.close());
$('mapsCancel').addEventListener('click', () => mapsDialog.close());
mapsDialog.addEventListener('click', (ev) => { if (ev.target === mapsDialog) mapsDialog.close(); });

// ── Запуск ──
async function fetchDefault(): Promise<{ text: string; name: string }> {
  const res = await fetch('meridian.map.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { text: await res.text(), name: 'meridian.map.json' };
}

async function boot(): Promise<void> {
  let text: string | null = null;
  let fromDraft = false;
  // ?fresh=1 — открыть исходную карту, не восстанавливая черновик (для отладки).
  const params = new URLSearchParams(location.search);
  const fresh = params.has('fresh');
  const askedMap = params.get('map');
  if (askedMap && askedMap !== 'file' && askedMap !== 'draft') {
    // ?map=<id из public/maps/index.json> — открыть конкретную карту проекта.
    const list = await loadMapIndex();
    const entry = list.find((m) => m.id === askedMap);
    if (entry) {
      try {
        const res = await fetch(mapUrl(entry), { cache: 'no-store' });
        if (res.ok) { text = await res.text(); baseName = entry.file; currentMapId = entry.id; }
      } catch { /* откат к обычной загрузке */ }
    }
  }
  if (!text && !fresh) {
    try {
      // Основная карта восстанавливается из «draft» (его же читает игра с ?map=draft),
      // другие карты проекта — из своей записи по имени файла.
      const draft = await loadDraft(askedMap && askedMap !== 'file' && askedMap !== 'draft' && askedMap !== 'meridian' ? `map:${askedMap}` : undefined);
      if (draft?.text) {
        text = draft.text;
        baseName = draft.base || 'meridian.map.json';
        fromDraft = true;
      }
    } catch { /* черновика нет */ }
  }
  if (!text) {
    const loaded = await fetchDefault();
    text = loaded.text;
    baseName = loaded.name;
  }
  doc = parseMap(text);
  const check = validateMap(doc);
  if (!check.ok) throw new Error('Карта повреждена: ' + (check.issues[0]?.message ?? 'неизвестно'));
  index = new MapIndex(doc);

  const ui = {
    renderTree,
    renderInspector,
    renderStatus,
    syncTransform: syncTransformInputs,
  };
  stage = createStage(canvas, doc, {
    onSelect(id) { if (editor.selected() !== id) editor.select(id); },
    onEditStart(id) { editor.beginEdit(id); },
    onEdit(e) { editor.editTransform(e.id); },
    onEditEnd(id) { editor.endEdit(id); },
  }, hiddenKinds);
  editor = createEditor(doc, index, history, stage, ui, markDirty);

  renderTree();
  renderInspector();
  renderStatus();
  if (fromDraft) { dirty = true; setStatus(`Восстановлен черновик (${baseName}) · ${doc.entities.length.toLocaleString('ru-RU')} объектов`, true); }
  loadingEl.style.display = 'none';
  setMode(currentMode);
  refreshIssues();
  renderTree();
  validateNow();

  // Отладочная ручка для браузерных проверок (как window.__game у игры).
  (window as unknown as { __mapEditor?: unknown }).__mapEditor = {
    doc: () => doc,
    mapId: () => currentMapId,
    prefabs: () => allPrefabs(),
    insertPrefab: (id: string) => { const p = allPrefabs().find((x) => x.id === id); if (!p) return 0; prefabList.value = id; insertCurrentPrefab(); return editor.selected() ? 1 : 0; },
    editor,
    stage,
    history,
    saveDraftNow,
    clearDraft: async () => { await clearDraft(); dirty = false; },
    mode: () => currentMode,
    lint: () => lintMap(doc),
    scene: () => editor.scene(),
  };
}

boot().catch((err) => {
  loadingEl.textContent = 'Не удалось загрузить редактор: ' + (err instanceof Error ? err.message : String(err));
  setStatus('Ошибка загрузки');
});
