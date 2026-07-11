// Ambient life: soaring birds, grazing deer, meadow butterflies, lake fish.
// Everything is a cheap procedural mesh with simple idle / wander behaviour.

import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { heightAt, WATER_Y, SPAWN, LAKE_CENTER, FOREST } from './terrain.js';
import { hash2, clamp, lerp } from './noise.js';

// Shared: swap a primitive proxy for a glTF model driven by an AnimationMixer.
function fitModel(asset, targetHeight) {
  const model = cloneSkinned(asset.scene);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  model.scale.setScalar(targetHeight / Math.max(size.y, 0.001));
  model.rotation.y = asset.forward;
  return model;
}

// Align a model inside its creature group using the CURRENT (animated) pose —
// bind poses often float far from the origin, so rest-pose grounding buries
// or levitates the mesh. Call after the mixer has applied a real pose.
// center=true centers vertically (flying birds) instead of feet-to-origin.
function alignInGroup(group, model, center = false) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  const m = new THREE.Matrix4();
  model.traverse((o) => {
    if (o.isSkinnedMesh) { o.computeBoundingBox(); tmp.copy(o.boundingBox); }
    else if (o.isMesh) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      tmp.copy(o.geometry.boundingBox);
    } else return;
    m.multiplyMatrices(inv, o.matrixWorld);
    box.union(tmp.applyMatrix4(m));
  });
  if (box.isEmpty()) return;
  model.position.y -= center ? (box.min.y + box.max.y) / 2 : box.min.y;
}

// --- Birds: slow circling flocks with flapping wings --------------------------------
class Bird {
  constructor(scene, i) {
    this.group = new THREE.Group();
    this.style = 'poly';
    this.proxy = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color: i % 3 === 0 ? 0x3a3f4c : 0xe8e2d2, side: THREE.DoubleSide });
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.9, 4), mat);
    body.rotation.x = Math.PI / 2;
    const wingGeo = new THREE.PlaneGeometry(1.5, 0.5, 1, 1);
    wingGeo.translate(0.75, 0, 0);
    this.wingL = new THREE.Mesh(wingGeo, mat);
    this.wingR = new THREE.Mesh(wingGeo, mat);
    this.wingR.rotation.z = Math.PI;
    this.proxy.add(body, this.wingL, this.wingR);
    this.group.add(this.proxy);

    this.center = new THREE.Vector3((hash2(i, 61) - 0.5) * 600, 0, (hash2(i, 62) - 0.5) * 600);
    this.radius = 30 + hash2(i, 63) * 60;
    this.altitude = 30 + hash2(i, 64) * 45;
    this.speed = (0.14 + hash2(i, 65) * 0.12) * (i % 2 ? 1 : -1);
    this.phase = hash2(i, 66) * Math.PI * 2;
    this.flap = hash2(i, 67) * Math.PI * 2;
    scene.add(this.group);
  }
  upgrade(asset) {
    this.model = fitModel(asset, 0.55 + hash2(this.center.x | 0, 43) * 0.25);
    this.group.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    const clip = asset.clips.find(c => /fly|flap|glide/i.test(c.name)) || asset.clips[0];
    if (clip) this.mixer.clipAction(clip).play();
    this.mixer.update(0.1);
    alignInGroup(this.group, this.model, true); // center on the flight path
    this.setStyle(this.style);
  }
  setStyle(style) {
    this.style = style;
    if (!this.model) return;
    this.model.visible = style === 'real';
    this.proxy.visible = style !== 'real';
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
    if (this.mixer && this.model.visible) this.mixer.update(dt);
    if (this.proxy.visible) {
      this.flap += dt * 7;
      const w = Math.sin(this.flap) * 0.55;
      this.wingL.rotation.y = -w * 0.2; this.wingL.rotation.z = w;
      this.wingR.rotation.z = Math.PI - w;
    }
  }
}

