import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { mulberry32 } from '../core/math.js';
import { ParticlePool } from '../fx/Particles.js';
import { smokeSprite, softSprite, noiseTexture } from './ProcTextures.js';

/**
 * Cielo, luce ambientale (da HDRI o dal cielo procedurale), sole radente,
 * nebbia esponenziale, nebbia bassa, raggi di luce tra gli alberi, lucciole.
 */
export class Atmosphere {
  constructor(scene, renderer, def, quality, terrain, seed) {
    this.scene = scene;
    this.renderer = renderer;
    this.def = def;
    this.terrain = terrain;
    this.group = new THREE.Group();
    this.group.name = 'atmosphere';
    scene.add(this.group);
    this.rand = mulberry32(seed + 9);
    this.time = 0;

    // --- cielo procedurale ---
    const sky = new Sky();
    sky.scale.setScalar(900);
    const s = def.sky;
    Atmosphere.patchSkyExposure(sky, s.exposure ?? 0.32);
    const u = sky.material.uniforms;
    if (u.cloudCoverage) {
      u.cloudCoverage.value = s.clouds ?? 0.55;
      u.cloudDensity.value = 0.6;
    }
    u.turbidity.value = s.turbidity;
    u.rayleigh.value = s.rayleigh;
    u.mieCoefficient.value = s.mieCoefficient;
    u.mieDirectionalG.value = s.mieDirectionalG;
    const phi = THREE.MathUtils.degToRad(90 - s.elevation);
    const theta = THREE.MathUtils.degToRad(s.azimuth);
    this.sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
    u.sunPosition.value.copy(this.sunDir);
    this.sky = sky;
    this.group.add(sky);

    scene.fog = new THREE.FogExp2(new THREE.Color(def.fog.color), def.fog.density);
    scene.environmentIntensity = def.environmentIntensity ?? 0.5;

    // --- sole ---
    const sun = new THREE.DirectionalLight(new THREE.Color(def.sun.color), def.sun.intensity);
    sun.position.copy(this.sunDir).multiplyScalar(60);
    sun.target.position.set(0, 0, -6);
    sun.position.add(sun.target.position);
    sun.castShadow = quality.shadows;
    sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
    const sc = sun.shadow.camera;
    sc.left = -38; sc.right = 38; sc.top = 38; sc.bottom = -38; sc.near = 1; sc.far = 160;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.04;
    sun.shadow.radius = 4;
    this.sun = sun;
    this.group.add(sun, sun.target);

    const hemi = new THREE.HemisphereLight(new THREE.Color(def.hemi.sky), new THREE.Color(def.hemi.ground), def.hemi.intensity);
    this.group.add(hemi);

    this._buildEnvironment();
    this._buildGroundFog(quality);
    this._buildShafts(def.lightShafts ?? 4);
    this._buildFireflies(Math.round((def.fireflies ?? 120) * Math.max(0.4, quality.particles)));
  }

  /** Il cielo di three.js è pensato per il giorno pieno: lo scuriamo per il crepuscolo. */
  static patchSkyExposure(sky, exposure) {
    const m = sky.material;
    m.uniforms.skyExposure = { value: exposure };
    m.fragmentShader = m.fragmentShader
      .replace('void main()', 'uniform float skyExposure;\nvoid main()')
      .replace('gl_FragColor = vec4( texColor, 1.0 );', `vec3 dusk = texColor * skyExposure;
        float mist = smoothstep(0.055, 0.25, direction.y);
        vec3 horizon = mix(vec3(0.18, 0.32, 0.46), vec3(1.2, 0.50, 0.19), pow(max(cosTheta, 0.0), 10.0));
        gl_FragColor = vec4(mix(horizon, dusk, mist), 1.0);`);
    m.needsUpdate = true;
  }

