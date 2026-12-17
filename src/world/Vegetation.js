import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, polylineDistance } from '../core/math.js';
import { barkTextures, leafCardTexture, mushroomTexture, rockTextures } from './ProcTextures.js';
import { windify } from './Wind.js';

/**
 * Vegetazione e oggetti di scena procedurali: alberi, albero cavo, felci, erba,
 * massi e tronchi. Tutto è "istanziato" dove possibile per restare leggero.
 */

let barkMat = null;
let leafMat = null;
let rockMat = null;

export function materials() {
  if (!barkMat) {
    const b = barkTextures();
    barkMat = new THREE.MeshStandardMaterial({ map: b.map, normalMap: b.normalMap, normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.95 });
    leafMat = new THREE.MeshStandardMaterial({
      map: leafCardTexture(256, 3),
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.85,
      color: new THREE.Color(0.95, 0.95, 0.85),
    });
    windify(leafMat, 'clamp((wp0.y - 2.0) * 0.12, 0.0, 1.0) * 0.6');
    const r = rockTextures();
    rockMat = new THREE.MeshStandardMaterial({ map: r.map, normalMap: r.normalMap, roughness: 0.9 });
  }
  return { barkMat, leafMat, rockMat };
}

/** Ramo/tronco rastremato lungo una curva, con un po' di irregolarità. */
function limb(curve, r0, r1, radial, segs, rand) {
  const geo = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const pos = geo.attributes.position;
  const tmp = new THREE.Vector3();
  // TubeGeometry usa raggio costante: lo ridimensioniamo anello per anello.
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const center = curve.getPointAt(t);
    const r = THREE.MathUtils.lerp(r0, r1, Math.pow(t, 0.8));
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      tmp.fromBufferAttribute(pos, idx).sub(center);
      const bump = 1 + (rand() - 0.5) * 0.18;
      tmp.multiplyScalar(r * bump).add(center);
      pos.setXYZ(idx, tmp.x, tmp.y, tmp.z);
    }
  }
  geo.computeVertexNormals();
  // uv: v lungo il ramo proporzionale alla lunghezza
  const uv = geo.attributes.uv;
  const len = curve.getLength();
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * len * 0.35);
  return geo;
}

function leafCluster(center, size, rand, out) {
  const n = 3;
  for (let i = 0; i < n; i++) {
    const g = new THREE.PlaneGeometry(size, size);
    g.rotateY((i / n) * Math.PI + rand() * 0.3);
    g.rotateX((rand() - 0.5) * 0.8);
    g.translate(center.x + (rand() - 0.5) * size * 0.4, center.y + (rand() - 0.5) * size * 0.3, center.z + (rand() - 0.5) * size * 0.4);
    out.push(g);
  }
  // una carta orizzontale per riempire dall'alto
  const top = new THREE.PlaneGeometry(size * 1.1, size * 1.1);
  top.rotateX(-Math.PI / 2 + (rand() - 0.5) * 0.4);
  top.translate(center.x, center.y + size * 0.15, center.z);
  out.push(top);
}

