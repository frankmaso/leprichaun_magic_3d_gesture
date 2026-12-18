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
    // Una mano sola: con due, quando se ne vede una MediaPipe rifà a ogni fotogramma
    // la ricerca completa della seconda (molto più lento). ?hands=2 per averne due.
    this.numHands = Number(new URLSearchParams(location.search).get('hands')) === 2 ? 2 : 1;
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
        this._model = model;
        await this._initWorker(model, this.preferredDelegate());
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
      numHands: this.numHands,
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

  _initWorker(model, delegate = 'GPU') {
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
          this._wDelegate = m.delegate;
          this._bench = this._bench || { samples: [], tried: {} };
          this._bench.samples.length = 0;
          this._switching = false;
          this._busy = false;
          w.onmessage = (ev) => this._onWorkerMessage(ev.data);
          resolve();
        } else if (m.type === 'error') {
          clearTimeout(timer);
          reject(new Error(m.message));
        }
      };
      const wasm = new URL(`${this.basePath}mediapipe/wasm`, location.href).href;
      const buf = model.slice().buffer; // copia: l'originale resta per un eventuale ripiego
      w.postMessage({ type: 'init', model: buf, wasm, numHands: this.numHands, delegate }, [buf]);
    });
  }

  /** Riavvia il worker con l'altro delegato (MediaPipe non ricrea il modello nello stesso worker). */
  async _restartWorker(delegate) {
    this._switching = true;
    const prev = this._wDelegate;
    this.worker?.terminate();
    this.worker = null;
    try {
      await this._initWorker(this._model, delegate);
      if (this._wDelegate !== delegate) this._bench.tried[delegate] = Infinity; // ha ripiegato
    } catch (err) {
      console.warn('[HandTracker] cambio delegato non riuscito:', err);
      this._bench.tried[delegate] = Infinity;
      this.worker?.terminate();
      this.worker = null;
      await this._initWorker(this._model, prev).catch(() => {});
    }
    this._switching = false;
  }

  /** Delegato scelto: ?delegate=cpu|gpu nell'indirizzo, oppure quello risultato più veloce l'ultima volta. */
  preferredDelegate() {
    const q = new URLSearchParams(location.search).get('delegate');
    if (q) return q.toUpperCase() === 'CPU' ? 'CPU' : 'GPU';
    try { return localStorage.getItem(`lms.handDelegate${this.numHands ?? ''}`) || 'GPU'; } catch { return 'GPU'; }
  }

  _onWorkerMessage(m) {
    if (m.type === 'switched') {
      this._switching = false;
      if (m.delegate) {
        this._wDelegate = m.delegate;
        this.delegate = `${m.delegate} · worker`;
      } else {
        // l'altro delegato non parte: resta quello attuale
        console.warn('[HandTracker] cambio delegato non riuscito:', m.message);
        const other = this._wDelegate === 'GPU' ? 'CPU' : 'GPU';
        this._bench.tried[other] = Infinity;
      }
      this._bench.samples.length = 0;
      return;
    }
    if (m.type !== 'result') return;
    this._busy = false;
    if (m.error) console.error('[HandTracker worker]', m.error);
    if (m.result && this.running) {
      this.onResult(m.result, m.t, this.aspect, m.ms);
      this._benchmark(m.ms);
    }
  }

  /**
   * Su alcuni PC la "GPU" del worker è molto lenta (es. schede integrate su Windows):
   * misura il tempo d'inferenza e, se è alto, prova l'altro delegato e tiene il più veloce.
   */
  _benchmark(ms) {
    const b = this._bench;
    if (!b || b.done || this._switching || new URLSearchParams(location.search).has('delegate')) return;
    b.samples.push(ms);
    if (b.samples.length < 15) return;
    const sorted = b.samples.slice(5).sort((x, y) => x - y);
    const med = sorted[Math.floor(sorted.length / 2)];
    b.tried[this._wDelegate] = med;
    const other = this._wDelegate === 'GPU' ? 'CPU' : 'GPU';
    if (b.tried[other] === undefined && med > 45) {
      // troppo lento: prova l'altro
      this._restartWorker(other);
      return;
    }
    // scelto: il più veloce fra quelli provati
    const best = Object.entries(b.tried).sort((x, y) => x[1] - y[1])[0][0];
    try { localStorage.setItem(`lms.handDelegate${this.numHands}`, best); } catch { /* niente */ }
    b.done = true;
    if (best !== this._wDelegate) this._restartWorker(best);
    console.info('[HandTracker] inferenza (ms):', b.tried, '→', best);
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

  // Mantiene la frazione di intervallo residua fra due frame della camera.
  _due(now) {
    const period = 1000 / this.maxFps;
    if (now + 1 < (this._nextDetect ?? 0)) return false;
    this._nextDetect = Math.max(this._nextDetect ?? now, now - period * 0.75) + period;
    return true;
  }

  _tick() {
    if (!this.running) return;
    const v = this.video;
    const now = performance.now();
    if (document.hidden) return this._schedule();
    if (this.worker) {
      if (this._busy && now - this._lastDetect > 1000) this._busy = false; // risultato perso: non bloccarti
      if (!this._busy && v.readyState >= 2 && v.currentTime !== this._lastVideoTime && this._due(now)) {
        this._lastVideoTime = v.currentTime;
        this._lastDetect = now;
        this._busy = true;
        // immagine ridotta a 480 px di larghezza: meno lavoro, la precisione resta buona
        const vw = v.videoWidth || 640;
        const vh = v.videoHeight || 480;
        const opts = vw > 480 ? { resizeWidth: 480, resizeHeight: Math.round(480 * vh / vw), resizeQuality: 'low' } : undefined;
        createImageBitmap(v, opts)
          .then((bitmap) => {
            if (!this.worker) return bitmap.close();
            this.worker.postMessage({ type: 'frame', bitmap, t: now }, [bitmap]);
          })
          .catch((err) => { this._busy = false; console.error('[HandTracker]', err); });
      }
    } else if (this.landmarker && v.readyState >= 2 && v.currentTime !== this._lastVideoTime && this._due(now)) {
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
