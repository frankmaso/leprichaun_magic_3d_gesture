import * as THREE from 'three';
import { BaseSpell } from './BaseSpell.js';

/**
 * Telecinesi: pizzico per afferrare la roccia più vicina al punto indicato,
 * trascinamento, lancio aprendo le dita (la velocità della mano diventa la
 * velocità del lancio, con mira assistita verso le ombre).
 */
export class TelekinesisSpell extends BaseSpell {
  constructor(def, world, system) {
    super(def, world, system);
    this.rock = null;
    this.targetPos = new THREE.Vector3();
    this.depth = 8;
  }

  handle(phase, p) {
    const w = this.world;
    if (phase === 'start') {
      if (this.rock || !this.canCast()) return;
      const rock = w.pickRock(p.aim, this.def.grabRadius);
      if (!rock) {
        // nessuna roccia sotto il dito: la cerca mentre la mano si muove
        this.seeking = { source: p.source };
        return;
      }
      this._grab(rock, p);
    } else if (phase === 'update') {
      if (this.seeking && p.aim) {
        const rock = w.pickRock(p.aim, this.def.grabRadius);
        if (rock && this.canCast()) { this.seeking = null; this._grab(rock, p); }
      } else if (this.rock) this._setTarget(p.aim);
    } else if (phase === 'end' || phase === 'fire') {
      if (this.seeking) {
        if (this.seeking.source !== 'gesture') w.events.emit('spell:fizzle', { id: this.def.id });
        this.seeking = null;
      }
      if (!this.rock) return;
      this._release(p.velocity || { x: 0, y: 0 });
    } else if (phase === 'cancel') {
      this.seeking = null;
      if (this.rock) this._release({ x: 0, y: 0 });
    }
  }

  _grab(rock, p) {
    const w = this.world;
    this.pay();
    this.rock = rock;
    rock.grab();
    this.active = true;
    this.depth = THREE.MathUtils.clamp(rock.position.distanceTo(w.camera3.position), this.def.holdDistance[0], this.def.holdDistance[1]);
    this.grabAim = { ...p.aim };
    this.light = w.lights.request({ pos: rock.position, color: this.def.color, intensity: 10, distance: 7, life: Infinity, follow: rock.mesh, fade: false });
    this.loop = w.audio?.loop('tkLoop');
    this.announce(p.aim);
    this._setTarget(p.aim);
  }

  _setTarget(aim) {
    if (!aim) return;
    const w = this.world;
    const ray = w.screenRay(aim);
    // 1) calamita: se il dito punta vicino a una pietra runica libera
    //    (o la roccia ci è già sopra), la roccia ci si aggancia
    let snapped = null;
    let bestD = Infinity;
    for (const plate of w.level.plates) {
      if (plate.weighted) continue;
      const toP = plate.position.clone().sub(ray.origin);
      const along = toP.dot(ray.direction);
      if (along <= 0) continue;
      const dist = toP.sub(ray.direction.clone().multiplyScalar(along)).length();
      const near = Math.hypot(this.rock.position.x - plate.position.x, this.rock.position.z - plate.position.z);
      const d = Math.min(dist, near * 0.8);
      if (d < 3.2 + along * 0.08 && d < bestD) { bestD = d; snapped = plate; }
    }
    for (const plate of w.level.plates) plate.hover = plate === snapped;
    if (snapped) {
      this.targetPos.copy(snapped.position).add(new THREE.Vector3(0, this.rock.radius + 0.9, 0));
      this.snapPlate = snapped;
    } else {
      // 2) altrimenti la roccia galleggia sopra il punto del terreno indicato
      this.snapPlate = null;
      const ground = w.aimPoint(aim);
      const d = ground.distanceTo(ray.origin);
      if (d < this.def.holdDistance[1] * 1.8) {
        this.targetPos.copy(ground).add(new THREE.Vector3(0, 1.1 + this.rock.radius, 0));
      } else {
        this.targetPos.copy(ray.origin).addScaledVector(ray.direction, this.depth);
      }
    }
    const minY = w.terrain.heightAt(this.targetPos.x, this.targetPos.z) + this.rock.radius + 0.3;
    if (this.targetPos.y < minY) this.targetPos.y = minY;
    // non dentro Alf
    const toAlf = this.targetPos.clone().sub(this.alf.position).setY(0);
    if (toAlf.length() < 1.5) this.targetPos.add(toAlf.normalize().multiplyScalar(1.5 - toAlf.length()));
    this.alf.aimArm(this.targetPos);
  }

