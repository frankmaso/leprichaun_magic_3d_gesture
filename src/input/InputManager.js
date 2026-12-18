import { EventBus } from '../core/EventBus.js';

/**
 * Tutte le sorgenti (gesti, tastiera/mouse, touch) diventano le stesse AZIONI:
 *   { spell, phase: 'start'|'update'|'end'|'fire'|'cancel', aim:{x,y}, level, strength, dir, velocity }
 * più azioni d'interfaccia: { ui: 'pause'|'debug'|'painterly' }.
 *
 * Il collegamento incantesimo ↔ ingresso sta in spells.json, campo "trigger".
 * Tipi di gesto: hold:<posa> · push · swipe · pinch · spread · sequence:<id>
 */
export class InputManager extends EventBus {
  constructor(spellDefs) {
    super();
    this.spellDefs = spellDefs;
    this.enabled = true;
    this.preparingSources = new Set();
    this.mouse = { x: 0.5, y: 0.5 };
  }

  /** Tipo di comportamento dell'incantesimo, dal suo gesto. */
  static kind(def) {
    const g = def.trigger?.gesture || '';
    if (g.startsWith('hold:')) return 'hold';
    if (g === 'push') return 'charge';
    if (g === 'pinch') return 'drag';
    return 'instant';
  }

  action(a) {
    if (!this.enabled && !a.ui) return;
    this.emit('action', a);
  }

  setPreparing(source, on) {
    if (on) this.preparingSources.add(source);
    else this.preparingSources.delete(source);
  }

  /** Il mouse si è mosso negli ultimi 3 s (per la scelta "a permanenza" ai bivi). */
  get mouseActive() {
    return performance.now() - (this.mouseMovedAt ?? -1e9) < 3000;
  }

  get preparing() {
    return this.preparingSources.size > 0;
  }
}

/** Gesti → azioni. */
export class GestureInput {
  /** @param {import('../gestures/GestureEngine.js').GestureEngine} engine */
  constructor(engine, input) {
    this.engine = engine;
    this.input = input;
    const defs = input.spellDefs;
    // un incantesimo può avere più gesti: "gesture" oppure "gestures": [...]
    const gestures = (d) => [].concat(d.trigger?.gestures ?? d.trigger?.gesture ?? []);
    const by = (g) => defs.filter((d) => gestures(d).includes(g));
    this.charging = new Map();
    this.grabOwner = null;
    this.offs = [
      engine.on('pose:start', (e) => {
        for (const d of by(`hold:${e.pose}`)) input.action({ spell: d.id, phase: 'start', aim: { x: e.x, y: e.y }, source: 'gesture' });
      }),
      engine.on('pose:end', (e) => {
        for (const d of by(`hold:${e.pose}`)) input.action({ spell: d.id, phase: 'end', source: 'gesture' });
      }),
      engine.on('push', (e) => {
        for (const d of by('push')) input.action({ spell: d.id, phase: 'fire', strength: e.strength, aim: { x: e.x, y: e.y }, source: 'gesture' });
        this.charging.delete(e.hand);
      }),
      engine.on('swipe', (e) => {
        for (const d of by('swipe')) input.action({ spell: d.id, phase: 'fire', dir: e.dir, aim: { x: e.x, y: e.y }, source: 'gesture' });
      }),
      engine.on('pinch:start', (e) => {
        if (this.grabOwner !== null) return;
        this.grabOwner = e.hand;
        for (const d of by('pinch')) input.action({ spell: d.id, phase: 'start', aim: { x: e.x, y: e.y }, source: 'gesture' });
      }),
      engine.on('pinch:move', (e) => {
        if (this.grabOwner !== e.hand) return;
        for (const d of by('pinch')) input.action({ spell: d.id, phase: 'update', aim: { x: e.x, y: e.y }, source: 'gesture' });
      }),
      engine.on('pinch:cancel', (e) => {
        if (this.grabOwner !== e.hand) return;
        this.grabOwner = null;
        for (const d of by('pinch')) input.action({ spell: d.id, phase: 'cancel', source: 'gesture' });
      }),
      engine.on('pinch:end', (e) => {
        if (this.grabOwner !== e.hand) return;
        this.grabOwner = null;
        for (const d of by('pinch')) input.action({ spell: d.id, phase: 'end', velocity: { x: e.vx, y: e.vy }, aim: { x: e.x, y: e.y }, source: 'gesture' });
      }),
      engine.on('spread', (e) => {
        for (const d of by('spread')) input.action({ spell: d.id, phase: 'fire', strength: e.strength, aim: { x: e.x, y: e.y }, source: 'gesture' });
      }),
      engine.on('burst', (e) => {
        if (this.charging.has(e.hand)) {
          for (const d of this.pushDefs) input.action({ spell: d.id, phase: 'cancel', source: 'gesture' });
          this.charging.delete(e.hand);
        }
        for (const d of by('burst')) input.action({ spell: d.id, phase: 'fire', strength: 1, aim: { x: e.x, y: e.y }, source: 'gesture' });
      }),
      engine.on('sight', () => {
        for (const d of by('sight')) input.action({ spell: d.id, phase: 'fire', source: 'gesture' });
      }),
      engine.on('sequence', (e) => {
        for (const d of by(`sequence:${e.id}`)) input.action({ spell: d.id, phase: 'fire', source: 'gesture' });
      }),
    ];
    this.pushDefs = by('push');
    this.holdPoses = new Set(defs.flatMap(gestures).filter((g) => g.startsWith('hold:')).map((g) => g.slice(5)));
  }

