import * as THREE from 'three';
import { createEnemy } from '../entities/enemies/index.js';
import { t, loc } from '../i18n/i18n.js';
import { Academy } from './Academy.js';
import { Beacons } from '../fx/Beacon.js';

/**
 * Esegue lo "script" del livello (campo "script" nel JSON), un passo alla volta.
 * Passi disponibili:
 *  place {at} · say {text,time} · move {to} · waves {waves:[…]} ·
 *  puzzle {id, requires:[…]} · open {target} · wait {time} · end {result} ·
 *  choose {id, prompt, options:[{id, label, rune, toward, then:[…passi]}]} · restore {health, mana}
 * Con "choose" il giocatore sceglie la strada: i passi "then" dell'opzione scelta
 * vengono inseriti subito dopo il bivio, poi lo script continua normalmente.
 * Per un passo nuovo: aggiungi un metodo "step_<nome>" che restituisce una Promise.
 */
export class Director {
  constructor(game, level, lore, enemiesDef) {
    this.game = game;
    this.level = level;
    this.lore = lore;
    this.enemiesDef = enemiesDef;
    for (const [k, d] of Object.entries(enemiesDef)) d.key = k;
    this.index = 0;
    this.running = false;
    this.cancelled = false;
    this.checkpoint = 0;
    this.enemyId = 0;
    /** Copia dello script: i bivi vi inseriscono i passi della strada scelta. */
    this.program = [...level.def.script];
    /** Scelte fatte: id del bivio → id dell'opzione. */
    this.choices = {};
  }

  async run(from = 0) {
    this.running = true;
    this.cancelled = false;
    const steps = this.program;
    for (this.index = from; this.index < steps.length; this.index++) {
      if (this.cancelled) return;
      const s = steps[this.index];
      const fn = this[`step_${s.do}`];
      if (!fn) { console.warn(`[director] passo sconosciuto: ${s.do}`); continue; }
      if (s.do === 'waves' || s.do === 'puzzle') this.checkpoint = this.index;
      if (this.level.marsh && ['fork', 'shore', 'boss'].includes(s.id)) {
        try {
          localStorage.setItem('lms.marsh.v1', JSON.stringify({ step: s.id, choices: this.choices }));
        } catch { /* salvataggio disabilitato */ }
      }
      await fn.call(this, s);
    }
    this.running = false;
  }

  cancel() {
    this.cancelled = true;
    this.game.choice?.cancel();
    this._wake?.();
  }

  /** Attende una condizione valutata ogni fotogramma (tempo di gioco). */
  until(cond) {
    return new Promise((resolve) => {
      const check = () => {
        if (this.cancelled || cond()) { this.game.off('tick', check); resolve(); }
      };
      this.game.on('tick', check);
    });
  }

  wait(seconds) {
    let left = seconds;
    return new Promise((resolve) => {
      const tick = (dt) => {
        left -= dt;
        if (this.cancelled || left <= 0) { this.game.off('tick', tick); resolve(); }
      };
      this.game.on('tick', tick);
    });
  }

  wp(id) {
    return this.level.waypoint(id);
  }

  step_place(s) {
    const wp = this.wp(s.at);
    const look = new THREE.Vector3(...wp.look);
    this.game.alf.placeAt(wp.x, wp.z, look);
    this.game.cameraRig.setFocus(look);
    this.game.cameraRig._first = true;
    return Promise.resolve();
  }

  async step_say(s) {
    const text = loc(this.lore.lines?.[s.text] ?? this.lore[s.text] ?? s.text);
    // "speaker": "hero" → battuta del protagonista con ritratto ("mood": indice del ritratto)
    const ports = this.game.heroDef?.portraits;
    const portrait = s.speaker === 'hero' && ports?.length ? this.game.base + ports[Math.min(ports.length - 1, s.mood ?? 0)] : null;
    this.game.ui.say(text, s.time ?? 4, portrait);
    await this.wait(s.wait ?? Math.min(s.time ?? 4, 2.5));
  }

  async step_wait(s) {
    await this.wait(s.time ?? 1);
  }

  async step_move(s) {
    const wp = this.wp(s.to);
    const look = new THREE.Vector3(...wp.look);
    const g = this.game;
    let arrived = false;
    // la camera guarda un po' avanti lungo il cammino, poi verso il punto d'interesse
    g.cameraRig.setFocus(new THREE.Vector3(wp.x, g.terrain.heightAt(wp.x, wp.z) + 1.4, wp.z).lerp(look, 0.5));
    g.alf.moveTo(wp.x, wp.z, () => { arrived = true; });
    await this.until(() => arrived);
    g.cameraRig.setFocus(look);
    g.alf.lookTarget = look;
  }

