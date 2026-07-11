// HUD + panels: compass strip, discovery counter, interact prompt, discovery
// toasts, journal, pause/settings, and the touch-UI toggles.

import { POIS } from './world.js';

const $ = (id) => document.getElementById(id);

export class UI {
  constructor(player, ambience, sky, onQualityChange, onStyleChange) {
    this.player = player;
    this.ambience = ambience;
    this.sky = sky;
    this.discovered = new Set();
    this.toastTimer = null;

    this.buildCompass();
    this.updateCounter();

    if (player.isTouch) {
      $('touch-ui').classList.remove('hidden');
      $('start-hint').textContent = 'Drag right side to look · left stick to walk';
    }

    // --- key bindings
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyJ') this.toggleJournal();
      if (e.code === 'Escape') {
        if (!$('journal').classList.contains('hidden')) this.toggleJournal();
        else this.togglePause();
      }
      if (e.code === 'KeyE' && this.nearPoi) this.discover(this.nearPoi);
    });
    // Browsers exit pointer lock on Esc before the keydown reaches us —
    // treat an unexpected unlock as "open the pause menu".
    document.addEventListener('pointerlockchange', () => {
      if (!document.pointerLockElement && !this.player.isTouch &&
          $('journal').classList.contains('hidden') && $('pause').classList.contains('hidden') &&
          this.interacted) {
        this.togglePause(true);
      }
    });

    $('resume-btn').addEventListener('click', () => this.togglePause(false));
    $('touch-journal').addEventListener('click', () => this.toggleJournal());
    $('touch-interact').addEventListener('click', () => { if (this.nearPoi) this.discover(this.nearPoi); });

    // --- settings
    $('opt-volume').addEventListener('input', (e) => ambience.setVolume(parseFloat(e.target.value)));
    $('opt-daylen').addEventListener('change', (e) => {
      sky.lockDay = e.target.value === 'day';
      if (!sky.lockDay) sky.dayLength = parseFloat(e.target.value);
    });
    $('opt-quality').addEventListener('change', (e) => onQualityChange(e.target.value));
    $('opt-style').addEventListener('change', (e) => onStyleChange(e.target.value));

    // --- first interaction: start audio, hide hint
    const firstInteract = () => {
      this.interacted = true;
      ambience.start();
      $('start-hint').style.transition = 'opacity 1.2s';
      $('start-hint').style.opacity = '0';
      setTimeout(() => $('start-hint').classList.add('hidden'), 1300);
      removeEventListener('pointerdown', firstInteract);
      removeEventListener('keydown', firstInteract);
    };
    addEventListener('pointerdown', firstInteract);
    addEventListener('keydown', firstInteract);
  }

  buildCompass() {
    const strip = $('compass-strip');
    // repeated cardinal band so it can scroll seamlessly
    const labels = ['N', '·', 'NE', '·', 'E', '·', 'SE', '·', 'S', '·', 'SW', '·', 'W', '·', 'NW', '·'];
    let html = '';
    for (let r = 0; r < 3; r++) {
      for (const l of labels) {
        html += `<span class="${l.length <= 2 && l !== '·' ? 'cardinal' : ''}">${l}</span>`;
      }
    }
    strip.innerHTML = html;
    this.bandWidth = labels.length * 60;
  }

  updateCounter() {
    $('discovery-count').textContent = `${this.discovered.size} / ${POIS.length} places`;
  }

  toggleJournal(force) {
    const el = $('journal');
    const show = force !== undefined ? force : el.classList.contains('hidden');
    el.classList.toggle('hidden', !show);
    this.player.paused = show || !$('pause').classList.contains('hidden');
    if (show) {
      document.exitPointerLock?.();
      const entries = $('journal-entries');
      if (this.discovered.size === 0) {
        entries.innerHTML = '<p class="empty">Nothing yet. Follow the glowing lights.</p>';
      } else {
        entries.innerHTML = POIS.filter(p => this.discovered.has(p.id))
          .map(p => `<div class="entry"><h4>${p.title}</h4><p>${p.text}</p></div>`).join('');
      }
    }
  }

  togglePause(force) {
    const el = $('pause');
    const show = force !== undefined ? force : el.classList.contains('hidden');
    el.classList.toggle('hidden', !show);
    this.player.paused = show || !$('journal').classList.contains('hidden');
    if (show) document.exitPointerLock?.();
  }

  discover(poi) {
    if (this.discovered.has(poi.id)) {
      this.showToast(poi.title, poi.text);
      return;
    }
    this.discovered.add(poi.id);
    if (poi.beacon) poi.beacon.discovered = true;
    this.ambience.discoveryChime();
    this.showToast(`✦ ${poi.title}`, poi.text + ' — added to your journal.');
    this.updateCounter();
  }

  showToast(title, text) {
    const toast = $('toast');
    toast.innerHTML = `<h3>${title}</h3><p>${text}</p>`;
    toast.classList.remove('hidden');
    toast.style.opacity = '1';
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      toast.style.opacity = '0';
      this.toastTimer = setTimeout(() => toast.classList.add('hidden'), 1100);
    }, 6500);
  }

  update() {
    // compass scroll: yaw 0 = facing -z = north; heading runs clockwise
    const heading = ((-this.player.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const frac = heading / (Math.PI * 2);
    const container = $('compass').clientWidth;
    // center of band r=1, offset by heading
    const x = -this.bandWidth - frac * this.bandWidth + container / 2 - 30;
    $('compass-strip').style.transform = `translateX(${x}px)`;

    // proximity to POIs
    this.nearPoi = null;
    let best = 49;
    for (const p of POIS) {
      const d2 = (this.player.pos.x - p.pos.x) ** 2 + (this.player.pos.z - p.pos.z) ** 2;
      if (d2 < best) { best = d2; this.nearPoi = p; }
    }
    const prompt = $('interact-prompt');
    const touchBtn = $('touch-interact');
    if (this.nearPoi && !this.player.paused) {
      prompt.classList.remove('hidden');
      $('interact-label').textContent = this.discovered.has(this.nearPoi.id)
        ? `Revisit ${this.nearPoi.title}` : 'Examine';
      touchBtn.classList.remove('hidden');
    } else {
      prompt.classList.add('hidden');
      touchBtn.classList.add('hidden');
    }
  }
}
