import {
  AmbientLight, BoxGeometry, Color, DirectionalLight, EdgesGeometry, Euler, GridHelper, Group,
  HemisphereLight, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshLambertMaterial,
  OctahedronGeometry, PerspectiveCamera, Plane, PlaneGeometry, Quaternion, Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { MapDoc, MapEntity, MapKind } from '../../engine/map';
import { KIND_ORDER, MARKER_KINDS, outlineOf, visualOf, type Box } from './visual';

export type GizmoMode = 'translate' | 'rotate' | 'scale';

/** Что нашлось под курсором: точка на поверхности и объект, которому она принадлежит. */
export interface SurfaceHit {
  point: { x: number; y: number; z: number };
  /** Id объекта, на который попал курсор (если это объект карты). */
  id: string | null;
  /** Вид объекта: 'building' — крыша здания, 'ground' — земля. */
  surface: 'building' | 'roof' | 'ground' | 'prop' | 'other';
}

export interface StageHandlers {
  /** Выбор сущности кликом (null — клик по пустому месту). */
  onSelect(id: string | null): void;
  /** Начало перетаскивания гизмо: здесь запоминается снимок «до». */
  onEditStart(id: string): void;
  /** Сущность изменилась во время перетаскивания (transform уже обновлён). */
  onEdit(e: MapEntity): void;
  /** Перетаскивание завершено: пора записать патч в историю. */
  onEditEnd(id: string): void;
}

export interface StageApi {
  /** Перестройка сцены из документа (или только одного вида). */
  rebuild(kind?: MapKind): void;
  /** Обновить одну сущность после правки. */
  refresh(id: string): void;
  select(id: string | null): void;
  setMode(mode: GizmoMode): void;
  setSnap(on: boolean): void;
  setKindVisible(kind: MapKind, visible: boolean): void;
  focus(id?: string | null): void;
  topView(): void;
  resetView(): void;
  /** Точка на земле под целью орбиты — куда ставить новый объект. */
  placePoint(): { x: number; y: number; z: number };
  /** Позиция выбранной сущности — рядом с ней ставится новый объект. */
  selectedPosition(): { x: number; y: number; z: number } | null;
  /**
   * Ищет поверхность под точкой экрана (клиентские координаты): крышу здания,
   * покрытие или землю. Нужно для «привязать к крыше» при добавлении объекта.
   */
  surfaceAt(clientX: number, clientY: number): SurfaceHit | null;
  dispose(): void;
}

interface KindRecord {
  mesh: InstancedMesh;
  ids: string[];
  index: Map<string, number>;
}

export function createStage(canvas: HTMLCanvasElement, doc: MapDoc, handlers: StageHandlers, hidden: Iterable<MapKind> = []): StageApi {
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  const scene = new Scene();
  scene.background = new Color('#0e1219');
  const camera = new PerspectiveCamera(50, 1, 1, 5000);
  camera.position.set(-360, 330, 520);

  const orbit = new OrbitControls(camera, canvas);
  orbit.target.set(0, 30, 0);
  orbit.maxDistance = 2400;
  orbit.minDistance = 8;
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.12;
  orbit.screenSpacePanning = false;

  scene.add(new HemisphereLight('#dfe9ff', '#2a2f3a', 1.35));
  scene.add(new AmbientLight('#ffffff', 0.25));
  const sun = new DirectionalLight('#fff2df', 2.1);
  sun.position.set(180, 320, 140);
  scene.add(sun);

  // Земля, сетка и река — ориентир, а не сущности карты.
  const ground = new Mesh(new PlaneGeometry(4000, 4000), new MeshLambertMaterial({ color: '#1a212d' }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.08;
  scene.add(ground);
  const grid = new GridHelper(1100, 55, 0x2c3646, 0x222b39);
  grid.position.y = 0.01;
  (grid.material as LineBasicMaterial).transparent = true;
  (grid.material as LineBasicMaterial).opacity = 0.45;
  scene.add(grid);

  const world = doc.metadata.world;
  if (world?.river) {
    const r = world.river;
    const w = Math.abs(r.x1 - r.x0), d = Math.abs(r.z1 - r.z0);
    if (w > 0 && d > 0) {
      const water = new Mesh(new PlaneGeometry(w, d), new MeshLambertMaterial({ color: '#17324a', transparent: true, opacity: 0.75 }));
      water.rotation.x = -Math.PI / 2;
      water.position.set((r.x0 + r.x1) / 2, 0.02, (r.z0 + r.z1) / 2);
      scene.add(water);
    }
  }

  // Рамка выделения.
  const boxGeo = new BoxGeometry(1, 1, 1);
  const edgeGeo = new EdgesGeometry(boxGeo);
  const outlineMat = new LineBasicMaterial({ color: '#ffbe50', depthTest: false, transparent: true });
  const outline = new LineSegments(edgeGeo, outlineMat);
  outline.visible = false;
  outline.renderOrder = 5;
  scene.add(outline);

  // Прокси для гизмо: его трансформ всегда совпадает с transform выбранной сущности.
  const proxy = new Group();
  scene.add(proxy);
  const gizmo = new TransformControls(camera, canvas);
  gizmo.setSize(0.95);
  gizmo.enabled = false;
  scene.add(gizmo.getHelper());

  const boxMat = new MeshLambertMaterial({ color: '#ffffff' });
  const markerGeo = new OctahedronGeometry(1, 0);
  const kindMeshes = new Map<MapKind, KindRecord>();
  const hiddenKinds = new Set<MapKind>(hidden);
  const visibleKinds = new Set<MapKind>(KIND_ORDER.filter((k) => !hiddenKinds.has(k)));
  let selectedId: string | null = null;
  let gizmoMode: GizmoMode = 'translate';

  const m4 = new Matrix4(), pos = new Vector3(), quat = new Quaternion(), eul = new Euler(), scl = new Vector3(), col = new Color();

  function writeMatrix(e: MapEntity, target: Matrix4): void {
    const v = visualOf(e);
    pos.set(v.position[0], v.position[1], v.position[2]);
    eul.set(v.rotation[0], v.rotation[1], v.rotation[2], 'XYZ');
    quat.setFromEuler(eul);
    scl.set(v.scale[0], v.scale[1], v.scale[2]);
    target.compose(pos, quat, scl);
  }

  function rebuild(only?: MapKind): void {
    const kinds = only ? [only] : KIND_ORDER;
    for (const kind of kinds) {
      const old = kindMeshes.get(kind);
      if (old) {
        scene.remove(old.mesh);
        old.mesh.dispose();
        kindMeshes.delete(kind);
      }
    }
    for (const kind of kinds) {
      if (!visibleKinds.has(kind)) continue;
      const list: MapEntity[] = [];
      for (const e of doc.entities) if (e.kind === kind && e.visible) list.push(e);
      if (!list.length) continue;
      const mesh = new InstancedMesh(MARKER_KINDS.has(kind) ? markerGeo : boxGeo, boxMat, list.length);
      mesh.frustumCulled = false;
      const ids: string[] = new Array(list.length);
      const index = new Map<string, number>();
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        ids[i] = e.id;
        index.set(e.id, i);
        writeMatrix(e, m4);
        mesh.setMatrixAt(i, m4);
        mesh.setColorAt(i, col.set(visualOf(e).color));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      kindMeshes.set(kind, { mesh, ids, index });
      scene.add(mesh);
    }
    if (selectedId) {
      const e = doc.entities.find((x) => x.id === selectedId);
      if (!e || !e.visible || !visibleKinds.has(e.kind)) select(null);
      else { updateOutline(e); syncProxy(e); }
    }
  }

  function refresh(id: string): void {
    const e = doc.entities.find((x) => x.id === id);
    if (!e) {
      if (selectedId === id) select(null);
      rebuild();
      return;
    }
    const rec = kindMeshes.get(e.kind);
    const i = rec?.index.get(id);
    if (!e.visible || !visibleKinds.has(e.kind) || !rec || i === undefined) {
      // Видимость или набор сущностей вида изменились — перестраиваем этот вид.
      rebuild(e.kind);
      return;
    }
    writeMatrix(e, m4);
    rec.mesh.setMatrixAt(i, m4);
    rec.mesh.instanceMatrix.needsUpdate = true;
    rec.mesh.setColorAt(i, col.set(visualOf(e).color));
    if (rec.mesh.instanceColor) rec.mesh.instanceColor.needsUpdate = true;
    if (selectedId === id) updateOutline(e);
  }

  function applyBox(target: LineSegments, b: Box, pad: number): void {
    target.position.set(b.position[0], b.position[1], b.position[2]);
    target.rotation.set(b.rotation[0], b.rotation[1], b.rotation[2], 'XYZ');
    target.scale.set(Math.max(0.05, b.scale[0]) + pad, Math.max(0.05, b.scale[1]) + pad, Math.max(0.05, b.scale[2]) + pad);
    target.updateMatrixWorld(true);
  }

  function updateOutline(e: MapEntity): void {
    const b = outlineOf(visualOf(e));
    const pad = Math.max(0.12, Math.max(Math.abs(b.scale[0]), Math.abs(b.scale[1]), Math.abs(b.scale[2])) * 0.012);
    applyBox(outline, b, pad);
    outline.visible = true;
  }

  function syncProxy(e: MapEntity): void {
    proxy.position.set(e.transform.position.x, e.transform.position.y, e.transform.position.z);
    proxy.rotation.set(e.transform.rotation.x, e.transform.rotation.y, e.transform.rotation.z, 'XYZ');
    proxy.scale.set(e.transform.scale.x, e.transform.scale.y, e.transform.scale.z);
    proxy.updateMatrixWorld(true);
  }

  function select(id: string | null): void {
    selectedId = id && doc.entities.some((e) => e.id === id) ? id : null;
    if (!selectedId) {
      outline.visible = false;
      gizmo.detach();
      gizmo.enabled = false;
      return;
    }
    const e = doc.entities.find((x) => x.id === selectedId)!;
    updateOutline(e);
    syncProxy(e);
    gizmo.enabled = true;
    gizmo.setMode(gizmoMode);
    gizmo.attach(proxy);
  }

  // ── Гизмо ──
  gizmo.addEventListener('dragging-changed', (ev) => { orbit.enabled = !ev.value; });
  gizmo.addEventListener('mouseDown', () => {
    if (selectedId) handlers.onEditStart(selectedId);
  });
  gizmo.addEventListener('objectChange', () => {
    if (!selectedId) return;
    const e = doc.entities.find((x) => x.id === selectedId);
    if (!e) return;
    e.transform.position.x = proxy.position.x; e.transform.position.y = proxy.position.y; e.transform.position.z = proxy.position.z;
    e.transform.rotation.x = proxy.rotation.x; e.transform.rotation.y = proxy.rotation.y; e.transform.rotation.z = proxy.rotation.z;
    e.transform.scale.x = proxy.scale.x; e.transform.scale.y = proxy.scale.y; e.transform.scale.z = proxy.scale.z;
    handlers.onEdit(e);
    refresh(e.id);
  });
  gizmo.addEventListener('mouseUp', () => {
    if (selectedId) handlers.onEditEnd(selectedId);
  });

  // ── Выбор кликом ──
  const ray = new Raycaster();
  const ndc = new Vector2();
  const down = new Vector2();
  canvas.addEventListener('pointerdown', (ev) => down.set(ev.clientX, ev.clientY));
  canvas.addEventListener('pointerup', (ev) => {
    if (ev.button !== 0 || gizmo.dragging) return;
    if (Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    ndc.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const pickables: InstancedMesh[] = [];
    for (const kind of KIND_ORDER) {
      const rec = kindMeshes.get(kind);
      if (rec) pickables.push(rec.mesh);
    }
    const hits = ray.intersectObjects(pickables, false);
    let hitId: string | null = null;
    if (hits.length) {
      const hit = hits[0];
      for (const rec of kindMeshes.values()) {
        if (rec.mesh === hit.object && hit.instanceId !== undefined) { hitId = rec.ids[hit.instanceId] ?? null; break; }
      }
    }
    select(hitId);
    handlers.onSelect(hitId);
  });

  function resize(): void {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  rebuild();

  let raf = 0;
  const frame = () => {
    orbit.update();
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    rebuild,
    refresh,
    select,
    setMode(mode) {
      gizmoMode = mode;
      gizmo.setMode(mode);
    },
    setSnap(on) {
      gizmo.translationSnap = on ? 0.5 : null;
      gizmo.rotationSnap = on ? Math.PI / 12 : null;
      gizmo.scaleSnap = on ? 0.1 : null;
    },
    setKindVisible(kind, visible) {
      if (visible) visibleKinds.add(kind); else visibleKinds.delete(kind);
      rebuild(kind);
    },
    selectedPosition() {
      if (!selectedId) return null;
      const e = doc.entities.find((x) => x.id === selectedId);
      return e ? { x: e.transform.position.x, y: e.transform.position.y, z: e.transform.position.z } : null;
    },
    focus(id) {
      const target = id === undefined ? selectedId : id;
      const e = target ? doc.entities.find((x) => x.id === target) : null;
      if (!e) return;
      const b = outlineOf(visualOf(e));
      const center = new Vector3(b.position[0], b.position[1], b.position[2]);
      const radius = Math.max(2, Math.max(Math.abs(b.scale[0]), Math.abs(b.scale[1]), Math.abs(b.scale[2])) * 0.5);
      // Берём направление по умолчанию (с юго-запада), а не текущее: после вида сверху
      // камера иначе смотрела бы вниз и «фокус» на здании ничего не показывал.
      const dir = new Vector3(-0.62, 0.55, 0.9).normalize();
      const dist = Math.max(22, radius * 3.0);
      orbit.target.copy(center);
      camera.position.copy(center).addScaledVector(dir, dist);
      orbit.update();
    },
    topView() {
      orbit.target.set(0, 0, 0);
      camera.position.set(0, 900, 0.01);
      orbit.update();
    },
    resetView() {
      orbit.target.set(0, 30, 0);
      camera.position.set(-360, 330, 520);
      orbit.update();
    },
    placePoint() {
      return { x: orbit.target.x, y: 0, z: orbit.target.z };
    },
    surfaceAt(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const pickables: InstancedMesh[] = [];
      for (const kind of KIND_ORDER) {
        const rec = kindMeshes.get(kind);
        if (rec) pickables.push(rec.mesh);
      }
      const hits = ray.intersectObjects(pickables, false);
      for (const hit of hits) {
        if (hit.instanceId === undefined) continue;
        let kind: MapKind | null = null;
        let id: string | null = null;
        for (const [k, rec] of kindMeshes) {
          if (rec.mesh === hit.object) { kind = k; id = rec.ids[hit.instanceId] ?? null; break; }
        }
        if (!kind) continue;
        // Маркеры и плоские покрытия не годятся как «крыша» — ищем поверхность ниже.
        if (MARKER_KINDS.has(kind) || kind === 'block' || kind === 'road') continue;
        const p = hit.point;
        if (kind === 'building') {
          // Верхняя грань здания — крыша; боковая — считаем обычной поверхностью здания.
          const e = doc.entities.find((x) => x.id === id);
          const top = e ? e.transform.position.y + Math.abs(e.transform.scale.y) / 2 : p.y;
          const onTop = hit.face ? hit.face.normal.y > 0.5 : Math.abs(p.y - top) < 0.05;
          if (onTop) return { point: { x: p.x, y: top, z: p.z }, id, surface: 'building' };
          continue;
        }
        if (kind === 'roof') return { point: { x: p.x, y: p.y, z: p.z }, id, surface: 'roof' };
        if (kind === 'patch') return { point: { x: p.x, y: p.y, z: p.z }, id, surface: 'ground' };
        if (kind === 'prop') return { point: { x: p.x, y: p.y, z: p.z }, id, surface: 'prop' };
        return { point: { x: p.x, y: p.y, z: p.z }, id, surface: 'other' };
      }
      // Ничего не попалось — пересечение с плоскостью земли y=0.
      const plane = new Plane(new Vector3(0, 1, 0), 0);
      const point = new Vector3();
      if (ray.ray.intersectPlane(plane, point)) {
        return { point: { x: point.x, y: 0, z: point.z }, id: null, surface: 'ground' };
      }
      return null;
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      gizmo.detach();
      gizmo.dispose();
      orbit.dispose();
      for (const rec of kindMeshes.values()) rec.mesh.dispose();
      kindMeshes.clear();
      boxMat.dispose();
      outlineMat.dispose();
      renderer.dispose();
    },
  };
}