/** Crea una variante di albero (geometrie per corteccia e foglie). */
export function makeTreeVariant(seed, { height = 11, leafiness = 1 } = {}) {
  const rand = mulberry32(seed);
  const bark = [];
  const leaves = [];
  const lean = new THREE.Vector3((rand() - 0.5) * 1.2, 0, (rand() - 0.5) * 1.2);
  const trunkPts = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    trunkPts.push(new THREE.Vector3(lean.x * t * t + (rand() - 0.5) * 0.4 * t, t * height, lean.z * t * t + (rand() - 0.5) * 0.4 * t));
  }
  const trunk = new THREE.CatmullRomCurve3(trunkPts);
  bark.push(limb(trunk, 0.55 + rand() * 0.2, 0.12, 9, 10, rand));
  // radici che si allargano
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rand();
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.0, 0),
      new THREE.Vector3(Math.cos(a) * 0.7, 0.3, Math.sin(a) * 0.7),
      new THREE.Vector3(Math.cos(a) * 1.4, -0.2, Math.sin(a) * 1.4),
    ]);
    bark.push(limb(c, 0.32, 0.08, 6, 4, rand));
  }
  // rami
  const branches = 5 + Math.floor(rand() * 3);
  for (let i = 0; i < branches; i++) {
    const t = 0.42 + (i / branches) * 0.5;
    const base = trunk.getPointAt(t);
    const a = rand() * Math.PI * 2;
    const len = height * (0.28 + rand() * 0.22) * (1.1 - t * 0.5);
    const dir = new THREE.Vector3(Math.cos(a), 0.55 + rand() * 0.5, Math.sin(a)).normalize();
    const mid = base.clone().addScaledVector(dir, len * 0.5).add(new THREE.Vector3(0, -len * 0.08, 0));
    const end = base.clone().addScaledVector(dir, len);
    const c = new THREE.CatmullRomCurve3([base, mid, end]);
    bark.push(limb(c, 0.2 * (1.2 - t), 0.04, 6, 5, rand));
    const clusters = Math.round((3 + rand() * 3) * leafiness);
    for (let k = 0; k < clusters; k++) {
      const p = c.getPointAt(0.45 + (k / clusters) * 0.55);
      p.add(new THREE.Vector3((rand() - 0.5) * 1.6, (rand() - 0.2) * 1.2, (rand() - 0.5) * 1.6));
      leafCluster(p, 2.6 + rand() * 1.4, rand, leaves);
    }
  }
  // cima
  const top = trunk.getPointAt(1);
  for (let k = 0; k < Math.round(4 * leafiness); k++) {
    leafCluster(top.clone().add(new THREE.Vector3((rand() - 0.5) * 2.4, rand() * 1.5, (rand() - 0.5) * 2.4)), 3 + rand() * 1.5, rand, leaves);
  }
  const barkGeo = mergeGeometries(bark.map((g) => g.toNonIndexed()));
  const leafGeo = leaves.length ? mergeGeometries(leaves) : null;
  bark.forEach((g) => g.dispose());
  leaves.forEach((g) => g.dispose());
  return { barkGeo, leafGeo };
}

/**
 * Bosco istanziato.
 * @param {import('./Terrain.js').Terrain} terrain
 */
