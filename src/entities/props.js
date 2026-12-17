import * as THREE from 'three';
import { rockGeometry, materials } from '../world/Vegetation.js';
import { RUNE_GLYPHS } from '../ui/HandOverlay.js';

/**
 * Oggetti interattivi: rocce sollevabili, pietre runiche (pedane),
 * lanterna da accendere, sigillo del sentiero.
 */

let rockSeed = 500;

export class LiftableRock {
  constructor(def, world) {
    this.id = def.id;
    this.world = world;
    this.radius = def.size ?? 0.6;
    this.mass = this.radius * 3;
    const { rockMat } = materials();
    this.mat = rockMat.clone();
    this.mat.emissive = new THREE.Color(0, 0, 0);
    this.mesh = new THREE.Mesh(rockGeometry(rockSeed++, this.radius, 2), this.mat);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.position = new THREE.Vector3(def.x, 0, def.z);
    this.position.y = world.terrain.heightAt(def.x, def.z) + this.radius * 0.6;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.set(Math.random(), Math.random() * 6, 0);
    this.velocity = new THREE.Vector3();
    this.angular = new THREE.Vector3();
    this.state = 'rest'; // rest | held | flying
    this.glow = 0;
    this.alive = true;
    world.scene.add(this.mesh);
  }

  center(out = new THREE.Vector3()) {
    return out.copy(this.position);
  }

  grab() {
    this.state = 'held';
    this.velocity.set(0, 0, 0);
  }

  throw(vel) {
    this.state = 'flying';
    this.velocity.copy(vel);
    this.angular.set(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3);
    this.hitSet = new Set();
  }

  drop() {
    this.state = 'flying';
    this.hitSet = new Set();
  }

  update(dt) {
    const w = this.world;
    const ground = w.terrain.heightAt(this.position.x, this.position.z) + this.radius * 0.6;
    if (this.locked) {
      // appoggiata su una pietra runica: resta lì (niente prese, spinte o esplosioni)
      this.velocity.set(0, 0, 0);
      this.state = 'rest';
      this.position.y = ground;
      this.glow = Math.max(0, this.glow - dt * 1.5);
      this.mat.emissive.setRGB(0.25 * this.glow, 0.7 * this.glow, 0.9 * this.glow);
      this.mesh.position.copy(this.position);
      return;
    }
    if (this.state === 'held') {
      this.glow = Math.min(1, this.glow + dt * 4);
      this.mesh.rotation.y += dt * 0.8;
      this.mesh.rotation.x += dt * 0.3;
    } else {
      this.glow = Math.max(0, this.glow - dt * 1.5);
      if (this.state === 'flying' || this.position.y > ground + 0.01 || this.velocity.lengthSq() > 0.01) {
        this.velocity.y -= 18 * dt;
        this.position.addScaledVector(this.velocity, dt);
        this.mesh.rotation.x += this.angular.x * dt;
        this.mesh.rotation.z += this.angular.z * dt;
        if (this.position.y <= ground) {
          this.position.y = ground;
          const speed = this.velocity.length();
          if (speed > 4) w.audio?.play('rockImpact', { pos: this.position, volume: Math.min(1, speed / 15) });
          if (speed > 6) {
            w.fx.smoke.burst(6, () => ({
              pos: this.position.clone(), vel: new THREE.Vector3((Math.random() - 0.5) * 2, Math.random(), (Math.random() - 0.5) * 2),
              life: 1.2, size: 0.4, sizeEnd: 1.2, color: [0.35, 0.3, 0.25], alpha: 0.4, drag: 2,
            }));
          }
          this.velocity.y = Math.abs(this.velocity.y) * 0.25;
          this.velocity.x *= 0.55;
          this.velocity.z *= 0.55;
          this.angular.multiplyScalar(0.6);
          if (this.velocity.lengthSq() < 0.3) {
            this.velocity.set(0, 0, 0);
            this.state = 'rest';
          }
        }
        // colpisce i nemici mentre vola
        if (this.state === 'flying') {
          const speed = this.velocity.length();
          for (const e of w.enemies) {
            if (!e.targetable || this.hitSet?.has(e)) continue;
            const d = e.center().distanceTo(this.position);
            if (d < e.radius + this.radius + 0.2 && speed > 3) {
              this.hitSet.add(e);
              e.damage(w.spells.def('telekinesis')?.damage ?? 30 * Math.min(1, speed / 15), this.position, 'rock');
              e.push(this.velocity.clone().setY(0).multiplyScalar(0.6 * this.mass), 'rock');
              this.velocity.multiplyScalar(0.35);
              w.camera.shake(0.2);
              w.audio?.play('rockImpact', { pos: this.position, volume: 1 });
            }
          }
          // lanterna e altri bersagli colpibili
          w.events.emit('projectile:move', { pos: this.position, radius: this.radius, kind: 'rock' });
        }
      }
      // bordo della radura
      const r = Math.hypot(this.position.x, this.position.z);
      if (r > 42) { this.position.x *= 42 / r; this.position.z *= 42 / r; this.velocity.x *= -0.3; this.velocity.z *= -0.3; }
    }
    this.mesh.position.copy(this.position);
    this.mat.emissive.setRGB(0.25 * this.glow, 0.7 * this.glow, 0.9 * this.glow);
    this.mat.emissiveIntensity = 1.5;
  }
}

