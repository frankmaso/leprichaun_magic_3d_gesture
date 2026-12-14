import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

/**
 * Fotocamera + MediaPipe Hand Landmarker, tutto in locale nel browser.
 * Nessuna immagine lascia il dispositivo: i fotogrammi vanno solo al modello WASM/GPU.
 *
 * Elabora sempre e solo il fotogramma più recente (mai una coda): usa
 * requestVideoFrameCallback quando c'è, altrimenti controlla video.currentTime.
 *
 * Se il browser lo permette, il modello gira in un Web Worker (handWorker.js):
 * il thread principale cattura solo il fotogramma (ImageBitmap) e continua a
 * disegnare la scena. Se il worker non parte, si torna al thread principale.
 * Per forzare il thread principale: ?noworker nell'indirizzo.
 */
export class HandTracker {
  /** @param {{basePath?:string, onResult:(result:any, tMs:number, aspect:number, inferenceMs:number)=>void}} opts */
  constructor({ basePath = './', onResult, useWorker = !new URLSearchParams(location.search).has('noworker') }) {
    this.useWorker = useWorker && typeof Worker !== 'undefined' && typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined';
    this.worker = null;
    this._busy = false;
    this.basePath = basePath;
    this.onResult = onResult;
    this.landmarker = null;
    this.video = null;
    this.stream = null;
    this.running = false;
    this.maxFps = 30;
    this._lastVideoTime = -1;
    this._lastDetect = 0;
    this.delegate = 'GPU';
  }

  /** Carica il modello. onProgress riceve 0..1 (approssimato). */
  async init(onProgress = () => {}) {
    onProgress(0.02);
    // Il modello (~8 MB) viene scaricato con avanzamento reale, poi passato come buffer.
    const res = await fetch(`${this.basePath}mediapipe/hand_landmarker.task`);
    if (!res.ok) throw new Error('model-missing');
    const total = Number(res.headers.get('content-length')) || 7.8e6;
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onProgress(0.02 + 0.78 * Math.min(1, got / total));
    }
    const model = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) { model.set(c, o); o += c.length; }
    onProgress(0.85);
    if (this.useWorker) {
      try {
        await this._initWorker(model);
        onProgress(1);
        return;
      } catch (err) {
        console.warn('[HandTracker] worker non disponibile, uso il thread principale', err);
        this.worker?.terminate();
        this.worker = null;
      }
    }
    const fileset = await FilesetResolver.forVisionTasks(`${this.basePath}mediapipe/wasm`);
    onProgress(0.9);
    const options = (delegate) => ({
      baseOptions: { modelAssetBuffer: model, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    try {
      this.landmarker = await HandLandmarker.createFromOptions(fileset, options('GPU'));
      this.delegate = 'GPU';
    } catch (err) {
      console.warn('[HandTracker] GPU non disponibile, uso la CPU', err);
      this.landmarker = await HandLandmarker.createFromOptions(fileset, options('CPU'));
      this.delegate = 'CPU';
    }
    onProgress(1);
  }

  _initWorker(model) {
    return new Promise((resolve, reject) => {
      const w = new Worker(new URL('./handWorker.js', import.meta.url), { type: 'module' });
      this.worker = w;
      const timer = setTimeout(() => reject(new Error('worker-timeout')), 20000);
      w.onerror = (e) => { clearTimeout(timer); reject(e.error || new Error(e.message || 'worker-error')); };
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'ready') {
          clearTimeout(timer);
          this.delegate = `${m.delegate} · worker`;
          w.onmessage = (ev) => this._onWorkerMessage(ev.data);
          resolve();
        } else if (m.type === 'error') {
          clearTimeout(timer);
          reject(new Error(m.message));
        }
      };
      const wasm = new URL(`${this.basePath}mediapipe/wasm`, location.href).href;
      const buf = model.slice().buffer; // copia: l'originale resta per un eventuale ripiego
      w.postMessage({ type: 'init', model: buf, wasm, numHands: 2 }, [buf]);
    });
  }

  _onWorkerMessage(m) {
    if (m.type !== 'result') return;
    this._busy = false;
    if (m.error) console.error('[HandTracker worker]', m.error);
    if (m.result && this.running) this.onResult(m.result, m.t, this.aspect, m.ms);
  }

  /** Chiede il permesso della fotocamera e avvia il ciclo di riconoscimento. */
  async start(videoEl) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('camera-unsupported');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } },
    });
    this.video = videoEl || document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.srcObject = this.stream;
    await this.video.play();
    this.running = true;
    this._schedule();
  }

  stop() {
    this.running = false;
    this.worker?.terminate();
    this.worker = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  get aspect() {
    const v = this.video;
    return v && v.videoHeight ? v.videoWidth / v.videoHeight : 4 / 3;
  }

  _schedule() {
    if (!this.running) return;
    const v = this.video;
    if (v && 'requestVideoFrameCallback' in v) v.requestVideoFrameCallback(() => this._tick());
    else requestAnimationFrame(() => this._tick());
  }

  _tick() {
    if (!this.running) return;
    const v = this.video;
    const now = performance.now();
    const minGap = 1000 / this.maxFps - 2;
    if (this.worker) {
      if (this._busy && now - this._lastDetect > 1000) this._busy = false; // risultato perso: non bloccarti
      if (!this._busy && v.readyState >= 2 && v.currentTime !== this._lastVideoTime && now - this._lastDetect >= minGap) {
        this._lastVideoTime = v.currentTime;
        this._lastDetect = now;
        this._busy = true;
        createImageBitmap(v)
          .then((bitmap) => {
            if (!this.worker) return bitmap.close();
            this.worker.postMessage({ type: 'frame', bitmap, t: now }, [bitmap]);
          })
          .catch((err) => { this._busy = false; console.error('[HandTracker]', err); });
      }
    } else if (this.landmarker && v.readyState >= 2 && v.currentTime !== this._lastVideoTime && now - this._lastDetect >= minGap) {
      this._lastVideoTime = v.currentTime;
      this._lastDetect = now;
      try {
        const t0 = performance.now();
        const result = this.landmarker.detectForVideo(v, now);
        const ms = performance.now() - t0;
        this.onResult(result, now, this.aspect, ms);
      } catch (err) {
        console.error('[HandTracker]', err);
      }
    }
    this._schedule();
  }
}
