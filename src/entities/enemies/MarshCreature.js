import * as THREE from 'three';
import { Creature } from './Creature.js';
import { groundImpact } from '../../world/Wind.js';

/** Agguati della palude. Il bersaglio si sposta davvero durante la carica. */
export class MarshCreature extends Creature {
  _build() {
    this.cooldown = 1.4;
    this.baseHover = this.def.hover ?? 0;
    this.origin = this.position.clone();
    this.landing = new THREE.Vector3();
    this.concealed = this.def.key === 'rootstalker';
    this.strikeTime = this.def.key === 'knight' ? 0.62 : 0.48;
  }

  _emerge(k) {
    this.fade = Math.min(1, k * 3);
    const height = this.def.key === 'rootstalker' ? 6 : -this.def.height;
    this.hover = this.baseHover + height * (1 - THREE.MathUtils.smoothstep(k, 0, 1));
  }

  _think(dt, ctx) {
    const d = this.def;
    const g = this.world;
    const t = this.stateTime;
    const flying = this.baseHover > 0;
    if (this.vulnerable > 0) {
      this.hover = Math.max(0, this.hover - dt * 4);
      this.setState('recover');
      return;
    }
    if (this.state === 'approach') {
      this.cooldown -= dt;
      this.hover = flying ? this.baseHover + 0.34 * Math.sin(this.time * 2.4) : 0;
      if (ctx.dist > d.attackRange) this.steer(ctx, dt, { speed: d.speed, sway: flying ? 0.6 : 0.18 });
      else if (this.cooldown <= 0) {
        this.concealed = false;
        this.setState('windup');
        g.audio.play('enemyWindup', { pos: this.position });
      }
    } else if (this.state === 'windup') {
      if (d.key === 'angler') {
        ctx.hero.mana = Math.max(0, ctx.hero.mana - dt * 15);
        const point = ctx.hero.getCastPosition();
        g.fx.glow.spawn({ pos: point, vel: this.center().sub(point).multiplyScalar(1.7),
          life: 0.6, size: 0.14, sizeEnd: 0.02, color: [3, 1.3, 0.4] });
      }
      if (t >= d.windup) {
        this.origin.copy(this.position);
        this.landing.copy(ctx.hero.position).addScaledVector(ctx.toHero, -1.65);
        this.setState('strike');
      }
    } else if (this.state === 'strike') {
      const k = Math.min(1, t / this.strikeTime);
      this.position.lerpVectors(this.origin, this.landing, k * k);
      this.hover = this.baseHover * (1 - k) + (d.key === 'rootstalker' ? Math.sin(k * Math.PI) * 0.85 : 0);
      if (k >= 1) {
        const blocked = this.hitHero(d.damage);
        if (blocked && d.key === 'thornwing') this.makeVulnerable(4);
        groundImpact(this.position);
        this.setState('recover');
      }
    } else if (this.state === 'recover') {
      this.hover = this.baseHover * THREE.MathUtils.smoothstep(t, 0, 1.1);
      if (ctx.dist < d.attackRange * 0.85) this.position.addScaledVector(ctx.toHero, -dt * 3);
      if (t > 1.35) {
        this.cooldown = d.attackCooldown;
        this.setState('approach');
      }
    }
  }

  _onHit(amount, kind) {
    if (kind === this.def.breakWith) this.makeVulnerable(3.5);
  }

  _updateVisual() {
    const sight = this.world.spells.isActive('sight');
    this.fade = this.concealed && !sight ? 0.14 : Math.min(1, this.time * 4);
  }
}
