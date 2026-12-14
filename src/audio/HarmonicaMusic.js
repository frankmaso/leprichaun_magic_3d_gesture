import { mulberry32 } from '../core/math.js';

/**
 * Tema d'armonica malinconico generato in tempo reale.
 * - Ancia: dente di sega + quadra leggermente stonate, filtri "formante", fiato.
 * - Attacchi "piegati" dal basso (bend) e vibrato che cresce sulle note lunghe.
 * - Bordone basso e progressione modale lenta (es. Re dorico: i – VII – IV – i).
 * - Strato di combattimento: battito sordo e bordone più teso.
 */
const NOTE = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const MODES = {
  dorian: [0, 2, 3, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
};
// gradi della scala (0-based) degli accordi della progressione
const PROGRESSION = [[0, 2, 4], [6, 1, 3], [3, 5, 0], [0, 2, 4]];

const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class HarmonicaMusic {
  constructor(engine) {
    this.e = engine;
    this.playing = false;
    this.combat = 0;
    this.combatTarget = 0;
    this.rand = mulberry32(7);
  }

  start(def = {}) {
    if (!this.e.ready) return;
    this.stop();
    this.def = { tempo: 60, root: 'D', mode: 'dorian', ...def };
    this.beat = 60 / this.def.tempo;
    this.rootMidi = 62 + (NOTE[this.def.root] ?? 2) - 2; // Re4
    this.scale = MODES[this.def.mode] || MODES.dorian;
    this.playing = true;
    this.nextTime = this.e.ctx.currentTime + 0.5;
    this.bar = 0;
    this.lastDegree = 4;
    this._droneStart();
  }

  stop() {
    this.playing = false;
    this._droneStop();
  }

  setCombat(v) {
    this.combatTarget = v ? 1 : 0;
  }

  degreeToMidi(deg, octave = 0) {
    const n = this.scale.length;
    const o = Math.floor(deg / n);
    const d = ((deg % n) + n) % n;
    return this.rootMidi + this.scale[d] + 12 * (o + octave);
  }

  _droneStart() {
    const c = this.e.ctx;
    this.drone = c.createGain();
    this.drone.gain.value = 0;
    this.drone.gain.setTargetAtTime(0.06, c.currentTime, 2);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 500;
    this.droneFilter = f;
    f.connect(this.drone);
    this.drone.connect(this.e.music);
    const send = c.createGain();
    send.gain.value = 0.5;
    this.drone.connect(send);
    send.connect(this.e.reverb);
    this.droneOscs = [0, 7, 12].map((semi, i) => {
      const o = c.createOscillator();
      o.type = i === 2 ? 'sine' : 'sawtooth';
      o.frequency.value = midiToHz(this.rootMidi - 24 + semi);
      o.detune.value = (i - 1) * 4;
      const g = c.createGain();
      g.gain.value = i === 2 ? 0.6 : 0.35;
      o.connect(g);
      g.connect(f);
      o.start();
      return o;
    });
  }

  _droneStop() {
    if (!this.drone) return;
    const c = this.e.ctx;
    this.drone.gain.setTargetAtTime(0, c.currentTime, 0.6);
    const oscs = this.droneOscs;
    setTimeout(() => oscs.forEach((o) => o.stop()), 3000);
    this.drone = null;
  }

  /** Una nota d'armonica. */
  _reed(midi, t, dur, vel = 1) {
    const e = this.e;
    const c = e.ctx;
    const hz = midiToHz(midi);
    const out = c.createGain();
    out.gain.value = 0;
    // attacco con fiato, sostegno, rilascio morbido
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.11 * vel, t + 0.09);
    out.gain.setTargetAtTime(0.085 * vel, t + 0.09, 0.3);
    out.gain.setTargetAtTime(0, t + dur, 0.12);
    const f1 = c.createBiquadFilter();
    f1.type = 'lowpass';
    f1.frequency.value = 2400;
    f1.Q.value = 0.8;
    const p1 = c.createBiquadFilter();
    p1.type = 'peaking';
    p1.frequency.value = 1000;
    p1.gain.value = 7;
    p1.Q.value = 1.4;
    const p2 = c.createBiquadFilter();
    p2.type = 'peaking';
    p2.frequency.value = 2600;
    p2.gain.value = 4;
    p2.Q.value = 2;
    f1.connect(p1); p1.connect(p2); p2.connect(out);
    out.connect(e.music);
    const send = c.createGain();
    send.gain.value = 0.55;
    out.connect(send);
    send.connect(e.reverb);

    const oscs = [['sawtooth', 0, 0.55], ['square', 7, 0.25], ['sawtooth', -5, 0.3]].map(([type, det, g]) => {
      const o = c.createOscillator();
      o.type = type;
      // bend: parte un semitono sotto e sale
      const bend = this.rand() < 0.45 ? Math.pow(2, -1 / 12) : 1;
      o.frequency.setValueAtTime(hz * bend, t);
      o.frequency.exponentialRampToValueAtTime(hz, t + 0.14);
      o.detune.value = det;
      const og = c.createGain();
      og.gain.value = g;
      o.connect(og);
      og.connect(f1);
      return o;
    });
    // vibrato che cresce sulle note lunghe
    const lfo = c.createOscillator();
    lfo.frequency.value = 5.2;
    const lg = c.createGain();
    lg.gain.setValueAtTime(0, t);
    lg.gain.linearRampToValueAtTime(dur > 1 ? hz * 0.012 : hz * 0.004, t + Math.min(dur, 1.2));
    lfo.connect(lg);
    oscs.forEach((o) => lg.connect(o.frequency));
    // fiato
    const n = c.createBufferSource();
    n.buffer = e.noiseBuffer;
    n.loop = true;
    const nf = c.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = hz * 2;
    nf.Q.value = 1.2;
    const ng = c.createGain();
    ng.gain.value = 0.05 * vel;
    n.connect(nf); nf.connect(ng); ng.connect(out);
    const end = t + dur + 0.8;
    [...oscs, lfo, n].forEach((s) => { s.start(t); s.stop(end); });
  }

  _thump(t, gain = 0.3) {
    const c = this.e.ctx;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.25);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g);
    g.connect(this.e.music);
    o.start(t);
    o.stop(t + 0.5);
  }

  /** Programma una frase (4 battute in 4/4) a partire da t. */
  _phrase(t) {
    const b = this.beat;
    const r = this.rand;
    let time = t;
    const end = t + 16 * b;
    const chord = PROGRESSION[this.bar % PROGRESSION.length];
    let deg = this.lastDegree;
    const rhythms = [[2, 1, 1], [1.5, 0.5, 2], [1, 1, 2], [3, 1], [1, 0.5, 0.5, 2], [4]];
    while (time < end - 2 * b) {
      const rh = rhythms[Math.floor(r() * rhythms.length)];
      for (const len of rh) {
        if (time >= end - 2 * b) break;
        // passo melodico piccolo, preferendo le note dell'accordo
        const step = [-2, -1, -1, 0, 1, 1, 2][Math.floor(r() * 7)];
        deg = Math.max(-1, Math.min(9, deg + step));
        const n = this.scale.length;
        if (len >= 2 && !chord.includes(((deg % n) + n) % n)) deg += r() < 0.5 ? 1 : -1;
        if (r() < 0.12) { time += len * b; continue; } // respiro
        this._reed(this.degreeToMidi(deg), time, len * b * 0.95, 0.75 + r() * 0.3);
        time += len * b;
      }
    }
    // nota lunga finale sulla tonica o quinta, che si spegne
    const final = r() < 0.6 ? 0 : 4;
    this._reed(this.degreeToMidi(final), end - 2 * b, 2.6 * b, 0.8);
    this.lastDegree = final;
    this.bar++;
    return end;
  }

  update() {
    if (!this.playing || !this.e.ready) return;
    const c = this.e.ctx;
    this.combat += (this.combatTarget - this.combat) * 0.02;
    if (this.droneFilter) this.droneFilter.frequency.value = 500 + this.combat * 900;
    if (c.currentTime > this.nextTime - 1.0) {
      const t = this.nextTime;
      const end = this._phrase(t);
      // pausa tra le frasi (più breve in combattimento)
      const rest = (this.combatTarget ? 1 : 3 + this.rand() * 4) * this.beat;
      if (this.combatTarget) {
        for (let k = 0; t + k * this.beat < end + rest; k++) {
          this._thump(t + k * this.beat, k % 2 === 0 ? 0.35 : 0.18);
        }
      }
      this.nextTime = end + rest;
    }
  }
}
