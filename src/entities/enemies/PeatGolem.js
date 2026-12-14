import * as THREE from 'three';
import { Creature } from './Creature.js';
import { mulberry32, fbm } from '../../core/math.js';
import { rockGeometry } from '../../world/Vegetation.js';

/**
 * GIGANTE DI TORBA — ammasso di torba bagnata, muschio e pietre, con funghi
 * luminosi e un nucleo acceso in una crepa del petto.
 * - Corazza pesante: colpi e vento lo scalfiscono appena.
 * - Da lontano LANCIA ZOLLE di fango ad arco: lo SCUDO le para, il VENTO le
 *   rimanda indietro (lo colpiscono e lo scoprono).
 * - Da vicino prepara lo SCHIANTO a terra: dopo, resta piantato e scoperto.
 */

function lumpGeometry(seed, r, detail = 3) {
  const rand = mulberry32(seed);
  const geo = new THREE.IcosahedronGeometry(r, detail);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const off = rand() * 100;
  const colors = [];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    const h = fbm(n.x * 2.2 + off, n.y * 2.2 + n.z * 1.7, 4, seed);
    v.multiplyScalar(1 + (h - 0.5) * 0.45);
    pos.setXYZ(i, v.x, v.y, v.z);
    // muschio in alto, torba scura sotto
    const moss = THREE.MathUtils.smoothstep(n.y + (h - 0.5) * 0.8, 0.15, 0.6);
    colors.push(0.16 + moss * 0.08, 0.12 + moss * 0.2, 0.08 + moss * 0.04);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

let peatMat = null;
function peatMaterial() {
  if (peatMat) return peatMat;
  peatMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, emissive: new THREE.Color(0, 0, 0) });
  return peatMat;
}

