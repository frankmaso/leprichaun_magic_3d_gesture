import * as THREE from 'three';
import { tileFbm, mulberry32 } from '../core/math.js';

/**
 * Texture procedurali (generate in locale, nessun file esterno).
 * Ogni texture viene creata una volta sola e riutilizzata.
 * Se in futuro aggiungi texture CC0 vere (es. Poly Haven), puoi caricarle
 * dal livello JSON: AssetLoader le preferisce a queste.
 */
const cache = new Map();

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function toTexture(c, { srgb = true, repeat = true } = {}) {
  const tex = new THREE.CanvasTexture(c);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Mappa di altezza periodica → (colore, normali) */
function heightField(size, period, octaves, seed, warp = 0) {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let u = (x / size) * period;
      let v = (y / size) * period;
      if (warp) {
        u += warp * tileFbm(u + 3.1, v, period, 3, seed + 7);
        v += warp * tileFbm(u, v + 5.7, period, 3, seed + 9);
      }
      h[y * size + x] = tileFbm(u, v, period, octaves, seed);
    }
  }
  return h;
}

function normalFromHeight(h, size, strength) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)];
      const r = h[y * size + ((x + 1) % size)];
      const u = h[((y - 1 + size) % size) * size + x];
      const d = h[((y + 1) % size) * size + x];
      let nx = (l - r) * strength;
      let ny = (u - d) * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, { srgb: false });
}

function colorize(h, size, fn) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const [r, g, b] = fn(h[i], i % size, Math.floor(i / size));
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Terreno: muschio, terra, foglie secche. Restituisce {map, normalMap}. */
export function groundTextures(size = 512) {
  if (cache.has('ground')) return cache.get('ground');
  const h = heightField(size, 8, 6, 11, 0.6);
  const h2 = heightField(size, 32, 3, 23);
  const moss = [70, 84, 44];
  const mossDark = [38, 48, 28];
  const dirt = [86, 70, 50];
  const leaf = [120, 78, 40];
  const c = colorize(h, size, (v, x, y) => {
    const fine = h2[y * size + x];
    let col = mix(mossDark, moss, Math.min(1, Math.max(0, v * 1.8 - 0.3)));
    col = mix(col, dirt, Math.max(0, (0.42 - v) * 3));
    if (fine > 0.68) col = mix(col, leaf, (fine - 0.68) * 2.5);
    const k = 0.85 + fine * 0.3;
    return col.map((q) => q * k);
  });
  const res = { map: toTexture(c), normalMap: normalFromHeight(h.map((v, i) => v + h2[i] * 0.4), size, 6) };
  cache.set('ground', res);
  return res;
}

/** Sentiero: terra battuta con sassolini. */
export function pathTextures(size = 256) {
  if (cache.has('path')) return cache.get('path');
  const h = heightField(size, 16, 5, 41);
  const c = colorize(h, size, (v) => {
    const base = mix([74, 62, 48], [112, 96, 74], v);
    return v > 0.7 ? mix(base, [140, 132, 120], (v - 0.7) * 2.5) : base;
  });
  const res = { map: toTexture(c), normalMap: normalFromHeight(h, size, 5) };
  cache.set('path', res);
  return res;
}

/** Corteccia: solchi verticali. */
export function barkTextures(size = 256) {
  if (cache.has('bark')) return cache.get('bark');
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * 12;
      const v = (y / size) * 3;
      const ridge = 1 - Math.abs(tileFbm(u, v, 12, 4, 5) * 2 - 1);
      h[y * size + x] = ridge * 0.8 + tileFbm(u * 2, v * 6, 24, 3, 9) * 0.2;
    }
  }
  const c = colorize(h, size, (v) => mix([30, 24, 20], [92, 80, 66], Math.pow(v, 1.3)));
  const res = { map: toTexture(c), normalMap: normalFromHeight(h, size, 9) };
  cache.set('bark', res);
  return res;
}

/** Roccia: grigia con licheni. */
export function rockTextures(size = 256) {
  if (cache.has('rock')) return cache.get('rock');
  const h = heightField(size, 6, 6, 77, 0.8);
  const h2 = heightField(size, 12, 3, 99);
  const c = colorize(h, size, (v, x, y) => {
    let col = mix([62, 62, 60], [128, 124, 116], v);
    const l = h2[y * size + x];
    if (l > 0.6) col = mix(col, [96, 110, 62], (l - 0.6) * 2);
    return col;
  });
  const res = { map: toTexture(c), normalMap: normalFromHeight(h, size, 7) };
  cache.set('rock', res);
  return res;
}

