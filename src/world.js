// Populates the terrain: instanced trees / rocks / grass / flowers / reeds,
// the seven points of interest with their structures and glow beacons, the
// bridge, a waterfall, fireflies and pollen, and simple radial colliders.

import * as THREE from 'three';
import {
  heightAt, slopeAt, trailDist, riverZ, WATER_Y, WORLD_RADIUS,
  SPAWN, LAKE_CENTER, FOREST, GROVE, RUINS, OVERLOOK, BRIDGE_X, bridgeZ,
  DOOR, COLOSSUS,
} from './terrain.js';
import { hash2, smoothstep, clamp } from './noise.js';

// --- Collisions ---------------------------------------------------------------
// Uniform grid of {x, z, r} circles for trunks, rocks, pillars.
const CELL = 25;
const grid = new Map();
export function addCollider(x, z, r) {
  const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  if (!grid.has(key)) grid.set(key, []);
  grid.get(key).push({ x, z, r });
}
export function collidersNear(x, z) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  const out = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const c = grid.get(`${cx + i},${cz + j}`);
    if (c) out.push(...c);
  }
  return out;
}

// --- Bridge -------------------------------------------------------------------
export const BRIDGE = { x: BRIDGE_X, z: bridgeZ(), halfLen: 17, halfWidth: 2.3 };
export function bridgeDeckY(z) {
  const t = clamp((z - BRIDGE.z) / BRIDGE.halfLen, -1, 1);
  return 2.1 + 1.3 * Math.cos(t * Math.PI / 2);
}
export function onBridge(x, z) {
  return Math.abs(x - BRIDGE.x) < BRIDGE.halfWidth && Math.abs(z - BRIDGE.z) < BRIDGE.halfLen;
}

// --- Points of interest ---------------------------------------------------------
export const POIS = [
  {
    id: 'meadow-stone', title: 'The Waystone', pos: new THREE.Vector3(14, 0, 168),
    text: 'A single mossy monolith, older than any road. Someone carved a spiral here long ago, and the grass has never grown against it.',
  },
  {
    id: 'old-bridge', title: 'The Old Bridge', pos: new THREE.Vector3(BRIDGE.x, 0, BRIDGE.z),
    text: 'Timber gone silver with age, arched over the river’s slow argument with the stones. Whoever built it trusted the water to stay.',
  },
  {
    id: 'forest-heart', title: 'Heart of the Forest', pos: new THREE.Vector3(FOREST.x, 0, FOREST.z),
    text: 'One tree the others lean away from, crowned in pale light. The birds go quiet here, out of respect or fear — it is hard to say.',
  },
  {
    id: 'mystic-grove', title: 'The Glimmer Grove', pos: new THREE.Vector3(GROVE.x, 0, GROVE.z),
    text: 'Mushrooms tall as fenceposts, glowing the colour of shallow sea. At night the fireflies gather as if summoned to council.',
  },
  {
    id: 'lake-shrine', title: 'Lakeside Shrine', pos: new THREE.Vector3(210, 0, 50),
    text: 'A stone gate facing the water, and a lantern someone still lights. Across the lake, a thin waterfall writes itself down the cliff.',
  },
  {
    id: 'overlook', title: 'The Overlook', pos: new THREE.Vector3(OVERLOOK.x, 0, OVERLOOK.z),
    text: 'From the cairn you can see the whole glen: the river’s silver thread, the lake, the ruin on its hill. The wind up here has traveled far.',
  },
  {
    id: 'ruins', title: 'The Sunken Ring', pos: new THREE.Vector3(RUINS.x, 0, RUINS.z),
    text: 'Seven pillars, three still standing. Whatever was worshipped here asked for a view, not a roof. The moss keeps the old warmth in.',
  },
  {
    id: 'hollow-door', title: 'The Hollow Door', pos: new THREE.Vector3(DOOR.x, 0, DOOR.z),
    text: 'A doorway with no house, no wall, no road. Walk around it and it holds an evening that isn’t yours. Nothing has ever come through. Probably.',
  },
  {
    id: 'colossus', title: 'The Sleeping Colossus', pos: new THREE.Vector3(COLOSSUS.x - 22, 0, COLOSSUS.z + 6),
    text: 'The hill breathes. Slowly — four seasons to an exhale, the shepherds used to say. Its open hand still holds a small warm light, in case it wakes in the dark.',
  },
];

