import { AmbientLight, BoxGeometry, Color, DirectionalLight, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, Raycaster, Scene as ThreeScene, Vector2, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Engine, System } from '../../engine';
import { MapNode, mapToScene, parseMap, validateMap, summarize, type MapDoc, type MapEntity } from '../../engine/map';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const btn = (id: string) => document.getElementById(id) as HTMLButtonElement;
const logEl = $('log');
function log(text: string, strong = false) {
  const line = document.createElement('div');
  if (strong) line.innerHTML = `<b>${text}</b>`;
  else line.textContent = text;
  logEl.prepend(line);
  while (logEl.children.length > 40) logEl.lastElementChild?.remove();
}

/** Демонстрационная система: ведёт счётчик кадров, двигает маркер и «живую» сущность сцены. */
class MarkerSystem extends System {
  constructor(
    private marker: Mesh,
    private ticks: { n: number },
    private moving: { entity: import('../../engine').Entity | null },
  ) {
    super(-10);
  }
  onUpdate(dt: number) {
    this.ticks.n++;
    this.marker.position.y += dt * 0.4;
    if (this.marker.position.y > 6) this.marker.position.y = 0;
    this.marker.rotation.y += dt * 1.2;
    // Выбранное здание плавно покачивается — пример системы, которая двигает сущность движка.
    const e = this.moving.entity;
    if (e) e.transform.position.y += Math.sin(this.ticks.n * 0.05) * dt * 4;
  }
}

