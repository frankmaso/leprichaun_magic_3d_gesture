import * as THREE from 'three';
import { Creature } from './Creature.js';
import { noiseTexture } from '../../world/ProcTextures.js';

/**
 * LAMENTATRICE — spettro velato che fluttua a distanza.
 * - È eterea: i colpi la attraversano quasi senza danno.
 * - Ogni tanto si solleva e prepara il LAMENTO (velo che si gonfia, bocca che si accende).
 *   L'onda del grido raggiunge l'eroe: se lo SCUDO è alzato, il lamento le torna
 *   contro, resta stordita e diventa vulnerabile; altrimenti fa molto male.
 * - Il VENTO durante la preparazione la disperde: interrompe il grido e la sposta.
 */

const veilUniforms = { uTime: { value: 0 } };
let veilBase = null;

function veilMaterial() {
  if (!veilBase) {
    veilBase = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uNoise: { value: null }, uFlare: { value: 0 }, uFade: { value: 0 }, uHit: { value: 0 }, uColor: { value: new THREE.Color() }, uTime: { value: 0 } }]),
      vertexShader: /* glsl */ `
        uniform sampler2D uNoise; uniform float uTime; uniform float uFlare;
        varying vec2 vUv; varying vec3 vN; varying vec3 vView;
        #include <fog_pars_vertex>
        void main() {
          vUv = uv;
          vec3 p = position;
          float down = 1.0 - uv.y;                       // 0 in alto, 1 in basso
          float n = texture2D(uNoise, vec2(uv.x * 2.0 + uTime * 0.07, uv.y * 0.6 - uTime * 0.25)).r - 0.5;
          float flare = 1.0 + uFlare * 0.6 * down;
          p.xz *= flare + n * 0.5 * down;
          p.z -= down * down * (0.35 + 0.25 * sin(uTime * 1.7 + uv.x * 6.28));   // il velo scorre all'indietro
          p.y += n * 0.15 * down;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vN = normalize(mat3(modelMatrix) * normal);
          vView = normalize(cameraPosition - wp.xyz);
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise; uniform float uTime; uniform float uFlare; uniform float uFade; uniform float uHit; uniform vec3 uColor;
        varying vec2 vUv; varying vec3 vN; varying vec3 vView;
        #include <fog_pars_fragment>
        void main() {
          float down = 1.0 - vUv.y;
          float n = texture2D(uNoise, vec2(vUv.x * 3.0, vUv.y * 1.2 - uTime * 0.18)).r;
          float n2 = texture2D(uNoise, vec2(vUv.x * 7.0 + 0.3, vUv.y * 2.5 - uTime * 0.3)).r;
          // brandelli: buchi sempre più grandi verso il fondo
          float tatter = smoothstep(down * 0.75, down * 0.75 + 0.12, n * 0.7 + n2 * 0.4);
          float fres = pow(max(0.0, 1.0 - abs(dot(normalize(vN), vView))), 1.6);
          vec3 col = uColor * (0.25 + fres * 1.6 + uFlare * 0.8) + vec3(2.0, 2.4, 2.6) * uHit;
          float a = tatter * (0.28 + fres * 0.55) * uFade;
          gl_FragColor = vec4(col, a);
          #include <fog_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    });
  }
  const m = veilBase.clone();
  m.uniforms.uTime = veilUniforms.uTime;
  m.uniforms.uNoise.value = noiseTexture();
  return m;
}

export class Banshee extends Creature {
  _build() {
    const H = this.def.height ?? 2.3;
    this.veils = [];
    // tre strati di velo, uno dentro l'altro
    for (let i = 0; i < 3; i++) {
      const geo = new THREE.CylinderGeometry(0.16 + i * 0.05, 0.75 + i * 0.18, H * (1 - i * 0.12), 28, 24, true);
      geo.translate(0, -H * (1 - i * 0.12) * 0.5, 0);
      const m = veilMaterial();
      m.uniforms.uColor.value.set(...(i === 0 ? [0.55, 0.75, 0.85] : [0.35, 0.5, 0.65]));
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.y = H;
      mesh.renderOrder = 6 + i;
      this.root.add(mesh);
      this.veils.push(mesh);
    }
    // volto: maschera pallida con orbite vuote e bocca che si accende
    const face = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0xbcc8cc, roughness: 0.5, emissive: new THREE.Color(0.35, 0.5, 0.6), emissiveIntensity: 0.6, transparent: true }),
    );
    face.scale.set(0.85, 1.15, 0.8);
    face.position.set(0, H - 0.12, 0.08);
    this.root.add(face);
    this.face = face;
    const soft = this.world.sprites.soft;
    const glowMat = (c, op = 1) => new THREE.SpriteMaterial({ map: soft, color: new THREE.Color(...c), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: op });
    this.eyes = [-1, 1].map((s) => {
      const e = new THREE.Sprite(glowMat([1.5, 3.5, 4.5]));
      e.scale.setScalar(0.09);
      e.position.set(s * 0.05, H - 0.09, 0.22);
      this.root.add(e);
      return e;
    });
    this.mouth = new THREE.Sprite(glowMat([3, 4.5, 5], 0));
    this.mouth.position.set(0, H - 0.24, 0.22);
    this.mouth.scale.set(0.08, 0.12, 1);
    this.root.add(this.mouth);
    this.aura = new THREE.Sprite(glowMat([0.25, 0.45, 0.6], 0.5));
    this.aura.scale.setScalar(2.4);
    this.aura.position.y = H * 0.6;
    this.root.add(this.aura);
    // capelli: lunghi nastri che seguono il vento
    this.hair = [];
    const hairMat = new THREE.MeshBasicMaterial({ color: 0x9fb0b8, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, fog: true });
    for (let i = 0; i < 6; i++) {
      const g = new THREE.PlaneGeometry(0.05, 1.2, 1, 8);
      g.translate(0, -0.6, 0);
      const m = new THREE.Mesh(g, hairMat);
      m.position.set((i - 2.5) * 0.045, H + 0.02, -0.06);
      m.userData.base = g.attributes.position.array.slice();
      this.root.add(m);
      this.hair.push(m);
    }
    this.light = this.world.lights.request({ pos: this.position, color: [0.5, 0.75, 1], intensity: 0, distance: 7, life: Infinity, follow: (this.lightAt = { position: new THREE.Vector3() }), fade: false });
    this.wave = null;
    this.attackTimer = this.def.attackCooldown * 0.5;
    this.fade = 0;
    this.baseHover = this.def.hover ?? 0.5;
    this.lift = 0;
  }

  center(out = new THREE.Vector3()) {
    if (this.spriteVis) return super.center(out);
    return out.copy(this.position).setY(this.position.y + (this.def.height ?? 2.3) * 0.7);
  }

  _emerge(k) {
    this.fade = k;
  }

  _onPush(impulse, kind) {
    if (kind === 'gust' && this.state === 'windup') this._disperse();
  }

  _onHit(amount, kind) {
    if (kind === 'gust' && this.state === 'windup') this._disperse();
  }

  /** Il vento disperde la Lamentatrice: interrompe il grido e la porta altrove. */
  _disperse() {
    const w = this.world;
    this.setState('scatter');
    this.mouth.material.opacity = 0;
    w.audio?.play('gust', { pos: this.position });
    w.events.emit('enemy:interrupted', { enemy: this });
    for (let i = 0; i < 30; i++) {
      w.fx.smoke.spawn({ pos: this.center().add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5) * 1.5, (Math.random() - 0.5))), vel: new THREE.Vector3((Math.random() - 0.5) * 3, Math.random(), (Math.random() - 0.5) * 3), life: 1.2, size: 0.4, sizeEnd: 1.2, color: [0.4, 0.5, 0.55], alpha: 0.35, drag: 1.5 });
    }
  }

  _think(dt, ctx) {
    const d = this.def;
    const w = this.world;
    this.attackTimer -= dt;
    switch (this.state) {
      case 'approach': {
        this.fade = Math.min(1, this.fade + dt * 2);
        this.steer(ctx, dt, { keep: d.keepDistance ?? 10, sway: 1.2 });
        if (this.attackTimer <= 0 && ctx.dist < (d.keepDistance ?? 10) + 6) {
          this.setState('windup');
          w.audio?.play('wail', { pos: this.position });
        }
        break;
      }
      case 'windup': {
        const k = Math.min(1, this.stateTime / d.windup);
        this.lift = k * 0.8;
        // anelli che convergono su di lei
        if (Math.random() < dt * 40) {
          const a = Math.random() * Math.PI * 2;
          const c = this.center();
          const r = 2.5 * (1 - k * 0.5);
          w.fx.glow.spawn({ pos: c.clone().add(new THREE.Vector3(Math.cos(a) * r, (Math.random() - 0.5), Math.sin(a) * r)), vel: new THREE.Vector3(-Math.cos(a) * r * 2, 0, -Math.sin(a) * r * 2), life: 0.45, size: 0.06, sizeEnd: 0.02, color: [1.2, 2.2, 3] });
        }
        if (k >= 1) this._scream(ctx);
        break;
      }
      case 'scream': {
        if (this.stateTime > 0.6) this.setState('recover');
        break;
      }
      case 'recover': {
        this.lift *= Math.exp(-3 * dt);
        if (this.stateTime > 1) {
          this.attackTimer = d.attackCooldown;
          this.setState('approach');
        }
        break;
      }
      case 'scatter': {
        // svanisce, si sposta di lato, riappare
        const k = this.stateTime;
        this.fade = Math.max(0, 1 - k * 2.5);
        this.lift *= Math.exp(-4 * dt);
        if (k > 0.5 && !this._moved) {
          this._moved = true;
          const ang = Math.atan2(this.position.x - ctx.hero.position.x, this.position.z - ctx.hero.position.z) + (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.5);
          const r = (d.keepDistance ?? 10) + Math.random() * 3;
          this.position.set(ctx.hero.position.x + Math.sin(ang) * r, this.position.y, ctx.hero.position.z + Math.cos(ang) * r);
          this.targetable = false;
        }
        if (k > 1.4) {
          this._moved = false;
          this.targetable = true;
          this.attackTimer = d.attackCooldown * 0.6;
          this.setState('approach');
        }
        break;
      }
      case 'stunned': {
        this.lift = Math.max(-0.3, this.lift - dt * 0.8);
        if (this.stateTime > d.stunTime) this.setState('recover');
        break;
      }
    }
  }

  _scream(ctx) {
    const w = this.world;
    this.setState('scream');
    w.audio?.play('scream', { pos: this.position });
    w.camera.shake(0.1);
    w.post.shock(this.center(), { maxRadius: 0.45, amplitude: 0.048, speed: 0.85 });
    // onda: anello che viaggia verso l'eroe
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 0.9, 40),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 1.5, 2.2), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    const from = this.center();
    ring.position.copy(from);
    w.scene.add(ring);
    this.wave = { ring, from, t: 0, dist: Math.max(1, ctx.dist) };
  }

  _updateWave(dt) {
    const wv = this.wave;
    if (!wv) return;
    const w = this.world;
    const speed = this.def.waveSpeed ?? 13;
    wv.t += dt;
    const hero = w.alf.position.clone().setY(w.alf.position.y + 1);
    const k = Math.min(1, (wv.t * speed) / wv.dist);
    wv.ring.position.copy(wv.from).lerp(hero, k);
    wv.ring.lookAt(hero);
    wv.ring.scale.setScalar(1 + k * 1.8);
    wv.ring.material.opacity = 0.65 * (1 - k * 0.4);
    if (k >= 1) {
      const blocked = this.hitHero(this.def.damage, { blockable: true, shake: 0.7, sound: 'alfHurt' });
      if (blocked && this.alive && this.state !== 'dying') {
        // il lamento le si ritorce contro
        w.audio?.play('shieldBlock');
        this.setState('stunned');
        this.mouth.material.opacity = 0;
        this.makeVulnerable(this.def.stunTime + 0.5);
        this.damage(this.def.reflectDamage ?? 15, w.alf.position, 'reflect');
        w.fx.glow.burst(40, () => ({ pos: this.center(), vel: new THREE.Vector3((Math.random() - 0.5) * 5, Math.random() * 3, (Math.random() - 0.5) * 5), life: 0.8, size: 0.1, sizeEnd: 0, color: [1.5, 2.6, 3.4], drag: 1 }));
      }
      w.scene.remove(wv.ring);
      wv.ring.geometry.dispose();
      wv.ring.material.dispose();
      this.wave = null;
    }
  }

  _updateVisual(dt) {
    const t = this.time;
    veilUniforms.uTime.value = performance.now() / 1000;
    this._updateWave(dt);
    const windup = this.state === 'windup' ? Math.min(1, this.stateTime / this.def.windup) : 0;
    const scream = this.state === 'scream' ? 1 - this.stateTime / 0.6 : 0;
    const flare = Math.max(windup * 0.7, scream);
    const stunned = this.state === 'stunned' ? 1 : 0;
    this.hover = this.baseHover + this.lift + Math.sin(t * 1.3) * 0.15;
    for (const v of this.veils) {
      if (this.spriteVis && v === this.veils[0]) {
        v.visible = this.fade > 0;
        v.scale.set(0.77 + flare * 0.36, 0.91, 0.65);
      }
      v.material.uniforms.uFlare.value = flare;
      v.material.uniforms.uFade.value = this.fade * (this.spriteVis ? 0.42 : 1) * (this.state === 'dying' ? 0 : 1);
      v.material.uniforms.uHit.value = this.hitFlash * 0.6;
    }
    this.face.material.opacity = this.fade;
    this.face.material.emissiveIntensity = 0.5 + flare * 2 + this.hitFlash * 2;
    this.mouth.material.opacity = Math.max(windup, scream) * this.fade;
    this.mouth.scale.set(0.08 + flare * 0.1, 0.12 + flare * 0.3, 1);
    this.eyes.forEach((e) => { e.material.opacity = (stunned ? 0.2 : 1) * this.fade; });
    this.aura.material.opacity = (0.25 + flare * 0.5 + (this.vulnerable > 0 ? 0.3 * Math.sin(t * 12) : 0)) * this.fade;
    this.root.rotation.z = stunned * Math.sin(t * 3) * 0.2;
    this.center(this.lightAt.position);
    this.light.intensity = (1.5 + flare * 10) * this.fade;
    // capelli mossi
    for (let i = 0; i < this.hair.length; i++) {
      const m = this.hair[i];
      m.visible = this.fade > 0;
      const pos = m.geometry.attributes.position;
      const base = m.userData.base;
      for (let j = 0; j < pos.count; j++) {
        const y = base[j * 3 + 1];
        const down = -y / 1.2;
        pos.setZ(j, base[j * 3 + 2] - down * down * (0.5 + flare * 0.8) + Math.sin(t * 2.5 + i + down * 4) * 0.08 * down);
        pos.setX(j, base[j * 3] + Math.sin(t * 1.7 + i * 1.3 + down * 3) * 0.06 * down + (i - 2.5) * down * (0.13 + flare * 0.24));
      }
      pos.needsUpdate = true;
      m.material.opacity = 0.45 * this.fade;
    }
  }

  _dying(k) {
    this.fade = 1 - k;
    this.lift += 0.02;
  }

  _onDeath() {
    if (this.wave) {
      this.world.scene.remove(this.wave.ring);
      this.wave = null;
    }
    this.world.audio?.play('wail', { pos: this.position, volume: 0.5 });
  }

  _onDestroy() {
    this.light.dead = true;
    if (this.wave) this.world.scene.remove(this.wave.ring);
  }
}
