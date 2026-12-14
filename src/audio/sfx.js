/**
 * Effetti sonori sintetizzati, uno distinto per ogni incantesimo.
 * Ogni funzione riceve (engine, out, opts): costruisce i nodi e li collega a "out".
 */

function env(g, t, a, peak, d, sustain = 0) {
  g.gain.cancelScheduledValues(t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustain || 0.0001), t + a + d);
}

function osc(e, type, freq, t, dur, out, { gain = 0.3, attack = 0.01, detune = 0, glideTo = null, glideTime = dur } = {}) {
  const c = e.ctx;
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + glideTime);
  o.detune.value = detune;
  const g = c.createGain();
  env(g, t, attack, gain, dur);
  o.connect(g);
  g.connect(out);
  o.start(t);
  o.stop(t + attack + dur + 0.05);
  return o;
}

function noise(e, t, dur, out, { gain = 0.3, attack = 0.005, type = 'bandpass', freq = 1000, q = 1, freqTo = null } = {}) {
  const c = e.ctx;
  const s = c.createBufferSource();
  s.buffer = e.noiseBuffer;
  s.loop = true;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, t);
  if (freqTo) f.frequency.exponentialRampToValueAtTime(freqTo, t + dur);
  f.Q.value = q;
  const g = c.createGain();
  env(g, t, attack, gain, dur);
  s.connect(f);
  f.connect(g);
  g.connect(out);
  s.start(t, Math.random());
  s.stop(t + attack + dur + 0.05);
}

const now = (e) => e.ctx.currentTime + 0.005;

