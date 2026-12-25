import { RNG } from '../core/math';

export type Mood = 'menu' | 'calm' | 'flight' | 'fight' | 'boss';

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);
/** Собственная тема: два четырёхтактовых круга в дорийском ре. */
const CALM = [[50, 57, 60, 64, 65], [48, 55, 59, 62, 64], [53, 57, 60, 64, 67], [55, 59, 62, 65, 69]];
const DARK = [[50, 57, 60, 65, 69], [46, 53, 58, 62, 65], [43, 50, 58, 62, 67], [45, 52, 57, 61, 67]];
const SCALE = [62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81];

interface Layer { pad: number; bass: number; arp: number; drums: number; lead: number; bpm: number }
const MIX: Record<Mood, Layer> = {
  menu: { pad: 0.9, bass: 0.35, arp: 0.35, drums: 0, lead: 0.5, bpm: 84 },
  calm: { pad: 0.75, bass: 0.4, arp: 0.3, drums: 0.12, lead: 0.3, bpm: 96 },
  flight: { pad: 0.7, bass: 0.75, arp: 0.7, drums: 0.7, lead: 0.55, bpm: 112 },
  fight: { pad: 0.45, bass: 1, arp: 0.6, drums: 1, lead: 0.2, bpm: 126 },
  boss: { pad: 0.6, bass: 1, arp: 0.85, drums: 1.15, lead: 0.45, bpm: 134 },
};

/** Адаптивная музыка: генератор раскладывает слои по 16-м долям и меняет плотность под происходящее. */
export class Music {
  mood: Mood = 'menu';
  private cur: Layer = { ...MIX.menu };
  private c: AudioContext;
  private out: GainNode;
  private filter: BiquadFilterNode;
  private send: AudioNode;
  private noise: AudioBuffer;
  private step = 0;
  private next = 0;
  private rng = new RNG(1911);
  private phrase: (number | null)[] = [];
  private note = 5;

  constructor(c: AudioContext, bus: AudioNode, send: AudioNode, noise: AudioBuffer) {
    this.c = c;
    this.send = send;
    this.noise = noise;
    this.filter = c.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 9000;
    this.out = c.createGain();
    this.out.gain.value = 0.5;
    this.filter.connect(this.out).connect(bus);
    this.next = c.currentTime + 0.2;
    this.compose();
  }

  /** На паузе музыка уходит под «одеяло». */
  muffle(on: boolean) {
    this.filter.frequency.setTargetAtTime(on ? 520 : 9000, this.c.currentTime, 0.2);
  }

  private compose() {
    this.phrase = [];
    for (let i = 0; i < 32; i++) {
      if (this.rng.chance(i % 4 === 0 ? 0.62 : i % 2 === 0 ? 0.3 : 0.1)) {
        this.note = Math.max(0, Math.min(SCALE.length - 1, this.note + this.rng.int(-2, 2)));
        this.phrase.push(SCALE[this.note]);
      } else this.phrase.push(null);
    }
  }

  update() {
    const t = this.c.currentTime;
    if (this.next < t - 0.5) this.next = t + 0.05;
    while (this.next < t + 0.14) {
      this.tick(this.next);
      this.next += 60 / this.cur.bpm / 4;
      this.step++;
    }
  }

