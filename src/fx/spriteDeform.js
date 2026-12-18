import * as THREE from 'three';

/**
 * Deformazione dei disegni 2D nel vertex shader: il piano dello sprite è
 * suddiviso in una griglia e i suoi vertici si muovono nel tempo.
 * Così un disegno fermo "respira": rami che oscillano, veli nel vento,
 * orli che sventolano, sciami che vorticano. Nessun disegno in più.
 *
 * Parametri (enemies.json / characters.json → "deform"):
 *   sway      oscillazione laterale, cresce verso l'ALTO (rami, corna, capelli)
 *   flutter   increspatura, cresce verso il BASSO (veli, mantelli, muschio)
 *   ripple    onde che risalgono il disegno (stoffa, fumo)
 *   pulse     respiro radiale dal centro (sciami, nuclei)
 *   swirl     vortice attorno al centro (sciami)
 *   speed     velocità generale
 * Uniform dinamiche (dal gioco): uLean (inclinazione), uStretch (allungamento
 * verso il bersaglio), uSquash (schiacciamento), uWind (vento extra).
 */

/** Piano suddiviso con i piedi nell'origine. */
export function deformPlane(width, height, footOffsetY, segX = 10, segY = 14) {
  const geo = new THREE.PlaneGeometry(width, height, segX, segY);
  geo.translate(0, footOffsetY, 0);
  // copia delle UV in un attributo nostro (sempre disponibile nello shader)
  geo.setAttribute('aUv', geo.attributes.uv.clone());
  return geo;
}

const DEFAULTS = { sway: 0, flutter: 0, ripple: 0, pulse: 0, swirl: 0, speed: 1 };

/**
 * Aggiunge la deformazione a un materiale three.js standard.
 * @returns {Record<string, {value:number}>} uniform da aggiornare ogni fotogramma
 */
export function applyDeform(material, params = {}, size = [1, 1], shared = null) {
  const p = { ...DEFAULTS, ...params };
  const u = shared ?? {
    uDTime: { value: 0 },
    uSway: { value: p.sway },
    uFlutter: { value: p.flutter },
    uRipple: { value: p.ripple },
    uPulse: { value: p.pulse },
    uSwirl: { value: p.swirl },
    uSpeed: { value: p.speed },
    uSeed: { value: Math.random() * 100 },
    uSize: { value: new THREE.Vector2(size[0], size[1]) },
    uLean: { value: 0 },
    uStretch: { value: 0 },
    uSquash: { value: 0 },
    uWind: { value: 0 },
    uHinge: { value: 0 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
        attribute vec2 aUv;
        uniform float uDTime, uSway, uFlutter, uRipple, uPulse, uSwirl, uSpeed, uSeed;
        uniform vec2 uSize;
        uniform float uLean, uStretch, uSquash, uWind, uHinge;`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        {
          float t = uDTime * uSpeed + uSeed;
          float up = aUv.y;            // 0 = piedi, 1 = cima
          float down = 1.0 - up;
          float hw = uSize.x * 0.5;
          float side = (aUv.x - 0.5) * 2.0;   // -1 sinistra, +1 destra
          // rami e corna: oscillano di più in cima, con un'onda che li percorre
          transformed.x += uSway * hw * up * up * (sin(t * 1.3 + up * 2.5) * 0.7 + sin(t * 2.9 + side * 2.0) * 0.3);
          // orli e veli: sventolano in basso, ai lati di più
          float fl = uFlutter * down * down;
          transformed.x += fl * hw * (sin(t * 2.3 + up * 9.0 + side * 3.0) * 0.6 + sin(t * 4.1 + up * 15.0) * 0.25) * (0.6 + abs(side) * 0.6);
          transformed.y += fl * uSize.y * 0.04 * sin(t * 3.1 + side * 6.0);
          // onde che risalgono
          transformed.x += uRipple * hw * 0.25 * sin(up * 14.0 - t * 4.0 + side * 2.0) * (0.3 + down);
          // vento extra (raffica): tutto piega da un lato, più in alto
          transformed.x += uWind * hw * 0.35 * up;
          // centro del disegno
          vec2 rel = vec2(transformed.x, transformed.y - uSize.y * 0.5);
          // respiro radiale
          rel *= 1.0 + uPulse * (0.06 * sin(t * 2.2) + 0.03 * sin(t * 5.3 + length(rel) * 6.0));
          // vortice: ruota di più vicino al centro
          float r = length(rel / uSize);
          float a = uSwirl * (0.25 * sin(t * 0.9) + 0.2) * (1.0 - smoothstep(0.0, 0.7, r)) ;
          rel = mat2(cos(a), -sin(a), sin(a), cos(a)) * rel;
          transformed.x = rel.x;
          transformed.y = rel.y + uSize.y * 0.5;
          // peso del movimento: schiacciamento, inclinazione, allungamento verso il bersaglio
          transformed.y *= 1.0 - uSquash * 0.12;
          transformed.x *= 1.0 + uSquash * 0.1 + abs(uStretch) * 0.08;
          transformed.x += uLean * transformed.y * 0.18;
          transformed.x += uStretch * hw * 0.35 * up;
          // Rotazione delle estremita intorno alla giuntura, in profondita.
          float reach = max(0.0, abs(position.x) - hw * 0.37);
          transformed.x += sign(position.x) * reach * (cos(uHinge) - 1.0);
          transformed.z += reach * sin(uHinge);
          transformed.y += reach * 0.45 * sin(uHinge);
        }`);
  };
  // chiave di cache: materiali con deformazione non condividono il programma con quelli senza
  material.customProgramCacheKey = () => 'spriteDeform';
  return u;
}
