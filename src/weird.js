// The strange layer of Elderglen: a sky leviathan, floating islands with a
// waterfall that falls from nowhere, a freestanding door full of stars, a
// sleeping colossus in the hills, wisps that patrol the trails, and an
// upside-down tree above the grove. All calm. All slightly wrong.

import * as THREE from 'three';
import { heightAt, WATER_Y, GROVE, LAKE_CENTER, DOOR, COLOSSUS, TRAILS } from './terrain.js';
import { POIS, makeBeacon, addCollider, glowSprite } from './world.js';
import { hash2, clamp } from './noise.js';

// --- Sky leviathan ------------------------------------------------------------
function buildLeviathan(scene) {
  const g = new THREE.Group();
  const hide = new THREE.MeshLambertMaterial({ color: 0x5a6b83 });
  const belly = new THREE.MeshLambertMaterial({ color: 0xb8c4cc, emissive: 0x334455, emissiveIntensity: 0.3 });

  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), hide);
  body.scale.set(17, 5.5, 6);
  const under = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), belly);
  under.scale.set(14.5, 4.2, 5);
  under.position.y = -1.6;
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(4.4, 1), hide);
  head.position.set(15, -0.4, 0);
  head.scale.set(1.4, 0.85, 1);

  const tail = new THREE.Group();
  const tailRoot = new THREE.Mesh(new THREE.ConeGeometry(2.6, 12, 6), hide);
  tailRoot.rotation.z = Math.PI / 2;
  tailRoot.position.x = -20;
  const flukeGeo = new THREE.ConeGeometry(1.6, 7, 4);
  const flukeL = new THREE.Mesh(flukeGeo, hide);
  flukeL.position.set(-25.5, 0, 3);
  flukeL.rotation.x = Math.PI / 2;
  const flukeR = flukeL.clone();
  flukeR.position.z = -3;
  flukeR.rotation.x = -Math.PI / 2;
  tail.add(tailRoot, flukeL, flukeR);

  const finGeo = new THREE.ConeGeometry(1.5, 9, 4);
  const finL = new THREE.Mesh(finGeo, hide);
  finL.position.set(4, -2, 5.5);
  finL.rotation.set(Math.PI / 2, 0, 0.5);
  const finR = finL.clone();
  finR.position.z = -5.5;
  finR.rotation.set(-Math.PI / 2, 0, 0.5);

  // running lights along the flank, for the night
  const lightMat = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0 });
  const lights = [];
  for (let i = 0; i < 6; i++) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.55, 6, 5), lightMat);
    dot.position.set(11 - i * 5, -1.2, 5.2);
    const dot2 = dot.clone();
    dot2.position.z = -5.2;
    lights.push(dot, dot2);
    g.add(dot, dot2);
  }

  g.add(body, under, head, tail, finL, finR);
  scene.add(g);

  const R = 330, CX = 0, CZ = -60, ALT = 155;
  let a = 1.2;
  return {
    update(dt, t, sky) {
      a += dt * 0.011; // one slow lap of the whole glen every ~9.5 minutes
      const x = CX + Math.cos(a) * R, z = CZ + Math.sin(a) * R;
      const y = ALT + Math.sin(t * 0.13) * 9;
      const nx = CX + Math.cos(a + 0.02) * R, nz = CZ + Math.sin(a + 0.02) * R;
      g.position.set(x, y, z);
      g.lookAt(nx, y + Math.cos(t * 0.13) * 1.2, nz);
      g.rotateY(-Math.PI / 2);              // model faces +x
      g.rotation.z += Math.sin(t * 0.2) * 0.04;
      tail.rotation.y = Math.sin(t * 0.9) * 0.22;
      lightMat.opacity = sky.night ? 0.85 : 0;
    },
  };
}