function poiGround(p) { p.pos.y = heightAt(p.pos.x, p.pos.z); }

// --- Placement helper -----------------------------------------------------------
function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function scatter(count, salt, test) {
  const rand = mulberry32(salt * 0x9E3779B9 + 1);
  const out = [];
  let tries = 0;
  while (out.length < count && tries < count * 30) {
    tries++;
    const x = (rand() - 0.5) * 2 * (WORLD_RADIUS + 20);
    const z = (rand() - 0.5) * 2 * (WORLD_RADIUS + 20);
    const h = heightAt(x, z);
    const r = { x, z, h, u: rand(), v: rand() };
    if (test(r)) out.push(r);
  }
  return out;
}

const nearPoi = (x, z, d) => POIS.some(p => Math.hypot(x - p.pos.x, z - p.pos.z) < d);

// --- Materials with wind sway ----------------------------------------------------
export const windUniform = { value: 0 };
function swayMaterial(opts, strength) {
  const mat = new THREE.MeshLambertMaterial(opts);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = windUniform;
    shader.vertexShader = 'uniform float uWind;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ipos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float swayPhase = uWind * 1.7 + ipos.x * 0.13 + ipos.z * 0.11;
        float sway = (sin(swayPhase) + 0.4 * sin(swayPhase * 2.7)) * ${strength.toFixed(3)} * max(position.y, 0.0);
        transformed.x += sway; transformed.z += sway * 0.55;
      #endif`
    );
  };
  return mat;
}

