// Ambient life: soaring birds, grazing deer, meadow butterflies, lake fish.
// Everything is a cheap procedural mesh with simple idle / wander behaviour.

import * as THREE from 'three';
import { heightAt, WATER_Y, SPAWN, LAKE_CENTER, FOREST } from './terrain.js';
import { hash2, clamp, lerp } from './noise.js';

// --- Birds: slow circling flocks with flapping wings --------------------------------
class Bird {
  constructor(scene, i) {
    this.group = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color: i % 3 === 0 ? 0x3a3f4c : 0xe8e2d2, side: THREE.DoubleSide });
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.9, 4), mat);
    body.rotation.x = Math.PI / 2;
    const wingGeo = new THREE.PlaneGeometry(1.5, 0.5, 1, 1);
    wingGeo.translate(0.75, 0, 0);
    this.wingL = new THREE.Mesh(wingGeo, mat);
    this.wingR = new THREE.Mesh(wingGeo, mat);
    this.wingR.rotation.z = Math.PI;
    this.group.add(body, this.wingL, this.wingR);

    this.center = new THREE.Vector3((hash2(i, 61) - 0.5) * 600, 0, (hash2(i, 62) - 0.5) * 600);
    this.radius = 30 + hash2(i, 63) * 60;
    this.altitude = 30 + hash2(i, 64) * 45;
    this.speed = (0.14 + hash2(i, 65) * 0.12) * (i % 2 ? 1 : -1);
    this.phase = hash2(i, 66) * Math.PI * 2;
    this.flap = hash2(i, 67) * Math.PI * 2;
    scene.add(this.group);
  }
  update(dt, t) {
    this.phase += this.speed * dt;
    const x = this.center.x + Math.cos(this.phase) * this.radius;
    const z = this.center.z + Math.sin(this.phase) * this.radius;
    const ground = heightAt(x, z);
    const y = Math.max(ground, WATER_Y) + this.altitude + Math.sin(t * 0.4 + this.flap) * 3;
    const prev = this.group.position.clone();
    this.group.position.set(x, y, z);
    if (prev.lengthSq() > 0) this.group.lookAt(prev.add(this.group.position.clone().sub(prev).multiplyScalar(2)));
    this.flap += dt * 7;
    const w = Math.sin(this.flap) * 0.55;
    this.wingL.rotation.y = -w * 0.2; this.wingL.rotation.z = w;
    this.wingR.rotation.z = Math.PI - w;
  }
}

