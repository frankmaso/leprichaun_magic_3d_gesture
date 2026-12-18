import * as THREE from 'three';
import { softSprite } from '../../world/ProcTextures.js';
import { makeNormalMap } from '../SpriteHero.js';
import { deformPlane, applyDeform } from '../../fx/spriteDeform.js';

/**
 * Creature disegnate: una posa per stato (idle, attack, weak), sempre rivolta
 * alla camera, con normal map dalla sagoma (luce e ombre vere) e ombra proiettata.
 *
 * Fluidità senza disegni in più:
 *  - DISSOLVENZA tra una posa e l'altra (due piani che si incrociano);
 *  - DEFORMAZIONE nel vertex shader (rami che oscillano, veli nel vento…: "deform");
 *  - PESO: anticipo (si carica all'indietro), scatto verso il bersaglio, schiacciamento
 *    quando è colpita, passo pesante quando cammina;
 *  - PARTICELLE legate alla creatura ("particles": foglie, gocce, nebbia, scintille).
 *
 * Le texture si caricano una volta per tipo (preload) e si condividono.
 */
const cache = new Map();

export function creatureSkin(key) {
  return cache.get(key)?.poses.idle.map ?? null;
}

/** Carica in anticipo i disegni di tutti i nemici che ne hanno. */
export async function preloadCreatureSprites(enemies, base, renderer, onProgress) {
  const loader = new THREE.TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const list = Object.entries(enemies).filter(([, d]) => d.sprite);
  let done = 0;
  const posesFor = def => def.type === 'peatgolem' ? { idle: def.sprite.poses.idle } : def.sprite.poses;
  const total = list.reduce((n, [, d]) => n + Object.keys(posesFor(d)).length, 0);
  await Promise.all(list.map(async ([key, def]) => {
    if (cache.has(key)) return;
    const sp = def.sprite;
    const idle = sp.poses.idle;
    // metri per pixel del disegno originale (le pose vengono dallo stesso foglio)
    const mpp = (sp.height * (idle.scale ?? 1)) / idle.foot;
    const entry = { poses: {} };
    await Promise.all(Object.entries(posesFor(def)).map(async ([name, p]) => {
      const map = await loader.loadAsync(base + p.image);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = aniso;
      if (def.type === 'peatgolem') {
        entry.poses.idle = { map };
        onProgress?.(++done / total);
        return;
      }
      const normal = sp.unlit ? null : makeNormalMap(map.image);
      const [w, h] = p.size;
      const k = mpp / (p.scale ?? 1);
      const geo = deformPlane(w * k, h * k, (p.foot - h / 2) * k);
      geo.userData.shared = true;
      entry.poses[name] = { map, normal, geo, height: p.foot * k, width: w * k, size: [w * k, h * k] };
      onProgress?.(++done / total);
    }));
    cache.set(key, entry);
  }));
}

const FADE = 0.22; // secondi della dissolvenza tra pose