// --- Main build -------------------------------------------------------------------
export function buildWorld(scene, quality) {
  const high = quality !== 'low';
  const world = { update: null, beacons: [], polyVeg: [], spots: null, realistic: null };
  POIS.forEach(poiGround);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  const bake = (mesh, items, place) => {
    // instances span the whole map; the base geometry's bounding sphere would
    // cause the entire batch to be frustum-culled
    mesh.frustumCulled = false;
    items.forEach((it, idx) => {
      place(it, idx, dummy, color);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      if (mesh.instanceColor !== undefined || mesh.material.vertexColors === false) mesh.setColorAt(idx, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);
    return mesh;
  };

  // ---- Deciduous trees (forest + scattered) ----
  const treeSpots = scatter(high ? 1350 : 700, 11, (r) => {
    if (r.h < WATER_Y + 1.6 || r.h > 46) return false;
    if (slopeAt(r.x, r.z) > 0.85) return false;
    if (trailDist(r.x, r.z) < 7) return false;
    if (nearPoi(r.x, r.z, 14)) return false;
    if (Math.hypot(r.x - SPAWN.x, r.z - SPAWN.z) < 55) return false;
    const df = Math.hypot(r.x - FOREST.x, r.z - FOREST.z);
    const forestW = smoothstep(FOREST.r + 60, FOREST.r - 80, df);
    return r.u < 0.06 + forestW * 0.9; // dense in forest, sparse elsewhere
  });
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.42, 1, 5);
  trunkGeo.translate(0, 0.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x6b4a33 }), treeSpots.length);
  trunks.castShadow = high;
  bake(trunks, treeSpots, (t, i, d) => {
    const s = 3.6 + t.v * 3.4;
    d.position.set(t.x, t.h - 0.3, t.z);
    d.scale.set(1 + t.v, s, 1 + t.v);
    d.rotation.set(0, t.u * 6.28, 0);
    addCollider(t.x, t.z, 0.75);
  });

  const canopyGeo = new THREE.IcosahedronGeometry(1, 0);
  const canopies = new THREE.InstancedMesh(canopyGeo, swayMaterial({}, 0.02), treeSpots.length);
  canopies.castShadow = high;
  bake(canopies, treeSpots, (t, i, d, c) => {
    const s = 3.6 + t.v * 3.4;
    d.position.set(t.x, t.h + s * 0.92, t.z);
    d.scale.set(2.1 + t.v * 1.9, 2.4 + t.v * 2.2, 2.1 + t.u * 1.9);
    d.rotation.set(t.u, t.v * 6.28, t.u * 0.5);
    c.setHSL(0.26 + t.u * 0.09 - 0.03, 0.5, 0.28 + t.v * 0.12);
  });

  // ---- Pines (mountain slopes) ----
  const pineSpots = scatter(high ? 420 : 220, 31, (r) => {
    if (r.h < 16 || r.h > 58) return false;
    if (slopeAt(r.x, r.z) > 1.1) return false;
    if (trailDist(r.x, r.z) < 7 || nearPoi(r.x, r.z, 14)) return false;
    return r.u < 0.75;
  });
  const pineGeo = new THREE.ConeGeometry(1, 2.6, 6);
  pineGeo.translate(0, 1.3, 0);
  const pines = new THREE.InstancedMesh(pineGeo, swayMaterial({}, 0.012), pineSpots.length * 3);
  pines.castShadow = high;
  pines.frustumCulled = false;
  {
    let idx = 0;
    for (const t of pineSpots) {
      const s = 2.4 + t.v * 2.2;
      for (let tier = 0; tier < 3; tier++) {
        dummy.position.set(t.x, t.h + s * (0.5 + tier * 0.85), t.z);
        const w = (1 - tier * 0.26) * s * 0.85;
        dummy.scale.set(w, s * 1.1, w);
        dummy.rotation.set(0, t.u * 6.28 + tier, 0);
        dummy.updateMatrix();
        pines.setMatrixAt(idx, dummy.matrix);
        color.setHSL(0.36 + t.u * 0.05, 0.42, 0.2 + t.v * 0.08);
        pines.setColorAt(idx, color);
        idx++;
      }
      addCollider(t.x, t.z, 0.7);
    }
    pines.instanceMatrix.needsUpdate = true;
    pines.instanceColor.needsUpdate = true;
    scene.add(pines);
  }
  // pine trunks
  const pineTrunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x5a4030 }), pineSpots.length);
  bake(pineTrunks, pineSpots, (t, i, d) => {
    d.position.set(t.x, t.h - 0.3, t.z);
    d.scale.set(0.9, 2.2 + t.v * 1.6, 0.9);
    d.rotation.set(0, 0, 0);
  });

  // ---- Rocks ----
  const rockSpots = scatter(high ? 380 : 200, 51, (r) => {
    if (r.h < WATER_Y - 2) return false;
    if (trailDist(r.x, r.z) < 5 || nearPoi(r.x, r.z, 12)) return false;
    const nearRiver = Math.abs(r.z - riverZ(r.x)) < 30;
    return r.u < (nearRiver ? 0.5 : 0.14) + smoothstep(24, 44, r.h) * 0.5;
  });
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshLambertMaterial({}), rockSpots.length);
  rocks.castShadow = high;
  bake(rocks, rockSpots, (t, i, d, c) => {
    const s = 0.5 + t.v * t.v * 3.2;
    d.position.set(t.x, t.h + s * 0.15, t.z);
    d.scale.set(s * (0.8 + t.u * 0.6), s * (0.6 + t.v * 0.5), s);
    d.rotation.set(t.u * 3, t.v * 6.28, t.u);
    c.setHSL(0.08 + t.u * 0.04, 0.08 + t.v * 0.1, 0.38 + t.u * 0.18);
    if (s > 1.3) addCollider(t.x, t.z, s * 0.9);
  });

  // ---- Grass ----
  const grassSpots = scatter(high ? 58000 : 16000, 71, (r) => {
    if (r.h < WATER_Y + 0.8 || r.h > 34) return false;
    if (slopeAt(r.x, r.z) > 0.7) return false;
    const td = trailDist(r.x, r.z);
    if (td < 2.2) return false;
    // lusher in the meadow and along the walked paths
    const meadowW = smoothstep(210, 70, Math.hypot(r.x - SPAWN.x, r.z - SPAWN.z));
    const trailW = smoothstep(30, 6, td);
    return r.u < 0.34 + meadowW * 0.55 + trailW * 0.3;
  });
  const bladeGeo = new THREE.PlaneGeometry(0.3, 1, 1, 2);
  bladeGeo.translate(0, 0.5, 0);
  // taper the tuft: pull the top vertices inward so it reads as blades
  const bp = bladeGeo.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    if (bp.getY(i) > 0.9) bp.setX(i, bp.getX(i) * 0.15);
    else if (bp.getY(i) > 0.4) bp.setX(i, bp.getX(i) * 0.6);
  }
  const crossGeo = mergeCross(bladeGeo);
  const grass = new THREE.InstancedMesh(crossGeo, swayMaterial({
    side: THREE.DoubleSide, emissive: 0x2c451f, emissiveIntensity: 0.55,
  }, 0.16), grassSpots.length);
  bake(grass, grassSpots, (t, i, d, c) => {
    d.position.set(t.x, t.h - 0.05, t.z);
    d.scale.set(0.7 + t.u * 0.5, 0.26 + t.v * 0.46, 0.7 + t.u * 0.5);
    d.rotation.set(0, t.u * 6.28, 0);
    c.setHSL(0.24 + t.u * 0.08, 0.45 + t.v * 0.2, 0.3 + t.v * 0.14);
  });

  // ---- Flowers (meadow + grove accents) ----
  const flowerSpots = scatter(high ? 3200 : 1200, 91, (r) => {
    if (r.h < WATER_Y + 1 || slopeAt(r.x, r.z) > 0.5) return false;
    if (trailDist(r.x, r.z) < 2.5) return false;
    const ds = Math.hypot(r.x - SPAWN.x, r.z - SPAWN.z);
    const dg = Math.hypot(r.x - GROVE.x, r.z - GROVE.z);
    return r.u < smoothstep(200, 60, ds) * 0.9 + smoothstep(70, 20, dg) * 0.8 + 0.03;
  });
  const petalGeo = new THREE.ConeGeometry(0.16, 0.22, 5);
  petalGeo.translate(0, 0.62, 0);
  const flowers = new THREE.InstancedMesh(petalGeo, new THREE.MeshLambertMaterial({ emissiveIntensity: 0.25 }), flowerSpots.length);
  bake(flowers, flowerSpots, (t, i, d, c) => {
    d.position.set(t.x, t.h, t.z);
    d.scale.setScalar(0.7 + t.v * 0.8);
    d.rotation.set(0, t.u * 6.28, 0);
    const palette = [[0.0, 0.75, 0.62], [0.12, 0.9, 0.6], [0.75, 0.55, 0.68], [0.62, 0.6, 0.72]];
    const p = palette[(t.u * 4) | 0];
    c.setHSL(p[0], p[1], p[2]);
  });

  // ---- Reeds around the lake ----
  const reedSpots = scatter(high ? 420 : 180, 111, (r) => {
    if (r.h < WATER_Y - 0.6 || r.h > WATER_Y + 1.3) return false;
    const dl = Math.hypot(r.x - LAKE_CENTER.x, r.z - LAKE_CENTER.z);
    return dl < LAKE_CENTER.r + 55 && r.u < 0.85;
  });
  const reedGeo = new THREE.CylinderGeometry(0.03, 0.05, 1, 4);
  reedGeo.translate(0, 0.5, 0);
  const reeds = new THREE.InstancedMesh(reedGeo, swayMaterial({}, 0.09), reedSpots.length);
  bake(reeds, reedSpots, (t, i, d, c) => {
    d.position.set(t.x, t.h - 0.1, t.z);
    d.scale.set(1, 1.6 + t.v * 1.6, 1);
    d.rotation.set(t.u * 0.16, t.u * 6.28, 0);
    c.setHSL(0.22, 0.4, 0.3 + t.v * 0.1);
  });

  // ---- Structures at the POIs ----
  buildStructures(scene, world, high);
  buildBridgeMesh(scene, high);
  const waterfall = buildWaterfall(scene);
  const fireflies = buildFireflies(scene);
  const pollen = buildPollen(scene);

  // Everything the realistic layer (realism.js) replaces or reuses.
  world.polyVeg = [trunks, canopies, pines, pineTrunks, rocks, grass, flowers, reeds];
  world.spots = { trees: treeSpots, pines: pineSpots, rocks: rockSpots, grass: grassSpots };

  world.update = (dt, t, sky, playerPos) => {
    windUniform.value = t;
    waterfall.update(dt);
    fireflies.update(dt, t, sky);
    pollen.update(dt, t, sky, playerPos);
    for (const b of world.beacons) b.update(t, sky);
    if (world.realistic) world.realistic.update(dt, t, sky, playerPos);
  };
  return world;
}

