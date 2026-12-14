/**
 * Calcolo delle caratteristiche di una mano a partire dai 21 punti MediaPipe.
 * Funzioni pure: testabili senza browser.
 *
 * Indici MediaPipe: 0 polso; pollice 1-4; indice 5-8; medio 9-12; anulare 13-16; mignolo 17-20.
 */
export const FINGERS = {
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
};

function d3(a, i, j) {
  const dx = a[i * 3] - a[j * 3];
  const dy = a[i * 3 + 1] - a[j * 3 + 1];
  const dz = a[i * 3 + 2] - a[j * 3 + 2];
  return Math.hypot(dx, dy, dz);
}

function d2(a, i, j, aspect) {
  const dx = (a[i * 3] - a[j * 3]) * aspect;
  const dy = a[i * 3 + 1] - a[j * 3 + 1];
  return Math.hypot(dx, dy);
}

/**
 * @param {Float32Array|number[]} img punti immagine piatti [x,y,z]*21 (x già specchiata, 0..1)
 * @param {Float32Array|number[]} world punti "mondo" in metri [x,y,z]*21 (indipendenti dalla distanza)
 * @param {number} aspect larghezza/altezza del video
 */
export function computeFeatures(img, world, aspect = 16 / 9) {
  // Rapporto di estensione per dito: distanza polso→punta / polso→nocca.
  // Usiamo i punti "mondo" (3D metrici) così la rotazione della mano conta poco.
  const curl = {};
  for (const [name, [mcp, , , tip]] of Object.entries(FINGERS)) {
    curl[name] = d3(world, 0, tip) / Math.max(1e-4, d3(world, 0, mcp));
  }
  const palmWorld = (d3(world, 0, 5) + d3(world, 0, 17) + d3(world, 5, 17)) / 3;
  const pinch = d3(world, 4, 8) / Math.max(1e-4, palmWorld);
  const thumbOut = d3(world, 4, 5) / Math.max(1e-4, palmWorld);

  // Dimensione apparente del palmo nell'immagine (altezza = 1): stima la profondità.
  const palmSize = (d2(img, 0, 5, aspect) + d2(img, 0, 17, aspect) + d2(img, 5, 17, aspect)) / 3;

  // Centro del palmo in coordinate schermo 0..1.
  const ids = [0, 5, 9, 13, 17];
  let cx = 0, cy = 0;
  for (const i of ids) { cx += img[i * 3]; cy += img[i * 3 + 1]; }
  cx /= ids.length; cy /= ids.length;

  // Punto del pizzico (tra pollice e indice).
  const px = (img[4 * 3] + img[8 * 3]) / 2;
  const py = (img[4 * 3 + 1] + img[8 * 3 + 1]) / 2;

  // Punta dell'indice (per il gesto "indica").
  const indexTip = { x: img[8 * 3], y: img[8 * 3 + 1] };

  return { curl, pinch, thumbOut, palmSize, center: { x: cx, y: cy }, pinchPoint: { x: px, y: py }, indexTip };
}

/** Normalizza un rapporto di estensione in 0 (chiuso) … 1 (disteso). */
export function extension(ratio, calib) {
  const t = (ratio - calib.curlRatio) / Math.max(0.05, calib.openRatio - calib.curlRatio);
  return Math.min(1, Math.max(0, t));
}
