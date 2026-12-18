import * as THREE from 'three';
import { EventBus } from './EventBus.js';
import { QualityManager } from './QualityManager.js';
import { AssetLoader } from './AssetLoader.js';
import { damp } from './math.js';
import { PostFX } from '../fx/PostFX.js';
import { LightPool } from '../fx/LightPool.js';
import { ParticlePool } from '../fx/Particles.js';
import { softSprite, smokeSprite } from '../world/ProcTextures.js';
import { wind } from '../world/Wind.js';
import { Level } from '../world/Level.js';
import { Director } from '../world/Director.js';
import { Alf } from '../entities/Alf.js';
import { SpriteHero } from '../entities/SpriteHero.js';
import { preloadCreatureSprites } from '../entities/enemies/CreatureSprite.js';
import { setHeroName } from '../i18n/i18n.js';
import { updateShadowShared } from '../entities/enemies/ShadowCreature.js';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera.js';
import { SpellSystem } from '../spells/SpellSystem.js';
import { InputManager, KeyboardMouseInput, TouchInput, GestureInput } from '../input/InputManager.js';
import { t } from '../i18n/i18n.js';
import { ChoiceSystem } from '../world/ChoiceSystem.js';

function ringTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 80, 128, 128, 126);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

/**
 * Il gioco: renderer, scena, ciclo, sistemi. È anche il "contesto del mondo"
 * passato a entità e incantesimi (world.scene, world.alf, world.enemies, …).
 */
