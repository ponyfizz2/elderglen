// Stylized water: gentle vertex swell + procedural ripple normals, a fake sky
// reflection via fresnel, and a moving sun glint. One plane at WATER_Y covers
// every carved basin (river + lake), so shorelines emerge from the terrain.

import * as THREE from 'three';
import { WORLD_SIZE, WATER_Y } from './terrain.js';

const VERT = /* glsl */`
  uniform float uTime;
  varying vec3 vWorld;
  varying vec3 vNormalW;
  void main() {
    vec3 p = position;
    float w1 = sin(p.x * 0.06 + uTime * 0.9) * cos(p.y * 0.05 + uTime * 0.7);
    float w2 = sin(p.x * 0.021 - uTime * 0.5 + p.y * 0.03);
    p.z += w1 * 0.14 + w2 * 0.22;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorld = wp.xyz;
    vNormalW = normalize(vec3(-w1 * 0.012, 1.0, -w2 * 0.012));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */`
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSkyColor;
  uniform vec3 uDeepColor;
  uniform vec3 uSunTint;
  uniform vec3 uCamPos;
  uniform sampler2D uNormalTex;
  uniform float uTexN;
  varying vec3 vWorld;
  varying vec3 vNormalW;

  // cheap animated ripple normal
  vec3 rippleNormal(vec2 p, float t) {
    float n1 = sin(p.x * 0.35 + t * 1.6) * cos(p.y * 0.3 + t * 1.1);
    float n2 = sin(p.x * 0.13 - t * 0.8 + p.y * 0.17);
    float n3 = sin((p.x + p.y) * 0.55 + t * 2.3);
    return normalize(vec3(n1 * 0.045 + n3 * 0.018, 1.0, n2 * 0.045 - n3 * 0.018));
  }

  // two scrolling samples of a real water normal map (realistic mode)
  vec3 texNormal(vec2 p, float t) {
    vec3 a = texture2D(uNormalTex, p * 0.050 + vec2(t * 0.017, t * 0.011)).xyz * 2.0 - 1.0;
    vec3 b = texture2D(uNormalTex, p * 0.011 - vec2(t * 0.009, t * 0.006)).xyz * 2.0 - 1.0;
    vec2 xy = a.xy * 0.55 + b.xy * 0.4;
    return normalize(vec3(xy.x * 0.42, 1.0, xy.y * 0.42));
  }

  void main() {
    vec3 ripple = mix(rippleNormal(vWorld.xz, uTime), texNormal(vWorld.xz, uTime), uTexN);
    vec3 N = normalize(vNormalW + ripple - vec3(0.0, 1.0, 0.0));
    vec3 V = normalize(uCamPos - vWorld);
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    fresnel = mix(0.12, 0.9, fresnel);

    vec3 col = mix(uDeepColor, uSkyColor, fresnel);

    // sun glint
    vec3 R = reflect(-V, N);
    float glint = pow(max(dot(R, uSunDir), 0.0), 220.0);
    col += uSunTint * glint * 2.0;
    // soft broad sheen along the sun direction
    col += uSunTint * pow(max(dot(R, uSunDir), 0.0), 8.0) * 0.12;

    gl_FragColor = vec4(col, 0.88);
  }
`;

// 1x1 flat normal so the sampler is always bound, even before realistic mode.
function neutralNormal() {
  const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

export class Water {
  constructor(scene) {
    this.uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSkyColor: { value: new THREE.Color('#a8cce0') },
      uDeepColor: { value: new THREE.Color('#1d4e5e') },
      uSunTint: { value: new THREE.Color('#fff4d6') },
      uCamPos: { value: new THREE.Vector3() },
      uNormalTex: { value: neutralNormal() },
      uTexN: { value: 0 },
    };
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 96, 96);
    geo.rotateX(-Math.PI / 2);
    // PlaneGeometry was rotated, but the vertex shader expects pre-rotation
    // coords; rebuild as a flat plane and rotate the mesh instead.
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 96, 96),
      new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms,
        transparent: true, depthWrite: false,
      })
    );
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = WATER_Y;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  // Realistic mode: swap procedural ripples for a sampled water normal map.
  setRealistic(on, normalTex) {
    if (normalTex) this.uniforms.uNormalTex.value = normalTex;
    this.uniforms.uTexN.value = on && this.uniforms.uNormalTex.value ? 1 : 0;
  }

  update(dt, sky, camera) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uSunDir.value.copy(sky.uniforms.uSunDir.value);
    this.uniforms.uCamPos.value.copy(camera.position);
    // tint water from the live sky palette
    this.uniforms.uSkyColor.value.copy(sky.uniforms.uHorizon.value).lerp(sky.uniforms.uZenith.value, 0.45);
    this.uniforms.uDeepColor.value.set('#1d4e5e').multiplyScalar(Math.max(0.25, sky.hemi.intensity * 1.6));
    this.uniforms.uSunTint.value.copy(sky.uniforms.uSunTint.value);
  }
}
