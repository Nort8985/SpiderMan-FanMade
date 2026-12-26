import { PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { type HeroModel, SUITS } from '../game/character/HeroModel';
import { Pose } from '../game/character/Rig';
import { attackRotation, poseFightIdle, poseGlide, poseReady, poseRoll, poseStride, sampleAction } from '../game/character/HeroMotion';
import { applyCrawl, type ClipName, poseDive, posePerch, poseSwim, poseSwing, poseZip, strideLength } from '../game/character/Poses';
import { TAU, smoothstep } from '../game/core/math';

// Просмотр тех же циклов и клипов без физики, сохранений и ввода игрока.
export function livePreview(renderer: WebGLRenderer, scene: Scene, hero: HeroModel, selected: string) {
  document.title = 'Анимации героя';
  document.body.className = 'live';
  const controls = document.createElement('main');
  controls.innerHTML = `
    <select aria-label="Костюм" id="suit"></select>
    <select aria-label="Движение" id="motion"></select>
    <button type="button">Пауза</button>
    <label>Темп <select aria-label="Темп" id="tempo"><option>0.25</option><option>0.5</option><option selected>1</option><option>1.5</option></select></label>
    <label>Ракурс <input aria-label="Ракурс" type="range" min="-180" max="180" value="38"></label>`;
  document.body.append(controls);
  const suit = controls.querySelector<HTMLSelectElement>('#suit')!;
  const motion = controls.querySelector<HTMLSelectElement>('#motion')!;
  const tempo = controls.querySelector<HTMLSelectElement>('#tempo')!;
  const orbit = controls.querySelector('input')!;
  const pause = controls.querySelector('button')!;
  for (const s of SUITS) suit.add(new Option(s.name, s.id));
  suit.value = selected;
  suit.onchange = () => hero.setSuit(SUITS[suit.selectedIndex]);
  const camera = new PerspectiveCamera(32, 1, 0.05, 40);
  const canvas = renderer.domElement;
  const resize = () => {
    const w = canvas.clientWidth, h = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  const pose = new Pose(), rig = hero.rig;
  let t = 0, paused = false, previous = performance.now();
  const stride = (speed: number, wall = 0) => poseStride(pose, t * TAU * speed / strideLength(speed), speed, wall);
  type Action = [label: string, draw: () => void, grip?: number];
  const actions: Action[] = [
    ['Бег', () => stride(6.5), 0.5], ['Спринт', () => stride(12), 0.55], ['Ходьба', () => stride(1.7)],
    ['Стойка', () => poseReady(pose, t)], ['Боевая стойка', () => poseFightIdle(pose, t), 1],
    ['Раскачивание', () => {
      const arc = -Math.cos(t * 2.7);
      poseSwing(pose, arc, t, 'R', 1 - arc * arc);
      hero.setGrip('R', 1);
    }],
    ['Падение', () => poseGlide(pose, t, 0.5 + 0.5 * Math.sin(t * 2))],
    ['Пикирование', () => poseDive(pose, t)], ['Рывок', () => poseZip(pose, t % 1.5)],
    ['Бег по стене', () => stride(9, 1)], ['Лазание', () => {
      applyCrawl(rig, pose, t * 5 % TAU, 1, 0);
      pose.q.forEach((q, i) => q.copy(rig.q[i]));
    }],
    ['На краю', () => posePerch(pose, t)], ['Плавание', () => poseSwim(pose, t * 6, 1)],
    ['Перекат', () => {
      const x = t % 1;
      poseRoll(pose, x);
      hero.setFootOffset(0.88);
      hero.pivot.position.y = 0.59 - 0.18 * Math.sin(Math.PI * x);
      hero.pivot.rotation.x = TAU * smoothstep(0, 1, x);
    }],
  ];
  const clips: [ClipName, string][] = [
    ['jump', 'Прыжок'], ['landSoft', 'Мягкая посадка'], ['landHero', 'Сильная посадка'],
    ['mantle', 'Подъём на крышу'], ['vault', 'Через препятствие'], ['webShotR', 'Выстрел паутиной'],
    ['yank', 'Притягивание'], ['jab', 'Джеб'], ['cross', 'Кросс'], ['hook', 'Хук'], ['uppercut', 'Апперкот'],
    ['kick', 'Удар ногой'], ['spinKick', 'С разворота'], ['airKick', 'Удар в воздухе'], ['slam', 'Удар о землю'],
    ['whirl', 'Вращение'], ['hit', 'Получение удара'],
  ];
  for (const [clip, label] of clips) actions.push([label, () => {
    const x = t % 1;
    sampleAction(pose, clip, x);
    if (clip === 'webShotR') hero.setGrip('R', 0, smoothstep(0, 0.22, x) * smoothstep(0.8, 0.5, x));
    if (clip === 'spinKick' || clip === 'whirl') hero.pivot.rotation.y = attackRotation(clip, x, 0.45, clip === 'whirl' ? 1.5 : 1);
  }, ['jump', 'landSoft', 'landHero', 'mantle', 'vault', 'webShotR'].includes(clip) ? 0 : 1]);
  for (const [label] of actions) motion.add(new Option(label));
  motion.onchange = () => { t = 0; };
  pause.onclick = () => { paused = !paused; pause.textContent = paused ? 'Продолжить' : 'Пауза'; };
  function frame(now: number) {
    if (!paused) t += Math.min(0.08, (now - previous) / 1000) * Number(tempo.value);
    previous = now;
    const [, draw, grip = 0.15] = actions[motion.selectedIndex];
    hero.setGrip('L', grip);
    hero.setGrip('R', grip);
    hero.pivot.rotation.set(0, 0, 0);
    hero.pivot.position.y = 0;
    hero.setFootOffset(0);
    draw();
    rig.apply(pose);
    rig.commit();
    const yaw = Number(orbit.value) * Math.PI / 180;
    const radius = Math.max(4.5, 3.25 / camera.aspect);
    camera.position.set(Math.sin(yaw) * radius, 1.36, Math.cos(yaw) * radius);
    camera.lookAt(0, 1, 0);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
