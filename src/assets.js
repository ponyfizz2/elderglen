// Optional external creature models (glTF). Each entry is loaded from
// public/models/ if present; when a file is missing the game keeps its
// procedural stand-in, so the repo stays runnable with no binaries checked in.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// height: world-space height the model is scaled to (bounding box, ground to top).
// forward: yaw offset if the model's rest pose doesn't face +Z.
const MODELS = {
  deer: { url: 'models/deer.glb', height: 1.9, forward: 0 },
  duck: { url: 'models/duck.glb', height: 0.42, forward: 0 },
  bird: { url: 'models/bird.glb', height: 0.55, forward: 0 },
};

async function fetchModel(loader, url) {
  const res = await fetch(url);
  const type = res.headers.get('content-type') || '';
  // Vite's dev server answers missing files with index.html, so check the type
  // as well as the status.
  if (!res.ok || type.includes('text/html')) return null;
  const buffer = await res.arrayBuffer();
  return new Promise((resolve, reject) => loader.parse(buffer, '', resolve, reject));
}

// PBR materials need an environment map to read as anything but grey.
// Shared by the creature models and the realistic world layer.
let _envMap = null;
export function getEnvMap(renderer) {
  if (!_envMap) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    _envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  }
  return _envMap;
}

export async function loadCreatureModels(renderer) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const out = {};
  for (const [name, cfg] of Object.entries(MODELS)) {
    let gltf = null;
    try {
      gltf = await fetchModel(loader, cfg.url);
    } catch (err) {
      console.warn(`[assets] failed to load ${cfg.url}:`, err.message || err);
    }
    if (!gltf) continue;
    const envMap = getEnvMap(renderer);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      // Skinned meshes animate outside their rest-pose bounds.
      o.frustumCulled = false;
      if (o.material && 'envMapIntensity' in o.material) {
        o.material.envMap = envMap;
        o.material.envMapIntensity = 0.45;
      }
    });
    out[name] = { scene: gltf.scene, clips: gltf.animations, ...cfg };
  }
  return out;
}
