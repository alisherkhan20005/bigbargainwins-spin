/**
 * Game audio: background music loop + UI sound effects (same sounds as the
 * promo video). Uses the Web Audio API so the music loops without gaps and
 * effects play instantly.
 *
 * Phones only allow sound after a tap, so nothing plays until the visitor's
 * first tap/click/key press. Visitors can mute everything with the 🔊 button
 * (remembered on their device). The owner can switch music or all sounds off
 * in Admin → Settings.
 */
const FILES = {
  music: "assets/audio/music-loop.mp3",
  click: "assets/audio/sfx-click.mp3",
  win: "assets/audio/sfx-win.mp3",
  claim: "assets/audio/sfx-claim.mp3",
};
const LOOP_SECONDS = 17.142857; // 8 bars at 112 bpm (see tools/make-sounds.py)
const MUSIC_VOLUME = 0.32;
const DUCKED_VOLUME = 0.06;
const MUTE_KEY = "bbw-sound";

export class GameAudio {
  /**
   * @param {{ enabled: boolean, music: boolean }} opts — from the admin settings
   * @param {(muted: boolean) => void} onMuteChange — e.g. mute the spin sound too
   */
  constructor({ enabled = true, music = true } = {}, onMuteChange = () => {}) {
    this.enabled = enabled;
    this.musicOn = enabled && music;
    this.onMuteChange = onMuteChange;
    this.muted = readMuted();
    this.ctx = null;
    this.buffers = {};
    this.musicSrc = null;
    this.ducks = 0;

    if (!this.enabled) return;
    this.button = this._makeButton();
    const start = () => this._start();
    ["pointerdown", "keydown", "touchend"].forEach((evt) =>
      document.addEventListener(evt, start, { once: true, capture: true, passive: true }));
    // Pause the music when the tab is hidden; resume when it's back.
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend();
      else if (!this.muted) this.ctx.resume();
    });
    // Start downloading the sounds once the page has loaded (doesn't slow the page).
    const prefetch = () => Object.values(FILES).forEach((u) => fetch(u, { priority: "low" }).catch(() => {}));
    if (document.readyState === "complete") setTimeout(prefetch, 800);
    else addEventListener("load", () => setTimeout(prefetch, 800), { once: true });
  }

  /** Play a short effect: "click" | "win" | "claim". */
  play(name, volume = 1) {
    if (!this.enabled || this.muted || !this.ctx) return;
    const buf = this.buffers[name];
    if (!buf) {
      // First tap was this button and the sounds are still loading: play it if it arrives quickly.
      const asked = performance.now();
      this.loading?.then(() => { if (this.buffers[name] && performance.now() - asked < 600) this.play(name, volume); });
      return;
    }
    const src = this.ctx.createBufferSource();
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.buffer = buf;
    src.connect(g).connect(this.master);
    src.start();
  }

  /** Lower the music while the wheel's own spin sound plays. */
  duck(ms) {
    if (!this.musicGain) return;
    const now = this.ctx.currentTime;
    const g = this.musicGain.gain;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(DUCKED_VOLUME, now, 0.08);
    g.setTargetAtTime(MUSIC_VOLUME, now + ms / 1000, 0.25);
  }

  setMuted(muted) {
    this.muted = muted;
    try { localStorage.setItem(MUTE_KEY, muted ? "off" : "on"); } catch { /* private mode */ }
    this._paintButton();
    this.onMuteChange(muted);
    if (!this.ctx) { if (!muted) this._start(); return; }
    if (muted) this.ctx.suspend();
    else { this.ctx.resume(); this._startMusic(); }
  }

  /* ---- internals ---- */

  async _start() {
    if (this.ctx || !this.enabled) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    if (this.muted) { this.ctx.suspend(); }
    this.loading = Promise.all(Object.entries(FILES).map(async ([name, url]) => {
      if (name === "music" && !this.musicOn) return;
      try {
        const res = await fetch(url);
        this.buffers[name] = await this._decode(await res.arrayBuffer());
      } catch { /* missing sound: the game still works silently */ }
    }));
    await this.loading;
    this._startMusic();
  }

  _decode(data) {
    // Safari < 14.1 only supports the callback form.
    return new Promise((resolve, reject) => this.ctx.decodeAudioData(data, resolve, reject));
  }

  _startMusic() {
    if (!this.musicOn || this.musicSrc || this.muted || !this.buffers.music) return;
    const buf = this.buffers.music;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    // MP3 files can carry a few ms of encoder padding; loop on the exact musical length.
    const pad = Math.max(0, buf.duration - LOOP_SECONDS);
    src.loopStart = Math.min(pad, 0.06);
    src.loopEnd = src.loopStart + Math.min(LOOP_SECONDS, buf.duration);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.setValueAtTime(0, this.ctx.currentTime);
    this.musicGain.gain.linearRampToValueAtTime(MUSIC_VOLUME, this.ctx.currentTime + 1.2); // gentle fade-in
    src.connect(this.musicGain).connect(this.master);
    src.start(0, src.loopStart);
    this.musicSrc = src;
  }

  _makeButton() {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "sound-toggle";
    b.innerHTML =
      '<svg class="sound-toggle__on" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.6 6a8.5 8.5 0 0 1 0 12"/></svg>' +
      '<svg class="sound-toggle__off" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9.5l5 5m0-5l-5 5"/></svg>';
    b.addEventListener("click", () => this.setMuted(!this.muted));
    document.body.append(b);
    this.button = b;
    this._paintButton();
    return b;
  }

  _paintButton() {
    if (!this.button) return;
    this.button.setAttribute("aria-pressed", String(this.muted));
    this.button.setAttribute("aria-label", this.muted ? "Turn sound on" : "Turn sound off");
    this.button.title = this.muted ? "Sound off" : "Sound on";
    this.button.classList.toggle("is-muted", this.muted);
  }
}

function readMuted() {
  try { return localStorage.getItem(MUTE_KEY) === "off"; } catch { return false; }
}
