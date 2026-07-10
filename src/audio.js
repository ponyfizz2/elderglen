// Fully procedural ambience via Web Audio — no audio files, nothing to license.
// Layers: wind (filtered noise), water (distance-faded noise), day birdsong,
// night crickets, footsteps, and a slow generative pentatonic music pad.

import { riverZ, LAKE_CENTER, WATER_Y, heightAt } from './terrain.js';
import { clamp, lerp } from './noise.js';

export class Ambience {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.volume = 0.7;
    this.started = false;
    this.day = 1;
  }

  // Must be called from a user gesture.
  start() {
    if (this.started) return;
    this.started = true;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);

    this.noiseBuf = this.makeNoise(4);
    this.wind = this.makeWind();
    this.water = this.makeWater();
    this.music = this.makeMusic();
    this.scheduleBirds();
    this.scheduleCrickets();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
  }

  makeNoise(seconds) {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  loopNoise() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.start();
    return src;
  }

  makeWind() {
    const ctx = this.ctx;
    const src = this.loopNoise();
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 320;
    filter.Q.value = 0.6;
    const gain = ctx.createGain();
    gain.gain.value = 0.05;
    // slow gusting
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.028;
    lfo.connect(lfoGain).connect(gain.gain);
    lfo.start();
    const lfo2 = ctx.createOscillator();
    lfo2.frequency.value = 0.045;
    const lfo2Gain = ctx.createGain();
    lfo2Gain.gain.value = 140;
    lfo2.connect(lfo2Gain).connect(filter.frequency);
    lfo2.start();
    src.connect(filter).connect(gain).connect(this.master);
    return { gain, filter };
  }

  makeWater() {
    const ctx = this.ctx;
    const src = this.loopNoise();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 900;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 250;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(hp).connect(lp).connect(gain).connect(this.master);
    return { gain };
  }

  chirp(startFreq, endFreq, dur, when, vol = 0.06) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, when);
    osc.frequency.exponentialRampToValueAtTime(endFreq, when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(vol, when + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    osc.connect(g).connect(this.master);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }

  scheduleBirds() {
    const loop = () => {
      if (this.day > 0.3 && Math.random() < 0.75) {
        const t = this.ctx.currentTime + Math.random() * 0.4;
        const base = 1800 + Math.random() * 1800;
        const n = 2 + (Math.random() * 4 | 0);
        for (let i = 0; i < n; i++) {
          this.chirp(base * (0.9 + Math.random() * 0.25), base * (1.1 + Math.random() * 0.5),
            0.06 + Math.random() * 0.1, t + i * (0.09 + Math.random() * 0.12), 0.028 * this.day);
        }
      }
      this.birdTimer = setTimeout(loop, 1600 + Math.random() * 5200);
    };
    loop();
  }

  scheduleCrickets() {
    const loop = () => {
      const night = 1 - this.day;
      if (night > 0.4 && Math.random() < 0.85) {
        const t = this.ctx.currentTime;
        const f = 4200 + Math.random() * 600;
        for (let i = 0; i < 6; i++) {
          this.chirp(f, f * 1.02, 0.03, t + i * 0.07, 0.012 * night);
        }
      }
      this.cricketTimer = setTimeout(loop, 700 + Math.random() * 2400);
    };
    loop();
  }

  // Slow generative pad: soft pentatonic dyads with long envelopes + echo.
  makeMusic() {
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.gain.value = 0.16;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1400;
    const delay = ctx.createDelay(2);
    delay.delayTime.value = 0.9;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    delay.connect(fb).connect(delay);
    bus.connect(lp).connect(this.master);
    lp.connect(delay);
    delay.connect(this.master);

    const scale = [220, 261.63, 293.66, 329.63, 392, 440, 523.25]; // A minor pentatonic-ish
    const playNote = (freq, when, dur, vol) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(vol, when + dur * 0.4);
      g.gain.linearRampToValueAtTime(0, when + dur);
      osc.connect(g).connect(bus);
      osc.start(when);
      osc.stop(when + dur + 0.1);
    };
    const loop = () => {
      const t = this.ctx.currentTime + 0.2;
      const root = scale[(Math.random() * scale.length) | 0];
      playNote(root, t, 7 + Math.random() * 4, 0.11);
      if (Math.random() < 0.7) playNote(root * (Math.random() < 0.5 ? 1.5 : 1.335), t + 1.5, 6, 0.07);
      if (Math.random() < 0.35) playNote(root * 2, t + 3.5, 5, 0.045);
      this.musicTimer = setTimeout(loop, 6500 + Math.random() * 5500);
    };
    loop();
    return { bus };
  }

  footstep(inWater) {
    if (!this.started) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = inWater ? 0.5 : 0.9 + Math.random() * 0.3;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = inWater ? 700 : 400 + Math.random() * 250;
    const g = ctx.createGain();
    const vol = inWater ? 0.11 : 0.05 + Math.random() * 0.02;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (inWater ? 0.28 : 0.13));
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 3, 0.3);
  }

  discoveryChime() {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    [523.25, 659.26, 783.99].forEach((f, i) => {
      this.chirp(f, f, 1.6 - i * 0.2, t + i * 0.22, 0.05);
    });
  }

  update(playerPos, dayFactor) {
    if (!this.started) return;
    this.day = dayFactor;
    // wind picks up with altitude
    const alt = clamp((playerPos.y - 8) / 60, 0, 1);
    this.wind.gain.gain.setTargetAtTime(0.045 + alt * 0.09, this.ctx.currentTime, 0.5);

    // water volume from distance to river curve or lake shore
    const riverD = Math.abs(playerPos.z - riverZ(playerPos.x));
    const lakeD = Math.max(0, Math.hypot(playerPos.x - LAKE_CENTER.x, playerPos.z - LAKE_CENTER.z) - LAKE_CENTER.r);
    const waterD = Math.min(riverD, lakeD);
    const waterVol = lerp(0.16, 0, clamp(waterD / 70, 0, 1));
    this.water.gain.gain.setTargetAtTime(waterVol, this.ctx.currentTime, 0.4);
  }
}