  /** Ogni fotogramma: carica del colpo e "preparazione" (rallenta il tempo). */
  update() {
    const input = this.input;
    let preparing = false;
    for (const h of this.engine.hands) {
      if (!h.present) {
        if (this.charging.has(h.id)) {
          for (const d of this.pushDefs) input.action({ spell: d.id, phase: 'cancel', source: 'gesture' });
          this.charging.delete(h.id);
        }
        continue;
      }
      const f = h.features;
      if (h.fist.active && h.fist.charge > 0.05) {
        this.charging.set(h.id, true);
        for (const d of this.pushDefs) input.action({ spell: d.id, phase: 'update', level: h.fist.charge, aim: { x: f.center.x, y: f.center.y }, source: 'gesture' });
        preparing = true;
      } else if (this.charging.has(h.id) && !h.fist.active) {
        // il pugno si è aperto senza spinta: annulla
        this.charging.delete(h.id);
        for (const d of this.pushDefs) input.action({ spell: d.id, phase: 'cancel', source: 'gesture' });
      }
      // niente rallentatore per pose incerte o per il puntatore: la mano resta spesso
      // inquadrata (PC, TV) e il gioco sembrerebbe sempre lento
    }
    if (this.engine.spreadReady > 0.1) preparing = true;
    input.setPreparing('gesture', preparing);
  }

  dispose() {
    this.offs.forEach((off) => off());
  }
}

