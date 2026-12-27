import { Scene, Vector3 } from 'three';
import { toast, ui } from '../../ui/store';
import { HudDriver } from '../../ui/HudDriver';
import { AudioEngine } from '../audio/AudioEngine';
import { CameraRig } from '../camera/CameraRig';
import { HeroAnimator } from '../character/HeroAnimator';
import { HeroModel, SUITS } from '../character/HeroModel';
import { BI } from '../character/Rig';
import { Combat } from '../combat/Combat';
import { EnemyManager } from '../enemies/EnemyManager';
import { Beacons } from '../missions/Beacons';
import { Collectibles } from '../missions/Collectibles';
import { MissionDirector } from '../missions/MissionDirector';
import { hasProgress, type Profile, Progress } from '../missions/Progress';
import type { Ctx, Prompt } from '../missions/stages';
import { MobileControls } from '../mobile/MobileControls';
import { Crowd } from '../npc/Crowd';
import { Traffic, Trains } from '../npc/Traffic';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { Player, STAND } from '../player/Player';
import { FxSystem } from '../render/FxSystem';
import { Halos } from '../render/Halos';
import { shared } from '../render/materials';
import { Pipeline } from '../render/Pipeline';
import { detectQuality, type Preset, phonePreset, PRESETS } from '../render/Quality';
import { SaveSystem } from '../save/SaveSystem';
import { WebSystem } from '../websystem/WebSystem';
import { CityPlan } from '../world/CityPlan';
import { WEATHER_LABEL } from '../world/Sky';
import { World } from '../world/World';
import { EventBus } from './Events';
import { Input } from './Input';
import { damp, lenXZ, saturate, smoothstep } from './math';
import { defaultSettings, DIFFICULTY, keyLabel, mergeSettings, type QualityName, type Settings } from './Settings';

const TOUCH_NAMES: Record<string, string> = { web: 'НИТЬ', webAlt: 'РЫВОК', jump: 'ПРЫЖОК', sprint: 'БЕГ', attack: 'УДАР', special: 'ШЁЛК', dodge: 'УКЛОН', interact: 'ДЕЙСТВИЕ', forward: 'джойстик' };
const ORDER: QualityName[] = ['low', 'medium', 'high', 'ultra'];
const _v = new Vector3();
const _w = new Vector3();
const _wind = new Vector3();

type Mode = 'menu' | 'play' | 'pause';

/** Точка сборки: создаёт модули, ведёт главный цикл и передаёт события между ними. */
export class Game {
  readonly events = new EventBus();
  readonly save: SaveSystem;
  readonly settings: Settings;
  readonly touch: boolean;
  readonly input: Input;
  readonly mobile: MobileControls;
  readonly scene = new Scene();
  readonly plan: CityPlan;
  readonly phys: PhysicsWorld;
  readonly pipe: Pipeline;
  readonly world: World;
  readonly audio: AudioEngine;
  readonly fx: FxSystem;
  readonly web: WebSystem;
  readonly player: Player;
  readonly hero: HeroModel;
  readonly anim: HeroAnimator;
  readonly cam: CameraRig;
  readonly crowd: Crowd;
  readonly traffic: Traffic;
  readonly trains: Trains;
  readonly enemies: EnemyManager;
  readonly combat: Combat;
  readonly beacons = new Beacons();
  readonly finds: Collectibles;
  readonly halos = new Halos(220);
  readonly progress: Progress;
  readonly missions: MissionDirector;
  readonly hud: HudDriver;
  mode: Mode = 'menu';
  prompt: Prompt | null = null;
  /** Есть ли в поле зрения опора для нити: индикатор у прицела. */
  anchorReady = false;
  fps = 60;
  preset: Preset;
  autoName: QualityName;

  private raf = 0;
  private last = 0;
  private stop = 0;
  private slow = { t: 0, k: 1 };
  private downT = 0;
  private fade = 1;
  private menuT = 0;
  private saveT = 40;
  private engT = 0;
  private anchorT = 0;
  private fightT = 0;
  private flyT = 0;
  private bannerT = 0;
  private hintT = 0;
  private dialT = 0;
  private perf = { acc: 0, n: 0, good: 0, bad: 0 };
  private hinted = new Set<string>();
  private disposers: (() => void)[] = [];
  /** Кадров отрисовано: нужно автотестам. */
  frames = 0;
  /** Освоенные приёмы (обучение): переживают перезапуск игры. */
  private learned = new Set<string>();
  /** Чётность кадра на паузе: на телефоне рисуем через один. */
  private pauseFrame = false;
  /** Экран не гаснет, пока идёт игра (только там, где браузер это умеет). */
  private wake: { release(): Promise<void> } | null = null;

