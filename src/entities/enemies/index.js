import { ShadowCreature } from './ShadowCreature.js';

/**
 * Registro dei tipi di nemico. Per aggiungere un comportamento nuovo:
 * crea una classe con la stessa interfaccia di ShadowCreature
 * (update, damage, push, center, alive, targetable, radius, position)
 * e registrala qui con il nome usato nel campo "type" di enemies.json.
 */
export const ENEMY_TYPES = {
  shadow: ShadowCreature,
};

export function createEnemy(id, def, pos, world) {
  const Cls = ENEMY_TYPES[def.type];
  if (!Cls) throw new Error(`Tipo di nemico sconosciuto: ${def.type}`);
  return new Cls(id, def, pos, world);
}
