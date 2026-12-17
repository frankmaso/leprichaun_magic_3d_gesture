import * as THREE from 'three';
import { BaseSpell } from './BaseSpell.js';
import { triggerGust } from '../../world/Wind.js';

/** Raffica di vento: un'onda a ventaglio davanti ad Alf, inclinata dal verso del gesto. */
export class GustSpell extends BaseSpell {
  handle(phase, p) {
    if (phase !== 'fire' || !this.canCast()) return;
    const w = this.world;
    const d = this.def;
    this.pay();
    this.startCooldown();
    const dirSign = p.dir ?? 1;
    const fwd = w.cameraForward();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const dir = fwd.clone().addScaledVector(right, dirSign * 0.45).normalize();
    const origin = this.alf.position.clone().addScaledVector(fwd, -0.5);
    triggerGust(origin, dir);
    this.announce({ x: 0.5 + dirSign * 0.15, y: 0.42 });
    w.camera.shake(0.12);
    // nemici e rocce nel ventaglio
    const push = (obj, mass, isRock) => {
      const rel = obj.position.clone().sub(origin).setY(0);
      const dist = rel.length();
      if (dist > d.range || dist < 0.1) return;
      const ang = rel.normalize().angleTo(fwd);
      if (ang > d.arc) return;
      const k = (1 - dist / d.range) * 0.7 + 0.3;
      const f = dir.clone().multiplyScalar(d.force * k).add(rel.clone().multiplyScalar(d.force * 0.3 * k));
      if (isRock) {
        if (obj.state === 'held') return;
        obj.velocity.add(f.multiplyScalar(0.6 / mass)).add(new THREE.Vector3(0, 2.5 * k, 0));
        obj.state = 'flying';
        obj.hitSet = new Set();
      } else {
        obj.push(f, 'gust');
        obj.damage(d.damage * k, origin, 'gust');
      }
    };
    for (const e of w.enemies) if (e.targetable) push(e, e.mass, false);
    // per chi vuole reagire al vento (es. zolle di fango in volo)
    w.events.emit('gust', { origin: origin.clone(), dir: fwd.clone(), range: d.range, arc: d.arc, force: d.force });
    for (const r of w.rocks) push(r, r.mass, true);
    // strisce di vento, foglie e polvere
    const q = w.quality.particles;
    const n = Math.round(90 * q + 20);
    for (let i = 0; i < n; i++) {
      const spread = (Math.random() - 0.5) * 2 * d.arc * 0.8;
      const v = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), spread).multiplyScalar(10 + Math.random() * 8);
      const leaf = i % 4 === 0;
      const angle = i * 2.4;
      const side = new THREE.Vector3(-dir.z, 0, dir.x);
      v.addScaledVector(side, Math.cos(angle) * 3);
      v.y += Math.sin(angle) * 2;
      w.fx[leaf ? 'smoke' : 'glow'].spawn({
        pos: origin.clone().addScaledVector(side, Math.sin(angle) * 0.85).setY(origin.y + 1.2 - Math.cos(angle) * 0.85),
        vel: v.add(new THREE.Vector3(0, Math.random() * 1.5, 0)),
        life: 0.7 + Math.random() * 0.6,
        size: leaf ? 0.08 : 0.05, sizeEnd: leaf ? 0.08 : 0.25,
        color: leaf ? [0.35, 0.3, 0.12] : this.hdr(1.4), alpha: leaf ? 0.9 : 0.5, alphaEnd: 0,
        drag: 1.2, spin: leaf ? 8 : 0, gravity: leaf ? 1.5 : 0,
      });
    }
    w.lights.request({ pos: origin.clone().addScaledVector(dir, 3).setY(origin.y + 1.5), color: this.def.color, intensity: 12, distance: 10, life: 0.5 });
  }
}
