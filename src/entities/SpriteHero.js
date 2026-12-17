import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Alf } from './Alf.js';
import { damp } from '../core/math.js';
import { deformPlane, applyDeform } from '../fx/spriteDeform.js';

/**
 * Eroe disegnato in 2D (sprite con più viste) dentro la scena 3D.
 * - Lo sprite ruota attorno all'asse verticale per guardare sempre la camera.
 * - La vista (fronte, profili, schiena…) si sceglie dall'angolo tra la direzione
 *   dell'eroe e la camera; il cambio di vista è un rapido "giro" (scala X → 0 → 1).
 * - Una normal map ricavata dalla sagoma dà volume: luci, tramonto e incantesimi
 *   lo illuminano come un oggetto 3D. Proietta un'ombra vera e una macchia di contatto.
 * - Animazione procedurale (respiro, passo, lancio, colpo): con disegni animati
 *   basta aggiungere più immagini alla vista in characters.json.
 *
 * Ha la stessa interfaccia di Alf (movimento, salute, punto di lancio).
 */
export class SpriteHero extends Alf {
  _build() {
    this.billboard = new THREE.Group();
    this.root.add(this.billboard);
    this.castPoint = new THREE.Object3D();
    this.root.add(this.castPoint);
    this.view = -1;
    this.flip = 1; // 1 = sprite pieno, scende a 0 a metà del cambio di vista
    this.pendingView = -1;
  }

