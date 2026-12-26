// Временный стенд: контактный лист поз героя. В сборку не попадает.
import { ACESFilmicToneMapping, Color, DirectionalLight, HemisphereLight, PerspectiveCamera, PMREMGenerator, Scene, Vector3, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { HeroModel, SUITS } from '../game/character/HeroModel';
import * as H from '../game/character/HeroMotion';
import { livePreview } from './motionPreview';
import * as P from '../game/character/Poses';
import { Pose } from '../game/character/Rig';
import { shared } from '../game/render/materials';
import { makeNoiseTexture } from '../game/render/textures';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('c') as HTMLCanvasElement;
const cols = Number(params.get('cols') ?? 6);
const tile = Number(params.get('tile') ?? 200);
const yaw = Number(params.get('yaw') ?? 150) * (Math.PI / 180);
const set = params.get('set') ?? 'move';

const r = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
r.toneMapping = ACESFilmicToneMapping;
const scene = new Scene();
scene.background = new Color('#8fa0b4');
const pm = new PMREMGenerator(r);
scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;
const sun = new DirectionalLight('#fff2dd', 3);
sun.position.set(2, 3, 2.5);
scene.add(sun, new HemisphereLight('#bcd', '#543', 0.6));
shared.uNoise.value = makeNoiseTexture(64);
shared.uNight.value = Number(params.get('night') ?? 0);
shared.uHaze.value.set(0, 0.01, 0);

const t0 = performance.now();
const hero = new HeroModel('high');
const suit = SUITS.find((s) => s.id === params.get('suit')) ?? SUITS[0];
if (set === 'live') await Promise.all(SUITS.map((s) => hero.loadSuit(s.id)));
else await hero.loadSuit(suit.id);
hero.setSuit(suit);
hero.setFist('L', set === 'fight');
hero.setFist('R', set === 'fight');
const ms = performance.now() - t0;
hero.setFootOffset(0);
scene.add(hero.root, hero.ribbons.mesh);

const pose = new Pose();
type Shot = [string, () => void];
const U = (f: (p: Pose) => void) => () => {
  f(pose);
  hero.rig.apply(pose);
};
const clip = (n: P.ClipName, x: number): Shot => [n + '@' + x, U((p) => H.sampleAction(p, n, x))];
const sets: Record<string, Shot[]> = {
  move: [
    ['idle', U((p) => H.poseReady(p, 0.4))],
    ['walk0', U((p) => H.poseStride(p, 0, 2))], ['walk1', U((p) => H.poseStride(p, 1.57, 2))],
    ['run0', U((p) => H.poseStride(p, 0, 6.5))], ['run1', U((p) => H.poseStride(p, 0.8, 6.5))], ['run2', U((p) => H.poseStride(p, 1.57, 6.5))],
    ['spr0', U((p) => H.poseStride(p, 0, 12))], ['spr1', U((p) => H.poseStride(p, 0.8, 12))], ['spr2', U((p) => H.poseStride(p, 1.57, 12))],
    ['fall', U((p) => H.poseGlide(p, 0, 0.5))], ['dive', U((p) => P.poseDive(p, 0))], ['zip', U((p) => P.poseZip(p, 0))],
    ['swing-1', U((p) => P.poseSwing(p, -1, 0, 'R', 0))], ['swing0', U((p) => P.poseSwing(p, 0, 0, 'R', 1))], ['swing1', U((p) => P.poseSwing(p, 1, 0, 'R', 0))],
    ['perch', U((p) => P.posePerch(p, 0))], ['tuck', U((p) => P.poseTuck(p))], ['swim', U((p) => P.poseSwim(p, 0.4, 1))],
    ['crawl0', () => P.applyCrawl(hero.rig, pose, 0, 0, 0)], ['crawl1', () => P.applyCrawl(hero.rig, pose, 0.8, 1, 0)], ['crawl2', () => P.applyCrawl(hero.rig, pose, 3.6, 1, 0)],
    clip('jump', 0.4), clip('landHero', 0.3), clip('landSoft', 0.35),
  ],
  fight: [
    ['guard', U((p) => H.poseFightIdle(p, 0))],
    clip('jab', 0.24), clip('jab', 0.44), clip('cross', 0.24), clip('cross', 0.45), clip('hook', 0.28), clip('hook', 0.48),
    clip('kick', 0.26), clip('kick', 0.44), clip('spinKick', 0.2), clip('spinKick', 0.45), clip('uppercut', 0.3), clip('uppercut', 0.5),
    clip('airKick', 0.4), clip('slam', 1), clip('webShotR', 0.4), clip('yank', 0.2), clip('yank', 0.55), clip('whirl', 0.3), clip('hit', 0.2),
    clip('mantle', 0.45), clip('vault', 0.45), clip('smash', 0.35), clip('aim', 1),
  ],
  hero: [['idle', U((p) => H.poseReady(p, 0.4))], ['idle', U((p) => H.poseReady(p, 0.4))], ['idle', U((p) => H.poseReady(p, 0.4))]],
};
if (set === 'live') {
  livePreview(r, scene, hero, suit.id);
} else {
  renderSheet();
}

function renderSheet() {
  const shots = sets[set] ?? sets.move;
  const rows = Math.ceil(shots.length / cols);
  const tileH = Math.round(tile * Number(params.get('ar') ?? 1.15));
  r.setPixelRatio(1);
  r.setSize(cols * tile, rows * tileH);
  r.setScissorTest(true);
  const cam = new PerspectiveCamera(30, tile / tileH, 0.1, 50);
  const dist = Number(params.get('dist') ?? 4.6);
  const cy = Number(params.get('cy') ?? 0.95);
  const wind = new Vector3(0, 0, -3);
  shots.forEach(([, fn], i) => {
    const x = i % cols, y = rows - 1 - Math.floor(i / cols);
    r.setViewport(x * tile, y * tileH, tile, tileH);
    r.setScissor(x * tile, y * tileH, tile, tileH);
    const a = set === 'hero' ? yaw + (i * Math.PI) / 1.5 : yaw;
    cam.position.set(Math.sin(a) * dist, cy + 0.35, Math.cos(a) * dist);
    cam.lookAt(0, cy, 0);
    fn();
    hero.rig.commit();
    hero.root.updateMatrixWorld(true);
    for (let k = 0; k < 40; k++) hero.updateRibbons(0.016, wind);
    r.render(scene, cam);
  });
  document.title = 'ready ' + ms.toFixed(0) + 'ms tris ' + r.info.render.triangles;
}
