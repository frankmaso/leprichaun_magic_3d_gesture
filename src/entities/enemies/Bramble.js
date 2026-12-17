import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Creature } from './Creature.js';
import { barkTextures } from '../../world/ProcTextures.js';
import { mulberry32 } from '../../core/math.js';

/**
 * ROVOSPINO — spirito di rovi e radici, curvo, con un cuore di linfa accesa
 * chiuso dietro due placche di corteccia.
 * - Di fronte la corteccia devia colpi e fuochi fatui (resist bassa).
 * - Il VENTO (o un'esplosione, o una roccia lanciata) spalanca le placche:
 *   per qualche secondo il cuore è scoperto e i colpi fanno danno doppio.
 * - Attacca da media distanza con una frustata di rovi (parabile con lo scudo).
 */

/** Tubo che si assottiglia da r0 a r1. */
function taperTube(points, r0, r1, radial = 6, segs = 10) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const c = curve.getPointAt(t);
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function thorns(points, count, rand, size = 0.08) {
  const curve = new THREE.CatmullRomCurve3(points);
  const out = [];
  for (let i = 0; i < count; i++) {
    const t = 0.1 + rand() * 0.85;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    const dir = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(tan).normalize();
    const g = new THREE.ConeGeometry(size * 0.35, size * (1 + rand()), 4);
    g.translate(0, size * 0.5, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    g.translate(p.x, p.y, p.z);
    out.push(g);
  }
  return out;
}

let barkMat = null;
function barkMaterial() {
  if (barkMat) return barkMat;
  const t = barkTextures();
  barkMat = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, color: 0x5d5a44, roughness: 0.95 });
  barkMat.userData.shared = true;
  return barkMat;
}