  /**
   * @param {any} def personaggio da characters.json
   * @param {string} base percorso base del sito
   * @param {THREE.WebGLRenderer} renderer
   */
  async load(def, base, renderer, softTexture) {
    this.def = def;
    this.name = def.name;
    const loader = new THREE.TextureLoader();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const [W, H] = def.size ?? [384, 512];
    const [px, py] = def.pivot ?? [W / 2, H];
    const scale = (def.height ?? 1.4) / (py - (def.contentTop ?? 0)); // metri per pixel
    this.views = await Promise.all(def.views.map(async (v) => {
      const tex = await loader.loadAsync(base + v.image);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(8, maxAniso);
      return { angle: v.angle, map: tex, normal: makeNormalMap(tex.image), mirror: !!v.mirror };
    }));

    // piano suddiviso (si deforma: orlo della veste, barba, passo); i piedi nell'origine
    const geo = deformPlane(W * scale, H * scale, (py - H / 2) * scale);
    geo.translate((W / 2 - px) * scale, 0, 0);
    this.material = new THREE.MeshStandardMaterial({
      map: this.views[0].map,
      normalMap: this.views[0].normal,
      normalScale: new THREE.Vector2(1, 1),
      roughness: 0.82,
      metalness: 0,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      emissive: new THREE.Color(1, 1, 1),
      emissiveMap: this.views[0].map,
      emissiveIntensity: def.selfLight ?? 0.1, // un filo di luce propria: leggibile anche controluce
    });
    this.deform = applyDeform(this.material, def.deform ?? { flutter: 0.05, sway: 0.01, speed: 1 }, [W * scale, H * scale]);
    this.baseDeformSpeed = this.deform.uSpeed.value;
    this.stride = 0;
    this.sprite = new THREE.Mesh(geo, this.material);
    this.sprite.castShadow = true;
    this.sprite.receiveShadow = false;
    this.sprite.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: this.views[0].map, alphaTest: 0.5 });
    this.billboard.add(this.sprite);

    // macchia d'ombra di contatto
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grd.addColorStop(0, 'rgba(0,0,0,0.6)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    const blob = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.8),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.03;
    this.root.add(blob);

    // bagliore magico (punta del bastone / mano che lancia)
    const glow = def.glow ?? [0.6, 0.85, 1];
    this.glowColor = new THREE.Color(...glow);
    this.orb = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTexture, color: this.glowColor.clone().multiplyScalar(2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.orb.scale.setScalar(0.25);
    this.castPoint.add(this.orb);
    this.castPoint.position.set(...(def.castPoint ?? [0.3, 1.0, 0.3]));
    if (def.staff) this._buildStaff();

    // luce di riempimento davanti all'eroe (al posto della lanterna di Alf)
    this.lanternLight = new THREE.PointLight(new THREE.Color(...(def.fillLight ?? [1, 0.75, 0.5])), 2.2, 6, 2);
    this.lanternLight.position.set(0, 1.3, 0.9);
    this.root.add(this.lanternLight);
    this.magicLight = new THREE.PointLight(this.glowColor, 0, 5, 2);
    this.castPoint.add(this.magicLight);
    this._setView(this._pickView(180));
  }

  /** Angolo di vista in gradi: 0 = guarda la camera, 180 = di schiena, +90 = guarda a destra dello schermo. */
  _viewAngle() {
    const cam = this.camera;
    if (!cam) return 180;
    const p = this.root.position;
    const toCam = new THREE.Vector3(cam.position.x - p.x, 0, cam.position.z - p.z).normalize();
    const camRight = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).setY(0).normalize();
    const f = this.forward();
    return THREE.MathUtils.radToDeg(Math.atan2(f.dot(camRight), f.dot(toCam)));
  }

  _pickView(a, current = -1) {
    let best = 0;
    let bd = Infinity;
    const diff = (x, y) => Math.abs(((x - y + 540) % 360) - 180);
    this.views.forEach((v, i) => {
      const d = diff(a, v.angle) - (i === current ? 12 : 0); // isteresi: niente sfarfallio
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  _setView(i) {
    this.view = i;
    const v = this.views[i];
    const m = this.material;
    m.map = v.map;
    m.emissiveMap = v.map;
    m.normalMap = v.normal;
    this.sprite.customDepthMaterial.map = v.map;
    this.sprite.scale.x = v.mirror ? -1 : 1;
    m.needsUpdate = true;
    this.sprite.customDepthMaterial.needsUpdate = true;
  }

  _buildStaff() {
    this.grip = new THREE.Group();
    this.grip.position.set(-0.33, 0.86, 0.06);
    this.root.add(this.grip);
    const shaft = new THREE.CylinderGeometry(0.026, 0.016, 1.32, 9);
    shaft.translate(0, -0.17, 0);
    const forks = [-1, 1].map(side => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.4, 0), new THREE.Vector3(side * 0.065, 0.54, 0.025 * side),
        new THREE.Vector3(side * 0.075, 0.63, 0), new THREE.Vector3(side * 0.04, 0.71, -0.03),
      ]);
      return new THREE.TubeGeometry(curve, 10, 0.014, 6);
    });
    const wood = new THREE.Mesh(mergeGeometries([shaft, ...forks]),
      new THREE.MeshStandardMaterial({ color: 0x77411d, roughness: 0.75 }));
    const bands = [0.06, 0.1, 0.38, 0.42, -0.75].map(y =>
      new THREE.CylinderGeometry(0.031, 0.031, 0.024, 10).translate(0, y, 0));
    const gold = new THREE.Mesh(mergeGeometries(bands),
      new THREE.MeshStandardMaterial({ color: 0xffc66b, roughness: 0.31, metalness: 0.55 }));
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x754127, roughness: 0.8 }));
    this.grip.add(wood, gold, glove, this.castPoint);
    this.sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.064, 1, 12),
      new THREE.MeshStandardMaterial({ color: 0x253449, roughness: 0.93 }));
    this.shoulder = new THREE.Vector3(-0.2, 1.03, 0);
    this.sleeveAxis = new THREE.Vector3(0, 1, 0);
    this.armDirection = new THREE.Vector3();
    this.root.add(this.sleeve);
    const leather = new THREE.MeshStandardMaterial({ color: 0x522d1b, roughness: 0.78 });
    this.boots = [-1, 1].map(side => {
      const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.071, 0.11, 4, 8), leather);
      boot.rotation.x = Math.PI / 2;
      boot.position.x = side * 0.115;
      this.root.add(boot);
      return boot;
    });
    this.castPoint.position.set(0, 0.6, 0);
    this.crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.052),
      new THREE.MeshStandardMaterial({ color: 0x68ceff, emissive: 0x39baff, roughness: 0.18 }));
    this.crystal.scale.y = 1.7;
    this.castPoint.add(this.crystal);
  }

  _animate(dt, walk, t) {
    if (!this.views) return;
    const cam = this.camera;
    const p = this.root.position;
    // guarda sempre la camera (solo rotazione verticale)
    if (cam) {
      const yaw = Math.atan2(cam.position.x - p.x, cam.position.z - p.z);
      this.billboard.rotation.y = yaw - this.root.rotation.y;
    }
    // vista e "giro"
    const want = this._pickView(this._viewAngle(), this.view);
    if (want !== this.view && this.pendingView < 0) this.pendingView = want;
    if (this.pendingView >= 0) {
      this.flip -= dt / 0.07;
      if (this.flip <= 0) {
        this.flip = 0;
        this._setView(this.pendingView);
        this.pendingView = -1;
      }
    } else this.flip = Math.min(1, this.flip + dt / 0.07);

    // incantesimi
    const c = this.cast;
    c.arm = damp(c.arm, c.armTarget, 10, dt);
    c.both = damp(c.both, c.bothTarget, 10, dt);
    const power = Math.max(c.arm, c.both);

    // respiro, passo, slancio nel lancio
    const step = Math.sin(t * 7);
    const bob = Math.abs(step) * 0.045 * walk + Math.sin(t * 1.6) * 0.005;
    if (this.grip) {
      this.grip.position.set(-0.33 - power * 0.09, 0.86 + bob + power * 0.26, 0.06 + power * 0.28);
      this.grip.rotation.set(0.09 - step * walk * 0.24 + c.arm * 0.88, 0, 0.09 + c.both * 0.26);
      this.sleeve.position.lerpVectors(this.grip.position, this.shoulder, 0.5);
      this.sleeve.scale.y = this.shoulder.distanceTo(this.grip.position);
      this.armDirection.subVectors(this.shoulder, this.grip.position).normalize();
      this.sleeve.quaternion.setFromUnitVectors(this.sleeveAxis, this.armDirection);
      for (const boot of this.boots) {
        const phase = Math.sign(boot.position.x);
        boot.position.y = 0.069 + 0.084 * Math.max(0, phase * Math.cos(t * 7)) * walk;
        boot.position.z = 0.04 + phase * step * 0.164 * walk;
      }
      this.crystal.rotation.y = t * 1.6;
      this.crystal.material.emissiveIntensity = 1 + power * 4;
    }
    this.sprite.position.y = bob;
    this.sprite.rotation.y = step * 0.13 * walk - c.arm * 0.24;
    this.sprite.rotation.x = power * -0.05 + this.hurtFlash * 0.12;
    this.sprite.rotation.z = step * 0.03 * walk + Math.sin(t * 0.9) * 0.008 - power * 0.03;
    // deformazione: la veste ondeggia di più camminando, si schiaccia nel passo e prima del lancio
    const d = this.deform;
    this.stride = damp(this.stride, walk, 5, dt);
    d.uDTime.value = t;
    d.uSpeed.value = this.baseDeformSpeed * (1 + this.stride * 1.2);
    d.uWind.value = Math.sin(t * 7) * 0.12 * this.stride;
    d.uSquash.value = Math.max(0, Math.sin(t * 14)) * 0.25 * this.stride + c.both * 0.3 + (this.hurtFlash ?? 0) * 0.6;
    d.uStretch.value = 0;
    const breathe = 1 + Math.sin(t * 1.6) * 0.008 * (1 - walk);
    const sx = (this.views[this.view].mirror ? -1 : 1) * Math.max(0.02, this.flip) * (1 + c.both * 0.04);
    this.sprite.scale.set(sx, breathe * (1 + power * 0.02), 1);
    // Appoggio alternato degli stivali e inerzia del bordo del mantello.
    const pos = this.sprite.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const hem = 1 - THREE.MathUtils.smoothstep(pos.getY(i), 0.04, 0.63);
      const foot = Math.tanh(x * 16) * step * this.stride;
      pos.setZ(i, hem * (0.13 * foot + 0.045 * Math.sin(t * 4 + x * 7)) - x * x * 0.48);
    }
    pos.needsUpdate = true;

    // bagliore
    const pulse = 0.5 + 0.5 * Math.sin(t * 5);
    this.orb.material.opacity = 0.25 + power * 0.75;
    this.orb.scale.setScalar(0.18 + power * (0.35 + pulse * 0.1));
    this.magicLight.intensity = power * 2.2;
    this.lanternLight.intensity = 2.0 + Math.sin(t * 2.3) * 0.15;

    // colpito: lampo rosso e tremolio
    this.sprite.position.x = 0;
    if (this.hurtFlash > 0) {
      this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.5);
      this.sprite.position.x = Math.sin(t * 60) * 0.03 * this.hurtFlash;
    }
    const h = this.hurtFlash;
    this.material.color.setRGB(1, 1 - h * 0.55, 1 - h * 0.6);
    this.material.emissive.setRGB(1 + h * 4, 1 - h * 0.5, 1 - h * 0.5);
  }
}

