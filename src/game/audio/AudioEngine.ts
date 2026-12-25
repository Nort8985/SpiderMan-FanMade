import { Vector3 } from 'three';
import { clamp, RNG, saturate } from '../core/math';
import type { Sfx, SoundName } from '../core/Services';
import type { Settings } from '../core/Settings';
import { Music } from './Music';

const _v = new Vector3();

interface Loop { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode }

/** Весь звук синтезируется на лету через Web Audio: ни одного внешнего файла. */
export class AudioEngine implements Sfx {
  ctx: AudioContext | null = null;
  readonly ear = new Vector3();
  readonly right = new Vector3(1, 0, 0);
  /** Состояние мира для фоновых слоёв. */
  env = { speed: 0, tension: 0, rain: 0, night: 0, height: 0, water: false, active: false };
  private settings: Settings;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private ambBus!: GainNode;
  private musBus!: GainNode;
  private echo!: GainNode;
  private white!: AudioBuffer;
  private brown!: AudioBuffer;
  private wind!: Loop;
  private rumble!: Loop;
  private rain!: Loop;
  private creak!: { osc: OscillatorNode; gain: GainNode; filter: BiquadFilterNode };
  private engines: { osc: OscillatorNode; osc2: OscillatorNode; filter: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode }[] = [];
  music: Music | null = null;
  private rng = new RNG(99);
  private nextLife = 1;
  private last = new Map<SoundName, number>();

  constructor(settings: Settings) {
    this.settings = settings;
  }

