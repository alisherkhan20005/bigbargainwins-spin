/**
 * Spin sound. Phones (especially iPhone) only allow audio that starts from a
 * tap, and our sound starts a moment later (after the server replies), so we
 * "unlock" the audio element on the visitor's first tap.
 */
const FALLBACK_DURATION = 3.7; // seconds — length of assets/audio/spin.mp3

export class SpinSound {
  constructor(src) {
    this.audio = new Audio(src);
    this.audio.preload = "auto";
    this.unlocked = false;
    this.enabled = true;
    this.playing = false;
    this.audio.addEventListener("ended", () => { this.playing = false; });

    const unlock = () => this.unlock();
    ["pointerdown", "keydown", "touchend"].forEach((evt) =>
      document.addEventListener(evt, unlock, { once: true, capture: true, passive: true }),
    );
  }

  /** Spin length in ms, so the wheel stops exactly when the ticking ends. */
  get durationMs() {
    const d = this.audio.duration;
    return Math.round((Number.isFinite(d) && d > 1 ? d : FALLBACK_DURATION) * 1000);
  }

  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    const a = this.audio;
    a.muted = true;
    a.play()
      .then(() => {
        if (this.playing) return; // the real spin sound already started — leave it
        a.pause(); a.currentTime = 0; a.muted = false;
      })
      .catch(() => { a.muted = false; this.unlocked = false; });
  }

  play() {
    if (!this.enabled) return;
    const a = this.audio;
    this.playing = true;
    a.muted = false;
    a.currentTime = 0;
    a.play().catch(() => { /* blocked by the browser — the spin still works silently */ });
  }

  stop() {
    this.playing = false;
    this.audio.pause();
    this.audio.currentTime = 0;
  }
}
