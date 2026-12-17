import * as THREE from 'three';
import { BaseSpell } from './BaseSpell.js';

/**
 * Colpo di energia: si carica (sfera nella mano che cresce, tempo rallentato),
 * parte con una scia luminosa e una luce che illumina il bosco, esplode con
 * onda di distorsione. Più carica = più danno e più grande.
 */
export class BoltSpell extends BaseSpell {
  constructor(def, world, system) {
    super(def, world, system);
    this.charge = 0;
    this.projectiles = [];
    const orbMat = new THREE.SpriteMaterial({ map: world.sprites.soft, color: new THREE.Color(...this.hdr(2.6)), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.orb = new THREE.Sprite(orbMat);
    this.orb.visible = false;
    this.orb.renderOrder = 30;
    world.scene.add(this.orb);
  }

  handle(phase, p) {
    if (phase === 'start' || phase === 'update') {
      if (this.cooldownLeft > 0) return;
      if (!this.preparing) {
        if (!this.canCast()) return;
        this.preparing = true;
        this.chargeLight = this.world.lights.request({ pos: this.alf.position, color: this.def.color, intensity: 2, distance: 5, life: Infinity, fade: false });
        this.chargeLoop = this.world.audio?.loop('boltCharge');
      }
      this.charge = Math.max(this.charge, p.level ?? 0);
      this.alf.aimArm(this.world.aimPoint(p.aim));
    } else if (phase === 'fire') {
      if (this.cooldownLeft > 0 || !this.canCast()) { this._endCharge(); return; }
      const strength = Math.max(p.strength ?? this.charge, 0.15);
      this._fire(strength, p.aim);
      this._endCharge();
    } else if (phase === 'cancel' || phase === 'end') {
      this._endCharge();
    }
  }

  _endCharge() {
    this.preparing = false;
    this.charge = 0;
    if (this.chargeLight) this.chargeLight.dead = true;
    this.chargeLight = null;
    this.chargeLoop?.stop();
    this.chargeLoop = null;
    setTimeout(() => { if (!this.preparing) this.alf.aimArm(null); }, 350);
  }

  _fire(strength, aim) {
    const w = this.world;
    this.pay();
    this.startCooldown();
    const from = this.alf.getCastPosition();
    const target = w.findTarget(aim);
    const to = target ? target.center() : w.aimPoint(aim);
    const dir = to.clone().sub(from).normalize();
    this.alf.aimArm(to);
    const size = 0.18 + strength * 0.3;
    const mat = new THREE.SpriteMaterial({ map: w.sprites.soft, color: new THREE.Color(...this.hdr(3 + strength * 2.5)), blending: THREE.AdditiveBlending, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.setScalar(size * 3);
    sprite.position.copy(from);
    sprite.renderOrder = 30;
    w.scene.add(sprite);
    const light = w.lights.request({ pos: from, color: this.def.color, intensity: 18 + strength * 30, distance: 9 + strength * 6, life: Infinity, follow: sprite, fade: false });
    this.projectiles.push({ sprite, light, dir, pos: from.clone(), target, strength, size, age: 0, homing: target ? 3.5 : 0 });
    w.camera.kick(0.4 + strength * 0.6);
    w.camera.shake(0.08 + strength * 0.15);
    this.announce(w.toScreen(from));
    w.audio?.play('boltFire', { volume: 0.6 + strength * 0.4 });
  }

  _explode(p, hitEnemy) {
    const w = this.world;
    const d = this.def;
    const pos = p.pos;
    const s = p.strength;
    const dmg = d.damage[0] + (d.damage[1] - d.damage[0]) * s;
    const splash = d.splash * (0.7 + s * 0.6);
    for (const e of w.enemies) {
      if (!e.targetable) continue;
      const dist = e.center().distanceTo(pos);
      if (e === hitEnemy || dist < splash + e.radius) {
        const k = e === hitEnemy ? 1 : Math.max(0.3, 1 - dist / (splash + e.radius));
        e.damage(dmg * k, pos, e === hitEnemy ? 'bolt' : 'splash');
        e.push(e.position.clone().sub(pos).setY(0).normalize().multiplyScalar(d.knockback * (0.5 + s) * k));
      }
    }
    for (const r of w.rocks) {
      const dist = r.position.distanceTo(pos);
      if (dist < splash && r.state !== 'held') {
        r.velocity.add(r.position.clone().sub(pos).normalize().multiplyScalar(4 * (1 - dist / splash)).add(new THREE.Vector3(0, 3, 0)));
        r.state = 'flying';
        r.hitSet = new Set();
      }
    }
    w.events.emit('projectile:move', { pos, radius: splash * 0.6, kind: 'bolt' });
    const n = Math.round((30 + s * 50) * w.quality.particles + 8);
    w.fx.glow.burst(n, () => ({
      pos, vel: BaseSpell.rnd(4 + s * 5).add(new THREE.Vector3(0, 1.5, 0)),
      life: 0.5 + Math.random() * 0.7, size: 0.1 + Math.random() * 0.12, sizeEnd: 0, color: this.hdr(4), colorEnd: [1.5, 0.3, 0.05], drag: 2.2, gravity: 2,
    }));
    w.fx.glow.spawn({ pos, life: 0.25, size: 0.5, sizeEnd: splash * 1.6, color: this.hdr(5), alpha: 1, alphaEnd: 0 });
    w.fx.smoke.burst(Math.round(6 + s * 6), () => ({
      pos: pos.clone(), vel: BaseSpell.rnd(1.2).add(new THREE.Vector3(0, 0.8, 0)), life: 1.5, size: 0.5, sizeEnd: 2, color: [0.18, 0.14, 0.12], alpha: 0.45, drag: 1.5,
    }));
    w.lights.request({ pos: pos.clone(), color: this.def.color, intensity: 60 + s * 80, distance: 12 + s * 6, life: 0.45 });
    w.post.shock(pos, { maxRadius: 0.25 + s * 0.25, amplitude: 0.04 + s * 0.04, speed: 1.6 });
    w.camera.shake(0.2 + s * 0.3);
    w.audio?.play('boltImpact', { pos, volume: 0.6 + s * 0.4 });
  }

  update(dt) {
    super.update(dt);
    const w = this.world;
    // sfera di carica nella mano
    this.orb.visible = this.preparing;
    if (this.preparing) {
      const c = this.charge;
      const hand = this.alf.getCastPosition();
      this.orb.position.copy(hand);
      this.orb.scale.setScalar(0.25 + c * 0.6 + Math.sin(performance.now() * 0.03) * 0.03);
      if (this.chargeLight) {
        this.chargeLight.pos.copy(hand);
        this.chargeLight.intensity = 3 + c * 15;
      }
      this.chargeLoop?.setParam?.(c);
      if (Math.random() < dt * (20 + c * 60) * w.quality.particles) {
        // particelle risucchiate verso la mano
        const off = BaseSpell.rnd(0.9 + c * 0.6);
        const swirl = new THREE.Vector3(-off.y, off.x, 0).multiplyScalar(1.7);
        w.fx.glow.spawn({
          pos: hand.clone().add(off), vel: off.clone().multiplyScalar(-2.2).add(swirl), life: 0.45, size: 0.04 + c * 0.04, sizeEnd: 0.01, color: this.hdr(3),
        });
      }
    }
    // proiettili
    this.projectiles = this.projectiles.filter((p) => {
      p.age += dt;
      if (p.target && p.target.targetable && p.homing > 0) {
        const want = p.target.center().sub(p.pos).normalize();
        p.dir.lerp(want, Math.min(1, p.homing * dt)).normalize();
      }
      const step = this.def.speed * dt;
      p.pos.addScaledVector(p.dir, step);
      p.sprite.position.copy(p.pos);
      p.sprite.material.rotation += dt * 6;
      // scia
      const trail = Math.round((2 + p.strength * 4) * Math.max(0.5, w.quality.particles));
      for (let i = 0; i < trail; i++) {
        w.fx.glow.spawn({
          pos: p.pos.clone().addScaledVector(p.dir, -Math.random() * step).add(BaseSpell.rnd(p.size * 0.3)),
          vel: BaseSpell.rnd(0.3), life: 0.35 + Math.random() * 0.25, size: p.size * 0.9, sizeEnd: 0.0, color: this.hdr(3.5), colorEnd: [1.2, 0.3, 0.05],
        });
      }
      w.events.emit('projectile:move', { pos: p.pos, radius: p.size, kind: 'bolt' });
      let hit = null;
      for (const e of w.enemies) {
        if (e.targetable && e.center().distanceTo(p.pos) < e.radius + p.size + 0.25) { hit = e; break; }
      }
      const ground = w.terrain.heightAt(p.pos.x, p.pos.z);
      const done = hit || p.pos.y < ground + 0.1 || p.age > 2.5;
      if (done) {
        this._explode(p, hit);
        w.scene.remove(p.sprite);
        p.sprite.material.dispose();
        p.light.dead = true;
        return false;
      }
      return true;
    });
  }
}
