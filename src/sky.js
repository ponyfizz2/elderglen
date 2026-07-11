// Procedural sky dome, sun/moon lighting, stars, drifting clouds, and the
// day/night cycle. `timeOfDay` runs 0..1 (0 = midnight, 0.5 = noon).

import * as THREE from 'three';
import { lerp, clamp, hash2 } from './noise.js';

const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * p;
    gl_Position.z = gl_Position.w; // pin to far plane
  }
`;

const SKY_FRAG = /* glsl */`
  varying vec3 vDir;
  uniform vec3 uSunDir;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunTint;
  uniform float uStar;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    vec3 d = normalize(vDir);
    float t = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(t, 0.72));

    float sunD = dot(d, uSunDir);
    // warm glow around the sun, wide at horizon
    col += uSunTint * pow(clamp(sunD, 0.0, 1.0), 5.0) * 0.45;
    // sun disc
    col += uSunTint * smoothstep(0.9993, 0.9997, sunD) * 2.4;

    // an oversized moon opposite the sun
    float moonD = dot(d, -uSunDir);
    col += vec3(0.82, 0.88, 1.0) * smoothstep(0.99955, 0.99985, moonD) * 1.5 * uStar;
    col += vec3(0.5, 0.6, 0.85) * pow(clamp(moonD, 0.0, 1.0), 60.0) * 0.14 * uStar;

    // stars fade in at night, only above horizon
    if (uStar > 0.01 && d.y > 0.0) {
      vec2 sp = d.xz / (d.y + 0.35) * 90.0;
      vec2 cell = floor(sp);
      float h = hash(cell);
      vec2 f = fract(sp) - 0.5;
      float star = smoothstep(0.06, 0.0, length(f + (vec2(h, hash(cell + 7.0)) - 0.5) * 0.6));
      col += vec3(0.9, 0.95, 1.0) * star * step(0.82, h) * uStar * (0.4 + 0.6 * hash(cell + 3.0)) * d.y;
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Key times of day -> palette. Lerped by sun elevation.
const PAL = {
  day:    { zenith: '#4a90c8', horizon: '#bcd8e8', sun: '#fff4d6', fog: '#c4d8e4', amb: 0.55, sunI: 1.35 },
  sunset: { zenith: '#3c5a8c', horizon: '#f0a05a', sun: '#ffb066', fog: '#e0a883', amb: 0.34, sunI: 0.85 },
  night:  { zenith: '#070c1d', horizon: '#16223c', sun: '#a8c4e8', fog: '#101a2c', amb: 0.13, sunI: 0.18 },
};

export class Sky {
  constructor(scene, quality) {
    this.scene = scene;
    this.timeOfDay = 0.34;         // start mid-morning
    this.dayLength = 480;          // seconds per full cycle
    this.lockDay = false;          // hold the sun at late morning

    this.uniforms = {
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uZenith: { value: new THREE.Color(PAL.day.zenith) },
      uHorizon: { value: new THREE.Color(PAL.day.horizon) },
      uSunTint: { value: new THREE.Color(PAL.day.sun) },
      uStar: { value: 0 },
    };
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 16),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
        uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false,
      })
    );
    dome.scale.setScalar(2000);
    dome.frustumCulled = false;
    scene.add(dome);

    this.sun = new THREE.DirectionalLight(0xffffff, 1.2);
    this.sun.castShadow = quality !== 'low';
    const sh = this.sun.shadow;
    sh.mapSize.set(2048, 2048);
    sh.camera.left = -110; sh.camera.right = 110;
    sh.camera.top = 110; sh.camera.bottom = -110;
    sh.camera.near = 10; sh.camera.far = 500;
    sh.bias = -0.0006;
    sh.normalBias = 1.5;
    scene.add(this.sun, this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xbcd8e8, 0x5a6b4a, 0.5);
    scene.add(this.hemi);

    scene.fog = new THREE.FogExp2(new THREE.Color(PAL.day.fog), 0.0021);

    this.clouds = this.makeClouds(scene);
    this.aurora = this.makeAurora(scene);
    this._c1 = new THREE.Color(); this._c2 = new THREE.Color();
  }

  makeAurora(scene) {
    // two slow curtains over the northern peaks, night only
    const uniforms = { uTime: { value: 0 }, uNight: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */`
        varying vec2 vUv;
        uniform float uTime;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.x += sin(uv.x * 9.0 + uTime * 0.21) * 34.0 * uv.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv;
        uniform float uTime;
        uniform float uNight;
        void main() {
          float band = 0.5 + 0.5 * sin(vUv.x * 26.0 - uTime * 0.5 + sin(vUv.x * 7.0 + uTime * 0.23) * 3.0);
          band *= 0.6 + 0.4 * sin(vUv.x * 4.0 + uTime * 0.12);
          vec3 col = mix(vec3(0.15, 0.9, 0.55), vec3(0.5, 0.25, 0.9), vUv.x * 0.7 + 0.2 * sin(uTime * 0.1));
          float a = band * pow(1.0 - vUv.y, 1.4) * smoothstep(0.0, 0.1, vUv.y) * uNight * 0.75;
          gl_FragColor = vec4(col, a);
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, fog: false,
    });
    const group = new THREE.Group();
    for (const [z, y, s] of [[-1150, 560, 1.0], [-950, 460, 0.72]]) {
      const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(2100 * s, 470 * s, 72, 1), mat);
      ribbon.position.set(0, y, z);
      ribbon.rotation.x = 0.3;
      group.add(ribbon);
    }
    group.frustumCulled = false;
    scene.add(group);
    return { uniforms };
  }

  makeClouds(scene) {
    // Puffy low-poly clusters that drift slowly.
    const group = new THREE.Group();
    const geo = new THREE.IcosahedronGeometry(1, 1);
    this.cloudMat = new THREE.MeshLambertMaterial({
      color: 0xffffff, transparent: true, opacity: 0.82,
      emissive: 0xc2ccd8, emissiveIntensity: 0.55, fog: false,
    });
    for (let i = 0; i < 14; i++) {
      const cluster = new THREE.Group();
      const n = 3 + ((hash2(i, 5) * 4) | 0);
      for (let k = 0; k < n; k++) {
        const puff = new THREE.Mesh(geo, this.cloudMat);
        puff.position.set((hash2(i, k) - 0.5) * 70, (hash2(i, k + 9) - 0.5) * 9, (hash2(i, k + 17) - 0.5) * 34);
        puff.scale.set(14 + hash2(i, k + 3) * 22, 7 + hash2(i, k + 4) * 7, 12 + hash2(i, k + 6) * 14);
        cluster.add(puff);
      }
      cluster.position.set((hash2(i, 40) - 0.5) * 1700, 190 + hash2(i, 41) * 90, (hash2(i, 42) - 0.5) * 1700);
      cluster.userData.speed = 1.4 + hash2(i, 43) * 1.8;
      group.add(cluster);
    }
    scene.add(group);
    return group;
  }

  // Blend palette by sun elevation: smooth day -> sunset -> night.
  palette(el) {
    const dayW = clamp(el * 3.2, 0, 1);                 // fully day above ~18 deg
    const duskW = clamp(1 - Math.abs(el) * 4.5, 0, 1);  // sunset band near horizon
    const mix2 = (a, b, t) => this._c1.set(a).lerp(this._c2.set(b), t);
    const pick = (key) => {
      const nightDay = this._c1.set(PAL.night[key]).lerp(this._c2.set(PAL.day[key]), dayW).clone();
      return nightDay.lerp(this._c2.set(PAL.sunset[key]), duskW * 0.85);
    };
    return {
      zenith: pick('zenith'), horizon: pick('horizon'), sun: pick('sun'), fog: pick('fog'),
      amb: lerp(PAL.night.amb, PAL.day.amb, dayW) + duskW * -0.05,
      sunI: lerp(PAL.night.sunI, PAL.day.sunI, dayW) * (1 - duskW * 0.25),
      mix2,
    };
  }

  update(dt, playerPos) {
    if (this.lockDay) {
      // fast-forward to late morning rather than jump-cutting
      const d = (0.4 - this.timeOfDay + 1) % 1;
      if (d > 0.0005) this.timeOfDay = (this.timeOfDay + Math.min(d, dt * 0.25)) % 1;
    } else {
      this.timeOfDay = (this.timeOfDay + dt / this.dayLength) % 1;
    }
    const ang = (this.timeOfDay - 0.25) * Math.PI * 2; // sunrise at 0.25
    const sunDir = new THREE.Vector3(Math.cos(ang) * 0.55, Math.sin(ang), 0.35).normalize();
    const el = sunDir.y;
    const night = el < -0.06;

    // At night the "sun" light becomes the moon, opposite side, cool tint.
    const lightDir = night ? sunDir.clone().negate() : sunDir;
    this.sun.position.copy(playerPos).addScaledVector(lightDir, 220);
    this.sun.target.position.copy(playerPos);

    const p = this.palette(el);
    this.uniforms.uSunDir.value.copy(sunDir);
    this.uniforms.uZenith.value.copy(p.zenith);
    this.uniforms.uHorizon.value.copy(p.horizon);
    this.uniforms.uSunTint.value.copy(p.sun);
    this.uniforms.uStar.value = clamp(-el * 6, 0, 1);

    this.sun.intensity = night ? 0.22 : Math.max(0.05, p.sunI);
    this.sun.color.copy(night ? this._c1.set('#8fa8d8') : p.sun);
    this.hemi.intensity = Math.max(0.1, p.amb);
    this.hemi.color.copy(p.zenith).lerp(this._c2.set('#ffffff'), 0.4);
    this.scene.fog.color.copy(p.fog);

    this.cloudMat.opacity = night ? 0.35 : 0.82;
    this.cloudMat.color.copy(p.horizon).lerp(this._c2.set('#ffffff'), night ? 0.15 : 0.75);
    for (const c of this.clouds.children) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > 900) c.position.x = -900;
    }
    this.aurora.uniforms.uTime.value += dt;
    this.aurora.uniforms.uNight.value = clamp(-el * 5, 0, 1);

    this.night = night;
    this.sunElevation = el;
  }
}
