import { SightSpell } from './SightSpell.js';
import { ShieldSpell } from './ShieldSpell.js';
import { BoltSpell } from './BoltSpell.js';
import { GustSpell } from './GustSpell.js';
import { TelekinesisSpell } from './TelekinesisSpell.js';
import { NovaSpell } from './NovaSpell.js';
import { WispsSpell } from './WispsSpell.js';

/**
 * Registro dei tipi di incantesimo: la chiave è il campo "type" di spells.json.
 * Per un effetto nuovo: crea una classe che estende BaseSpell e aggiungila qui.
 */
export const SPELL_TYPES = {
  shield: ShieldSpell, sight: SightSpell,
  bolt: BoltSpell,
  gust: GustSpell,
  telekinesis: TelekinesisSpell,
  nova: NovaSpell,
  wisps: WispsSpell,
};