/**
 * Normal map "a cuscino" ricavata dalla sagoma (alfa sfocata) più un po' di
 * dettaglio dalla luminosità: basta per far girare la luce attorno alla figura.
 */
export function makeNormalMap(img, radius = Math.max(4, Math.round(img.width / 42))) {
  const W = img.width;
  const H = img.height;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const src = g.getImageData(0, 0, W, H);
  const d = src.data;
  const a = new Float32Array(W * H);
  const lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    a[i] = d[i * 4 + 3] / 255;
    lum[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255;
  }
  const blur = (arr, r) => {
    const tmp = new Float32Array(arr.length);
    const out = new Float32Array(arr.length);
    const k = 1 / (2 * r + 1);
    for (let y = 0; y < H; y++) {
      let s = 0;
      for (let x = -r; x <= r; x++) s += arr[y * W + Math.min(W - 1, Math.max(0, x))];
      for (let x = 0; x < W; x++) {
        tmp[y * W + x] = s * k;
        s += arr[y * W + Math.min(W - 1, x + r + 1)] - arr[y * W + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += tmp[Math.min(H - 1, Math.max(0, y)) * W + x];
      for (let y = 0; y < H; y++) {
        out[y * W + x] = s * k;
        s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x];
      }
    }
    return out;
  };
  // due passate = sfocatura quasi gaussiana
  const hBig = blur(blur(a, radius), radius);
  const hFine = blur(lum, 1);
  const out = g.createImageData(W, H);
  const o = out.data;
  const at = (arr, x, y) => arr[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (at(hBig, x + 1, y) - at(hBig, x - 1, y)) * radius + (at(hFine, x + 1, y) - at(hFine, x - 1, y)) * 1.2;
      const dy = (at(hBig, x, y + 1) - at(hBig, x, y - 1)) * radius + (at(hFine, x, y + 1) - at(hFine, x, y - 1)) * 1.2;
      let nx = -dx;
      let ny = dy; // y dell'immagine verso il basso, y della normal map verso l'alto
      let nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * W + x) * 4;
      o[i] = (nx * 0.5 + 0.5) * 255;
      o[i + 1] = (ny * 0.5 + 0.5) * 255;
      o[i + 2] = (nz * 0.5 + 0.5) * 255;
      o[i + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}
