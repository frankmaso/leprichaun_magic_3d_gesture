import * as THREE from 'three';
import { BaseSpell } from './BaseSpell.js';

/** Scudo di luce: dura finché tieni la posa (o il tasto). Respinge le ombre. */
export class ShieldSpell extends BaseSpell {
  constructor(def, world, system) {
    super(def, world, system);
    const col = new THREE.Color(...def.color);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uColor: { value: col }, uAlpha: { value: 0 }, uHit: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          vP = position;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * normal);
          vV = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uColor; uniform float uAlpha; uniform float uHit;
        varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          float f = pow(1.0 - abs(dot(normalize(vN), vV)), 2.5);
          // Treccia luminosa e increspatura che si propaga dal bordo.
          vec3 p = normalize(vP);
          float a = atan(p.z, p.x);
          float hex = abs(sin(a * 12.0 + p.y * 6.0)) * abs(sin(a * 12.0 - p.y * 6.0 + 1.0));
          float grid = smoothstep(0.92, 1.0, hex);
          float braid = abs(p.y - 0.34) - 0.045 * sin(a * 12.0 + uTime);
          float band = 1.0 - smoothstep(0.004, 0.018, abs(braid));
          float wave = abs(p.y - (1.0 - uHit));
          band += uHit * 1.6 * (1.0 - smoothstep(0.01, 0.1, wave));
          float i = f * 1.1 + grid * 0.25 + band * 0.86 + uHit * 0.72;
          gl_FragColor = vec4(uColor * i * 0.9, i * uAlpha * 0.8);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(def.radius, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.62), this.mat);
    this.mesh.visible = false;
    this.mesh.renderOrder = 20;
    world.scene.add(this.mesh);
    this.alpha = 0;
    this.time = 0;
    world.events.on('shield:blocked', () => { this.mat.uniforms.uHit.value = 1; });
  }

  handle(phase) {
    if (phase === 'start') {
      if (this.active || !this.canCast(this.def.minMana)) return;
      this.active = true;
      this.pay(this.def.minMana * 0.5);
      this.alf.bothArms(true);
      this.light = this.world.lights.request({ pos: this.alf.position, color: this.def.color, intensity: 10, distance: 8, life: Infinity, follow: this.alf.root, fade: false });
      this.loop = this.world.audio?.loop('shieldLoop');
      this.announce();
    } else if (phase === 'end' || phase === 'cancel') {
      this._stop();
    }
  }

  _stop() {
    if (!this.active) return;
    this.active = false;
    this.alf.bothArms(false);
    if (this.light) this.light.dead = true;
    this.loop?.stop();
    this.loop = null;
    this.startCooldown();
  }

  update(dt) {
    super.update(dt);
    this.time += dt;
    const w = this.world;
    this.alpha += ((this.active ? 1 : 0) - this.alpha) * Math.min(1, dt * 8);
    this.mesh.visible = this.alpha > 0.01;
    if (!this.mesh.visible) return;
    this.mesh.position.copy(this.alf.position).add(new THREE.Vector3(0, -0.15, 0));
    this.mesh.scale.setScalar(0.85 + this.alpha * 0.15 + Math.sin(this.time * 3) * 0.01);
    this.mat.uniforms.uTime.value = this.time;
    this.mat.uniforms.uAlpha.value = this.alpha;
    this.mat.uniforms.uHit.value = Math.max(0, this.mat.uniforms.uHit.value - dt * 3);
    if (!this.active) return;
    this.alf.mana -= this.def.manaPerSecond * dt;
    if (this.alf.mana <= 0) { this.alf.mana = 0; this._stop(); return; }
    // scintille che salgono lungo la cupola
    if (Math.random() < dt * 30 * w.quality.particles) {
      const a = Math.random() * Math.PI * 2;
      const r = this.def.radius;
      w.fx.glow.spawn({
        pos: this.alf.position.clone().add(new THREE.Vector3(Math.cos(a) * r, 0.1, Math.sin(a) * r)),
        vel: new THREE.Vector3(-Math.cos(a) * 0.4, 1.2, -Math.sin(a) * 0.4), life: 1.2, size: 0.06, sizeEnd: 0, color: this.hdr(3),
      });
    }
    // respinge chi tocca la cupola
    for (const e of w.enemies) {
      if (!e.targetable) continue;
      const d = e.position.clone().sub(this.alf.position).setY(0);
      const l = d.length();
      if (l < this.def.radius + e.radius) {
        e.push(d.normalize().multiplyScalar(this.def.repel * dt * 10), 'shield');
      }
    }
  }
}
