import { Vector3 } from 'three';
import { TINT } from './Beacons';
import { type MissionDef, Places, sideMission, storyMissions } from './content';
import type { MissionCheckpoint, OfferSeed, Progress } from './Progress';
import { type Ctx, type Prompt, RescueStage, RingsStage, type Stage, type Waypoint } from './stages';

export interface Tracker { title: string; tag: string; text: string; detail: string; time: number | null }

const SIDE_SLOTS = 5;

/** Ведёт сюжет и побочные задания: запуск, этапы, провал, награды. */
export class MissionDirector {
  readonly places: Places;
  readonly story: MissionDef[];
  side: MissionDef[] = [];
  active: { def: MissionDef; stages: Stage[]; i: number; time: number } | null = null;
  /** Метка, поставленная игроком на карте. */
  pin: Vector3 | null = null;
  failed: MissionDef | null = null;
  private c: Ctx;
  private progress: Progress;
  private queue: { who: string; text: string }[] = [];
  private talkT = 0;
  private seed = 1;
  /** С чем создано каждое побочное задание: по этим данным его можно воссоздать после загрузки. */
  private made = new Map<string, OfferSeed>();
  private retryT = 0;
  onSave: (() => void) | null = null;

  constructor(c: Ctx, progress: Progress) {
    this.c = c;
    this.progress = progress;
    this.places = new Places(c.plan);
    this.story = storyMissions(this.places);
  }

  /** Подготовка после загрузки профиля; offers — сохранённые побочные задания. */
  reset(offers: OfferSeed[] = []) {
    this.stop();
    this.side = [];
    this.made.clear();
    this.failed = null;
    this.pin = null;
    this.queue = [];
    this.seed = 1 + this.progress.profile.side * 3;
    for (const o of offers) {
      this.addSide(o.seed, o.near);
      this.seed = Math.max(this.seed, o.seed + 1);
    }
    this.fill();
  }

  /** Побочное задание с заданным зерном и точкой генерации — то же, что было в прошлой сессии. */
  private addSide(seed: number, near: [number, number]) {
    const busy = this.offers.map((m) => m.start);
    const at = new Vector3(near[0], 0, near[1]);
    const m = sideMission(this.places, seed, this.progress.profile.level, at, busy);
    this.made.set(m.id, { seed, near });
    this.side.push(m);
  }

  /** Параметры побочных заданий для сохранения. */
  describeOffers(): OfferSeed[] {
    const out: OfferSeed[] = [];
    for (const m of this.side) {
      const made = this.made.get(m.id);
      if (made) out.push({ seed: made.seed, near: [made.near[0], made.near[1]] });
    }
    return out;
  }

  /** Где остановилось активное задание, включая состояние этапа (null — задание не идёт). */
  checkpoint(): MissionCheckpoint | null {
    const a = this.active;
    if (!a) return null;
    const s = a.stages[a.i];
    return { id: a.def.id, title: a.def.title, stage: a.i, timeLeft: s.timeLeft, data: s.saveState() };
  }

  /** Продолжить сохранённое задание с того же этапа. */
  resume(cp: MissionCheckpoint): boolean {
    const def = [...this.story, ...this.side].find((m) => m.id === cp.id);
    if (!def) return false;
    this.start(def, cp.stage, cp);
    return true;
  }

  get nextStory(): MissionDef | null {
    return this.story[this.progress.profile.story] ?? null;
  }

  get offers(): MissionDef[] {
    const s = this.nextStory;
    return s ? [s, ...this.side] : this.side;
  }

  private fill() {
    while (this.side.length < SIDE_SLOTS) {
      const busy = this.offers.map((m) => m.start);
      const pos = this.c.player.pos;
      const seed = this.seed++;
      const m = sideMission(this.places, seed, this.progress.profile.level, pos, busy);
      this.made.set(m.id, { seed, near: [pos.x, pos.z] });
      this.side.push(m);
    }
  }

  /** Запуск задания; from > 0 пропускает уже пройденные этапы (загрузка сохранения). */
  start(def: MissionDef, from = 0, saved?: MissionCheckpoint) {
    this.stop();
    this.failed = null;
    this.queue = [];
    this.talkT = 0;
    const stages = def.build(this.c);
    const i = Math.max(0, Math.min(from, stages.length - 1));
    this.active = { def, stages, i, time: 0 };
    // Пропущенные этапы «проживаем» без диалогов: их enter/exit выставляют
    // внутреннее состояние (точка старта колец, флаги обучения), но не мешают игроку.
    for (let k = 0; k < i; k++) {
      stages[k].enter(this.c);
      stages[k].exit();
    }
    this.c.events.emit('missionStart', { id: def.id, title: def.title });
    this.c.sfx.play('notify');
    this.enter();
    // Внутреннее состояние этапа: сколько колец пройдено, шаг обучения, волны обороны.
    if (saved) {
      const stage = stages[i];
      if (typeof saved.timeLeft === 'number') stage.timeLeft = saved.timeLeft;
      stage.loadState(saved.data);
    }
    if (i > 0) {
      this.c.events.emit('notify', { title: 'Задание продолжено', text: `${def.title}: этап ${i + 1} из ${stages.length}`, kind: 'good' });
    }
    this.onSave?.();
  }