// --- Deer: low-poly grazers that wander and pause ------------------------------------
class Deer {
  constructor(scene, i) {
    this.i = i;
    this.style = 'real';
    this.group = new THREE.Group();
    // All primitive parts live under a proxy group so upgrade() can swap
    // them for a loaded glTF model in one move.
    this.proxy = new THREE.Group();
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
        this.proxy.add(antler);
      }
    }
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.3, 0.14), dark);
    tail.position.set(0, 1.35, -0.8);
    this.proxy.add(body, neck, head, tail, ...legs);
    this.group.add(this.proxy);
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
  // Swap the primitive proxy for a loaded glTF model and drive its animation
  // clips from the existing graze/walk state machine.
  upgrade(asset) {
    const model = fitModel(asset, asset.height * (0.92 + hash2(this.i, 76) * 0.16));
    this.group.add(model);
    this.model = model;
    this.mixer = new THREE.AnimationMixer(model);
    const pick = (re) => asset.clips.find(c => re.test(c.name));
    const graze = pick(/graze|eat|idle/i) || asset.clips[0];
    const walk = pick(/walk|trot|run/i) || asset.clips[0];
    this.actions = {
      graze: graze && this.mixer.clipAction(graze),
      walk: walk && this.mixer.clipAction(walk),
    };
    this.current = null;
    this.play(this.state);
    this.mixer.update(0.5); // step past the fade-in so the pose is fully applied
    alignInGroup(this.group, this.model);
    this.setStyle(this.style);
  }
  // 'real' shows the loaded model (when present), 'poly' the primitive proxy.
  setStyle(style) {
    this.style = style;
    if (!this.model) return;
    this.model.visible = style === 'real';
    this.proxy.visible = style !== 'real';
  }
  play(name) {
    const next = this.actions && this.actions[name];
    if (!next || next === this.current) return;
    next.reset().fadeIn(0.35).play();
    if (this.current) this.current.fadeOut(0.35);
    this.current = next;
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
    if (this.mixer && this.model.visible) this.mixer.update(dt);
    if (this.state === 'graze') {
      // head dips to the grass
      if (this.proxy.visible) this.head.position.y = lerp(this.head.position.y, 1.1 + Math.sin(t * 0.7) * 0.05, 0.04);
      if (this.timer <= 0) { this.state = 'walk'; this.pickTarget(); this.timer = 6 + Math.random() * 8; this.play('walk'); }
    } else {
      if (this.proxy.visible) this.head.position.y = lerp(this.head.position.y, 2.0, 0.05);
      const dir = this.target.clone().sub(this.pos); dir.y = 0;
      const dist = dir.length();
      if (dist < 1.5 || this.timer <= 0) {
        this.state = 'graze'; this.timer = 4 + Math.random() * 9; this.play('graze');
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
        if (this.proxy.visible) for (let l = 0; l < 4; l++) {
          this.legs[l].rotation.x = Math.sin(this.walkPhase + (l % 2 ? Math.PI : 0) + (l > 1 ? 0.5 : 0)) * 0.5;
        }
      }
    }
    const h = heightAt(this.pos.x, this.pos.z);
    this.group.position.set(this.pos.x, Math.max(h, WATER_Y + 0.2), this.pos.z);
    this.group.rotation.y = this.yaw;
  }
}

