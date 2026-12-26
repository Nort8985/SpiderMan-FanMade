import { ACESFilmicToneMapping, Color, DirectionalLight, HemisphereLight, PerspectiveCamera, PMREMGenerator, Scene, Vector3, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { HeroModel, SUITS } from '../game/character/HeroModel';
import { Pose } from '../game/character/Rig';
import { poseReady } from '../game/character/HeroMotion';
import { shared } from '../game/render/materials';
import { makeNoiseTexture } from '../game/render/textures';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = ACESFilmicToneMapping;
renderer.setPixelRatio(1);
renderer.setSize(1200, 800, false);
renderer.setScissorTest(true);
renderer.autoClear = true;
const scene = new Scene();
scene.background = new Color('#aab4bf');
const pm = new PMREMGenerator(renderer);
scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.65;
const sun = new DirectionalLight('#fff1df', 3.2);
sun.position.set(2, 3, 4);
scene.add(sun, new HemisphereLight('#dce8ff', '#62584e', 1.1));
shared.uNoise.value = makeNoiseTexture(64);
shared.uHaze.value.set(0, 0.01, 0);
const hero = new HeroModel('high');
const id = new URLSearchParams(location.search).get('suit');
const suit = SUITS.find((s) => s.id === id) ?? SUITS[0];
await hero.loadSuit(suit.id);
hero.setSuit(suit);
hero.setFootOffset(0);
scene.add(hero.root);
(window as unknown as { __model: HeroModel }).__model = hero;
const pose = new Pose();
poseReady(pose, 0.4);
hero.rig.apply(pose);
hero.rig.commit();
hero.root.updateMatrixWorld(true);
const cam = new PerspectiveCamera(32, 300 / 400, 0.01, 20);
const views = [
  { p: [0, 1, 3.55], t: [0, 0.90, 0], x: 0, y: 0, w: 340, h: 800 },
  { p: [0, 1, -3.55], t: [0, 0.90, 0], x: 340, y: 0, w: 340, h: 800 },
  { p: [0, 1.65, 0.73], t: [0, 1.61, 0.045], x: 680, y: 400, w: 520, h: 400 },
  { p: [0.62, 1.63, 0.44], t: [0, 1.61, 0.045], x: 680, y: 0, w: 520, h: 400 },
];
views.forEach((v) => {
  renderer.setViewport(v.x, v.y, v.w, v.h);
  renderer.setScissor(v.x, v.y, v.w, v.h);
  cam.aspect = v.w / v.h;
  cam.updateProjectionMatrix();
  cam.position.set(...v.p as [number, number, number]);
  cam.lookAt(new Vector3(...v.t as [number, number, number]));
  renderer.render(scene, cam);
});
document.title = 'ready';