// --- Deer: low-poly grazers that wander and pause ------------------------------------
class Deer {
  constructor(scene, i) {
    this.group = new THREE.Group();
    const tone = 0.32 + hash2(i, 71) * 0.14;
    const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color().setHSL(0.07, 0.45, tone) });
    const dark = new THREE.MeshLambertMaterial({ color: new THREE.Color().setHSL(0.07, 0.4, tone - 0.12) });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.75, 1.5), mat);
    body.position.y = 1.05;
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.8, 0.3), mat);
    neck.position.set(0, 1.6, 0.75);
    neck.rotation.x = -0.35;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.6), mat);
    head.position.set(0, 2.0, 0.98);
    this.head = head;
    const legs = [];
    for (const [lx, lz] of [[-0.22, 0.55], [0.22, 0.55], [-0.22, -0.55], [0.22, -0.55]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.85, 0.16), dark);
      leg.position.set(lx, 0.42, lz);
      legs.push(leg);
    }
    this.legs = legs;
    // antlers on some
    if (i % 2 === 0) {
      for (const s of [-1, 1]) {
        const antler = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.7, 4), dark);
        antler.position.set(s * 0.14, 2.35, 0.9);
        antler.rotation.z = s * -0.5;
        this.group.add(antler);
      }
    }
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.3, 0.14), dark);
    tail.position.set(0, 1.35, -0.8);
    this.group.add(body, neck, head, tail, ...legs);
    this.group.traverse(o => (o.castShadow = true));

    // home ranges: meadow edge and forest fringe
    const homes = [
      { x: SPAWN.x - 70, z: SPAWN.z - 60 }, { x: 90, z: 110 },
      { x: FOREST.x + 120, z: FOREST.z + 90 }, { x: -120, z: 60 },
    ];
    this.home = homes[i % homes.length];
    this.pos = new THREE.Vector3(this.home.x + (hash2(i, 72) - 0.5) * 40, 0, this.home.z + (hash2(i, 73) - 0.5) * 40);
    this.target = this.pos.clone();
    this.state = 'graze';
    this.timer = hash2(i, 74) * 4;
    this.walkPhase = 0;
    this.yaw = hash2(i, 75) * Math.PI * 2;
    scene.add(this.group);
  }
  pickTarget() {
    for (let k = 0; k < 8; k++) {
      const a = Math.random() * Math.PI * 2, r = 12 + Math.random() * 45;
      const x = this.home.x + Math.cos(a) * r, z = this.home.z + Math.sin(a) * r;
      if (heightAt(x, z) > WATER_Y + 1.2) { this.target.set(x, 0, z); return; }
    }
  }
  update(dt, t) {
    this.timer -= dt;
    if (this.state === 'graze') {
      // head dips to the grass
      this.head.position.y = lerp(this.head.position.y, 1.1 + Math.sin(t * 0.7) * 0.05, 0.04);
      if (this.timer <= 0) { this.state = 'walk'; this.pickTarget(); this.timer = 6 + Math.random() * 8; }
    } else {
      this.head.position.y = lerp(this.head.position.y, 2.0, 0.05);
      const dir = this.target.clone().sub(this.pos); dir.y = 0;
      const dist = dir.length();
      if (dist < 1.5 || this.timer <= 0) {
        this.state = 'graze'; this.timer = 4 + Math.random() * 9;
      } else {
        dir.normalize();
        const targetYaw = Math.atan2(dir.x, dir.z);
        let dy = targetYaw - this.yaw;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        this.yaw += dy * clamp(dt * 2.2, 0, 1);
        const speed = 1.7;
        this.pos.x += Math.sin(this.yaw) * speed * dt;
        this.pos.z += Math.cos(this.yaw) * speed * dt;
        this.walkPhase += dt * 6;
        for (let l = 0; l < 4; l++) {
          this.legs[l].rotation.x = Math.sin(this.walkPhase + (l % 2 ? Math.PI : 0) + (l > 1 ? 0.5 : 0)) * 0.5;
        }
      }
    }
    const h = heightAt(this.pos.x, this.pos.z);
    this.group.position.set(this.pos.x, Math.max(h, WATER_Y + 0.2), this.pos.z);
    this.group.rotation.y = this.yaw;
  }
}