export function runeTexture(glyphName, color = '#ffffff') {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = color;
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(128, 128, 110, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 16;
  ctx.beginPath();
  for (const stroke of RUNE_GLYPHS[glyphName] || RUNE_GLYPHS.default) {
    stroke.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(128 + x * 70, 128 + y * 70) : ctx.lineTo(128 + x * 70, 128 + y * 70)));
  }
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let beamTex = null;
/** Sfumatura verticale con striature: luminosa in basso, svanisce in alto. */
function beamTexture() {
  if (beamTex) return beamTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const x = c.getContext('2d');
  for (let i = 0; i < 64; i++) {
    const a = 0.55 + 0.45 * Math.sin(i * 0.7) * Math.sin(i * 0.23);
    const g = x.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.55, `rgba(255,255,255,${0.25 * a})`);
    g.addColorStop(1, `rgba(255,255,255,${0.9 * a})`);
    x.fillStyle = g;
    x.fillRect(i, 0, 1, 128);
  }
  beamTex = new THREE.CanvasTexture(c);
  beamTex.colorSpace = THREE.SRGBColorSpace;
  return beamTex;
}

export class RunePlate {
  constructor(def, world) {
    this.id = def.id;
    this.world = world;
    this.weighted = false;
    this.position = new THREE.Vector3(def.x, world.terrain.heightAt(def.x, def.z), def.z);
    const g = new THREE.Group();
    const { rockMat } = materials();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.15, 0.25, 24), rockMat);
    base.position.y = 0.08;
    base.receiveShadow = base.castShadow = true;
    g.add(base);
    this.runeMat = new THREE.MeshStandardMaterial({
      map: runeTexture(def.glyph), transparent: true, color: 0x222018, emissive: new THREE.Color(0.4, 0.8, 1.0),
      emissiveMap: runeTexture(def.glyph), emissiveIntensity: 0.25, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    });
    const rune = new THREE.Mesh(new THREE.CircleGeometry(0.9, 32), this.runeMat);
    rune.rotation.x = -Math.PI / 2;
    rune.position.y = 0.215;
    g.add(rune);
    // colonna di luce: si vede da lontano finché la pietra aspetta una roccia
    this.beamMat = new THREE.MeshBasicMaterial({
      map: beamTexture(), color: new THREE.Color(0.45, 0.85, 1.0), transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 5, 24, 1, true), this.beamMat);
    beam.position.y = 2.6;
    beam.renderOrder = 5;
    g.add(beam);
    this.beam = beam;
    g.position.copy(this.position);
    world.scene.add(g);
    this.group = g;
    this.light = null;
    this.pulse = 0;
    this.hover = false;
  }

  update(dt) {
    const w = this.world;
    const was = this.weighted;
    const near = (r) => Math.hypot(r.position.x - this.position.x, r.position.z - this.position.z);
    // aiuto: la roccia ferma più vicina (entro 3 m, lasciata o lanciata male)
    // scivola fino al centro della pietra
    let r = null;
    let rd = 3.0;
    for (const x of w.rocks) {
      if (x.state !== 'rest') continue;
      if (x.locked) { const d = near(x); if (d < rd) { rd = d; r = x; } continue; }
      const d = near(x);
      const taken = w.level.plates.some((p) => p !== this && p.weighted && Math.hypot(x.position.x - p.position.x, x.position.z - p.position.z) < 1.3);
      if (d < rd && !taken) { rd = d; r = x; }
    }
    if (r && rd > 0.25) {
      const k = Math.min(1, dt * 3);
      r.position.x += (this.position.x - r.position.x) * k;
      r.position.z += (this.position.z - r.position.z) * k;
      r.position.y = w.terrain.heightAt(r.position.x, r.position.z) + r.radius * 0.6;
      r.mesh.position.copy(r.position);
      r.glow = Math.max(r.glow, 0.6);
    }
    const resting = w.rocks.find((x) => x.state === 'rest' && near(x) < 1.3);
    this.weighted = !!resting;
    // la prima roccia che si ferma sulla pietra ci resta per sempre
    if (resting && rd <= 0.25) resting.locked = true;
    if (this.weighted && !was) {
      w.audio?.play('plateOn', { pos: this.position });
      this.light = w.lights.request({ pos: this.position.clone().add(new THREE.Vector3(0, 0.6, 0)), color: [0.4, 0.8, 1], intensity: 8, distance: 6, life: Infinity, fade: false });
      w.events.emit('puzzle:changed', { id: this.id });
    }
    if (!this.weighted && was) {
      if (this.light) this.light.dead = true;
      this.light = null;
      w.events.emit('puzzle:changed', { id: this.id });
    }
    this.pulse += dt;
    const target = this.weighted ? 3.5 : this.hover ? 1.6 + Math.sin(this.pulse * 10) * 0.4 : 0.25 + Math.sin(this.pulse * 2) * 0.12;
    this.runeMat.emissiveIntensity += (target - this.runeMat.emissiveIntensity) * Math.min(1, dt * 4);
    const beamTarget = this.weighted ? 0 : this.hover ? 0.95 : 0.45 + Math.sin(this.pulse * 2.2) * 0.15;
    this.beamMat.opacity += (beamTarget - this.beamMat.opacity) * Math.min(1, dt * 3);
    this.beam.visible = this.beamMat.opacity > 0.01;
    this.beam.rotation.y += dt * 0.4;
  }
}