  private enter() {
    const a = this.active!;
    const s = a.stages[a.i];
    s.enter(this.c);
    // То, что игрок уже прошёл (освоенные приёмы), не проговариваем заново.
    if (!s.ready()) for (const [who, text] of s.say) this.queue.push({ who, text });
  }

  /** Прерывает текущее задание без награды. */
  stop() {
    if (!this.active) return;
    this.active.stages[this.active.i].exit();
    this.active = null;
    this.c.player.carrying = false;
  }

  fail(text?: string) {
    const a = this.active;
    if (!a) return;
    const why = text ?? a.stages[a.i].failText;
    this.stop();
    this.failed = a.def;
    this.retryT = 12;
    this.c.sfx.play('failMission');
    this.c.events.emit('missionEnd', { id: a.def.id, title: a.def.title, success: false, xp: 0 });
    this.c.events.emit('notify', { title: why, text: 'Можно сразу попробовать ещё раз', kind: 'bad' });
    this.onSave?.();
  }

  private complete() {
    const a = this.active!, p = this.progress.profile, c = this.c;
    const last = a.stages[a.stages.length - 1];
    let xp = a.def.xp;
    if (last instanceof RescueStage) p.stats.rescued += last.saved;
    if (a.def.record && last instanceof RingsStage) {
      const best = p.best[a.def.record];
      if (best === undefined || last.elapsed < best) {
        p.best[a.def.record] = last.elapsed;
        xp += 20;
        c.events.emit('notify', { title: 'Новый рекорд', text: `${last.elapsed.toFixed(1)} с`, kind: 'reward' });
      }
    }
    this.active = null;
    if (a.def.kind === 'story') p.story++;
    else {
      p.side++;
      this.side = this.side.filter((m) => m !== a.def);
    }
    c.sfx.play('success');
    c.fx.slowmo(0.5, 0.5);
    c.events.emit('missionEnd', { id: a.def.id, title: a.def.title, success: true, xp });
    this.progress.addXp(xp);
    this.progress.apply(c.player);
    c.player.heal(40);
    this.fill();
    if (a.def.id === 's7') this.queue.push({ who: 'Вера, диспетчер', text: 'Город держится. На твоей паутине, Питер. Лети — он теперь весь твой.' });
    this.onSave?.();
  }

  update(dt: number) {
    const c = this.c, p = c.player.pos;
    this.talkT -= dt;
    if (this.talkT <= 0 && this.queue.length > 0) {
      const q = this.queue.shift()!;
      const time = 2 + q.text.length * 0.052;
      this.talkT = time + 0.3;
      c.events.emit('dialogue', { ...q, time });
    }
    this.retryT -= dt;
    if (this.retryT <= 0) this.failed = null;

    const a = this.active;
    if (a) {
      a.time += dt;
      const r = a.stages[a.i].update(dt);
      if (r === 'fail') this.fail();
      else if (r === 'done') {
        a.stages[a.i].exit();
        if (++a.i >= a.stages.length) this.complete();
        else {
          c.sfx.play('checkpoint');
          this.enter();
          // Новая контрольная точка: этап пройден, его можно не повторять.
          this.onSave?.();
        }
      }
      return;
    }
    for (const m of this.offers) if (Math.hypot(m.start.x - p.x, m.start.z - p.z) < 420) c.beacons.column(m.start, m.kind === 'story' ? TINT.story : TINT.side, m.kind === 'story' ? 2.2 : 1.6);
    if (this.pin && Math.hypot(this.pin.x - p.x, this.pin.z - p.z) < 12) this.pin = null;
    // Невыбранные задания, оставшиеся далеко позади, сменяются новыми поближе.
    if (Math.random() < dt * 0.02) {
      const i = this.side.findIndex((m) => Math.hypot(m.start.x - p.x, m.start.z - p.z) > 520);
      if (i >= 0) {
        this.side.splice(i, 1);
        this.fill();
      }
    }
  }

  prompt(): Prompt | null {
    if (this.active) return this.active.stages[this.active.i].prompt();
    const p = this.c.player.pos;
    const m = this.offers.find((q) => Math.hypot(q.start.x - p.x, q.start.z - p.z) < 5 && Math.abs(q.start.y + 0.9 - p.y) < 6);
    if (m) return { label: `Начать: ${m.title}`, run: () => this.start(m) };
    if (this.failed) {
      const f = this.failed;
      return { label: `Повторить: ${f.title}`, run: () => {
        const s = f.start;
        this.c.player.teleport(s.x, s.y + 1.2, s.z);
        this.start(f);
      } };
    }
    return null;
  }

  tracker(): Tracker | null {
    const a = this.active;
    if (a) {
      const s = a.stages[a.i];
      return { title: a.def.title, tag: a.def.tag, text: s.text, detail: s.detail, time: s.timeLeft };
    }
    const n = this.nextStory;
    return n ? { title: n.title, tag: 'Следующее задание', text: n.brief, detail: '', time: null } : null;
  }

  waypoints(): Waypoint[] {
    if (this.active) return this.active.stages[this.active.i].waypoints();
    const out: Waypoint[] = [];
    const n = this.nextStory;
    if (n) out.push({ pos: n.start, label: n.title, kind: 'goal' });
    if (this.pin) out.push({ pos: this.pin, label: 'Метка', kind: 'item' });
    return out;
  }

  boss() {
    return this.active ? this.active.stages[this.active.i].boss() : null;
  }
}