  _buildEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    if (this.def.hdri) {
      // HDRI vero (es. da Poly Haven): sostituisce il cielo procedurale.
      new HDRLoader().load(this.def.hdri, (tex) => {
        tex.mapping = THREE.EquirectangularReflectionMapping;
        this.scene.environment = pmrem.fromEquirectangular(tex).texture;
        this.scene.background = tex;
        this.sky.visible = false;
      });
      return;
    }
    const envScene = new THREE.Scene();
    const sky2 = new Sky();
    sky2.scale.setScalar(100);
    Atmosphere.patchSkyExposure(sky2, (this.def.sky.exposure ?? 0.32) * 0.8);
    for (const k of Object.keys(this.sky.material.uniforms)) {
      if (k !== 'skyExposure' && sky2.material.uniforms[k]) sky2.material.uniforms[k].value = this.sky.material.uniforms[k].value;
    }
    envScene.add(sky2);
    // un "suolo" scuro, così la luce ambientale dal basso è più calda e debole
    const ground = new THREE.Mesh(new THREE.SphereGeometry(50, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1b1610, side: THREE.BackSide }));
    envScene.add(ground);
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();
  }

  _buildGroundFog(quality) {
    // Nebbia bassa: grandi sbuffi morbidi a pelo d'erba che derivano lentamente.
    this.fog = new ParticlePool({ max: 140, texture: smokeSprite(), additive: false, renderOrder: 5 });
    const gf = this.def.groundFog;
    const col = new THREE.Color(gf.color);
    const n = Math.round(30 + 25 * (quality.fogLayers ?? 3));
    for (let i = 0; i < n; i++) this._spawnFog(col, gf, true);
    this.fogColor = col;
    this.group.add(this.fog.mesh);
  }

  _spawnFog(col, gf, initial) {
    const r = this.rand;
    const a = r() * Math.PI * 2;
    const d = 4 + Math.sqrt(r()) * 40;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d - 6;
    const y = this.terrain.heightAt(x, z) + 0.2 + r() * gf.height;
    const life = 25 + r() * 20;
    const p = this.fog.spawn({
      pos: new THREE.Vector3(x, y, z),
      vel: new THREE.Vector3(0.25 + r() * 0.2, 0, (r() - 0.5) * 0.15),
      life,
      size: 7 + r() * 7,
      sizeEnd: 9 + r() * 8,
      color: [col.r, col.g, col.b],
      alpha: gf.opacity * (0.35 + r() * 0.4),
      alphaEnd: 0,
      fadeIn: 6,
      spin: (r() - 0.5) * 0.04,
    });
    if (initial) p.age = r() * life * 0.7;
  }

  _buildShafts(count) {
    // Raggi di luce: piani additivi inclinati come il sole, con rumore che scorre.
    const geo = new THREE.PlaneGeometry(1, 1, 1, 1);
    geo.translate(0, 0.5, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uNoise: { value: noiseTexture() }, uColor: { value: new THREE.Color(this.def.sun.color) } },
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying float vFade;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vFade = smoothstep(3.0, 12.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform sampler2D uNoise; uniform vec3 uColor;
        varying vec2 vUv; varying float vFade;
        void main() {
          float edge = smoothstep(0.0, 0.35, vUv.x) * (1.0 - smoothstep(0.65, 1.0, vUv.x));
          float n = texture2D(uNoise, vec2(vUv.x * 0.6 + uTime * 0.01, vUv.y * 0.3 - uTime * 0.02)).r;
          float a = edge * smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.5, 1.0, vUv.y)) * (0.35 + n * 0.9);
          gl_FragColor = vec4(uColor * 0.9, a * 0.046 * vFade * (0.28 + texture2D(uNoise, vec2(vUv.x * 2.8, uTime * 0.012)).r));
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.shaftMat = mat;
    const r = this.rand;
    // inclinazione: i raggi scendono dalla direzione del sole
    const tilt = Math.atan2(Math.hypot(this.sunDir.x, this.sunDir.z), Math.max(0.15, this.sunDir.y));
    const yaw = Math.atan2(this.sunDir.x, this.sunDir.z);
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      const x = (r() - 0.5) * 30;
      const z = -4 + (r() - 0.5) * 26;
      m.position.set(x, this.terrain.heightAt(x, z) - 0.5, z);
      m.scale.set(4 + r() * 4, 25, 1);
      m.rotation.order = 'YXZ';
      m.rotation.y = yaw + Math.PI / 2;
      m.rotation.z = -Math.min(1.25, tilt) * 0.55;
      m.renderOrder = 6;
      this.group.add(m);
      const m2 = m.clone();
      m2.rotation.y += Math.PI / 2;
      this.group.add(m2);
    }
  }

  _buildFireflies(count) {
    this.fireflies = new ParticlePool({ max: count, texture: softSprite(), additive: true, renderOrder: 12 });
    const r = this.rand;
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2;
      const d = 3 + Math.sqrt(r()) * 30;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      const base = new THREE.Vector3(x, this.terrain.heightAt(x, z) + 0.4 + r() * 2.5, z);
      const phase = r() * 100;
      this.fireflies.spawn({
        pos: base,
        life: Infinity,
        size: 0.06 + r() * 0.05,
        color: [2.6, 2.3, 0.9],
        alpha: 1,
        alphaEnd: 1,
        fadeIn: 0.01,
        data: { base: base.clone(), phase, speed: 0.3 + r() * 0.4 },
        update: (p, dt) => {
          const t = this.time * p.data.speed + p.data.phase;
          p.pos.set(
            p.data.base.x + Math.sin(t * 0.7) * 1.6 + Math.sin(t * 1.9) * 0.3,
            p.data.base.y + Math.sin(t * 0.9) * 0.5,
            p.data.base.z + Math.cos(t * 0.6) * 1.6
          );
          const blink = Math.max(0, Math.sin(t * 2.1 + Math.sin(t * 0.37) * 3));
          p.alpha = p.alphaEnd = 0.08 + blink ** 3;
        },
      });
    }
    this.group.add(this.fireflies.mesh);
  }

  /** Il sole e l'ombra seguono il centro dell'azione (ombre nitide dove serve). */
  focus(pos) {
    this.sun.target.position.set(pos.x, 0, pos.z - 6);
    this.sun.position.copy(this.sunDir).multiplyScalar(60).add(this.sun.target.position);
  }

  update(dt) {
    this.time += dt;
    this.shaftMat.uniforms.uTime.value = this.time;
    const before = this.fog.particles.length;
    this.fog.update(dt);
    const gf = this.def.groundFog;
    for (let i = this.fog.particles.length; i < before; i++) this._spawnFog(this.fogColor, gf, false);
    this.fireflies.update(dt);
  }
}