// --- Ducks: waterfowl drifting on the lake --------------------------------------------
class Duck {
  constructor(scene, i) {
    this.group = new THREE.Group();
    this.style = 'poly';
    this.proxy = new THREE.Group();
    const drake = i % 2 === 0;
    const bodyMat = new THREE.MeshLambertMaterial({ color: drake ? 0x8a7458 : 0x9a8468 });
    const headMat = new THREE.MeshLambertMaterial({ color: drake ? 0x2e6b3c : 0x7a6a52 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.62), bodyMat);
    body.position.y = 0.16;
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.12), headMat);
    neck.position.set(0, 0.34, 0.24);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.2), headMat);
    head.position.set(0, 0.47, 0.26);
    const bill = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 4), new THREE.MeshLambertMaterial({ color: 0xd8a840 }));
    bill.rotation.x = Math.PI / 2;
    bill.position.set(0, 0.45, 0.4);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.18), bodyMat);
    tail.position.set(0, 0.22, -0.32);
    tail.rotation.x = -0.4;
    this.proxy.add(body, neck, head, bill, tail);
    this.group.add(this.proxy);

    const a = hash2(i, 121) * Math.PI * 2;
    const r = hash2(i, 122) * (LAKE_CENTER.r - 30);
    this.pos = new THREE.Vector2(LAKE_CENTER.x + Math.cos(a) * r, LAKE_CENTER.z + Math.sin(a) * r);
    this.heading = hash2(i, 123) * Math.PI * 2;
    this.phase = hash2(i, 124) * Math.PI * 2;
    this.dabbleAt = 6 + hash2(i, 125) * 10;
    this.dabble = 0;
    scene.add(this.group);
  }
  upgrade(asset) {
    this.model = fitModel(asset, asset.height * (0.9 + this.phase * 0.03));
    this.group.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    const clip = asset.clips.find(c => /swim|float|idle/i.test(c.name)) || asset.clips[0];
    if (clip) this.mixer.clipAction(clip).play();
    this.mixer.update(0.1);
    alignInGroup(this.group, this.model); // keel to the waterline
    this.setStyle(this.style);
  }
  setStyle(style) {
    this.style = style;
    if (!this.model) return;
    this.model.visible = style === 'real';
    this.proxy.visible = style !== 'real';
  }
  update(dt, t) {
    // gentle wander, steered back toward open water near the shore
    this.heading += Math.sin(t * 0.23 + this.phase) * 0.25 * dt;
    const dx = this.pos.x - LAKE_CENTER.x, dz = this.pos.y - LAKE_CENTER.z;
    if (Math.hypot(dx, dz) > LAKE_CENTER.r - 22) {
      const back = Math.atan2(-dx, -dz);
      let d = back - this.heading;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.heading += d * clamp(dt * 0.8, 0, 1);
    }
    const speed = this.dabble > 0 ? 0.1 : 0.55;
    this.pos.x += Math.sin(this.heading) * speed * dt;
    this.pos.y += Math.cos(this.heading) * speed * dt;

    this.dabbleAt -= dt;
    if (this.dabbleAt <= 0) { this.dabble = 1.4; this.dabbleAt = 8 + hash2((t * 7) | 0, 126) * 12; }
    if (this.dabble > 0) this.dabble -= dt;

    const bob = Math.sin(t * 1.4 + this.phase) * 0.045;
    this.group.position.set(this.pos.x, WATER_Y + 0.02 + bob, this.pos.y);
    this.group.rotation.y = this.heading;
    // tip forward to feed (proxy only; models usually have their own clip)
    const tip = this.dabble > 0 && this.proxy.visible ? Math.sin(Math.min(this.dabble, 1) * Math.PI) * 0.85 : 0;
    this.group.rotation.x = lerp(this.group.rotation.x, tip, 0.12);
    if (this.mixer && this.model.visible) this.mixer.update(dt);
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

export function buildCreatures(scene, quality, models, style = 'poly') {
  const high = quality !== 'low';
  const birds = [];
  for (let i = 0; i < (high ? 14 : 7); i++) birds.push(new Bird(scene, i));
  const deer = [];
  for (let i = 0; i < (high ? 8 : 4); i++) deer.push(new Deer(scene, i));
  const ducks = [];
  for (let i = 0; i < (high ? 7 : 3); i++) ducks.push(new Duck(scene, i));
  const styled = [...deer, ...birds, ...ducks];
  for (const c of styled) c.style = style;
  if (models) models.then((m) => {
    if (m.deer) for (const d of deer) d.upgrade(m.deer);
    if (m.bird) for (const b of birds) b.upgrade(m.bird);
    if (m.duck) for (const d of ducks) d.upgrade(m.duck);
  });
  const setStyle = (s) => { for (const c of styled) c.setStyle(s); };
  const butterflies = new ButterflySwarm(scene, high ? 48 : 20);
  const fish = new FishSchool(scene, high ? 26 : 12);

  return {
    setStyle,
    update(dt, t, playerPos) {
      for (const b of birds) b.update(dt, t);
      for (const d of deer) {
        // only animate deer within earshot; they're small on the horizon anyway
        if (d.pos.distanceToSquared(playerPos) < 260 * 260) d.update(dt, t);
      }
      butterflies.update(dt, t);
      if (playerPos.distanceTo(new THREE.Vector3(LAKE_CENTER.x, 0, LAKE_CENTER.z)) < 320) {
        fish.update(dt, t);
        for (const d of ducks) d.update(dt, t);
      }
    },
  };
}
