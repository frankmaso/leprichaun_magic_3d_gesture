import * as THREE from 'three';

let arrowTex = null;
function arrowTexture() {
  if (arrowTex) return arrowTex;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 160;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 70, 4, 64, 70, 64);
  g.addColorStop(0, 'rgba(255,230,150,0.55)');
  g.addColorStop(1, 'rgba(255,230,150,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 160);
  x.beginPath();
  x.moveTo(64, 148); x.lineTo(14, 84); x.lineTo(44, 84); x.lineTo(44, 14);
  x.lineTo(84, 14); x.lineTo(84, 84); x.lineTo(114, 84); x.closePath();
  x.fillStyle = '#ffd877';
  x.strokeStyle = '#6b4510';
  x.lineWidth = 6;
  x.fill();
  x.stroke();
  arrowTex = new THREE.CanvasTexture(c);
  arrowTex.colorSpace = THREE.SRGBColorSpace;
  return arrowTex;
}

/**
 * Frecce luminose che galleggiano sopra gli oggetti da usare (guida degli enigmi).
 * Visibili anche dietro gli ostacoli.
 */
export class Beacons {
  constructor(scene) {
    this.scene = scene;
    this.pool = [];
    this.t = 0;
  }

  /** @param {THREE.Vector3[]} points punti sopra cui mostrare una freccia */
  set(points) {
    while (this.pool.length < points.length) {
      const m = new THREE.SpriteMaterial({ map: arrowTexture(), depthTest: false, depthWrite: false, transparent: true, fog: false });
      const s = new THREE.Sprite(m);
      s.center.set(0.5, 0);
      s.renderOrder = 20;
      this.scene.add(s);
      this.pool.push({ sprite: s, base: new THREE.Vector3() });
    }
    this.pool.forEach((b, i) => {
      b.sprite.visible = i < points.length;
      if (i < points.length) b.base.copy(points[i]);
    });
  }

  update(dt) {
    this.t += dt;
    this.pool.forEach((b, i) => {
      if (!b.sprite.visible) return;
      const bob = Math.abs(Math.sin(this.t * 3 + i)) * 0.35;
      b.sprite.position.copy(b.base).setY(b.base.y + bob);
      b.sprite.scale.set(0.7, 0.875, 1);
      b.sprite.material.opacity = 0.75 + Math.sin(this.t * 6) * 0.2;
    });
  }

  clear() {
    this.set([]);
  }

  dispose() {
    for (const b of this.pool) { this.scene.remove(b.sprite); b.sprite.material.dispose(); }
    this.pool.length = 0;
  }
}