function mergeCross(bladeGeo) {
  // two crossed blades in one geometry (manual merge, no addons dependency)
  const g2 = bladeGeo.clone().rotateY(Math.PI / 2);
  const geo = new THREE.BufferGeometry();
  const a = bladeGeo.attributes.position.array, b = g2.attributes.position.array;
  const na = bladeGeo.attributes.normal.array, nb = g2.attributes.normal.array;
  const pos = new Float32Array(a.length + b.length);
  pos.set(a); pos.set(b, a.length);
  const nrm = new Float32Array(na.length + nb.length);
  nrm.set(na); nrm.set(nb, na.length);
  const ia = bladeGeo.index.array, ib = g2.index.array;
  const idx = new Uint16Array(ia.length + ib.length);
  idx.set(ia);
  const vertCount = a.length / 3;
  for (let i = 0; i < ib.length; i++) idx[ia.length + i] = ib[i] + vertCount;
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return geo;
}

// Soft round sprite for Points materials (fireflies, pollen, mist).
let _glowTex = null;
export function glowSprite() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}

// --- POI structures ---------------------------------------------------------------
function stoneMat(l = 0.5) { return new THREE.MeshLambertMaterial({ color: new THREE.Color().setHSL(0.09, 0.06, l) }); }

export function makeBeacon(scene, world, pos, colorHex, height = 9) {
  // soft additive light pillar marking an undiscovered place
  const geo = new THREE.CylinderGeometry(0.32, 0.75, height, 12, 1, true);
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex, transparent: true, opacity: 0.2,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(pos.x, pos.y + height / 2, pos.z);
  scene.add(m);
  const beacon = {
    mesh: m, base: 0.2, discovered: false,
    update(t) {
      const target = beacon.discovered ? 0.05 : beacon.base;
      mat.opacity += (target * (0.8 + 0.2 * Math.sin(t * 1.8)) - mat.opacity) * 0.05;
      m.rotation.y = t * 0.25;
    },
  };
  world.beacons.push(beacon);
  return beacon;
}

