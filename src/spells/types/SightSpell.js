import { BaseSpell } from './BaseSpell.js';

/** La Vista non consuma mana, così il passaggio resta sempre accessibile. */
export class SightSpell extends BaseSpell {
  handle(phase) {
    if (phase === 'cancel') this.close();
    if (phase !== 'fire' || this.active || !this.canCast()) return;
    this.active = true;
    // Il potere della sorgente dura fino al termine del capitolo.
    this.remaining = this.world.director.choices.secret === 'cave' ? 12 : 8;
    this.startCooldown();
    this.announce();
    document.body.classList.add('arcane');
  }

  update(dt) {
    super.update(dt);
    if (this.active && (this.remaining -= dt) <= 0) this.close();
  }

  close() {
    this.active = false;
    document.body.classList.remove('arcane');
  }
}