export class Game extends EventBus {
  constructor({ canvas, ui, audio, data, base = './' }) {
    super();
    this.canvas = canvas;
    this.ui = ui;
    this.audio = audio;
    this.data = data;
    this.events = new EventBus();
    this.base = base;
    this.assets = new AssetLoader(base);
    this.paused = true;
    this.state = 'menu';
    this.timeScale = 1;
    this.enemies = [];
    this.debug = localStorage.getItem('debug') === '1';
    this.painterly = localStorage.getItem('painterly') === '1';

    this.qualityMgr = new QualityManager(data.quality, (preset) => this.applyQuality(preset));
    const q = this.qualityMgr.preset;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
    renderer.setPixelRatio(this.qualityMgr.pixelRatio(innerWidth, innerHeight));
    renderer.setSize(innerWidth, innerHeight, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.NoToneMapping; // il tone mapping ACES è nel post-processing
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.info.autoReset = false;
    this.renderer = renderer;
    this.assets.renderer = renderer;

    this.scene = new THREE.Scene();
    this.camera3 = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 400);
    this.post = new PostFX(renderer, this.scene, this.camera3, q);
    this.post.setPainterly(this.painterly);
    this.lights = new LightPool(this.scene, q.lights);
    this.sprites = { soft: softSprite(), smoke: smokeSprite(), ring: ringTexture() };
    this.fx = {
      glow: new ParticlePool({ max: 2500, texture: this.sprites.soft, additive: true, renderOrder: 15 }),
      smoke: new ParticlePool({ max: 700, texture: this.sprites.smoke, additive: false, renderOrder: 8 }),
    };
    this.scene.add(this.fx.smoke.mesh, this.fx.glow.mesh);
    this.applyQuality(q);

    this.input = new InputManager(data.spells.spells);
    this.input.on('action', (a) => this._onAction(a));
    this.keyboard = new KeyboardMouseInput(this.input, canvas);
    this.choice = new ChoiceSystem(this);
    this._swallow = new Set();
    this.touch = new TouchInput(this.input, ui.touchContainer, canvas, t);

    addEventListener('resize', () => this.resize());
    this._last = performance.now();
    this.ready = false;
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  /** La camera "di gioco" (tremolio, scatto del campo visivo) per entità e incantesimi. */
  get camera() {
    return this.cameraRig;
  }

  get quality() {
    return this.qualityMgr.preset;
  }

  applyQuality(q) {
    this.renderer && this.resize();
    this.post?.applyQuality(q);
    this.lights?.setCount(q.lights);
    if (this.fx) {
      this.fx.glow.limit = Math.round(this.fx.glow.max * Math.max(0.3, q.particles));
      this.fx.smoke.limit = Math.round(this.fx.smoke.max * Math.max(0.3, q.particles));
    }
    this.level?.applyQuality(q);
    if (this.tracker) this.tracker.maxFps = q.detectFps;
    this.events.emit('quality', { level: this.qualityMgr?.level });
  }

  resize() {
    const w = innerWidth;
    const h = innerHeight;
    const ratio = this.qualityMgr.pixelRatio(w, h);
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.post?.setSize(w, h);
    this.camera3.aspect = w / h;
    this.camera3.updateProjectionMatrix();
  }

  /** Collega il Gesture Engine (dopo il permesso della fotocamera). */
  attachGestures(engine, tracker) {
    this.gestureEngine = engine;
    this.tracker = tracker;
    if (tracker) tracker.maxFps = this.quality.detectFps;
    this.gestureInput?.dispose();
    this.gestureInput = new GestureInput(engine, this.input);
  }

  async loadLevel(id, onProgress) {
    const def = await this.assets.json(`data/levels/${id}.json`);
    this.levelDef = def;
    // eroe: characters.json → "player" (o ?hero=alf nell'indirizzo, o "hero.character" nel livello)
    const chars = this.data.characters;
    const heroId = def.hero?.character || new URLSearchParams(location.search).get('hero') || chars.player;
    this.heroDef = chars.characters[heroId] ?? chars.characters[chars.player];
    this.alf = this.heroDef?.type === 'sprite' ? new SpriteHero(null) : new Alf(null);
    setHeroName(this.heroDef?.name ?? 'Alf');
    if (this.alf.load) await this.alf.load(this.heroDef, this.base, this.renderer, this.sprites.soft);
    this.alf.camera = this.camera3;
    await preloadCreatureSprites(this.data.enemies.enemies, this.base, this.renderer);
    this.level = new Level(def, this);
    this.rocks = this.level.rocks;
    await this.level.build(onProgress);
    this.alf.terrain = this.terrain;
    this.scene.add(this.alf.root);
    if (def.hero?.model) await this._loadHeroModel(def.hero);
    this.cameraRig = new ThirdPersonCamera(this.camera3, this.alf, this.terrain);
    this.spells = new SpellSystem(this, this.data.spells.spells);
    this.director = new Director(this, this.level, this.data.lore, this.data.enemies.enemies);
    // posizione iniziale per lo sfondo del menu
    const start = def.script.find((s) => s.do === 'place');
    if (start) this.director.step_place(start);
    this.ready = true;
  }

  async _loadHeroModel(hero) {
    try {
      const gltf = await this.assets.gltf(hero.model);
      this.alf.body.visible = false;
      const m = gltf.scene;
      m.scale.setScalar(hero.scale ?? 1);
      m.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      this.alf.root.add(m);
      if (gltf.animations?.length) {
        this.heroMixer = new THREE.AnimationMixer(m);
        this.heroMixer.clipAction(gltf.animations[0]).play();
      }
    } catch (e) {
      console.warn('[hero] modello non caricato, uso il segnaposto', e);
    }
  }

  /** @param {number|string} [from] passo dello script da cui partire (debug: ?step=waves) */
  start(from = 0) {
    this.state = 'playing';
    this.paused = false;
    this.alf.health = this.alf.maxHealth;
    this.alf.mana = this.alf.maxMana;
    this.audio.startMusic(this.levelDef.music);
    this.ui.showHud(true);
    const steps = this.levelDef.script;
    let idx = typeof from === 'number' ? from : steps.findIndex((s) => s.do === from || s.id === from);
    if (idx < 0) idx = 0;
    if (idx > 0) {
      if (this.level.marsh && idx > steps.findIndex(s => s.do === 'sight')) this.level.marsh.restore(from, this.director.choices);
      // posiziona Alf sull'ultimo punto raggiunto prima di quel passo
      const prev = steps.slice(0, idx).reverse().find((s) => s.do === 'move' || s.do === 'place');
      if (prev) this.director.step_place({ at: prev.to || prev.at });
    }
    this.director.run(idx);
  }

  pause(on = true) {
    if (this.state !== 'playing' && this.state !== 'paused') return;
    this.paused = on;
    this.state = on ? 'paused' : 'playing';
    if (on) this.spells.cancelAll();
    this.ui.showPause(on);
  }

  /** Alf è caduto: riprova dall'ultimo punto di controllo (inizio ondate/enigma). */
  gameOver() {
    if (this.state !== 'playing') return;
    this.state = 'over';
    this.paused = true;
    this.spells.cancelAll();
    this.audio.setCombat(false);
    this.ui.showEnd('gameOver');
  }

  retry() {
    this.director.cancel();
    for (const e of this.enemies) e.alive && e.destroy();
    this.enemies.length = 0;
    this.alf.health = this.alf.maxHealth;
    this.alf.mana = this.alf.maxMana;
    this.state = 'playing';
    this.paused = false;
    this.ui.showEnd(null);
    const from = this.director.checkpoint;
    const old = this.director;
    this.director = new Director(this, this.level, this.data.lore, this.data.enemies.enemies);
    this.director.checkpoint = from;
    this.director.program = old.program; // mantiene la strada scelta ai bivi
    this.director.choices = old.choices;
    this.director.run(from);
  }

  finish(result) {
    this.state = 'end';
    if (this.levelDef.id === 'marsh' && result === 'victory') {
      try { localStorage.removeItem('lms.marsh.v1'); } catch {}
    }
    this.ui.nextLevel = this.levelDef.next || null;
    this.audio.play('victory');
    this.audio.setCombat(false);
    this.ui.showEnd(result);
  }

  canCast() {
    return this.state === 'playing' && !this.paused;
  }

  setPainterly(on) {
    this.painterly = on;
    localStorage.setItem('painterly', on ? '1' : '0');
    this.post.setPainterly(on);
  }

  setDebug(on) {
    this.debug = on;
    localStorage.setItem('debug', on ? '1' : '0');
    this.ui.showDebug(on);
  }

  endChoiceInput() {
    this.gestureEngine?.endChoice();
    this._swallow.clear();
  }

  _onAction(a) {
    if (a.ui === 'pause') {
      if (this.state === 'playing') this.pause(true);
      else if (this.state === 'paused') this.pause(false);
      return;
    }
    if (a.ui === 'debug') return this.setDebug(!this.debug);
    if (a.ui === 'painterly') return this.setPainterly(!this.painterly);
    if (!this.spells || !this.canCast()) return;
    // durante un bivio le azioni servono solo a scegliere la runa
    if (this.choice?.choosing) {
      if (a.phase === 'start' && a.spell) this._swallow.add(a.spell);
      return this.choice.handleAction(a);
    }
    // ignora il seguito (rilascio, lancio) di un'azione iniziata durante la scelta
    if (this._swallow.has(a.spell)) {
      if (a.phase === 'fire' || a.phase === 'end' || a.phase === 'cancel') this._swallow.delete(a.spell);
      return;
    }
    if (this.director?.academy && a.spell !== this.director.academy.id &&
        a.phase !== 'cancel' && a.phase !== 'end') {
      if (this.director.academy.id) this.director.academy.mismatch(a);
      return;
    }
    this.spells.handle(a);
    if (a.phase === 'start' && a.spell === 'telekinesis' && !this.spells.isActive('telekinesis')) this.audio.play('fizzle');
  }

  // ------------------------------------------------------------------
  // Mira: schermo ↔ mondo
  // ------------------------------------------------------------------

  /** Proiezione di un punto del mondo in coordinate schermo 0..1. */
  toScreen(pos) {
    const v = pos.clone().project(this.camera3);
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2, behind: v.z > 1 };
  }

