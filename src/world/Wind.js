import * as THREE from 'three';

/**
 * Vento condiviso: un'unica serie di uniform usata da erba, felci e chiome.
 * La raffica di vento (incantesimo) crea un'onda che piega la vegetazione.
 */
export const wind = {
  uTime: { value: 0 },
  uStrength: { value: 1 },
  uWalker: { value: new THREE.Vector3() },
  uImpact: { value: new THREE.Vector3() },
  uImpactTime: { value: -100 },
  uGustOrigin: { value: new THREE.Vector3(0, 0, 0) },
  uGustDir: { value: new THREE.Vector3(1, 0, 0) },
  uGustTime: { value: -100 },
};

export function groundImpact(point) {
  wind.uImpact.value.copy(point);
  wind.uImpactTime.value = wind.uTime.value;
}

export function triggerGust(origin, dir) {
  wind.uGustOrigin.value.copy(origin);
  wind.uGustDir.value.copy(dir).setY(0).normalize();
  wind.uGustTime.value = wind.uTime.value;
}

const GLSL = /* glsl */ `
uniform float uTime;
uniform float uStrength;
uniform vec3 uWalker;
uniform vec3 uImpact;
uniform float uImpactTime;
uniform vec3 uGustOrigin;
uniform vec3 uGustDir;
uniform float uGustTime;
vec3 windOffset(vec3 wpos, float flex) {
  float t = uTime;
  float sway = sin(t * 1.3 + wpos.x * 0.35 + wpos.z * 0.22) * 0.6 + sin(t * 2.7 + wpos.x * 0.9) * 0.25;
  vec3 off = vec3(sway, 0.0, sway * 0.5) * 0.12 * uStrength * flex;
  // onda della raffica: un fronte che parte dall'origine e avanza
  float age = t - uGustTime;
  if (age > 0.0 && age < 2.5) {
    vec3 rel = wpos - uGustOrigin;
    float along = dot(rel, uGustDir);
    float side = length(rel - uGustDir * along);
    float front = age * 9.0;
    float wave = exp(-pow((along - front) * 0.45, 2.0)) * step(0.0, along) * exp(-side * 0.12);
    off += uGustDir * wave * 1.1 * flex * (1.0 - age / 2.5);
  }
  if (wpos.y < uWalker.y + 1.7) {
    vec2 delta = wpos.xz - uWalker.xz;
    off.xz += delta * (1.0 - smoothstep(0.1, 0.88, length(delta))) * flex;
  }
  float elapsed = t - uImpactTime;
  if (elapsed < 1.5) {
    vec2 delta = wpos.xz - uImpact.xz;
    float radius = length(delta);
    float push = 1.0 - smoothstep(0.0, 1.4, abs(radius - elapsed * 8.0));
    off.xz += delta / max(0.1, radius) * push * flex * (1.0 - elapsed / 1.5);
  }
  return off;
}
`;

/**
 * Aggiunge l'oscillazione del vento a un materiale standard.
 * flexExpr: espressione GLSL che dice quanto si piega il vertice (0 alla base).
 */
export function windify(material, flexExpr = 'clamp(position.y, 0.0, 1.0)') {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    Object.assign(shader.uniforms, wind);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${GLSL}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec4 wp0 = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
          wp0 = instanceMatrix * wp0;
          #endif
          wp0 = modelMatrix * wp0;
          float flex = ${flexExpr};
          vec3 o = windOffset(wp0.xyz, flex);
          // riportiamo lo spostamento nello spazio locale (approssimazione: scala uniforme)
          #ifdef USE_INSTANCING
          float s = length(instanceMatrix[0].xyz);
          o = (inverse(mat3(instanceMatrix)) * o);
          #endif
          transformed += o;
        }`
      );
  };
  material.customProgramCacheKey = () => `wind-${flexExpr}`;
  return material;
}
