import * as THREE from 'three';
import { t } from '../i18n/i18n.js';
import { Beacons } from '../fx/Beacon.js';
import { runeTexture } from '../entities/props.js';

/** Esercizi senza danni. Le prove usano gli eventi e gli oggetti della partita. */
export class Academy {
  constructor(game) {
    this.g = game;
    this.panel = document.querySelector('#lesson');
    this.completed = this.other = this.lost = this.casts = 0;
    this.anchor = game.rocks[0].position.clone();
    this.tick = this.tick.bind(this);
    this.token = new THREE.Sprite(new THREE.SpriteMaterial({
      transparent: true, depthWrite: false,
      color: new THREE.Color(2.5, 1.4, .45), blending: THREE.AdditiveBlending,
    }));
    game.scene.add(this.token);
  }

  begin(id) {
    const g = this.g;
    this.id = id;
    this.seconds = this.feedbackUntil = this.refresh = 0;
    this.cast = this.success = false;
    this.panel.hidden = false;
    this.beacons = new Beacons(g.scene);
    this.token.visible = false;
    this.token.material.map?.dispose();
    this.token.material.map = runeTexture(g.spells.def(id).rune);
    this.token.material.needsUpdate = true;
    this.offCast = g.events.on('spell:cast', e => {
      if (e.id === id) {
        this.cast = true;
        this.casts++;
      }
    });
    this.offLost = g.gestureEngine?.on('hand:lost', () => this.lost++);
    this.offTick = g.on('tick', this.tick);
    this.describe();
  }

  mismatch(a) {
    if (a.source === 'touch' && a.spell === 'telekinesis') return;
    if (a.phase !== 'fire' && a.phase !== 'start') return;
    if (this.seconds < this.feedbackUntil) return;
    this.other++;
    this.feedbackUntil = this.seconds + 1.1;
    this.feedback = t('academy.other', { spell: t('spells.' + a.spell) });
  }

  describe() {
    const g = this.g;
    const mode = g.gestureEngine ? 'gesture' : g.director._inputMode();
    const [title, hint, progress, stats] = this.panel.children;
    title.textContent = (this.completed + 1) + ' / 7  ·  ' + t('spells.' + this.id);
    hint.textContent = this.seconds < this.feedbackUntil ? this.feedback : t('academy.' + mode + '.' + this.id);
    progress.value = this.completed;
    const s = g.gestureEngine?.stats;
    const counters = [Math.round(g.qualityMgr.fps) + ' FPS'];
    if (s) {
      counters.push(t('academy.camera') + ' ' + s.detectFps + ' Hz', Math.round(s.inferenceMs) + ' ms');
      if (!s.handsVisible) counters.push(t('calib.noHand'));
      else if (s.adapted) counters.push(t('academy.adapted'));
    }
    stats.textContent = counters.join('  ·  ');
  }

  tick(dt) {
    const g = this.g;
    this.seconds += dt;
    this.refresh -= dt;
    if (this.refresh <= 0) { this.describe(); this.refresh = .25; }
    g.alf.mana = g.alf.maxMana;
    const p = g.alf.position;
    const orb = this.token;
    const rock = g.rocks[0];
    const plate = g.level.plates[0];
    if (this.id === 'shield') {
      // Un bersaglio innocuo si avvicina ogni tre secondi.
      const k = (this.seconds % 3) / 3;
      orb.visible = true;
      orb.scale.setScalar(1.35);
      orb.position.set(p.x, p.y + 1.45, p.z - 10 + k * 9);
      if (k > .76 && g.spells.isActive('shield')) {
        g.events.emit('shield:blocked', {});
        this.success = true;
      }
    } else if (this.id === 'bolt') {
      const lantern = g.level.lanterns[0];
      this.beacons.set([lantern.center().add(new THREE.Vector3(0,.4,0))]);
      this.success = lantern.lit;
    } else if (this.id === 'telekinesis') {
      const holding = rock.state === 'held';
      const nearPlate = rock.position.distanceTo(plate.position) < 1.5;
      if (!holding && !nearPlate && !plate.weighted && (rock.position.distanceTo(this.anchor) > 7 ||
          (rock.state === 'rest' && rock.position.distanceTo(this.anchor) > .3))) {
        rock.position.copy(this.anchor);
        rock.velocity.set(0,0,0);
        rock.state = 'rest';
      }
      this.beacons.set([(holding ? plate : rock).position.clone().add(new THREE.Vector3(0,.8,0))]);
      this.success = plate.weighted;
    } else {
      orb.visible = this.id !== 'sight' || this.cast;
      orb.scale.setScalar(1.8);
      orb.position.set(p.x + Math.sin(this.seconds * 1.5) * 2, p.y + 1.7, p.z - 6);
      this.success = this.cast;
    }
    this.beacons.update(dt);
  }

  stop() {
    this.offCast();
    this.offLost?.();
    this.offTick();
    this.beacons.dispose();
    const g = this.g;
    g.spells.cancelAll();
    if (this.success) {
      this.completed++;
      g.audio.play('plateOn');
      this.panel.querySelector('progress').value = this.completed;
      this.panel.querySelector('div').textContent = t('academy.good');
      g.fx.glow.burst(45, () => ({
        pos: this.token.visible ? this.token.position.clone() : g.alf.getCastPosition(),
        vel: new THREE.Vector3(Math.random()*4-2,Math.random()*4,Math.random()*4-2),
        life: .9, size: .14, sizeEnd: 0, color: [3,2,.55], gravity: 3,
      }));
    }
    this.token.visible = this.id === 'sight';
    this.id = null;
    g.ui.academySummary = t('academy.summary', { casts: this.casts, other: this.other, lost: this.lost });
  }

  hide() {
    this.panel.hidden = true;
    this.token.visible = false;
    if (this.completed === 7) {
      this.g.scene.remove(this.token);
      this.token.material.map?.dispose();
      this.token.material.dispose();
    }
  }
}
