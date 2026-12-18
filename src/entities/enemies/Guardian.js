import * as THREE from 'three';
import { Creature } from './Creature.js';
import { t } from '../../i18n/i18n.js';
import { rockGeometry } from '../../world/Vegetation.js';
import { groundImpact } from '../../world/Wind.js';

/** Il guardiano alterna massi e onde. Ogni fase ha una difesa diversa. */
export class Guardian extends Creature {
  _build() {
    this.phase = 1;
    this.turn = 0;
    this.projectile = new THREE.Mesh(rockGeometry(43, 0.62, 2),
      new THREE.MeshStandardMaterial({ color: 0x716757, roughness: 0.9 }));
    this.wave = new THREE.Mesh(new THREE.TorusGeometry(1, 0.026, 6, 64),
      new THREE.MeshBasicMaterial({ color: 0x79faff, transparent: true, opacity: 0.7 }));
    this.wave.rotation.x = Math.PI / 2;
    this.wave.visible = this.projectile.visible = false;
    this.world.scene.add(this.projectile, this.wave);
    this.offGust = this.world.events.on('gust', () => {
      if (this.projectile.visible && !this.reflected) {
        this.reflected = true;
        this.launch.copy(this.projectile.position);
        this.flight = 0;
      }
    });
    this.launch = new THREE.Vector3();
    this.panel = document.querySelector('#guardian');
    this.panel.hidden = false;
    this.panel.querySelector('progress').max = this.health;
    this._summonRocks();
  }

  _summonRocks() {
    const g = this.world;
    const ahead = g.alf.forward();
    const right = new THREE.Vector3(-ahead.z, 0, ahead.x);
    g.rocks.forEach((rock, index) => {
      if (rock.state !== 'rest') return;
      const side = index % 2 ? 1 : -1;
      const row = Math.floor(index / 2);
      rock.position.copy(g.alf.position).addScaledVector(ahead, 3 + row * 2)
        .addScaledVector(right, side * (2.1 + row * 0.7));
      rock.position.y = g.terrain.heightAt(rock.position.x, rock.position.z) + rock.radius * 0.6;
      rock.velocity.set(0, 0, 0);
      rock.state = 'rest';
    });
  }

  _emerge(k) {
    this.hover = -this.def.height * (1 - THREE.MathUtils.smoothstep(k, 0, 1));
  }

  damage(amount, from, kind) {
    if (!this.targetable || this.state === 'dying') return;
    if (this.phase === 2 && (kind !== 'rock' || !this.world.spells.isActive('sight'))) return;
    if (this.phase === 3 && !this.vulnerable) {
      if (kind === 'nova' || kind === 'gust') this.makeVulnerable(5);
      return;
    }
    const floor = (3 - this.phase) * this.maxHealth / 3;
    const power = this.phase === 2 ? 90 : kind === 'reflect' ? 100 : amount;
    super.damage(Math.min(power, this.health - floor), from, kind);
    if (this.phase < 3 && this.health <= floor) {
      this.phase++;
      this.vulnerable = 0;
      this.world.audio.play('gateOpen');
      this.world.camera.shake(0.35);
      this._summonRocks();
    }
  }

  resist() { return 1; }

  spritePose() {
    if (this.state === 'dying') return 'fallen';
    if (this.vulnerable || (this.phase === 2 && this.world.spells.isActive('sight'))) return 'weak';
    return super.spritePose();
  }

  _think(dt, ctx) {
    const g = this.world;
    if (this.state === 'approach' && this.stateTime > (this.phase === 3 ? 1.1 : 2.4)) {
      this.setState('windup');
      g.audio.play('enemyWindup', { pos: this.position });
    } else if (this.state === 'windup' && this.stateTime >= this.def.windup) {
      this.setState('strike');
      this.flight = 0;
      this.reflected = false;
      this.turn++;
      if (this.turn % 2) {
        this.projectile.visible = true;
        this.launch.copy(this.center());
        g.audio.play('mudThrow');
      } else {
        this.wave.visible = true;
        this.wave.position.copy(this.position);
        this.wave.position.y += 0.45;
        groundImpact(this.position);
        g.audio.play('slam');
        g.camera.shake(0.28);
      }
    }
    if (this.state !== 'strike') return;
    const duration = this.reflected ? 0.85 : this.phase === 3 ? 1.25 : 2;
    this.flight = Math.min(1, this.flight + dt / duration);
    const k = this.flight;
    if (this.projectile.visible) {
      const end = this.reflected ? this.center() : ctx.hero.position.clone().add(new THREE.Vector3(0, 1, 0));
      this.projectile.position.lerpVectors(this.launch, end, k);
      this.projectile.position.y += 6 * k * (1 - k);
      this.projectile.rotation.x += dt * 5;
    } else this.wave.scale.setScalar(Math.max(0.01, ctx.dist * k));
    if (k === 1) {
      if (this.reflected) this.damage(100, null, 'reflect');
      else this.hitHero(this.def.damage);
      this.wave.visible = this.projectile.visible = false;
      if (this.state !== 'dying') this.setState('approach');
      if (this.phase === 2) this._summonRocks();
    }
  }

  _updateVisual() {
    const stage = this.vulnerable ? 'exposed' : 'phase' + this.phase;
    this.panel.querySelector('span').textContent = t('marsh.' + stage);
    this.panel.querySelector('progress').value = this.health;
    if (this.phase === 2 && this.world.spells.isActive('sight')) {
      for (const rock of this.world.rocks) rock.glow = Math.max(rock.glow, 0.55);
    }
  }

  _onDeath() {
    this.projectile.visible = this.wave.visible = false;
    this.world.camera.shake(0.65);
    this.world.post.shock(this.center(), { maxRadius: 0.85 });
  }

  _onDestroy() {
    this.offGust();
    this.panel.hidden = true;
    for (const mesh of [this.projectile, this.wave]) {
      this.world.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