  private env(g: GainNode, t: number, a: number, peak: number, d: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  private osc(type: OscillatorType, f: number, t: number, a: number, d: number, vol: number, cut: number, detune = 0, wet = 0.3, q = 0.8) {
    const c = this.c;
    const o = c.createOscillator(), g = c.createGain(), fl = c.createBiquadFilter();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    fl.type = 'lowpass';
    fl.frequency.setValueAtTime(cut, t);
    fl.frequency.exponentialRampToValueAtTime(Math.max(120, cut * 0.35), t + a + d);
    fl.Q.value = q;
    this.env(g, t, a, vol, d);
    o.connect(fl).connect(g).connect(this.filter);
    if (wet > 0) {
      const s = c.createGain();
      s.gain.value = wet;
      g.connect(s).connect(this.send);
    }
    o.start(t);
    o.stop(t + a + d + 0.05);
  }

  private hit(t: number, type: BiquadFilterType, f: number, d: number, vol: number) {
    const s = this.c.createBufferSource(), fl = this.c.createBiquadFilter(), g = this.c.createGain();
    s.buffer = this.noise;
    fl.type = type;
    fl.frequency.value = f;
    this.env(g, t, 0.002, vol, d);
    s.connect(fl).connect(g).connect(this.filter);
    s.start(t, this.rng.next() * 1.5);
    s.stop(t + d + 0.05);
  }

  private tick(t: number) {
    const m = MIX[this.mood], c = this.cur;
    for (const k of Object.keys(m) as (keyof Layer)[]) c[k] += (m[k] - c[k]) * (k === 'bpm' ? 0.04 : 0.055);
    const s = this.step % 64, bar = Math.floor(s / 16), b = s % 16;
    if (s === 0 && this.step > 0 && this.rng.chance(0.7)) this.compose();
    const hard = this.mood === 'fight' || this.mood === 'boss';
    const chord = (hard ? DARK : CALM)[bar];
    const len = (60 / c.bpm) * 4;

    if (b === 0 && c.pad > 0.05) {
      for (const n of chord.slice(1)) for (const d of [-7, 6]) this.osc('sawtooth', midi(n), t, len * 0.35, len * 0.95, 0.026 * c.pad, 900 + c.arp * 900, d, 0.55);
      this.osc('sine', midi(chord[0] - 12), t, 0.08, len, 0.12 * c.pad, 400, 0, 0);
    }
    if (c.bass > 0.1) {
      const pat = hard ? [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1, 0] : [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0];
      if (pat[b]) this.osc(hard ? 'sawtooth' : 'triangle', midi(chord[0] - 12 + (b % 8 === 7 ? 12 : 0)), t, 0.006, hard ? 0.17 : 0.4, 0.17 * c.bass, hard ? 760 : 500, 0, 0, 2.4);
    }
    if (c.arp > 0.08) {
      const on = hard ? b % 2 === 0 || b % 8 === 5 : b % 2 === 0 || (c.arp > 0.5 && b % 4 === 3);
      if (on) {
        const seq = [0, 2, 4, 3, 1, 4, 2, 3];
        const n = chord[seq[(this.step >> 1) % 8]] + (this.step % 16 > 11 ? 24 : 12);
        this.osc('triangle', midi(n), t, 0.004, 0.24, 0.068 * c.arp, 3400, 0, 0.6);
        this.osc('square', midi(n), t, 0.003, 0.08, 0.012 * c.arp, 2600, 4, 0.2);
      }
    }
    const ld = this.phrase[(this.step >> 1) % 32];
    if (c.lead > 0.12 && b % 2 === 0 && ld !== null && (hard ? bar > 1 : true)) {
      this.osc('sine', midi(ld + 12), t, 0.02, 0.72, 0.06 * c.lead, 5200, 0, 0.9);
      this.osc('triangle', midi(ld), t, 0.02, 0.5, 0.034 * c.lead, 2400, 3, 0.8);
    }
    if (c.drums > 0.08) {
      const d = c.drums;
      const kick = hard ? b === 0 || b === 6 || b === 8 || b === 11 : b === 0 || b === 10;
      if (kick) {
        const o = this.c.createOscillator(), g = this.c.createGain();
        o.frequency.setValueAtTime(130, t);
        o.frequency.exponentialRampToValueAtTime(38, t + 0.14);
        this.env(g, t, 0.002, 0.44 * d, 0.24);
        o.connect(g).connect(this.filter);
        o.start(t);
        o.stop(t + 0.3);
      }
      if (b === 4 || b === 12) {
        this.hit(t, 'bandpass', 1700, 0.15, 0.24 * d);
        this.osc('triangle', 190, t, 0.002, 0.09, 0.1 * d, 1200, 0, 0.3);
      }
      if (b % 2 === 0 || (hard && this.rng.chance(0.55))) this.hit(t, 'highpass', 7600, b % 4 === 2 ? 0.1 : 0.035, (b % 4 === 2 ? 0.075 : 0.045) * d);
      if (hard && s === 0) this.hit(t, 'highpass', 4200, 1.2, 0.1 * d);
    }
  }
}