  async step_waves(s) {
    const g = this.game;
    g.audio.setCombat(true);
    const total = s.waves.length;
    for (let i = 0; i < total; i++) {
      if (this.cancelled) return;
      const wave = s.waves[i];
      g.ui.banner(t('hud.wave', { n: i + 1, total }), t('hud.waveIncoming'));
      g.audio.play('waveStart');
      g.events.emit('wave:start', { n: i + 1, total });
      await this.wait(wave.delay ?? 1);
      const pending = [];
      for (const sp of wave.spawns) pending.push(this._spawnGroup(sp));
      await Promise.all(pending);
      await this.until(() => g.enemies.every((e) => !e.alive));
      if (this.cancelled) return;
      g.ui.banner(t('hud.waveCleared'));
      g.events.emit('wave:end', { n: i + 1, total });
      await this.wait(2.2);
    }
    g.audio.setCombat(false);
  }

  async _spawnGroup(sp) {
    const g = this.game;
    const def = this.enemiesDef[sp.enemy];
    if (!def) { console.warn(`[director] nemico sconosciuto: ${sp.enemy}`); return; }
    if (sp.startDelay) await this.wait(sp.startDelay);
    for (let k = 0; k < sp.count; k++) {
      if (this.cancelled) return;
      const [a0, a1] = sp.angle ?? [-45, 45];
      const [d0, d1] = sp.distance ?? [15, 20];
      const ang = THREE.MathUtils.degToRad(a0 + Math.random() * (a1 - a0));
      const dist = d0 + Math.random() * (d1 - d0);
      // l'angolo è relativo alla direzione in cui guarda Alf
      const h = g.alf.heading + ang;
      const pos = g.alf.position.clone().add(new THREE.Vector3(Math.sin(h) * dist, 0, Math.cos(h) * dist));
      const r = Math.hypot(pos.x, pos.z);
      if (r > 38) pos.multiplyScalar(38 / r);
      g.enemies.push(createEnemy(this.enemyId++, def, pos, g));
      if (sp.interval) await this.wait(sp.interval);
    }
  }

  async step_puzzle(s) {
    const g = this.game;
    const check = (req) => {
      const obj = this.level.byId.get(req.target);
      if (!obj) return true;
      if (req.type === 'plateWeighted') return obj.weighted;
      if (req.type === 'lanternLit') return obj.lit;
      return true;
    };
    const update = () => {
      g.ui.objectives(s.requires.map((r) => ({ id: r.target, done: check(r), label: t(`puzzle.${r.type}`, { target: r.target }) })));
    };
    update();
    const off = g.events.on('puzzle:changed', update);
    g.ui.banner(t('hud.puzzle'));
    const beacons = new Beacons(g.scene);
    let lastGuide = '';
    const guide = (dt) => {
      const step = this._puzzleGuide(s);
      const text = step ? t(`guide.${step.key}.${this._inputMode()}`, step.vars) : '';
      if (text !== lastGuide) { g.ui.guide(text); lastGuide = text; }
      beacons.set(step?.points ?? []);
      beacons.update(dt);
    };
    g.on('tick', guide);
    await this.until(() => s.requires.every(check));
    g.off('tick', guide);
    beacons.dispose();
    g.ui.guide('');
    off();
    update();
    g.audio.play('plateOn');
    await this.wait(1);
    g.ui.objectives([]);
  }

  /** Come gioca la persona adesso: gesti, tastiera e mouse o touch. */
  _inputMode() {
    if (this.game.tracker) return 'gesture';
    if (document.body.classList.contains('touch')) return 'touch';
    const handSeen = this.game.gestureEngine?.hands.some((h) => h.present);
    if ((this.game.tracker || handSeen) && !this.game.input?.mouseActive) return 'gesture';
    return 'keyboard';
  }

