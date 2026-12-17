import * as THREE from 'three';
import { BaseSpell } from './BaseSpell.js';

/**
 * Runa dei fuochi fatui (incantesimo raro da sequenza di pose):
 * evoca piccoli spiriti luminosi che orbitano attorno ad Alf e poi
 * inseguono le ombre.
 */
export class WispsSpell extends BaseSpell {
  constructor(def, world, system) {
    super(def, world, system);
    this.wisps = [];
  }

  handle(phase) {
    if (phase !== 'fire' || !this.canCast()) return;
    const w = this.world;
    this.pay();
    this.startCooldown();
    this.announce({ x: 0.5, y: 0.35 });
    for (let i = 0; i < this.def.count; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: w.sprites.soft, color: new THREE.Color(...this.hdr(2.6)), blending: THREE.AdditiveBlending, depthWrite: false }));
      sprite.scale.setScalar(0.32);
      w.scene.add(sprite);
      const light = i < 2 ? w.lights.request({ pos: this.alf.position, color: this.def.color, intensity: 6, distance: 6, life: Infinity, follow: sprite, fade: false }) : null;
      this.wisps.push({ sprite, light, phase: (i / this.def.count) * Math.PI * 2, age: 0, pos: this.alf.position.clone().add(new THREE.Vector3(0, 1.2, 0)), vel: new THREE.Vector3(), target: null });
    }
    w.lights.request({ pos: this.alf.position.clone().add(new THREE.Vector3(0, 1.5, 0)), color: this.def.color, intensity: 80, distance: 14, life: 0.6 });
  }

  update(dt) {
    super.update(dt);
    const w = this.world;
    this.wisps = this.wisps.filter((s) => {
      s.age += dt;
      const orbit = s.age < 1.2;
      if (!orbit && (!s.target || !s.target.targetable)) {
        // insegue l'ombra più vicina
        let best = null;
        let bd = Infinity;
        for (const e of w.enemies) {
          if (!e.targetable) continue;
          const d = e.position.distanceTo(s.pos);
          if (d < bd) { bd = d; best = e; }
        }
        s.target = best;
      }
      let want;
      if (orbit || !s.target) {
        const a = s.phase + s.age * 3 + 0.19 * Math.sin(s.phase + s.age * 4);
        const radius = 1.35 + 0.32 * Math.sin(2 * a + s.age);
        want = this.alf.position.clone().add(new THREE.Vector3(Math.cos(a) * radius, 1.3 + Math.sin(s.age * 4 + s.phase) * 0.42, Math.sin(a) * radius));
        s.vel.lerp(want.sub(s.pos).multiplyScalar(5), Math.min(1, dt * 6));
      } else {
        want = s.target.center().sub(s.pos).normalize().multiplyScalar(this.def.speed);
        s.vel.lerp(want, Math.min(1, dt * 3));
      }
      s.pos.addScaledVector(s.vel, dt);
      s.sprite.position.copy(s.pos);
      s.sprite.scale.setScalar(0.32 + 0.075 * Math.sin(s.age * 11 + s.phase));
      if (Math.random() < dt * 30 * w.quality.particles) {
        w.fx.glow.spawn({ pos: s.pos.clone(), vel: BaseSpell.rnd(0.2), life: 0.6, size: 0.07, sizeEnd: 0, color: this.hdr(2) });
      }
      const hit = s.target && s.target.targetable && s.target.center().distanceTo(s.pos) < s.target.radius + 0.3;
      if (hit) {
        s.target.damage(this.def.damage, s.pos, 'wisp');
        w.fx.glow.burst(20, () => ({ pos: s.pos.clone(), vel: BaseSpell.rnd(3), life: 0.6, size: 0.1, sizeEnd: 0, color: this.hdr(3), drag: 2 }));
        w.lights.request({ pos: s.pos.clone(), color: this.def.color, intensity: 30, distance: 8, life: 0.3 });
      }
      if (hit || s.age > this.def.life) {
        w.scene.remove(s.sprite);
        s.sprite.material.dispose();
        if (s.light) s.light.dead = true;
        return false;
      }
      return true;
    });
  }
}
