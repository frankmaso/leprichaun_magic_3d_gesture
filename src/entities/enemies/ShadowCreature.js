import * as THREE from 'three';
import { noiseTexture } from '../../world/ProcTextures.js';

/**
 * Creatura d'ombra: corpo di fumo scuro con venature di brace, occhi accesi.
 * Lenta e ben visibile; si annuncia con un cerchio di braci prima di apparire.
 *
 * Stati: announce → approach → windup → strike → approach … → dying → dead
 */
const bodyUniforms = { uTime: { value: 0 } };

let sharedBodyMat = null;
function bodyMaterial() {
  if (sharedBodyMat) return sharedBodyMat;
  sharedBodyMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uNoise: { value: noiseTexture() },
      uTime: bodyUniforms.uTime,
    }]),
    vertexShader: /* glsl */ `
      uniform sampler2D uNoise; uniform float uTime;
      attribute float aSeed;
      varying vec3 vN; varying vec3 vView; varying vec3 vLocal;
      varying float vSeed; varying float vHeat;
      #include <fog_pars_vertex>
      void main() {
        vec3 p = position;
        float n = texture2D(uNoise, vec2(p.x * 0.4 + uTime * 0.05 + aSeed, p.y * 0.3 - uTime * 0.12)).r;
        p += normal * (n - 0.5) * 0.35;
        vLocal = p; vSeed = aSeed;
        #ifdef USE_INSTANCING
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        #else
        vec4 wp = modelMatrix * vec4(p, 1.0);
        #endif
        vN = normalize(mat3(modelMatrix) * normal);
        vView = normalize(cameraPosition - wp.xyz);
        vHeat = 0.0;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise; uniform float uTime;
      uniform float uHit; uniform float uFade; uniform float uRage;
      varying vec3 vN; varying vec3 vView; varying vec3 vLocal; varying float vSeed;
      #include <fog_pars_fragment>
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vN), vView)), 2.0);
        float n1 = texture2D(uNoise, vLocal.xy * 0.5 + vec2(vSeed, -uTime * 0.08)).r;
        float n2 = texture2D(uNoise, vLocal.zy * 0.9 + vec2(-uTime * 0.05, vSeed)).r;
        float veins = smoothstep(0.45, 0.5, n1) * smoothstep(0.55, 0.5, n1);
        veins = max(veins, smoothstep(0.48, 0.5, n2) * smoothstep(0.52, 0.5, n2) * 0.7);
        vec3 smoke = vec3(0.025, 0.02, 0.025);
        vec3 ember = vec3(4.0, 1.1, 0.22) * (0.8 + uRage * 1.6);
        vec3 col = smoke + ember * veins + vec3(0.12, 0.08, 0.1) * fres;
        col += vec3(3.0, 2.4, 2.0) * uHit;
        float alpha = (0.92 - fres * 0.55) * uFade;
        // bordo che si sfalda in fumo
        alpha *= smoothstep(0.15, 0.45, n2 + (1.0 - fres) * 0.4);
        gl_FragColor = vec4(col, alpha);
        #include <fog_fragment>
      }`,
    transparent: true,
    depthWrite: true,
    fog: true,
  });
  return sharedBodyMat;
}

export function updateShadowShared(dt) {
  bodyUniforms.uTime.value += dt;
}

