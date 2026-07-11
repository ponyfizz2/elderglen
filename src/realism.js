// The realistic scenery layer, lazy-loaded the first time the player switches
// Style to "Realistic". It reuses the polygon world's scatter spots and swaps
// visibility/materials, so both styles stay toggleable at runtime:
//  - terrain: texture-splatted PBR material (grass/forest/dirt/rock/snow)
//  - trees: ez-tree generated species baked into InstancedMeshes
//  - grass: Poly Haven clump models instanced in a ring around the player
//  - rocks: photoscanned boulders instanced at the rock spots
//  - bridge/ruins/waystone: plank + rough wood + stone PBR material swaps
//  - water: sampled normal-map ripples (see water.js)

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Tree } from '@dgreenheck/ez-tree';
import {
  heightAt, trailDist, WORLD_SIZE, WATER_Y, FOREST, riverZ,
} from './terrain.js';
import { hash2, smoothstep } from './noise.js';
import { getEnvMap } from './assets.js';

const TEX = 'textures/';
const WORLD_MODELS = 'models/world/';

// ---------- texture helpers ----------------------------------------------------

function makeTexLoader(renderer) {
  const loader = new THREE.TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return async (name, { srgb = false } = {}) => {
    const t = await loader.loadAsync(TEX + name);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
}

// diff + normal + arm (ao/rough/metal) triple as one standard material
async function pbrMaterial(tex, base, opts = {}) {
  const [map, normalMap, arm] = await Promise.all([
    tex(`${base}_diff_1k.jpg`, { srgb: true }),
    tex(`${base}_nor_1k.jpg`),
    tex(`${base}_arm_1k.jpg`),
  ]);
  return new THREE.MeshStandardMaterial({
    map, normalMap, roughnessMap: arm, roughness: 1, metalness: 0, ...opts,
  });
}

// ---------- terrain splat --------------------------------------------------------

// Bake biome weights into a control texture: R forest, G dirt/mud, B rock, A snow.
// Uses the exact same world functions as the polygon terrain, so trails, shores
// and slopes line up between the two styles.
function bakeSplat(size = 512) {
  const data = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);
  const step = WORLD_SIZE / (size - 1);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i / (size - 1) - 0.5) * WORLD_SIZE;
      const z = (j / (size - 1) - 0.5) * WORLD_SIZE;
      heights[j * size + i] = heightAt(x, z);
    }
  }
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const idx = j * size + i;
      const x = (i / (size - 1) - 0.5) * WORLD_SIZE;
      const z = (j / (size - 1) - 0.5) * WORLD_SIZE;
      const h = heights[idx];
      const hx = heights[j * size + Math.min(i + 1, size - 1)] - heights[j * size + Math.max(i - 1, 0)];
      const hz = heights[Math.min(j + 1, size - 1) * size + i] - heights[Math.max(j - 1, 0) * size + i];
      const slope = Math.hypot(hx, hz) / (2 * step);

      const df = Math.hypot(x - FOREST.x, z - FOREST.z);
      const forest = smoothstep(FOREST.r + 40, FOREST.r - 60, df) * 0.9;

      let dirt = 0;
      const td = trailDist(x, z);
      if (td < 8 && h > WATER_Y + 0.6) dirt = smoothstep(5.2, 1.6, td);
      dirt = Math.max(dirt, smoothstep(2.4, 0.3, h));           // muddy shores
      dirt = Math.max(dirt, smoothstep(24, 8, Math.abs(z - riverZ(x))) * smoothstep(3.4, 0.8, h));

      const rock = smoothstep(0.55, 1.0, slope) * 0.95 + smoothstep(38, 60, h) * 0.8;
      const snow = smoothstep(62, 84, h);

      data[idx * 4] = Math.min(255, forest * 255);
      data[idx * 4 + 1] = Math.min(255, dirt * 255);
      data[idx * 4 + 2] = Math.min(255, rock * 255);
      data[idx * 4 + 3] = Math.min(255, snow * 255);
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

