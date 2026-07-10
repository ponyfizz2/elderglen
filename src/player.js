// First-person wanderer: smoothed walking, gentle sprint, terrain-aware ground
// clamp (including the bridge deck), soft collisions, world boundary, and both
// pointer-lock mouse look and mobile joystick + drag look.

import * as THREE from 'three';
import { heightAt, WATER_Y, WORLD_RADIUS, SPAWN } from './terrain.js';
import { collidersNear, onBridge, bridgeDeckY } from './world.js';
import { clamp, lerp } from './noise.js';

const EYE = 1.68;

export class Player {
  constructor(camera, dom) {
    this.camera = camera;
    this.dom = dom;
    // start beside the trailhead, not on it, so the first view is meadow
    this.pos = new THREE.Vector3(SPAWN.x + 18, 0, SPAWN.z - 4);
    this.vel = new THREE.Vector3();
    this.yaw = 0;                  // face north (-z) into the world
    this.pitch = -0.04;
    this.yawTarget = this.yaw;
    this.pitchTarget = this.pitch;
    this.keys = {};
    this.joy = { x: 0, y: 0 };     // mobile joystick vector
    this.bobPhase = 0;
    this.speedFactor = 0;
    this.paused = false;
    this.moving = false;
    this.stepListeners = [];

    this.isTouch = matchMedia('(pointer: coarse)').matches;
    this.bindKeyboard();
    this.bindMouse();
    if (this.isTouch) this.bindTouch();
  }

  onStep(fn) { this.stepListeners.push(fn); }

