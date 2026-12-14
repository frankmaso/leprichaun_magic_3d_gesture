/**
 * Web Worker: MediaPipe Hand Landmarker fuori dal thread principale, così il
 * rendering 3D non si ferma mentre il modello lavora.
 * Riceve fotogrammi come ImageBitmap (trasferiti, nessuna copia) e restituisce
 * solo i 21 punti per mano. Le immagini restano sul dispositivo.
 *
 * Messaggi:  → {type:'init', model:ArrayBuffer, wasm:string, numHands}
 *            ← {type:'ready', delegate} | {type:'error', message}
 *            → {type:'frame', bitmap:ImageBitmap, t:number}
 *            ← {type:'result', result, t, ms}
 *            → {type:'delegate', delegate:'GPU'|'CPU'}  (ricrea il modello)
 *            ← {type:'switched', delegate} | {type:'error', message}
 */
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

let landmarker = null;
let fileset = null;
let modelBytes = null;
let hands = 2;
let busySwitch = false;

const options = (delegate) => ({
  baseOptions: { modelAssetBuffer: modelBytes, delegate },
  runningMode: 'VIDEO',
  numHands: hands,
  minHandDetectionConfidence: 0.5,
  minHandPresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
});

const plainPts = (arr) => arr.map((pts) => pts.map((p) => ({ x: p.x, y: p.y, z: p.z })));

self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === 'init') {
    try {
      // true = versione "modulo" del caricatore WASM (i worker di tipo module non hanno importScripts)
      fileset = await FilesetResolver.forVisionTasks(msg.wasm, true);
      modelBytes = new Uint8Array(msg.model);
      hands = msg.numHands ?? 2;
      let delegate = msg.delegate === 'CPU' ? 'CPU' : 'GPU';
      try {
        landmarker = await HandLandmarker.createFromOptions(fileset, options(delegate));
      } catch {
        delegate = 'CPU';
        landmarker = await HandLandmarker.createFromOptions(fileset, options('CPU'));
      }
      self.postMessage({ type: 'ready', delegate });
    } catch (err) {
      self.postMessage({ type: 'error', message: String(err?.message || err) });
    }
    return;
  }
  if (msg.type === 'delegate') {
    busySwitch = true;
    try {
      const next = await HandLandmarker.createFromOptions(fileset, options(msg.delegate));
      landmarker?.close();
      landmarker = next;
      self.postMessage({ type: 'switched', delegate: msg.delegate });
    } catch (err) {
      self.postMessage({ type: 'switched', delegate: null, message: String(err?.message || err) });
    }
    busySwitch = false;
    return;
  }
  if (msg.type === 'frame') {
    const { bitmap, t } = msg;
    if (busySwitch || !landmarker) { bitmap.close(); self.postMessage({ type: 'result', result: null, t, ms: 0 }); return; }
    try {
      const t0 = performance.now();
      const r = landmarker.detectForVideo(bitmap, t);
      const ms = performance.now() - t0;
      const result = {
        landmarks: plainPts(r.landmarks || []),
        worldLandmarks: plainPts(r.worldLandmarks || []),
        handedness: (r.handedness || r.handednesses || []).map((cs) => cs.map((c) => ({ categoryName: c.categoryName, score: c.score }))),
      };
      self.postMessage({ type: 'result', result, t, ms });
    } catch (err) {
      self.postMessage({ type: 'result', result: null, t, ms: 0, error: String(err?.message || err) });
    } finally {
      bitmap.close();
    }
  }
};
