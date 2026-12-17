import * as THREE from 'three';
import { loc } from '../../i18n/i18n.js';
import { CreatureSprite } from './CreatureSprite.js';

/**
 * Base comune delle creature "con un punto debole".
 * Ogni creatura ha resistenze per tipo di colpo (enemies.json → "resist") e può
 * diventare VULNERABILE per qualche secondo (es. corteccia aperta dal vento):
 * è così che ogni nemico chiede un incantesimo diverso.
 *
 * Tipi di colpo: bolt, splash, gust, nova, wisp, rock, shield.
 *
 * Per una creatura nuova: estendi Creature e implementa
 *   _build()          crea la grafica in this.root
 *   _emerge(k)        apparizione (k da 0 a 1)
 *   _think(dt, ctx)   comportamento quando è in gioco (ctx: toHero, dist, hero)
 * e, se servono, _onHit(amount, kind), _onDeath(), _updateVisual(dt).
 */
export class Creature {
  constructor(id, def, pos, world) {
    this.id = id;
    this.def = def;
    this.world = world;
    this.health = def.health;
    this.maxHealth = def.health;
    this.radius = def.radius;
    this.mass = def.mass ?? 1;
    this.state = 'announce';
    this.stateTime = 0;
    this.velocity = new THREE.Vector3();
    this.position = pos.clone();
    this.hover = def.hover ?? 0;
    this.position.y = world.terrain.heightAt(pos.x, pos.z) + this.hover;
    this.alive = true;
    this.targetable = false;
    this.hitFlash = 0;
    this.vulnerable = 0; // secondi di vulnerabilità rimasti
    this.stun = 0;
    this.time = Math.random() * 10;
    this.color = new THREE.Color(...(def.color ?? [1, 0.4, 0.1]));
    this.facing = 0;
    this.root = new THREE.Group();
    this.root.position.copy(this.position);
    world.scene.add(this.root);
    this._build();
    if (def.sprite && !this.rig) {
      // disegni 2D: la grafica procedurale resta (luci, punti d'aggancio) ma invisibile
      this.root.traverse((o) => { if (o !== this.root && (o.isMesh || o.isSprite)) o.visible = false; });
      this.spriteVis = new CreatureSprite(this);
    }
    this.announceLight = world.lights.request({ pos: this.position.clone().add(new THREE.Vector3(0, 0.6, 0)), color: def.color ?? [1, 0.4, 0.1], intensity: 0, distance: 6, life: Infinity, fade: false });
    world.audio?.play(def.announceSound ?? 'enemyAnnounce', { pos: this.position });
    this._emerge(0);
    // la prima volta che compare un tipo: nome e come affrontarlo
    world.seenEnemies ??= new Set();
    if (def.hint && !world.seenEnemies.has(def.key)) {
      world.seenEnemies.add(def.key);
      world.ui?.banner(loc(def.name), loc(def.hint));
    }
  }

  get threat() {
    return this.alive && this.state !== 'announce';
  }

  center(out = new THREE.Vector3()) {
    const h = this.spriteVis ? this.spriteVis.height * this.root.scale.y : (this.def.height ?? 1.5);
    return out.copy(this.position).setY(this.position.y + h * (this.def.sprite?.center ?? 0.55));
  }

  /** Posa del disegno per lo stato attuale. */
  spritePose() {
    if (this.state === 'dying') return this.def.sprite.deathPose ?? this.spriteVis.pose;
    if (this.vulnerable > 0 || this.state === 'stunned' || this.state === 'stuck') return 'weak';
    if (['windup', 'strike', 'scream', 'throwWindup', 'slamWindup', 'dive'].includes(this.state)) return 'attack';
    return 'idle';
  }

  spriteMirror() {
    return false;
  }

  /** Moltiplicatore del danno per tipo di colpo. */
  resist(kind) {
    const r = this.def.resist?.[kind] ?? 1;
    return this.vulnerable > 0 ? Math.max(r, 1) * (this.def.weakMult ?? 2) : r;
  }