export function buildForest(terrain, def, props, quality, seed) {
  const group = new THREE.Group();
  group.name = 'forest';
  const { barkMat, leafMat } = materials();
  const rand = mulberry32(seed + 100);
  const variants = [0, 1, 2].map((i) => makeTreeVariant(seed + i * 13, { height: 10 + i * 2.5 }));
  const placements = [[], [], []];

  const count = Math.round(def.count * quality.trees);
  let tries = 0;
  while (placements.flat().length < count && tries++ < count * 20) {
    const a = rand() * Math.PI * 2;
    const r = def.minRadius + rand() * (def.maxRadius - def.minRadius);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.abs(x) > terrain.def.size / 2 - 3 || Math.abs(z) > terrain.def.size / 2 - 3) continue;
    if (terrain.path && polylineDistance(x, z, terrain.path).distance < def.avoidPath) continue;
    if (terrain.stream && polylineDistance(x, z, terrain.stream).distance < def.avoidStream) continue;
    placements[Math.floor(rand() * 3)].push({ x, z, s: 0.8 + rand() * 0.6, r: rand() * Math.PI * 2 });
  }
  for (const p of props.filter((q) => q.type === 'tree')) {
    placements[Math.floor(rand() * 3)].push({ x: p.x, z: p.z, s: p.scale ?? 1, r: p.rotation ?? rand() * 6 });
  }

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  variants.forEach((v, i) => {
    const list = placements[i];
    if (!list.length) return;
    const barkInst = new THREE.InstancedMesh(v.barkGeo, barkMat, list.length);
    const leafInst = new THREE.InstancedMesh(v.leafGeo, leafMat, list.length);
    list.forEach((p, k) => {
      q.setFromAxisAngle(up, p.r);
      m.compose(new THREE.Vector3(p.x, terrain.heightAt(p.x, p.z) - 0.25, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
      barkInst.setMatrixAt(k, m);
      leafInst.setMatrixAt(k, m);
    });
    barkInst.castShadow = leafInst.castShadow = true;
    barkInst.receiveShadow = leafInst.receiveShadow = true;
    barkInst.computeBoundingSphere();
    leafInst.computeBoundingSphere();
    group.add(barkInst, leafInst);
  });
  group.add(buildMushrooms(terrain, placements.flat(), seed));
  // tronchi per le collisioni (gli alberi bloccano solo le rocce lanciate)
  group.userData.colliders = placements.flat().map((p) => ({ x: p.x, z: p.z, r: 0.6 * p.s }));
  return group;
}

/** Famiglie di funghi ai piedi degli alberi e lungo i margini del sentiero. */
function buildMushrooms(terrain, trees, seed) {
  const rand = mulberry32(seed + 513);
  const patches = trees.filter(p => Math.hypot(p.x, p.z) < 30);
  for (let z = -32; z < 28; z += 2 + rand() * 3) {
    const x = terrain.path?.reduce((best, point) =>
      Math.abs(point[1] - z) < Math.abs(best[1] - z) ? point : best)[0] ?? 0;
    patches.push({ x: x + (rand() > 0.5 ? 1 : -1) * (2.8 + rand() * 3), z });
  }
  // Il profilo include lamelle, orlo luminoso e cappello.
  const profile = [[0.08,-0.05],[0.06,0.12],[0.04,0.31],[0.19,0.27],[0.24,0.25],[0.22,0.30],[0.15,0.42],[0.07,0.47],[0,0.48]];
  const geo = new THREE.LatheGeometry(profile.map(([x,y]) => new THREE.Vector2(x,y)), 12);
  const map = mushroomTexture();
  const material = new THREE.MeshStandardMaterial({
    map, emissiveMap: map, emissive: 0xffc696, emissiveIntensity: 0.68, roughness: 0.75,
  });
  const mesh = new THREE.InstancedMesh(geo, material, patches.length * 7);
  const plant = new THREE.Object3D();
  let count = 0;
  for (const patch of patches) {
    const cx = patch.x + (patch.s ? 1.1 * patch.s : 0);
    const cz = patch.z + (patch.s ? 0.75 : 0);
    const size = 0.53 + rand() * 0.61;
    for (let i = 0; i < 7; i++) {
      const angle = i * 2.4;
      const x = cx + Math.cos(angle) * i * 0.16;
      const z = cz + Math.sin(angle) * i * 0.16;
      if (terrain.pathMask(x, z) > 0.16 || terrain.streamInfo(x, z).distance < 2) continue;
      plant.position.set(x, terrain.heightAt(x, z), z);
      plant.rotation.set(rand() * 0.4 - 0.2, angle, rand() * 0.5 - 0.25);
      plant.scale.setScalar(size * (1 - i * 0.11));
      plant.updateMatrix();
      mesh.setMatrixAt(count++, plant.matrix);
    }
  }
  mesh.count = count;
  return mesh;
}

/** Albero cavo: tronco enorme con un'apertura, cima spezzata, radici. */
export function buildHollowTree(terrain, prop, seed) {
  const rand = mulberry32(seed + 777);
  const { barkMat, leafMat } = materials();
  const g = new THREE.Group();
  const s = prop.scale ?? 1;
  const R = 2.0 * s;
  const H = 7.5 * s;
  const gap = 0.95;
  const geo = new THREE.CylinderGeometry(R * 0.78, R, H, 28, 12, true, gap / 2, Math.PI * 2 - gap);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const a = Math.atan2(v.x, v.z);
    const y = v.y + H / 2;
    const ridges = Math.sin(a * 9 + y * 0.6) * 0.08 + Math.sin(a * 23) * 0.04;
    const flare = Math.exp(-y * 1.4) * 0.6;
    const k = 1 + ridges + flare;
    v.x *= k; v.z *= k;
    // bordo superiore spezzato
    if (v.y > H / 2 - 0.1) v.y -= rand() * 1.6;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.translate(0, H / 2, 0);
  geo.computeVertexNormals();
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * H * 0.3);
  const shell = new THREE.Mesh(geo, barkMat.clone());
  shell.material.side = THREE.DoubleSide;
  shell.castShadow = shell.receiveShadow = true;
  g.add(shell);
  // interno scuro
  const inner = new THREE.Mesh(
    new THREE.CylinderGeometry(R * 0.7, R * 0.88, H * 0.85, 20, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x1a120c, roughness: 1, side: THREE.BackSide })
  );
  inner.position.y = H * 0.42;
  g.add(inner);
  // radici
  const rootParts = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rand() * 0.4;
    if (Math.abs(((a + Math.PI) % (Math.PI * 2)) - Math.PI) < gap * 0.6) continue;
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.sin(a) * R * 0.9, 1.4, Math.cos(a) * R * 0.9),
      new THREE.Vector3(Math.sin(a) * R * 1.4, 0.4, Math.cos(a) * R * 1.4),
      new THREE.Vector3(Math.sin(a) * R * 2.2, -0.3, Math.cos(a) * R * 2.2),
    ]);
    rootParts.push(limb(c, 0.45 * s, 0.1, 7, 6, rand).toNonIndexed());
  }
  // due rami contorti con poche foglie
  const leaves = [];
  for (let i = 0; i < 2; i++) {
    const a = rand() * Math.PI * 2;
    const base = new THREE.Vector3(Math.sin(a) * R * 0.7, H * (0.65 + i * 0.15), Math.cos(a) * R * 0.7);
    const end = base.clone().add(new THREE.Vector3(Math.sin(a) * 4, 2.5, Math.cos(a) * 4));
    const c = new THREE.CatmullRomCurve3([base, base.clone().lerp(end, 0.5).add(new THREE.Vector3(0, -0.6, 0)), end]);
    rootParts.push(limb(c, 0.35, 0.06, 6, 6, rand).toNonIndexed());
    for (let k = 0; k < 3; k++) leafCluster(c.getPointAt(0.6 + k * 0.2), 2.4, rand, leaves);
  }
  const roots = new THREE.Mesh(mergeGeometries(rootParts), barkMat);
  roots.castShadow = roots.receiveShadow = true;
  g.add(roots);
  if (leaves.length) {
    const lm = new THREE.Mesh(mergeGeometries(leaves), leafMat);
    lm.castShadow = true;
    g.add(lm);
  }
  g.position.set(prop.x, terrain.heightAt(prop.x, prop.z) - 0.3, prop.z);
  g.rotation.y = prop.rotation ?? 0;
  g.userData.collider = { x: prop.x, z: prop.z, r: R * 1.05 };
  return g;
}