export const SFX = {
  /** Lamentatrice: grido che sale, voci sovrapposte. */
  wail(e, out) {
    const t = now(e);
    [392, 466.16, 587.33].forEach((f, i) => osc(e, 'sawtooth', f * 0.5, t + i * 0.08, 1.9, out, { gain: 0.05, attack: 0.9, glideTo: f * 1.5, glideTime: 1.9, detune: (i - 1) * 25 }));
    noise(e, t, 2.0, out, { gain: 0.12, attack: 1.2, freq: 900, freqTo: 3500, q: 4 });
  },
  scream(e, out) {
    const t = now(e);
    [880, 1046.5, 1318.5].forEach((f, i) => osc(e, 'sawtooth', f, t, 0.7, out, { gain: 0.06, glideTo: f * 0.6, detune: i * 18 }));
    noise(e, t, 0.8, out, { gain: 0.25, freq: 2500, freqTo: 700, q: 1.5 });
  },
  wispHum(e, out) {
    const t = now(e);
    osc(e, 'sine', 520, t, 0.6, out, { gain: 0.08, glideTo: 1400, attack: 0.2 });
    osc(e, 'triangle', 530, t, 0.6, out, { gain: 0.04, glideTo: 1420, attack: 0.2 });
  },
  wispPop(e, out) {
    const t = now(e);
    noise(e, t, 0.3, out, { gain: 0.25, freq: 3000, freqTo: 600, q: 2 });
    osc(e, 'sine', 1200, t, 0.25, out, { gain: 0.1, glideTo: 300 });
  },
  mudThrow(e, out) {
    const t = now(e);
    noise(e, t, 0.5, out, { gain: 0.3, type: 'lowpass', freq: 500, freqTo: 1500, q: 1 });
    osc(e, 'sine', 70, t, 0.4, out, { gain: 0.3, glideTo: 110 });
  },
  splat(e, out) {
    const t = now(e);
    noise(e, t, 0.45, out, { gain: 0.45, type: 'lowpass', freq: 1400, freqTo: 200, q: 1.2 });
    osc(e, 'sine', 90, t, 0.3, out, { gain: 0.35, glideTo: 40 });
  },
  slam(e, out) {
    const t = now(e);
    osc(e, 'sine', 55, t, 0.9, out, { gain: 0.7, glideTo: 28 });
    noise(e, t, 0.7, out, { gain: 0.45, type: 'lowpass', freq: 600, freqTo: 120, q: 0.7 });
  },
  barkCrack(e, out) {
    const t = now(e);
    for (let i = 0; i < 6; i++) noise(e, t + i * 0.035 + Math.random() * 0.02, 0.05, out, { gain: 0.35, freq: 1800 + Math.random() * 1500, q: 3 });
    osc(e, 'sine', 120, t, 0.3, out, { gain: 0.2, glideTo: 70 });
  },
  lash(e, out) {
    const t = now(e);
    noise(e, t, 0.25, out, { gain: 0.35, freq: 4000, freqTo: 800, q: 1 });
  },
  shield(e, out) {
    const t = now(e);
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => osc(e, 'sine', f, t + i * 0.04, 1.2, out, { gain: 0.08, attack: 0.05 }));
    noise(e, t, 0.6, out, { gain: 0.05, freq: 4000, freqTo: 8000, q: 2 });
  },
  shieldBlock(e, out) {
    const t = now(e);
    osc(e, 'triangle', 880, t, 0.6, out, { gain: 0.2 });
    osc(e, 'sine', 1320, t, 0.8, out, { gain: 0.12 });
    noise(e, t, 0.15, out, { gain: 0.2, freq: 3000, q: 1 });
  },
  bolt(e, out) {
    const t = now(e);
    osc(e, 'sawtooth', 180, t, 0.25, out, { gain: 0.1, glideTo: 900, glideTime: 0.2 });
  },
  boltFire(e, out) {
    const t = now(e);
    noise(e, t, 0.45, out, { gain: 0.4, freq: 600, freqTo: 3000, q: 0.8 });
    osc(e, 'square', 440, t, 0.3, out, { gain: 0.06, glideTo: 110 });
    osc(e, 'sine', 220, t, 0.4, out, { gain: 0.2, glideTo: 80 });
  },
  boltImpact(e, out) {
    const t = now(e);
    noise(e, t, 0.9, out, { gain: 0.6, type: 'lowpass', freq: 1800, freqTo: 120, q: 0.7 });
    osc(e, 'sine', 120, t, 0.8, out, { gain: 0.5, glideTo: 35 });
    noise(e, t + 0.05, 0.5, out, { gain: 0.08, freq: 5000, q: 3 });
  },
  gust(e, out) {
    const t = now(e);
    noise(e, t, 1.3, out, { gain: 0.45, attack: 0.15, freq: 300, freqTo: 2400, q: 1.5 });
    noise(e, t + 0.1, 1.1, out, { gain: 0.2, attack: 0.2, freq: 900, freqTo: 300, q: 4 });
  },
  telekinesis(e, out) {
    const t = now(e);
    [1174.66, 1567.98].forEach((f, i) => osc(e, 'sine', f, t + i * 0.06, 0.9, out, { gain: 0.09 }));
  },
  tkThrow(e, out) {
    const t = now(e);
    noise(e, t, 0.5, out, { gain: 0.35, freq: 400, freqTo: 1600, q: 1 });
    osc(e, 'sine', 700, t, 0.4, out, { gain: 0.06, glideTo: 300 });
  },
  nova(e, out) {
    const t = now(e);
    osc(e, 'sine', 90, t, 2.2, out, { gain: 0.7, glideTo: 28, attack: 0.02 });
    noise(e, t, 2.0, out, { gain: 0.6, type: 'lowpass', freq: 3000, freqTo: 100, q: 0.5 });
    [392, 493.88, 587.33, 783.99].forEach((f, i) => osc(e, 'triangle', f, t + 0.05 * i, 1.8, out, { gain: 0.07 }));
    for (let i = 0; i < 12; i++) noise(e, t + 0.1 + Math.random() * 0.8, 0.05, out, { gain: 0.15, freq: 3000 + Math.random() * 4000, q: 5 });
  },
  rune(e, out) {
    const t = now(e);
    [587.33, 880, 1174.66, 1396.91, 1760].forEach((f, i) => osc(e, 'sine', f, t + i * 0.09, 1.6, out, { gain: 0.1 }));
  },
  enemyAnnounce(e, out) {
    const t = now(e);
    const c = e.ctx;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(48, t);
    o.frequency.linearRampToValueAtTime(62, t + 1.4);
    const lfo = c.createOscillator();
    lfo.frequency.value = 7;
    const lg = c.createGain();
    lg.gain.value = 8;
    lfo.connect(lg);
    lg.connect(o.frequency);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 320;
    const g = c.createGain();
    env(g, t, 0.4, 0.28, 1.4);
    o.connect(f);
    f.connect(g);
    g.connect(out);
    o.start(t); lfo.start(t);
    o.stop(t + 2); lfo.stop(t + 2);
    for (let i = 0; i < 8; i++) noise(e, t + Math.random() * 1.4, 0.04, out, { gain: 0.08, freq: 2500, q: 6 });
  },
  enemyWindup(e, out) {
    const t = now(e);
    osc(e, 'sawtooth', 60, t, 0.8, out, { gain: 0.15, glideTo: 140, attack: 0.1 });
  },
  enemyHit(e, out) {
    const t = now(e);
    noise(e, t, 0.25, out, { gain: 0.3, freq: 1500, q: 1 });
    osc(e, 'sine', 90, t, 0.2, out, { gain: 0.25, glideTo: 50 });
  },
  enemyDie(e, out) {
    const t = now(e);
    noise(e, t, 1.4, out, { gain: 0.35, attack: 0.02, type: 'highpass', freq: 1200, freqTo: 6000, q: 0.5 });
    osc(e, 'sawtooth', 160, t, 1.0, out, { gain: 0.08, glideTo: 30 });
  },
  alfHurt(e, out) {
    const t = now(e);
    osc(e, 'sine', 140, t, 0.4, out, { gain: 0.5, glideTo: 60 });
    noise(e, t, 0.2, out, { gain: 0.25, type: 'lowpass', freq: 800, q: 0.7 });
  },
  rockImpact(e, out) {
    const t = now(e);
    osc(e, 'sine', 80, t, 0.25, out, { gain: 0.5, glideTo: 40 });
    noise(e, t, 0.2, out, { gain: 0.3, type: 'lowpass', freq: 900, q: 0.8 });
  },
  plateOn(e, out) {
    const t = now(e);
    noise(e, t, 0.5, out, { gain: 0.2, type: 'lowpass', freq: 400, q: 1 });
    [659.25, 987.77].forEach((f, i) => osc(e, 'sine', f, t + 0.15 + i * 0.12, 1.4, out, { gain: 0.12 }));
  },
  lanternLit(e, out) {
    const t = now(e);
    noise(e, t, 0.6, out, { gain: 0.3, freq: 300, freqTo: 1200, q: 0.8 });
    [440, 554.37, 659.25].forEach((f, i) => osc(e, 'sine', f, t + 0.1 + i * 0.1, 1.8, out, { gain: 0.1 }));
  },
  gateOpen(e, out) {
    const t = now(e);
    [146.83, 220, 293.66, 440, 587.33].forEach((f, i) => osc(e, 'triangle', f, t + i * 0.15, 3.5, out, { gain: 0.1, attack: 0.6 }));
    noise(e, t, 3, out, { gain: 0.1, attack: 1, freq: 6000, q: 2 });
  },
  waveStart(e, out) {
    const t = now(e);
    osc(e, 'sawtooth', 73.42, t, 2.2, out, { gain: 0.12, attack: 0.5 });
    osc(e, 'sawtooth', 110, t + 0.2, 2.0, out, { gain: 0.08, attack: 0.5 });
  },
  victory(e, out) {
    const t = now(e);
    [293.66, 369.99, 440, 587.33].forEach((f, i) => osc(e, 'triangle', f, t + i * 0.25, 3.5, out, { gain: 0.1, attack: 0.3 }));
  },
  ui(e, out) {
    osc(e, 'sine', 880, now(e), 0.08, out, { gain: 0.05 });
  },
  fizzle(e, out) {
    const t = now(e);
    noise(e, t, 0.25, out, { gain: 0.1, freq: 2000, freqTo: 500, q: 2 });
  },
};