  damage(amount, from, kind = 'bolt') {
    if (!this.alive || this.state === 'announce' || this.state === 'dying') return;
    const k = this.resist(kind);
    const dmg = amount * k;
    this.health -= dmg;
    this.hitFlash = Math.min(1, 0.3 + k * 0.5);
    const w = this.world;
    const c = this.center();
    if (k < 0.5) {
      // colpo deviato: scintille e suono secco, ma niente danno vero
      w.fx.glow.burst(14, () => ({
        pos: c, vel: new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6),
        life: 0.35, size: 0.05, sizeEnd: 0, color: [3, 2.6, 1.8], gravity: 6,
      }));
      w.audio?.play('shieldBlock', { pos: this.position });
      w.events.emit('enemy:resisted', { enemy: this, kind });
    } else {
      const col = this.color;
      w.fx.glow.burst(Math.round(8 + 8 * k), () => ({
        pos: c, vel: new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4),
        life: 0.6 + Math.random() * 0.5, size: 0.12, sizeEnd: 0.02, color: [col.r * 3, col.g * 3, col.b * 3], gravity: 3, drag: 1,
      }));
      w.audio?.play('enemyHit', { pos: this.position });
      if (k > 1.2) w.camera.shake(0.12);
    }
    if (from && kind !== 'gust') {
      const dir = this.position.clone().sub(from).setY(0).normalize();
      this.velocity.addScaledVector(dir, (1.5 * Math.min(k, 1.5)) / this.mass);
    }
    this._onHit?.(dmg, kind);
    if (this.health <= 0) this.die();
  }

  push(impulse, kind) {
    if (!this.alive || this.state === 'announce' || this.state === 'dying') return;
    this.velocity.addScaledVector(impulse, (this.def.pushScale ?? 1) / this.mass);
    if (kind === 'gust' || kind === 'nova') {
      const right = new THREE.Vector3().setFromMatrixColumn(this.world.camera3.matrixWorld, 0);
      this.windBend = THREE.MathUtils.clamp(impulse.dot(right) * 0.08, -1.2, 1.2);
    }
    this._onPush?.(impulse, kind);
  }

  /**
   * Colpisce l'eroe. Se blockable e lo scudo è alzato, il colpo è parato.
   * @returns {boolean} true se parato
   */
  hitHero(amount, { blockable = true, shake = 0.5, sound = 'alfHurt' } = {}) {
    const w = this.world;
    if (blockable && w.spells?.isActive('shield')) {
      w.events.emit('shield:blocked', { enemy: this });
      w.audio?.play('shieldBlock');
      w.camera.shake(0.15);
      return true;
    }
    w.alf.hurt(amount);
    w.events.emit('alf:hurt', { amount });
    w.audio?.play(sound);
    w.camera.shake(shake);
    return false;
  }

  makeVulnerable(seconds) {
    const was = this.vulnerable > 0;
    this.vulnerable = Math.max(this.vulnerable, seconds);
    if (!was) this.world.events.emit('enemy:exposed', { enemy: this });
  }

  setState(s) {
    this.prevState = this.state;
    this.state = s;
    this.stateTime = 0;
  }

  die() {
    if (this.state === 'dying') return;
    this.setState('dying');
    this.targetable = false;
    const w = this.world;
    const c = this.center();
    const col = this.color;
    w.fx.glow.burst(Math.round(36 * w.quality.particles + 10), () => ({
      pos: c, vel: new THREE.Vector3((Math.random() - 0.5) * 7, Math.random() * 6, (Math.random() - 0.5) * 7),
      life: 0.8 + Math.random() * 1.2, size: 0.1 + Math.random() * 0.08, sizeEnd: 0.01, color: [col.r * 3.5, col.g * 3.5, col.b * 3.5], gravity: 3, drag: 0.8,
    }));
    w.lights.request({ pos: c, color: this.def.color ?? [1, 0.45, 0.15], intensity: 35, distance: 10, life: 0.6 });
    w.audio?.play('enemyDie', { pos: this.position });
    this._onDeath?.();
    w.events.emit('enemy:dead', { enemy: this });
  }

  /** Spinta di separazione dalle altre creature (per non ammassarsi). */
  separation() {
    const sep = new THREE.Vector3();
    for (const o of this.world.enemies) {
      if (o === this || !o.alive) continue;
      const d = this.position.clone().sub(o.position).setY(0);
      const l = d.length();
      const min = this.radius + o.radius + 0.4;
      if (l > 0 && l < min) sep.addScaledVector(d.normalize(), (min - l) * 1.5);
    }
    return sep;
  }

  /** Muove verso (o lontano da) l'eroe mantenendo una distanza preferita. */
  steer(ctx, dt, { speed = this.def.speed, keep = 0, sway = 0.3 } = {}) {
    const { toHero, dist } = ctx;
    const side = new THREE.Vector3(-toHero.z, 0, toHero.x);
    let dir = new THREE.Vector3();
    if (dist > keep + 0.5) dir.add(toHero);
    else if (dist < keep - 1.5) dir.sub(toHero);
    dir.addScaledVector(side, Math.sin(this.time * 0.9 + this.id) * sway);
    dir.add(this.separation());
    if (dir.lengthSq() > 1e-4) this.position.addScaledVector(dir.normalize(), speed * dt);
  }

  update(dt) {
    const w = this.world;
    this.time += dt;
    this.stateTime += dt;
    const hero = w.alf;
    const toHero = hero.position.clone().sub(this.position).setY(0);
    const dist = toHero.length();
    toHero.normalize();
    const ctx = { toHero, dist, hero };
    this.vulnerable = Math.max(0, this.vulnerable - dt);
    this.stun = Math.max(0, this.stun - dt);

    if (this.state === 'announce') {
      const k = Math.min(1, this.stateTime / (this.def.announce ?? 1.5));
      this.announceLight.intensity = 5 + k * 12;
      if (Math.random() < dt * 30 * w.quality.particles) {
        const a = Math.random() * Math.PI * 2;
        const r = this.radius * (1.3 - k * 0.5);
        const col = this.color;
        w.fx.glow.spawn({
          pos: this.position.clone().setY(w.terrain.heightAt(this.position.x, this.position.z) + 0.05).add(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r)),
          vel: new THREE.Vector3(0, 0.6 + k * 2, 0), life: 0.8, size: 0.08, sizeEnd: 0.02, color: [col.r * 3, col.g * 3, col.b * 3],
        });
      }
      this._emerge(k);
      if (k >= 1) {
        this.announceLight.dead = true;
        this.targetable = true;
        this.setState(this.def.firstState ?? 'approach');
      }
    } else if (this.state === 'dying') {
      const k = this.stateTime / (this.def.dieTime ?? 0.7);
      this._dying?.(Math.min(1, k), dt);
      if (k >= 1) this.destroy();
    } else if (this.stun <= 0) {
      this._think(dt, ctx);
    }

    // spinte con attrito
    if (this.velocity.lengthSq() > 1e-4) {
      this.position.addScaledVector(this.velocity, dt);
      this.velocity.multiplyScalar(Math.exp(-(this.def.drag ?? 3) * dt));
    }
    const r = Math.hypot(this.position.x, this.position.z);
    if (r > 40) this.position.multiplyScalar(40 / r);
    const ground = w.terrain.heightAt(this.position.x, this.position.z);
    this.position.y = ground + this.hover;
    this.root.position.copy(this.position);
    // si gira verso l'eroe con calma
    const want = Math.atan2(toHero.x, toHero.z);
    let d = want - this.facing;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.facing += d * Math.min(1, dt * (this.def.turn ?? 4));
    this.root.rotation.y = this.facing;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4);
    this._updateVisual?.(dt, ctx);
    if (this.spriteVis) {
      const sv = this.spriteVis;
      sv.setPose(this.spritePose());
      let opacity = this.fade ?? 1;
      if (this.state === 'dying') opacity *= 1 - Math.min(1, this.stateTime / (this.def.dieTime ?? 0.7));
      const mirror = this.spriteMirror();
      // da che parte dello schermo sta l'eroe (per caricarsi e scattare verso di lui)
      const cam = w.camera3;
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const toward = Math.sign(toHero.dot(right) || 1) * (mirror ? -1 : 1);
      sv.update(dt, cam, {
        opacity,
        mirror,
        hit: this.hitFlash,
        glow: this.vulnerable > 0 ? 0.5 + 0.5 * Math.sin(this.time * 10) : 0,
        anticip: this.anticipation(),
        strike: this.strikeAmount(),
        toward,
        wind: this.windBend ?? 0,
      });
      this.windBend = (this.windBend ?? 0) * Math.exp(-3 * dt);
    }
  }

  /** 0..1: quanto la creatura si sta caricando per attaccare. */
  anticipation() {
    const d = this.def;
    const dur = { windup: d.windup ?? 1, throwWindup: d.throwWindup ?? 1, slamWindup: d.slamWindup ?? 1 }[this.state];
    if (!dur) return 0;
    const k = Math.min(1, this.stateTime / dur);
    return k * k * (3 - 2 * k);
  }

  /** 0..1: colpo in corso (scatto in avanti che si esaurisce). */
  strikeAmount() {
    const s = this.state;
    if (s === 'dive') return 1;
    if (s === 'strike' || s === 'scream' || s === 'stuck' || (s === 'recover' && this.prevState === 'throwWindup')) {
      return Math.max(0, 1 - this.stateTime / 0.45);
    }
    return 0;
  }

  destroy() {
    this.alive = false;
    this.state = 'dead';
    this.announceLight.dead = true;
    this._onDestroy?.();
    this.world.scene.remove(this.root);
    this.root.traverse((o) => {
      if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
      if (o.material && !o.material.userData?.shared) o.material.dispose?.();
    });
  }
}