export class Lantern {
  constructor(def, world) {
    this.id = def.id;
    this.world = world;
    this.lit = false;
    this.radius = 0.9;
    const y = world.terrain.heightAt(def.x, def.z) + (def.y ?? 1.2);
    this.position = new THREE.Vector3(def.x, y, def.z);
    const g = new THREE.Group();
    const frame = new THREE.MeshStandardMaterial({ color: 0x24201a, roughness: 0.5, metalness: 0.7 });
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.05, 8), frame));
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.18, 8), frame);
    top.position.y = 0.42;
    g.add(top);
    for (let i = 0; i < 4; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.36, 0.025), frame);
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      bar.position.set(Math.cos(a) * 0.15, 0.2, Math.sin(a) * 0.15);
      g.add(bar);
    }
    this.glassMat = new THREE.MeshStandardMaterial({ color: 0x302820, emissive: new THREE.Color(1, 0.55, 0.2), emissiveIntensity: 0, transparent: true, opacity: 0.8, roughness: 0.2 });
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.32, 8), this.glassMat);
    glass.position.y = 0.2;
    g.add(glass);
    g.position.copy(this.position);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    world.scene.add(g);
    this.group = g;
    this.targetable = true;
    this.alive = true;
    this.isPuzzleTarget = true;
    this.offProjectile = world.events.on('projectile:move', (p) => {
      if (!this.lit && p.kind === 'bolt' && p.pos.distanceTo(this.position) < this.radius + p.radius) this.light_();
    });
  }

  center(out = new THREE.Vector3()) {
    return out.copy(this.position).setY(this.position.y + 0.2);
  }

  damage() {
    this.light_();
  }

  push() {}

  light_() {
    if (this.lit) return;
    this.lit = true;
    this.targetable = false;
    const w = this.world;
    w.lights.request({ pos: this.center(), color: [1, 0.6, 0.25], intensity: 14, distance: 10, life: Infinity, fade: false });
    w.lights.request({ pos: this.center(), color: [1, 0.7, 0.35], intensity: 60, distance: 12, life: 0.8 });
    w.fx.glow.burst(40, () => ({
      pos: this.center(), vel: new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 3, (Math.random() - 0.5) * 3),
      life: 1.4, size: 0.1, sizeEnd: 0, color: [3, 1.6, 0.5], drag: 1.5,
    }));
    w.audio?.play('lanternLit', { pos: this.position });
    w.events.emit('puzzle:changed', { id: this.id });
  }

  update(dt) {
    const target = this.lit ? 5 + Math.sin(performance.now() * 0.011) * 0.6 : 0.04;
    this.glassMat.emissiveIntensity += (target - this.glassMat.emissiveIntensity) * Math.min(1, dt * 5);
  }
}