  static async create(canvas: HTMLCanvasElement, touch: boolean, load: (p: number, t: string) => void): Promise<Game> {
    const save = new SaveSystem();
    const settings = mergeSettings(defaultSettings(touch), await save.get('settings'));
    const profile = await save.get<Profile>('profile');
    load(0.04, 'Просыпается город');
    await Promise.race([Promise.all([document.fonts.load('900 80px "Sofia Sans Extra Condensed Variable"', 'КАФЕ'), document.fonts.load('600 20px "Sofia Sans Semi Condensed Variable"', 'Аа')]), new Promise((r) => setTimeout(r, 2500))]);
    const probe = document.createElement('canvas').getContext('webgl2');
    if (!probe) throw new Error('Браузер не поддерживает WebGL 2.0');
    const auto = detectQuality(probe, touch);
    probe.getExtension('WEBGL_lose_context')?.loseContext();
    const raw = PRESETS[settings.graphics.quality === 'auto' ? auto : settings.graphics.quality];
    const preset = touch ? phonePreset(raw) : raw;
    const pipe = new Pipeline(canvas, preset);
    const plan = new CityPlan();
    const phys = await PhysicsWorld.create();
    const world = await World.create(plan, phys, preset, (p, t) => load(0.08 + p * 0.72, t));
    load(0.86, 'Шьём костюм');
    await new Promise((r) => setTimeout(r, 0));
    const g = new Game({ canvas, touch, save, settings, preset, auto, pipe, plan, phys, world, profile });
    await Promise.all(SUITS.map(async ({ id }) => {
      try {
        await g.hero.loadSuit(id);
      } catch (error) {
        console.warn(`Не удалось загрузить костюм: ${id}`, error);
      }
    }));
    load(0.93, 'Настраиваем струны');
    await new Promise((r) => setTimeout(r, 0));
    g.enemies.warm(['thug', 'bat', 'gunner', 'agile', 'brute', 'boss']);
    g.phys.step(1 / 60);
    g.resize();
    g.toMenu();
    g.world.prerender(pipe.renderer, g.scene, true);
    await pipe.precompile(g.scene, g.cam.camera);
    load(1, 'Готово');
    return g;
  }

  private constructor(o: { canvas: HTMLCanvasElement; touch: boolean; save: SaveSystem; settings: Settings; preset: Preset; auto: QualityName; pipe: Pipeline; plan: CityPlan; phys: PhysicsWorld; world: World; profile: Profile | null }) {
    this.touch = o.touch;
    this.save = o.save;
    this.settings = o.settings;
    this.preset = o.preset;
    this.autoName = o.auto;
    this.pipe = o.pipe;
    this.plan = o.plan;
    this.phys = o.phys;
    this.world = o.world;
    this.input = new Input(o.canvas, o.settings);
    this.input.isTouch = o.touch;
    this.input.pad.onConnect = (name) => toast({ title: 'Геймпад подключён', text: `${name}: RT — нить, LT — рывок, A — прыжок`, kind: 'good' });
    this.input.pad.onDisconnect = () => toast({ title: 'Геймпад отключён', text: 'Управление вернулось к клавиатуре', kind: 'info' });
    this.mobile = new MobileControls(this.input, o.settings);
    this.audio = new AudioEngine(o.settings);
    this.fx = new FxSystem(o.preset.particles);
    this.cam = new CameraRig(o.phys, o.settings);
    this.web = new WebSystem(o.phys, o.plan, this.audio, this.fx);
    this.player = new Player({ phys: o.phys, plan: o.plan, input: this.input, view: this.cam, web: this.web, settings: o.settings, events: this.events, sfx: this.audio, fx: this.fx });
    this.hero = new HeroModel(o.preset.name === 'low' || o.touch ? 'low' : 'high');
    this.anim = new HeroAnimator(this.hero, this.player);
    this.crowd = new Crowd(o.plan, o.preset.crowd);
    this.traffic = new Traffic(o.plan, o.phys, o.world.props.material, this.audio, o.preset.traffic);
    this.traffic.pedestrian = (x, z, r) => this.crowd.crossingNear(x, z, r);
    this.trains = new Trains(o.plan, o.phys, o.world.props.material);
    this.enemies = new EnemyManager(o.phys, this.player, this.events, this.audio, this.fx);
    this.combat = new Combat({ player: this.player, enemies: this.enemies, web: this.web, phys: o.phys, input: this.input, traffic: this.traffic, events: this.events, sfx: this.audio, fx: this.fx });
    this.finds = new Collectibles(o.plan);
    this.progress = new Progress(this.events);
    this.progress.load(o.profile);
    const ctx: Ctx = {
      player: this.player, enemies: this.enemies, combat: this.combat, crowd: this.crowd, traffic: this.traffic, plan: o.plan, phys: o.phys, events: this.events, input: this.input, fx: this.fx, sfx: this.audio, beacons: this.beacons,
      key: (a) => (this.touch ? `«${TOUCH_NAMES[a]}»` : `[${keyLabel(this.settings.controls.keys[a])}]`),
      learned: this.learned,
    };
    this.missions = new MissionDirector(ctx, this.progress);
    this.missions.onSave = () => void this.persist(false);
    this.hud = new HudDriver(this);
    this.scene.add(this.world.group, this.hero.root, this.web.group, this.fx.group, this.traffic.group, this.trains.mesh, ...this.crowd.mesh.meshes, this.enemies.group, this.beacons.group, this.finds.mesh, this.halos.points);
    ui.set({ hasSave: !!o.profile && hasProgress(o.profile), touch: o.touch });
    this.wire(o.canvas);
    this.applySettings(false);
  }

