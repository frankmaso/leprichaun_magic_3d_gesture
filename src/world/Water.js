import * as THREE from 'three';
import { wind } from './Wind.js';
import { waterNormal } from './ProcTextures.js';

/**
 * Ruscello: nastro di superficie che segue la polilinea del letto,
 * con normali che scorrono nella direzione della corrente e riflessi dell'ambiente.
 */
export function buildStream(terrain) {
  const pts = terrain.stream;
  const def = terrain.def.stream;
  const halfW = def.width * 0.95;
  const positions = [];
  const uvs = [];
  const index = [];
  let along = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x, z] = pts[i];
    const [nx, nz] = pts[Math.min(i + 1, pts.length - 1)];
    const [px, pz] = pts[Math.max(i - 1, 0)];
    let dx = nx - px;
    let dz = nz - pz;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    if (i > 0) along += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
    const y = terrain.waterLevelAt(x, z);
    for (const side of [-1, 1]) {
      positions.push(x - dz * halfW * side, y, z + dx * halfW * side);
      uvs.push(side * 0.5 + 0.5, along / 4);
    }
    if (i < pts.length - 1) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();

  const n = waterNormal();
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x286978),
    emissive: 0x10363d,
    roughness: 0.08,
    metalness: 0,
    transmission: 0,
    transparent: true,
    opacity: 0.82,
    normalMap: n,
    normalScale: new THREE.Vector2(0.35, 0.35),
    clearcoat: 1,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.4,
  });
  const uniforms = { uTime: { value: 0 } };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWalker = wind.uWalker;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vStreamXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStreamXZ = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uWalker; varying vec2 vStreamXZ;')
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 n1 = texture2D(normalMap, vNormalMapUv * vec2(1.0, 1.0) + vec2(0.0, -uTime * 0.35)).xyz * 2.0 - 1.0;
         vec3 n2 = texture2D(normalMap, vNormalMapUv * vec2(1.7, 0.8) + vec2(uTime * 0.05, -uTime * 0.22)).xyz * 2.0 - 1.0;
         vec3 mapN = normalize(n1 + n2);
         mapN.xy *= normalScale;
         normal = normalize( tbn * mapN );`
      )
      .replace(
        '#include <opaque_fragment>',
        `// bordi più trasparenti, dove l'acqua è bassa
         float edge = smoothstep(0.0, 0.22, vNormalMapUv.x) * smoothstep(1.0, 0.78, vNormalMapUv.x);
         float distanceToFeet = length(vStreamXZ - uWalker.xz);
         float ripple = sin(distanceToFeet * 15.0 - uTime * 6.0);
         float fade = 1.0 - smoothstep(0.2, 2.4, distanceToFeet);
         outgoingLight += vec3(0.26, 0.65, 0.78) * smoothstep(0.8, 1.0, ripple) * fade;
         diffuseColor.a *= mix(0.25, 1.0, edge);
         #include <opaque_fragment>`
      );
  };
  // forza la presenza di vNormalMapUv su entrambi i lati
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  mesh.name = 'stream';
  mesh.userData.update = (dt) => { uniforms.uTime.value += dt; };
  return mesh;
}
