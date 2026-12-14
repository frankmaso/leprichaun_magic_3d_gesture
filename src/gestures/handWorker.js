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
 */
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

let landmarker = null;

const plainPts = (arr) => arr.map((pts) => pts.map((p) => ({ x: p.x, y: p.y, z: p.z })));

self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === 'init') {
    try {
      // true = versione "modulo" del caricatore WASM (i worker di tipo module non hanno importScripts)
      const fileset = await FilesetResolver.forVisionTasks(msg.wasm, true);
      const options = (delegate) => ({
        baseOptions: { modelAssetBuffer: new Uint8Array(msg.model), delegate },
        runningMode: 'VIDEO',
        numHands: msg.numHands ?? 2,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      let delegate = 'GPU';
      try {
        landmarker = await HandLandmarker.createFromOptions(fileset, options('GPU'));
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
  if (msg.type === 'frame') {
    const { bitmap, t } = msg;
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
