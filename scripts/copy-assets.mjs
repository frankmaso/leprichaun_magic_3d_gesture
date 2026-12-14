// Copia nella cartella public/ i decoder WASM necessari, così vengono serviti
// dallo stesso sito (nessun CDN esterno, tutto in locale):
//  - MediaPipe Tasks Vision → public/mediapipe/wasm
// (I decoder Draco/Basis per i glTF compressi li include già three.js nel bundle.)
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const copies = [
  ['node_modules/@mediapipe/tasks-vision/wasm', 'public/mediapipe/wasm'],
];
for (const [from, to] of copies) {
  const src = resolve(root, from);
  const dst = resolve(root, to);
  if (!existsSync(src)) {
    console.warn(`[copy-assets] manca ${from}, salto.`);
    continue;
  }
  mkdirSync(dst, { recursive: true });
  cpSync(src, dst, { recursive: true });
  console.log(`[copy-assets] ${from} → ${to}`);
}