async function main() {
  const res = await fetch('meridian.map.json');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const doc: MapDoc = parseMap(await res.text());
  const check = validateMap(doc);
  if (!check.ok) throw new Error(check.issues[0]?.message ?? 'карта невалидна');

  // Сцена ядра движка строится из того же документа карты (мост MapDoc → Scene).
  const bridge = mapToScene(doc);
  const mapScene = bridge.scene;

  const canvas = $<HTMLCanvasElement>('c');
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const scene = new ThreeScene();
  scene.background = new Color('#0f1218');
  const camera = new PerspectiveCamera(50, 1, 0.5, 4000);
  camera.position.set(-360, 360, 560);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 30, 0);
  controls.maxDistance = 2200;
  controls.minDistance = 20;
  controls.enableDamping = true;
  scene.add(new AmbientLight('#ffffff', 0.9));
  const sun = new DirectionalLight('#fff1df', 2.2);
  sun.position.set(80, 200, 120);
  scene.add(sun);

  // Земля.
  const ground = new Mesh(new PlaneGeometry(1200, 1200), new MeshStandardMaterial({ color: '#1b2230', roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  scene.add(ground);

  // Здания — один InstancedMesh по сущностям сцены движка (компонент MapNode, вид building).
  const buildings = bridge.nodes().filter((n) => n.get(MapNode)?.kind === 'building');
  const box = new BoxGeometry(1, 1, 1);
  const mat = new MeshStandardMaterial({ roughness: 0.85 });
  const mesh = new InstancedMesh(box, mat, buildings.length);
  const m4 = new Matrix4(), q = new Quaternion(), pos = new Vector3(), scale = new Vector3();
  buildings.forEach((e, i) => {
    const node = e.get(MapNode)!;
    mesh.setColorAt(i, new Color(String(node.data.tint ?? '#b5a690')));
  });
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);
  /** Переписывает матрицы зданий из сцены движка: рендер всегда совпадает с данными. */
  function syncMeshes(): void {
    for (let i = 0; i < buildings.length; i++) {
      const e = buildings[i];
      pos.set(e.transform.position.x, e.transform.position.y, e.transform.position.z);
      q.set(0, 0, 0, 1);
      scale.set(e.transform.scale.x, e.transform.scale.y, e.transform.scale.z);
      m4.compose(pos, q, scale);
      mesh.setMatrixAt(i, m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  syncMeshes();

  // Дороги — полупрозрачные полосы.
  const roadMat = new MeshStandardMaterial({ color: '#3a4658', roughness: 1, transparent: true, opacity: 0.55 });
  for (const e of bridge.nodes().filter((n) => n.get(MapNode)?.kind === 'road')) {
    const r = new Mesh(new PlaneGeometry(1, 1), roadMat);
    r.rotation.x = -Math.PI / 2;
    r.scale.set(e.transform.scale.x, e.transform.scale.z, 1);
    r.position.set(e.transform.position.x, 0.05, e.transform.position.z);
    scene.add(r);
  }

  // Маркер выбранной сущности.
  const marker = new Mesh(new BoxGeometry(6, 6, 6), new MeshStandardMaterial({ color: '#ffbe50', emissive: '#ffbe50', emissiveIntensity: 0.8 }));
  marker.position.y = 2;
  marker.visible = false;
  scene.add(marker);

  // Движок: сцена, система-маркер, счётчик.
  const engine = new Engine(mapScene);
  const ticks = { n: 0 };
  const moving: { entity: import('../../engine').Entity | null } = { entity: null };
  engine.addSystem(new MarkerSystem(marker, ticks, moving));
  // После каждого тика: сцена → меши Three.js (рендер идёт по данным движка).
  engine.events.on('engine:tick', () => syncMeshes());

  function inspect(e: MapEntity | null) {
    marker.visible = !!e;
    moving.entity = e ? bridge.entity(e.id) ?? null : null;
    if (e) {
      const node = bridge.entity(e.id);
      const p = node ? node.transform.position : e.transform.position;
      marker.position.set(p.x, p.y + Math.max(8, e.transform.scale.y * 0.5 + 6), p.z);
    }
    const el = $('inspect');
    if (!e) {
      el.className = 'muted';
      el.textContent = 'Выберите сущность кликом по сцене.';
      return;
    }
    el.className = '';
    const node = bridge.entity(e.id);
    const nodeComp = node?.get(MapNode);
    const t = node ? node.transform : e.transform;
    el.innerHTML = `
      <div class="row"><span>id</span><span>${e.id}</span></div>
      <div class="row"><span>Имя</span><span>${node?.name ?? e.name}</span></div>
      <div class="row"><span>Вид</span><span>${nodeComp?.kind ?? e.kind}</span></div>
      <div class="row"><span>Слой</span><span>${nodeComp?.layer ?? e.layer}</span></div>
      <div class="row"><span>Позиция</span><span>${t.position.x.toFixed(1)}, ${t.position.y.toFixed(1)}, ${t.position.z.toFixed(1)}</span></div>
      <div class="row"><span>Размер</span><span>${t.scale.x.toFixed(1)} × ${t.scale.y.toFixed(1)} × ${t.scale.z.toFixed(1)}</span></div>
      <pre>${JSON.stringify(e.data, null, 2)}</pre>`;
    log(`выбрано: ${node?.name ?? e.name} (${nodeComp?.kind ?? e.kind})`);
  }

  // Выбор кликом по зданию.
  const ray = new Raycaster();
  let down = new Vector2();
  canvas.addEventListener('pointerdown', (ev) => down.set(ev.clientX, ev.clientY));
  canvas.addEventListener('pointerup', (ev) => {
    if (Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5) return;
    const rect = canvas.getBoundingClientRect();
    const ndc = new Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(mesh, false)[0];
    if (hit && hit.instanceId !== undefined) {
      const node = buildings[hit.instanceId];
      const mapId = bridge.mapIdOf(node);
      const record = mapId ? doc.entities.find((x) => x.id === mapId) : null;
      if (record) inspect(record);
    }
  });

  // Панели на узком экране.
  const left = document.querySelector('aside.left')!, right = document.querySelector('aside.right')!;
  $('panelLeft').onclick = () => left.classList.toggle('open');
  $('panelRight').onclick = () => right.classList.toggle('open');

  // Интерфейс.
  const s = summarize(doc);
  $('tag').textContent = doc.metadata.name;
  const mapStats = $('mapstats');
  mapStats.innerHTML = `
    <span>Формат</span><b>${doc.format}</b>
    <span>Сущностей</span><b>${s.total.toLocaleString('ru-RU')}</b>
    <span>В сцене движка</span><b>${bridge.nodes().length.toLocaleString('ru-RU')}</b>
    <span>Зданий</span><b>${buildings.length}</b>
    <span>Слоёв</span><b>${s.layers.length}</b>`;
  $('kinds').innerHTML = Object.entries(s.byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<span>${k}: ${n}</span>`).join('');

  const statsEl = $('stats'), sysEl = $('systems');
  function renderUi() {
    statsEl.innerHTML = `
      <span>Время</span><b>${engine.time.toFixed(2)} с</b>
      <span>Кадр</span><b>${engine.frame}</b>
      <span>FPS</span><b>${engine.fps.toFixed(0)}</b>
      <span>Шаг</span><b>${(engine.fixedStep * 1000).toFixed(1)} мс</b>
      <span>Тиков системы</span><b>${ticks.n}</b>`;
    sysEl.innerHTML = engine.systems.map((sys) => `<div class="sys"><span>${sys.constructor.name}</span><small>приоритет ${sys.priority}</small></div>`).join('');
  }
  renderUi();

  btn('start').onclick = () => {
    engine.start();
    btn('start').disabled = true; btn('stop').disabled = false; btn('step').disabled = true;
    log('engine:start', true);
  };
  btn('stop').onclick = () => {
    engine.stop();
    btn('start').disabled = false; btn('stop').disabled = true; btn('step').disabled = false;
    log('engine:stop', true);
  };
  btn('step').onclick = () => { engine.step(1 / 60); log(`engine:tick · ${engine.time.toFixed(3)} с`); };
  engine.events.on('engine:tick', ({ time }) => { if (engine.frame % 60 === 0) log(`engine:tick · ${time.toFixed(2)} с`); });
  engine.events.on('engine:error', ({ error }) => log('ошибка: ' + error.message, true));

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  // Отрисовка идёт всегда, симуляция — только когда движок запущен.
  let uiT = 0;
  const frame = (t: number) => {
    controls.update();
    syncMeshes();
    renderer.render(scene, camera);
    if (t - uiT > 150) { uiT = t; renderUi(); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  $('loading').style.display = 'none';
  log(`карта «${doc.metadata.name}» загружена: ${s.total.toLocaleString('ru-RU')} сущностей → сцена движка: ${bridge.nodes().length.toLocaleString('ru-RU')}`);

  // Отладочная ручка для браузерных проверок.
  (window as unknown as { __engineView?: unknown }).__engineView = { doc, bridge, engine, mapScene, syncMeshes, moving };
}

main().catch((err) => {
  $('loading').textContent = 'Ошибка: ' + (err instanceof Error ? err.message : String(err));
  log('ошибка: ' + String(err), true);
});
