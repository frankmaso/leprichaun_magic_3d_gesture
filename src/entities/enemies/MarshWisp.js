import * as THREE from 'three';
import { Creature } from './Creature.js';

/**
 * FUOCO DEL PANTANO — piccola luce maligna che vola in sciame.
 * Gira attorno all'eroe con traiettorie nervose, poi una alla volta si accende,
 * ronza e si tuffa per esplodere addosso a lui (parabile con lo scudo).
 * Fragile: il VENTO e l'ESPLOSIONE li spazzano via, i fuochi fatui li inseguono.
 */
export class MarshWisp extends Creature {
  _build() {
    const soft = this.world.sprites.soft;
    const col = this.color;
    const mat = (c, op) => new THREE.SpriteMaterial({ map: soft, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: op, fog: true });
    this.core = new THREE.Sprite(mat(new THREE.Color(col.r * 5, col.g * 5, col.b * 5), 1));
    this.halo = new THREE.Sprite(mat(new THREE.Color(col.r * 1.2, col.g * 1.2, col.b * 1.2), 0.5));
    this.core.scale.setScalar(0.22);
    this.halo.scale.setScalar(1.1);
    this.root.add(this.core, this.halo);
    // un "volto" appena accennato: due punti scuri nel bagliore
    this.light = this.world.lights.request({ pos: this.position, color: this.def.color, intensity: 0, distance: 4, life: Infinity, follow: (this.at = { position: new THREE.Vector3() }), fade: false });
    this.orbitAngle = Math.random() * Math.PI * 2;
    this.orbitDir = Math.random() < 0.5 ? -1 : 1;
    this.orbitR = 5 + Math.random() * 2.5;
    this.attackTimer = this.def.attackCooldown * (0.5 + Math.random());
    this.alt = this.def.hover ?? 1.5;
    this.diveDir = new THREE.Vector3();
    this.fade = 0;
  }

  center(out = new THREE.Vector3()) {
    if (this.spriteVis) return super.center(out);
    return out.copy(this.position).setY(this.position.y + 0.1);
  }

  /** Il disegno del tuffo punta a destra: si specchia se lo sciame va verso sinistra. */
  spriteMirror() {
    if (this.state !== 'dive') return false;
    const cam = this.world.camera3;
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    return this.diveDir.dot(right) < 0;
  }

  _emerge(k) {
    this.fade = k;
    this.hover = this.alt * k;
  }

  _think(dt, ctx) {
    const d = this.def;
    const w = this.world;
    const hp = ctx.hero.position;
    switch (this.state) {
      case 'approach': {
        // orbita nervosa attorno all'eroe
        this.attackTimer -= dt;
        this.orbitAngle += this.orbitDir * dt * (0.7 + Math.sin(this.time * 2.3) * 0.4);
        const r = this.orbitR + Math.sin(this.time * 1.7 + this.id) * 1.2;
        const fwd = ctx.hero.forward();
        const base = Math.atan2(fwd.x, fwd.z);
        const ang = base + Math.sin(this.orbitAngle) * 1.1; // restano davanti, nel campo visivo
        const goal = new THREE.Vector3(hp.x + Math.sin(ang) * r, 0, hp.z + Math.cos(ang) * r);
        const to = goal.sub(this.position).setY(0);
        to.add(this.separation());
        const l = to.length();
        if (l > 0.05) this.position.addScaledVector(to.normalize(), Math.min(l, d.speed * dt));
        this.hover = this.alt + Math.sin(this.time * 3.1 + this.id) * 0.35;
        // uno alla volta: chi è pronto e nessun altro si sta tuffando
        if (this.attackTimer <= 0 && !w.enemies.some((e) => e !== this && e instanceof MarshWisp && (e.state === 'windup' || e.state === 'dive'))) {
          this.setState('windup');
          w.audio?.play('wispHum', { pos: this.position });
        } else if (this.attackTimer <= 0) this.attackTimer = 0.5;
        break;
      }
      case 'windup': {
        if (this.stateTime > d.windup) {
          this.setState('dive');
          this.diveDir.copy(hp).setY(hp.y + 1.0).sub(this.center()).normalize();
        }
        break;
      }
      case 'dive': {
        this.position.addScaledVector(this.diveDir, d.diveSpeed * dt);
        this.hover = Math.max(0.6, this.hover + this.diveDir.y * d.diveSpeed * dt);
        const dist = this.center().distanceTo(hp.clone().setY(hp.y + 1));
        if (dist < 0.9) {
          this.hitHero(d.damage, { shake: 0.3 });
          this._burst();
          this.die();
        } else if (this.stateTime > 1.6) {
          this.attackTimer = d.attackCooldown;
          this.setState('approach');
        }
        break;
      }
    }
  }

  _burst() {
    const w = this.world;
    const col = this.color;
    w.audio?.play('wispPop', { pos: this.position });
    w.fx.glow.burst(24, () => ({ pos: this.center(), vel: new THREE.Vector3((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5), life: 0.5, size: 0.08, sizeEnd: 0, color: [col.r * 4, col.g * 4, col.b * 4], drag: 2 }));
  }

  _updateVisual(dt) {
    const t = this.time;
    const col = this.color;
    const windup = this.state === 'windup' ? Math.min(1, this.stateTime / this.def.windup) : 0;
    const dive = this.state === 'dive' ? 1 : 0;
    const flick = 0.75 + Math.sin(t * 23 + this.id) * 0.1 + Math.sin(t * 37) * 0.08;
    const a = this.state === 'dying' ? 0 : this.fade;
    this.core.material.opacity = a;
    this.core.scale.setScalar((0.2 + windup * 0.2 + dive * 0.1) * flick + this.hitFlash * 0.2);
    this.halo.material.opacity = (0.35 + windup * 0.5) * a * flick;
    this.halo.scale.setScalar(0.9 + windup * 1.3 + Math.sin(t * 40) * windup * 0.15);
    this.center(this.at.position);
    this.light.intensity = (1.2 + windup * 5) * a;
    // scia
    if (a > 0 && Math.random() < dt * (12 + dive * 50)) {
      this.world.fx.glow.spawn({ pos: this.center(), vel: new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.2, (Math.random() - 0.5) * 0.3), life: 0.6, size: 0.07, sizeEnd: 0, color: [col.r * 2.5, col.g * 2.5, col.b * 2.5] });
    }
  }

  _dying(k) {
    this.fade = 1 - k;
  }

  _onDestroy() {
    this.light.dead = true;
  }
}
