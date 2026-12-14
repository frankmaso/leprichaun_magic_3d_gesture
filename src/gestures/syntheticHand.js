/**
 * Genera mani finte nel formato di MediaPipe (per test automatici, demo e
 * per provare il gioco senza fotocamera in modalità debug).
 * Coordinate locali: polso in (0,0), dita verso l'alto (y negativa), unità = polso→nocca medio.
 */
const MCP = { index: [-0.35, -1.0], middle: [-0.1, -1.05], ring: [0.15, -1.0], pinky: [0.38, -0.9] };
const ORDER = ['index', 'middle', 'ring', 'pinky'];
const LEN = { index: [0.45, 0.28, 0.24], middle: [0.5, 0.3, 0.25], ring: [0.46, 0.28, 0.24], pinky: [0.36, 0.22, 0.2] };

function finger(name, extended) {
  const [mx, my] = MCP[name];
  const [a, b, c] = LEN[name];
  if (extended) {
    const dx = mx * 0.15;
    return [[mx, my, 0], [mx + dx, my - a, 0], [mx + dx * 1.6, my - a - b, 0], [mx + dx * 2, my - a - b - c, 0]];
  }
  // dito piegato verso il palmo
  return [[mx, my, 0], [mx, my - 0.25, -0.3], [mx, my + 0.05, -0.45], [mx, my + 0.3, -0.3]];
}

/**
 * @param {'palm'|'fist'|'pinch'|'two'|'point'} pose
 */
export function localHand(pose) {
  const pts = [[0, 0, 0]];
  // pollice
  if (pose === 'pinch') {
    pts.push([-0.4, -0.2, 0], [-0.62, -0.5, -0.05], [-0.68, -0.85, -0.1], [-0.62, -1.25, -0.12]);
  } else if (pose === 'palm') {
    pts.push([-0.4, -0.2, 0], [-0.7, -0.45, 0], [-0.9, -0.7, 0], [-1.05, -0.9, 0]);
  } else {
    pts.push([-0.4, -0.2, 0], [-0.55, -0.45, -0.1], [-0.4, -0.65, -0.25], [-0.15, -0.7, -0.3]);
  }
  for (const name of ORDER) {
    let ext = pose === 'palm';
    if (pose === 'two') ext = name === 'index' || name === 'middle';
    if (pose === 'point') ext = name === 'index';
    if (pose === 'pinch') ext = name !== 'index';
    let f = finger(name, ext);
    if (pose === 'pinch' && name === 'index') {
      const [mx, my] = MCP.index;
      f = [[mx, my, 0], [mx - 0.1, my - 0.35, -0.05], [mx - 0.2, my - 0.4, -0.12], [-0.6, -1.27, -0.12]];
    }
    pts.push(...f);
  }
  return pts;
}

/**
 * Risultato in formato HandLandmarker per una o più mani.
 * @param {{pose:string, x:number, y:number, scale:number}[]} hands x,y in coordinate SCHERMO (già specchiate)
 * @param {number} aspect
 */
export function syntheticResult(hands, aspect = 4 / 3) {
  const res = { landmarks: [], worldLandmarks: [], handedness: [] };
  for (const h of hands) {
    const loc = localHand(h.pose);
    res.landmarks.push(loc.map(([lx, ly, lz]) => ({
      x: 1 - (h.x + (lx * h.scale) / aspect),
      y: h.y + ly * h.scale + 0.0,
      z: lz * h.scale,
    })));
    res.worldLandmarks.push(loc.map(([lx, ly, lz]) => ({ x: -lx * 0.085, y: ly * 0.085, z: lz * 0.085 })));
    res.handedness.push([{ categoryName: 'Right', score: 0.95 }]);
  }
  return res;
}
