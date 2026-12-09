/**
 * Prize wheel — SVG renderer + spin animation.
 * Draws any number of segments from the prize list, so the admin can
 * add/remove prizes without touching code.
 */
const SVG_NS = "http://www.w3.org/2000/svg";
const C = 300;             // centre of the 600×600 viewBox
const R_RIM = 300;         // navy outer rim
const R_RING = 262;        // yellow ring
const R_FACE = 252;        // segment radius
const R_BULBS = 281;       // light bulbs on the rim
const BULB_COUNT = 20;
const LABEL_R = 168;       // where label text is centred along the radius
const LABEL_MAX = 150;     // max text length (svg units) before shrinking

export class Wheel {
  /**
   * @param {SVGGElement} rotor  the <g> that rotates
   * @param {Element} pointer    the pin at the top (gets a "tick" class)
   */
  constructor(rotor, pointer) {
    this.rotor = rotor;
    this.svg = rotor.ownerSVGElement;
    this.pointer = pointer;
    this.rotation = 0;   // degrees, clockwise
    this.prizes = [];
    this.labels = [];
    this.seg = 0;
  }

  render(prizes) {
    this.prizes = prizes;
    this.seg = 360 / prizes.length;
    this.drawFrame();
    this.rotor.replaceChildren();
    this.labels = [];

    const faces = el("g");
    const lines = el("g", { stroke: "var(--c-navy)", "stroke-width": 3, "stroke-linecap": "round" });
    const texts = el("g");

    prizes.forEach((prize, i) => {
      const start = i * this.seg;
      const end = start + this.seg;
      faces.append(el("path", { d: wedgePath(start, end, R_FACE), class: `t-${prize.color}`, fill: "var(--bg)" }));

      const [x, y] = polar(start, R_FACE);
      lines.append(el("line", { x1: C, y1: C, x2: x, y2: y }));

      const label = el("g", { class: `wheel__label t-${prize.color}` });
      const title = el("text", { class: "wheel__label-title", "text-anchor": "middle", y: -3, fill: "var(--fg)" });
      title.textContent = prize.wheelTitle;
      const sub = el("text", { class: "wheel__label-sub", "text-anchor": "middle", y: 19, fill: "var(--fg2)" });
      sub.textContent = prize.wheelSub || "";
      label.append(title, sub);
      texts.append(label);
      this.labels.push({ node: label, title, sub, centre: start + this.seg / 2 });
    });

    this.rotor.append(faces, lines, texts);
    this.applyRotation();
    this.orientLabels();
    // Fonts change text widths — fit labels once they are ready.
    (document.fonts?.ready ?? Promise.resolve()).then(() => this.fitLabels());
  }

  /** Static parts that never rotate: rim, sparkling bulbs, yellow ring. */
  drawFrame() {
    this.svg.querySelector(".wheel__frame")?.remove();
    this.svg.querySelector(".wheel__defs")?.remove();

    // Soft glow used by the bulbs (an SVG filter — allowed by our CSP).
    const defs = el("defs", { class: "wheel__defs" });
    const glow = el("filter", { id: "wheel-bulb-glow", x: "-100%", y: "-100%", width: "300%", height: "300%" });
    glow.append(el("feGaussianBlur", { stdDeviation: "3.2" }));
    defs.append(glow);
    this.svg.insertBefore(defs, this.svg.firstChild);

    const frame = el("g", { class: "wheel__frame" });
    frame.append(el("circle", { cx: C, cy: C, r: R_RIM, fill: "var(--c-navy)" }));
    for (let i = 0; i < BULB_COUNT; i++) {
      const [x, y] = polar((i + 0.5) * (360 / BULB_COUNT), R_BULBS);
      const bulb = el("g", { class: `wheel__bulb ${i % 2 ? "is-pink" : "is-white"}` });
      bulb.style.setProperty("--i", i); // CSSOM — allowed by our CSP
      bulb.append(
        el("circle", { class: "wheel__bulb-glow", cx: x, cy: y, r: 11, filter: "url(#wheel-bulb-glow)" }),
        el("circle", { class: "wheel__bulb-core", cx: x, cy: y, r: 6.5 }),
        el("circle", { class: "wheel__bulb-shine", cx: x - 2, cy: y - 2.2, r: 1.8 }),
      );
      frame.append(bulb);
    }
    frame.append(el("circle", { cx: C, cy: C, r: R_RING, fill: "var(--c-gold)" }));
    frame.append(el("circle", { cx: C, cy: C, r: R_FACE + 1.5, fill: "var(--c-navy)" }));
    this.svg.insertBefore(frame, this.rotor);
  }