  /** Браузер разрешает звук только после жеста пользователя. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC({ latencyHint: 'interactive' }));
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    comp.connect(c.destination);
    const bus = (to: AudioNode) => {
      const g = c.createGain();
      g.connect(to);
      return g;
    };
    this.master = bus(comp);
    this.sfxBus = bus(this.master);
    this.ambBus = bus(this.master);
    this.musBus = bus(this.master);

    const len = c.sampleRate * 2;
    this.white = c.createBuffer(1, len, c.sampleRate);
    this.brown = c.createBuffer(1, len, c.sampleRate);
    const w = this.white.getChannelData(0), b = this.brown.getChannelData(0);
    let acc = 0;
    for (let i = 0; i < len; i++) {
      w[i] = Math.random() * 2 - 1;
      acc = (acc + 0.02 * w[i]) / 1.02;
      b[i] = acc * 3.5;
    }
    // Бесшовный стык петли.
    for (let i = 0; i < 2000; i++) {
      const k = i / 2000;
      w[i] = w[i] * k + w[len - 2000 + i] * (1 - k);
      b[i] = b[i] * k + b[len - 2000 + i] * (1 - k);
    }
    // Эхо каньонов: короткая импульсная характеристика с отражениями от фасадов.
    const ir = c.createBuffer(2, c.sampleRate * 1.3, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.4) * 0.5;
      for (const t of [0.045, 0.093, 0.171, 0.262]) d[Math.floor((t + ch * 0.011) * c.sampleRate)] += 0.8 * (1 - t * 2.4);
    }
    const conv = c.createConvolver();
    conv.buffer = ir;
    conv.connect(this.master);
    this.echo = c.createGain();
    this.echo.gain.value = 0.2;
    this.echo.connect(conv);

    const loop = (buf: AudioBuffer, type: BiquadFilterType, f: number, q: number): Loop => {
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filter = c.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = f;
      filter.Q.value = q;
      const gain = c.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.ambBus);
      src.start();
      return { src, filter, gain };
    };
    this.wind = loop(this.white, 'bandpass', 500, 0.7);
    this.wind.gain.disconnect();
    this.wind.gain.connect(this.sfxBus);
    this.rumble = loop(this.brown, 'lowpass', 260, 0.4);
    this.rain = loop(this.white, 'highpass', 2600, 0.3);

    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 74;
    const cf = c.createBiquadFilter();
    cf.type = 'bandpass';
    cf.frequency.value = 700;
    cf.Q.value = 9;
    const cg = c.createGain();
    cg.gain.value = 0;
    osc.connect(cf).connect(cg).connect(this.sfxBus);
    osc.start();
    this.creak = { osc, gain: cg, filter: cf };

    for (let i = 0; i < 4; i++) {
      const o = c.createOscillator(), o2 = c.createOscillator();
      o.type = 'sawtooth';
      o2.type = 'triangle';
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 300;
      const g = c.createGain();
      g.gain.value = 0;
      const pan = c.createStereoPanner();
      o.connect(f);
      o2.connect(f);
      f.connect(g).connect(pan).connect(this.ambBus);
      o.start();
      o2.start();
      this.engines.push({ osc: o, osc2: o2, filter: f, gain: g, pan });
    }
    this.music = new Music(c, this.musBus, this.echo, this.white);
    this.applyVolumes();
  }

  applyVolumes() {
    if (!this.ctx) return;
    const a = this.settings.audio, t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(a.master, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(a.sfx, t, 0.05);
    this.ambBus.gain.setTargetAtTime(a.ambience, t, 0.05);
    this.musBus.gain.setTargetAtTime(a.music * 0.8, t, 0.05);
  }

  suspend(off: boolean) {
    if (!this.ctx) return;
    if (off) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  /** Двигатели ближайших машин: позиция, скорость. */
  setEngines(list: { x: number; y: number; z: number; v: number; big: boolean }[]) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engines.forEach((e, i) => {
      const c = list[i];
      if (!c || !this.env.active) {
        e.gain.gain.setTargetAtTime(0, t, 0.15);
        return;
      }
      _v.set(c.x - this.ear.x, c.y - this.ear.y, c.z - this.ear.z);
      const d = _v.length();
      const f = (c.big ? 38 : 52) + c.v * 3.4;
      e.osc.frequency.setTargetAtTime(f, t, 0.12);
      e.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.12);
      e.filter.frequency.setTargetAtTime(170 + c.v * 26, t, 0.12);
      e.gain.gain.setTargetAtTime(0.16 / (1 + (d / 7) ** 2), t, 0.12);
      e.pan.pan.setTargetAtTime(clamp(_v.dot(this.right) / Math.max(d, 2), -0.9, 0.9), t, 0.12);
    });
  }

  update(dt: number) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime, e = this.env, on = e.active ? 1 : 0;
    const k = saturate((e.speed - 7) / 48);
    const gust = 0.85 + 0.15 * Math.sin(t * 2.3) + 0.1 * Math.sin(t * 5.1);
    this.wind.gain.gain.setTargetAtTime(on * k * k * 0.75 * gust, t, 0.08);
    this.wind.filter.frequency.setTargetAtTime(280 + k * 1500, t, 0.1);
    this.rumble.gain.gain.setTargetAtTime(0.32 * (1 - saturate(e.height / 240) * 0.7), t, 0.4);
    this.rain.gain.gain.setTargetAtTime(e.rain * 0.17, t, 0.4);
    const tn = saturate((e.tension - 22) / 90) * on;
    this.creak.gain.gain.setTargetAtTime(tn * 0.05, t, 0.05);
    this.creak.osc.frequency.setTargetAtTime(58 + tn * 66 + Math.sin(t * 17) * 5, t, 0.04);
    this.creak.filter.frequency.setTargetAtTime(420 + tn * 1100, t, 0.05);
    this.music?.update();

    // Жизнь города: далёкие гудки, птицы днём, сверчки ночью.
    this.nextLife -= dt;
    if (this.nextLife <= 0 && on) {
      this.nextLife = this.rng.range(0.7, 3.4);
      const low = 1 - saturate(e.height / 130);
      const r = this.rng.next();
      if (r < 0.3) this.farHorn(low);
      else if (e.night < 0.4 && e.rain < 0.2) this.birds(0.25 + low * 0.4);
      else if (e.night > 0.6 && e.rain < 0.2) this.crickets(low);
    }
  }

  // ─────────────── Кирпичики синтеза ───────────────

  private out(vol: number, at?: Vector3, wet = 0.5): AudioNode {
    const c = this.ctx!;
    const g = c.createGain();
    let v = vol;
    let node: AudioNode = g;
    if (at) {
      _v.subVectors(at, this.ear);
      const d = _v.length();
      v /= 1 + (d / 11) ** 1.6;
      const p = c.createStereoPanner();
      p.pan.value = clamp(_v.dot(this.right) / Math.max(3, d), -0.85, 0.85);
      g.connect(p);
      node = p;
    }
    g.gain.value = v;
    node.connect(this.sfxBus);
    if (wet > 0) {
      const s = c.createGain();
      s.gain.value = wet;
      node.connect(s).connect(this.echo);
    }
    return g;
  }

  private tone(to: AudioNode, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0, attack = 0.004) {
    const c = this.ctx!, t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, f0), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(to);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(to: AudioNode, type: BiquadFilterType, f0: number, f1: number, q: number, dur: number, vol: number, delay = 0, attack = 0.003) {
    const c = this.ctx!, t = c.currentTime + delay;
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.white;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(Math.max(30, f0), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(to);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.02);
  }

  private bell(to: AudioNode, notes: number[], gap: number, dur: number, vol: number, type: OscillatorType = 'triangle') {
    notes.forEach((n, i) => {
      const f = 440 * 2 ** ((n - 69) / 12);
      this.tone(to, type, f, f, dur, vol, i * gap, 0.006);
      this.tone(to, 'sine', f * 2.01, f * 2.01, dur * 0.6, vol * 0.3, i * gap, 0.004);
    });
  }

  private farHorn(low: number) {
    const a = this.rng.range(-1, 1);
    const c = this.ctx!;
    const g = c.createGain(), p = c.createStereoPanner(), f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    p.pan.value = a;
    g.gain.value = (0.014 + low * 0.03) * this.rng.range(0.4, 1);
    g.connect(f).connect(p).connect(this.ambBus);
    p.connect(this.echo);
    const base = this.rng.range(290, 420), n = this.rng.int(1, 2);
    for (let i = 0; i < n; i++) {
      this.tone(g, 'sawtooth', base, base * 0.99, 0.28, 0.6, i * 0.36, 0.02);
      this.tone(g, 'sawtooth', base * 1.26, base * 1.25, 0.28, 0.5, i * 0.36, 0.02);
    }
  }

  private birds(v: number) {
    const c = this.ctx!, g = c.createGain(), p = c.createStereoPanner();
    p.pan.value = this.rng.range(-1, 1);
    g.gain.value = 0.045 * v;
    g.connect(p).connect(this.ambBus);
    const n = this.rng.int(2, 6), b = this.rng.range(2600, 4400);
    for (let i = 0; i < n; i++) this.tone(g, 'sine', b * this.rng.range(0.9, 1.2), b * this.rng.range(0.8, 1.35), 0.09, 0.8, i * this.rng.range(0.1, 0.17), 0.015);
  }

  private crickets(v: number) {
    const c = this.ctx!, g = c.createGain(), p = c.createStereoPanner();
    p.pan.value = this.rng.range(-1, 1);
    g.gain.value = 0.02 * v;
    g.connect(p).connect(this.ambBus);
    for (let i = 0; i < 9; i++) this.tone(g, 'triangle', 4300, 4250, 0.035, 0.7, i * 0.062 + (i > 4 ? 0.16 : 0), 0.008);
  }

  play(name: SoundName, opts: { vol?: number; rate?: number; at?: Vector3 } = {}) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const now = c.currentTime;
    if (now - (this.last.get(name) ?? -1) < 0.03) return;
    this.last.set(name, now);
    const r = opts.rate ?? 1, vol = opts.vol ?? 1;
    const o = this.out(vol, opts.at, name.startsWith('ui') ? 0 : 0.5);
    const T = (type: OscillatorType, a: number, b: number, d: number, v: number, dl = 0, at?: number) => this.tone(o, type, a * r, b * r, d / r, v, dl, at);
    const N = (type: BiquadFilterType, a: number, b: number, q: number, d: number, v: number, dl = 0, at?: number) => this.noise(o, type, a * r, b * r, q, d / r, v, dl, at);
    switch (name) {
      case 'shot':
        N('bandpass', 5200, 1500, 1.4, 0.16, 0.55, 0, 0.002);
        T('triangle', 1500, 380, 0.13, 0.2);
        N('highpass', 6000, 3000, 0.6, 0.05, 0.3);
        break;
      case 'attach':
        N('bandpass', 1500, 500, 2, 0.08, 0.6);
        T('sine', 340, 190, 0.1, 0.35);
        T('triangle', 880, 860, 0.35, 0.07, 0.01);
        break;
      case 'release':
        N('bandpass', 900, 3600, 1, 0.16, 0.26, 0, 0.03);
        T('triangle', 620, 240, 0.12, 0.12);
        break;
      case 'zip':
        N('bandpass', 700, 3800, 0.9, 0.42, 0.5, 0, 0.05);
        T('sawtooth', 130, 330, 0.3, 0.07, 0, 0.04);
        break;
      case 'fail':
        T('square', 210, 150, 0.09, 0.1);
        T('square', 170, 120, 0.11, 0.1, 0.09);
        break;
      case 'splat':
        N('lowpass', 2600, 400, 1, 0.14, 0.7);
        T('sine', 260, 110, 0.12, 0.35);
        break;
      case 'jump':
        N('bandpass', 500, 1300, 0.8, 0.16, 0.34, 0, 0.02);
        T('sine', 150, 250, 0.12, 0.2);
        break;
      case 'flip':
        N('bandpass', 420, 1700, 1.1, 0.26, 0.4, 0, 0.08);
        break;
      case 'landSoft':
        T('sine', 130, 52, 0.12, 0.6);
        N('lowpass', 900, 200, 0.7, 0.1, 0.4);
        break;
      case 'landHard':
        T('sine', 104, 30, 0.42, 1);
        N('lowpass', 1500, 90, 0.7, 0.36, 0.8);
        N('highpass', 2400, 900, 0.7, 0.3, 0.16, 0.05);
        break;
      case 'step':
        N('lowpass', 1100, 300, 0.8, 0.055, 0.5);
        T('sine', 120, 66, 0.05, 0.3);
        break;
      case 'stepWall':
        N('bandpass', 1500, 800, 1.3, 0.05, 0.45);
        T('triangle', 230, 130, 0.045, 0.2);
        break;
      case 'roll':
        N('lowpass', 900, 260, 0.6, 0.36, 0.4, 0, 0.05);
        break;
      case 'grab':
        N('bandpass', 850, 420, 1.2, 0.09, 0.5);
        T('sine', 190, 90, 0.08, 0.4);
        break;
      case 'splash':
        N('lowpass', 4200, 420, 0.5, 0.75, 0.7, 0, 0.01);
        N('bandpass', 1300, 500, 1, 0.5, 0.35, 0.09);
        break;
      case 'swing':
        N('bandpass', 240, 720, 1.5, 0.5, 0.5, 0, 0.14);
        T('sawtooth', 62, 84, 0.34, 0.09, 0, 0.09);
        break;
      case 'punch':
        T('sine', 210, 56, 0.12, 0.85);
        N('bandpass', 1900, 520, 0.9, 0.07, 0.75);
        break;
      case 'kick':
        T('sine', 165, 42, 0.18, 1);
        N('bandpass', 1300, 360, 0.9, 0.1, 0.8);
        break;
      case 'heavy':
        T('sine', 140, 30, 0.34, 1.1);
        N('lowpass', 2700, 180, 0.8, 0.22, 0.95);
        T('square', 88, 38, 0.13, 0.16);
        break;
      case 'block':
        T('square', 620, 480, 0.06, 0.16);
        N('bandpass', 2700, 1900, 4, 0.1, 0.6);
        break;
      case 'hurt':
        T('sawtooth', 200, 78, 0.18, 0.28);
        N('lowpass', 1500, 260, 0.8, 0.15, 0.6);
        break;
      case 'alert':
        T('triangle', 640, 940, 0.12, 0.28);
        T('triangle', 940, 940, 0.12, 0.24, 0.11);
        break;
      case 'dodge':
        N('bandpass', 620, 2700, 0.8, 0.17, 0.4, 0, 0.03);
        break;
      case 'counter':
        T('triangle', 760, 1720, 0.24, 0.24);
        N('bandpass', 3400, 1100, 1.6, 0.17, 0.4);
        T('sine', 1720, 1720, 0.5, 0.09, 0.05);
        break;
      case 'ko':
        T('sine', 120, 26, 0.55, 1.1);
        N('lowpass', 3400, 110, 0.7, 0.42, 0.8);
        T('triangle', 420, 104, 0.42, 0.18);
        break;
      case 'whirl':
        N('bandpass', 700, 4600, 1, 0.5, 0.6, 0, 0.16);
        T('triangle', 280, 1150, 0.42, 0.14, 0, 0.1);
        break;
      case 'bolt':
        T('square', 1500, 300, 0.12, 0.13);
        N('bandpass', 3200, 1200, 2, 0.09, 0.5);
        break;
      case 'boltHit':
        N('bandpass', 2700, 700, 1.3, 0.12, 0.6);
        break;
      case 'slam':
        T('sine', 92, 24, 0.6, 1.3);
        N('lowpass', 2300, 70, 0.7, 0.55, 1);
        N('highpass', 3200, 1400, 0.6, 0.42, 0.18, 0.06);
        break;
      case 'glass':
        for (let i = 0; i < 6; i++) T('triangle', 2400 + Math.random() * 3400, 2100, 0.13, 0.09, i * 0.028);
        N('highpass', 5200, 3800, 0.7, 0.25, 0.42);
        break;
      case 'metal':
        for (const f of [312, 527, 811, 1230]) T('triangle', f, f * 0.985, 0.42, 0.11);
        N('bandpass', 2100, 900, 1.4, 0.08, 0.6);
        break;
      case 'horn':
        T('sawtooth', 392, 390, 0.34, 0.13, 0, 0.015);
        T('sawtooth', 494, 492, 0.34, 0.12, 0, 0.015);
        break;
      case 'thunder':
        N('lowpass', 620, 46, 0.6, 2.8, 1.4, 0.25, 0.09);
        N('lowpass', 1700, 110, 0.7, 0.55, 0.7, 0.18);
        T('sine', 54, 24, 1.9, 0.55, 0.3, 0.1);
        break;
      case 'ui':
        T('triangle', 740, 880, 0.055, 0.13);
        break;
      case 'uiBack':
        T('triangle', 620, 440, 0.07, 0.13);
        break;
      case 'notify':
        this.bell(o, [74, 81], 0.09, 0.3, 0.13);
        break;
      case 'collect':
        this.bell(o, [76, 83, 88], 0.06, 0.42, 0.15);
        break;
      case 'checkpoint':
        this.bell(o, [79, 86], 0.05, 0.28, 0.17);
        break;
      case 'heal':
        this.bell(o, [69, 76, 81], 0.07, 0.4, 0.11, 'sine');
        break;
      case 'success':
        this.bell(o, [62, 69, 74, 78, 81, 86], 0.095, 0.85, 0.16);
        break;
      case 'levelUp':
        this.bell(o, [66, 73, 78, 82, 85, 90], 0.075, 1, 0.16);
        N('bandpass', 1500, 7000, 0.7, 0.8, 0.12, 0, 0.3);
        break;
      case 'failMission':
        this.bell(o, [65, 62, 58, 53], 0.17, 0.8, 0.17);
        break;
    }
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }
}