  /** Il prossimo passo dell'enigma, con le frecce da mostrare. */
  _puzzleGuide(s) {
    const g = this.game;
    const up = (v, h) => v.clone().setY(v.y + h);
    const plates = s.requires.filter((r) => r.type === 'plateWeighted').map((r) => this.level.byId.get(r.target)).filter(Boolean);
    const free = plates.filter((p) => !p.weighted);
    const n = plates.length - free.length;
    if (free.length) {
      const tk = g.spells.get('telekinesis');
      if (tk?.rock) {
        if (tk.snapPlate) return { key: 'drop', points: [up(tk.rock.position, tk.rock.radius + 0.4)], vars: { n, total: plates.length } };
        return { key: 'carry', points: free.map((p) => up(p.position, 1.6)), vars: { n, total: plates.length } };
      }
      // rocce libere (non già su una pietra), le più vicine al protagonista
      const onPlate = (r) => plates.some((p) => p.weighted && Math.hypot(r.position.x - p.position.x, r.position.z - p.position.z) < 1.3);
      const rocks = g.rocks.filter((r) => r.state === 'rest' && !onPlate(r))
        .sort((a, b) => a.position.distanceToSquared(g.alf.position) - b.position.distanceToSquared(g.alf.position))
        .slice(0, 2);
      const pulse = 0.18 + 0.12 * Math.sin(performance.now() * 0.006);
      for (const r of rocks) r.glow = Math.max(r.glow, pulse);
      return { key: 'grab', points: rocks.map((r) => up(r.position, r.radius + 0.5)), vars: { n, total: plates.length } };
    }
    const lantern = s.requires.filter((r) => r.type === 'lanternLit').map((r) => this.level.byId.get(r.target)).find((l) => l && !l.lit);
    if (lantern) return { key: 'lantern', points: [up(lantern.position, 0.9)], vars: {} };
    return null;
  }

  async step_open(s) {
    const gate = this.level.gates.get(s.target);
    gate?.openGate();
    this.game.ui.banner(t('hud.pathOpen'));
    await this.wait(2.5);
  }

  async step_practice(s) {
    this.academy ??= new Academy(this.game);
    for (const id of s.spells) {
      this.academy.begin(id);
      await this.until(() => this.academy.success);
      this.academy.stop();
      if (this.cancelled) return;
      await this.wait(1.25);
    }
    this.academy.hide();
  }

  async step_explore(s) {
    const visited = this.choices[s.id] ??= [];
    const options = s.options.filter(o => !visited.includes(o.id));
    if (!options.length) return;
    const i = await this.game.choice.open({ ...s, options });
    if (this.cancelled) return;
    const path = options[i];
    visited.push(path.id);
    this.program.splice(this.index + 1, 0, ...path.then, { do: 'move', to: 'hub' },
      { do: 'wait', time: 1.4 }, s);
  }

  async step_sight(s) {
    const g = this.game;
    if (!g.spells.isActive('sight')) {
      g.ui.guide(t('marsh.sight'));
      await this.until(() => g.spells.isActive('sight'));
      g.ui.guide('');
    }
    if (this.cancelled) return;
    this.level.marsh.reveal(s.target);
    g.audio.play('gateOpen');
    await this.wait(2);
  }

  async step_dawn() {
    this.level.marsh.dawn = true;
    this.game.cameraRig.setFocus(new THREE.Vector3(0, 7, -34));
    await this.wait(4);
  }

  async step_choose(s) {
    const g = this.game;
    const i = await g.choice.open(s);
    if (this.cancelled) return;
    const opt = s.options[i];
    this.choices[s.id] = opt.id;
    const steps = opt.then ?? (opt.toward ? [{ do: 'move', to: opt.toward }] : []);
    this.program.splice(this.index + 1, 0, ...steps);
  }

  async step_restore(s) {
    const g = this.game;
    const alf = g.alf;
    alf.health = Math.min(alf.maxHealth, alf.health + (s.health ?? alf.maxHealth));
    alf.mana = Math.min(alf.maxMana, alf.mana + (s.mana ?? alf.maxMana));
    const c = s.color ?? [0.5, 0.9, 1];
    const p = alf.position;
    g.fx.glow.burst(60, (k) => {
      const a = (k / 60) * Math.PI * 2;
      return {
        pos: new THREE.Vector3(p.x + Math.cos(a) * 0.9, p.y + 0.1, p.z + Math.sin(a) * 0.9),
        vel: new THREE.Vector3(-Math.cos(a) * 0.4, 1.2 + Math.random() * 1.5, -Math.sin(a) * 0.4),
        life: 1.4, size: 0.1, sizeEnd: 0, color: c.map((v) => v * 2.6), drag: 0.8,
      };
    });
    g.lights.request({ pos: p.clone().setY(p.y + 1), color: c, intensity: 14, distance: 7, life: 1.5 });
    g.audio.play('lanternLit');
    if (s.banner) g.ui.banner(loc(this.lore.lines?.[s.banner] ?? s.banner));
    await this.wait(s.wait ?? 1.2);
  }

  async step_end(s) {
    this.game.finish(s.result || 'victory');
    await this.until(() => false);
  }
}