  /** Shrink any label that is too long for its slice. */
  fitLabels() {
    for (const { title, sub } of this.labels) {
      for (const t of [title, sub]) {
        t.style.fontSize = "";
        const len = t.getComputedTextLength();
        if (len > LABEL_MAX) {
          const size = parseFloat(getComputedStyle(t).fontSize);
          t.style.fontSize = `${(size * LABEL_MAX) / len}px`;
        }
      }
    }
  }

  /**
   * Keep text readable: labels on the left half of the wheel are turned
   * 180° so they never read upside down when the wheel is at rest.
   */
  orientLabels() {
    for (const l of this.labels) {
      const abs = mod(l.centre + this.rotation, 360);
      const flip = abs > 180 && abs < 360;
      l.node.setAttribute(
        "transform",
        `rotate(${l.centre - 90} ${C} ${C}) translate(${C + LABEL_R} ${C})${flip ? " rotate(180)" : ""}`,
      );
    }
  }

  /**
   * Spin so that the segment for `prizeId` stops under the pointer.
   * @returns {Promise<void>} resolves when the wheel has stopped
   */
  spinTo(prizeId, { duration = 5600, turns = 6 } = {}) {
    const index = this.prizes.findIndex((p) => p.id === prizeId);
    if (index < 0) return Promise.reject(new Error(`Unknown prize ${prizeId}`));

    const centre = (index + 0.5) * this.seg;
    const jitter = (Math.random() - 0.5) * this.seg * 0.6; // land off-centre, never on a line
    const from = this.rotation;
    const finalMod = mod(-centre - jitter, 360);
    const to = from + turns * 360 + mod(finalMod - mod(from, 360), 360);

    let lastSeg = this.segmentUnderPointer(from);
    let lastTick = 0;

    return new Promise((resolve) => {
      const t0 = performance.now();
      const frame = (now) => {
        const t = Math.min(1, (now - t0) / duration);
        this.rotation = from + (to - from) * easeOutQuart(t);
        this.applyRotation();

        const segNow = this.segmentUnderPointer(this.rotation);
        if (segNow !== lastSeg && now - lastTick > 45) {
          this.tick();
          lastTick = now;
        }
        lastSeg = segNow;

        if (t < 1) {
          requestAnimationFrame(frame);
        } else {
          this.rotation = mod(to, 360);
          this.applyRotation();
          this.settleLabels().then(resolve);
        }
      };
      requestAnimationFrame(frame);
    });
  }

  /** Jump straight to a prize with no animation (e.g. returning visitor). */
  showPrize(prizeId) {
    const index = this.prizes.findIndex((p) => p.id === prizeId);
    if (index < 0) return;
    this.rotation = mod(-(index + 0.5) * this.seg, 360);
    this.applyRotation();
    this.orientLabels();
  }

  /** Fade labels out, re-orient for readability, fade back in. */
  settleLabels() {
    return new Promise((resolve) => {
      this.labels.forEach((l) => l.node.classList.add("is-hidden"));
      setTimeout(() => {
        this.orientLabels();
        this.labels.forEach((l) => l.node.classList.remove("is-hidden"));
        resolve();
      }, 180);
    });
  }

  /**
   * Light show: "idle" (gentle twinkle), "spinning" (fast chase),
   * "won" (all flash, then back to idle).
   */
  setMode(mode) {
    const host = this.svg.closest(".wheel") || this.svg;
    clearTimeout(this.modeTimer);
    host.classList.toggle("is-spinning", mode === "spinning");
    host.classList.toggle("is-won", mode === "won");
    if (mode === "won") this.modeTimer = setTimeout(() => this.setMode("idle"), 2600);
  }

  segmentUnderPointer(rotation) {
    return Math.floor(mod(-rotation, 360) / this.seg);
  }

  applyRotation() {
    this.rotor.setAttribute("transform", `rotate(${this.rotation} ${C} ${C})`);
  }

  tick() {
    if (!this.pointer) return;
    this.pointer.classList.remove("is-ticking");
    void this.pointer.getBoundingClientRect(); // restart animation
    this.pointer.classList.add("is-ticking");
  }
}

/* ---- geometry helpers --------------------------------------------------- */

/** Angle in degrees, 0 = top, clockwise. */
function polar(deg, r) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [round(C + r * Math.cos(rad)), round(C + r * Math.sin(rad))];
}

function wedgePath(a0, a1, r) {
  const [x0, y0] = polar(a0, r);
  const [x1, y1] = polar(a1, r);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${C} ${C}L${x0} ${y0}A${r} ${r} 0 ${large} 1 ${x1} ${y1}Z`;
}

function el(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

const mod = (n, m) => ((n % m) + m) % m;
const round = (n) => Math.round(n * 100) / 100;
const easeOutQuart = (t) => 1 - (1 - t) ** 4;
