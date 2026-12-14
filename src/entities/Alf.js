import * as THREE from 'three';
import { damp } from '../core/math.js';

/**
 * Alf, il lepricauno. Segnaposto procedurale sobrio (mantello di lana, cappello
 * di feltro, barba rossiccia, lanterna). Per usare un modello glTF: vedi README,
 * "Sostituire Alf con un modello".
 */
function felt(color, rough = 0.95) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
}

function lathe(profile, segs = 24) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segs);
}

export class Alf {
  constructor(terrain) {
    this.terrain = terrain;
    this.root = new THREE.Group();
    this.root.name = 'alf';
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.maxHealth = 100;
    this.health = 100;
    this.maxMana = 100;
    this.mana = 100;
    this.manaRegen = 7;
    this.radius = 0.6;
    this.heading = Math.PI; // guarda verso -z
    this.target = null;
    this.speed = 2.4;
    this.moving = false;
    this.time = 0;
    this.cast = { arm: 0, armTarget: 0, both: 0, bothTarget: 0, aim: new THREE.Vector3() };
    this.hurtFlash = 0;
    this._build();
  }

  _build() {
    const cloak = felt(0x253226);
    const cloakInner = felt(0x3a2a1c);
    const hatMat = felt(0x2c3a26);
    const band = felt(0x5a3c1e, 0.7);
    const skin = new THREE.MeshStandardMaterial({ color: 0xc89478, roughness: 0.7 });
    const beard = new THREE.MeshStandardMaterial({ color: 0x8a3e1c, roughness: 1 });
    const leather = felt(0x2a1d14, 0.8);

    const add = (geo, mat, parent = this.body) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // mantello a campana
    const cloakGeo = lathe([[0.0, 1.02], [0.16, 1.0], [0.22, 0.9], [0.27, 0.6], [0.34, 0.3], [0.42, 0.06], [0.4, 0.04]], 28);
    const pos = cloakGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
      const a = Math.atan2(x, z);
      const fold = 1 + Math.sin(a * 7) * 0.05 * (1 - y);
      pos.setXYZ(i, x * fold, y, z * fold);
    }
    cloakGeo.computeVertexNormals();
    this.cloak = add(cloakGeo, cloak);
    const inner = add(lathe([[0.38, 0.05], [0.25, 0.5], [0.15, 0.95]], 20), cloakInner);
    inner.material.side = THREE.BackSide;

    // stivali
    for (const s of [-1, 1]) {
      const b = add(new THREE.SphereGeometry(0.09, 10, 8), leather);
      b.scale.set(1, 0.6, 1.6);
      b.position.set(s * 0.1, 0.04, 0.08);
    }

