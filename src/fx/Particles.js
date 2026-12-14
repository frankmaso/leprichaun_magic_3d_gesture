import * as THREE from 'three';

/**
 * Sistema di particelle a quadrati istanziati rivolti alla camera.
 * Simulazione su CPU (semplice e prevedibile), disegno in un'unica chiamata.
 * Usato per magia, braci, fumo, nebbia bassa e lucciole.
 */
const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iColor;
attribute vec2 iSizeRot;
varying vec2 vUv;
varying vec4 vColor;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vColor = iColor;
  vec4 mvPosition = viewMatrix * vec4(iPos, 1.0);
  float c = cos(iSizeRot.y), s = sin(iSizeRot.y);
  vec2 p = mat2(c, -s, s, c) * position.xy;
  mvPosition.xy += p * iSizeRot.x;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform sampler2D map;
varying vec2 vUv;
varying vec4 vColor;
#include <fog_pars_fragment>
void main() {
  float a = texture2D(map, vUv).a * vColor.a;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor.rgb, a);
  #include <fog_fragment>
}`;

export class ParticlePool {
  /**
   * @param {{max:number, texture:THREE.Texture, additive?:boolean, fog?:boolean, renderOrder?:number}} opts
   */
  constructor({ max, texture, additive = true, fog = true, renderOrder = 10 }) {
    this.max = max;
    this.limit = max; // ridotto dalla qualità
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index;
    geo.attributes.position = quad.attributes.position;
    geo.attributes.uv = quad.attributes.uv;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.sr = new Float32Array(max * 2);
    geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('iColor', new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('iSizeRot', new THREE.InstancedBufferAttribute(this.sr, 2).setUsage(THREE.DynamicDrawUsage));
    geo.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: texture } }]),
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog,
    });
    this.material.uniforms.map.value = texture;
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    this.geo = geo;
    /** @type {any[]} */
    this.particles = [];
  }

  /**
   * @param {object} p
   * @param {THREE.Vector3} p.pos
   * @param {THREE.Vector3} [p.vel]
   * @param {number} [p.life] secondi
   * @param {number} [p.size] @param {number} [p.sizeEnd]
   * @param {number[]} [p.color] rgb (può superare 1 per il bloom) @param {number[]} [p.colorEnd]
   * @param {number} [p.alpha] @param {number} [p.alphaEnd]
   * @param {number} [p.drag] @param {number} [p.gravity] @param {number} [p.spin]
   * @param {(p:any, dt:number)=>void} [p.update] comportamento personalizzato
   */
  spawn(p) {
    if (this.particles.length >= this.limit) {
      // ricicla la più vecchia
      this.particles.shift();
    }
    const q = {
      pos: p.pos.clone(),
      vel: p.vel ? p.vel.clone() : new THREE.Vector3(),
      age: 0,
      life: p.life ?? 1,
      size: p.size ?? 0.3,
      sizeEnd: p.sizeEnd ?? p.size ?? 0.3,
      color: p.color ?? [1, 1, 1],
      colorEnd: p.colorEnd ?? p.color ?? [1, 1, 1],
      alpha: p.alpha ?? 1,
      alphaEnd: p.alphaEnd ?? 0,
      fadeIn: p.fadeIn ?? 0.05,
      drag: p.drag ?? 0,
      gravity: p.gravity ?? 0,
      rot: p.rot ?? Math.random() * 6.28,
      spin: p.spin ?? 0,
      update: p.update,
      data: p.data,
    };
    this.particles.push(q);
    return q;
  }

  burst(n, fn) {
    for (let i = 0; i < n; i++) this.spawn(fn(i));
  }

  update(dt) {
    const ps = this.particles;
    let w = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      if (p.update) p.update(p, dt);
      p.vel.y -= p.gravity * dt;
      if (p.drag) p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.pos.addScaledVector(p.vel, dt);
      p.rot += p.spin * dt;
      ps[w++] = p;
    }
    ps.length = w;
    const n = Math.min(w, this.max);
    for (let i = 0; i < n; i++) {
      const p = ps[i];
      const t = p.age / p.life;
      const fin = Math.min(1, p.age / Math.max(1e-3, p.fadeIn));
      this.pos[i * 3] = p.pos.x;
      this.pos[i * 3 + 1] = p.pos.y;
      this.pos[i * 3 + 2] = p.pos.z;
      this.col[i * 4] = p.color[0] + (p.colorEnd[0] - p.color[0]) * t;
      this.col[i * 4 + 1] = p.color[1] + (p.colorEnd[1] - p.color[1]) * t;
      this.col[i * 4 + 2] = p.color[2] + (p.colorEnd[2] - p.color[2]) * t;
      this.col[i * 4 + 3] = (p.alpha + (p.alphaEnd - p.alpha) * t) * fin;
      this.sr[i * 2] = p.size + (p.sizeEnd - p.size) * t;
      this.sr[i * 2 + 1] = p.rot;
    }
    this.geo.instanceCount = n;
    const a = this.geo.attributes;
    a.iPos.needsUpdate = a.iColor.needsUpdate = a.iSizeRot.needsUpdate = true;
    a.iPos.addUpdateRange(0, n * 3);
    a.iColor.addUpdateRange(0, n * 4);
    a.iSizeRot.addUpdateRange(0, n * 2);
  }

  clear() {
    this.particles.length = 0;
  }
}