  /** Screen Wake Lock: на телефоне экран не гаснет во время игры. */
  private async lockScreen(on: boolean) {
    const nav = navigator as Navigator & { wakeLock?: { request(kind: 'screen'): Promise<{ release(): Promise<void> }> } };
    if (on) {
      if (!this.touch || this.wake || !nav.wakeLock || document.hidden) return;
      try {
        this.wake = await nav.wakeLock.request('screen');
      } catch {
        // Отказ браузера — просто не удерживаем экран.
      }
    } else if (this.wake) {
      const w = this.wake;
      this.wake = null;
      try {
        await w.release();
      } catch {
        // Освобождение уже произошло.
      }
    }
  }

  private wire(canvas: HTMLCanvasElement) {
    this.fx.onShake = (p) => this.cam.shake(p);
    this.fx.onHitStop = (s) => (this.stop = Math.max(this.stop, s));
    this.fx.onSlowmo = (s, k) => {
      this.slow.t = Math.max(this.slow.t, s);
      this.slow.k = k;
    };
    this.world.sky.onThunder = () => this.audio.play('thunder', { vol: 0.9 });
    this.world.sky.onWeather = (n) => {
      if (this.mode === 'play') toast({ title: WEATHER_LABEL[n], kind: 'info' }, 2400);
    };
    const E = this.events, st = () => this.progress.profile.stats;
    E.on('notify', (n) => {
      toast({ title: n.title, text: n.text, kind: n.kind ?? 'info' });
      if (n.kind !== 'bad') this.audio.play('notify', { vol: 0.6 });
    });
    E.on('hint', (h) => {
      if (!this.settings.gameplay.hints && h.id !== 'dodge') return;
      ui.set({ hint: h.text });
      this.hintT = h.id === 'dodge' ? 1.3 : 7;
    });
    E.on('webFail', (f) => {
      ui.set({ hint: f.reason });
      this.hintT = 1.6;
    });
    E.on('dialogue', (d) => {
      ui.set({ dialogue: { who: d.who, text: d.text } });
      this.dialT = d.time;
    });
    E.on('xp', (x) => toast({ title: `+${x.amount} опыта`, kind: 'reward' }, 2200));
    E.on('levelUp', (l) => {
      this.audio.play('levelUp');
      toast({ title: `Уровень ${l.level}`, text: 'Получено очко улучшения', kind: 'reward' }, 5200);
      this.enemies.hpScale = 1 + (l.level - 1) * 0.07;
      this.enemies.dmgScale = 1 + (l.level - 1) * 0.045;
    });
    E.on('missionStart', (m) => {
      ui.set({ dialogue: null });
      this.dialT = 0;
      this.banner(m.title, 'Задание начато', true);
    });
    E.on('missionEnd', (m) => this.banner(m.title, m.success ? 'Задание выполнено' : 'Задание провалено', m.success));
    E.on('combo', (c) => ui.set({ combo: c.count }));
    E.on('webAttach', () => {
      st().swings++;
      this.mobile.vibrate(12);
    });
    E.on('enemyDown', (e) => {
      if (e.method === 'web' || e.method === 'wall' || e.method === 'fall') st().webbed++;
      else st().ko++;
      this.mobile.vibrate(30);
    });
    this.enemies.onOut = (e, how) => this.progress.addXp(e.spec.xp + (how === 'wall' ? 6 : 0));
    E.on('damage', () => this.mobile.vibrate(45));
    E.on('landed', (l) => {
      this.cam.kick(saturate((l.speed - 6) / 50) * 0.6);
      if (l.speed > 24) this.mobile.vibrate(35);
    });
    E.on('playerDown', () => {
      this.downT = 3.1;
      ui.set({ prompt: null });
    });

    this.input.onLockLost = () => this.mode === 'play' && ui.get().screen === 'play' && this.pause();
    this.input.onPauseKey = () => this.mode === 'play' && this.pause();
    const on = (t: EventTarget, k: string, f: () => void) => {
      t.addEventListener(k, f);
      this.disposers.push(() => t.removeEventListener(k, f));
    };
    on(window, 'resize', () => this.resize());
    on(document, 'fullscreenchange', () => window.setTimeout(() => this.resize(), 60));
    on(document, 'visibilitychange', () => {
      if (document.hidden && this.mode === 'play') this.pause();
      // Вернулись на вкладку — снова держим экран включённым.
      else if (!document.hidden && this.mode === 'play') void this.lockScreen(true);
      this.audio.suspend(document.hidden);
      this.last = 0;
    });
    on(window, 'pagehide', () => this.mode !== 'menu' && void this.persist(false));
    on(canvas, 'webglcontextlost', () => ui.set({ screen: 'error', error: 'Видеокарта сбросила контекст. Перезагрузите страницу: прогресс сохранён.' }));
  }

