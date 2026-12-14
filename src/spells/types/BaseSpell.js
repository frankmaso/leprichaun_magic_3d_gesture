import * as THREE from 'three';

/** Base comune: ricarica, costo in magia, runa e suono al lancio. */
export class BaseSpell {
  constructor(def, world, system) {
    this.def = def;
    this.world = world;
    this.system = system;
    this.active = false;
    this.preparing = false;
    this.cooldownLeft = 0;
    this.color = def.color || [1, 1, 1];
  }

  get alf() {
    return this.world.alf;
  }

  canCast(cost = this.def.cost ?? 0) {
    return this.cooldownLeft <= 0 && this.alf.mana >= cost && this.world.canCast();
  }

  pay(cost = this.def.cost ?? 0) {
    this.alf.mana = Math.max(0, this.alf.mana - cost);
  }

  startCooldown(mult = 1) {
    this.cooldownLeft = (this.def.cooldown ?? 0) * mult;
  }

  /** Runa nell'interfaccia + suono + evento (per l'HUD). */
  announce(screen) {
    this.world.ui?.flashRune(this.def.rune, screen?.x ?? 0.5, screen?.y ?? 0.42, this.color);
    this.world.audio?.play(this.def.sound);
    this.world.events.emit('spell:cast', { id: this.def.id });
  }

  /** Colore HDR (oltre 1) per il bloom. */
  hdr(k = 3) {
    return this.color.map((c) => c * k);
  }

  handle() {}

  update(dt) {
    if (this.cooldownLeft > 0) this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
  }

  /** Utilità: vettore casuale in una sfera. */
  static rnd(scale = 1) {
    return new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2).multiplyScalar(scale);
  }
}
