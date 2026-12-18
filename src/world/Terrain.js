import * as THREE from 'three';
import { fbm, smoothstep, polylineDistance, smoothPolyline } from '../core/math.js';
import { groundTextures, pathTextures } from './ProcTextures.js';

/**
 * Terreno descritto dai dati del livello: rumore dolce, bordo rialzato,
 * colline, letto del ruscello e sentiero. heightAt() è la "fisica" del suolo.
 */
export class Terrain {
  constructor(def, seed = 1) {
    this.def = def;
    this.seed = seed;
    this.stream = def.stream ? smoothPolyline(def.stream.points, 1.5) : null;
    this.path = def.path ? smoothPolyline(def.path.points, 1.5) : null;
  }

  /** Altezza "naturale" senza il letto del ruscello. */
  baseHeight(x, z) {
    const d = this.def;
    const n = d.noise || { amplitude: 0.5, scale: 0.05 };
    let h = fbm(x * n.scale, z * n.scale, 4, this.seed) * n.amplitude * 2;
    if (d.rim) {
      const r = Math.hypot(x, z);
      h += smoothstep(d.rim.start, d.rim.end, r) * d.rim.height * (0.7 + 0.6 * fbm(x * 0.04, z * 0.04, 2, this.seed + 5));
    }
    for (const hill of d.hills || []) {
      const r = Math.hypot(x - hill.x, z - hill.z) / hill.radius;
      h += hill.height * Math.exp(-r * r * 2.2);
    }
    if (this.path) {
      // Il sentiero è un po' più liscio: attenuiamo il rumore vicino.
      const p = polylineDistance(x, z, this.path).distance;
      h -= smoothstep(d.path.width * 1.5, 0, p) * 0.12;
    }
    return h;
  }

  streamInfo(x, z) {
    if (!this.stream) return { distance: Infinity, carve: 0 };
    const s = this.def.stream;
    const { distance } = polylineDistance(x, z, this.stream);
    const k = distance / s.width;
    return { distance, carve: Math.exp(-k * k * 1.4) * s.depth };
  }

  heightAt(x, z) {
    if (this.bridge && Math.abs(x) < 1.7 && Math.abs(z - 12) < 5.5) return this.bridge(z);
    return this.baseHeight(x, z) - this.streamInfo(x, z).carve;
  }

  /** Livello dell'acqua nel punto più vicino del ruscello. */
  waterLevelAt(x, z) {
    return this.baseHeight(x, z) - this.def.stream.depth * 0.55;
  }

  pathMask(x, z) {
    if (!this.path) return 0;
    const w = this.def.path.width;
    const p = polylineDistance(x, z, this.path).distance;
    const edge = fbm(x * 0.6, z * 0.6, 2, this.seed + 3) * 0.5;
    return smoothstep(w + 0.6, w * 0.4, p + edge);
  }

  normalAt(x, z, out = new THREE.Vector3()) {
    const e = 0.5;
    const hx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const hz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return out.set(-hx, 2 * e, -hz).normalize();
  }

  /** @param {number} segments */
  buildMesh(segments = 160) {
    const size = this.def.size;
    const geo = new THREE.PlaneGeometry(size, size, segments, segments);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    const mask = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, this.heightAt(x, z));
      uv.setXY(i, x / 5, z / 5);
      mask[i * 2] = this.pathMask(x, z);
      const s = this.streamInfo(x, z);
      mask[i * 2 + 1] = Math.min(1, s.carve / Math.max(0.01, this.def.stream?.depth || 1) * 1.6);
    }
    geo.setAttribute('aMask', new THREE.BufferAttribute(mask, 2));
    geo.computeVertexNormals();

    const g = groundTextures();
    const p = pathTextures();
    const mat = new THREE.MeshStandardMaterial({
      map: g.map,
      normalMap: g.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.95,
      metalness: 0,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.pathMap = { value: p.map };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aMask;\nvarying vec2 vMask;\nvarying vec2 vWUv;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMask = aMask;\nvWUv = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D pathMap;\nvarying vec2 vMask;\nvarying vec2 vWUv;')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          // variazione su larga scala per evitare la ripetizione
          float large = texture2D(map, vWUv * 0.071).g;
          diffuseColor.rgb *= vec3(0.45, 1.12, 0.92) * (0.65 + large);
          // Chiazze di luce filtrata dalla chioma lungo il sentiero.
          float canopy = sin(vWUv.x * 5.0 + sin(vWUv.y * 6.0)) + cos(vWUv.y * 8.0 + vWUv.x * 3.0);
          vec4 pc = texture2D(pathMap, vWUv * 1.3);
          diffuseColor.rgb = mix(diffuseColor.rgb, pc.rgb * vec3(1.55, 1.27, 1.05), vMask.x);
          diffuseColor.rgb *= mix(vec3(0.65, 0.8, 0.94), vec3(1.85, 1.38, 0.93), smoothstep(-0.2, 1.6, canopy + large));
          // sponde bagnate e fondo del ruscello più scuri
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.4, 0.36), vMask.y);`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.45, vMask.y * 0.8);'
        );
    };
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    this.mesh = mesh;
    return mesh;
  }
}