    // testa (in gran parte in ombra sotto il cappello)
    this.head = new THREE.Group();
    this.head.position.y = 1.08;
    this.body.add(this.head);
    const headM = add(new THREE.SphereGeometry(0.15, 18, 14), skin, this.head);
    headM.scale.set(1, 1.08, 1);
    // capelli rossicci dietro e ai lati (da dietro non si vede la "palla" della testa)
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x6e321a, roughness: 1 });
    const hair = add(new THREE.SphereGeometry(0.162, 18, 14, Math.PI * 0.75, Math.PI * 1.5, 0, Math.PI * 0.8), hairMat, this.head);
    hair.scale.set(1.02, 1.1, 1.04);
    hair.position.y = -0.01;
    const collar = add(new THREE.TorusGeometry(0.17, 0.05, 8, 20), cloak, this.body);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.97;
    const nose = add(new THREE.SphereGeometry(0.04, 10, 8), skin, this.head);
    nose.position.set(0, -0.01, 0.15);
    nose.scale.set(0.9, 1, 1.3);
    // barba: cono irregolare
    const beardGeo = new THREE.ConeGeometry(0.15, 0.32, 14, 4, true);
    const bp = beardGeo.attributes.position;
    for (let i = 0; i < bp.count; i++) bp.setX(i, bp.getX(i) * (1 + Math.sin(i * 7.1) * 0.1));
    beardGeo.computeVertexNormals();
    const beardM = add(beardGeo, beard, this.head);
    beardM.rotation.x = Math.PI + 0.35;
    beardM.position.set(0, -0.16, 0.07);
    beardM.material.side = THREE.DoubleSide;

    // cappello di feltro, tesa larga e punta piegata
    const hat = new THREE.Group();
    hat.position.y = 0.1;
    this.head.add(hat);
    const brim = add(new THREE.CylinderGeometry(0.31, 0.33, 0.025, 28), hatMat, hat);
    brim.position.y = 0.02;
    const crownGeo = lathe([[0.17, 0.0], [0.16, 0.12], [0.12, 0.26], [0.06, 0.36], [0.0, 0.4]], 22);
    const cp = crownGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const y = cp.getY(i);
      cp.setZ(i, cp.getZ(i) - (y * y) * 0.6);
    }
    crownGeo.computeVertexNormals();
    add(crownGeo, hatMat, hat).position.y = 0.03;
    const bandM = add(new THREE.CylinderGeometry(0.172, 0.175, 0.04, 24, 1, true), band, hat);
    bandM.position.y = 0.06;

    // braccia: destro (incantesimi), sinistro (lanterna)
    const makeArm = (side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.2, 0.86, 0);
      this.body.add(shoulder);
      const sleeve = add(new THREE.CylinderGeometry(0.06, 0.08, 0.38, 10), cloak, shoulder);
      sleeve.position.y = -0.19;
      const hand = add(new THREE.SphereGeometry(0.05, 10, 8), skin, shoulder);
      hand.position.y = -0.4;
      shoulder.rotation.z = side * 0.25;
      return { shoulder, hand };
    };
    this.armR = makeArm(1);
    this.armL = makeArm(-1);

    // lanterna
    const lantern = new THREE.Group();
    lantern.position.set(0, -0.5, 0.02);
    this.armL.shoulder.add(lantern);
    const frame = felt(0x1c1a16, 0.5);
    frame.metalness = 0.6;
    add(new THREE.CylinderGeometry(0.05, 0.06, 0.02, 8), frame, lantern).position.y = 0.08;
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8), frame, lantern).position.y = -0.08;
    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.05, 0.14, 8),
      new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.0, 0.55, 0.2), emissiveIntensity: 2.2 })
    );
    lantern.add(glass);
    this.lanternLight = new THREE.PointLight(0xffa04a, 3.0, 7, 2);
    this.lanternLight.position.y = 0.05;
    lantern.add(this.lanternLight);
    this.lantern = lantern;

    // punto della mano destra da cui partono gli incantesimi
    this.castPoint = new THREE.Object3D();
    this.armR.hand.add(this.castPoint);

    this.root.traverse((o) => { if (o.isMesh) o.userData.alfPart = true; });
  }

  /** Posizione nel mondo del punto di lancio. */
  getCastPosition(out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    return this.castPoint.getWorldPosition(out);
  }

  get position() {
    return this.root.position;
  }

  forward(out = new THREE.Vector3()) {
    return out.set(Math.sin(this.heading), 0, Math.cos(this.heading));
  }

  placeAt(x, z, lookAt) {
    this.root.position.set(x, this.terrain.heightAt(x, z), z);
    if (lookAt) this.heading = Math.atan2(lookAt.x - x, lookAt.z - z);
    this.target = null;
  }

  moveTo(x, z, onArrive) {
    this.target = new THREE.Vector3(x, 0, z);
    this.onArrive = onArrive;
  }

  /** Il braccio destro punta verso un punto (o si abbassa con null). */
  aimArm(point) {
    if (point) {
      this.cast.aim.copy(point);
      this.cast.armTarget = 1;
    } else this.cast.armTarget = 0;
  }

  bothArms(on) {
    this.cast.bothTarget = on ? 1 : 0;
  }

  hurt(amount) {
    this.health = Math.max(0, this.health - amount);
    this.hurtFlash = 1;
  }

  update(dt, lookTarget) {
    this.time += dt;
    const p = this.root.position;
    this.moving = false;
    if (this.target) {
      const dx = this.target.x - p.x;
      const dz = this.target.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.08) {
        this.target = null;
        const cb = this.onArrive;
        this.onArrive = null;
        cb?.();
      } else {
        const step = Math.min(d, this.speed * dt);
        p.x += (dx / d) * step;
        p.z += (dz / d) * step;
        this.heading = this._turn(this.heading, Math.atan2(dx, dz), 6 * dt);
        this.moving = true;
      }
    } else if (lookTarget) {
      this.heading = this._turn(this.heading, Math.atan2(lookTarget.x - p.x, lookTarget.z - p.z), 3 * dt);
    }
    p.y = damp(p.y, this.terrain.heightAt(p.x, p.z), 12, dt);
    this.root.rotation.y = this.heading;

    this._animate(dt, this.moving ? 1 : 0, this.time);
    this.mana = Math.min(this.maxMana, this.mana + this.manaRegen * dt);
  }

  /** Animazione della figura procedurale: respiro, passo, mantello, braccia. */
  _animate(dt, walk, t) {
    // respiro, passo, mantello
    this.body.position.y = Math.abs(Math.sin(t * 7)) * 0.05 * walk + Math.sin(t * 1.6) * 0.006;
    this.body.rotation.z = Math.sin(t * 7) * 0.04 * walk;
    this.cloak.rotation.x = -0.05 * walk + Math.sin(t * 1.3) * 0.015;
    this.head.rotation.y = Math.sin(t * 0.5) * 0.12 * (1 - walk);
    this.lantern.rotation.x = Math.sin(t * 7) * 0.25 * walk + Math.sin(t * 1.1) * 0.05;
    this.lanternLight.intensity = 2.6 + Math.sin(t * 11) * 0.2 + Math.sin(t * 23) * 0.15;

    // braccia
    const c = this.cast;
    c.arm = damp(c.arm, c.armTarget, 10, dt);
    c.both = damp(c.both, c.bothTarget, 10, dt);
    const armUp = Math.max(c.arm, c.both);
    this.armR.shoulder.rotation.x = -armUp * 1.45;
    this.armR.shoulder.rotation.z = 0.25 - armUp * 0.15;
    this.armL.shoulder.rotation.x = -c.both * 1.3 + Math.sin(t * 7) * 0.2 * walk;
    this.armL.shoulder.rotation.z = -0.25 + c.both * 0.1;

    // lampo rosso quando viene colpito
    if (this.hurtFlash > 0) {
      this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.5);
      this.body.position.x = Math.sin(t * 60) * 0.03 * this.hurtFlash;
    }
  }

  _turn(a, b, k) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * Math.min(1, k);
  }
}
