// Copia i file WASM di MediaPipe in public/mediapipe/wasm, così vengono serviti
// dallo stesso sito (nessun CDN esterno, tutto in locale).
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const dst = resolve(root, 'public/mediapipe/wasm');
if (!existsSync(src)) {
  console.warn('[copy-mediapipe] tasks-vision non installato, salto.');
  process.exit(0);
}
mkdirSync(dst, { recursive: true });
cpSync(src, dst, { recursive: true });
console.log('[copy-mediapipe] WASM copiati in public/mediapipe/wasm');
