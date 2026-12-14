import { SPELL_TYPES } from './types/index.js';

/**
 * Sistema degli incantesimi: legge spells.json, crea un'istanza per ogni voce
 * (scelta dal campo "type") e smista le azioni dell'input.
 *
 * Interfaccia di un tipo di incantesimo (vedi types/BaseSpell.js):
 *   handle(phase, payload)   phase: start | update | end | fire | cancel
 *   update(dt)               chiamata ogni fotogramma (tempo di gioco)
 *   active                   true mentre è in corso
 */
export class SpellSystem {
  constructor(world, defs) {
    this.world = world;
    this.defs = new Map(defs.map((d) => [d.id, d]));
    this.spells = new Map();
    for (const d of defs) {
      const Cls = SPELL_TYPES[d.type];
      if (!Cls) {
        console.warn(`[spells] tipo sconosciuto "${d.type}" per "${d.id}"`);
        continue;
      }
      this.spells.set(d.id, new Cls(d, world, this));
    }
  }

  def(id) {
    return this.defs.get(id);
  }

  get(id) {
    return this.spells.get(id);
  }

  isActive(id) {
    return !!this.spells.get(id)?.active;
  }

  /** Azione dall'input: { spell, phase, ...payload } */
  handle(action) {
    const s = this.spells.get(action.spell);
    if (!s) return;
    s.handle(action.phase, action);
  }

  /** C'è un incantesimo in preparazione? (il tempo rallenta) */
  get preparing() {
    for (const s of this.spells.values()) if (s.preparing) return true;
    return false;
  }

  update(dt) {
    for (const s of this.spells.values()) s.update(dt);
  }

  /** Stato per l'HUD. */
  status() {
    return [...this.spells.values()].map((s) => ({
      id: s.def.id,
      rune: s.def.rune,
      name: s.def.name,
      cooldown: s.cooldownLeft / Math.max(0.01, s.def.cooldown || 1),
      ready: s.cooldownLeft <= 0 && this.world.alf.mana >= (s.def.cost ?? s.def.minMana ?? 0),
      active: s.active || s.preparing,
    }));
  }

  cancelAll() {
    for (const s of this.spells.values()) s.handle('cancel', {});
  }
}
