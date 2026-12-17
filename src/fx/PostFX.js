import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode,
  VignetteEffect, NoiseEffect, BlendFunction, ShockWaveEffect, Effect, EffectAttribute,
} from 'postprocessing';

/**
 * Resa "pittorica" opzionale: filtro di Kuwahara (pennellate piatte),
 * leggera posterizzazione e trama della carta.
 */
const PAINTERLY_FRAG = /* glsl */ `
uniform float strength;
uniform float levels;
vec3 sampleQ(vec2 uv, vec2 dir, out vec3 var) {
  vec3 sum = vec3(0.0); vec3 sq = vec3(0.0);
  for (int x = 0; x <= 2; x++) {
    for (int y = 0; y <= 2; y++) {
      vec3 c = texture2D(inputBuffer, uv + vec2(float(x) * dir.x, float(y) * dir.y) * texelSize * 1.6).rgb;
      sum += c; sq += c * c;
    }
  }
  vec3 m = sum / 9.0;
  var = abs(sq / 9.0 - m * m);
  return m;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 v0, v1, v2, v3;
  vec3 m0 = sampleQ(uv, vec2(-1.0, -1.0), v0);
  vec3 m1 = sampleQ(uv, vec2( 1.0, -1.0), v1);
  vec3 m2 = sampleQ(uv, vec2(-1.0,  1.0), v2);
  vec3 m3 = sampleQ(uv, vec2( 1.0,  1.0), v3);
  float s0 = v0.r + v0.g + v0.b, s1 = v1.r + v1.g + v1.b, s2 = v2.r + v2.g + v2.b, s3 = v3.r + v3.g + v3.b;
  vec3 col = m0; float best = s0;
  if (s1 < best) { best = s1; col = m1; }
  if (s2 < best) { best = s2; col = m2; }
  if (s3 < best) { best = s3; col = m3; }
  col = mix(col, floor(col * levels + 0.5) / levels, 0.35);
  // trama della carta
  float paper = hash(floor(uv * resolution / 2.0)) * 0.06 - 0.03;
  col += paper;
  outputColor = vec4(mix(inputColor.rgb, col, strength), inputColor.a);
}`;

class PainterlyEffect extends Effect {
  constructor() {
    super('PainterlyEffect', PAINTERLY_FRAG, {
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map([
        ['strength', new THREE.Uniform(1)],
        ['levels', new THREE.Uniform(9)],
      ]),
    });
  }
}

export class PostFX {
  constructor(renderer, scene, camera, quality) {
    this.renderer = renderer;
    this.composer = new EffectComposer(renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: quality.smaa ? 4 : 0,
    });
    this.composer.addPass(new RenderPass(scene, camera));

    this.shockwave = new ShockWaveEffect(camera, new THREE.Vector3(), { speed: 1.4, maxRadius: 0.6, waveSize: 0.25, amplitude: 0.06 });
    this.shockPass = new EffectPass(camera, this.shockwave);
    this.shockPass.enabled = false;
    this.composer.addPass(this.shockPass);

    this.bloom = new BloomEffect({
      luminanceThreshold: 0.85,
      luminanceSmoothing: 0.25,
      intensity: 1.05,
      mipmapBlur: true,
      radius: 0.75,
      resolutionScale: quality.bloomResolution,
    });
    this.vignette = new VignetteEffect({ offset: 0.28, darkness: 0.62 });
    this.noise = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    this.noise.blendMode.opacity.value = 0.045;
    this.toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    this.mainPass = new EffectPass(camera, this.bloom, this.toneMapping, this.vignette, this.noise);
    this.composer.addPass(this.mainPass);

    this.painterly = new PainterlyEffect();
    this.painterPass = new EffectPass(camera, this.painterly);
    this.composer.addPass(this.painterPass);
    this.setPainterly(false);
    this._shockTime = 0;
    this.applyQuality(quality);
  }

  applyQuality(q) {
    this.bloom.resolution.scale = q.bloomResolution;
    this.noise.blendMode.opacity.value = q.noise ? 0.11 : 0;
    this.composer.multisampling = q.smaa ? 4 : 0;
  }

  setExposure(e) {
    this.renderer.toneMappingExposure = e;
  }

  setPainterly(on) {
    // EffectComposer manda a schermo solo l'ultimo passaggio: lo spostiamo a mano.
    this.painterPass.enabled = on;
    this.painterPass.renderToScreen = on;
    this.mainPass.renderToScreen = !on;
  }

  /** Onda di distorsione da un punto del mondo. */
  shock(pos, { maxRadius = 0.6, amplitude = 0.06, speed = 1.4 } = {}) {
    this.shockwave.position.copy(pos);
    this.shockwave.maxRadius = maxRadius;
    this.shockwave.amplitude = amplitude;
    this.shockwave.speed = speed;
    this.shockwave.explode();
    this.shockPass.enabled = true;
    this._shockTime = 1.5 / speed + 0.2;
  }

  setSize(w, h) {
    this.composer.setSize(w, h);
  }

  render(dt) {
    if (this._shockTime > 0) {
      this._shockTime -= dt;
      if (this._shockTime <= 0) this.shockPass.enabled = false;
    }
    this.composer.render(dt);
  }
}