  private banner(title: string, sub: string, good: boolean) {
    ui.set({ banner: { title, sub, good } });
    this.bannerT = 3.2;
  }

  // ───────────────────── Настройки ─────────────────────

  get quality(): QualityName {
    const q = this.settings.graphics.quality;
    return q === 'auto' ? this.autoName : q;
  }

  applySettings(persist = true) {
    const s = this.settings;
    const base = PRESETS[this.quality];
    const q = this.touch ? phonePreset(base) : base;
    if (q !== this.preset) {
      this.preset = q;
      this.pipe.scale = 1;
      this.pipe.setQuality(q);
      this.world.setQuality(q);
      this.crowd.setCount(q.crowd);
      this.traffic.setCount(q.traffic);
      this.fx.setMax(q.particles);
    }
    for (const m of this.crowd.mesh.meshes) m.castShadow = q.shadow >= 2048;
    if (!s.graphics.dynamicResolution && this.pipe.scale !== 1) {
      this.pipe.scale = 1;
      this.resize();
    }
    this.pipe.bloomOn = s.graphics.bloom;
    this.pipe.speedFx = s.graphics.speedFx;
    this.world.sky.rate = 24 / (Math.max(4, s.gameplay.dayMinutes) * 60);
    this.audio.applyVolumes();
    const diff = DIFFICULTY[s.gameplay.difficulty] ?? DIFFICULTY.normal;
    if (this.progress.difficulty !== diff) {
      // Сложность меняют из паузы — пересчитываем героя и масштабы врагов сразу.
      this.progress.difficulty = diff;
      this.progress.apply(this.player);
      this.scaleEnemies();
    }
    ui.bump();
    if (persist) void this.save.set('settings', s);
  }

  /** Масштаб врагов: сложность и уровень героя. */
  private scaleEnemies() {
    const f = this.progress.profile;
    const diff = DIFFICULTY[this.settings.gameplay.difficulty] ?? DIFFICULTY.normal;
    this.enemies.hpScale = (1 + (f.level - 1) * 0.07) * diff.enemyHp;
    this.enemies.dmgScale = (1 + (f.level - 1) * 0.045) * diff.enemyDmg;
  }

  wearSuit(id: string) {
    const s = SUITS.find((q) => q.id === id);
    if (!s || s.level > this.progress.profile.level) return;
    this.progress.profile.suit = id;
    this.hero.setSuit(s);
    ui.bump();
  }

  // ───────────────────── Переходы между экранами ─────────────────────

  toMenu() {
    if (this.mode !== 'menu') void this.persist(false);
    this.mode = 'menu';
    void this.lockScreen(false);
    this.missions.stop();
    this.input.enabled = false;
    this.input.releaseAll();
    this.input.releaseLock();
    const r = this.missions.places;
    // Заставка: герой сидит на самом краю парапета и смотрит на улицу.
    this.placeSeated(r.ledge, r.spawn.y, r.yaw);
    this.world.sky.hour = 18.55;
    this.world.sky.setWeather('clear', true);
    this.world.sky.autoWeather = false;
    if (!SUITS.some((s) => s.id === this.progress.profile.suit)) this.progress.profile.suit = SUITS[0].id;
    this.hero.setSuit(SUITS.find((s) => s.id === this.progress.profile.suit) ?? SUITS[0]);
    this.menuT = 0;
    this.fade = 1;
    if (this.audio.music) {
      this.audio.music.mood = 'menu';
      this.audio.music.muffle(false);
    }
    ui.set({ screen: 'menu', back: 'menu', tracker: null, prompt: null, dialogue: null, banner: null, hint: null, combo: 0, boss: null, hasSave: hasProgress(this.progress.profile) || ui.get().hasSave });
  }

  /**
   * Быстрое перемещение по карте: ставит героя на поверхность в выбранной точке.
   * Во время задания недоступно, чтобы нельзя было проскочить этап.
   */
  travelTo(x: number, z: number): boolean {
    if (this.mode === 'menu') return false;
    if (this.missions.active) {
      toast({ title: 'Идёт задание', text: 'Быстрое перемещение работает между заданиями', kind: 'info' });
      return false;
    }
    if (this.plan.isWater(x, z)) {
      toast({ title: 'Туда не долететь', text: 'В этой точке река', kind: 'bad' });
      return false;
    }
    const p = this.player;
    const y = this.world.field.heightAt(x, z);
    p.teleport(x, y + STAND + 1.2, z);
    // Дать физике усадить героя на поверхность, пока экран ещё закрыт затемнением.
    for (let i = 0; i < 40 && p.state.name !== 'ground'; i++) p.update(1 / 60);
    p.perched = false;
    this.cam.snap(p);
    this.fade = 1;
    this.resume();
    toast({ title: 'На месте', text: 'Герой перелетел по карте', kind: 'info' });
    return true;
  }

