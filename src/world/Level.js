import * as THREE from 'three';
import { Marsh } from './Marsh.js';
import { Terrain } from './Terrain.js';
import { Atmosphere } from './Atmosphere.js';
import { buildStream } from './Water.js';
import { buildForest, buildHollowTree, buildBoulder, buildLog, buildFerns, buildGrass } from './Vegetation.js';
import { INTERACTIVE_TYPES, SealGate } from '../entities/props.js';
import { nextFrame } from '../core/AssetLoader.js';

/**
 * Costruisce un livello a partire dal suo file JSON (public/data/levels/*.json).
 * Nuovi tipi di oggetto: aggiungili a PROP_BUILDERS o a INTERACTIVE_TYPES.
 */
export const PROP_BUILDERS = {
  marsh: level => {
    level.marsh = new Marsh(level);
    level.updatables.push(dt => level.marsh.update(dt));
    return level.marsh.group;
  },
  hollowTree: (level, p) => buildHollowTree(level.terrain, p, level.seed),
  boulder: (level, p, i) => buildBoulder(level.terrain, p, level.seed + i * 7),
  log: (level, p, i) => buildLog(level.terrain, p, level.seed + i),
  tree: null, // gestiti dal bosco istanziato
  sealGate: (level, p) => {
    const gate = new SealGate(p, level.world);
    level.gates.set(p.id, gate);
    return null;
  },
  /** Modello glTF qualsiasi: { "type": "model", "url": "assets/models/x.glb", "x":…, "z":…, "scale":… } */
  model: async (level, p) => {
    const gltf = await level.world.assets.gltf(p.url);
    const m = gltf.scene;
    m.position.set(p.x, level.terrain.heightAt(p.x, p.z) + (p.y ?? 0), p.z);
    m.rotation.y = p.rotation ?? 0;
    m.scale.setScalar(p.scale ?? 1);
    m.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
    return m;
  },
};

export class Level {
  constructor(def, world) {
    this.def = def;
    this.world = world;
    this.seed = def.seed ?? 1;
    this.group = new THREE.Group();
    this.group.name = `level:${def.id}`;
    this.gates = new Map();
    this.rocks = [];
    this.plates = [];
    this.lanterns = [];
    this.colliders = [];
    this.updatables = [];
    this.byId = new Map();
  }

  /** @param {(p:number, label:string)=>void} onProgress */
  async build(onProgress = () => {}) {
    const w = this.world;
    const q = w.quality;
    const def = this.def;
    w.scene.add(this.group);

    onProgress(0.05, 'world');
    this.terrain = new Terrain(def.terrain, this.seed);
    w.terrain = this.terrain;
    this.group.add(this.terrain.buildMesh(q.terrainSegments));
    await nextFrame();

    onProgress(0.25, 'world');
    this.atmosphere = new Atmosphere(w.scene, w.renderer, def.atmosphere, q, this.terrain, this.seed);
    await nextFrame();

    onProgress(0.4, 'world');
    if (def.terrain.stream) {
      const s = buildStream(this.terrain);
      this.group.add(s);
      this.updatables.push(s.userData.update);
    }
    const forest = buildForest(this.terrain, def.vegetation.trees, def.props || [], q, this.seed);
    this.group.add(forest);
    this.colliders.push(...forest.userData.colliders);
    await nextFrame();

    onProgress(0.6, 'world');
    this.grass = buildGrass(this.terrain, def.vegetation.grass, { grass: 1 }, this.seed);
    this.grassFull = this.grass.count;
    this.ferns = buildFerns(this.terrain, def.vegetation.ferns, { grass: 1 }, this.seed);
    this.fernsFull = this.ferns.count;
    this.group.add(this.grass, this.ferns);
    this.applyQuality(q);
    await nextFrame();

    onProgress(0.75, 'world');
    const props = def.props || [];
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      const b = PROP_BUILDERS[p.type];
      if (b === undefined) console.warn(`[level] tipo di oggetto sconosciuto: ${p.type}`);
      if (!b) continue;
      const obj = await b(this, p, i);
      if (!obj) continue;
      this.group.add(obj);
      if (p.id) this.byId.set(p.id, obj);
      if (obj.userData.collider) this.colliders.push(obj.userData.collider);
    }
    for (const it of def.interactives || []) {
      const Cls = INTERACTIVE_TYPES[it.type];
      if (!Cls) { console.warn(`[level] oggetto interattivo sconosciuto: ${it.type}`); continue; }
      const obj = new Cls(it, w);
      this.byId.set(it.id, obj);
      if (it.type === 'rock') this.rocks.push(obj);
      if (it.type === 'runePlate') this.plates.push(obj);
      if (it.type === 'lantern') this.lanterns.push(obj);
    }
    onProgress(0.95, 'world');
    await nextFrame();
    // precompila gli shader per evitare scatti al primo incantesimo
    w.renderer.compile(w.scene, w.camera3);
    onProgress(1, 'world');
  }

  waypoint(id) {
    const wp = this.def.waypoints[id];
    if (!wp) throw new Error(`Punto del percorso sconosciuto: ${id}`);
    return wp;
  }

  applyQuality(q) {
    if (this.grass) this.grass.count = Math.round(this.grassFull * q.grass);
    if (this.ferns) this.ferns.count = Math.round(this.fernsFull * Math.max(0.4, q.grass));
    if (this.atmosphere) {
      this.atmosphere.sun.castShadow = q.shadows;
      if (this.atmosphere.sun.shadow.mapSize.x !== q.shadowMapSize) {
        this.atmosphere.sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
        this.atmosphere.sun.shadow.map?.dispose();
        this.atmosphere.sun.shadow.map = null;
      }
    }
  }

  update(dt) {
    this.atmosphere.update(dt);
    for (const u of this.updatables) u(dt);
    for (const r of this.rocks) r.update(dt);
    for (const p of this.plates) p.update(dt);
    for (const l of this.lanterns) l.update(dt);
    for (const g of this.gates.values()) g.update(dt);
    // rocce contro tronchi e massi
    for (const r of this.rocks) {
      if (r.state === 'held') continue;
      for (const c of this.colliders) {
        const dx = r.position.x - c.x;
        const dz = r.position.z - c.z;
        const d = Math.hypot(dx, dz);
        const min = c.r + r.radius;
        if (d < min && d > 0.001) {
          r.position.x = c.x + (dx / d) * min;
          r.position.z = c.z + (dz / d) * min;
          const vn = (r.velocity.x * dx + r.velocity.z * dz) / d;
          if (vn < 0) {
            r.velocity.x -= 1.5 * vn * (dx / d);
            r.velocity.z -= 1.5 * vn * (dz / d);
          }
        }
      }
    }
  }
}