  _release(vel) {
    const w = this.world;
    const rock = this.rock;
    this.rock = null;
    this.active = false;
    if (this.light) this.light.dead = true;
    this.loop?.stop();
    this.loop = null;
    this.alf.aimArm(null);
    this.startCooldown();
    for (const plate of w.level.plates) plate.hover = false;
    const speed = Math.hypot(vel.x, vel.y);
    // sopra una pietra runica basta non fare un lancio deciso: la roccia si appoggia
    if (speed < (this.snapPlate ? 2.5 : 0.6)) {
      if (this.snapPlate) rock.position.x = this.snapPlate.position.x, rock.position.z = this.snapPlate.position.z;
      rock.drop();
      return;
    }
    // velocità della mano (schermo/s) → direzione nel mondo
    const cam = w.camera3;
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const fwd = w.cameraForward();
    const dir = right.multiplyScalar(vel.x).add(up.multiplyScalar(-vel.y * 0.6)).add(fwd.multiplyScalar(speed * 0.9)).normalize();
    // mira assistita: se un'ombra è nel cono del lancio, piega verso di lei
    let best = null;
    let bestAng = 0.6;
    for (const e of w.enemies) {
      if (!e.targetable) continue;
      const to = e.center().sub(rock.position).normalize();
      const a = to.angleTo(dir);
      if (a < bestAng) { bestAng = a; best = e; }
    }
    const s = this.def.throwSpeed * THREE.MathUtils.clamp(speed / 1.5, 0.5, 1.2);
    let v;
    if (best) {
      const to = best.center().sub(rock.position);
      const t = to.length() / s;
      v = to.divideScalar(t);
      v.y += 0.5 * 18 * t; // compensa la gravità
    } else {
      v = dir.multiplyScalar(s);
      v.y += 3;
    }
    rock.throw(v);
    w.audio?.play('tkThrow');
    w.camera.shake(0.1);
  }

  update(dt) {
    super.update(dt);
    if (!this.rock) return;
    const w = this.world;
    const r = this.rock;
    // molla verso il punto indicato + leggero galleggiamento
    const target = this.targetPos.clone();
    target.y += Math.sin(performance.now() * 0.004) * 0.08;
    const delta = target.sub(r.position);
    r.velocity.copy(delta.multiplyScalar(8));
    r.position.addScaledVector(r.velocity, dt);
    this.alf.mana -= this.def.manaPerSecond * dt;
    if (this.alf.mana <= 0) { this.alf.mana = 0; this._release({ x: 0, y: 0 }); return; }
    // filo di luce dalla mano alla roccia
    const hand = this.alf.getCastPosition();
    const q = w.quality.particles;
    if (Math.random() < dt * 40 * q) {
      const t = Math.random();
      const p = hand.clone().lerp(r.position, t).add(BaseSpell.rnd(0.08));
      w.fx.glow.spawn({ pos: p, vel: r.position.clone().sub(hand).normalize().multiplyScalar(1.5), life: 0.35, size: 0.05, sizeEnd: 0, color: this.hdr(2.5) });
    }
    if (Math.random() < dt * 25 * q) {
      w.fx.glow.spawn({ pos: r.position.clone().add(BaseSpell.rnd(r.radius * 1.1)), vel: new THREE.Vector3(0, 0.4, 0), life: 0.8, size: 0.05, sizeEnd: 0, color: this.hdr(2.5) });
    }
  }
}
