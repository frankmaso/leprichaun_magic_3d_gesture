import { HandOverlay, RUNE_GLYPHS } from './HandOverlay.js';
import { t, applyDom } from '../i18n/i18n.js';

/** Glifo di una runa come SVG (per HUD e pulsanti touch). */
export function runeSvg(name) {
  const strokes = RUNE_GLYPHS[name] || RUNE_GLYPHS.default;
  const d = strokes.map((s) => s.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * 40 + 50).toFixed(1)} ${(y * 40 + 50).toFixed(1)}`).join(' ')).join(' ');
  return `<svg viewBox="0 0 100 100"><path d="${d}"/></svg>`;
}

const $ = (s, r = document) => r.querySelector(s);

/** Interfaccia DOM sopra il canvas 3D. */
export class UI {
  constructor() {
    this.touchContainer = $('#touch');
    this.overlay = new HandOverlay($('#hands'), { hands: [], spreadReady: 0 });
    this.overlay.pointerMode = true; // nel gioco l'indice teso diventa un puntatore
    this._sayTimer = 0;
    this._bannerTimer = 0;
    this.calibration = null;
    this.stack = [];
    this.debugEl = $('#debug');
    if (matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window) document.body.classList.add('touch');
  }

  setGestureEngine(engine) {
    this.overlay.engine = engine;
  }

  // ---------- schermate ----------
  show(id) {
    document.querySelectorAll('.screen.show').forEach((el) => el.classList.remove('show'));
    if (id) $(`#${id}`).classList.add('show');
    this.current = id;
  }

  /** Apre una schermata sopra l'attuale (es. impostazioni dal menu o dalla pausa). */
  push(id) {
    this.stack.push(this.current);
    this.show(id);
  }

  pop() {
    this.show(this.stack.pop() ?? null);
  }

  loading(p, label) {
    $('#loading .progress i').style.width = `${Math.round(p * 100)}%`;
    if (label) $('#loading .label').textContent = label;
  }

  buildSpellbar(defs) {
    const bar = $('#spellbar');
    bar.innerHTML = defs.map((d) => `<div class="spell" data-spell="${d.id}" title="${t(d.name)}">${runeSvg(d.rune)}<div class="cd"></div></div>`).join('');
    document.querySelectorAll('#touch .glyph').forEach((g) => { g.innerHTML = runeSvg(g.dataset.rune); });
  }

  refreshTexts() {
    applyDom();
    document.querySelectorAll('#touch .spell-btn').forEach((b) => {
      const lbl = b.querySelector('.lbl');
      if (lbl && !/⟵|⟶/.test(lbl.textContent)) lbl.textContent = t(`spells.${b.dataset.spell}`);
    });
  }

  showHud(on) {
    $('#hud').classList.toggle('hidden', !on);
    document.body.classList.toggle('playing', on);
  }

  showPause(on) {
    this.show(on ? 'pause' : null);
  }

  showDebug(on) {
    this.debugEl.classList.toggle('hidden', !on);
  }

  showEnd(result) {
    if (!result) { this.show(null); return; }
    const end = $('#end');
    $('.t', end).textContent = result === 'victory' ? t(this.academy ? 'academy.done' : this.marsh ? 'marsh.victory' : 'hud.victory') : t('hud.gameOver');
    $('.s', end).textContent = this.academy ? this.academySummary || '' : '';
    $('#btnRetry').classList.toggle('hidden', result === 'victory');
    $('#btnNext').classList.toggle('hidden', !(result === 'victory' && this.nextLevel));
    this.show('end');
  }

  setSlowMo(on) {
    $('#slowmo').classList.toggle('on', on);
  }

  flashRune(rune, x, y, color = [1, 0.85, 0.5]) {
    const c = color.map((v) => Math.round(Math.min(1, v) * 255));
    this.overlay.flashRune(rune, x, y, `rgb(${c[0]},${c[1]},${c[2]})`);
  }

  /** Testo narrato; con portrait (url) diventa una battuta con ritratto. */
  say(text, time = 4, portrait = null) {
    const el = $('#say');
    el.textContent = text;
    el.classList.toggle('speaker', !!portrait);
    if (portrait) {
      const img = document.createElement('img');
      img.src = portrait;
      img.alt = '';
      el.prepend(img);
    }
    el.classList.add('show');
    this._sayTimer = time;
  }

  banner(title, sub = '') {
    const el = $('#banner');
    $('.t', el).textContent = title;
    $('.s', el).textContent = sub;
    el.classList.add('show');
    this._bannerTimer = 2.6;
  }

  /**
   * Puntatore dei gesti (indice teso): null = nascosto.
   * @param {{x:number,y:number,progress:number,label:string,state?:string}|null} p
   */
  pointer(p) {
    const el = $('#pointer');
    if (!el) return;
    document.body.classList.toggle('pointing', !!p);
    if (!p) { el.className = ''; return; }
    el.className = `show ${p.state || 'free'}`;
    el.style.transform = `translate(${p.x * innerWidth}px, ${p.y * innerHeight}px)`;
    el.style.setProperty('--p', String(p.progress));
    const lab = el.querySelector('.label');
    if (lab.textContent !== p.label) lab.textContent = p.label;
  }

  /** Riga di guida in alto al centro (testo vuoto = nascosta). */
  guide(text) {
    const el = $('#guide');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('show', !!text);
  }

  objectives(list) {
    $('#objectives').innerHTML = list.map((o) => `<li class="${o.done ? 'done' : ''}">${o.label}</li>`).join('');
  }

  // ---------- calibrazione ----------
  startCalibration(cal, onDone) {
    this.calibration = { cal, onDone, doneAt: 0 };
    document.body.classList.add('calibrating');
    this.show('calibration');
    cal.start();
  }

  _updateCalibration(dt) {
    const c = this.calibration;
    if (!c) return;
    const cal = c.cal;
    cal.update(dt);
    const box = $('#calibration');
    const step = cal.step;
    $('.instr', box).textContent = cal.done ? t(cal.result?.quality === 3 ? 'calib.done' : 'calib.partial') : t(`calib.${step}`);
    $('.hint', box).textContent = cal.hint ? t(`calib.${cal.hint}`) : '';
    $('.progress i', box).style.width = `${cal.totalProgress * 100}%`;
    const order = ['palm', 'fist', 'pinch'];
    box.querySelectorAll('.steps span').forEach((s) => {
      const i = order.indexOf(s.dataset.step);
      const cur = order.indexOf(step);
      s.classList.toggle('on', s.dataset.step === step);
      s.classList.toggle('done', cal.done || (cur > i && cur >= 0));
    });
    if (cal.done) {
      c.doneAt += dt;
      if (c.doneAt > 1.8) this.endCalibration();
    }
  }

  endCalibration() {
    const c = this.calibration;
    if (!c) return;
    this.calibration = null;
    document.body.classList.remove('calibrating');
    c.onDone?.();
  }

  // ---------- ogni fotogramma ----------
  update(dt, game) {
    this._updateCalibration(dt);
    if (this._sayTimer > 0) {
      this._sayTimer -= dt;
      if (this._sayTimer <= 0) $('#say').classList.remove('show');
    }
    if (this._bannerTimer > 0) {
      this._bannerTimer -= dt;
      if (this._bannerTimer <= 0) $('#banner').classList.remove('show');
    }
    this.overlay.draw(dt);
    if (!game.alf) return;
    const a = game.alf;
    $('#bars .health i').style.width = `${(a.health / a.maxHealth) * 100}%`;
    $('#bars .mana i').style.width = `${(a.mana / a.maxMana) * 100}%`;
    if (game.spells) {
      for (const s of game.spells.status()) {
        for (const el of document.querySelectorAll(`[data-spell="${s.id}"]`)) {
          el.classList.toggle('notready', !s.ready);
          el.classList.toggle('active', s.active);
          const cd = el.querySelector('.cd');
          if (cd) cd.style.setProperty('--cd', Math.max(0, Math.min(1, s.cooldown)).toFixed(3));
        }
      }
    }
    if (game.debug) {
      this._debugT = (this._debugT || 0) + dt;
      if (this._debugT > 0.25) {
        this._debugT = 0;
        const g = game.gestureEngine;
        const s = g?.stats;
        const hands = g ? g.hands.filter((h) => h.present).map((h) => `${h.pose}${h.candidate !== h.pose ? `→${h.candidate} ${(h.holdProgress * 100) | 0}%` : ''}${h.fist.active ? ` ⚡${(h.fist.charge * 100) | 0}` : ''}`).join(' · ') : '—';
        const info = game.renderer.info;
        this.debugEl.innerHTML = [
          `<b>${t('debug.fps')}</b> ${game.qualityMgr.fps.toFixed(0)}`,
          `<b>${t('debug.quality')}</b> ${game.qualityMgr.level} (${game.qualityMgr.mode})`,
          `<b>draw</b> ${info.render.calls} · tri ${(info.render.triangles / 1000).toFixed(0)}k`,
          `<b>${t('debug.detect')}</b> ${s ? s.detectFps : '—'}`,
          `<b>${t('debug.inference')}</b> ${s ? `${s.inferenceMs.toFixed(1)} ms ${game.tracker?.delegate ?? ''}` : '—'}`,
          `<b>${t('debug.tracking')}</b> ${s ? `${(s.quality * 100) | 0}%` : '—'}`,
          `<b>${t('debug.hands')}</b> ${hands || '—'}`,
          `<b>slow-mo</b> ${game.timeScale.toFixed(2)} · <b>fx</b> ${game.fx.glow.particles.length}/${game.fx.smoke.particles.length}`,
        ].join('<br>');
      }
    }
  }
}