/** Tastiera e mouse → azioni. */
export class KeyboardMouseInput {
  constructor(input, canvas) {
    this.input = input;
    this.canvas = canvas;
    this.held = new Map(); // codice → { def, t0, arg }
    this.mouseHist = [];
    const keymap = new Map();
    for (const d of input.spellDefs) {
      for (const k of d.trigger?.keys || []) {
        const [code, arg] = k.split(':');
        keymap.set(code, { def: d, arg: arg !== undefined ? Number(arg) : undefined });
      }
    }
    this.keymap = keymap;
    const aim = () => ({ ...input.mouse });

    const down = (code, e) => {
      if (code === 'Escape') return input.action({ ui: 'pause' });
      if (code === 'KeyD' && !keymap.has('KeyD')) return input.action({ ui: 'debug' });
      if (code === 'KeyP' && !keymap.has('KeyP')) return input.action({ ui: 'painterly' });
      const m = keymap.get(code);
      if (!m || this.held.has(code)) return;
      e?.preventDefault?.();
      const kind = InputManager.kind(m.def);
      this.held.set(code, { ...m, t0: performance.now(), kind });
      if (kind === 'hold') input.action({ spell: m.def.id, phase: 'start', aim: aim(), source: 'keyboard' });
      else if (kind === 'charge') input.action({ spell: m.def.id, phase: 'start', level: 0, aim: aim(), source: 'keyboard' });
      else if (kind === 'drag') input.action({ spell: m.def.id, phase: 'start', aim: aim(), source: 'keyboard' });
      else input.action({ spell: m.def.id, phase: 'fire', dir: m.arg ?? 1, aim: aim(), source: 'keyboard' });
    };
    const up = (code) => {
      const h = this.held.get(code);
      if (!h) return;
      this.held.delete(code);
      if (h.kind === 'hold') input.action({ spell: h.def.id, phase: 'end', source: 'keyboard' });
      else if (h.kind === 'charge') {
        const level = Math.min(1, (performance.now() - h.t0) / 1200);
        input.action({ spell: h.def.id, phase: 'fire', strength: Math.max(0.2, level), aim: aim(), source: 'keyboard' });
      } else if (h.kind === 'drag') {
        input.action({ spell: h.def.id, phase: 'end', velocity: this._mouseVelocity(), aim: aim(), source: 'keyboard' });
      }
    };
    this._kd = (e) => { if (!e.repeat && !e.target.closest?.('input,select,textarea')) down(e.code, e); };
    this._ku = (e) => up(e.code);
    this._md = (e) => {
      if (e.target !== canvas) return;
      this._setMouse(e);
      down(`Mouse${e.button}`, e);
    };
    this._mu = (e) => up(`Mouse${e.button}`);
    this._mm = (e) => {
      this._setMouse(e);
      for (const h of this.held.values()) {
        if (h.kind === 'drag') input.action({ spell: h.def.id, phase: 'update', aim: { ...input.mouse }, source: 'keyboard' });
      }
    };
    this._ctx = (e) => { if (e.target === canvas) e.preventDefault(); };
    addEventListener('keydown', this._kd);
    addEventListener('keyup', this._ku);
    addEventListener('mousedown', this._md);
    addEventListener('mouseup', this._mu);
    addEventListener('mousemove', this._mm);
    addEventListener('contextmenu', this._ctx);
    addEventListener('blur', () => { for (const code of [...this.held.keys()]) up(code); });
  }

  _setMouse(e) {
    if (e.pointerType !== 'touch' && !e.sourceCapabilities?.firesTouchEvents) this.input.mouseMovedAt = performance.now();
    this.input.mouse.x = e.clientX / innerWidth;
    this.input.mouse.y = e.clientY / innerHeight;
    const t = performance.now() / 1000;
    this.mouseHist.push({ t, x: this.input.mouse.x, y: this.input.mouse.y });
    while (this.mouseHist.length && t - this.mouseHist[0].t > 0.15) this.mouseHist.shift();
  }

  _mouseVelocity() {
    const h = this.mouseHist;
    if (h.length < 2) return { x: 0, y: 0 };
    const a = h[0];
    const b = h[h.length - 1];
    const dt = Math.max(0.016, b.t - a.t);
    return { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt };
  }

  update() {
    let charging = false;
    for (const h of this.held.values()) {
      if (h.kind === 'charge') {
        charging = true;
        const level = Math.min(1, (performance.now() - h.t0) / 1200);
        this.input.action({ spell: h.def.id, phase: 'update', level, aim: { ...this.input.mouse }, source: 'keyboard' });
      }
      if (h.kind === 'drag') charging = true;
    }
    this.input.setPreparing('keyboard', charging);
  }
}

