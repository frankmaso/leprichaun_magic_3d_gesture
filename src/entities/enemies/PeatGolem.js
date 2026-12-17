import * as THREE from 'three';
import { Creature } from './Creature.js';
import { mulberry32, fbm } from '../../core/math.js';
import { groundImpact } from '../../world/Wind.js';
import { PeatRig } from './PeatRig.js';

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
    this.mat = peatMaterial().clone();
    this.rig = new PeatRig(this);
    this.held = new THREE.Mesh(lumpGeometry(this.id, 0.32, 2), this.mat);
    this.held.position.set(0, -0.29, 0.28);
    this.held.visible = false;
    this.rig.limbs[1].hand.add(this.held);
    this.coreAt = { position: new THREE.Vector3() };
    this.light = this.world.lights.request({ pos: this.position, color: this.def.color, intensity: 0, distance: 6, life: Infinity, follow: this.coreAt, fade: false });
    this.clods = [];
    this.closing = false;
    this.attackTimer = this.def.attackCooldown * 0.6;
    this.root.scale.setScalar(0.01);
    this._offGust = this.world.events.on('gust', (g) => this._onGust(g));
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

  update(dt) {
    // I proiettili in volo avanzano prima di staccare la nuova zolla.
    this.rig.updateDebris(dt);
    this._updateClods(dt);
    super.update(dt);
  }

  _think(dt, ctx) {
    const d = this.def;
    const w = this.world;
    this.attackTimer -= dt;
    switch (this.state) {
      case 'approach': {
        const near = ctx.dist < d.slamRange;
        // Dopo la prima zolla avanza fino a portata di pugno.
        const keep = this.closing || near ? d.slamRange * 0.63 : d.throwRange * 0.7;
        this.steer(ctx, dt, { keep, sway: 0.2 });
        if (this.attackTimer <= 0) {
          if (near) {
            this.setState('slamWindup');
            w.audio?.play('enemyWindup', { pos: this.position });
          } else if (ctx.dist < d.throwRange) {
            this.setState('throwWindup');
          }
        }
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
    return this.held.getWorldPosition(new THREE.Vector3());
  }

  _throw(ctx) {
    const w = this.world;
    w.audio?.play('mudThrow', { pos: this.position });
    this.rig.update(this, 0);
    this.closing = true;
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
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.position.y -= 0.5 * c.g * dt * dt;
      c.vel.y -= c.g * dt;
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
    this.rig.update(this, 0);
    this.setState('stuck');
    w.audio?.play('slam', { pos: this.position });
    w.camera.shake(0.6);
    const at = new THREE.Vector3();
    for (const { hand } of this.rig.limbs) {
      const fist = hand.getWorldPosition(new THREE.Vector3());
      fist.y = w.terrain.heightAt(fist.x, fist.z) + 0.08;
      this._splat(fist, 1.4);
      at.addScaledVector(fist, 0.5);
    }
    this.rig.scatter(at);
    groundImpact(at);
    w.post?.shock?.(at, { maxRadius: 0.6, amplitude: 0.065, speed: 1.45 });
    w.fx.smoke.burst(18, () => ({ pos: at.clone(), vel: new THREE.Vector3(Math.random() * 6 - 3, 2, Math.random() * 6 - 3),
      life: 0.85, size: 0.3, sizeEnd: 1.2, color: [0.2, 0.16, 0.11], gravity: 3, alpha: 0.52 }));
    if (ctx.dist < this.def.slamRange + 0.8) this.hitHero(this.def.slamDamage, { shake: 0.8 });
    this.makeVulnerable(this.def.stuckTime);
  }

  _updateVisual(dt) {
    this.rig.update(this, dt);
    const tw = this.state === 'throwWindup' ? this.anticipation() : 0;
    const sw = this.state === 'slamWindup' ? this.anticipation() : 0;
    const exposed = this.vulnerable > 0 ? 1 : 0;
    this.held.visible = tw > 0;
    this.held.scale.setScalar(Math.min(1, tw * 3));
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
    this.rig.dispose();
    for (const c of this.clods) {
      this.world.scene.remove(c.mesh);
      c.mesh.geometry.dispose();
    }
    this.clods = [];
  }
}