export class ShadowCreature {
  /**
   * @param {object} def definizione da enemies.json
   * @param {THREE.Vector3} pos
   * @param {object} world contesto di gioco
   */
  constructor(id, def, pos, world) {
    this.id = id;
    this.def = def;
    this.world = world;
    this.health = def.health;
    this.radius = def.radius;
    this.mass = def.mass;
    this.state = 'announce';
    this.stateTime = 0;
    this.velocity = new THREE.Vector3();
    this.position = pos.clone();
    this.position.y = world.terrain.heightAt(pos.x, pos.z);
    this.alive = true;
    this.targetable = false;
    this.hitFlash = 0;
    this.attackTimer = def.attackCooldown * 0.6;
    this.time = Math.random() * 10;

    const root = new THREE.Group();
    root.position.copy(this.position);
    this.root = root;
    const geo = new THREE.IcosahedronGeometry(1, 3);
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(new Array(geo.attributes.position.count).fill(Math.random() * 10), 1));
    const mat = bodyMaterial().clone();
    mat.uniforms.uTime = bodyUniforms.uTime;
    mat.uniforms.uNoise.value = noiseTexture();
    mat.uniforms.uHit = { value: 0 };
    mat.uniforms.uFade = { value: 0 };
    mat.uniforms.uRage = { value: 0 };
    this.mat = mat;
    const body = new THREE.Mesh(geo, mat);
    body.scale.set(def.radius * 0.95, def.height * 0.5, def.radius * 0.95);
    body.position.y = def.height * 0.5;
    body.renderOrder = 3;
    this.body = body;
    root.add(body);
    // occhi: due sprite luminosi
    const eyeMat = new THREE.SpriteMaterial({ color: new THREE.Color(...def.eyeColor).multiplyScalar(9), blending: THREE.AdditiveBlending, depthWrite: false, map: world.sprites.soft, fog: true });
    this.eyes = [-1, 1].map((s) => {
      const e = new THREE.Sprite(eyeMat.clone());
      e.scale.setScalar(def.radius * 0.42);
      e.position.set(s * def.radius * 0.28, def.height * 0.72, def.radius * 0.8);
      e.material.opacity = 0;
      root.add(e);
      return e;
    });
    this.root.visible = true;
    body.visible = false;
    world.scene.add(root);