export class CreatureSprite {
  /** @param {import('./Creature.js').Creature} creature */
  constructor(creature) {
    const def = creature.def;
    const sp = def.sprite;
    const entry = cache.get(def.key);
    if (!entry) throw new Error(`disegni non caricati: ${def.key}`);
    this.c = creature;
    this.sp = sp;
    this.entry = entry;
    this.billboard = new THREE.Group();
    creature.root.add(this.billboard);
    this.baseRim = new THREE.Color(...(def.color ?? [1, 0.7, 0.4]));
    this.rimColor = this.baseRim.clone();
    this.rimPower = { value: 0 };
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(def.radius * 3.2, def.radius * 2.3),
      new THREE.MeshBasicMaterial({ map: softSprite(), color: 0x080d19, transparent: true, depthWrite: false })
    );
    this.shadow.rotation.x = -Math.PI / 2;
    creature.root.add(this.shadow);
    this.layers = [this._layer(), this._layer()]; // [corrente, precedente]
    this.layers[1].mesh.visible = false;
    // la posa nuova si disegna sopra quella vecchia (stesso piano)
    this.layers[0].mesh.renderOrder += 1;
    this._assign(this.layers[0], 'idle');
    this.pose = 'idle';
    this.fade = 1; // 1 = dissolvenza finita
    this.baseEmissive = sp.selfLight ?? 0.1;
    // peso del movimento (molle smorzate)
    this.lean = 0;
    this.stretch = 0;
    this.squash = 0;
    this.lastPos = creature.position.clone();
    this.speed = 0;
    this.stepPhase = Math.random() * 6;
    this.emitAcc = 0;
  }

  _layer() {
    const sp = this.sp;
    const first = this.entry.poses.idle;
    const opts = {
      map: first.map,
      transparent: true,
      alphaTest: sp.translucent ? 0.02 : 0.3,
      depthWrite: !sp.translucent,
      side: THREE.DoubleSide,
      fog: true,
    };
    const material = sp.unlit
      ? new THREE.MeshBasicMaterial({ ...opts, color: new THREE.Color(1, 1, 1).multiplyScalar(sp.selfLight ?? 1) })
      : new THREE.MeshStandardMaterial({ ...opts, normalMap: first.normal, roughness: 0.85, metalness: 0, emissive: new THREE.Color(1, 1, 1), emissiveMap: first.map, emissiveIntensity: sp.selfLight ?? 0.1 });
    const uniforms = applyDeform(material, sp.deform, first.size);
    // La luce di bordo segue la sagoma anche durante la dissolvenza delle pose.
    const deform = material.onBeforeCompile;
    material.customProgramCacheKey = () => 'creatureRim';
    material.onBeforeCompile = shader => {
      deform(shader);
      shader.uniforms.uRimColor = { value: this.rimColor };
      shader.uniforms.uRimPower = this.rimPower;
      shader.fragmentShader = `
        uniform vec3 uRimColor;
        uniform float uRimPower;
        ${shader.fragmentShader}`.replace('#include <opaque_fragment>', `
          vec2 offset = max(fwidth(vMapUv), vec2(0.004));
          float edge = 1.0 - texture2D(map, vMapUv + vec2(-offset.x, offset.y) * 1.6).a;
          float detail = max(max(sampledDiffuseColor.r, sampledDiffuseColor.g), sampledDiffuseColor.b);
          // Il muschio e le scintille riprendono luce, le ombre conservano profondit?.
          float moss = smoothstep(0.03, 0.24, sampledDiffuseColor.g - sampledDiffuseColor.b);
          float highlight = smoothstep(0.24, 0.96, detail);
          outgoingLight *= 0.82 + 0.36 * detail;
          outgoingLight += uRimColor * (uRimPower * (edge * 0.75 + highlight) + moss * detail * 1.65);
          #include <opaque_fragment>`);
    };
    const mesh = new THREE.Mesh(first.geo, material);
    mesh.renderOrder = sp.translucent ? 7 : 2;
    if (!sp.translucent) {
      mesh.castShadow = true;
      mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: first.map, alphaTest: 0.5 });
    }
    this.billboard.add(mesh);
    return { mesh, material, uniforms };
  }

  _assign(layer, name) {
    const p = this.entry.poses[name];
    const m = layer.material;
    layer.mesh.geometry = p.geo;
    m.map = p.map;
    if ('emissiveMap' in m) m.emissiveMap = p.map;
    if ('normalMap' in m) m.normalMap = p.normal;
    if (layer.mesh.customDepthMaterial) {
      layer.mesh.customDepthMaterial.map = p.map;
      layer.mesh.customDepthMaterial.needsUpdate = true;
    }
    layer.uniforms.uSize.value.set(p.size[0], p.size[1]);
    m.needsUpdate = true;
  }

  setPose(name) {
    if (name === this.pose || !this.entry.poses[name]) return;
    // la posa corrente diventa "precedente" e sfuma; la nuova entra
    const [cur, prev] = this.layers;
    this._assign(prev, this.pose);
    this._assign(cur, name);
    prev.mesh.visible = true;
    this.pose = name;
    this.fade = 0;
  }

  /** Altezza (metri) della posa corrente: serve per il centro e la mira. */
  get height() {
    return this.entry.poses[this.pose].height;
  }

  /**
   * @param {number} dt
   * @param {THREE.Camera} camera
   * @param {{opacity?:number, mirror?:boolean, hit?:number, glow?:number, anticip?:number, strike?:number, toward?:number, wind?:number}} o
   *   anticip 0..1 carica dell'attacco · strike 0..1 colpo in corso · toward ±1 lato dello schermo dove sta il bersaglio
   */
  update(dt, camera, o = {}) {
    const c = this.c;
    const { opacity = 1, mirror = false, hit = 0, glow = 0, anticip = 0, strike = 0, toward = 0, wind = 0 } = o;
    const anim = this.sp.anim ?? {};
    if (camera) {
      const p = c.root.position;
      const yaw = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
      this.billboard.rotation.y = yaw - c.root.rotation.y;
    }
    const t = c.time;
    this.shadow.position.y = 0.045 - c.hover;
    this.shadow.material.opacity = opacity * 0.82 / (1 + Math.max(0, c.hover));
    this.rimPower.value = 0.36 + 0.09 * Math.sin(t * 3 + c.id) + anticip * 1.4 + strike + glow;
    this.rimColor.copy(this.baseRim);
    if (this.pose === 'weak') this.rimColor.setHex(0xffb743);
    if (c.world.spells.isActive('sight')) {
      this.rimColor.setRGB(1.7, 0.88, 0.24);
      this.rimPower.value += 1.25;
    }

    // velocità al suolo → passo
    const moved = c.position.distanceTo(this.lastPos) / Math.max(dt, 1e-3);
    this.lastPos.copy(c.position);
    this.speed += (Math.min(moved, 6) - this.speed) * Math.min(1, dt * 6);
    this.stepPhase += dt * (anim.stepRate ?? 4) * Math.min(1.5, this.speed);
    const walking = Math.min(1, this.speed / 0.6);

    // molle: si carica all'indietro (lontano dal bersaglio), poi scatta verso di lui
    const k = Math.min(1, dt * 10);
    const tLean = (-anticip * 0.9 + strike * 1.3) * toward * (anim.lean ?? 1);
    this.lean += (tLean - this.lean) * k;
    this.stretch += (strike * toward * (anim.lunge ?? 1) - this.stretch) * Math.min(1, dt * 14);
    const tSquash = anticip * 0.6 + hit * 1.2 + (anim.heavy ? Math.max(0, Math.sin(this.stepPhase * 2)) * walking * 0.5 : 0);
    this.squash += (tSquash - this.squash) * Math.min(1, dt * 12);

    // dissolvenza tra pose
    this.fade = Math.min(1, this.fade + dt / FADE);
    const e = this.fade * this.fade * (3 - 2 * this.fade);
    const [cur, prev] = this.layers;
    if (this.fade >= 1) prev.mesh.visible = false;

    const breathe = anim.breathe ?? 0.012;
    const br = 1 + Math.sin(t * 1.8 + c.id) * breathe;
    const bob = (anim.bob ?? 0.04) * Math.abs(Math.sin(this.stepPhase)) * walking;
    const sx = (mirror ? -1 : 1) * (2 - br);
    for (const L of this.layers) {
      L.mesh.scale.set(sx, br, 1);
      L.mesh.position.y = bob;
      L.mesh.rotation.z = Math.sin(t * 0.9 + c.id) * (anim.sway ?? 0.02) + Math.sin(this.stepPhase) * walking * (anim.rock ?? 0.03);
      const u = L.uniforms;
      u.uDTime.value = t;
      u.uLean.value = this.lean;
      u.uStretch.value = this.stretch;
      u.uSquash.value = this.squash;
      u.uWind.value = wind;
      if (c.def.key === 'thornwing') {
        u.uHinge.value = c.vulnerable ? -0.5 : 0.86 * Math.sin(t * 7.5);
      } else if (c.def.key === 'rootstalker') {
        u.uHinge.value = c.state === 'strike' ? 0.62 : 0.23 * Math.sin(t * 10);
      }
      const m = L.material;
      // la posa vecchia resta piena finché la nuova è a metà, poi sfuma:
      // così a metà dissolvenza la creatura non diventa trasparente
      const a = (L === cur ? e : Math.min(1, 2 * (1 - e))) * opacity;
      m.opacity = a;
      m.visible = a > 0.01;
      // lampo quando viene colpita; bagliore quando è scoperta
      if ('emissiveIntensity' in m) {
        m.emissiveIntensity = this.baseEmissive + hit * 1.2 + glow * 0.35;
        m.color.setRGB(1 + hit * 0.5, 1 + hit * 0.4, 1 + hit * 0.3);
      } else {
        const kk = (this.sp.selfLight ?? 1) * (1 + hit * 0.6 + glow * 0.3);
        m.color.setRGB(kk, kk, kk);
      }
    }
    this._emit(dt, opacity, walking, anticip + strike);
  }

  /** Particelle legate alla creatura (foglie, gocce, nebbia, scintille). */
  _emit(dt, opacity, walking, agitation) {
    const list = this.sp.particles;
    if (!list || opacity < 0.2) return;
    const c = this.c;
    const w = c.world;
    const q = w.quality.particles;
    const pose = this.entry.poses[this.pose];
    const right = new THREE.Vector3(Math.cos(this.billboard.rotation.y + c.root.rotation.y), 0, -Math.sin(this.billboard.rotation.y + c.root.rotation.y));
    for (const em of list) {
      const rate = em.rate * q * (1 + agitation * (em.agitation ?? 1) + walking * (em.walk ?? 0));
      let n = rate * dt;
      while (n > 0) {
        if (n < 1 && Math.random() > n) break;
        n -= 1;
        const [y0, y1] = em.band ?? [0.2, 0.9];
        const hx = (Math.random() - 0.5) * pose.width * (em.spread ?? 0.7) * c.root.scale.x;
        const hy = (y0 + Math.random() * (y1 - y0)) * pose.height * c.root.scale.y;
        const pos = c.position.clone().addScaledVector(right, hx).setY(c.position.y + hy);
        const col = em.color ?? [1, 1, 1];
        if (em.type === 'leaf') {
          w.fx.smoke.spawn({ pos, vel: new THREE.Vector3((Math.random() - 0.5) * 0.6, -0.3 - Math.random() * 0.4, (Math.random() - 0.5) * 0.6), life: 2.2, size: 0.07, sizeEnd: 0.06, color: col, alpha: 0.95, alphaEnd: 0, gravity: 0.6, drag: 1.6, spin: (Math.random() - 0.5) * 6, update: (p) => { p.vel.x += Math.sin(p.age * 5 + p.rot) * 0.02; } });
        } else if (em.type === 'drip') {
          w.fx.smoke.spawn({ pos, vel: new THREE.Vector3(0, -0.2, 0), life: 0.9, size: 0.06, sizeEnd: 0.03, color: col, alpha: 0.9, gravity: 7 });
        } else if (em.type === 'mist') {
          w.fx.smoke.spawn({ pos, vel: new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.15 + Math.random() * 0.3, (Math.random() - 0.5) * 0.3), life: 1.8, size: 0.35, sizeEnd: 1.0, color: col, alpha: em.alpha ?? 0.25, fadeIn: 0.3, drag: 0.5 });
        } else {
          w.fx.glow.spawn({ pos, vel: new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.3 + Math.random() * 0.8, (Math.random() - 0.5) * 0.8), life: 0.9 + Math.random() * 0.6, size: em.size ?? 0.06, sizeEnd: 0, color: col, drag: 0.8 });
        }
      }
    }
  }
}