/**
 * Touch: pulsanti degli incantesimi generati da spells.json (campo trigger.touch)
 * e trascinamento diretto sulle rocce per la telecinesi.
 */
export class TouchInput {
  constructor(input, container, canvas, t) {
    this.input = input;
    this.container = container;
    this.charge = null;
    this.drag = null;
    this.aim = { x: 0.5, y: 0.45 };
    const defs = input.spellDefs;
    container.innerHTML = '';
    for (const d of defs) {
      const mode = d.trigger?.touch;
      if (!mode || mode === 'drag') continue;
      if (mode === 'swipe') {
        for (const dir of [-1, 1]) {
          const b = this._button(d, dir < 0 ? '⟵' : '⟶', t);
          b.addEventListener('pointerdown', (e) => { e.preventDefault(); input.action({ spell: d.id, phase: 'fire', dir, aim: this.aim, source: 'touch' }); });
        }
        continue;
      }
      const b = this._button(d, '', t);
      if (mode === 'hold') {
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); input.action({ spell: d.id, phase: 'start', aim: this.aim, source: 'touch' }); });
        const end = () => input.action({ spell: d.id, phase: 'end', source: 'touch' });
        b.addEventListener('pointerup', end);
        b.addEventListener('pointercancel', end);
      } else if (mode === 'charge') {
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); this.charge = { def: d, t0: performance.now() }; input.action({ spell: d.id, phase: 'start', level: 0, aim: this.aim, source: 'touch' }); });
        const end = () => {
          if (!this.charge) return;
          const level = Math.min(1, (performance.now() - this.charge.t0) / 1200);
          input.action({ spell: d.id, phase: 'fire', strength: Math.max(0.2, level), aim: this.aim, source: 'touch' });
          this.charge = null;
        };
        b.addEventListener('pointerup', end);
        b.addEventListener('pointercancel', end);
      } else {
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); input.action({ spell: d.id, phase: 'fire', aim: this.aim, source: 'touch' }); });
      }
    }
    // tocco sulla scena: mira; trascinamento da una roccia: telecinesi
    const tk = defs.find((d) => d.trigger?.touch === 'drag');
    const hist = [];
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      const p = { x: e.clientX / innerWidth, y: e.clientY / innerHeight };
      this.aim = p;
      if (tk) {
        this.drag = { id: e.pointerId, def: tk };
        hist.length = 0;
        input.action({ spell: tk.id, phase: 'start', aim: p, source: 'touch' });
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      const p = { x: e.clientX / innerWidth, y: e.clientY / innerHeight };
      const t1 = performance.now() / 1000;
      hist.push({ t: t1, ...p });
      while (hist.length && t1 - hist[0].t > 0.15) hist.shift();
      input.action({ spell: this.drag.def.id, phase: 'update', aim: p, source: 'touch' });
    });
    const endDrag = (e) => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      let v = { x: 0, y: 0 };
      if (hist.length > 1) {
        const a = hist[0];
        const b = hist[hist.length - 1];
        const dt = Math.max(0.016, b.t - a.t);
        v = { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt };
      }
      input.action({ spell: this.drag.def.id, phase: 'end', velocity: v, source: 'touch' });
      this.drag = null;
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
  }

  _button(def, label, t) {
    const b = document.createElement('button');
    b.className = 'spell-btn';
    b.dataset.spell = def.id;
    b.innerHTML = `<span class="glyph" data-rune="${def.rune}"></span><span class="lbl">${label || t(def.name)}</span><span class="cd"></span>`;
    this.container.appendChild(b);
    return b;
  }

  update() {
    if (this.charge) {
      const level = Math.min(1, (performance.now() - this.charge.t0) / 1200);
      this.input.action({ spell: this.charge.def.id, phase: 'update', level, aim: this.aim, source: 'touch' });
    }
    this.input.setPreparing('touch', !!this.charge || !!this.drag);
  }
}
