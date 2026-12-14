import * as THREE from 'three';
import { damp } from '../core/math.js';

/**
 * Camera in terza persona sopra la spalla destra di Alf.
 * Guarda verso il "punto di interesse" (bersaglio dell'ondata, enigma, sentiero)
 * e trema quando serve.
 */
export class ThirdPersonCamera {
  constructor(camera, alf, terrain) {
    this.camera = camera;
    this.alf = alf;
    this.terrain = terrain;
    this.offset = new THREE.Vector3(1.05, 1.85, -3.7); // destra, su, dietro (nello spazio di Alf)
    this.focus = new THREE.Vector3(0, 1, -10);
    this.focusSmoothed = new THREE.Vector3(0, 1, -10);
    this.pos = new THREE.Vector3();
    this.trauma = 0;
    this.time = 0;
    this.fovBase = camera.fov;
    this.fovKick = 0;
    this._first = true;
  }

  setFocus(v) {
    this.focus.copy(v);
  }

  shake(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  kick(amount) {
    this.fovKick = Math.max(this.fovKick, amount);
  }

  update(dt) {
    this.time += dt;
    const a = this.alf;
    const h = a.heading;
    const fwd = new THREE.Vector3(Math.sin(h), 0, Math.cos(h));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const target = a.position.clone()
      .addScaledVector(right, this.offset.x)
      .addScaledVector(fwd, this.offset.z);
    target.y += this.offset.y;
    // non entrare nel terreno
    const ground = this.terrain.heightAt(target.x, target.z) + 0.6;
    if (target.y < ground) target.y = ground;
    if (this._first) {
      this.pos.copy(target);
      this.focusSmoothed.copy(this.focus);
      this._first = false;
    }
    this.pos.x = damp(this.pos.x, target.x, 5, dt);
    this.pos.y = damp(this.pos.y, target.y, 5, dt);
    this.pos.z = damp(this.pos.z, target.z, 5, dt);
    this.focusSmoothed.lerp(this.focus, 1 - Math.exp(-3 * dt));

    this.camera.position.copy(this.pos);
    // tremolio (trauma²)
    const s = this.trauma * this.trauma;
    const t = this.time * 30;
    this.camera.position.x += (Math.sin(t * 1.1) + Math.sin(t * 2.3)) * 0.05 * s;
    this.camera.position.y += (Math.sin(t * 1.7) + Math.sin(t * 2.9)) * 0.05 * s;
    this.camera.lookAt(this.focusSmoothed);
    this.camera.rotation.z += Math.sin(t * 1.3) * 0.02 * s;
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    this.fovKick = Math.max(0, this.fovKick - dt * 4);
    const fov = this.fovBase + this.fovKick * 6;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
