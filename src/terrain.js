// World shape: one analytic height function drives the terrain mesh, creature
// movement, vegetation scatter, and the player's ground clamp — so nothing
// can ever disagree about where the ground is.

import * as THREE from 'three';
import { fbm, ridged, snoise, smoothstep, lerp, clamp } from './noise.js';

export const WORLD_SIZE = 1000;          // world spans [-500, 500] on x and z
export const WORLD_RADIUS = 468;         // soft boundary for the player
export const WATER_Y = 0;                // global water level
const SEGMENTS = 300;

// --- Landmark anchors -------------------------------------------------------
export const SPAWN = new THREE.Vector3(0, 0, 210);
export const LAKE_CENTER = { x: 285, z: -30, r: 105 };
export const PEAK = { x: -60, z: -430 };
export const OVERLOOK = { x: -48, z: -318 };
export const FOREST = { x: -215, z: -95, r: 195 };
export const GROVE = { x: -330, z: -235 };
export const RUINS = { x: 205, z: 255 };
export const BRIDGE_X = -30;
export const DOOR = { x: 90, z: 85 };
export const COLOSSUS = { x: -150, z: 148 };

// River: flows west -> east along a gentle sine, emptying into the lake.
export function riverZ(x) {
  return -40 + 70 * Math.sin(x * 0.0052) + 18 * Math.sin(x * 0.013 + 2.1);
}

export function bridgeZ() { return riverZ(BRIDGE_X); }

// --- Trails ------------------------------------------------------------------
// Waypoint polylines connecting the landmarks. Used to tint + flatten terrain
// and to keep vegetation off the paths.
const bz = riverZ(BRIDGE_X);
export const TRAILS = [
  // spawn -> bridge -> forest heart -> grove
  [[0, 210], [-18, 150], [-40, 90], [-32, bz + 26], [BRIDGE_X, bz], [-34, bz - 26], [-80, -60], [-150, -90], [-215, -95], [-275, -160], [GROVE.x, GROVE.z]],
  // bridge -> mountain overlook
  [[BRIDGE_X, bz - 26], [-45, -140], [-20, -200], [-60, -260], [OVERLOOK.x, OVERLOOK.z]],
  // spawn -> lake shrine
  [[0, 210], [60, 170], [130, 120], [180, 80], [210, 54]],
  // spawn -> ruins
  [[0, 210], [70, 235], [140, 250], [RUINS.x, RUINS.z]],
  // shrine trail -> the Hollow Door
  [[130, 120], [105, 100], [DOOR.x + 3, DOOR.z + 4]],
  // meadow trail -> the Sleeping Colossus
  [[-18, 150], [-70, 152], [COLOSSUS.x + 12, COLOSSUS.z]],
];

// Distance from point to a segment (2D, on the ground plane).
function segDist(px, pz, ax, az, bx, bz2) {
  const abx = bx - ax, abz = bz2 - az;
  const t = clamp(((px - ax) * abx + (pz - az) * abz) / (abx * abx + abz * abz), 0, 1);
  const dx = px - (ax + abx * t), dz = pz - (az + abz * t);
  return Math.sqrt(dx * dx + dz * dz);
}

export function trailDist(x, z) {
  let d = Infinity;
  for (const path of TRAILS) {
    for (let i = 0; i < path.length - 1; i++) {
      d = Math.min(d, segDist(x, z, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1]));
    }
  }
  return d;
}