export class Bramble extends Creature {
  _build() {
    const rand = mulberry32(this.id * 97 + 13);
    const H = this.def.height ?? 2.2;
    const s = H / 2.2;
    const V = (x, y, z) => new THREE.Vector3(x * s, y * s, z * s);
    const parts = [];
    // radici-gambe che affondano nel terreno
    for (const side of [-1, 1]) {
      parts.push(taperTube([V(side * 0.55, -0.15, -0.2), V(side * 0.35, 0.35, 0), V(side * 0.18, 0.85, 0.05), V(0, 1.05, 0)], 0.05 * s, 0.13 * s));
      parts.push(taperTube([V(side * 0.2, 0.7, 0), V(side * 0.6, 0.1, 0.35), V(side * 0.9, -0.1, 0.5)], 0.09 * s, 0.02 * s, 5, 6));
    }
    // spina dorsale curva in avanti
    const spine = [V(0, 0.95, -0.05), V(0, 1.4, -0.15), V(0, 1.8, 0.0), V(0, 2.05, 0.3)];
    parts.push(taperTube(spine, 0.16 * s, 0.09 * s, 7, 12));
    // costole: lasciano una cavità davanti per il cuore
    for (let i = 0; i < 4; i++) {
      const y = 1.25 + i * 0.16;
      for (const side of [-1, 1]) {
        parts.push(taperTube([V(0, y, -0.12), V(side * 0.3, y + 0.02, 0.02), V(side * 0.26, y - 0.04, 0.28), V(side * 0.1, y - 0.1, 0.36)], 0.06 * s, 0.015 * s, 5, 8));
      }
    }
    // testa: nodo di rami con corna
    const head = [V(0, 2.0, 0.25), V(0, 2.15, 0.45), V(0, 2.12, 0.62)];
    parts.push(taperTube(head, 0.13 * s, 0.05 * s, 7, 6));
    for (const side of [-1, 1]) {
      const horn = [V(side * 0.08, 2.15, 0.35), V(side * 0.35, 2.45, 0.2), V(side * 0.5, 2.7, -0.1), V(side * 0.45, 2.85, -0.3)];
      parts.push(taperTube(horn, 0.05 * s, 0.01 * s, 5, 8));
      parts.push(...thorns(horn, 3, rand, 0.1 * s));
    }
    const geo = mergeGeometries(parts.map((g) => g.toNonIndexed()));
    parts.forEach((g) => g.dispose());
    this.body = new THREE.Mesh(geo, barkMaterial());
    this.body.castShadow = true;
    this.root.add(this.body);

    // braccia lunghe con spine (gruppo a parte, si alzano nella frustata)
    this.arms = [-1, 1].map((side) => {
      const g = new THREE.Group();
      g.position.copy(V(side * 0.3, 1.8, 0.1));
      const pts = [V(0, 0, 0), V(side * 0.35, -0.3, 0.15), V(side * 0.45, -0.8, 0.3), V(side * 0.35, -1.3, 0.45), V(side * 0.2, -1.55, 0.6)];
      const ag = mergeGeometries([taperTube(pts, 0.08 * s, 0.015 * s, 6, 10), ...thorns(pts, 7, rand, 0.09 * s)].map((x) => x.toNonIndexed()));
      const m = new THREE.Mesh(ag, barkMaterial());
      m.castShadow = true;
      g.add(m);
      this.root.add(g);
      return g;
    });

    // placche di corteccia sul petto, incernierate ai lati
    const plateGeo = new THREE.SphereGeometry(0.34 * s, 12, 8, 0, Math.PI * 0.5, Math.PI * 0.2, Math.PI * 0.55);
    this.plates = [-1, 1].map((side) => {
      const hinge = new THREE.Group();
      hinge.position.copy(V(side * 0.3, 1.47, 0.05));
      const m = new THREE.Mesh(plateGeo, barkMaterial());
      m.castShadow = true;
      m.rotation.y = side < 0 ? -Math.PI * 0.08 : -Math.PI * 0.42;
      m.position.set(-side * 0.3 * s, 0, 0);
      hinge.add(m);
      this.root.add(hinge);
      return { hinge, side, open: 0 };
    });

    // cuore di linfa
    const col = this.color;
    this.heart = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.14 * s, 2),
      new THREE.MeshStandardMaterial({ color: 0x000000, emissive: col.clone(), emissiveIntensity: 3 }),
    );
    this.heart.position.copy(V(0, 1.47, 0.18));
    this.root.add(this.heart);
    this.heartGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.world.sprites.soft, color: col.clone().multiplyScalar(3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 }));
    this.heartGlow.scale.setScalar(0.7 * s);
    this.heartGlow.position.copy(this.heart.position);
    this.root.add(this.heartGlow);
    // occhi
    this.eyes = [-1, 1].map((side) => {
      const e = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.world.sprites.soft, color: new THREE.Color(...(this.def.eyeColor ?? [1, 0.9, 0.3])).multiplyScalar(6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      e.scale.setScalar(0.13 * s);
      e.position.copy(V(side * 0.07, 2.12, 0.6));
      this.root.add(e);
      return e;
    });
    this.heartLight = this.world.lights.request({ pos: this.position, color: this.def.color, intensity: 0, distance: 5, life: Infinity, follow: (this.heartWorld = { position: new THREE.Vector3() }), fade: false });
    this.root.scale.setScalar(0.01);
    this.attackTimer = this.def.attackCooldown * 0.7;
  }

  center(out = new THREE.Vector3()) {
    if (this.spriteVis) return super.center(out);
    return this.heart.getWorldPosition(out);
  }

  _emerge(k) {
    // spunta dal terreno avvitandosi
    const e = THREE.MathUtils.smoothstep(k, 0.3, 1);
    this.root.scale.setScalar(Math.max(0.01, e));
    this.root.rotation.y = this.facing + (1 - e) * 2;
    if (k > 0.3 && Math.random() < 0.3) {
      this.world.fx.smoke.spawn({ pos: this.position.clone().add(new THREE.Vector3((Math.random() - 0.5), 0.1, (Math.random() - 0.5))), vel: new THREE.Vector3(0, 0.5, 0), life: 1.2, size: 0.4, sizeEnd: 1.1, color: [0.09, 0.07, 0.05], alpha: 0.6 });
    }
  }

  _onPush(impulse, kind) {
    if (kind === 'gust' || kind === 'nova' || kind === 'rock') this._open(kind === 'rock' ? 4.5 : 3.5);
  }

  _open(t) {
    if (this.vulnerable <= 0) {
      this.world.audio?.play('barkCrack', { pos: this.position });
      this.stun = 0.7;
      if (this.state === 'windup') this.setState('approach');
    }
    this.makeVulnerable(t);
  }

  _think(dt, ctx) {
    const d = this.def;
    this.attackTimer -= dt;
    if (this.state === 'approach') {
      this.steer(ctx, dt, { keep: d.attackRange * 0.8, sway: 0.4 });
      if (ctx.dist < d.attackRange && this.attackTimer <= 0) {
        this.setState('windup');
        this.world.audio?.play('enemyWindup', { pos: this.position });
      }
    } else if (this.state === 'windup') {
      if (this.stateTime > 1.0) {
        this.setState('strike');
        this.world.audio?.play('lash', { pos: this.position });
        // frustata: un ventaglio di schegge verso l'eroe
        const from = this.position.clone().setY(this.position.y + 1.6);
        const to = ctx.hero.position.clone().setY(ctx.hero.position.y + 0.9);
        for (let i = 0; i < 24; i++) {
          const p = from.clone().lerp(to, i / 24);
          this.world.fx.glow.spawn({ pos: p, vel: new THREE.Vector3(0, 0.3, 0), life: 0.35, size: 0.06, sizeEnd: 0, color: [2.5, 1.6, 0.4], fadeIn: i * 0.004 });
        }
        if (ctx.dist < d.attackRange * 1.2) this.hitHero(d.damage);
      }
    } else if (this.state === 'strike') {
      if (this.stateTime > 0.5) {
        this.attackTimer = d.attackCooldown;
        this.setState('approach');
      }
    }
  }

  _updateVisual(dt, ctx) {
    const t = this.time;
    this.heart.getWorldPosition(this.heartWorld.position);
    const wind = this.state === 'windup' ? Math.min(1, this.stateTime / 1.0) : 0;
    const strike = this.state === 'strike' ? 1 - Math.min(1, this.stateTime / 0.5) : 0;
    const snap = THREE.MathUtils.smoothstep(wind, 0.74, 1) + THREE.MathUtils.smoothstep(strike, 0, 0.92);
    this.arms.forEach((a, i) => {
      const side = i ? 1 : -1;
      const whip = a.children[0];
      whip.visible = !this.spriteVis || wind > 0 || strike > 0;
      const charge = wind * (1 - snap);
      a.rotation.set(-charge * 1.8 - snap * 0.99, -side * snap * 0.2, side * (0.1 + charge * 0.65));
      const reach = Math.min(ctx.dist, this.def.attackRange * 1.2) / (this.def.height * 0.74);
      a.scale.set(1, 1 + snap * (reach - 1), 1 + snap * (reach - 1));
    });
    this.body.rotation.x = Math.sin(t * 1.1) * 0.03 - wind * 0.1 + strike * 0.12;
    // placche: si aprono quando è vulnerabile
    const open = this.vulnerable > 0 ? 1 : 0;
    for (const p of this.plates) {
      p.open += (open - p.open) * Math.min(1, dt * 9);
      p.hinge.rotation.y = p.side * p.open * 1.25;
    }
    const pulse = 0.5 + 0.5 * Math.sin(t * (this.vulnerable > 0 ? 10 : 3));
    const exposed = this.plates[0].open;
    this.heart.material.emissiveIntensity = 1.5 + exposed * 4 + pulse + this.hitFlash * 6;
    this.heartGlow.visible = !this.spriteVis || exposed > 0.05;
    this.heartGlow.material.opacity = 0.15 + exposed * 0.7 + this.hitFlash * 0.3;
    this.heartGlow.scale.setScalar((0.5 + exposed * 0.6 + pulse * 0.1) * this.root.scale.x);
    this.heartLight.intensity = (this.state === 'dying' ? 0 : 1 + exposed * 8) * (this.def.sprite?.lightScale ?? 1);
    this.eyes.forEach((e) => { e.material.opacity = 0.6 + wind * 0.4 + pulse * 0.2; });
    if (this.vulnerable > 0 && Math.random() < dt * 20) {
      this.world.fx.glow.spawn({ pos: this.center(), vel: new THREE.Vector3((Math.random() - 0.5), 1 + Math.random(), (Math.random() - 0.5)), life: 0.8, size: 0.06, sizeEnd: 0, color: [this.color.r * 3, this.color.g * 3, this.color.b * 3] });
    }
  }

  _dying(k) {
    this.root.scale.setScalar(Math.max(0.01, 1 - k * k));
    this.hover = -k * 0.6;
  }

  _onDeath() {
    const w = this.world;
    w.fx.smoke.burst(14, () => ({ pos: this.center(), vel: new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2), life: 1.5, size: 0.4, sizeEnd: 1.2, color: [0.1, 0.08, 0.05], alpha: 0.7, drag: 1 }));
  }

  _onDestroy() {
    this.heartLight.dead = true;
  }
}
