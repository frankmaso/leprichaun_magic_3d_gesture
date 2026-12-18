import { EventBus } from '../core/EventBus.js';
import { OneEuroArrayFilter } from './OneEuroFilter.js';
import { computeFeatures } from './handFeatures.js';
import { classifyPose, DEFAULT_CALIBRATION } from './PoseClassifier.js';

/**
 * GESTURE ENGINE
 * Riceve i risultati grezzi di MediaPipe (o di qualunque sorgente con lo stesso formato),
 * li filtra e li trasforma in eventi puliti. Non sa nulla del gioco.
 *
 * Eventi emessi (payload tra graffe):
 *  hand:found {hand} · hand:lost {hand}
 *  pose:start {hand,pose,x,y} · pose:end {hand,pose}   (posa tenuta e confermata)
 *  push {hand,strength,x,y}                             (pugno spinto verso la fotocamera)
 *  swipe {hand,dir,speed,x,y}                           (palmo che scorre di lato)
 *  pinch:start / pinch:move {hand,x,y} · pinch:end {hand,x,y,vx,vy}
 *      (presa: indice puntato o pizzico; resta attiva qualunque posa legga la camera
 *       finché la mano non si apre davvero)
 *  spread {strength,x,y}                                (due mani che si allargano)
 *  burst {hand,x,y}                                     (pugno che si apre di scatto: esplosione a una mano)
 *  sequence:progress {id,step,total} · sequence {id}    (rune: pose in fila)
 *
 * Stato leggibile ogni fotogramma (per l'interfaccia): engine.hands, engine.spreadReady, engine.stats.
 */

const LANDMARKS = 21;

export const DEFAULT_GESTURE_CONFIG = {
  holdTime: { palm: 0.4, fist: 0.3, pinch: 0.3, two: 0.35, point: 0.35 },
  graceTime: 0.15,
  lostTime: 0.3,
  stillSpeed: 0.9,
  filter: { minCutoff: 1.2, beta: 8.0, dCutoff: 1.0 },
  push: { window: 0.4, growth: 0.16, maxChargeTime: 1.4, pullFull: 0.2, cooldown: 0.5 },
  swipe: { window: 0.35, minDistance: 0.22, cooldown: 0.7 },
  pinch: { throwWindow: 0.15 },
  grab: { poses: ['point', 'pinch'], openRelease: 0.7, releaseTime: 0.12 },
  spread: { window: 0.9, startMax: 0.5, minDelta: 0.25, readyTime: 0.25, cooldown: 1.5, openMin: 0.35 },
  burst: { minFist: 0.3, window: 0.4, openMin: 0.75, cooldown: 1.5 },
  sequences: [],
  sequenceWindow: 3.0,
};