// --- Height function ---------------------------------------------------------
export function heightAt(x, z) {
  // Rolling base hills
  let h = 5 + fbm(x * 0.004, z * 0.004, 4) * 9 + fbm(x * 0.018, z * 0.018, 2) * 1.4;

  // Mountain ring around the map edge — a natural wall
  const d = Math.sqrt(x * x + z * z);
  const ring = smoothstep(360, 500, d);
  h += ring * (26 + ridged(x * 0.006 + 40, z * 0.006 + 40, 4) * 55);

  // The great northern peak (overlook destination)
  const dpx = x - PEAK.x, dpz = z - PEAK.z;
  const dp = Math.sqrt(dpx * dpx + dpz * dpz);
  const peakT = Math.max(0, 1 - dp / 300);
  h += Math.pow(peakT, 1.7) * 105 * (0.72 + 0.28 * ridged(x * 0.01, z * 0.01, 3));

  // Ruins hill — a gentle rise so the ruin is visible from spawn
  const drx = x - RUINS.x, drz = z - RUINS.z;
  const dr = Math.sqrt(drx * drx + drz * drz);
  h += Math.max(0, 1 - dr / 130) ** 1.6 * 16;

  // A lonely rise for the Hollow Door
  const ddx = x - DOOR.x, ddz = z - DOOR.z;
  const dd = Math.sqrt(ddx * ddx + ddz * ddz);
  h += Math.max(0, 1 - dd / 55) ** 1.7 * 11;

  // Meadow around spawn: soften to friendly rolling grass
  const dsx = x - SPAWN.x, dsz = z - SPAWN.z;
  const ds = Math.sqrt(dsx * dsx + dsz * dsz);
  const meadow = smoothstep(170, 50, ds);
  h = lerp(h, 5.5 + fbm(x * 0.01, z * 0.01, 2) * 2.2, meadow * 0.85);

  // River channel: carve below water level along the curve
  const rd = Math.abs(z - riverZ(x)) * (1 + 0.15 * snoise(x * 0.01, 7.3));
  const riverCut = smoothstep(26, 6, rd);
  h = lerp(h, -4.5, riverCut);

  // Lake basin
  const dlx = x - LAKE_CENTER.x, dlz = z - LAKE_CENTER.z;
  const dl = Math.sqrt(dlx * dlx + dlz * dlz);
  const lakeCut = smoothstep(LAKE_CENTER.r + 34, LAKE_CENTER.r - 42, dl);
  h = lerp(h, -7, lakeCut);

  // Trails: gently flatten and smooth the walking line. Fade the effect out
  // with altitude so mountain trails follow the slope instead of trenching it.
  const td = trailDist(x, z);
  if (td < 14) {
    const flat = smoothstep(14, 3, td) * smoothstep(30, 16, h);
    const smoothH = 5 + fbm(x * 0.004, z * 0.004, 2) * 8;
    // Never let trails cut into river/lake carving
    if (riverCut < 0.35 && lakeCut < 0.35) h = lerp(h, Math.max(smoothH, WATER_Y + 1.2), flat * 0.55);
  }

  // Dry ramps at both bridge ends: the river carve is wider than the bridge,
  // so without these the approach banks sit underwater and block the crossing.
  const bzc = riverZ(BRIDGE_X);
  for (const endZ of [bzc - 17, bzc + 17]) {
    const de = Math.hypot(x - BRIDGE_X, z - endZ);
    if (de < 16) h = Math.max(h, 2.3 * smoothstep(16, 3, de));
  }

  return h;
}

export function slopeAt(x, z) {
  const e = 1.2;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  return Math.sqrt(dx * dx + dz * dz) / (2 * e);
}

// --- Biome-aware vertex colors ------------------------------------------------
const C = {
  grass: new THREE.Color('#6fa856'),
  meadow: new THREE.Color('#8cbc62'),
  forest: new THREE.Color('#4c7f45'),
  dirt: new THREE.Color('#a08055'),
  sand: new THREE.Color('#cbb98a'),
  rock: new THREE.Color('#8d8577'),
  snow: new THREE.Color('#eef2f4'),
  riverbed: new THREE.Color('#9b8f6f'),
};

export function colorAt(x, z, h, slope, out) {
  out.copy(C.grass);

  // meadow tint near spawn
  const ds = Math.hypot(x - SPAWN.x, z - SPAWN.z);
  out.lerp(C.meadow, smoothstep(190, 60, ds) * 0.8);

  // forest floor
  const df = Math.hypot(x - FOREST.x, z - FOREST.z);
  out.lerp(C.forest, smoothstep(FOREST.r + 40, FOREST.r - 60, df) * 0.85);

  // subtle patchiness
  const n = snoise(x * 0.02, z * 0.02) * 0.5 + snoise(x * 0.07, z * 0.07) * 0.25;
  out.offsetHSL(0, n * 0.045, n * 0.035);

  // shorelines and riverbeds
  out.lerp(C.sand, smoothstep(2.6, 0.9, h));
  out.lerp(C.riverbed, smoothstep(0.4, -2, h));

  // rock on steep slopes and high ground
  out.lerp(C.rock, smoothstep(0.55, 1.0, slope) * 0.9);
  out.lerp(C.rock, smoothstep(38, 60, h) * 0.75);
  out.lerp(C.snow, smoothstep(62, 84, h));

  // trails: worn dirt
  const td = trailDist(x, z);
  if (td < 7 && h > WATER_Y + 0.6) {
    out.lerp(C.dirt, smoothstep(4.6, 1.4, td) * 0.8);
  }
  return out;
}

export function buildTerrain() {
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, SEGMENTS, SEGMENTS);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = heightAt(x, z);
    pos.setY(i, h);
  }
  geo.computeVertexNormals();

  const nrm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const slope = Math.tan(Math.acos(clamp(nrm.getY(i), 0, 1)));
    colorAt(x, z, pos.getY(i), slope, tmp);
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}