export class PeatGolem extends Creature {
  _build() {
    const H = this.def.height ?? 3;
    const s = H / 3;
    const mat = peatMaterial().clone();
    this.mat = mat;
    const add = (geo, x, y, z, parent = this.root) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x * s, y * s, z * s);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    this.body = new THREE.Group();
    this.root.add(this.body);
    add(lumpGeometry(this.id * 7 + 1, 1.0 * s), 0, 1.25, 0, this.body).scale.set(1.15, 1.05, 0.95);
    add(lumpGeometry(this.id * 7 + 2, 0.75 * s), 0, 2.05, 0.15, this.body).scale.set(1.2, 0.8, 1);
    add(lumpGeometry(this.id * 7 + 3, 0.42 * s), 0, 2.6, 0.45, this.body);
    for (const side of [-1, 1]) add(lumpGeometry(this.id * 7 + 4 + side, 0.5 * s), side * 0.5, 0.35, 0, this.body).scale.set(1, 0.9, 1.1);
    // pietre incastrate
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6a6860, roughness: 0.9 });
    const rand = mulberry32(this.id * 31 + 5);
    for (let i = 0; i < 6; i++) {
      const a = rand() * Math.PI * 2;
      const st = new THREE.Mesh(rockGeometry(this.id * 13 + i, 0.18 * s + rand() * 0.15 * s, 1), stoneMat);
      st.position.set(Math.sin(a) * 0.95 * s, (0.9 + rand() * 1.3) * s, Math.cos(a) * 0.8 * s);
      st.castShadow = true;
      this.body.add(st);
    }
    // braccia: catene di zolle
    this.arms = [-1, 1].map((side) => {
      const g = new THREE.Group();
      g.position.set(side * 1.0 * s, 2.15 * s, 0.1 * s);
      add(lumpGeometry(this.id * 7 + 10 + side, 0.42 * s), side * 0.15, -0.35, 0, g);
      add(lumpGeometry(this.id * 7 + 12 + side, 0.36 * s), side * 0.25, -0.95, 0.1, g);
      add(lumpGeometry(this.id * 7 + 14 + side, 0.48 * s), side * 0.3, -1.55, 0.2, g);
      this.body.add(g);
      return g;
    });
    // funghi luminosi e nucleo
    const glow = new THREE.Color(...(this.def.color ?? [0.5, 1, 0.4]));
    this.fungi = new THREE.Mesh(new THREE.SphereGeometry(0.05 * s, 6, 4), new THREE.MeshBasicMaterial({ color: glow.clone().multiplyScalar(3) }));
    const fungiGroup = new THREE.Group();
    for (let i = 0; i < 18; i++) {
      const a = rand() * Math.PI * 2;
      const f = this.fungi.clone();
      f.position.set(Math.sin(a) * (0.9 + rand() * 0.2) * s, (0.6 + rand() * 1.8) * s, Math.cos(a) * (0.8 + rand() * 0.2) * s);
      f.scale.setScalar(0.6 + rand());
      fungiGroup.add(f);
    }
    this.body.add(fungiGroup);
    this.core = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.world.sprites.soft, color: glow.clone().multiplyScalar(4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.4 }));
    this.core.position.set(0, 1.55 * s, 0.95 * s);
    this.core.scale.setScalar(0.7 * s);
    this.body.add(this.core);
    this.eyes = [-1, 1].map((side) => {
      const e = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.world.sprites.soft, color: glow.clone().multiplyScalar(6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      e.scale.setScalar(0.16 * s);
      e.position.set(side * 0.15 * s, 2.65 * s, 0.85 * s);
      this.body.add(e);
      return e;
    });
    this.coreAt = { position: new THREE.Vector3() };
    this.light = this.world.lights.request({ pos: this.position, color: this.def.color, intensity: 0, distance: 6, life: Infinity, follow: this.coreAt, fade: false });
    this.clods = [];
    this.attackTimer = this.def.attackCooldown * 0.6;
    this.root.scale.setScalar(0.01);
    this._offGust = this.world.events.on('gust', (g) => this._onGust(g));
  }

  center(out = new THREE.Vector3()) {
    if (this.spriteVis) return super.center(out);
    return this.core.getWorldPosition(out);
  }

  _emerge(k) {
    // sale dalla palude
    const e = THREE.MathUtils.smoothstep(k, 0.2, 1);
    this.root.scale.setScalar(Math.max(0.01, 0.5 + e * 0.5));
    this.hover = -(1 - e) * (this.def.height ?? 3);
    if (Math.random() < 0.4) {
      this.world.fx.smoke.spawn({ pos: this.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, 0.1, (Math.random() - 0.5) * 2)), vel: new THREE.Vector3(0, 0.4, 0), life: 1.5, size: 0.6, sizeEnd: 1.6, color: [0.08, 0.07, 0.05], alpha: 0.6 });
    }
  }

  _think(dt, ctx) {
    const d = this.def;
    const w = this.world;
    this.attackTimer -= dt;
    switch (this.state) {
      case 'approach': {
        const near = ctx.dist < d.slamRange;
        this.steer(ctx, dt, { keep: near ? 0 : d.throwRange * 0.7, sway: 0.2 });
        if (this.attackTimer <= 0) {
          if (near) {
            this.setState('slamWindup');
            w.audio?.play('enemyWindup', { pos: this.position });
          } else if (ctx.dist < d.throwRange) {
            this.setState('throwWindup');
          }
        }
        if (!near && ctx.dist < d.slamRange + 1.5) this.steer(ctx, dt, { keep: 0, speed: d.speed * 0.5 });
        break;
      }
      case 'throwWindup': {
        if (this.stateTime > d.throwWindup) {
          this._throw(ctx);
          this.setState('recover');
        }
        break;
      }
      case 'slamWindup': {
        if (this.stateTime > d.slamWindup) this._slam(ctx);
        break;
      }
      case 'stuck': {
        if (this.stateTime > d.stuckTime) this.setState('recover');
        break;
      }
      case 'recover': {
        if (this.stateTime > 0.8) {
          this.attackTimer = d.attackCooldown;
          this.setState('approach');
        }
        break;
      }
    }
  }

  _hand() {
    return this.arms[1].children[2].getWorldPosition(new THREE.Vector3());
  }

  _throw(ctx) {
    const w = this.world;
    w.audio?.play('mudThrow', { pos: this.position });
    const from = this._hand();
    const hp = ctx.hero.position;
    // mira dove sarà l'eroe (camminando)
    const lead = ctx.hero.moving ? ctx.hero.forward().multiplyScalar(ctx.hero.speed * 0.8) : new THREE.Vector3();
    const to = hp.clone().add(lead).setY(hp.y + 0.9);
    const T = this.def.clodTime ?? 1.5;
    const g = 9;
    const vel = to.clone().sub(from).divideScalar(T);
    vel.y += 0.5 * g * T;
    const mesh = new THREE.Mesh(lumpGeometry(Math.floor(Math.random() * 1000), 0.32, 2), this.mat);
    mesh.castShadow = true;
    mesh.position.copy(from);
    w.scene.add(mesh);
    this.clods.push({ mesh, vel, g, age: 0, reflected: false });
  }

  _onGust({ origin, dir, range, arc }) {
    for (const c of this.clods) {
      if (c.reflected) continue;
      const rel = c.mesh.position.clone().sub(origin);
      const dist = rel.length();
      rel.setY(0).normalize();
      if (dist < range + 2 && rel.angleTo(dir) < arc + 0.3) {
        // rimandata al mittente
        c.reflected = true;
        const to = this.center();
        const T = 0.9;
        c.vel.copy(to.sub(c.mesh.position).divideScalar(T));
        c.vel.y += 0.5 * c.g * T;
        c.age = 0;
        this.world.events.emit('enemy:deflected', { enemy: this });
      }
    }
  }

  _splat(pos, big = 1) {
    const w = this.world;
    w.audio?.play('splat', { pos });
    w.fx.smoke.burst(10, () => ({ pos: pos.clone(), vel: new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 2.5, (Math.random() - 0.5) * 4), life: 0.8, size: 0.25 * big, sizeEnd: 0.5 * big, color: [0.12, 0.09, 0.05], alpha: 0.85, gravity: 6, drag: 1 }));
  }

  _updateClods(dt) {
    const w = this.world;
    const hero = w.alf.position.clone().setY(w.alf.position.y + 0.9);
    this.clods = this.clods.filter((c) => {
      c.age += dt;
      c.vel.y -= c.g * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += dt * 4;
      c.mesh.rotation.z += dt * 3;
      const p = c.mesh.position;
      let done = false;
      if (c.reflected) {
        if (this.alive && this.state !== 'dying' && p.distanceTo(this.center()) < 1.3) {
          this.makeVulnerable(this.def.stuckTime);
          this.stun = 1.0;
          this.damage(this.def.reflectDamage ?? 30, p, 'reflect');
          this._splat(p, 1.5);
          done = true;
        }
      } else if (p.distanceTo(hero) < 0.9) {
        this.hitHero(this.def.damage, { shake: 0.45 });
        this._splat(p);
        done = true;
      }
      const ground = w.terrain.heightAt(p.x, p.z);
      if (!done && (p.y < ground || c.age > 4)) {
        this._splat(p.setY(Math.max(p.y, ground)), 0.8);
        done = true;
      }
      if (done) {
        w.scene.remove(c.mesh);
        c.mesh.geometry.dispose();
      }
      return !done;
    });
  }

  _slam(ctx) {
    const w = this.world;
    this.setState('stuck');
    w.audio?.play('slam', { pos: this.position });
    w.camera.shake(0.6);
    const at = this.position.clone().addScaledVector(ctx.toHero, 1.6 * (this.def.height / 3));
    w.post?.shock?.(at, { strength: 0.6 });
    this._splat(at.setY(at.y + 0.2), 2.2);
    if (ctx.dist < this.def.slamRange + 0.8) this.hitHero(this.def.slamDamage, { shake: 0.8 });
    this.makeVulnerable(this.def.stuckTime);
  }

  _updateVisual(dt, ctx) {
    const t = this.time;
    this._updateClods(dt);
    const tw = this.state === 'throwWindup' ? Math.min(1, this.stateTime / this.def.throwWindup) : 0;
    const sw = this.state === 'slamWindup' ? Math.min(1, this.stateTime / this.def.slamWindup) : 0;
    const stuck = this.state === 'stuck' ? 1 : 0;
    // braccio destro indietro per il lancio; entrambi in alto per lo schianto
    this.arms[1].rotation.x = -tw * 2.4 - sw * 2.6 + stuck * 1.1 + Math.sin(t * 1.4) * 0.05;
    this.arms[0].rotation.x = -sw * 2.6 + stuck * 1.1 + Math.sin(t * 1.4 + 1) * 0.05;
    this.body.rotation.x = -sw * 0.18 + stuck * 0.35 + Math.sin(t * 0.8) * 0.02;
    this.body.position.y = this.state === 'approach' ? Math.abs(Math.sin(t * 2.2)) * 0.05 : 0;
    const exposed = this.vulnerable > 0 ? 1 : 0;
    const pulse = 0.5 + 0.5 * Math.sin(t * (exposed ? 9 : 2.5));
    this.core.material.opacity = 0.25 + exposed * 0.65 + pulse * 0.15 + this.hitFlash * 0.4;
    this.core.scale.setScalar((0.55 + exposed * 0.5 + tw * 0.2) * (this.def.height / 3));
    this.mat.emissive.setRGB(this.hitFlash * 0.4, this.hitFlash * 0.35, this.hitFlash * 0.25);
    this.eyes.forEach((e) => { e.material.opacity = 0.7 + sw * 0.3 + pulse * 0.1; });
    this.center(this.coreAt.position);
    this.light.intensity = (this.state === 'dying' ? 0 : 1.5 + exposed * 7 + sw * 4) * (this.def.sprite?.lightScale ?? 1);
    // nel lancio, una zolla si forma nella mano
    if (tw > 0 && Math.random() < dt * 20) {
      const h = this._hand();
      this.world.fx.smoke.spawn({ pos: h, vel: new THREE.Vector3(0, -0.3, 0), life: 0.5, size: 0.2, sizeEnd: 0.1, color: [0.1, 0.08, 0.05], alpha: 0.7 });
    }
  }

  _dying(k) {
    this.hover = -k * 1.5;
    this.root.scale.setScalar(Math.max(0.01, 1 - k * 0.4));
    if (Math.random() < 0.5) this._splat(this.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, 0.5, (Math.random() - 0.5) * 2)), 1.2);
  }

  _onDestroy() {
    this.light.dead = true;
    this._offGust?.();
    for (const c of this.clods) this.world.scene.remove(c.mesh);
    this.clods = [];
  }
}