export class SealGate {
  constructor(def, world) {
    this.id = def.id;
    this.world = world;
    this.open = false;
    this.openT = 0;
    const g = new THREE.Group();
    const { rockMat } = materials();
    const y = world.terrain.heightAt(def.x, def.z);
    g.position.set(def.x, y, def.z);
    g.rotation.y = def.rotation ?? 0;
    for (const s of [-1, 1]) {
      const stone = new THREE.Mesh(new THREE.BoxGeometry(0.8, 4.2, 0.9, 2, 6, 2), rockMat);
      const p = stone.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - (p.getY(i) + 2.1) * 0.05) + Math.sin(i) * 0.03);
      stone.geometry.computeVertexNormals();
      stone.position.set(s * 2.1, 1.9, 0);
      stone.rotation.z = s * -0.04;
      stone.castShadow = stone.receiveShadow = true;
      g.add(stone);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.7, 1.0), rockMat);
    lintel.position.y = 4.15;
    lintel.castShadow = true;
    g.add(lintel);
    this.barrierMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uOpen: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uOpen; varying vec2 vUv;
        float filigree(float d) {
          float width = max(fwidth(d), 0.007);
          return 1.0 - smoothstep(0.0, width * 1.3, abs(d));
        }
        void main() {
          vec2 p = (vUv - 0.5) * vec2(2.0, 2.235);
          float r = length(p);
          float a = atan(p.y, p.x) + 0.09 * uTime;
          float braid = 0.52 + 0.20 * cos(3.0 * a);
          float rings = filigree(r - 0.84) + filigree(r - 0.79);
          float knot = filigree(abs(r - braid) - 0.032);
          float gems = filigree(abs(r - 0.815) + abs(sin(a * 6.0)) * 0.22 - 0.07);
          float halo = exp(-12.0 * abs(r - braid)) + exp(-15.0 * abs(r - 0.82));
          float pulse = 0.8 + 0.2 * sin(2.0 * uTime);
          vec3 light = vec3(0.13, 0.72, 0.85) * (rings * 0.7 + halo * 0.28 + knot);
          light += vec3(1.0, 0.59, 0.21) * (gems + 1.8 * exp(-12.0 * r));
          float fade = smoothstep(uOpen * 1.3 - 0.2, uOpen * 1.3, r);
          gl_FragColor = vec4(light, pulse * fade);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const barrier = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.8), this.barrierMat);
    barrier.position.y = 1.9;
    g.add(barrier);
    this.barrier = barrier;
    world.scene.add(g);
    this.group = g;
  }

  openGate() {
    if (this.open) return;
    this.open = true;
    const w = this.world;
    w.audio?.play('gateOpen', { pos: this.group.position });
    w.lights.request({ pos: this.group.position.clone().add(new THREE.Vector3(0, 2, 0)), color: [0.4, 0.8, 1], intensity: 50, distance: 14, life: 2 });
    w.fx.glow.burst(80, () => ({
      pos: this.group.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3.4, Math.random() * 3.8, 0)),
      vel: new THREE.Vector3((Math.random() - 0.5) * 1.5, 1 + Math.random() * 2, (Math.random() - 0.5) * 1.5),
      life: 2, size: 0.08, sizeEnd: 0, color: [0.8, 1.8, 3], drag: 0.8,
    }));
  }

  update(dt) {
    this.barrierMat.uniforms.uTime.value += dt;
    if (this.open && this.openT < 1) {
      this.openT = Math.min(1, this.openT + dt * 0.5);
      this.barrierMat.uniforms.uOpen.value = this.openT;
      if (this.openT >= 1) this.barrier.visible = false;
    }
  }
}

export const INTERACTIVE_TYPES = { rock: LiftableRock, runePlate: RunePlate, lantern: Lantern };