function buildStructures(scene, world, high) {
  const byId = Object.fromEntries(POIS.map(p => [p.id, p]));

  // Waystone: leaning monolith
  {
    const p = byId['meadow-stone'];
    const stone = new THREE.Mesh(new THREE.BoxGeometry(1.6, 6.5, 1.1), stoneMat(0.42));
    stone.userData.mat = 'stone';
    stone.position.set(p.pos.x, p.pos.y + 2.9, p.pos.z);
    stone.rotation.set(0.06, 0.4, -0.09);
    stone.castShadow = high;
    scene.add(stone);
    addCollider(p.pos.x, p.pos.z, 1.6);
    p.beacon = makeBeacon(scene, world, p.pos, 0xffe9b0);
  }

  // Forest Heart: giant pale tree with glowing canopy
  {
    const p = byId['forest-heart'];
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.7, 14, 8), new THREE.MeshLambertMaterial({ color: 0xcfc8b8 }));
    trunk.position.set(p.pos.x, p.pos.y + 7, p.pos.z);
    trunk.castShadow = high;
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(7, 1), new THREE.MeshLambertMaterial({
      color: 0xbfe8c8, emissive: 0x69d2a0, emissiveIntensity: 0.55, transparent: true, opacity: 0.96,
    }));
    crown.position.set(p.pos.x, p.pos.y + 16, p.pos.z);
    const light = new THREE.PointLight(0x7fe8b0, 30, 55, 1.8);
    light.position.copy(crown.position);
    scene.add(trunk, crown, light);
    addCollider(p.pos.x, p.pos.z, 2.2);
    p.beacon = makeBeacon(scene, world, p.pos, 0x8fffc0, 12);
  }

  // Glimmer Grove: giant glowing mushrooms
  {
    const p = byId['mystic-grove'];
    const capMat = new THREE.MeshLambertMaterial({ color: 0x53c8d8, emissive: 0x2fb8c8, emissiveIntensity: 0.8 });
    const stemMat = new THREE.MeshLambertMaterial({ color: 0xe8e0cc });
    for (let i = 0; i < 9; i++) {
      const a = hash2(i, 7) * Math.PI * 2, r = 4 + hash2(i, 8) * 16;
      const x = p.pos.x + Math.cos(a) * r, z = p.pos.z + Math.sin(a) * r;
      const h = heightAt(x, z);
      const s = 0.8 + hash2(i, 9) * 2.4;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * s, 0.4 * s, 2.4 * s, 6), stemMat);
      stem.position.set(x, h + 1.2 * s, z);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(1.15 * s, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
      cap.position.set(x, h + 2.3 * s, z);
      cap.castShadow = high && s > 1.6;
      scene.add(stem, cap);
      if (s > 1.4) addCollider(x, z, 0.5 * s);
    }
    const light = new THREE.PointLight(0x40d8e8, 26, 48, 1.8);
    light.position.set(p.pos.x, p.pos.y + 5, p.pos.z);
    scene.add(light);
    p.beacon = makeBeacon(scene, world, p.pos, 0x60f0ff, 11);
  }

  // Lakeside Shrine: stone gate + lantern
  {
    const p = byId['lake-shrine'];
    const m = stoneMat(0.46);
    const g = new THREE.Group();
    const post1 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 6, 0.9), m);
    post1.userData.mat = 'stone';
    const post2 = post1.clone();
    post1.position.set(-2.2, 3, 0); post2.position.set(2.2, 3, 0);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.8, 1.2), m);
    lintel.userData.mat = 'stone';
    lintel.position.set(0, 6.1, 0);
    const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.5), new THREE.MeshLambertMaterial({
      color: 0xffd890, emissive: 0xffb050, emissiveIntensity: 1.4,
    }));
    lantern.position.set(0, 4.6, 0);
    g.add(post1, post2, lintel, lantern);
    g.position.set(p.pos.x, p.pos.y, p.pos.z);
    g.rotation.y = Math.atan2(LAKE_CENTER.x - p.pos.x, LAKE_CENTER.z - p.pos.z) + Math.PI / 2;
    g.children.forEach(c => (c.castShadow = high));
    const light = new THREE.PointLight(0xffb860, 20, 38, 1.8);
    light.position.set(p.pos.x, p.pos.y + 4.5, p.pos.z);
    scene.add(g, light);
    addCollider(p.pos.x - 2, p.pos.z, 1); addCollider(p.pos.x + 2, p.pos.z, 1);
    p.beacon = makeBeacon(scene, world, p.pos, 0xffcf80);
  }

  // Overlook: stacked cairn
  {
    const p = byId['overlook'];
    let y = p.pos.y;
    for (let i = 0; i < 5; i++) {
      const s = 1.5 - i * 0.24;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), stoneMat(0.5 + i * 0.03));
      rock.userData.mat = 'stone';
      rock.position.set(p.pos.x, y + s * 0.6, p.pos.z);
      rock.rotation.set(hash2(i, 3) * 3, hash2(i, 4) * 3, 0);
      rock.castShadow = high;
      scene.add(rock);
      y += s * 0.95;
    }
    addCollider(p.pos.x, p.pos.z, 1.6);
    p.beacon = makeBeacon(scene, world, p.pos, 0xd8e8ff, 10);
  }

  // Sunken Ring: circle of pillars, some fallen
  {
    const p = byId['ruins'];
    const m = stoneMat(0.44);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const x = p.pos.x + Math.cos(a) * 11, z = p.pos.z + Math.sin(a) * 11;
      const h = heightAt(x, z);
      const standing = i % 2 === 0 || i === 3;
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.05, standing ? 7.5 : 6, 7), m);
      pillar.userData.mat = 'stone';
      if (standing) {
        pillar.position.set(x, h + 3.4, z);
        pillar.rotation.z = (hash2(i, 5) - 0.5) * 0.08;
        addCollider(x, z, 1.3);
      } else {
        pillar.position.set(x + 2, h + 0.8, z + 1);
        pillar.rotation.set(Math.PI / 2 + (hash2(i, 6) - 0.5) * 0.4, 0, hash2(i, 7) * 3);
        addCollider(x + 2, z + 1, 1.3);
      }
      pillar.castShadow = high;
      scene.add(pillar);
    }
    // central altar with faint glow
    const altar = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.8, 1.1, 9), m);
    altar.userData.mat = 'stone';
    altar.position.set(p.pos.x, p.pos.y + 0.55, p.pos.z);
    scene.add(altar);
    const rune = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.12, 6, 24), new THREE.MeshLambertMaterial({
      color: 0xc0a8ff, emissive: 0x9a70ff, emissiveIntensity: 1.1,
    }));
    rune.rotation.x = Math.PI / 2;
    rune.position.set(p.pos.x, p.pos.y + 1.25, p.pos.z);
    const light = new THREE.PointLight(0xa080ff, 18, 40, 1.8);
    light.position.set(p.pos.x, p.pos.y + 3, p.pos.z);
    scene.add(rune, light);
    p.beacon = makeBeacon(scene, world, p.pos, 0xc0a0ff, 12);
  }

  // Old Bridge beacon
  byId['old-bridge'].beacon = makeBeacon(scene, world, new THREE.Vector3(BRIDGE.x, bridgeDeckY(BRIDGE.z), BRIDGE.z), 0xffe9b0, 7);
}

