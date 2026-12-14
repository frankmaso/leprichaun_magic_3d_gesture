import { extension } from './handFeatures.js';

/**
 * Valori predefiniti, sostituiti da quelli misurati durante la calibrazione.
 * openRatio/curlRatio: rapporto polso→punta / polso→nocca a dita distese o chiuse.
 * pinchRatio: distanza pollice-indice / dimensione del palmo sotto cui c'è "pizzico".
 */
export const DEFAULT_CALIBRATION = Object.freeze({
  openRatio: 2.05,
  curlRatio: 1.15,
  pinchRatio: 0.32,
  pinchRelease: 0.5,
  palmSize: 0.09,   // dimensione del palmo alla distanza di gioco (altezza immagine = 1)
});

/**
 * Classifica una posa: 'pinch' | 'palm' | 'fist' | 'two' | 'point' | 'none'.
 * Restituisce anche un punteggio di sicurezza 0..1.
 * @param {ReturnType<import('./handFeatures.js').computeFeatures>} f
 * @param {typeof DEFAULT_CALIBRATION} calib
 * @param {string} [previous] posa precedente (isteresi sul pizzico)
 */
export function classifyPose(f, calib, previous = 'none') {
  const e = {
    index: extension(f.curl.index, calib),
    middle: extension(f.curl.middle, calib),
    ring: extension(f.curl.ring, calib),
    pinky: extension(f.curl.pinky, calib),
  };
  const pinchLimit = previous === 'pinch' ? calib.pinchRelease : calib.pinchRatio;
  if (f.pinch < pinchLimit && e.index > 0.15) {
    // Il pizzico vince solo se medio/anulare/mignolo non sono completamente chiusi a pugno
    // oppure se il pollice tocca davvero la punta dell'indice.
    const conf = 1 - f.pinch / pinchLimit;
    return { pose: 'pinch', confidence: Math.min(1, 0.5 + conf), ext: e };
  }
  const open = Math.min(e.index, e.middle, e.ring, e.pinky);
  const closed = 1 - Math.max(e.index, e.middle, e.ring, e.pinky);
  if (open > 0.62) return { pose: 'palm', confidence: open, ext: e };
  if (closed > 0.55) return { pose: 'fist', confidence: closed, ext: e };
  const twoOpen = Math.min(e.index, e.middle);
  const twoClosed = 1 - Math.max(e.ring, e.pinky);
  if (twoOpen > 0.6 && twoClosed > 0.5) return { pose: 'two', confidence: Math.min(twoOpen, twoClosed), ext: e };
  const pointClosed = 1 - Math.max(e.middle, e.ring, e.pinky);
  if (e.index > 0.65 && pointClosed > 0.55) return { pose: 'point', confidence: Math.min(e.index, pointClosed), ext: e };
  return { pose: 'none', confidence: 0, ext: e };
}
