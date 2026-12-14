import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * Caricamento progressivo: dati JSON, modelli glTF compressi (Draco, KTX2, Meshopt)
 * e file grandi con avanzamento reale (stream). I decoder sono serviti dallo stesso sito.
 */
export class AssetLoader {
  constructor(base = './', renderer = null) {
    this.base = base;
    this.cache = new Map();
    this.renderer = renderer;
    this._gltf = null;
  }

  url(path) {
    return /^(https?:)?\/\//.test(path) ? path : this.base + path.replace(/^\.?\//, '');
  }

  async json(path) {
    if (this.cache.has(path)) return this.cache.get(path);
    const res = await fetch(this.url(path));
    if (!res.ok) throw new Error(`Impossibile caricare ${path}`);
    const data = await res.json();
    this.cache.set(path, data);
    return data;
  }

  /** Scarica un file binario riportando l'avanzamento 0..1. */
  async binary(path, onProgress = () => {}) {
    const res = await fetch(this.url(path));
    if (!res.ok) throw new Error(`Impossibile caricare ${path}`);
    const total = Number(res.headers.get('content-length')) || 0;
    if (!res.body || !total) {
      const buf = new Uint8Array(await res.arrayBuffer());
      onProgress(1);
      return buf;
    }
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onProgress(Math.min(1, got / total));
    }
    const out = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }

  gltfLoader() {
    if (this._gltf) return this._gltf;
    const loader = new GLTFLoader();
    // I decoder WASM sono inclusi nel bundle da three.js (serviti dallo stesso sito).
    loader.setDRACOLoader(new DRACOLoader());
    if (this.renderer) {
      const ktx2 = new KTX2Loader();
      ktx2.detectSupport(this.renderer);
      loader.setKTX2Loader(ktx2);
    }
    loader.setMeshoptDecoder(MeshoptDecoder);
    this._gltf = loader;
    return loader;
  }

  /** Carica un modello glTF/GLB (compresso o no). */
  gltf(path, onProgress) {
    return new Promise((resolve, reject) => {
      this.gltfLoader().load(this.url(path), resolve, (e) => e.total && onProgress?.(e.loaded / e.total), reject);
    });
  }
}

/** Cede il controllo al browser (la barra di avanzamento si aggiorna). */
export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