// --- Bridge mesh -----------------------------------------------------------------
function buildBridgeMesh(scene, high) {
  const g = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: 0x8a6a4a });
  const woodDark = new THREE.MeshLambertMaterial({ color: 0x6e523a });
  const planks = 17;
  for (let i = 0; i < planks; i++) {
    const z = BRIDGE.z - BRIDGE.halfLen + (i + 0.5) * (2 * BRIDGE.halfLen / planks);
    const plank = new THREE.Mesh(new THREE.BoxGeometry(BRIDGE.halfWidth * 2, 0.22, 1.96), wood);
    plank.userData.mat = 'planks';
    plank.position.set(BRIDGE.x, bridgeDeckY(z) - 0.11, z);
    const t = (z - BRIDGE.z) / BRIDGE.halfLen;
    plank.rotation.x = Math.sin(t * Math.PI / 2) * -0.12;
    plank.castShadow = high;
    g.add(plank);
    if (i % 4 === 0) {
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.2, 0.22), woodDark);
        post.userData.mat = 'wood';
        post.position.set(BRIDGE.x + side * (BRIDGE.halfWidth - 0.15), bridgeDeckY(z) + 0.5, z);
        g.add(post);
      }
    }
  }
  // rails: short segments that follow the arch
  for (const side of [-1, 1]) {
    const segs = 8;
    for (let s = 0; s < segs; s++) {
      const z0 = BRIDGE.z - BRIDGE.halfLen + (s / segs) * BRIDGE.halfLen * 2;
      const z1 = BRIDGE.z - BRIDGE.halfLen + ((s + 1) / segs) * BRIDGE.halfLen * 2;
      const y0 = bridgeDeckY(z0) + 0.9, y1 = bridgeDeckY(z1) + 0.9;
      const len = Math.hypot(z1 - z0, y1 - y0);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, len), woodDark);
      rail.userData.mat = 'wood';
      rail.position.set(BRIDGE.x + side * (BRIDGE.halfWidth - 0.15), (y0 + y1) / 2, (z0 + z1) / 2);
      rail.rotation.x = -Math.atan2(y1 - y0, z1 - z0);
      g.add(rail);
    }
  }
  // stone footings, tops flush with the deck ends so they never wall it off
  for (const side of [-1, 1]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(5.4, 2.4, 2.6), stoneMat(0.45));
    foot.userData.mat = 'stone';
    const z = BRIDGE.z + side * BRIDGE.halfLen;
    foot.position.set(BRIDGE.x, bridgeDeckY(z) - 1.35, z);
    g.add(foot);
  }
  scene.add(g);
}

