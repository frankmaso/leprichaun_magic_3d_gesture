import * as THREE from 'three';

/**
 * Luci dinamiche della magia. Le luci sono create una volta sola (aggiungerne o
 * toglierne a runtime costringe three.js a ricompilare gli shader): qui vengono
 * "prestate" agli effetti e spente quando non servono.
 */
export class LightPool {
  constructor(scene, count = 4) {
    this.scene = scene;
    this.lights = [];
    this.requests = [];
    this.setCount(count);
  }

  setCount(count) {
    while (this.lights.length > count) this.scene.remove(this.lights.pop());
    while (this.lights.length < count) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 2);
      l.castShadow = false;
      this.scene.add(l);
      this.lights.push(l);
    }
  }

  /**
   * Richiede una luce. Restituisce un handle modificabile: {pos, color, intensity, distance, life, follow}.
   * life = Infinity per luci tenute finché handle.dead = true.
   */
  request({ pos, color = [1, 0.8, 0.5], intensity = 20, distance = 10, life = 0.5, follow = null, fade = true }) {
    const h = { pos: pos.clone(), color: new THREE.Color(...color), intensity, distance, life, age: 0, follow, fade, dead: false };
    this.requests.push(h);
    return h;
  }

  update(dt, camera) {
    this.requests = this.requests.filter((r) => {
      r.age += dt;
      if (r.follow) r.pos.copy(r.follow.position ?? r.follow);
      return !r.dead && r.age < r.life;
    });
    // Le richieste più forti e più vicine alla camera vincono.
    const camPos = camera.position;
    const scored = this.requests
      .map((r) => {
        const k = r.fade && Number.isFinite(r.life) ? 1 - r.age / r.life : 1;
        const eff = r.intensity * k;
        return { r, eff, score: eff / (1 + r.pos.distanceTo(camPos) * 0.05) };
      })
      .sort((a, b) => b.score - a.score);
    this.lights.forEach((l, i) => {
      const s = scored[i];
      // restano sempre visibili (intensità 0): cambiare la visibilità ricompila gli shader
      if (!s) { l.intensity = 0; return; }
      l.position.copy(s.r.pos);
      l.color.copy(s.r.color);
      l.intensity = s.eff;
      l.distance = s.r.distance;
    });
  }
}