  bindKeyboard() {
    addEventListener('keydown', (e) => { this.keys[e.code] = true; });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; });
  }

  bindMouse() {
    this.dom.addEventListener('click', () => {
      if (!this.paused && !this.isTouch && document.pointerLockElement !== this.dom) {
        this.dom.requestPointerLock();
      }
    });
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.dom) return;
      this.yawTarget -= e.movementX * 0.0021;
      this.pitchTarget = clamp(this.pitchTarget - e.movementY * 0.0019, -1.25, 1.25);
    });
  }

  bindTouch() {
    const joyEl = document.getElementById('joystick');
    const knob = document.getElementById('joystick-knob');
    let joyId = null, lookId = null, lookLast = null;

    const joyCenter = () => {
      const r = joyEl.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 };
    };

    addEventListener('touchstart', (e) => {
      for (const t of e.changedTouches) {
        const c = joyCenter();
        const inJoyArea = t.clientX < innerWidth * 0.45 && t.clientY > innerHeight * 0.4;
        if (joyId === null && inJoyArea) {
          joyId = t.identifier;
        } else if (lookId === null && !inJoyArea) {
          lookId = t.identifier;
          lookLast = { x: t.clientX, y: t.clientY };
        }
      }
    }, { passive: true });

    addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === joyId) {
          const c = joyCenter();
          let dx = (t.clientX - c.x) / c.r, dy = (t.clientY - c.y) / c.r;
          const len = Math.hypot(dx, dy);
          if (len > 1) { dx /= len; dy /= len; }
          this.joy.x = dx; this.joy.y = dy;
          knob.style.transform = `translate(calc(-50% + ${dx * 32}px), calc(-50% + ${dy * 32}px))`;
        } else if (t.identifier === lookId && lookLast) {
          this.yawTarget -= (t.clientX - lookLast.x) * 0.0042;
          this.pitchTarget = clamp(this.pitchTarget - (t.clientY - lookLast.y) * 0.0035, -1.25, 1.25);
          lookLast = { x: t.clientX, y: t.clientY };
        }
      }
    }, { passive: true });

    const endTouch = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === joyId) {
          joyId = null; this.joy.x = 0; this.joy.y = 0;
          knob.style.transform = 'translate(-50%, -50%)';
        }
        if (t.identifier === lookId) { lookId = null; lookLast = null; }
      }
    };
    addEventListener('touchend', endTouch, { passive: true });
    addEventListener('touchcancel', endTouch, { passive: true });
  }

  groundAt(x, z) {
    let g = heightAt(x, z);
    if (onBridge(x, z)) g = Math.max(g, bridgeDeckY(z));
    return g;
  }

  update(dt) {
    if (this.paused) return;

    // --- look: critically damped toward target for a cinematic feel
    const lookK = 1 - Math.exp(-dt * 14);
    this.yaw += (this.yawTarget - this.yaw) * lookK;
    this.pitch += (this.pitchTarget - this.pitch) * lookK;

    // --- move input
    let ix = 0, iz = 0;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) iz -= 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) iz += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) ix -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) ix += 1;
    ix += this.joy.x; iz += this.joy.y;
    const inLen = Math.hypot(ix, iz);
    if (inLen > 1) { ix /= inLen; iz /= inLen; }

    const sprint = this.keys['ShiftLeft'] || this.keys['ShiftRight'] || Math.hypot(this.joy.x, this.joy.y) > 0.92;
    const baseSpeed = 5.2 * (sprint ? 1.75 : 1);

    // rotate input into world space (yaw 0 faces -z; iz = -1 means forward)
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const wx = ix * cos + iz * sin;
    const wz = iz * cos - ix * sin;

    // slope resistance: climbing steep ground is slower
    const ahead = this.groundAt(this.pos.x + wx * 2, this.pos.z + wz * 2) - this.groundAt(this.pos.x, this.pos.z);
    const slopeFactor = clamp(1 - ahead * 0.22, 0.35, 1.15);

    const accel = 1 - Math.exp(-dt * 6);
    this.vel.x = lerp(this.vel.x, wx * baseSpeed * slopeFactor, accel);
    this.vel.z = lerp(this.vel.z, wz * baseSpeed * slopeFactor, accel);

    let nx = this.pos.x + this.vel.x * dt;
    let nz = this.pos.z + this.vel.z * dt;

    // --- soft collisions with trunks / rocks / pillars
    for (const c of collidersNear(nx, nz)) {
      const dx = nx - c.x, dz = nz - c.z;
      const d = Math.hypot(dx, dz);
      const minD = c.r + 0.55;
      if (d < minD && d > 0.0001) {
        nx = c.x + (dx / d) * minD;
        nz = c.z + (dz / d) * minD;
      }
    }

    // --- keep out of deep water (waist-deep max)
    const gNext = this.groundAt(nx, nz);
    if (gNext < WATER_Y - 0.85 && !onBridge(nx, nz)) {
      nx = this.pos.x; nz = this.pos.z;
      this.vel.multiplyScalar(0.4);
    }

    // --- world boundary: soft push toward the center
    const dCenter = Math.hypot(nx, nz);
    if (dCenter > WORLD_RADIUS) {
      const s = WORLD_RADIUS / dCenter;
      nx *= s; nz *= s;
    }

    this.pos.x = nx; this.pos.z = nz;

    // --- ground clamp with a little smoothing so steps aren't jarring
    const g = this.groundAt(nx, nz);
    const targetY = Math.max(g, WATER_Y - 0.85);
    this.pos.y = this.pos.y === 0 ? targetY : lerp(this.pos.y, targetY, 1 - Math.exp(-dt * 11));

    // --- head bob + footsteps
    const speed = Math.hypot(this.vel.x, this.vel.z);
    this.speedFactor = speed / 9.1;
    this.moving = speed > 0.6;
    let bobY = 0;
    if (this.moving) {
      const prevPhase = this.bobPhase;
      this.bobPhase += dt * (5.4 + speed * 0.55);
      bobY = Math.sin(this.bobPhase) * 0.05 * clamp(speed / 5, 0, 1);
      // footstep on each downward beat
      if (Math.floor(this.bobPhase / Math.PI) !== Math.floor(prevPhase / Math.PI)) {
        const inWater = g < WATER_Y + 0.05;
        for (const fn of this.stepListeners) fn(inWater);
      }
    }

    this.camera.position.set(this.pos.x, this.pos.y + EYE + bobY, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