async function buildTerrainMaterial(tex, envMap) {
  const [grassD, grassN, forestD, forestN, dirtD, dirtN, rockD, rockN] = await Promise.all([
    tex('leafy_grass_diff_1k.jpg', { srgb: true }), tex('leafy_grass_nor_1k.jpg'),
    tex('forrest_ground_01_diff_1k.jpg', { srgb: true }), tex('forrest_ground_01_nor_1k.jpg'),
    tex('brown_mud_diff_1k.jpg', { srgb: true }), tex('brown_mud_nor_1k.jpg'),
    tex('rock_face_diff_1k.jpg', { srgb: true }), tex('rock_face_nor_1k.jpg'),
  ]);
  const splat = bakeSplat();

  const mat = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0, envMap, envMapIntensity: 0.2 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uSplat: { value: splat },
      uGrassD: { value: grassD }, uGrassN: { value: grassN },
      uForestD: { value: forestD }, uForestN: { value: forestN },
      uDirtD: { value: dirtD }, uDirtN: { value: dirtN },
      uRockD: { value: rockD }, uRockN: { value: rockN },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uSplat, uGrassD, uGrassN, uForestD, uForestN, uDirtD, uDirtN, uRockD, uRockN;
        varying vec3 vWPos;`)
      .replace('#include <map_fragment>', `
        vec2 wuv = vWPos.xz / ${WORLD_SIZE.toFixed(1)} + 0.5;
        vec4 splat = texture2D(uSplat, wuv);
        float slopeW = smoothstep(0.72, 0.45, normalize(vNormal).y);
        float rockW = clamp(max(splat.b, slopeW) - splat.a, 0.0, 1.0);
        vec2 tuv = vWPos.xz * 0.16;
        vec3 col = mix(texture2D(uGrassD, tuv).rgb, texture2D(uGrassD, vWPos.xz * 0.029).rgb, 0.32);
        col *= vec3(0.78, 1.02, 0.66); // grade the dry texture toward lush green
        col = mix(col, texture2D(uForestD, tuv * 0.8).rgb, splat.r);
        col = mix(col, texture2D(uDirtD, tuv * 0.7).rgb, splat.g);
        col = mix(col, texture2D(uRockD, vWPos.xz * 0.045).rgb, rockW);
        col = mix(col, vec3(0.92, 0.94, 0.97), splat.a);
        diffuseColor.rgb *= col;`)
      .replace('#include <normal_fragment_maps>', `
        vec3 tn = texture2D(uGrassN, tuv).xyz;
        tn = mix(tn, texture2D(uForestN, tuv * 0.8).xyz, splat.r);
        tn = mix(tn, texture2D(uDirtN, tuv * 0.7).xyz, splat.g);
        tn = mix(tn, texture2D(uRockN, vWPos.xz * 0.045).xyz, rockW);
        tn = tn * 2.0 - 1.0;
        normal = normalize(vec3(normal.x + tn.x * 0.55, normal.y, normal.z + tn.y * 0.55));`);
  };
  return mat;
}

// ---------- instancing helpers ----------------------------------------------------

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

function setInstance(mesh, idx, x, y, z, rotY, scale) {
  _e.set(0, rotY, 0);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.setScalar(scale);
  _m4.compose(_p, _q, _s);
  mesh.setMatrixAt(idx, _m4);
}

// Extract meshes from a glTF with transforms baked, grounded and centered.
function extractMeshes(gltf) {
  const out = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
    geo.computeBoundingBox();
    const c = geo.boundingBox.getCenter(new THREE.Vector3());
    geo.translate(-c.x, -geo.boundingBox.min.y, -c.z);
    geo.computeBoundingBox();
    out.push({ geo, mat: o.material, size: geo.boundingBox.getSize(new THREE.Vector3()) });
  });
  return out;
}

// ---------- trees ------------------------------------------------------------------

const DECIDUOUS = [
  { preset: 'Oak Medium', seed: 4517 },
  { preset: 'Oak Medium', seed: 913 },
  { preset: 'Ash Medium', seed: 2201 },
  { preset: 'Ash Small', seed: 77 },
  { preset: 'Aspen Medium', seed: 340 },
];
const CONIFERS = [
  { preset: 'Pine Medium', seed: 118 },
  { preset: 'Pine Medium', seed: 4092 },
  { preset: 'Pine Large', seed: 51 },
];

function buildTreeSet(group, spots, defs, targetHeight, castShadow, keep = 1) {
  const variants = defs.map((d) => {
    const tree = new Tree();
    tree.loadPreset(d.preset);
    tree.options.seed = d.seed;
    // fewer, larger leaves: similar coverage at ~60% of the leaf triangles
    tree.options.leaves.count = Math.round(tree.options.leaves.count * 0.6);
    tree.options.leaves.size *= 1.35;
    tree.generate();
    const leafMat = tree.leavesMesh.material;
    leafMat.alphaTest = 0.2; // 0.5 goes bald in the distance (mip alpha fade)
    // ez-tree's leaf shader replaces three's project_vertex without the
    // instanceMatrix step, which collapses InstancedMesh leaves to the origin.
    // Re-insert it (before the wind sway, so each tree also gets its own phase).
    const origCompile = leafMat.onBeforeCompile;
    leafMat.onBeforeCompile = (shader, r) => {
      origCompile(shader, r);
      shader.vertexShader = shader.vertexShader.replace(
        'vec4 mvPosition = vec4(transformed, 1.0);',
        `vec4 mvPosition = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           mvPosition = instanceMatrix * mvPosition;
         #endif`
      );
    };
    const box = new THREE.Box3().setFromObject(tree);
    return { tree, height: Math.max(1, box.max.y - box.min.y), spots: [] };
  });
  const fract = (x) => x - Math.floor(x);
  spots.forEach((t) => {
    // realistic canopies are wider than the poly cones — thin the stand density
    if (fract(t.u * 12.9898 + t.v * 78.233) > keep) return;
    variants[(fract(t.u * 39.7 + t.v * 11.3) * variants.length) | 0].spots.push(t);
  });
  const sources = [];
  for (const v of variants) {
    if (!v.spots.length) continue;
    const branches = new THREE.InstancedMesh(v.tree.branchesMesh.geometry, v.tree.branchesMesh.material, v.spots.length);
    const leaves = new THREE.InstancedMesh(v.tree.leavesMesh.geometry, v.tree.leavesMesh.material, v.spots.length);
    for (const m of [branches, leaves]) {
      m.castShadow = castShadow;
      m.frustumCulled = false;
    }
    v.spots.forEach((t, k) => {
      const s = targetHeight(t) / v.height;
      setInstance(branches, k, t.x, t.h - 0.25, t.z, t.u * 6.28, s);
      setInstance(leaves, k, t.x, t.h - 0.25, t.z, t.u * 6.28, s);
    });
    group.add(branches, leaves);
    sources.push(v.tree);
  }
  return sources;
}

