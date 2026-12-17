import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { creatureSkin } from './CreatureSprite.js';

const smooth = THREE.MathUtils.smoothstep;

function joint(parent, x, y, z) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  parent.add(pivot);
  return pivot;
}

// Coordinate della posa originale normalizzate a 500 px di altezza.
// I fianchi e il dorso riprendono la stessa corteccia senza buchi alle giunture.
function volume(x, y, z, rx, ry, rz, u, v, width, height, tilt = 0) {
  const geo = new THREE.SphereGeometry(1, 16, 12);
  const { position, uv } = geo.attributes;
  for (let i = 0; i < position.count; i++) {
    const a = position.getX(i), b = position.getY(i), c = position.getZ(i);
    const relief = 1 + 0.06 * Math.sin(8 * a + 5 * c) * Math.cos(9 * b + 3 * c);
    position.setXYZ(i, a * rx * relief, b * ry * relief, c * rz * relief);
    uv.setXY(i, (u + a * width) / 451.4, 1 - (v - b * height) / 500);
  }
  geo.rotateZ(tilt);
  geo.translate(x, y, z);
  geo.computeVertexNormals();
  return geo;
}

function skin(parent, material, ...parts) {
  const mesh = new THREE.Mesh(mergeGeometries(parts), material);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export class PeatRig {
  constructor(enemy) {
    const map = creatureSkin(enemy.def.key);
    const bark = new THREE.MeshStandardMaterial({
      map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.46, roughness: 0.85,
    });
    const contact = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 2.2),
      new THREE.MeshBasicMaterial({ map: enemy.world.sprites.soft, color: 0x050812, transparent: true, depthWrite: false }));
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.05;
    enemy.root.add(contact);
    this.root = joint(enemy.root, 0, 0, 0);
    this.bark = bark;
    this.root.scale.setScalar((enemy.def.sprite?.height ?? enemy.def.height) / 3.5);
    this.spine = joint(this.root, 0, 1.48, 0);
    skin(this.spine, bark,
      volume(0, 0.56, 0, 0.76, 0.97, 0.53, 238, 195, 79, 110),
      volume(0, 1.03, -0.07, 1.02, 0.65, 0.61, 225, 133, 87, 60),
      volume(0, 0.05, 0, 0.65, 0.45, 0.44, 223, 232, 61, 49));
    this.head = joint(this.spine, 0, 1.17, 0.37);
    skin(this.head, bark, volume(0, 0.33, 0.12, 0.42, 0.54, 0.4, 274, 61, 29, 47));
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.35, 2.4, 0.38) });
    skin(this.head, glow, ...[-1, 1].map(s =>
      volume(s * 0.105, 0.55, 0.49, 0.036, 0.026, 0.026, 0, 0, 0, 0)));
    this.core = new THREE.Sprite(new THREE.SpriteMaterial({
      map: enemy.world.sprites.soft, color: new THREE.Color(2, 4, 0.6),
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    this.core.position.set(0, 0.57, 0.56);
    this.spine.add(this.core);
    this.limbs = [-1, 1].map(side => {
      const hip = joint(this.root, side * 0.44, 1.48, 0);
      const knee = joint(hip, 0, -0.67, 0.12);
      skin(hip, bark, volume(0, -0.28, 0, 0.36, 0.56, 0.39, 183, 270, 37, 47));
      skin(knee, bark,
        volume(0, -0.27, -0.08, 0.32, 0.58, 0.36, 163, 381, 37, 70),
        volume(0, -0.66, 0.06, 0.41, 0.21, 0.53, 152, 461, 53, 26));
      const shoulder = joint(this.spine, side * 0.87, 1, 0);
      const elbow = joint(shoulder, side * 0.28, -0.82, 0);
      const hand = joint(elbow, side * 0.08, -0.8, 0.11);
      skin(shoulder, bark,
        volume(side * 0.14, -0.38, 0, 0.31, 0.61, 0.35, 115, 145, 30, 55, side * 0.32),
        volume(0, 0, 0, 0.45, 0.41, 0.46, 135, 101, 48, 36));
      skin(elbow, bark, volume(side * 0.05, -0.34, 0, 0.38, 0.64, 0.39, 65, 242, 45, 49));
      skin(hand, bark,
        volume(0, 0, 0, 0.34, 0.34, 0.32, 63, 302, 42, 30),
        ...[-1, 0, 1].map(i => volume(i * 0.18, -0.23, 0.12, 0.115, 0.25, 0.15, 54, 339, 11, 33, -i * 0.12)),
        volume(-side * 0.25, -0.07, 0.21, 0.13, 0.2, 0.12, 99, 314, 9, 21));
      // Funghi luminosi sulle spalle.
      skin(shoulder, glow, ...[0, 1, 2].flatMap(i => {
        const x = side * (0.12 + i * 0.11), y = 0.46 - i * 0.055;
        return [volume(x, y, 0, 0.09, 0.035, 0.09, 0, 0, 0, 0),
          volume(x, y - 0.07, 0, 0.014, 0.08, 0.014, 0, 0, 0, 0)];
      }));
      return { hip, knee, shoulder, elbow, hand, side };
    });
    this.scene = enemy.world.scene;
    this.debris = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.1), new THREE.MeshStandardMaterial({ color: 0x604733 }), 18);
    this.debris.visible = false;
    this.debris.frustumCulled = false;
    this.scene.add(this.debris);
    this.piece = new THREE.Object3D();
    this.phase = 0;
    this.walk = 0;
    this.last = enemy.position.clone();
  }

  scatter(at) {
    this.debris.position.copy(at);
    this.debris.visible = true;
    this.debrisAge = 0;
    this.updateDebris(0);
  }

  updateDebris(dt) {
    if (!this.debris.visible) return;
    this.debrisAge += dt;
    const t = this.debrisAge;
    this.debris.visible = t < 0.88;
    for (let i = 0; i < this.debris.count; i++) {
      const angle = 2.4 * i;
      const radius = 0.2 + t * (1.5 + i % 4);
      const y = t * (2.5 + (i % 5) * 0.4 - 5 * t);
      this.piece.position.set(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
      this.piece.rotation.set(angle + t * 9, t * 7, i);
      this.piece.scale.setScalar(y < 0 ? 0 : 0.5 + (i % 3) * 0.35);
      this.piece.updateMatrix();
      this.debris.setMatrixAt(i, this.piece.matrix);
    }
    this.debris.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.debris);
    this.debris.geometry.dispose();
    this.debris.material.dispose();
    this.debris.dispose();
  }

  update(enemy, dt) {
    const { state, stateTime, def, time, hitFlash } = enemy;
    const distance = this.last.distanceTo(enemy.position);
    this.last.copy(enemy.position);
    const travel = state === 'approach' ? Math.min(distance, dt * def.speed) : 0;
    this.phase += travel * 4.8;
    this.walk = THREE.MathUtils.damp(this.walk, travel > 0.001 ? 1 : 0, 9, dt);
    const throwing = state === 'throwWindup';
    const slam = state === 'slamWindup';
    const progress = throwing || slam ? stateTime / (throwing ? def.throwWindup : def.slamWindup) : 0;
    const release = smooth(progress, 0.73, 1);
    const load = smooth(progress, 0, 0.66) * (1 - release);
    const recovery = state === 'recover' ? 1 - smooth(stateTime, 0.05, 0.8) : 0;
    const planted = state === 'stuck' ? 1 : 0;
    const smash = (slam ? release : planted) + (enemy.prevState === 'stuck' ? recovery : 0);
    const pitch = throwing ? release : enemy.prevState === 'throwWindup' ? recovery : 0;
    const stride = Math.sin(this.phase) * this.walk;
    const bend = 0.19 * load + 0.51 * smash + 0.12 * pitch;
    this.spine.position.y = 1.48 - bend + 0.045 * Math.abs(stride) + Math.sin(time * 2) * 0.02;
    this.spine.rotation.set(-load * 0.22 + smash * 0.77 + pitch * 0.3 - hitFlash * 0.25,
      0.14 * stride + (throwing ? load * 0.65 : 0) - pitch * 0.52, stride * 0.065);
    this.head.rotation.set(-this.spine.rotation.x * 0.65, -this.spine.rotation.y * 0.8, Math.sin(time) * 0.05);
    for (const { hip, knee, shoulder, elbow, hand, side } of this.limbs) {
      const step = side * stride;
      const lift = Math.max(0, side * Math.cos(this.phase)) * this.walk;
      hip.position.y = 1.48 - bend * 0.48;
      hip.rotation.x = -step * 0.36 - lift * 0.25 - bend;
      knee.rotation.x = lift * 0.52 + bend * 1.85;
      const raise = slam || (throwing && side > 0) ? load : 0;
      const reach = side > 0 ? pitch : 0;
      shoulder.rotation.set(step * 0.32 - raise * 2.45 - smash * 1.19 - reach * 1.72,
        -side * (0.22 * smash + raise * 0.3), side * (0.06 + raise * 0.35));
      elbow.rotation.x = -0.21 - raise * 0.68 - reach * 0.14 + 0.08 * Math.sin(time * 2 + side);
      hand.rotation.x = -0.16 + raise * 0.55;
    }
    const weak = enemy.vulnerable > 0;
    this.core.material.opacity = weak ? 0.8 : 0.11 + load * 0.26;
    this.core.scale.setScalar((weak ? 1.05 : 0.48) + Math.sin(time * 7) * 0.1);
    this.bark.emissiveIntensity = 0.46 + hitFlash * 2;
  }
}