/** Masso deformato (anche usato per le rocce sollevabili). */
export function rockGeometry(seed, size = 1, detail = 2) {
  const rand = mulberry32(seed);
  const geo = new THREE.IcosahedronGeometry(size, detail);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const bumps = Array.from({ length: 6 }, () => [new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(), rand() * 0.25]);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    let k = 1;
    for (const [d, a] of bumps) k += Math.max(0, n.dot(d)) ** 3 * a;
    k -= Math.max(0, -n.y - 0.4) * 0.35; // base più piatta
    v.multiplyScalar(k);
    v.y *= 0.75;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildBoulder(terrain, prop, seed) {
  const { rockMat } = materials();
  const m = new THREE.Mesh(rockGeometry(seed, prop.scale ?? 1.5, 3), rockMat);
  m.position.set(prop.x, terrain.heightAt(prop.x, prop.z) + 0.1 * (prop.scale ?? 1), prop.z);
  m.rotation.y = prop.rotation ?? seed;
  m.castShadow = m.receiveShadow = true;
  m.userData.collider = { x: prop.x, z: prop.z, r: (prop.scale ?? 1.5) * 1.0 };
  return m;
}

export function buildLog(terrain, prop, seed) {
  const { barkMat } = materials();
  const rand = mulberry32(seed);
  const c = new THREE.CatmullRomCurve3([new THREE.Vector3(-2.5, 0, 0), new THREE.Vector3(0, 0.1, 0.2), new THREE.Vector3(2.5, 0, 0)]);
  const m = new THREE.Mesh(limb(c, 0.42, 0.34, 10, 6, rand), barkMat);
  m.position.set(prop.x, terrain.heightAt(prop.x, prop.z) + 0.3, prop.z);
  m.rotation.y = prop.rotation ?? 0;
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Felci istanziate. */
export function buildFerns(terrain, def, quality, seed) {
  const rand = mulberry32(seed + 55);
  const tex = leafCardTexture(256, 9, 'fern');
  const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.8 });
  windify(mat, 'clamp(position.y * 1.5, 0.0, 1.0)');
  const parts = [];
  for (let i = 0; i < 6; i++) {
    const g = new THREE.PlaneGeometry(0.5, 1.2);
    g.translate(0, 0.6, 0);
    g.rotateX(-0.6 - rand() * 0.4);
    g.rotateY((i / 6) * Math.PI * 2);
    parts.push(g);
  }
  const geo = mergeGeometries(parts);
  const n = Math.round(def.count * Math.max(0.4, quality.grass));
  const inst = new THREE.InstancedMesh(geo, mat, n);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  let k = 0;
  for (let tries = 0; k < n && tries < n * 10; tries++) {
    const a = rand() * Math.PI * 2;
    const r = 6 + Math.sqrt(rand()) * def.radius;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (terrain.pathMask(x, z) > 0.1) continue;
    if (terrain.streamInfo(x, z).distance < 1.6) continue;
    const s = 0.7 + rand() * 0.9;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28);
    m.compose(new THREE.Vector3(x, terrain.heightAt(x, z) - 0.05, z), q, new THREE.Vector3(s, s, s));
    inst.setMatrixAt(k++, m);
  }
  inst.count = k;
  inst.receiveShadow = true;
  inst.computeBoundingSphere();
  return inst;
}

