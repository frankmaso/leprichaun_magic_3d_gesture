import * as THREE from 'three';
import { t, loc } from '../i18n/i18n.js';
import { runeSvg } from '../ui/UI.js';

const DWELL = 1.25; // secondi di "mira" su una runa per sceglierla (mano o mouse)
const HIT = 0.085; // raggio di aggancio sullo schermo (in altezze dello schermo)

/**
 * Bivio: rune luminose a terra davanti ad Alf, una per ogni strada.
 * Si sceglie in quattro modi, tutti equivalenti:
 *  - mano: indica la runa con la punta dell'indice finché l'anello si riempie;
 *  - mouse: clic sulla runa, oppure tienici sopra il puntatore;
 *  - touch: tocca la runa;
 *  - tastiera: 1/2/3, oppure ←/→ e Invio.
 * Durante la scelta gli incantesimi sono sospesi.
 */
export class ChoiceSystem {
  constructor(game) {
    this.game = game;
    this.active = null;
    this.layer = document.createElement('div');
    this.layer.id = 'choices';
    document.body.appendChild(this.layer);
    this._key = (e) => this._onKey(e);
  }

  /**
   * @param {{prompt?:any, options:{id:string,label:any,rune?:string,toward:string,color?:number[]}[]}} def
   * @returns {Promise<number>} indice dell'opzione scelta
   */
  open(def) {
    const g = this.game;
    const alf = g.alf;
    const origin = alf.position.clone();
    const opts = def.options.map((o, i) => {
      const wp = g.level.waypoint(o.toward);
      // la runa sta nella direzione vera della strada, ma entro ±30° perché resti inquadrata
      let rel = Math.atan2(wp.x - origin.x, wp.z - origin.z) - alf.heading;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      return { def: o, i, rel, wp, progress: 0 };
    });
    opts.sort((a, b) => a.rel - b.rel);
    const n = opts.length;
    opts.forEach((o, k) => {
      const spread = n === 1 ? 0 : THREE.MathUtils.degToRad(-26 + (52 * k) / (n - 1));
      const ang = alf.heading + THREE.MathUtils.clamp(o.rel, -0.52, 0.52) * 0.35 + spread * 0.65;
      const dist = 4.6;
      const x = origin.x + Math.sin(ang) * dist;
      const z = origin.z + Math.cos(ang) * dist;
      o.pos = new THREE.Vector3(x, g.terrain.heightAt(x, z), z);
      o.dest = new THREE.Vector3(o.wp.x, g.terrain.heightAt(o.wp.x, o.wp.z), o.wp.z);
      o.color = o.def.color ?? [0.55, 0.85, 1];
    });
    // numeri da sinistra a destra sullo schermo (angolo relativo maggiore = più a sinistra)
    opts.reverse();
    opts.forEach((o, k) => {
      o.mesh = this._marker(o);
      g.scene.add(o.mesh);
      o.light = g.lights.request({ pos: o.pos.clone().setY(o.pos.y + 0.8), color: o.color, intensity: 6, distance: 6, life: Infinity, fade: false });
      o.el = document.createElement('button');
      o.el.className = 'choice';
      o.el.style.setProperty('--c', `rgb(${o.color.map((c) => Math.round(Math.min(1, c) * 255)).join(',')})`);
      o.el.innerHTML = `<span class="ring"></span><span class="rune">${runeSvg(o.def.rune || 'default')}</span><span class="key">${k + 1}</span><span class="label">${loc(this._text(o.def.label))}</span>`;
      o.el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this._pick(o); });
      o.el.addEventListener('pointerenter', () => { this.focus = k; });
      this.layer.appendChild(o.el);
    });
    // camera: guarda le rune
    const mid = opts.reduce((v, o) => v.add(o.pos), new THREE.Vector3()).multiplyScalar(1 / n);
    g.cameraRig.setFocus(mid.clone().setY(mid.y + 0.6));
    alf.lookTarget = mid.clone().setY(mid.y + 1);

    this.focus = -1;
    this.layer.classList.add('show');
    document.body.classList.add('choosing');
    g.ui.objectives([{ id: 'choice', done: false, label: loc(this._text(def.prompt)) || t('choice.prompt') }]);
    if (n === 1) g.ui.banner(t('marsh.remaining'), t('marsh.follow'));
    else g.ui.banner(t('choice.title'), t(g.gestureEngine ? 'choice.hintHand' : 'choice.hint'));
    g.audio.play('rune');
    addEventListener('keydown', this._key, true);
    return new Promise((resolve) => {
      this.active = { opts, resolve, def, t: 0 };
    });
  }

  get choosing() {
    return !!this.active;
  }

  _text(v) {
    const lore = this.game.data.lore;
    return typeof v === 'string' ? lore.lines?.[v] ?? lore.choices?.[v] ?? v : v;
  }

  _marker(o) {
    const g = this.game;
    const grp = new THREE.Group();
    grp.position.copy(o.pos);
    const col = new THREE.Color(...o.color);
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.5),
      new THREE.MeshBasicMaterial({ map: g.sprites.ring, color: col.clone().multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    ring.renderOrder = 14;
    grp.add(ring);
    // colonna di luce morbida
    const geo = new THREE.CylinderGeometry(0.32, 0.5, 2.6, 20, 1, true);
    geo.translate(0, 1.3, 0);
    const beam = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { uColor: { value: col.clone().multiplyScalar(1.6) }, uTime: { value: 0 }, uHover: { value: 0 } },
      vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 w=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=normalize(-w.xyz); gl_Position=projectionMatrix*w; }',
      fragmentShader: 'uniform vec3 uColor; uniform float uTime; uniform float uHover; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float rim=pow(1.0-abs(dot(vN,vV)),1.5); float fade=pow(1.0-vUv.y,1.6); float flick=0.8+0.2*sin(uTime*3.0+vUv.y*9.0); gl_FragColor=vec4(uColor*(0.35+rim*0.65)*fade*flick*(0.45+uHover*0.9),1.0); }',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    beam.renderOrder = 14;
    grp.add(beam);
    o.ring = ring;
    o.beam = beam;
    return grp;
  }

  _onKey(e) {
    if (!this.active) return;
    const opts = this.active.opts;
    const num = /^(Digit|Numpad)(\d)$/.exec(e.code);
    let handled = true;
    if (num && +num[2] >= 1 && +num[2] <= opts.length) this._pick(opts[+num[2] - 1]);
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.focus = this.focus <= 0 ? opts.length - 1 : this.focus - 1;
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') this.focus = (this.focus + 1) % opts.length;
    else if ((e.code === 'Enter' || e.code === 'Space') && this.focus >= 0) this._pick(opts[this.focus]);
    else handled = false;
    if (handled) { e.preventDefault(); e.stopImmediatePropagation(); }
  }

  /** Azioni di gioco durante la scelta: un clic o un tocco su una runa la sceglie. */
  handleAction(a) {
    if (!this.active || !a.aim || (a.phase !== 'start' && a.phase !== 'fire')) return;
    if (a.source === 'gesture') return; // la mano sceglie per permanenza, non lanciando
    const o = this._hit(a.aim, 1.6);
    if (o) this._pick(o);
  }

  _hit(p, k = 1) {
    if (!p) return null;
    const aspect = innerWidth / innerHeight;
    let best = null;
    let bd = HIT * k;
    for (const o of this.active.opts) {
      const d = Math.hypot((o.screen.x - p.x) * aspect, o.screen.y - p.y);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  _pick(o) {
    const act = this.active;
    if (!act || act.done) return;
    act.done = true;
    const g = this.game;
    g.audio.play('plateOn');
    g.fx.glow.burst(40, () => ({
      pos: o.pos.clone().add(new THREE.Vector3(0, 0.3, 0)),
      vel: new THREE.Vector3((Math.random() - 0.5) * 2, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 2),
      life: 0.9, size: 0.12, sizeEnd: 0, color: o.color.map((c) => c * 3), drag: 1.5,
    }));
    // una scia di lucciole indica la strada scelta
    const dir = o.dest.clone().sub(o.pos);
    const len = dir.length();
    dir.normalize();
    for (let k = 0; k < 24; k++) {
      g.fx.glow.spawn({
        pos: o.pos.clone().add(new THREE.Vector3(0, 0.8, 0)),
        vel: dir.clone().multiplyScalar(Math.min(14, len / 1.6) * (0.6 + Math.random() * 0.5)).add(new THREE.Vector3(0, 0.3, 0)),
        life: 1.6 + Math.random() * 0.6, size: 0.09, sizeEnd: 0.02, color: o.color.map((c) => c * 2.5), drag: 0.6, fadeIn: 0.1 + k * 0.02,
      });
    }
    for (const q of act.opts) q.el.classList.toggle(q === o ? 'chosen' : 'faded', true);
    g.events.emit('choice', { id: act.def.id, option: o.def.id });
    setTimeout(() => this._close(o), 650);
  }

  _close(o) {
    const act = this.active;
    if (!act) return;
    const g = this.game;
    removeEventListener('keydown', this._key, true);
    for (const q of act.opts) {
      g.scene.remove(q.mesh);
      q.mesh.traverse((m) => { m.geometry?.dispose(); m.material?.dispose(); });
      q.light.dead = true;
      q.el.remove();
    }
    this.layer.classList.remove('show');
    document.body.classList.remove('choosing');
    g.ui.objectives([]);
    // Il dito usato per scegliere non deve iniziare una presa dopo il bivio.
    g.endChoiceInput();
    this.active = null;
    act.resolve(o ? o.i : 0);
  }

  /** Annulla senza scegliere (ritorno al menu, riprova). */
  cancel() {
    if (this.active) this._close(null);
  }

  update(dt) {
    const act = this.active;
    if (!act) return;
    act.t += dt;
    const g = this.game;
    // posizioni sullo schermo
    for (const o of act.opts) {
      o.screen = g.toScreen(o.pos.clone().setY(o.pos.y + 1.1));
      o.el.style.transform = `translate(${(o.screen.x * innerWidth).toFixed(1)}px, ${(o.screen.y * innerHeight).toFixed(1)}px) translate(-50%, -50%)`;
    }
    if (act.done) return;
    // cursori: mani presenti + puntatore del mouse (se si è mosso di recente)
    const cursors = [];
    for (const h of g.gestureEngine?.hands ?? []) if (h.present && !h.missing && h.features && h.pose === 'point') cursors.push(h.features.indexTip);
    if (!cursors.length && g.input.mouseActive) cursors.push(g.input.mouse);
    const hovered = new Set(cursors.map((c) => this._hit(c)).filter(Boolean));
    act.opts.forEach((o, k) => {
      const hot = hovered.has(o) || this.focus === k;
      if (hovered.has(o)) o.progress = Math.min(1, o.progress + dt / DWELL);
      else o.progress = Math.max(0, o.progress - dt * 1.5);
      o.hover = THREE.MathUtils.damp(o.hover ?? 0, hot ? 1 : 0, 8, dt);
      o.el.style.setProperty('--p', o.progress.toFixed(3));
      o.el.classList.toggle('hot', hot);
      o.beam.material.uniforms.uTime.value = act.t;
      o.beam.material.uniforms.uHover.value = o.hover;
      o.ring.rotation.z += dt * (0.3 + o.hover * 1.5);
      o.ring.scale.setScalar(1 + o.hover * 0.25 + Math.sin(act.t * 2 + k) * 0.04);
      o.light.intensity = 5 + o.hover * 10;
      if (Math.random() < dt * (6 + o.hover * 20)) {
        const a = Math.random() * Math.PI * 2;
        g.fx.glow.spawn({
          pos: o.pos.clone().add(new THREE.Vector3(Math.cos(a) * 0.55, 0.1, Math.sin(a) * 0.55)),
          vel: new THREE.Vector3(0, 0.6 + Math.random() * 0.8, 0),
          life: 1.4, size: 0.06, sizeEnd: 0, color: o.color.map((c) => c * 2.2),
        });
      }
      if (o.progress >= 1) this._pick(o);
    });
  }
}
