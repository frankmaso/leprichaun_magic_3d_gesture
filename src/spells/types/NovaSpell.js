import * as THREE from 'three';
import { BaseSpell } from './BaseSpell.js';
import { triggerGust } from '../../world/Wind.js';

/** Esplosione ad area: anello di luce che si espande, onda d'urto, lunga ricarica. */
export class NovaSpell extends BaseSpell {
  constructor(def, world, system) {
    super(def, world, system);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(...def.color) }, uT: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition-wp.xyz); gl_Position = projectionMatrix*viewMatrix*wp; }',
      fragmentShader: 'uniform vec3 uColor; uniform float uT; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0-abs(dot(normalize(vN),vV)),3.0); float a = f*(1.0-uT); gl_FragColor = vec4(uColor*2.2*f + vec3(0.6)*f*(1.0-uT), a); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), this.mat);
    this.sphere.visible = false;
    this.sphere.renderOrder = 25;
    world.scene.add(this.sphere);
    const ringMat = new THREE.MeshBasicMaterial({ map: world.sprites.ring, color: new THREE.Color(...this.hdr(4)), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    world.scene.add(this.ring);
    this.t = 1;
  }

  handle(phase) {
    if (phase !== 'fire' || !this.canCast()) return;
    const w = this.world;
    const d = this.def;
    this.pay();
    this.startCooldown();
    this.t = 0;
    const c = this.alf.position.clone().add(new THREE.Vector3(0, 0.8, 0));
    this.center = c;
    this.announce({ x: 0.5, y: 0.4 });
    w.post.shock(c, { maxRadius: 0.9, amplitude: 0.12, speed: 1.1 });
    w.camera.shake(0.7);
    w.camera.kick(1);
    w.lights.request({ pos: c, color: d.color, intensity: 220, distance: 30, life: 0.9 });
    triggerGust(this.alf.position, w.cameraForward());
    for (const e of w.enemies) {
      if (!e.targetable) continue;
      const rel = e.position.clone().sub(this.alf.position).setY(0);
      const dist = rel.length();
      if (dist > d.radius + e.radius) continue;
      const k = 1 - dist / (d.radius + e.radius) * 0.6;
      e.damage(d.damage * k, this.alf.position, 'nova');
      e.push(rel.normalize().multiplyScalar(d.knockback * k), 'nova');
    }
    for (const r of w.rocks) {
      const rel = r.position.clone().sub(this.alf.position);
      if (rel.length() < d.radius && r.state !== 'held') {
        r.velocity.add(rel.setY(0).normalize().multiplyScalar(8)).add(new THREE.Vector3(0, 5, 0));
        r.state = 'flying';
        r.hitSet = new Set();
      }
    }
    const q = w.quality.particles;
    w.fx.glow.burst(Math.round(220 * q + 40), () => {
      const a = Math.random() * Math.PI * 2;
      const up = Math.random() * 0.5;
      const v = new THREE.Vector3(Math.cos(a), up, Math.sin(a)).multiplyScalar(10 + Math.random() * 8);
      return { pos: c.clone(), vel: v, life: 0.8 + Math.random() * 0.8, size: 0.12, sizeEnd: 0, color: this.hdr(4), colorEnd: [2, 2, 2.5], drag: 2.5 };
    });
    w.fx.smoke.burst(Math.round(30 * q + 8), () => {
      const a = Math.random() * Math.PI * 2;
      return { pos: this.alf.position.clone().add(new THREE.Vector3(0, 0.2, 0)), vel: new THREE.Vector3(Math.cos(a), 0.1, Math.sin(a)).multiplyScalar(8), life: 1.6, size: 0.8, sizeEnd: 3, color: [0.3, 0.25, 0.3], alpha: 0.35, drag: 2.2 };
    });
  }

  update(dt) {
    super.update(dt);
    if (this.t >= 1) {
      this.sphere.visible = this.ring.visible = false;
      return;
    }
    this.t = Math.min(1, this.t + dt / 0.7);
    const e = 1 - Math.pow(1 - this.t, 3);
    const R = this.def.radius * e;
    this.sphere.visible = this.ring.visible = true;
    this.sphere.position.copy(this.center);
    this.sphere.scale.setScalar(Math.max(0.1, R));
    this.mat.uniforms.uT.value = this.t;
    this.ring.position.copy(this.alf.position).add(new THREE.Vector3(0, 0.15, 0));
    this.ring.scale.setScalar(Math.max(0.1, R * 1.1));
    this.ring.material.opacity = 1 - this.t;
  }
}
