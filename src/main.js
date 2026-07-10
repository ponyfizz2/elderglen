// Elderglen — bootstrap and main loop.

import * as THREE from 'three';
import { buildTerrain } from './terrain.js';
import { buildWorld } from './world.js';
import { buildWeird } from './weird.js';
import { buildCreatures } from './creatures.js';
import { Sky } from './sky.js';
import { Water } from './water.js';
import { Player } from './player.js';
import { Ambience } from './audio.js';
import { UI } from './ui.js';

const canvas = document.getElementById('scene');
const isTouch = matchMedia('(pointer: coarse)').matches;
let quality = isTouch ? 'low' : 'high';

const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isTouch });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.6 : 2));
renderer.shadowMap.enabled = quality !== 'low';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 2400);

scene.add(buildTerrain());
const sky = new Sky(scene, quality);
const water = new Water(scene);
const world = buildWorld(scene, quality);
const weird = buildWeird(scene, world);
const creatures = buildCreatures(scene, quality);
const player = new Player(camera, canvas);
const ambience = new Ambience();
player.onStep((inWater) => ambience.footstep(inWater));

const ui = new UI(player, ambience, sky, (q) => {
  quality = q;
  renderer.shadowMap.enabled = q !== 'low';
  sky.sun.castShadow = q !== 'low';
  scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
});

if (quality === 'low') document.getElementById('opt-quality').value = 'low';

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const clock = new THREE.Clock();
let elapsed = 0;

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  player.update(dt);
  sky.update(player.paused ? 0 : dt, player.pos);
  water.update(dt, sky, camera);
  world.update(dt, elapsed, sky, player.pos);
  weird.update(player.paused ? 0 : dt, elapsed, sky, player.pos);
  creatures.update(player.paused ? 0 : dt, elapsed, player.pos);
  ui.update();
  ambience.update(camera.position, Math.max(0, Math.min(1, sky.sunElevation * 4 + 0.5)));

  renderer.render(scene, camera);
});

// Expose a tiny debug handle for automated verification.
window.__elderglen = { player, sky, renderer, scene, ui };