// --- Waterfall on the lake's far cliff ---------------------------------------------
function buildWaterfall(scene) {
  const top = { x: 398, z: -30 };
  const topH = Math.max(heightAt(top.x, top.z), 7);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xcfe8f0, transparent: true, opacity: 0.55, depthWrite: false,
  });
  const fall = new THREE.Mesh(new THREE.PlaneGeometry(5, topH + 1, 1, 8), mat);
  fall.position.set(top.x - 4, (topH + WATER_Y) / 2, top.z);
  fall.rotation.y = -Math.PI / 2;
  fall.rotation.x = 0.12;
  scene.add(fall);

  // mist at the base
  const mistGeo = new THREE.BufferGeometry();
  const n = 40;
  const mp = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    mp[i * 3] = top.x - 6 + (hash2(i, 1) - 0.5) * 7;
    mp[i * 3 + 1] = WATER_Y + hash2(i, 2) * 3;
    mp[i * 3 + 2] = top.z + (hash2(i, 3) - 0.5) * 8;
  }
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mp, 3));
  const mist = new THREE.Points(mistGeo, new THREE.PointsMaterial({
    color: 0xe8f4f8, size: 2.6, transparent: true, opacity: 0.3, depthWrite: false, sizeAttenuation: true,
    map: glowSprite(),
  }));
  scene.add(mist);

  let t = 0;
  return {
    update(dt) {
      t += dt;
      mat.opacity = 0.48 + Math.sin(t * 6) * 0.06;
      mist.position.y = Math.sin(t * 1.3) * 0.4;
    },
  };
}