/** Erba: fili istanziati con colore dalla base alla punta e vento. */
export function buildGrass(terrain, def, quality, seed) {
  const rand = mulberry32(seed + 77);
  const blade = new THREE.BufferGeometry();
  // filo d'erba a 3 segmenti (7 vertici)
  const w = 0.021;
  const verts = [-w, 0, 0, w, 0, 0, -w * 0.75, 0.16, 0.01, w * 0.75, 0.16, 0.01, -w * 0.45, 0.32, 0.03, w * 0.45, 0.32, 0.03, 0, 0.48, 0.06];
  const idx = [0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6];
  blade.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  blade.setIndex(idx);
  blade.computeVertexNormals();
  // normali verso l'alto: illuminazione morbida come un prato
  const nrm = blade.attributes.normal;
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0.3);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvH = position.y / 0.48;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(0.07, 0.18, 0.16), vec3(0.65, 0.82, 0.48), vH);');
  };
  windify(mat, 'position.y * 2.0');
  const n = Math.round(def.count * quality.grass);
  const inst = new THREE.InstancedMesh(blade, mat, n);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const col = new THREE.Color();
  let k = 0;
  for (let tries = 0; k < n && tries < n * 4; tries++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * def.radius;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const pm = terrain.pathMask(x, z);
    if (pm > 0.35 || rand() < pm * 2) continue;
    if (terrain.streamInfo(x, z).distance < 1.3) continue;
    const s = 0.55 + rand() * 0.7;
    e.set((rand() - 0.5) * 0.5, rand() * Math.PI, (rand() - 0.5) * 0.5);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(x, terrain.heightAt(x, z) - 0.02, z), q, new THREE.Vector3(s, s * (0.6 + rand() * 0.9) * (pm > 0.1 ? 0.5 : 1), s));
    inst.setMatrixAt(k, m);
    col.setHSL(0.20 + rand() * 0.16, 0.35 + rand() * 0.2, 0.42 + rand() * 0.25);
    inst.setColorAt(k, col);
    k++;
  }
  inst.count = k;
  inst.receiveShadow = true;
  inst.computeBoundingSphere();
  return inst;
}