  screenRay(aim = { x: 0.5, y: 0.45 }) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(aim.x * 2 - 1, -(aim.y * 2 - 1)), this.camera3);
    return ray.ray;
  }

  cameraForward() {
    const f = new THREE.Vector3();
    this.camera3.getWorldDirection(f);
    return f.setY(0).normalize();
  }

  /** Punto del terreno sotto la mira (o lontano davanti). */
  aimPoint(aim) {
    const ray = this.screenRay(aim);
    const p = new THREE.Vector3();
    for (let d = 2; d < 40; d += 0.5) {
      p.copy(ray.origin).addScaledVector(ray.direction, d);
      if (p.y < this.terrain.heightAt(p.x, p.z) + 0.6) return p;
    }
    return ray.origin.clone().addScaledVector(ray.direction, 25);
  }

  /** Mira assistita: il bersaglio più vicino alla mira sullo schermo, con tolleranza ampia. */
  findTarget(aim) {
    const a = aim || { x: 0.5, y: 0.45 };
    const aspect = innerWidth / innerHeight;
    let best = null;
    let bestScore = Infinity;
    const cands = [...this.enemies.filter((e) => e.targetable), ...(this.level?.lanterns.filter((l) => l.targetable) ?? [])];
    for (const e of cands) {
      const s = this.toScreen(e.center());
      if (s.behind) continue;
      const d = Math.hypot((s.x - a.x) * aspect, s.y - a.y);
      const near = e.position.distanceTo(this.alf.position);
      // i nemici vicini ad Alf sono più "attraenti"; la lanterna solo se mirata
      const score = d - (e.isPuzzleTarget ? -0.05 : Math.max(0, 8 - near) * 0.03);
      if (score < bestScore && d < (e.isPuzzleTarget ? 0.3 : 0.55)) { bestScore = score; best = e; }
    }
    if (!best) {
      // nessuno vicino alla mira: il nemico più minaccioso davanti
      let bd = Infinity;
      for (const e of this.enemies) {
        if (!e.targetable) continue;
        const s = this.toScreen(e.center());
        if (s.behind || s.x < -0.1 || s.x > 1.1) continue;
        const d = e.position.distanceTo(this.alf.position);
        if (d < bd) { bd = d; best = e; }
      }
    }
    return best;
  }

  /** Roccia più vicina al punto indicato sullo schermo. */
  pickRock(aim, radius = 0.16) {
    if (!aim) return null;
    const aspect = innerWidth / innerHeight;
    let best = null;
    let bd = Infinity;
    for (const r of this.rocks) {
      if (r.state === 'held' || r.locked) continue;
      const s = this.toScreen(r.position);
      if (s.behind) continue;
      const d = Math.hypot((s.x - aim.x) * aspect, s.y - aim.y);
      if (d < bd) { bd = d; best = r; }
    }
    // tolleranza generosa: se la mira è "abbastanza vicina", va bene
    return bd < radius * 2.2 ? best : null;
  }

  // ------------------------------------------------------------------
  // Ciclo principale
  // ------------------------------------------------------------------

  _loop() {
    requestAnimationFrame(this._loop);
    const nowMs = performance.now();
    const elapsed = (nowMs - this._last) / 1000;
    const realDt = Math.min(0.1, elapsed);
    this._last = nowMs;
    if (document.hidden) return;
    if (this.state === 'playing') this.qualityMgr.update(elapsed);
    if (this.tracker) this.gestureEngine.expire(nowMs / 1000);
    // riconoscimento della mano: se il gioco fatica, meno rilevamenti al secondo
    if (this.tracker) {
      const base = this.quality.detectFps;
      const fps = this.qualityMgr.fps;
      if (fps < 40) this.tracker.maxFps = Math.min(base, 20);
      else if (fps > 52) this.tracker.maxFps = base;
    }

    // ingressi (anche in pausa, per la sovraimpressione)
    this.gestureInput?.update();
    this.keyboard.update();
    this.touch.update();

    // il tempo rallenta mentre si prepara un incantesimo
    // solo in combattimento e al massimo per 2 secondi di fila, poi il tempo torna normale
    const fighting = this.enemies?.some((e) => e.alive && e.targetable);
    const wants = this.state === 'playing' && !this.choice.choosing && fighting && (this.input.preparing || this.spells?.preparing);
    this.slowFor = wants ? (this.slowFor ?? 0) + realDt : 0;
    const preparing = wants && this.slowFor < 2;
    this.timeScale = damp(this.timeScale, preparing ? 0.5 : 1, 8, realDt);
    const dt = this.paused ? 0 : realDt * this.timeScale;
    this.ui.setSlowMo(preparing && !this.paused);

    // Il menu e la pausa restano animati a 10 Hz. UI e calibrazione restano reattive.
    const idle = this.state !== 'playing';
    if (idle && nowMs - (this._idleRender ?? -Infinity) < 100) {
      this.ui.update(realDt, this);
      this.audio.update(realDt);
      return;
    }
    this._idleRender = nowMs;
    if (this.level && this.ready) {
      wind.uTime.value += dt || realDt * 0.2;
      updateShadowShared(dt);
      if (!this.paused) {
        this.alf.update(dt, this.alf.lookTarget);
        wind.uWalker.value.copy(this.alf.position);
        this.heroMixer?.update(dt);
        this.spells.update(dt);
        for (const e of this.enemies) e.update(dt);
        if (this.enemies.some((e) => !e.alive)) this.enemies = this.enemies.filter((e) => e.alive);
        this.choice.update(realDt);
        this.emit('tick', dt);
        if (this.alf.health <= 0) this.gameOver();
      }
      this.level.update(dt || realDt * 0.3);
      this.fx.glow.update(dt);
      this.fx.smoke.update(dt);
      this.cameraRig.update(this.paused ? realDt * 0.3 : realDt);
      this.level.atmosphere.focus(this.alf.position);
      this.lights.update(dt, this.camera3);
      const right = new THREE.Vector3().setFromMatrixColumn(this.camera3.matrixWorld, 0);
      this.audio.setListener(this.camera3.position, right);
      this.renderer.info.reset();
      this.post.render(realDt);
    }
    this.audio.update(realDt);
    this.ui.update(realDt, this);
  }
}
