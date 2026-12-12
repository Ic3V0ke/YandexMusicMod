// Из сырого спектра анализатора делает то, что удобно рисовать: полосы от баса к верхам 0..1,
// отдельно бас, общую энергию и удары бочки
import { FFT_SIZE, liveAnalysers } from "./audio-tap";

export const BANDS = 56;

const MIN_HZ = 38;
const MAX_HZ = 15000;
/** Музыка тише к верхам: поднимаем их от 250 Гц, иначе по краям всегда пусто. Бас не трогаем, он главный */
const TILT_DB_PER_OCTAVE = 3.2;
const TILT_FROM_HZ = 250;
/** Диапазон громкости, который растягивается на высоту волны */
const RANGE_DB = 58;

export interface SpectrumFrame {
  /** Сглаженные полосы, быстро растут и плавно опадают */
  bands: Float32Array;
  /** Те же полосы, но медленные: для задних волн */
  slow: Float32Array;
  bass: number;
  mid: number;
  high: number;
  energy: number;
  /** Удар бочки в этом кадре, 0 если удара нет */
  kick: number;
  /** Отзвук последнего удара, плавно гаснет */
  punch: number;
  /** Есть ли вообще звук */
  active: boolean;
}

export class Spectrum {
  readonly frame: SpectrumFrame = {
    bands: new Float32Array(BANDS),
    slow: new Float32Array(BANDS),
    bass: 0,
    mid: 0,
    high: 0,
    energy: 0,
    kick: 0,
    punch: 0,
    active: false,
  };

  private raw = new Float32Array(FFT_SIZE / 2);
  private merged = new Float32Array(FFT_SIZE / 2);
  private bandValues = new Float32Array(BANDS);
  private edges: Array<[number, number]> = [];
  private tilt = new Float32Array(BANDS);
  private sampleRate = 0;
  /** Самый громкий уровень за последние секунды: по нему подстраиваемся под громкость трека и ползунка */
  private reference = -40;
  private bassFast = 0;
  private bassSlow = 0;
  private lastKickAt = -1;
  private sampleDue = 0;
  private sampledLoudest = -160;
  private sampledAudio = false;

  private setup(sampleRate: number) {
    this.sampleRate = sampleRate;
    const binHz = sampleRate / FFT_SIZE;
    const bins = FFT_SIZE / 2;
    this.edges = [];
    for (let i = 0; i < BANDS; i++) {
      const lo = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, i / BANDS);
      const hi = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, (i + 1) / BANDS);
      const from = Math.min(bins - 1, Math.max(1, Math.floor(lo / binHz)));
      const to = Math.min(bins - 1, Math.max(from, Math.ceil(hi / binHz) - 1));
      this.edges.push([from, to]);
      const center = Math.sqrt(lo * hi);
      this.tilt[i] = TILT_DB_PER_OCTAVE * Math.max(0, Math.log2(center / TILT_FROM_HZ));
    }
  }

  /** dt в секундах, now в секундах */
  update(dt: number, now: number, playing = true): SpectrumFrame {
    const f = this.frame;
    if (!playing) { this.sampledAudio = false; this.sampleDue = 0; }
    // FFT windows overlap heavily at high-refresh rates. Measure fresh spectra
    // approximately 90 times per second while applying the time-based envelope
    // and drawing on every display frame. No FFT when playback is stopped.
    if (playing && now + .0002 >= this.sampleDue) {
      const period = 1 / 90;
      this.sampleDue = Math.max(now - period, this.sampleDue) + period;
      if (this.sampleDue <= now) this.sampleDue = now + period;
      const analysers = liveAnalysers();
      this.sampledAudio = false;
      if (analysers.length > 0) {
      const sampleRate = analysers[0]!.context.sampleRate;
      if (sampleRate !== this.sampleRate) this.setup(sampleRate);

      this.merged.fill(-Infinity);
      for (const analyser of analysers) {
        if (analyser.frequencyBinCount !== this.raw.length) continue;
        analyser.getFloatFrequencyData(this.raw);
        for (let i = 0; i < this.raw.length; i++) {
          const v = this.raw[i]!;
          if (v > this.merged[i]!) this.merged[i] = v;
        }
      }

      let loudest = -Infinity;
      for (let b = 0; b < BANDS; b++) {
        const [from, to] = this.edges[b]!;
        // Пик в полосе выглядит живее среднего
        let peak = -Infinity;
        for (let i = from; i <= to; i++) if (this.merged[i]! > peak) peak = this.merged[i]!;
        const db = Number.isFinite(peak) ? peak + this.tilt[b]! : -160;
        this.bandValues[b] = db;
        if (db > loudest) loudest = db;
      }

      this.sampledLoudest = loudest;
      this.sampledAudio = loudest > -95;
      }
    }
    const haveData = this.sampledAudio;
    // Normalize and advance the envelopes on the display clock, not the FFT clock.
    if (haveData) this.reference = Math.max(this.sampledLoudest, this.reference - 5 * dt, -48);

    const attack = 1 - Math.exp(-dt * 30);
    const release = 1 - Math.exp(-dt * 7.5);
    const slowAttack = 1 - Math.exp(-dt * 9);
    const slowRelease = 1 - Math.exp(-dt * 2.6);

    let bass = 0;
    let mid = 0;
    let high = 0;
    let total = 0;
    let bassCount = 0;
    let midCount = 0;
    let highCount = 0;

    for (let b = 0; b < BANDS; b++) {
      let target = 0;
      if (haveData) {
        const norm = (this.bandValues[b]! - (this.reference - RANGE_DB)) / RANGE_DB;
        target = Math.pow(Math.min(1, Math.max(0, norm)), 1.55);
      }

      const current = f.bands[b]!;
      f.bands[b] = current + (target - current) * (target > current ? attack : release);
      const slowCurrent = f.slow[b]!;
      f.slow[b] = slowCurrent + (target - slowCurrent) * (target > slowCurrent ? slowAttack : slowRelease);

      const position = b / BANDS;
      if (position < 0.2) {
        bass += target;
        bassCount++;
      } else if (position < 0.62) {
        mid += target;
        midCount++;
      } else {
        high += target;
        highCount++;
      }
      total += target;
    }

    bass = bassCount ? bass / bassCount : 0;
    mid = midCount ? mid / midCount : 0;
    high = highCount ? high / highCount : 0;

    f.bass += (bass - f.bass) * (bass > f.bass ? attack : release);
    f.mid += (mid - f.mid) * release;
    f.high += (high - f.high) * release;
    f.energy += (total / BANDS - f.energy) * release;
    f.active = haveData && total / BANDS > 0.02;

    // Удар бочки: быстрый уровень баса резко обгоняет медленный
    this.bassFast += (bass - this.bassFast) * (1 - Math.exp(-dt * 40));
    this.bassSlow += (bass - this.bassSlow) * (1 - Math.exp(-dt * 3));
    const onset = this.bassFast - this.bassSlow;
    f.kick = 0;
    if (onset > 0.075 && this.bassFast > 0.3 && now - this.lastKickAt > 0.17) {
      f.kick = Math.min(1, 0.35 + onset * 3.2);
      this.lastKickAt = now;
    }
    f.punch = Math.max(f.kick, f.punch * Math.exp(-dt * 6.5));

    return f;
  }
}