// --- Floating islands -----------------------------------------------------------
function buildIslands(scene, world) {
  const islands = [];
  const rock = new THREE.MeshLambertMaterial({ color: 0x7d7568 });
  const grassMat = new THREE.MeshLambertMaterial({ color: 0x79ab58 });

  const spots = [
    { x: 300, z: -18, alt: 55, s: 1.6, fall: true },   // over the lake, pouring
    { x: 245, z: 55, alt: 78, s: 1.0 },
    { x: -95, z: -355, alt: 150, s: 1.3 },             // beside the peak
    { x: 55, z: -55, alt: 60, s: 0.8 },                // above the river
  ];
  for (const [i, sp] of spots.entries()) {
    const isle = new THREE.Group();
    const top = new THREE.Mesh(new THREE.CylinderGeometry(7, 5.6, 2.2, 9), grassMat);
    const keel = new THREE.Mesh(new THREE.ConeGeometry(5.8, 9, 9), rock);
    keel.rotation.x = Math.PI;
    keel.position.y = -5.4;
    const tree = new THREE.Mesh(new THREE.IcosahedronGeometry(2.6, 0),
      new THREE.MeshLambertMaterial({ color: 0x6f9c4a }));
    tree.position.y = 3.6;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.45, 2.6, 5),
      new THREE.MeshLambertMaterial({ color: 0x6b4a33 }));
    trunk.position.y = 1.8;
    isle.add(top, keel, trunk, tree);
    isle.scale.setScalar(sp.s);
    isle.position.set(sp.x, sp.alt, sp.z);
    scene.add(isle);
    islands.push({ isle, sp, phase: hash2(i, 400) * 6.28 });
  }

  // the sky-waterfall: a pale ribbon from the lake island down to the water
  const lakeIsle = spots[0];
  const fallMat = new THREE.MeshBasicMaterial({
    color: 0xd4ecf4, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide,
  });
  const fallLen = lakeIsle.alt - 9 - WATER_Y;
  const fall = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.7, fallLen, 8, 1, true), fallMat);
  fall.position.set(lakeIsle.x, WATER_Y + fallLen / 2, lakeIsle.z);
  scene.add(fall);

  // splash mist ring where it lands
  const n = 26;
  const mp = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = hash2(i, 401) * 6.28, r = 2 + hash2(i, 402) * 4;
    mp[i * 3] = lakeIsle.x + Math.cos(a) * r;
    mp[i * 3 + 1] = WATER_Y + hash2(i, 403) * 2.5;
    mp[i * 3 + 2] = lakeIsle.z + Math.sin(a) * r;
  }
  const mistGeo = new THREE.BufferGeometry();
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mp, 3));
  const mist = new THREE.Points(mistGeo, new THREE.PointsMaterial({
    color: 0xeaf6fa, size: 3, transparent: true, opacity: 0.32, depthWrite: false, map: glowSprite(),
  }));
  scene.add(mist);

  return {
    update(dt, t) {
      for (const it of islands) {
        it.isle.position.y = it.sp.alt + Math.sin(t * 0.22 + it.phase) * 1.8;
        it.isle.rotation.y += dt * 0.02;
      }
      fall.position.y = WATER_Y + fallLen / 2 + Math.sin(t * 0.22 + islands[0].phase) * 0.9;
      fall.scale.y = 1 + Math.sin(t * 0.22 + islands[0].phase) * 0.012;
      fallMat.opacity = 0.38 + Math.sin(t * 5.1) * 0.05;
      mist.rotation.y = t * 0.05;
    },
  };
}

// --- The Hollow Door --------------------------------------------------------------
const DOOR_FRAG = /* glsl */`
  uniform float uTime;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    vec2 uv = vUv;
    // a slow foreign dusk: deep violet above, ember line below
    vec3 col = mix(vec3(0.16, 0.05, 0.22), vec3(0.02, 0.01, 0.08), uv.y);
    col += vec3(0.55, 0.25, 0.12) * pow(1.0 - uv.y, 6.0) * (0.7 + 0.3 * sin(uTime * 0.4));
    // drifting stars
    vec2 sp = uv * vec2(9.0, 16.0) + vec2(uTime * 0.016, 0.0);
    vec2 cell = floor(sp);
    vec2 f = fract(sp) - 0.5;
    float h = hash(cell);
    float star = smoothstep(0.09, 0.0, length(f + (vec2(h, hash(cell + 5.0)) - 0.5) * 0.7));
    col += vec3(0.9, 0.85, 1.0) * star * step(0.55, h) * (0.5 + 0.5 * sin(uTime * 2.0 + h * 40.0));
    gl_FragColor = vec4(col, 1.0);
  }
`;

