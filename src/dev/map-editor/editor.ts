import type { MapDoc, MapEntity, MapKind } from '../../engine/map';
import {
  addWithPatch, cloneEntity, defaultEntity, duplicateWithPatch,
  removeWithPatch, type EntityPatch, type MapHistory, type MapIndex,
} from '../../engine/map';
import { syncDerivedData } from './visual';

export interface EditorApi {
  doc(): MapDoc;
  index(): MapIndex;
  history(): MapHistory;
  selected(): string | null;
  select(id: string | null): void;
  /** Запоминает состояние «до» для перетаскивания гизмо. */
  beginEdit(id: string): void;
  /** Применяет изменение transform (уже записанное в сущность) и обновляет сцену/инспектор. */
  editTransform(id: string): void;
  /** Завершает перетаскивание: если что-то изменилось — пишет патч в историю. */
  endEdit(id: string): void;
  /** Меняет сущность через мутатор с записью в историю (инспектор). */
  update(id: string, mutate: (e: MapEntity) => void | boolean): void;
  /** Синхронизирует поля инспектора после undo/redo/замены документа. */
  refreshUi(): void;
  add(kind: MapKind): MapEntity | null;
  duplicate(id?: string | null): MapEntity | null;
  remove(id?: string | null): void;
  undo(): void;
  redo(): void;
  /** Полная замена документа (импорт, новая карта, сброс). История очищается. */
  replaceDoc(next: MapDoc, label: string): void;
  /** Сбрасывает кэши после undo/redo. */
  afterHistory(): void;
}

export interface EditorUi {
  renderTree(): void;
  renderInspector(): void;
  renderStatus(): void;
  /** Лёгкое обновление полей трансформа при перетаскивании гизмо (без перестройки инспектора). */
  syncTransform(e: MapEntity): void;
}