// --- Butterflies: fluttering motes over the flowers ----------------------------------
class ButterflySwarm {
  constructor(scene, count) {
    this.count = count;
    const geo = new THREE.PlaneGeometry(0.28, 0.22);
    geo.translate(0.14, 0, 0);
    this.mesh = new THREE.InstancedMesh(
      mergeWings(geo),
      new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, emissive: 0x404040, emissiveIntensity: 0.4 }),
      count
    );
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const c = new THREE.Color();
    this.data = [];
    const spots = [
      { x: SPAWN.x + 20, z: SPAWN.z - 30 }, { x: SPAWN.x - 45, z: SPAWN.z + 15 },
      { x: 100, z: 150 }, { x: -320, z: -230 },
    ];
    for (let i = 0; i < count; i++) {
      const s = spots[i % spots.length];
      this.data.push({
        cx: s.x + (hash2(i, 81) - 0.5) * 40, cz: s.z + (hash2(i, 82) - 0.5) * 40,
        p1: hash2(i, 83) * 6.28, p2: hash2(i, 84) * 6.28, r: 3 + hash2(i, 85) * 8,
      });
      const palette = [0xffb84d, 0x7fc8ff, 0xff8fb0, 0xf0e8a0];
      this.mesh.setColorAt(i, c.setHex(palette[i % 4]));
    }
    this.dummy = new THREE.Object3D();
    scene.add(this.mesh);
  }
  update(dt, t) {
    for (let i = 0; i < this.count; i++) {
      const d = this.data[i];
      const x = d.cx + Math.cos(t * 0.35 + d.p1) * d.r;
      const z = d.cz + Math.sin(t * 0.27 + d.p2) * d.r;
      const y = heightAt(x, z) + 1 + Math.sin(t * 1.7 + d.p1) * 0.5 + Math.sin(t * 5 + d.p2) * 0.15;
      this.dummy.position.set(x, Math.max(y, WATER_Y + 1), z);
      this.dummy.rotation.set(Math.sin(t * 14 + d.p1) * 0.9, t * 0.3 + d.p1, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

function mergeWings(wing) {
  const w2 = wing.clone().rotateY(Math.PI);
  const geo = new THREE.BufferGeometry();
  const a = wing.attributes.position.array, b = w2.attributes.position.array;
  const pos = new Float32Array(a.length + b.length);
  pos.set(a); pos.set(b, a.length);
  const idx = [];
  const ia = wing.index.array, vc = a.length / 3;
  for (const v of ia) idx.push(v);
  for (const v of w2.index.array) idx.push(v + vc);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// --- Fish: slow ellipses under the lake surface ---------------------------------------
class FishSchool {
  constructor(scene, count) {
    this.count = count;
    const body = new THREE.ConeGeometry(0.16, 0.75, 4);
    body.rotateX(Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial({ color: 0x88b8c8 }), count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const c = new THREE.Color();
    this.data = [];
    for (let i = 0; i < count; i++) {
      this.data.push({
        cx: LAKE_CENTER.x + (hash2(i, 91) - 0.5) * 90, cz: LAKE_CENTER.z + (hash2(i, 92) - 0.5) * 90,
        r: 4 + hash2(i, 93) * 10, sp: (0.3 + hash2(i, 94) * 0.4) * (i % 2 ? 1 : -1),
        ph: hash2(i, 95) * 6.28, depth: 0.5 + hash2(i, 96) * 1.6,
      });
      this.mesh.setColorAt(i, c.setHSL(0.52 + hash2(i, 97) * 0.1, 0.35, 0.5 + hash2(i, 98) * 0.2));
    }
    this.dummy = new THREE.Object3D();
    scene.add(this.mesh);
  }
  update(dt, t) {
    for (let i = 0; i < this.count; i++) {
      const d = this.data[i];
      const a = t * d.sp + d.ph;
      const x = d.cx + Math.cos(a) * d.r;
      const z = d.cz + Math.sin(a) * d.r;
      const y = WATER_Y - d.depth + Math.sin(t * 0.8 + d.ph) * 0.2;
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, -a - (d.sp > 0 ? 0 : Math.PI), Math.sin(t * 3 + d.ph) * 0.1);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export function buildCreatures(scene, quality) {
  const high = quality !== 'low';
  const birds = [];
  for (let i = 0; i < (high ? 14 : 7); i++) birds.push(new Bird(scene, i));
  const deer = [];
  for (let i = 0; i < (high ? 8 : 4); i++) deer.push(new Deer(scene, i));
  const butterflies = new ButterflySwarm(scene, high ? 48 : 20);
  const fish = new FishSchool(scene, high ? 26 : 12);

  return {
    update(dt, t, playerPos) {
      for (const b of birds) b.update(dt, t);
      for (const d of deer) {
        // only animate deer within earshot; they're small on the horizon anyway
        if (d.pos.distanceToSquared(playerPos) < 260 * 260) d.update(dt, t);
      }
      butterflies.update(dt, t);
      if (playerPos.distanceTo(new THREE.Vector3(LAKE_CENTER.x, 0, LAKE_CENTER.z)) < 320) fish.update(dt, t);
    },
  };
}