    // cerchio d'annuncio
    this.announceLight = world.lights.request({ pos: this.position.clone().add(new THREE.Vector3(0, 0.6, 0)), color: [1, 0.35, 0.1], intensity: 0, distance: 6, life: Infinity, fade: false });
    world.audio?.play('enemyAnnounce', { pos: this.position });
  }

  get threat() {
    return this.alive && this.state !== 'announce';
  }

  center(out = new THREE.Vector3()) {
    return out.copy(this.position).setY(this.position.y + this.def.height * 0.55);
  }

  damage(amount, from) {
    if (!this.alive || this.state === 'announce' || this.state === 'dying') return;
    this.health -= amount;
    this.hitFlash = 1;
    const w = this.world;
    const c = this.center();
    w.fx.glow.burst(10, () => ({
      pos: c, vel: new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4),
      life: 0.6 + Math.random() * 0.5, size: 0.12, sizeEnd: 0.02, color: [3, 1.2, 0.3], gravity: 3, drag: 1,
    }));
    if (from) {
      const dir = this.position.clone().sub(from).setY(0).normalize();
      this.velocity.addScaledVector(dir, 2 / this.mass);
    }
    w.audio?.play('enemyHit', { pos: this.position });
    if (this.health <= 0) this._die();
  }

  push(impulse) {
    if (!this.alive || this.state === 'announce') return;
    this.velocity.addScaledVector(impulse, 1 / this.mass);
    if (this.state === 'windup') this._setState('approach');
  }

  _die() {
    this._setState('dying');
    this.targetable = false;
    const w = this.world;
    const c = this.center();
    w.fx.smoke.burst(Math.round(18 * w.quality.particles + 6), () => ({
      pos: c.clone().add(new THREE.Vector3((Math.random() - 0.5) * this.radius, (Math.random() - 0.5) * this.def.height * 0.6, (Math.random() - 0.5) * this.radius)),
      vel: new THREE.Vector3((Math.random() - 0.5) * 2, 0.8 + Math.random() * 1.5, (Math.random() - 0.5) * 2),
      life: 1.6 + Math.random(), size: this.radius * 1.2, sizeEnd: this.radius * 2.6, color: [0.04, 0.035, 0.04], alpha: 0.75, drag: 1.2,
    }));
    w.fx.glow.burst(Math.round(40 * w.quality.particles + 10), () => ({
      pos: c, vel: new THREE.Vector3((Math.random() - 0.5) * 7, Math.random() * 6, (Math.random() - 0.5) * 7),
      life: 0.8 + Math.random() * 1.2, size: 0.1 + Math.random() * 0.08, sizeEnd: 0.01, color: [3.5, 1.3, 0.3], colorEnd: [1.5, 0.2, 0.05], gravity: 4, drag: 0.8,
    }));
    w.lights.request({ pos: c, color: [1, 0.45, 0.15], intensity: 40, distance: 10, life: 0.6 });
    w.audio?.play('enemyDie', { pos: this.position });
    w.events.emit('enemy:dead', { enemy: this });
  }

  _setState(s) {
    this.state = s;
    this.stateTime = 0;
  }

  update(dt) {
    const w = this.world;
    const def = this.def;
    this.time += dt;
    this.stateTime += dt;
    const alf = w.alf;
    const toAlf = alf.position.clone().sub(this.position).setY(0);
    const dist = toAlf.length();
    toAlf.normalize();

    // braci e fumo continui
    const q = w.quality.particles;
    if (this.state !== 'dying' && Math.random() < dt * 18 * q * def.smoke) {
      const c = this.center();
      w.fx.smoke.spawn({
        pos: c.add(new THREE.Vector3((Math.random() - 0.5) * this.radius * 1.2, (Math.random() - 0.3) * def.height * 0.6, (Math.random() - 0.5) * this.radius * 1.2)),
        vel: new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.5 + Math.random() * 0.5, (Math.random() - 0.5) * 0.3),
        life: 1.4 + Math.random(), size: this.radius * 0.7, sizeEnd: this.radius * 1.6, color: [0.03, 0.025, 0.03], alpha: 0.55, fadeIn: 0.3, spin: (Math.random() - 0.5),
      });
    }
    if (this.state !== 'dying' && Math.random() < dt * 14 * q * def.embers) {
      const c = this.center();
      w.fx.glow.spawn({
        pos: c.add(new THREE.Vector3((Math.random() - 0.5) * this.radius * 1.4, (Math.random() - 0.5) * def.height * 0.8, (Math.random() - 0.5) * this.radius * 1.4)),
        vel: new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.8 + Math.random() * 1.2, (Math.random() - 0.5) * 0.4),
        life: 1 + Math.random() * 1.2, size: 0.05 + Math.random() * 0.05, sizeEnd: 0.0, color: [3.2, 1.1, 0.25], colorEnd: [1.2, 0.15, 0.02],
        update: (p) => { p.vel.x += Math.sin(p.age * 6 + p.rot) * 0.03; },
      });
    }

    switch (this.state) {
      case 'announce': {
        // cerchio di braci a terra, colonna di fumo, poi la creatura emerge
        const k = this.stateTime / def.announce;
        this.announceLight.intensity = 6 + k * 14;
        if (Math.random() < dt * 40 * q) {
          const a = Math.random() * Math.PI * 2;
          const r = this.radius * (1.2 - k * 0.5);
          w.fx.glow.spawn({
            pos: this.position.clone().add(new THREE.Vector3(Math.cos(a) * r, 0.05, Math.sin(a) * r)),
            vel: new THREE.Vector3(0, 0.6 + k * 2, 0), life: 0.8, size: 0.08, sizeEnd: 0.02, color: [3, 0.9, 0.2],
          });
        }
        if (k > 0.5) {
          this.body.visible = true;
          const e = (k - 0.5) * 2;
          this.mat.uniforms.uFade.value = e;
          this.body.scale.y = def.height * 0.5 * e;
          this.body.position.y = def.height * 0.5 * e;
          this.eyes.forEach((s) => { s.material.opacity = e; });
        }
        if (k >= 1) {
          this.announceLight.dead = true;
          this.targetable = true;
          this._setState('approach');
        }
        break;
      }
      case 'approach': {
        this.attackTimer -= dt;
        if (dist > def.attackRange * 0.9) {
          // avanza ondeggiando un po' (si capisce che è viva) ed evita le altre creature
          const sway = new THREE.Vector3(-toAlf.z, 0, toAlf.x).multiplyScalar(Math.sin(this.time * 0.9) * 0.35);
          const sep = new THREE.Vector3();
          for (const o of w.enemies) {
            if (o === this || !o.alive) continue;
            const d = this.position.clone().sub(o.position).setY(0);
            const l = d.length();
            const min = this.radius + o.radius + 0.4;
            if (l > 0 && l < min) sep.addScaledVector(d.normalize(), (min - l) * 1.5);
          }
          const dir = toAlf.clone().add(sway).add(sep).normalize();
          this.position.addScaledVector(dir, def.speed * dt);
        } else if (this.attackTimer <= 0) {
          this._setState('windup');
          w.audio?.play('enemyWindup', { pos: this.position });
        }
        break;
      }
      case 'windup': {
        // telegrafo: si gonfia e gli occhi si accendono
        const k = Math.min(1, this.stateTime / 0.8);
        this.mat.uniforms.uRage.value = k;
        this.body.scale.x = this.body.scale.z = this.radius * 0.95 * (1 + k * 0.15);
        if (k >= 1) {
          this._setState('strike');
          this._strike(dist);
        }
        break;
      }
      case 'strike': {
        const k = Math.min(1, this.stateTime / 0.35);
        this.mat.uniforms.uRage.value = 1 - k;
        this.body.scale.x = this.body.scale.z = this.radius * 0.95 * (1.15 - k * 0.15);
        if (k >= 1) {
          this.attackTimer = def.attackCooldown;
          this._setState('approach');
        }
        break;
      }
      case 'dying': {
        const k = this.stateTime / 0.6;
        this.mat.uniforms.uFade.value = Math.max(0, 1 - k);
        this.eyes.forEach((s) => { s.material.opacity = Math.max(0, 1 - k * 2); });
        this.body.scale.y = this.def.height * 0.5 * (1 - k * 0.6);
        if (k >= 1) this.destroy();
        break;
      }
    }

    // spinte (vento, esplosioni) con attrito
    if (this.velocity.lengthSq() > 1e-4) {
      this.position.addScaledVector(this.velocity, dt);
      this.velocity.multiplyScalar(Math.exp(-3 * dt));
    }
    // non entrare nell'acqua profonda né oltre il bordo
    const r = Math.hypot(this.position.x, this.position.z);
    if (r > 40) this.position.multiplyScalar(40 / r);
    this.position.y = w.terrain.heightAt(this.position.x, this.position.z) + Math.sin(this.time * 1.7) * 0.06;
    this.root.position.copy(this.position);
    this.root.rotation.y = Math.atan2(toAlf.x, toAlf.z);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 5);
    this.mat.uniforms.uHit.value = this.hitFlash;
  }

  _strike(dist) {
    const w = this.world;
    if (dist > this.def.attackRange * 1.25) return;
    const shield = w.spells?.isActive('shield');
    if (shield) {
      // lo scudo respinge
      this.push(this.position.clone().sub(w.alf.position).setY(0).normalize().multiplyScalar(5 * this.mass));
      w.events.emit('shield:blocked', { enemy: this });
      w.audio?.play('shieldBlock');
      w.camera.shake(0.15);
    } else {
      w.alf.hurt(this.def.damage);
      w.events.emit('alf:hurt', { amount: this.def.damage });
      w.audio?.play('alfHurt');
      w.camera.shake(0.5);
    }
  }

  destroy() {
    this.alive = false;
    this.state = 'dead';
    this.announceLight.dead = true;
    this.world.scene.remove(this.root);
    this.mat.dispose();
    this.body.geometry.dispose();
  }
}