/** Lamelle radiali e macchie chiare sulla parte alta del cappello. */
export function mushroomTexture() {
  if (cache.has('mushroom')) return cache.get('mushroom');
  const c = canvas(256);
  const ctx = c.getContext('2d');
  const rand = mulberry32(812);
  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, '#ffb379');
  gradient.addColorStop(0.35, '#a62613');
  gradient.addColorStop(0.5, '#ffc371');
  gradient.addColorStop(0.6, '#ffd79c');
  gradient.addColorStop(1, '#392036');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#ffeda9';
  for (let i = 0; i < 38; i++) {
    const y = 12 + rand() * 81;
    const r = 1 + rand() * 3;
    ctx.beginPath();
    ctx.ellipse(rand() * 256, y, r, r * y / 30, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(111,39,12,0.3)';
  for (let x = 0; x < 256; x += 4) ctx.fillRect(x, 130, 1, 55);
  const tex = toTexture(c);
  cache.set('mushroom', tex);
  return tex;
}

/** Cartoncino di foglie con trasparenza (per le chiome degli alberi). */
export function leafCardTexture(size = 256, seed = 3, palette = 'oak') {
  const key = `leaf-${seed}-${palette}`;
  if (cache.has(key)) return cache.get(key);
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const rand = mulberry32(seed);
  const pals = {
    oak: [[44, 60, 30], [70, 86, 38], [96, 104, 44], [120, 100, 46]],
    fern: [[36, 104, 78], [64, 144, 90], [126, 179, 84]],
  };
  const pal = pals[palette] || pals.oak;
  const n = palette === 'fern' ? 0 : 520;
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.pow(rand(), 0.6) * size * 0.46;
    const x = size / 2 + Math.cos(a) * r;
    const y = size / 2 + Math.sin(a) * r;
    const col = pal[Math.floor(rand() * pal.length)];
    const shade = 0.6 + (1 - r / (size * 0.46)) * 0.5;
    ctx.fillStyle = `rgb(${col[0] * shade | 0},${col[1] * shade | 0},${col[2] * shade | 0})`;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI * 2);
    ctx.beginPath();
    const L = size * (0.025 + rand() * 0.02);
    ctx.ellipse(0, 0, L, L * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  if (palette === 'fern') {
    // fronda di felce: stelo con foglioline
    ctx.strokeStyle = 'rgb(50,72,32)';
    ctx.lineWidth = size * 0.012;
    ctx.beginPath();
    ctx.moveTo(size / 2, size);
    ctx.quadraticCurveTo(size * 0.52, size * 0.5, size * 0.46, size * 0.04);
    ctx.stroke();
    for (let i = 0; i < 26; i++) {
      const t = i / 26;
      const y = size * (1 - t * 0.95);
      const x = size * (0.5 - t * 0.04);
      const w = size * 0.42 * Math.sin(Math.PI * (0.15 + t * 0.85));
      for (const s of [-1, 1]) {
        const col = pal[(i + (s > 0 ? 1 : 0)) % pal.length];
        ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
        ctx.beginPath();
        const tip = y - w * 0.48;
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + s * w * 0.48, y - w * 0.08, x + s * w, tip);
        ctx.quadraticCurveTo(x + s * w * 0.32, y - w * 0.42, x, y);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  const tex = toTexture(c, { repeat: false });
  cache.set(key, tex);
  return tex;
}

/** Sprite morbido radiale (particelle, lucciole). */
export function softSprite(size = 64) {
  if (cache.has('soft')) return cache.get('soft');
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = toTexture(c, { srgb: false, repeat: false });
  cache.set('soft', tex);
  return tex;
}

/** Sprite di fumo (nuvola irregolare). */
export function smokeSprite(size = 128) {
  if (cache.has('smoke')) return cache.get('smoke');
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x / size - 0.5;
      const dy = y / size - 0.5;
      const r = Math.hypot(dx, dy) * 2;
      const n = tileFbm((x / size) * 4, (y / size) * 4, 4, 4, 51);
      const a = Math.max(0, 1 - r * (0.75 + n * 0.6)) ** 1.5;
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = a * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = toTexture(c, { srgb: false, repeat: false });
  cache.set('smoke', tex);
  return tex;
}

/** Rumore in scala di grigi ripetibile (per acqua, nebbia, shader). */
export function noiseTexture(size = 256) {
  if (cache.has('noise')) return cache.get('noise');
  const h = heightField(size, 4, 5, 123, 0.5);
  const c = colorize(h, size, (v) => [v * 255, v * 255, v * 255]);
  const tex = toTexture(c, { srgb: false });
  cache.set('noise', tex);
  return tex;
}

export function waterNormal(size = 256) {
  if (cache.has('waterN')) return cache.get('waterN');
  const h = heightField(size, 8, 4, 301, 0.9);
  const tex = normalFromHeight(h, size, 4);
  cache.set('waterN', tex);
  return tex;
}