function makeHand(id) {
  return {
    id,
    present: false,
    seqBuffer: [], seqProgress: new Map(),
    lastSeen: -1,
    handedness: '',
    score: 0,
    img: new Float32Array(LANDMARKS * 3),
    world: new Float32Array(LANDMARKS * 3),
    imgFilter: null,
    worldFilter: null,
    features: null,
    rawPose: 'none',
    candidate: 'none',
    candidateSince: 0,
    pose: 'none',            // posa confermata
    poseSince: 0,
    mismatchSince: -1,
    holdProgress: 0,          // 0..1 mentre la posa candidata viene confermata
    history: [],              // {t,x,y,size,px,py,open}
    fist: { active: false, s0: 0, start: 0, minSize: 1, charge: 0, cooldownUntil: 0, otherSince: -1 },
    swipeCooldownUntil: 0,
    burst: { fistSince: -1, lastFist: -1, cooldownUntil: 0, lastPush: -1 },
    blockPose: null,          // posa da ignorare finché la mano non cambia (dopo un'esplosione)
    pinching: false,
  };
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export class GestureEngine extends EventBus {
  /**
   * @param {Partial<typeof DEFAULT_GESTURE_CONFIG>} [config]
   * @param {Partial<typeof DEFAULT_CALIBRATION>} [calibration]
   */
  constructor(config = {}, calibration = {}) {
    super();
    this.config = { ...DEFAULT_GESTURE_CONFIG, ...config };
    this.config.holdTime = { ...DEFAULT_GESTURE_CONFIG.holdTime, ...(config.holdTime || {}) };
    for (const k of ['filter', 'push', 'swipe', 'pinch', 'grab', 'spread', 'burst']) {
      this.config[k] = { ...DEFAULT_GESTURE_CONFIG[k], ...(config[k] || {}) };
    }
    this.calibration = { ...DEFAULT_CALIBRATION, ...calibration };
    /** @type {ReturnType<typeof makeHand>[]} */
    this.hands = [makeHand(0), makeHand(1)];
    this.spreadReady = 0;
    this.spreadHistory = [];
    this.spreadCooldownUntil = 0;
    this.autoSamples = { palm: [], fist: [] };
    this.enabled = true;
    this.stats = { detectFps: 0, inferenceMs: 0, handsVisible: 0, quality: 0, lastT: 0 };
    this._frames = [];
  }

  setCalibration(c) {
    this.calibration = { ...DEFAULT_CALIBRATION, ...c };
  }

  setFilterParams(p) {
    Object.assign(this.config.filter, p);
    for (const h of this.hands) {
      h.imgFilter?.setParams(this.config.filter);
      h.worldFilter?.setParams(this.config.filter);
    }
  }

  /**
   * Elabora un risultato di HandLandmarker.
   * @param {{landmarks:{x:number,y:number,z:number}[][], worldLandmarks:{x:number,y:number,z:number}[][], handedness?:{categoryName:string,score:number}[][]}} result
   * @param {number} tMs timestamp in millisecondi (performance.now)
   * @param {number} aspect larghezza/altezza del video
   * @param {number} [inferenceMs]
   */
  process(result, tMs, aspect = 4 / 3, inferenceMs = 0) {
    const t = tMs / 1000;
    this.aspect = aspect;
    this._updateStats(t, result, inferenceMs);
    if (!this.enabled) return;

    const detections = (result.landmarks || []).map((lm, i) => {
      const w = result.worldLandmarks?.[i] || lm;
      const flatImg = new Float32Array(LANDMARKS * 3);
      const flatWorld = new Float32Array(LANDMARKS * 3);
      for (let j = 0; j < LANDMARKS; j++) {
        // Specchiamo la X: il giocatore vede sé stesso come in uno specchio.
        flatImg[j * 3] = 1 - lm[j].x;
        flatImg[j * 3 + 1] = lm[j].y;
        flatImg[j * 3 + 2] = lm[j].z;
        flatWorld[j * 3] = -w[j].x;
        flatWorld[j * 3 + 1] = w[j].y;
        flatWorld[j * 3 + 2] = w[j].z;
      }
      const cx = (flatImg[0] + flatImg[27]) / 2;
      const cy = (flatImg[1] + flatImg[28]) / 2;
      const cat = result.handedness?.[i]?.[0];
      return { flatImg, flatWorld, cx, cy, label: cat?.categoryName || '', score: cat?.score ?? 1 };
    });

    this.expire(t);
    // Confronta entrambe le assegnazioni: l'ordine del rilevatore puo cambiare.
    const cost = (h, d) => {
      if (!d) return 0;
      if (!h.present) return 2;
      const penalty = h.score > .8 && d.score > .8 && h.handedness !== d.label ? .24 : 0;
      return Math.hypot((h.features.center.x - d.cx) * aspect, h.features.center.y - d.cy) + penalty;
    };
    const [a, b] = this.hands;
    const [x, y] = detections;
    const assigned = cost(a, x) + cost(b, y) <= cost(a, y) + cost(b, x) ? [x, y] : [y, x];

    for (const h of this.hands) {
      const det = assigned[h.id];
      if (det) this._updateHand(h, det, t, aspect);
      else if (h.present) h.missing = true;
    }
    this._updateSpread(t, aspect);
    for (const h of this.hands) {
      if (h.present && !h.missing && !this.spreadReady && t >= this.spreadCooldownUntil) this._updateSwipe(h, t, aspect);
    }
  }

  _updateStats(t, result, inferenceMs) {
    this._frames.push(t);
    while (this._frames.length && t - this._frames[0] > 1) this._frames.shift();
    const s = this.stats;
    s.detectFps = this._frames.length;
    s.inferenceMs = s.inferenceMs * 0.9 + inferenceMs * 0.1;
    s.handsVisible = result.landmarks?.length || 0;
    const scores = (result.handedness || []).map((h) => h[0]?.score ?? 0);
    const q = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    s.quality = s.quality * 0.85 + q * 0.15;
    s.lastT = t;
  }

  _updateHand(h, det, t, aspect) {
    const cfg = this.config;
    if (!h.present) {
      h.imgFilter = h.imgFilter || new OneEuroArrayFilter(LANDMARKS * 3, cfg.filter);
      h.worldFilter = h.worldFilter || new OneEuroArrayFilter(LANDMARKS * 3, cfg.filter);
      h.imgFilter.reset();
      h.worldFilter.reset();
      h.history.length = 0;
      h.present = true;
      this.emit('hand:found', { hand: h.id });
    }
    if (h.missing) {
      // Una pausa nel tracciamento non costituisce un lancio.
      h.history.length = 0;
      h.grabOpenSince = -1;
      h.burst.fistSince = -1;
      if (h.candidate !== h.pose || t - h.lastSeen > .15) h.candidateSince = t;
      h.imgFilter.reset();
      h.worldFilter.reset();
    }
    h.missing = false;
    h.lastSeen = t;
    h.handedness = det.label;
    h.score = det.score;
    h.imgFilter.filter(det.flatImg, t, h.img);
    h.worldFilter.filter(det.flatWorld, t, h.world);

    const f = computeFeatures(h.img, h.world, aspect);
    h.features = f;
    const { pose: raw, ext } = classifyPose(f, this.calibration, h.rawPose);
    h.rawPose = raw;
    const openness = (ext.index + ext.middle + ext.ring + ext.pinky) / 4;

    h.history.push({ t, x: f.center.x, y: f.center.y, size: f.palmSize, px: f.pinchPoint.x, py: f.pinchPoint.y, open: openness, raw });
    while (h.history.length && t - h.history[0].t > 0.8) h.history.shift();

    const speed = this._speed(h, 0.15, aspect);

    if (raw === h.pose && (raw === 'palm' || raw === 'fist') && speed < .35 && !h.pinching) {
      this._adapt(raw, f);
    }
    this._updateBurst(h, raw, openness, t);

    // --- Conferma delle pose tenute ---
    // il blocco del palmo finisce solo quando la mano si richiude davvero
    // (non per un fotogramma incerto durante l'apertura)
    if (h.blockPose === 'palm' && openness < 0.45) h.blockPose = null;
    else if (h.blockPose && h.blockPose !== 'palm' && raw !== h.blockPose && raw !== 'none') h.blockPose = null;
    if (raw !== h.candidate) {
      h.candidate = raw;
      h.sightSent = false;
      h.candidateSince = t;
    }
    // Il palmo si conferma solo se la mano è quasi ferma (altrimenti è uno scorrimento).
    if (h.candidate === 'palm' && speed > cfg.stillSpeed) h.candidateSince = t;

    const holdT = cfg.holdTime[h.candidate] ?? 0.35;
    if (h.candidate !== h.pose) {
      h.holdProgress = h.candidate === 'none' ? 0 : Math.min(1, (t - h.candidateSince) / holdT);
      if (h.pose !== 'none') {
        if (h.mismatchSince < 0) h.mismatchSince = t;
        if (t - h.mismatchSince > cfg.graceTime) this._endPose(h, t);
      }
      // mentre si tiene una roccia, la mano aperta serve solo a lasciarla (niente scudo)
      if (h.candidate === h.blockPose || (h.pinching && h.candidate === 'palm')) h.holdProgress = 0;
      else if (h.candidate !== 'none' && h.holdProgress >= 1) this._startPose(h, h.candidate, t);
    } else {
      h.mismatchSince = -1;
      h.holdProgress = h.pose === 'none' ? 0 : 1;
    }

    if (!h.pinching && h.pose === 'two' && h.candidate === 'two' && !h.sightSent && t - h.candidateSince >= 1.5) {
      this.emit('sight', { hand: h.id });
      h.sightSent = true;
    }
    this._updatePush(h, t);
    if (h.pinching) this._updateGrab(h, openness, t);
  }

  // Adatta dolcemente le soglie in memoria. La calibrazione manuale resta prioritaria.
  _adapt(pose, f) {
    if (this.calibration.quality === 3 || f.palmSize < .035 || f.palmSize > .25) return;
    const samples = this.autoSamples[pose];
    samples.push((f.curl.index + f.curl.middle + f.curl.ring + f.curl.pinky) / 4);
    if (samples.length > 30) samples.shift();
    const { palm, fist } = this.autoSamples;
    if (palm.length < 10 || fist.length < 10) return;
    const open = median(palm), closed = median(fist);
    if (open - closed < .5) return;
    this.calibration.openRatio = Math.min(2.3, Math.max(1.8, open));
    this.calibration.curlRatio = Math.min(1.3, Math.max(.9, closed));
    this.stats.adapted = true;
  }

  _speed(h, window, aspect) {
    const hist = h.history;
    if (hist.length < 2) return 0;
    const last = hist[hist.length - 1];
    let first = hist[0];
    for (const s of hist) { if (last.t - s.t <= window) { first = s; break; } }
    const dt = last.t - first.t;
    if (dt <= 0) return 0;
    return Math.hypot((last.x - first.x) * aspect, last.y - first.y) / dt;
  }

  _startPose(h, pose, t) {
    h.pose = pose;
    h.poseSince = t;
    h.mismatchSince = -1;
    const f = h.features;
    this.emit('pose:start', { hand: h.id, pose, x: f.center.x, y: f.center.y });
    if (!h.pinching && this.config.grab.poses.includes(pose)) {
      h.pinching = true;
      h.grabMode = pose;
      h.grabOpenSince = -1;
      const p = this._grabPoint(h);
      this.emit('pinch:start', { hand: h.id, x: p.x, y: p.y });
    }
    if (pose === 'fist' && !h.pinching) {
      const fs = h.fist;
      if (t >= fs.cooldownUntil) {
        fs.active = true;
        fs.s0 = f.palmSize;
        fs.minSize = f.palmSize;
        fs.start = t;
        fs.charge = 0;
      }
    }
    if (this._pushSequence(h, pose, t)) h.sightSent = true;
  }

  _endPose(h, t) {
    const pose = h.pose;
    if (pose === 'none') return;
    h.pose = 'none';
    h.mismatchSince = -1;
    this.emit('pose:end', { hand: h.id, pose });
  }

  /** Punto della presa: punta dell'indice, o il punto tra pollice e indice nel pizzico. */
  _grabPoint(h) {
    const f = h.features;
    return h.grabMode === 'pinch' ? f.pinchPoint : f.indexTip;
  }

  /** Presa in corso: segue la mano; finisce solo quando la mano si apre davvero. */
  _updateGrab(h, openness, t) {
    const cfg = this.config.grab;
    if (openness >= cfg.openRelease) {
      if (h.grabOpenSince < 0) h.grabOpenSince = t;
      if (t - h.grabOpenSince >= cfg.releaseTime) {
        this._endGrab(h, t);
        h.blockPose = 'palm'; // la mano aperta per lasciare non alza lo scudo
        return;
      }
    } else {
      h.grabOpenSince = -1;
    }
    const p = this._grabPoint(h);
    this.emit('pinch:move', { hand: h.id, x: p.x, y: p.y });
  }

  _endGrab(h, t) {
    if (!h.pinching) return;
    h.pinching = false;
    const v = this._pinchVelocity(h, t);
    const p = this._grabPoint(h);
    this.emit('pinch:end', { hand: h.id, x: p.x, y: p.y, vx: v.vx, vy: v.vy });
  }

  _pinchVelocity(h, t) {
    const win = this.config.pinch.throwWindow;
    const hist = h.history.filter((s) => t - s.t <= win + 0.05);
    if (hist.length < 2) return { vx: 0, vy: 0 };
    // Velocità del PALMO, non del punto di pizzico: aprendo le dita il punto tra
    // pollice e indice salta, il centro della mano no.
    const a = hist[0];
    const b = hist[hist.length - 1];
    const dt = Math.max(1e-3, b.t - a.t);
    return { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt };
  }

  _updatePush(h, t) {
    const fs = h.fist;
    const cfg = this.config.push;
    if (!fs.active) { fs.charge = 0; return; }
    const f = h.features;
    // Il pugno può "aprirsi" proprio mentre spinge: teniamo valido il tracciamento
    // finché la posa grezza è pugno o indefinita, o finché siamo nella finestra di grazia.
    const stillFist = h.pose === 'fist' || h.rawPose === 'fist' || h.rawPose === 'none';
    if (stillFist) fs.otherSince = -1;
    else if (fs.otherSince < 0) fs.otherSince = t;
    if (!stillFist && t - fs.otherSince > 0.25) {
      fs.active = false;
      fs.charge = 0;
      return;
    }
    if (f.palmSize < fs.minSize) fs.minSize = f.palmSize;
    const pulled = Math.max(0, 1 - fs.minSize / Math.max(1e-4, fs.s0));
    const timeCharge = Math.min(1, (t - fs.start) / cfg.maxChargeTime);
    const pullCharge = Math.min(1, pulled / cfg.pullFull);
    fs.charge = Math.min(1, 0.55 * timeCharge + 0.45 * pullCharge);

    // Crescita della dimensione apparente nella finestra recente = spinta verso la fotocamera.
    let minRecent = Infinity;
    for (const s of h.history) if (t - s.t <= cfg.window) minRecent = Math.min(minRecent, s.size);
    const growth = f.palmSize / Math.max(1e-4, minRecent) - 1;
    if (growth > cfg.growth) {
      const strength = Math.min(1, 0.25 + 0.75 * fs.charge);
      this.emit('push', { hand: h.id, strength, x: f.center.x, y: f.center.y });
      fs.active = false;
      fs.charge = 0;
      fs.cooldownUntil = t + cfg.cooldown;
      h.burst.lastPush = t;
      // dopo il colpo la mano deve ritornare in posa per ricaricare
      h.history.length = 0;
    }
  }

  /**
   * Esplosione a una mano: pugno tenuto un attimo, poi la mano si apre di scatto.
   * Dopo il gesto il palmo aperto non attiva lo scudo finché la mano non cambia posa.
   */
  _updateBurst(h, raw, openness, t) {
    const cfg = this.config.burst;
    const b = h.burst;
    if (h.pinching) { b.fistSince = -1; return; } // mentre si tiene una roccia niente esplosioni
    if (raw === 'fist') {
      if (b.fistSince < 0) b.fistSince = t;
      b.lastFist = t;
      return;
    }
    const held = b.fistSince >= 0 && b.lastFist - b.fistSince >= cfg.minFist;
    const recent = t - b.lastFist <= cfg.window;
    if (held && recent && openness >= cfg.openMin && t >= b.cooldownUntil && t - b.lastPush > 0.5) {
      const f = h.features;
      // il pugno non deve più caricare il colpo
      h.fist.active = false;
      h.fist.charge = 0;
      b.cooldownUntil = t + cfg.cooldown;
      b.fistSince = -1;
      h.blockPose = 'palm';
      if (h.pose === 'fist') this._endPose(h, t);
      this.emit('burst', { hand: h.id, x: f.center.x, y: f.center.y });
      return;
    }
    if (!recent && raw !== 'none') b.fistSince = -1;
  }

  _updateSwipe(h, t, aspect) {
    const cfg = this.config.swipe;
    if (h.blockPose === 'palm' || t < h.swipeCooldownUntil || h.pinching || h.fist.active) return;
    const hist = h.history;
    if (hist.length < 3) return;
    const last = hist[hist.length - 1];
    let first = null;
    let openSum = 0;
    let n = 0;
    for (const s of hist) {
      if (last.t - s.t <= cfg.window) {
        if (!first) first = s;
        openSum += s.open;
        n++;
      }
    }
    if (!first || n < 3) return;
    const dx = (last.x - first.x) * aspect;
    const dy = last.y - first.y;
    if (Math.abs(dx) > cfg.minDistance && Math.abs(dy) < Math.abs(dx) * 0.75 && openSum / n > 0.55) {
      const speed = Math.abs(dx) / Math.max(1e-3, last.t - first.t);
      this.emit('swipe', { hand: h.id, dir: Math.sign(dx), speed, x: last.x, y: last.y });
      h.swipeCooldownUntil = t + cfg.cooldown;
      h.candidateSince = t; // annulla la conferma del palmo in corso
    }
  }

  _updateSpread(t, aspect) {
    const cfg = this.config.spread;
    const [a, b] = this.hands;
    const both = !a.missing && !b.missing && a.present && b.present && a.features && b.features;
    const open = (h) => {
      const last = h.history[h.history.length - 1];
      return last && last.open > (cfg.openMin ?? 0.5);
    };
    if (!both || !open(a) || !open(b)) {
      this.spreadHistory.length = 0;
      this.spreadReady = Math.max(0, this.spreadReady - 0.1);
      return;
    }
    const ca = a.features.center;
    const cb = b.features.center;
    const dist = Math.hypot((ca.x - cb.x) * aspect, ca.y - cb.y);
    this.spreadHistory.push({ t, dist });
    while (this.spreadHistory.length && t - this.spreadHistory[0].t > cfg.window) this.spreadHistory.shift();

    // "Pronto": mani vicine e aperte per un attimo → anello che si riempie.
    const closeSamples = this.spreadHistory.filter((s) => s.dist < cfg.startMax);
    const closeSpan = closeSamples.length ? closeSamples[closeSamples.length - 1].t - closeSamples[0].t : 0;
    this.spreadReady = Math.min(1, closeSpan / cfg.readyTime);

    if (t < this.spreadCooldownUntil) return;
    let minD = Infinity;
    for (const s of this.spreadHistory) minD = Math.min(minD, s.dist);
    if (minD < cfg.startMax && dist - minD > cfg.minDelta) {
      const strength = Math.min(1, (dist - minD) / (cfg.minDelta * 2));
      this.emit('spread', { strength, x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 });
      this.spreadCooldownUntil = t + cfg.cooldown;
      this.spreadHistory.length = 0;
      this.spreadReady = 0;
    }
  }

  _pushSequence(h, pose, t) {
    const seqs = this.config.sequences || [];
    if (!seqs.length) return;
    const buf = h.seqBuffer;
    if (buf.length && buf[buf.length - 1].pose === pose && t - buf[buf.length - 1].t < 0.6) return;
    buf.push({ pose, t });
    while (buf.length && t - buf[0].t > this.config.sequenceWindow) buf.shift();
    for (const seq of seqs) {
      const poses = seq.poses;
      // Quanti passi della sequenza combaciano con la coda del buffer?
      let best = 0;
      for (let k = Math.min(poses.length, buf.length); k > 0; k--) {
        let ok = true;
        for (let i = 0; i < k; i++) {
          if (buf[buf.length - k + i].pose !== poses[i]) { ok = false; break; }
        }
        if (ok) { best = k; break; }
      }
      if (best !== (h.seqProgress.get(seq.id) || 0)) {
        h.seqProgress.set(seq.id, best);
        this.emit('sequence:progress', { id: seq.id, step: best, total: poses.length });
      }
      if (best === poses.length) {
        this.emit('sequence', { id: seq.id, hand: h.id });
        h.seqProgress.set(seq.id, 0);
        buf.length = 0;
        return true;
      }
    }
  }

  endChoice() {
    for (const h of this.hands) {
      if (h.pinching) {
        this.emit('pinch:cancel', { hand: h.id });
        h.pinching = false;
      }
      h.history.length = 0;
      h.seqBuffer.length = 0;
      h.seqProgress.clear();
      h.fist.active = false;
      h.burst.fistSince = -1;
    }
  }

  expire(t) {
    if (t - this.stats.lastT > this.config.lostTime) {
      this.stats.handsVisible = this.stats.detectFps = 0;
    }
    for (const h of this.hands) {
      if (h.present && t - h.lastSeen > this.config.lostTime) this._loseHand(h, t);
    }
  }

  _loseHand(h, t) {
    if (h.pinching) this.emit('pinch:cancel', { hand: h.id });
    h.pinching = false;
    h.blockPose = null;
    h.burst.fistSince = -1;
    h.seqBuffer.length = 0;
    h.seqProgress.clear();
    h.sightSent = false;
    this.spreadHistory.length = 0;
    this.spreadReady = 0;
    this._endPose(h, t);
    h.present = false;
    h.candidate = 'none';
    h.rawPose = 'none';
    h.holdProgress = 0;
    h.fist.active = false;
    h.fist.charge = 0;
    h.history.length = 0;
    this.emit('hand:lost', { hand: h.id });
  }

  /** Statistiche utili per la calibrazione: rapporti medi delle dita. */
  static summarizeSamples(samples) {
    return {
      ext: median(samples.map((s) => (s.curl.index + s.curl.middle + s.curl.ring + s.curl.pinky) / 4)),
      pinch: median(samples.map((s) => s.pinch)),
      size: median(samples.map((s) => s.palmSize)),
    };
  }
}