function buildDoor(scene, world) {
  const p = POIS.find(q => q.id === 'hollow-door');
  const y = heightAt(DOOR.x, DOOR.z);
  p.pos.y = y;
  const frame = new THREE.MeshLambertMaterial({ color: 0x4a4640 });
  const g = new THREE.Group();
  const jambL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 5.4, 0.7), frame);
  const jambR = jambL.clone();
  jambL.position.set(-1.45, 2.7, 0);
  jambR.position.set(1.45, 2.7, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.6, 0.75), frame);
  head.position.y = 5.6;
  const sill = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.35, 1), frame);
  sill.position.y = 0.1;
  const night = new THREE.Mesh(
    new THREE.PlaneGeometry(2.35, 5.05),
    new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: DOOR_FRAG,
      uniforms: { uTime: { value: 0 } },
      side: THREE.DoubleSide, fog: false,
    })
  );
  night.position.y = 2.85;
  g.add(jambL, jambR, head, sill, night);
  g.position.set(DOOR.x, y, DOOR.z);
  g.rotation.y = 0.6;
  g.traverse(o => (o.castShadow = true));
  night.castShadow = false;
  scene.add(g);
  addCollider(DOOR.x - 1.3, DOOR.z, 0.5);
  addCollider(DOOR.x + 1.3, DOOR.z, 0.5);
  p.beacon = makeBeacon(scene, world, p.pos, 0xd8a8ff, 10);
  return { update(dt, t) { night.material.uniforms.uTime.value = t; } };
}

// --- The Sleeping Colossus ----------------------------------------------------------
function buildColossus(scene, world) {
  const p = POIS.find(q => q.id === 'colossus');
  p.pos.y = heightAt(p.pos.x, p.pos.z);
  const moss = new THREE.MeshLambertMaterial({ color: 0x5f8a4a });
  const mossDark = new THREE.MeshLambertMaterial({ color: 0x4d7440 });
  const g = new THREE.Group();
  const base = heightAt(COLOSSUS.x, COLOSSUS.z);

  // torso: a long mossy back breaking the ground like a whale surfacing
  const torso = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 9), moss);
  torso.scale.set(13, 7, 22);
  torso.position.set(COLOSSUS.x, base - 2.2, COLOSSUS.z);

  // head, half-turned into the hill
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(6, 1), mossDark);
  head.scale.set(1, 0.8, 1.1);
  head.position.set(COLOSSUS.x - 16, base - 1.2, COLOSSUS.z + 9);
  head.rotation.set(0.3, 0.7, 0.15);
  // a closed eye — a pale seam on the head
  const eye = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.28, 0.5),
    new THREE.MeshLambertMaterial({ color: 0xcfc8b0 }));
  eye.position.set(COLOSSUS.x - 20.5, base + 1.4, COLOSSUS.z + 11.5);
  eye.rotation.y = 0.7;

  // forearm rising from the grass, hand open to the sky
  const forearm = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.7, 14, 8), moss);
  forearm.position.set(COLOSSUS.x + 6, base + 4.5, COLOSSUS.z + 16);
  forearm.rotation.set(0.35, 0, -0.2);
  const palm = new THREE.Mesh(new THREE.SphereGeometry(3, 8, 6), mossDark);
  palm.scale.set(1.2, 0.55, 1.2);
  palm.position.set(COLOSSUS.x + 8.5, base + 11.4, COLOSSUS.z + 18.4);
  for (let i = 0; i < 4; i++) {
    const finger = new THREE.Mesh(new THREE.ConeGeometry(0.7, 3.8, 5), mossDark);
    const a = -0.9 + i * 0.6;
    finger.position.set(palm.position.x + Math.cos(a) * 3.1, palm.position.y + 1.4, palm.position.z + Math.sin(a) * 3.1);
    finger.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
    g.add(finger);
  }
  // the small warm light it holds
  const ember = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6),
    new THREE.MeshLambertMaterial({ color: 0xffd890, emissive: 0xff9840, emissiveIntensity: 1.6 }));
  ember.position.set(palm.position.x, palm.position.y + 1.6, palm.position.z);
  const emberLight = new THREE.PointLight(0xffa050, 22, 40, 1.8);
  emberLight.position.copy(ember.position);

  // trees grow on its back
  for (let i = 0; i < 4; i++) {
    const tr = new THREE.Mesh(new THREE.IcosahedronGeometry(1.7 + hash2(i, 500) * 1.3, 0),
      new THREE.MeshLambertMaterial({ color: 0x55803f }));
    tr.position.set(COLOSSUS.x - 6 + i * 5, base + 3.6 + hash2(i, 501) * 1.4, COLOSSUS.z - 6 + hash2(i, 502) * 10);
    g.add(tr);
  }

  g.add(torso, head, eye, forearm, palm, ember, emberLight);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  scene.add(g);

  addCollider(COLOSSUS.x, COLOSSUS.z, 13);
  addCollider(head.position.x, head.position.z, 6.5);
  addCollider(forearm.position.x, forearm.position.z, 3);
  p.beacon = makeBeacon(scene, world, p.pos, 0xa8ffcf, 11);

  return {
    update(dt, t) {
      // it breathes. slowly.
      const breath = 1 + Math.sin(t * 0.14) * 0.02;
      torso.scale.set(13, 7 * breath, 22);
      ember.material.emissiveIntensity = 1.3 + Math.sin(t * 0.8) * 0.35;
      emberLight.intensity = 18 + Math.sin(t * 0.8) * 5;
    },
  };
}