  /**
   * Сажает героя на парапет крыши для заставки.
   *
   * Капсула физики остаётся на крыше в 1.7 м от края: гребень парапета шириной 36 см
   * капсулу не удержит. Поэтому на край смещается только модель (`player.seat`), а поза
   * берётся из `posePerch` — та же, что у героя на карнизе после подтягивания.
   *
   * `ledge` — середина гребня (крыша + 0.55), `roof` — плоскость крыши: герой стоит
   * на ней, пока физика не усадит его на поверхность.
   */
  private placeSeated(ledge: Vector3, roof: number, yaw: number) {
    const p = this.player, fx = Math.sin(yaw), fz = Math.cos(yaw), inset = 1.7;
    this.placeStanding(ledge.x - fx * inset, roof, ledge.z - fz * inset, yaw);
    p.perched = true;
    // Гребень выше плоскости модели на 0.55, таз в позе сидения поднят на 0.40 —
    // подъём 0.19 сажает его ровно на гребень. На 0.18 м вперёд — ступни и голени
    // уходят за внешнюю плоскость парапета, а таз остаётся на гребне.
    p.seat.set(fx * (inset + 0.18), 0.19, fz * (inset + 0.18));
  }

  private placeStanding(x: number, y: number, z: number, yaw: number) {
    const p = this.player;
    p.teleport(x, y + STAND + 0.08, z, yaw);
    for (let i = 0; i < 40 && p.state.name !== 'ground'; i++) p.update(1 / 60);
    p.perched = false;
    p.uprightPose();
  }

  start(fresh: boolean) {
    this.audio.unlock();
    if (fresh) this.progress.load(null);
    const p = this.player, f = this.progress.profile;
    this.progress.difficulty = DIFFICULTY[this.settings.gameplay.difficulty] ?? DIFFICULTY.normal;
    this.scaleEnemies();
    this.progress.apply(p);
    // Приёмы прошлой сессии живут в профиле (learned), а не в наборе текущего забега.
    p.flags.clear();
    p.hp = p.mods.maxHp;
    this.web.silk = this.web.maxSilk;
    this.finds.load(f.cocoons);
    if (!SUITS.some((q) => q.id === f.suit)) f.suit = SUITS[0].id;
    this.hero.setSuit(SUITS.find((q) => q.id === f.suit) ?? SUITS[0]);
    const s = this.missions.places;
    if (f.pos) p.teleport(f.pos[0], f.pos[1] + 0.3, f.pos[2], f.yaw);
    else p.teleport(s.start.x, s.start.y + 1.2, s.start.z, s.yaw);
    this.world.sky.hour = f.hour;
    this.world.sky.autoWeather = true;
    this.cam.snap(p);
    this.combat.focus = 0;
    // Освоенные приёмы и те же побочные задания, что были в прошлой сессии.
    this.learned.clear();
    for (const id of f.learned) this.learned.add(id);
    this.missions.reset(f.offers);
    this.fade = 1;
    this.mode = 'play';
    void this.lockScreen(true);
    this.saveT = 20;
    ui.set({ hasSave: true });
    this.resume();
    if (f.mission && this.missions.resume(f.mission)) {
      // Продолжаем ровно тот этап, на котором игрок остановился.
      toast({ title: 'Задание продолжается', text: `${f.mission.title}: этап ${f.mission.stage + 1}`, kind: 'story' });
    } else if (f.story === 0) {
      this.missions.start(this.missions.story[0]);
    } else {
      toast({ title: 'С возвращением', text: 'Метки заданий горят над городом', kind: 'story' });
    }
  }

  resume() {
    this.mode = 'play';
    void this.lockScreen(true);
    this.input.releaseAll();
    this.input.enabled = true;
    this.input.requestLock();
    this.audio.music?.muffle(false);
    this.last = 0;
    ui.set({ screen: 'play' });
  }

  /** Останавливает мир и открывает экран поверх игры. */
  pause(screen: 'pause' | 'map' | 'upgrades' = 'pause') {
    if (this.mode === 'menu') return;
    this.mode = 'pause';
    void this.lockScreen(false);
    this.input.enabled = false;
    this.input.releaseAll();
    this.input.releaseLock();
    this.audio.music?.muffle(true);
    this.audio.setEngines([]);
    this.audio.env.active = false;
    if (screen === 'pause') void this.persist(false);
    ui.set({ screen, back: 'play' });
  }

  async persist(manual: boolean) {
    const p = this.player, f = this.progress.profile;
    const solid = p.grounded || p.state.name === 'crawl';
    // Во время задания позицию тоже пишем: при загрузке игрок окажется там же,
    // а этап восстановится по контрольной точке.
    if (p.hp > 0 && this.plan.isWater(p.pos.x, p.pos.z) === false && (solid || this.missions.active)) {
      f.pos = [p.pos.x, p.pos.y, p.pos.z];
      f.yaw = p.yaw;
    }
    f.hour = this.mode === 'menu' ? f.hour : this.world.sky.hour;
    f.stats.topSpeed = Math.max(f.stats.topSpeed, p.topSpeed);
    f.stats.distance += p.distance;
    p.distance = 0;
    f.cocoons = [...this.finds.taken];
    // Обучение, контрольная точка задания и состав побочных заданий.
    f.learned = [...new Set([...f.learned, ...this.learned, ...p.flags])];
    f.mission = this.missions.checkpoint();
    f.offers = this.missions.describeOffers();
    f.savedAt = Date.now();
    const ok = await this.save.set('profile', f);
    if (manual) toast({ title: ok ? 'Прогресс сохранён' : 'Не удалось сохранить: браузер запретил хранилище', kind: ok ? 'good' : 'bad' });
    this.events.emit('saved', { manual });
    ui.bump();
  }