export function createEditor(
  doc: MapDoc,
  index: MapIndex,
  history: MapHistory,
  stage: {
    rebuild(kind?: MapKind): void;
    refresh(id: string): void;
    select(id: string | null): void;
    focus(id?: string | null): void;
    placePoint(): { x: number; y: number; z: number };
    selectedPosition(): { x: number; y: number; z: number } | null;
  },
  ui: EditorUi,
  onDirty: () => void,
): EditorApi {
  let selected: string | null = null;
  let editing: { id: string; before: MapEntity } | null = null;

  const entity = (id: string | null): MapEntity | null => {
    if (!id) return null;
    const i = index.get(id);
    return i >= 0 ? doc.entities[i] : null;
  };

  function select(id: string | null): void {
    const next = id && entity(id) ? id : null;
    if (next === selected) return;
    selected = next;
    stage.select(selected);
    ui.renderTree();
    ui.renderInspector();
  }

  function record(patch: EntityPatch | null): void {
    if (!patch) return;
    history.record(patch);
    onDirty();
    ui.renderStatus();
  }

  function afterStructure(): void {
    onDirty();
    ui.renderStatus();
    ui.renderTree();
    ui.renderInspector();
  }

  return {
    doc: () => doc,
    index: () => index,
    history: () => history,
    selected: () => selected,
    select,

    beginEdit(id) {
      const e = entity(id);
      editing = e ? { id, before: cloneEntity(e) } : null;
    },

    editTransform(id) {
      const e = entity(id);
      if (!e) return;
      syncDerivedData(e);
      stage.refresh(id);
      if (selected === id) ui.syncTransform(e);
      onDirty();
      ui.renderStatus();
    },

    endEdit(id) {
      const e = entity(id);
      const before = editing && editing.id === id ? editing.before : null;
      editing = null;
      if (!e || !before) return;
      const after = cloneEntity(e);
      if (JSON.stringify(before) === JSON.stringify(after)) return;
      record({ id, before, after, index: index.get(id) });
      ui.renderTree();
      ui.renderInspector();
    },

    update(id, mutate) {
      const i = index.get(id);
      if (i < 0) return;
      const e = doc.entities[i];
      const before = cloneEntity(e);
      if (mutate(e) === false) {
        // Мутатор отказался от правки — возвращаем сущность как было.
        doc.entities[i] = before;
        if (selected === id) ui.renderInspector();
        return;
      }
      const after = cloneEntity(e);
      if (JSON.stringify(before) === JSON.stringify(after)) return;
      const structural = before.name !== after.name || before.kind !== after.kind
        || before.visible !== after.visible || before.layer !== after.layer;
      record({ id, before, after, index: i });
      if (structural) {
        stage.rebuild(after.kind);
        if (before.kind !== after.kind) stage.rebuild(before.kind);
        if (selected === id) stage.select(id);
        ui.renderTree();
      } else {
        stage.refresh(id);
      }
      if (selected === id) ui.renderInspector();
    },

    add(kind) {
      // Новый объект ставится рядом с выбранным (на его высоте для маркеров) или в центр обзора.
      const base = stage.placePoint();
      const near = stage.selectedPosition();
      const ground = kind === 'building' || kind === 'road' || kind === 'roof' || kind === 'patch' || kind === 'bridge' || kind === 'prop';
      const at = near ? { x: near.x + 12, y: ground ? 0 : near.y, z: near.z + 12 } : base;
      const e = defaultEntity(kind, doc, at);
      // Не ставить новый объект точно в центр обзора поверх другого: чуть приподнимаем маркеры.
      const patch = addWithPatch(doc, e);
      index.reindexFrom(doc, patch.index);
      stage.rebuild(kind);
      select(e.id);
      // На почти пустой карте новый объект может оказаться далеко за кадром — наводим камеру.
      if (doc.entities.length < 24) stage.focus(e.id);
      afterStructure();
      record(patch);
      return e;
    },

    duplicate(id) {
      const src = id ?? selected;
      if (!src) return null;
      const patch = duplicateWithPatch(doc, src);
      if (!patch) return null;
      index.reindexFrom(doc, patch.index);
      const copy = entity(patch.id);
      if (copy) stage.rebuild(copy.kind);
      select(patch.id);
      afterStructure();
      record(patch);
      return copy;
    },

    remove(id) {
      const target = id ?? selected;
      if (!target) return;
      const e = entity(target);
      if (!e) return;
      const kind = e.kind;
      const patch = removeWithPatch(doc, target);
      if (!patch) return;
      index.reindexFrom(doc, patch.index);
      if (selected === target) select(null);
      stage.rebuild(kind);
      afterStructure();
      record(patch);
    },

    undo() {
      const patch = history.undo(doc);
      if (!patch) return;
      index.rebuild(doc);
      if (selected && !entity(selected)) selected = null;
      stage.rebuild();
      stage.select(selected);
      onDirty();
      ui.renderStatus();
      ui.renderTree();
      ui.renderInspector();
    },

    redo() {
      const patch = history.redo(doc);
      if (!patch) return;
      index.rebuild(doc);
      if (selected && !entity(selected)) selected = null;
      stage.rebuild();
      stage.select(selected);
      onDirty();
      ui.renderStatus();
      ui.renderTree();
      ui.renderInspector();
    },

    replaceDoc(next, _label) {
      doc.format = next.format;
      doc.version = next.version;
      doc.metadata = next.metadata;
      doc.entities = next.entities;
      if (next.extra !== undefined) doc.extra = next.extra; else delete doc.extra;
      history.clear();
      editing = null;
      selected = null;
      index.rebuild(doc);
      stage.select(null);
      stage.rebuild();
      onDirty();
      ui.renderStatus();
      ui.renderTree();
      ui.renderInspector();
      void _label;
    },

    afterHistory() {
      index.rebuild(doc);
      if (selected && !entity(selected)) selected = null;
      stage.rebuild();
      stage.select(selected);
      ui.renderTree();
      ui.renderInspector();
      ui.renderStatus();
    },

    refreshUi() {
      ui.renderTree();
      ui.renderInspector();
      ui.renderStatus();
    },
  };
}

/** Список видов для панели «Добавить» (кроме служебных с огромным числом объектов). */
export const ADDABLE_KINDS: MapKind[] = ['building', 'road', 'bridge', 'roof', 'patch', 'prop', 'sign', 'entity', 'spawn', 'enemy', 'collectible', 'missionPoint', 'perch'];

/** Человекочитаемые подписи для кнопок добавления. */
export const ADD_LABEL: Record<string, string> = {
  building: 'Здание', road: 'Дорога', bridge: 'Мост', roof: 'Крыша', patch: 'Покрытие', prop: 'Реквизит',
  sign: 'Вывеска', entity: 'Объект', spawn: 'Старт', enemy: 'Враг', collectible: 'Тайник',
  missionPoint: 'Точка задания', perch: 'Точка рывка',
};

