import { DEFAULT_CALIBRATION } from './PoseClassifier.js';

/**
 * Calibrazione di ~20 s: il giocatore mostra palmo, pugno e pizzico.
 * Raccoglie le caratteristiche grezze della mano e ricava soglie personali.
 *
 * Uso: const cal = new Calibration(engine); cal.start(); ogni fotogramma cal.update(dt);
 * leggi cal.step / cal.stepProgress / cal.hint; alla fine cal.result.
 */
export const CALIBRATION_STEPS = [
  { id: 'intro', duration: 3 },
  { id: 'palm', duration: 5.5 },
  { id: 'fist', duration: 5.5 },
  { id: 'pinch', duration: 5.5 },
];
const SETTLE = 1.2; // secondi per mettersi in posa prima di raccogliere i campioni

const STORAGE_KEY = 'lepre.calibration.v1';

export function loadCalibration() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...DEFAULT_CALIBRATION, ...JSON.parse(raw) } : null;
  } catch {
    return null;
  }
}

export function saveCalibration(c) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(c));
}

function median(a) {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

export class Calibration {
  constructor(engine) {
    this.engine = engine;
    this.reset();
  }

  reset() {
    this.stepIndex = 0;
    this.time = 0;
    this.samples = { palm: [], fist: [], pinch: [] };
    this.done = false;
    this.result = null;
    this.hint = '';
  }

  start() {
    this.reset();
    this.running = true;
  }

  get step() {
    return CALIBRATION_STEPS[this.stepIndex]?.id ?? 'done';
  }

  get stepProgress() {
    const s = CALIBRATION_STEPS[this.stepIndex];
    return s ? Math.min(1, this.time / s.duration) : 1;
  }

  get totalProgress() {
    const total = CALIBRATION_STEPS.reduce((a, s) => a + s.duration, 0);
    let done = 0;
    for (let i = 0; i < this.stepIndex; i++) done += CALIBRATION_STEPS[i].duration;
    return Math.min(1, (done + this.time) / total);
  }

  /** @param {number} dt secondi reali */
  update(dt) {
    if (!this.running) return;
    const step = CALIBRATION_STEPS[this.stepIndex];
    // usa la mano più grande (la più vicina)
    const hand = this.engine.hands.filter((h) => h.present && !h.missing && h.features).sort((a, b) => b.features.palmSize - a.features.palmSize)[0];
    this.hint = '';
    if (!hand) this.hint = 'noHand';
    else {
      const size = hand.features.palmSize;
      if (size > 0.2) this.hint = 'tooClose';
      else if (size < 0.035) this.hint = 'tooFar';
    }
    // Il tempo avanza solo se la mano è visibile (tranne nell'introduzione).
    if (step.id === 'intro' || hand) this.time += dt;
    if (hand && !this.hint && step.id !== 'intro' && this.time > SETTLE && hand.lastSeen !== this.lastSample) {
      this.lastSample = hand.lastSeen;
      const f = hand.features;
      this.samples[step.id].push({
        ext: (f.curl.index + f.curl.middle + f.curl.ring + f.curl.pinky) / 4,
        pinch: f.pinch,
        size: f.palmSize,
      });
    }
    if (this.time >= step.duration) {
      this.stepIndex++;
      this.time = 0;
      if (this.stepIndex >= CALIBRATION_STEPS.length) this._finish();
    }
  }

  _finish() {
    this.running = false;
    this.done = true;
    const s = this.samples;
    const c = { ...DEFAULT_CALIBRATION };
    const openExt = median(s.palm.map((x) => x.ext));
    const fistExt = median(s.fist.map((x) => x.ext));
    const pinchD = median(s.pinch.map((x) => x.pinch));
    const openPinch = median(s.palm.map((x) => x.pinch));
    const size = median([...s.palm, ...s.fist].map((x) => x.size));
    const ok = { palm: s.palm.length > 10, fist: s.fist.length > 10, pinch: s.pinch.length > 10 };
    if (!(openExt - fistExt > 0.3)) ok.fist = false;
    if (!(openPinch > pinchD * 1.5)) ok.pinch = false;
    if (ok.palm && ok.fist) {
      // Restringiamo un po' l'intervallo: così le pose "a metà" vengono comunque riconosciute.
      c.openRatio = openExt - (openExt - fistExt) * 0.08;
      c.curlRatio = fistExt + (openExt - fistExt) * 0.08;
    }
    if (ok.pinch && ok.palm && openPinch > pinchD * 1.5) {
      c.pinchRatio = pinchD + (openPinch - pinchD) * 0.3;
      c.pinchRelease = pinchD + (openPinch - pinchD) * 0.55;
    }
    if (Number.isFinite(size)) c.palmSize = size;
    c.quality = (ok.palm ? 1 : 0) + (ok.fist ? 1 : 0) + (ok.pinch ? 1 : 0);
    this.result = c;
    if (!c.quality || c.quality < (loadCalibration()?.quality ?? 0)) return;
    saveCalibration(c);
    this.engine.setCalibration(c);
  }
}