// ---------- grass ring ---------------------------------------------------------------

class GrassRing {
  constructor(group, spots, clumps, high) {
    this.radius = high ? 80 : 55;
    this.cell = 40;
    this.grid = new Map();
    // thin the huge scatter list; clumps read bigger than single poly tufts
    for (let i = 0; i < spots.length; i += 2) {
      const s = spots[i];
      const key = `${Math.floor(s.x / this.cell)},${Math.floor(s.z / this.cell)}`;
      if (!this.grid.has(key)) this.grid.set(key, []);
      this.grid.get(key).push(s);
    }
    this.cap = high ? 260 : 90;
    this.types = clumps.map(({ geo, mat }) => {
      const mesh = new THREE.InstancedMesh(geo, mat, this.cap);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh);
      return mesh;
    });
    this.last = new THREE.Vector2(1e9, 1e9);
  }

  update(playerPos) {
    if (this.last.distanceTo(new THREE.Vector2(playerPos.x, playerPos.z)) < 9) return;
    this.last.set(playerPos.x, playerPos.z);
    const counts = this.types.map(() => 0);
    const r2 = this.radius * this.radius;
    const c0x = Math.floor((playerPos.x - this.radius) / this.cell);
    const c1x = Math.floor((playerPos.x + this.radius) / this.cell);
    const c0z = Math.floor((playerPos.z - this.radius) / this.cell);
    const c1z = Math.floor((playerPos.z + this.radius) / this.cell);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const bucket = this.grid.get(`${cx},${cz}`);
        if (!bucket) continue;
        for (const s of bucket) {
          const dx = s.x - playerPos.x, dz = s.z - playerPos.z;
          if (dx * dx + dz * dz > r2) continue;
          const ti = (s.u * 31 | 0) % this.types.length;
          if (counts[ti] >= this.cap) continue;
          setInstance(this.types[ti], counts[ti]++, s.x, s.h - 0.06, s.z, s.u * 6.28, 1.0 + s.v * 0.75);
        }
      }
    }
    this.types.forEach((mesh, i) => {
      mesh.count = counts[i];
      mesh.instanceMatrix.needsUpdate = true;
    });
  }
}

// ---------- rocks ----------------------------------------------------------------------

function buildRocks(group, spots, variantsIn, castShadow) {
  // normalize all variants to ~1 unit footprint
  const variants = variantsIn.map(({ geo, mat, size }) => {
    const k = 1 / Math.max(size.x, size.z);
    const g = geo.clone();
    g.scale(k, k, k);
    return { geo: g, mat, spots: [] };
  });
  const mossy = variants.slice(0, variantsIn.mossyCount ?? variants.length);
  for (const t of spots) {
    const inForest = Math.hypot(t.x - FOREST.x, t.z - FOREST.z) < FOREST.r + 60;
    const nearRiver = Math.abs(t.z - riverZ(t.x)) < 32;
    const pool = (inForest || nearRiver) ? mossy : variants;
    pool[(hash2(t.x | 0, t.z | 0) * pool.length) | 0].spots.push(t);
  }
  for (const v of variants) {
    if (!v.spots.length) continue;
    const mesh = new THREE.InstancedMesh(v.geo, v.mat, v.spots.length);
    mesh.castShadow = castShadow;
    mesh.frustumCulled = false;
    v.spots.forEach((t, k) => {
      const s = (0.5 + t.v * t.v * 3.2) * 1.5;
      setInstance(mesh, k, t.x, t.h - s * 0.12, t.z, t.u * 6.28, s);
    });
    group.add(mesh);
  }
}

