import { ShadowCreature } from './ShadowCreature.js';
import { Guardian } from './Guardian.js';
import { MarshCreature } from './MarshCreature.js';
import { Bramble } from './Bramble.js';
import { Banshee } from './Banshee.js';
import { MarshWisp } from './MarshWisp.js';
import { PeatGolem } from './PeatGolem.js';

/**
 * Registro dei tipi di nemico. Per aggiungere un comportamento nuovo:
 * estendi Creature (Creature.js: resistenze, vulnerabilità, colpi parabili)
 * oppure crea una classe con la stessa interfaccia di ShadowCreature
 * (update, damage, push, center, alive, targetable, radius, position)
 * e registrala qui con il nome usato nel campo "type" di enemies.json.
 */
export const ENEMY_TYPES = {
  shadow: ShadowCreature, guardian: Guardian, marsh: MarshCreature,
  bramble: Bramble,
  banshee: Banshee,
  marshwisp: MarshWisp,
  peatgolem: PeatGolem,
};

export function createEnemy(id, def, pos, world) {
  const Cls = ENEMY_TYPES[def.type];
  if (!Cls) throw new Error(`Tipo di nemico sconosciuto: ${def.type}`);
  return new Cls(id, def, pos, world);
}