function sustained(e, out, build) {
  const c = e.ctx;
  const g = c.createGain();
  g.gain.value = 0.0001;
  g.connect(out);
  const t = c.currentTime;
  g.gain.exponentialRampToValueAtTime(1, t + 0.15);
  const nodes = build(g);
  return {
    setParam(v) { nodes.param?.(v); },
    stop() {
      const t2 = c.currentTime;
      g.gain.cancelScheduledValues(t2);
      g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t2);
      g.gain.exponentialRampToValueAtTime(0.0001, t2 + 0.3);
      setTimeout(() => nodes.sources.forEach((s) => { try { s.stop(); } catch { /* già fermo */ } }), 400);
    },
  };
}

export const LOOPS = {
  shieldLoop(e, out) {
    return sustained(e, out, (g) => {
      const c = e.ctx;
      const sources = [];
      [261.63, 392, 523.25].forEach((f, i) => {
        const o = c.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        o.detune.value = (i - 1) * 6;
        const og = c.createGain();
        og.gain.value = 0.05;
        o.connect(og); og.connect(g);
        o.start(); sources.push(o);
      });
      const lfo = c.createOscillator();
      lfo.frequency.value = 3;
      const lg = c.createGain();
      lg.gain.value = 0.3;
      lfo.connect(lg); lg.connect(g.gain);
      lfo.start(); sources.push(lfo);
      return { sources };
    });
  },
  boltCharge(e, out) {
    return sustained(e, out, (g) => {
      const c = e.ctx;
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 110;
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 400;
      f.Q.value = 8;
      const og = c.createGain();
      og.gain.value = 0.08;
      o.connect(f); f.connect(og); og.connect(g);
      o.start();
      const s = c.createBufferSource();
      s.buffer = e.noiseBuffer; s.loop = true;
      const nf = c.createBiquadFilter();
      nf.type = 'bandpass'; nf.frequency.value = 2000; nf.Q.value = 3;
      const ng = c.createGain(); ng.gain.value = 0.04;
      s.connect(nf); nf.connect(ng); ng.connect(g);
      s.start();
      return {
        sources: [o, s],
        param(v) {
          const t = c.currentTime;
          o.frequency.setTargetAtTime(110 + v * 330, t, 0.05);
          f.frequency.setTargetAtTime(400 + v * 2600, t, 0.05);
          ng.gain.setTargetAtTime(0.04 + v * 0.1, t, 0.05);
        },
      };
    });
  },
  tkLoop(e, out) {
    return sustained(e, out, (g) => {
      const c = e.ctx;
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = 330;
      const lfo = c.createOscillator();
      lfo.frequency.value = 5;
      const lg = c.createGain();
      lg.gain.value = 12;
      lfo.connect(lg); lg.connect(o.frequency);
      const og = c.createGain(); og.gain.value = 0.05;
      o.connect(og); og.connect(g);
      o.start(); lfo.start();
      return { sources: [o, lfo] };
    });
  },
};