// --- Trail wisps ---------------------------------------------------------------------
function buildWisps(scene) {
  const paths = TRAILS.map(path => {
    const pts = path.map(([x, z]) => new THREE.Vector2(x, z));
    const lens = [0];
    for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + pts[i].distanceTo(pts[i - 1]));
    return { pts, lens, total: lens[lens.length - 1] };
  });
  const sample = (path, d) => {
    d = ((d % path.total) + path.total) % path.total;
    let i = 1;
    while (i < path.lens.length - 1 && path.lens[i] < d) i++;
    const t = (d - path.lens[i - 1]) / (path.lens[i] - path.lens[i - 1]);
    return {
      x: path.pts[i - 1].x + (path.pts[i].x - path.pts[i - 1].x) * t,
      z: path.pts[i - 1].y + (path.pts[i].y - path.pts[i - 1].y) * t,
    };
  };

  const n = 8;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const mat = new THREE.PointsMaterial({
    color: 0xaee8ff, size: 1.5, transparent: true, opacity: 0.3,
    blending: THREE.AdditiveBlending, depthWrite: false, map: glowSprite(), sizeAttenuation: true,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);

  const wisps = [];
  for (let i = 0; i < n; i++) {
    wisps.push({
      path: paths[i % paths.length],
      d: hash2(i, 600) * 500,
      speed: 2.2 + hash2(i, 601) * 2.4,
      ph: hash2(i, 602) * 6.28,
    });
  }
  return {
    update(dt, t, sky) {
      mat.opacity = sky.night ? 0.85 : 0.22;
      const arr = geo.attributes.position.array;
      for (let i = 0; i < n; i++) {
        const w = wisps[i];
        w.d += w.speed * dt;
        const s = sample(w.path, w.d);
        const wx = s.x + Math.sin(t * 0.8 + w.ph) * 1.6;
        const wz = s.z + Math.cos(t * 0.66 + w.ph) * 1.6;
        arr[i * 3] = wx;
        arr[i * 3 + 1] = Math.max(heightAt(wx, wz), WATER_Y) + 1.6 + Math.sin(t * 1.3 + w.ph) * 0.5;
        arr[i * 3 + 2] = wz;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

// --- The upside-down tree above the grove ----------------------------------------------
function buildInvertedTree(scene) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 9, 6),
    new THREE.MeshLambertMaterial({ color: 0xcfc8b8 }));
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(4.2, 1),
    new THREE.MeshLambertMaterial({
      color: 0x9fe0d8, emissive: 0x3fb8a8, emissiveIntensity: 0.5, transparent: true, opacity: 0.95,
    }));
  crown.position.y = -7;       // canopy hangs below, roots to the sky
  const roots = new THREE.Mesh(new THREE.ConeGeometry(1.6, 3.2, 6),
    new THREE.MeshLambertMaterial({ color: 0xb0a890 }));
  roots.position.y = 5.6;
  g.add(trunk, crown, roots);
  const baseY = heightAt(GROVE.x, GROVE.z) + 30;
  g.position.set(GROVE.x + 8, baseY, GROVE.z - 6);
  scene.add(g);
  return {
    update(dt, t) {
      g.position.y = baseY + Math.sin(t * 0.3) * 1.4;
      g.rotation.y = t * 0.06;
    },
  };
}

export function buildWeird(scene, world) {
  const parts = [
    buildLeviathan(scene),
    buildIslands(scene, world),
    buildDoor(scene, world),
    buildColossus(scene, world),
    buildWisps(scene),
    buildInvertedTree(scene),
  ];
  return {
    update(dt, t, sky, playerPos) {
      for (const p of parts) p.update(dt, t, sky, playerPos);
    },
  };
}
