import { ACESFilmicToneMapping, Color, DirectionalLight, HemisphereLight, PerspectiveCamera, PMREMGenerator, Scene, Vector3, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { HeroModel } from '../game/character/HeroModel';
import { Pose } from '../game/character/Rig';
import { poseIdle } from '../game/character/Poses';
import { shared } from '../game/render/materials';
import { makeNoiseTexture } from '../game/render/textures';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = ACESFilmicToneMapping;
renderer.setPixelRatio(1);
renderer.setSize(1200, 800);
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
hero.setFootOffset(0);
scene.add(hero.root);
(window as unknown as { __model: HeroModel }).__model = hero;
const pose = new Pose();
poseIdle(pose, 0.4);
hero.rig.apply(pose);
hero.rig.commit();
hero.root.updateMatrixWorld(true);
const cam = new PerspectiveCamera(32, 300 / 400, 0.01, 20);
const views = [
  { p: [0, 1.0, 3.1], t: [0, 0.95, 0], w: 600, h: 800 },
  { p: [0, 1.0, -3.1], t: [0, 0.95, 0], w: 600, h: 800 },
  { p: [0, 1.64, 0.65], t: [0, 1.64, 0], w: 600, h: 800 },
  { p: [0.62, 1.64, 0.15], t: [0, 1.64, 0], w: 600, h: 800 },
];
views.forEach((v, i) => {
  const x = i % 2, y = 1 - Math.floor(i / 2);
  renderer.setViewport(x * 600, y * 400, 600, 400);
  renderer.setScissor(x * 600, y * 400, 600, 400);
  cam.aspect = 1.5;
  cam.fov = i < 2 ? 32 : 30;
  cam.updateProjectionMatrix();
  cam.position.set(...v.p as [number, number, number]);
  cam.lookAt(new Vector3(...v.t as [number, number, number]));
  renderer.render(scene, cam);
});
document.title = 'ready';
