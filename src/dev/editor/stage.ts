import { ACESFilmicToneMapping, CanvasTexture, DirectionalLight, GridHelper, HemisphereLight, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Quaternion, Scene, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { HeroModel, SUITS } from '../../game/character/HeroModel';
import { BONE_NAMES, PARENT, type BoneName } from '../../game/character/Rig';
import { angles, type MotionKey, type MotionSample } from '../../game/character/MotionClip';
import { DEG } from '../../game/core/math';
import { shared } from '../../game/render/materials';
import { makeNoiseTexture } from '../../game/render/textures';

export const labels: Record<BoneName, string> = {
  hips: 'Таз', spine: 'Поясница', chest: 'Грудь', neck: 'Шея', head: 'Голова',
  clL: 'Левая ключица', uaL: 'Левое плечо', faL: 'Левый локоть', hdL: 'Левая кисть',
  clR: 'Правая ключица', uaR: 'Правое плечо', faR: 'Правый локоть', hdR: 'Правая кисть',
  thL: 'Левое бедро', knL: 'Левое колено', ftL: 'Левая стопа', toL: 'Левый носок',
  thR: 'Правое бедро', knR: 'Правое колено', ftR: 'Правая стопа', toR: 'Правый носок',
};

export function stage(select: (bone: BoneName) => void, begin: () => void, edit: (fn: (k: MotionKey) => void) => void) {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
  const overlay = document.querySelector<HTMLElement>('#dots')!;
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const scene = new Scene(), camera = new PerspectiveCamera(33, 1, 0.02, 45);
  const orbit = new OrbitControls(camera, canvas);
  orbit.minDistance = 0.6;
  orbit.maxDistance = 9;
  const pm = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pm.fromScene(room, 0.04).texture;
  room.dispose(); pm.dispose();
  scene.environmentIntensity = 0.62;
  const key = new DirectionalLight('#fff4e7', 3.2), rim = new DirectionalLight('#c3e0ff', 3.6);
  key.position.set(3, 5, 4); rim.position.set(-2, 2, -3);
  scene.add(key, rim, new HemisphereLight('#e2ecff', '#69584c', 1.15));
  shared.uNoise.value = makeNoiseTexture(64);
  shared.uHaze.value.set(0, 0.01, 0);
  const grid = new GridHelper(14, 56, 0xc6d8ed, 0xbdcddd);
  grid.material.transparent = true;
  grid.material.opacity = 0.14;
  scene.add(grid);
  const tex = document.createElement('canvas');
  tex.width = tex.height = 128;
  const ctx = tex.getContext('2d')!, gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, '#070a11a6'); gradient.addColorStop(1, '#070a1100');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 128, 128);
  const shadow = new Mesh(new PlaneGeometry(1.45, 1.2), new MeshBasicMaterial({ map: new CanvasTexture(tex), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.002; scene.add(shadow);
  const hero = new HeroModel('low'), rig = hero.rig;
  scene.add(hero.root);
  hero.setFootOffset(0.88);
  hero.pivot.position.y = 0.88;
  const ready = Promise.all(SUITS.map(s => hero.loadSuit(s.id)));
  const suit = document.querySelector<HTMLSelectElement>('#suit')!;
  for (const s of SUITS) suit.add(new Option(s.name, s.id));
  suit.onchange = () => { hero.setSuit(SUITS[suit.selectedIndex]); draw(); };
  const point = new Vector3();
  const dots = BONE_NAMES.map((name, i) => {
    const dot = document.createElement('button');
    dot.className = 'joint'; dot.title = labels[name]; dot.setAttribute('aria-label', labels[name]);
    overlay.append(dot);
    dot.onclick = () => select(name);
    dot.onpointerdown = event => {
      if (event.button !== 0) return;
      select(name);
      dot.setPointerCapture(event.pointerId);
      const x = event.clientX, y = event.clientY;
      const start = rig.wp[i].clone(), screen = hero.rig.root.localToWorld(start.clone()).project(camera);
      const before = rig.q.map(q => q.clone()), hip = rig.hip.clone();
      const parent = PARENT[i];
      let moving = false;
      dot.onpointermove = move => {
        if (!dot.hasPointerCapture(move.pointerId)) return;
        const dx = move.clientX - x, dy = move.clientY - y;
        if (!moving && Math.hypot(dx, dy) < 3) return;
        if (!moving) { begin(); moving = true; }
        const goal = screen.clone();
        goal.x += 2 * dx / canvas.clientWidth; goal.y -= 2 * dy / canvas.clientHeight;
        rig.root.worldToLocal(goal.unproject(camera));
        edit(k => {
          // Пересчёт от исходной позы, а не от результата предыдущего события мыши.
          rig.hip.copy(hip); rig.q.forEach((q, n) => q.copy(before[n])); rig.fk();
          if (parent < 0) {
            k.mm = hip.clone().add(goal).sub(start).toArray().map(n => Math.max(-3000, Math.min(3000, Math.round(n * 1000)))) as MotionKey['mm'];
          } else if (name.startsWith('hd') || name.startsWith('ft')) {
            const arm = name.startsWith('hd');
            const pole = rig.wp[parent].clone().sub(rig.wp[parent - 1]);
            rig.ik(parent - 1, goal, pole, arm ? -1 : 1);
            for (const n of [parent - 1, parent]) k.rot[BONE_NAMES[n]] = angles(rig, BONE_NAMES[n]);
          } else {
            const axis = start.clone().sub(rig.wp[parent]).normalize();
            const dir = goal.sub(rig.wp[parent]).normalize();
            const q = new Quaternion().setFromUnitVectors(axis, dir).multiply(rig.wq[parent]);
            if (PARENT[parent] >= 0) q.premultiply(rig.wq[PARENT[parent]].clone().invert());
            rig.q[parent].copy(q);
            k.rot[BONE_NAMES[parent]] = angles(rig, BONE_NAMES[parent]);
          }
        });
      };
      dot.onlostpointercapture = () => { dot.onpointermove = null; };
    };
    return dot;
  });
  let markers = true, playing = false, focus = 'knL';
  function draw() {
    renderer.render(scene, camera);
    overlay.hidden = playing || !markers;
    if (overlay.hidden) return;
    dots.forEach((dot, i) => {
      const name = BONE_NAMES[i];
      const small = name.startsWith('cl') || name.startsWith('to') || name === 'neck';
      point.copy(rig.wp[i]);
      if (name === 'head') point.y += 0.09;
      rig.root.localToWorld(point).project(camera);
      dot.hidden = (small && name !== focus) || Math.abs(point.z) > 1;
      dot.classList.toggle('active', name === focus);
      dot.style.left = `${50 + 50 * point.x}%`; dot.style.top = `${50 - 50 * point.y}%`;
    });
  }
  function view(angle = 38) {
    orbit.target.set(0, 0.94, 0);
    const d = Math.max(4.05, 2.15 / camera.aspect);
    camera.position.set(d * Math.sin(angle * DEG), 1.46, d * Math.cos(angle * DEG));
    orbit.update(); draw();
  }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); draw();
  }
  resize(); view();
  new ResizeObserver(resize).observe(canvas);
  orbit.addEventListener('change', draw);
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(btn => {
    btn.onclick = () => view(({ front: 0, side: 90, back: 180, home: 38 })[btn.dataset.view!]);
  });
  document.getElementById('bones')!.onclick = event => {
    markers = !markers;
    (event.currentTarget as HTMLElement).setAttribute('aria-pressed', String(markers)); draw();
  };
  return { ready, show(sample: MotionSample, bone: string, play: boolean) {
    playing = play; focus = bone;
    const [x, y, z] = sample.pivot;
    hero.pivot.rotation.set(x * DEG, y * DEG, z * DEG);
    const [l, r, a, b] = sample.hands;
    hero.setGrip('L', l / 100, a / 100); hero.setGrip('R', r / 100, b / 100);
    rig.apply(sample.pose); rig.commit(); draw();
  } };
}
