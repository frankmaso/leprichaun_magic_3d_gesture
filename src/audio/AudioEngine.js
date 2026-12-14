import { SFX, LOOPS } from './sfx.js';
import { HarmonicaMusic } from './HarmonicaMusic.js';

/**
 * Audio interamente sintetizzato con Web Audio (nessun file).
 * Bus: musica e effetti → compressore → uscita, con un riverbero "di bosco" condiviso.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.musicVolume = Number(localStorage.getItem('vol.music') ?? 0.7);
    this.sfxVolume = Number(localStorage.getItem('vol.sfx') ?? 0.85);
    this.listener = { pos: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 } };
  }

  /** Va chiamata dopo un gesto dell'utente (regola dei browser). */
  async unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC({ latencyHint: 'interactive' });
      const c = this.ctx;
      this.comp = c.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.comp.ratio.value = 4;
      this.comp.connect(c.destination);
      this.master = c.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.comp);
      this.music = c.createGain();
      this.music.gain.value = this.musicVolume;
      this.music.connect(this.master);
      this.sfx = c.createGain();
      this.sfx.gain.value = this.sfxVolume;
      this.sfx.connect(this.master);
      this.reverb = c.createConvolver();
      this.reverb.buffer = this._impulse(3.2, 2.6);
      this.reverbOut = c.createGain();
      this.reverbOut.gain.value = 0.55;
      this.reverb.connect(this.reverbOut);
      this.reverbOut.connect(this.master);
      this.noiseBuffer = this._noise(2);
      this.musicPlayer = new HarmonicaMusic(this);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  get ready() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  setVolumes(music, sfx) {
    this.musicVolume = music;
    this.sfxVolume = sfx;
    localStorage.setItem('vol.music', music);
    localStorage.setItem('vol.sfx', sfx);
    if (this.music) this.music.gain.value = music;
    if (this.sfx) this.sfx.gain.value = sfx;
  }

  _noise(seconds) {
    const c = this.ctx;
    const b = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  _impulse(seconds, decay) {
    const c = this.ctx;
    const len = c.sampleRate * seconds;
    const b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        // prime riflessioni rade + coda densa: un bosco, non una cattedrale
        const t = i / len;
        const early = i < c.sampleRate * 0.08 && Math.random() < 0.004 ? 1 : 0;
        d[i] = ((Math.random() * 2 - 1) * Math.pow(1 - t, decay) + early) * 0.5;
      }
    }
    return b;
  }

  /** Uscita per un suono posizionato: panning e distanza. */
  _output(pos, volume = 1, reverbSend = 0.3) {
    const c = this.ctx;
    const g = c.createGain();
    let vol = volume;
    let pan = 0;
    if (pos) {
      const l = this.listener;
      const dx = pos.x - l.pos.x;
      const dy = pos.y - l.pos.y;
      const dz = pos.z - l.pos.z;
      const d = Math.hypot(dx, dy, dz);
      vol *= 1 / (1 + Math.max(0, d - 3) * 0.08);
      pan = d > 0.01 ? (dx * l.right.x + dz * l.right.z) / d : 0;
    }
    g.gain.value = vol;
    let node = g;
    if (c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan * 0.8));
      g.connect(p);
      node = p;
    }
    node.connect(this.sfx);
    if (reverbSend > 0) {
      const s = c.createGain();
      s.gain.value = reverbSend;
      node.connect(s);
      s.connect(this.reverb);
    }
    return g;
  }

  play(name, opts = {}) {
    if (!this.ready || !name) return;
    const fn = SFX[name];
    if (!fn) return;
    try {
      fn(this, this._output(opts.pos, opts.volume ?? 1, opts.reverb ?? 0.35), opts);
    } catch (e) {
      console.warn('[audio]', name, e);
    }
  }

  /** Suono continuo: restituisce {stop(), setParam(v)}. */
  loop(name, opts = {}) {
    if (!this.ready || !LOOPS[name]) return null;
    const out = this._output(opts.pos, opts.volume ?? 1, 0.3);
    return LOOPS[name](this, out, opts);
  }

  setListener(pos, right) {
    this.listener.pos = pos;
    this.listener.right = right;
  }

  startMusic(def) {
    this.musicPlayer?.start(def);
  }

  stopMusic() {
    this.musicPlayer?.stop();
  }

  setCombat(v) {
    this.musicPlayer?.setCombat(v);
  }

  update(dt) {
    this.musicPlayer?.update(dt);
  }
}