// ---------- entry point ------------------------------------------------------------------

export async function buildRealistic({ scene, renderer, world, water, quality }) {
  const high = quality !== 'low';
  const tex = makeTexLoader(renderer);
  const gltf = new GLTFLoader();
  const envMap = getEnvMap(renderer);

  const group = new THREE.Group();
  group.name = 'realistic';
  group.visible = false;
  scene.add(group);

  const model = (name) => gltf.loadAsync(`${WORLD_MODELS}${name}/${name}_1k.gltf`);

  const [
    grass1, grass2, moss1, moss2, boulder, namaq, stone,
    terrainMat, planksMat, woodMat, stoneMat, waterTex,
  ] = await Promise.all([
    model('grass_medium_01'), model('grass_medium_02'),
    model('rock_moss_set_01'), model('rock_moss_set_02'),
    model('boulder_01'), model('namaqualand_boulder_02'), model('stone_01'),
    buildTerrainMaterial(tex, envMap),
    pbrMaterial(tex, 'brown_planks_09'),
    pbrMaterial(tex, 'rough_wood'),
    pbrMaterial(tex, 'rock_face'),
    tex('waternormals.jpg'),
  ]);
  // tighter tiling so pillars/monoliths read as stone, not wood grain
  for (const m of [stoneMat.map, stoneMat.normalMap, stoneMat.roughnessMap]) m.repeat.set(2, 2);

  // --- trees (generated, instanced) ---
  const treeSources = [
    ...buildTreeSet(group, world.spots.trees, DECIDUOUS, (t) => 7.5 + t.v * 4.5, high, 0.55),
    ...buildTreeSet(group, world.spots.pines, CONIFERS, (t) => 9 + t.v * 5, high, 0.7),
  ];

  // --- grass clumps ---
  const clumps = [...extractMeshes(grass1), ...extractMeshes(grass2)]
    .filter((c) => c.geo.attributes.position.count > 200)
    .sort((a, b) => a.geo.attributes.position.count - b.geo.attributes.position.count)
    .slice(0, 6);
  for (const c of clumps) {
    c.mat.side = THREE.DoubleSide;
    c.mat.color = new THREE.Color(0.85, 1.05, 0.8); // match the graded meadow green
    if (c.mat.alphaTest > 0.35) c.mat.alphaTest = 0.25;
  }
  const grassRing = new GrassRing(group, world.spots.grass, clumps, high);

  // --- rocks: mossy sets first so forest/river spots pick from them ---
  const mossVariants = [...extractMeshes(moss1), ...extractMeshes(moss2)];
  const rockVariants = [
    ...mossVariants, ...extractMeshes(stone), ...extractMeshes(boulder), ...extractMeshes(namaq),
  ];
  rockVariants.mossyCount = mossVariants.length;
  buildRocks(group, world.spots.rocks, rockVariants, high);

  // --- material swaps for tagged structures (bridge, ruins, waystone…) ---
  const tagged = [];
  const realMats = { planks: planksMat, wood: woodMat, stone: stoneMat };
  scene.traverse((o) => {
    if (o.isMesh && o.userData.mat && realMats[o.userData.mat]) {
      tagged.push({ mesh: o, tag: o.userData.mat, poly: o.material });
    }
  });

  // env reflections + anisotropy for every loaded PBR material
  group.traverse((o) => {
    if (o.isMesh && o.material && 'envMapIntensity' in o.material) {
      o.material.envMap = envMap;
      o.material.envMapIntensity = 0.35;
    }
  });
  for (const m of Object.values(realMats)) {
    m.envMap = envMap;
    m.envMapIntensity = 0.3;
  }

  const terrainMesh = scene.getObjectByName('terrain');
  const polyTerrainMat = terrainMesh.material;

  world.realistic = {
    active: false,
    setStyle(s) {
      const real = s === 'real';
      this.active = real;
      group.visible = real;
      for (const m of world.polyVeg) m.visible = !real;
      terrainMesh.material = real ? terrainMat : polyTerrainMat;
      for (const { mesh, tag, poly } of tagged) mesh.material = real ? realMats[tag] : poly;
      water.setRealistic(real, waterTex);
    },
    update(dt, t, sky, playerPos) {
      if (!this.active) return;
      for (const tr of treeSources) tr.update(t);
      grassRing.update(playerPos);
    },
  };
  return world.realistic;
}