// --- Fireflies (night) --------------------------------------------------------------
function buildFireflies(scene) {
  const n = 140;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n * 2);
  const anchors = [GROVE, { x: SPAWN.x, z: SPAWN.z }, FOREST, RUINS];
  for (let i = 0; i < n; i++) {
    const a = anchors[i % anchors.length];
    const x = a.x + (hash2(i, 21) - 0.5) * 70;
    const z = a.z + (hash2(i, 22) - 0.5) * 70;
    pos[i * 3] = x;
    pos[i * 3 + 1] = heightAt(x, z) + 1 + hash2(i, 23) * 3;
    pos[i * 3 + 2] = z;
    seed[i * 2] = hash2(i, 24) * 6.28; seed[i * 2 + 1] = hash2(i, 25) * 6.28;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xc8ff70, size: 0.5, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    map: glowSprite(),
  });
  const pts = new THREE.Points(geo, mat);
  scene.add(pts);
  const base = pos.slice();
  return {
    update(dt, t, sky) {
      const target = sky.night ? 0.9 : 0;
      mat.opacity += (target - mat.opacity) * dt * 0.8;
      if (mat.opacity < 0.02) { pts.visible = false; return; }
      pts.visible = true;
      const p = geo.attributes.position.array;
      for (let i = 0; i < n; i++) {
        p[i * 3] = base[i * 3] + Math.sin(t * 0.7 + seed[i * 2]) * 2.2;
        p[i * 3 + 1] = base[i * 3 + 1] + Math.sin(t * 1.1 + seed[i * 2 + 1]) * 0.9;
        p[i * 3 + 2] = base[i * 3 + 2] + Math.cos(t * 0.5 + seed[i * 2]) * 2.2;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

// --- Pollen / drifting motes near the player (day) ----------------------------------
function buildPollen(scene) {
  const n = 90;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (hash2(i, 31) - 0.5) * 50;
    pos[i * 3 + 1] = hash2(i, 32) * 8;
    pos[i * 3 + 2] = (hash2(i, 33) - 0.5) * 50;
    seed[i] = hash2(i, 34) * 6.28;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xfff0c0, size: 0.045, transparent: true, opacity: 0.4,
    blending: THREE.AdditiveBlending, depthWrite: false,
    map: glowSprite(),
  });
  const pts = new THREE.Points(geo, mat);
  scene.add(pts);
  return {
    update(dt, t, sky, playerPos) {
      pts.position.set(playerPos.x, playerPos.y, playerPos.z);
      mat.opacity = sky.night ? 0.12 : 0.5;
      const p = geo.attributes.position.array;
      for (let i = 0; i < n; i++) {
        p[i * 3] += Math.sin(t * 0.5 + seed[i]) * dt * 0.7 + dt * 0.5;
        p[i * 3 + 1] += Math.cos(t * 0.4 + seed[i] * 2) * dt * 0.3;
        if (p[i * 3] > 25) p[i * 3] = -25;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}