  resize() {
    const c = this.pipe.renderer.domElement;
    const w = c.clientWidth || window.innerWidth, h = c.clientHeight || window.innerHeight;
    this.pipe.resize(w, h);
    this.cam.camera.aspect = w / h;
    this.cam.camera.updateProjectionMatrix();
    const s = (h * this.pipe.pixelRatio) / 2 / Math.tan((this.cam.camera.fov * Math.PI) / 360);
    this.halos.uScale.value = this.world.props.halos.uScale.value = s;
    this.hud.scale();
  }

  // ───────────────────── Главный цикл ─────────────────────

  run() {
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      const raw = this.last ? (t - this.last) / 1000 : 1 / 60;
      this.last = t;
      this.tick(Math.min(0.05, Math.max(0.0005, raw)), raw);
    };
    this.raf = requestAnimationFrame(loop);
  }

  tick(dt: number, raw = dt) {
    this.frames++;
    if (this.mode !== 'pause') this.simulate(dt);
    // На паузе картинка не меняется: на телефоне рисуем через кадр — меньше нагрев и расход батареи.
    if (this.mode === 'pause' && this.touch && (this.pauseFrame = !this.pauseFrame)) {
      this.hud.frame(dt);
      this.input.end();
      return;
    }
    const cam = this.cam.camera;
    this.world.prerender(this.pipe.renderer, this.scene);
    this.pipe.render(this.scene, cam);
    this.hud.frame(dt);
    this.input.end();
    this.adapt(raw);
  }

  private simulate(dt: number) {
    const p = this.player, menu = this.mode === 'menu', cam = this.cam;
    this.input.begin(dt);
    // Стоп-кадр удара и замедление времени.
    let k = 1;
    if (this.stop > 0) {
      this.stop -= dt;
      k = 0.04;
    } else if (this.slow.t > 0) {
      this.slow.t -= dt;
      k = this.slow.k;
    }
    const sdt = dt * k;
    this.pipe.fx.focus = damp(this.pipe.fx.focus, this.slow.t > 0 && this.stop <= 0 ? 1 : 0, 9, dt);

    if (!menu) {
      cam.look(dt, p, this.input);
      this.web.scanZip(dt, cam.eye, cam.forward, p.pos, p.mods.zipRange);
      if (this.input.pressed('map')) return this.pause('map');
      if (this.input.pressed('upgrades')) return this.pause('upgrades');
    }

    p.update(sdt);
    this.beacons.begin();
    this.halos.begin();
    if (!menu) {
      this.combat.update(sdt);
      this.enemies.update(sdt);
      this.missions.update(sdt);
      this.interact();
      this.progress.profile.stats.time += dt;
      const got = this.finds.update(p.pos, this.halos);
      if (got >= 0) this.collect(got);
    }
    this.beacons.end();
    const dir = cam.forward;
    this.traffic.update(sdt, p.pos, dir);
    this.trains.update(sdt);
    this.crowd.update(sdt, p.pos, p.speed, p.grounded, cam.eye, dir);
    this.phys.step(sdt);

    this.anim.guard = this.enemies.engaged > 0;
    this.anim.update(sdt, cam.yaw, cam.pitch);
    this.hero.handWorld('L', p.handPos.L);
    this.hero.handWorld('R', p.handPos.R);
    this.web.update(sdt, p.handPos.L, p.handPos.R, cam.eye, p.mods.silkRegen);
    const wd = this.world.sky.now.wind;
    _wind.set(wd * 0.6, Math.sin(shared.uTime.value * 1.3) * 0.4, wd * 0.25);
    this.hero.updateRibbons(Math.max(0.001, sdt), _wind);

    if (menu) this.menuCamera(dt);
    else cam.update(dt, p, cam.camera.aspect);
    this.hero.root.visible = menu || cam.dist > 0.85;

    this.traffic.draw(cam.eye, dir, this.halos);
    this.halos.end();
    this.fx.update(sdt);
    if (!menu && cam.speedK > 0.25 && this.settings.graphics.speedFx) this.fx.wind(cam.eye, p.vel, (cam.speedK - 0.2) * 1.1);
    this.world.update(sdt, cam.eye, dir, p.pos);

    this.pipe.fx.speed = menu ? 0 : cam.speedK * (p.state.name === 'zip' ? 1.2 : 0.85);
    this.pipe.fx.hurt = damp(this.pipe.fx.hurt, Math.max(p.hurtFlash * 0.7, (1 - smoothstep(0, 0.35, p.hp / p.mods.maxHp)) * 0.55), 8, dt);
    this.fade = damp(this.fade, this.downT > 0 && this.downT < 0.8 ? 1 : 0, this.downT > 0 ? 7 : 2.4, dt);
    this.pipe.fx.fade = this.fade < 0.005 ? 0 : this.fade;
    this.sound(dt, menu);
    if (!menu) this.housekeeping(dt);
  }

  private interact() {
    const f = this.combat.canFinish();
    this.prompt = this.player.hp <= 0 ? null : f ? { label: 'Добивание', run: () => this.combat.finish(f) } : this.missions.prompt();
    if (this.prompt && this.input.pressed('interact')) {
      this.audio.play('ui');
      this.prompt.run();
      this.prompt = null;
    }
    ui.set({ prompt: this.prompt?.label ?? null });
  }

  private collect(i: number) {
    const n = this.finds.taken.size, all = this.finds.spots.length;
    this.audio.play('collect');
    this.fx.glow(this.finds.spots[i], '#ffd27a', 1.6, 0.7);
    toast({ title: 'Шёлковый кокон', text: `Найдено ${n} из ${all}`, kind: 'reward' });
    this.events.emit('collectible', { found: n, total: all });
    this.progress.addXp(n === all ? 400 : 18);
    this.web.silk = this.web.maxSilk;
    this.player.heal(15);
  }

  private menuCamera(dt: number) {
    this.menuT += dt;
    const c = this.cam.camera, wide = c.aspect > 1.1;
    // Видимое место героя: модель может быть смещена от капсулы — в заставке он сидит
    // на парапете, пока тело физики стоит на крыше.
    const at = _v.copy(this.player.pos).add(this.player.seat);
    // Кадр держим вокруг головы: сидя герой ниже, и камера опускается вместе с ним.
    const headY = this.hero.rig.bones[BI.head].getWorldPosition(_w).y;
    // Три четверти сзади: видны визор, грудь и улица впереди.
    const a = this.missions.places.yaw + Math.PI * 0.62 + Math.sin(this.menuT * 0.08) * 0.22;
    const d = wide ? 5.1 : 6.2;
    c.position.set(at.x + Math.sin(a) * d, headY + 0.93 + Math.sin(this.menuT * 0.13) * 0.18, at.z + Math.cos(a) * d);
    // Смещение взгляда влево от героя — сам он остаётся в правой части кадра, меню слева.
    _w.set(-Math.cos(a), 0, Math.sin(a)).multiplyScalar(wide ? 1.45 : 0.25);
    _w.set(at.x, headY + (wide ? 0.23 : -0.42), at.z).add(_w);
    c.lookAt(_w);
    const fov = wide ? 50 : 62;
    if (c.fov !== fov) {
      c.fov = fov;
      c.updateProjectionMatrix();
    }
    c.updateMatrixWorld(true);
    this.cam.eye.copy(c.position);
    c.getWorldDirection(this.cam.forward);
    this.cam.yaw = Math.atan2(this.cam.forward.x, this.cam.forward.z);
    this.cam.pitch = 0;
    this.cam.flat.set(Math.sin(this.cam.yaw), 0, Math.cos(this.cam.yaw));
    this.cam.right.set(-Math.cos(this.cam.yaw), 0, Math.sin(this.cam.yaw));
  }

  private sound(dt: number, menu: boolean) {
    const a = this.audio, p = this.player, e = a.env;
    a.ear.copy(this.cam.eye);
    a.right.copy(this.cam.right);
    e.speed = menu ? 0 : p.speed;
    e.tension = p.web.rope.active ? p.web.rope.tension : 0;
    e.rain = this.world.sky.now.rain;
    e.night = shared.uNight.value;
    e.height = p.pos.y;
    e.active = true;
    a.update(dt);
    this.engT -= dt;
    if (this.engT <= 0) {
      this.engT = 0.12;
      a.setEngines(this.traffic.nearest(this.cam.eye, 4));
    }
    if (menu || !a.music) return;
    const foes = this.enemies.engaged;
    this.fightT = foes > 0 ? 4 : Math.max(0, this.fightT - dt);
    this.flyT = p.speed > 17 ? Math.min(6, this.flyT + dt) : Math.max(0, this.flyT - dt * 0.6);
    a.music.mood = this.missions.boss() ? 'boss' : this.fightT > 0 || this.traffic.runner ? 'fight' : this.flyT > 2 ? 'flight' : 'calm';
  }

  private housekeeping(dt: number) {
    const p = this.player;
    this.cam.combat = damp(this.cam.combat, this.enemies.engaged > 0 ? 1 : 0, 3, dt);

    // Герой обессилел: затемнение, возвращение на ближайшую крышу.
    if (this.downT > 0) {
      this.downT -= dt;
      if (this.downT <= 0) {
        this.missions.fail('Питер обессилел');
        const r = this.missions.places.roof(p.pos.x, p.pos.z, 14, 80, 9);
        p.teleport(r.x, r.y + 1.3, r.z, p.yaw);
        p.hp = p.mods.maxHp;
        p.invuln = 2;
        this.cam.snap(p);
      }
    }

    this.anchorT -= dt;
    if (this.anchorT <= 0) {
      this.anchorT = 0.18;
      const s = p.state.name;
      _v.copy(this.cam.flat);
      this.anchorReady = (s === 'air' || s === 'ground' || s === 'swing') && !!this.web.finder.swing(p.pos, _v, p.speed, this.web.nextHand, this.cam.forward.y, 95);
    }

    if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) ui.set({ banner: null });
    if (this.hintT > 0 && (this.hintT -= dt) <= 0) ui.set({ hint: null });
    if (this.dialT > 0 && (this.dialT -= dt) <= 0) ui.set({ dialogue: null });
    const tr = this.missions.tracker(), old = ui.get().tracker;
    if (!tr !== !old || (tr && old && (tr.title !== old.title || tr.text !== old.text || tr.tag !== old.tag || (tr.time !== null) !== old.timed))) ui.set({ tracker: tr && { title: tr.title, tag: tr.tag, text: tr.text, timed: tr.time !== null } });
    const b = this.missions.boss();
    ui.set({ boss: b ? b.spec.name : null });
    this.tips();

    this.saveT -= dt;
    if (this.saveT <= 0) {
      this.saveT = 20;
      void this.persist(false);
    }
  }

  /** Подсказки по ситуации: каждая показывается один раз. */
  private tips() {
    if (this.hintT > 0 || !this.settings.gameplay.hints || this.progress.profile.story > 3) return;
    const p = this.player, k = this.settings.controls.keys, t = this.touch;
    const say = (id: string, text: string) => {
      if (this.hinted.has(id)) return false;
      this.hinted.add(id);
      this.events.emit('hint', { id, text });
      return true;
    };
    const s = p.state.name;
    if (s === 'crawl') say('crawl', t ? '«ПРЫЖОК» — оттолкнуться от стены, «УКЛОН» — отпустить, «БЕГ» — бежать по стене' : `[${keyLabel(k.jump)}] — оттолкнуться, [${keyLabel(k.dodge)}] — отпустить, [${keyLabel(k.sprint)}] — бежать по стене`);
    else if (s === 'air' && p.vel.y < -26 && lenXZ(p.vel) < 20) say('dive', t ? 'Удерживайте «БЕГ» в падении — пикирование набирает скорость для дуги' : `Удерживайте [${keyLabel(k.sprint)}] в падении — пикирование набирает скорость для дуги`);
    else if (s === 'swing' && p.stateT > 1.6) say('reel', t ? 'На нити «РЫВОК» подтягивает к точке крепления' : `На нити [${keyLabel(k.webAlt)}] подтягивает к точке крепления`);
    else if (s === 'swim') say('swim', t ? '«ПРЫЖОК» — выпрыгнуть из воды' : `[${keyLabel(k.jump)}] — выпрыгнуть из воды`);
    else if (this.combat.focus >= 100 && this.enemies.engaged > 0) say('focus', t ? 'Сосредоточенность полна: рядом с врагом нажмите «ДЕЙСТВИЕ» для добивания' : `Сосредоточенность полна: рядом с врагом нажмите [${keyLabel(k.interact)}] для добивания`);
    else if (this.enemies.engaged > 2 && this.web.silk > 3) say('whirl', t ? 'Удержание «ШЁЛК» — вихрь: опутывает всех вокруг' : `Удержание [${keyLabel(k.special)}] — вихрь: опутывает всех вокруг`);
  }

  /** Динамическое качество: сначала разрешение, затем пресет (только в режиме «авто»). */
  private adapt(raw: number) {
    if (raw > 0.4 || document.hidden) return;
    const m = this.perf;
    m.acc += raw;
    m.n++;
    if (m.acc < 0.7) return;
    this.fps = m.n / m.acc;
    m.acc = m.n = 0;
    if (!this.settings.graphics.dynamicResolution || this.mode === 'pause') return;
    const min = this.touch ? 0.5 : 0.66;
    if (this.fps < 50) {
      m.good = 0;
      m.bad++;
      if (m.bad >= 2 && this.pipe.scale > min) {
        this.pipe.scale = Math.max(min, this.pipe.scale - (this.fps < 34 ? 0.14 : 0.07));
        m.bad = 0;
        this.resize();
      } else if (m.bad >= (this.touch ? 4 : 6) && this.fps < 40 && this.settings.graphics.quality === 'auto') {
        const i = ORDER.indexOf(this.autoName);
        m.bad = 0;
        if (i > 0) {
          this.autoName = ORDER[i - 1];
          this.applySettings(false);
        }
      }
    } else if (this.fps > 57) {
      m.bad = 0;
      if (++m.good >= 5 && this.pipe.scale < 1) {
        m.good = 0;
        this.pipe.scale = Math.min(1, this.pipe.scale + 0.05);
        this.resize();
      }
    } else m.bad = Math.max(0, m.bad - 1);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    for (const d of this.disposers) d();
    this.input.dispose();
    this.audio.dispose();
    this.hero.dispose();
    this.pipe.dispose();
    this.phys.dispose();
    this.events.clear();
  }
}
