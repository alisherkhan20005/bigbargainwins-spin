/**
 * Prizes & chances — edit every slice of the wheel with a live preview.
 * All changes are kept locally until "Save changes" (one transaction).
 */
import { api } from "../api.js";
import { h, fill, icon, ICONS, toast, confirmDialog, debounce, pct } from "../ui.js";
import { Wheel } from "../../../assets/js/wheel.js";
import { SpinSound } from "../../../assets/js/sound.js";

const COLORS = [
  ["pink", "Pink"], ["rose", "Rose"], ["magenta", "Magenta"], ["yellow", "Yellow"],
  ["gold", "Gold"], ["cream", "Cream"], ["navy", "Navy (yellow text)"], ["navy-alt", "Navy (pink text)"],
];
const MAX_PRIZES = 24;
let tempId = -1;

export default {
  title: "Prizes & chances",

  async mount({ root, actions }) {
    let saved = (await api("/prizes")).prizes;
    let list = clone(saved);

    /* ---- layout ------------------------------------------------------- */
    const listEl = h("div.prize-list");
    const addBtn = h("button.btn", { type: "button", onclick: addPrize }, icon(ICONS.plus), "Add prize");
    actions.replaceChildren(addBtn);

    const wheelHost = buildWheelDom();
    const wheel = new Wheel(wheelHost.rotor, wheelHost.pointer);
    const sound = new SpinSound("../assets/audio/spin.mp3");
    const testBtn = h("button.btn.btn--sm", { type: "button", onclick: testSpin }, "Test spin");
    const summary = h("div.summary");

    const savebar = h("div.savebar", { role: "region", "aria-label": "Unsaved changes" },
      h("span.savebar__text", "You have unsaved changes"),
      h("div.main__actions",
        h("button.btn.btn--ghost.btn--sm", { type: "button", onclick: discard }, "Discard"),
        h("button.btn.btn--primary", { type: "button", onclick: save }, "Save changes"),
      ),
    );

    root.replaceChildren(
      h("div.prizes-layout",
        h("div.stack",
          h("p.notice", "Chances are relative: a prize with 10 is twice as likely as one with 5. They don't have to add up to 100. Set a daily limit to cap how many times a prize can be won per day (leave empty for no limit)."),
          listEl,
        ),
        h("aside.prizes-aside",
          h("div.card.preview", wheelHost.el, h("p.preview__caption", "Live preview — only active prizes appear on the wheel."), h("p.mt", { class: "center" }, testBtn)),
          h("div.card", h("div.card__head", h("h2.card__title", "Summary")), h("div.card__body", summary)),
        ),
      ),
      savebar,
    );

    /* ---- rendering ---------------------------------------------------- */
    const activeList = () => list.filter((p) => p.active);
    const totalWeight = () => activeList().reduce((s, p) => s + (Number(p.weight) || 0), 0);
    const isDirty = () => JSON.stringify(strip(list)) !== JSON.stringify(strip(saved));

    function renderAll() {
      listEl.replaceChildren(...list.map(card));
      refresh();
    }

    function refresh() {
      const total = totalWeight();
      listEl.querySelectorAll(".prize-card").forEach((el, i) => {
        const p = list[i];
        el.classList.toggle("is-inactive", !p.active);
        el.querySelector(".prize-card__num").className = `prize-card__num t-${p.color}`;
        el.querySelector(".prize-card__num").textContent = i + 1;
        el.querySelector(".prize-card__name").textContent = p.name || p.wheelTitle || "New prize";
        el.querySelector(".prize-card__chance").textContent = p.active ? pct(Number(p.weight) || 0, total) : "Off";
        el.querySelector("[data-up]").disabled = i === 0;
        el.querySelector("[data-down]").disabled = i === list.length - 1;
      });
      const active = activeList().length;
      fill(summary,
        row("Active prizes", `${active} / ${MAX_PRIZES}`),
        row("Total of chances", round(total)),
        row("Prizes with a daily limit", list.filter((p) => p.active && p.dailyCap !== null).length),
        active < 2 ? h("p.form-error", "Keep at least 2 active prizes.") : null,
      );
      addBtn.disabled = list.length >= MAX_PRIZES;
      savebar.classList.toggle("is-visible", isDirty());
      updatePreview();
    }

    const updatePreview = debounce(() => {
      const items = activeList().map((p) => ({ ...p, wheelTitle: p.wheelTitle || "…" }));
      if (items.length >= 2) wheel.render(items);
    }, 120);

    function card(p) {
      const set = (key, value, { rerender = false } = {}) => {
        p[key] = value;
        rerender ? renderAll() : refresh();
      };
      const input = (key, label, opts = {}) => {
        const el = h(opts.textarea ? "textarea.textarea" : "input.input", {
          name: key, maxlength: opts.max, placeholder: opts.placeholder || "",
          type: opts.type || (opts.textarea ? null : "text"), min: opts.min, step: opts.step, inputmode: opts.inputmode,
          value: p[key] ?? "",
          oninput: (e) => {
            e.target.removeAttribute("aria-invalid");
            const v = e.target.value;
            if (key === "dailyCap") set(key, v === "" ? null : Math.max(0, Math.floor(Number(v))));
            else if (key === "weight") set(key, v === "" ? 0 : Number(v));
            else set(key, v);
          },
        });
        const control = opts.suffix ? h("div.input-suffix", el, h("span", opts.suffix)) : el;
        return h(`label.field.${opts.span || "c-1"}`, h("span.field__label", label), control, opts.help ? h("span.field__help", opts.help) : null);
      };

      const swatches = h("div.swatches", { role: "group", "aria-label": "Slice colour" },
        COLORS.map(([value, label]) => h(`button.swatch.t-${value}`, {
          type: "button", title: label, "aria-label": label, "aria-pressed": String(p.color === value),
          onclick: (e) => {
            swatches.querySelectorAll(".swatch").forEach((s) => s.setAttribute("aria-pressed", "false"));
            e.currentTarget.setAttribute("aria-pressed", "true");
            set("color", value);
          },
        })),
      );

      const activeToggle = h("label.switch", { title: "Show on wheel" },
        h("input", { type: "checkbox", checked: p.active, onchange: (e) => set("active", e.target.checked) }),
        h("span.switch__track"), h("span.visually-hidden", "Active"),
      );

      return h("article.card.prize-card",
        h("header.prize-card__head",
          h("span.prize-card__num"),
          h("span.prize-card__name"),
          h("span.prize-card__chance", { title: "Chance of winning" }),
          h("div.prize-card__tools",
            activeToggle,
            h("button.icon-btn", { type: "button", "aria-label": "Move up", "data-up": "", onclick: () => move(p, -1) }, icon(ICONS.up)),
            h("button.icon-btn", { type: "button", "aria-label": "Move down", "data-down": "", onclick: () => move(p, 1) }, icon(ICONS.down)),
            h("button.icon-btn", { type: "button", "aria-label": "Duplicate", onclick: () => duplicate(p) }, icon(ICONS.copy)),
            h("button.icon-btn.icon-btn--danger", { type: "button", "aria-label": "Delete", onclick: () => remove(p) }, icon(ICONS.trash)),
          ),
        ),
        h("div.prize-card__body",
          input("wheelTitle", "Wheel text", { max: 18, span: "c-2", placeholder: "e.g. $5 OFF" }),
          input("wheelSub", "Wheel small text", { max: 24, span: "c-2", placeholder: "e.g. $30+ spend" }),
          input("weight", "Chance", { type: "number", min: 0, step: "any", inputmode: "decimal" }),
          input("dailyCap", "Daily limit", { type: "number", min: 0, step: 1, inputmode: "numeric", placeholder: "No limit" }),
          input("name", "Prize name (list + result)", { max: 120, span: "c-3" }),
          h("div.field.c-3", h("span.field__label", "Colour"), swatches),
          input("description", "Result description", { max: 300, span: "c-6", textarea: true }),
        ),
      );
    }

    /* ---- actions ------------------------------------------------------ */
    function addPrize() {
      if (list.length >= MAX_PRIZES) return;
      list.push({ id: tempId--, wheelTitle: "", wheelSub: "", name: "", description: "", weight: 1, color: "pink", dailyCap: null, active: true });
      renderAll();
      const last = listEl.lastElementChild;
      last.scrollIntoView({ behavior: "smooth", block: "center" });
      last.querySelector("input[name=wheelTitle]").focus({ preventScroll: true });
    }

    function duplicate(p) {
      if (list.length >= MAX_PRIZES) return toast(`The wheel can have up to ${MAX_PRIZES} prizes.`, "error");
      list.splice(list.indexOf(p) + 1, 0, { ...clone(p), id: tempId-- });
      renderAll();
    }

    function move(p, dir) {
      const i = list.indexOf(p);
      const j = i + dir;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      renderAll();
      listEl.children[j].querySelector(dir < 0 ? "[data-up]" : "[data-down]")?.focus();
    }

    async function remove(p) {
      const ok = await confirmDialog({
        title: "Delete this prize?",
        text: `"${p.name || p.wheelTitle || "New prize"}" will be removed when you save. Past winners keep their codes. Tip: switch it off instead to hide it temporarily.`,
        ok: "Delete",
      });
      if (!ok) return;
      list = list.filter((x) => x !== p);
      renderAll();
    }

    async function discard() {
      list = clone(saved);
      renderAll();
    }

    async function save() {
      const btn = savebar.querySelector(".btn--primary");
      btn.disabled = true;
      try {
        const payload = list.map((p) => ({ ...p, id: p.id > 0 ? p.id : null, weight: Number(p.weight) || 0 }));
        saved = (await api("/prizes", { method: "PUT", body: { prizes: payload } })).prizes;
        list = clone(saved);
        renderAll();
        toast("Prizes saved — the wheel is updated");
      } catch (err) {
        toast(err.message, "error");
        highlightError(err.message);
      } finally {
        btn.disabled = false;
      }
    }

    /** Server errors look like "Prize 3 name is required." → focus that field. */
    function highlightError(message) {
      const m = /^Prize (\d+)/.exec(message || "");
      if (!m) return;
      const cardEl = listEl.children[Number(m[1]) - 1];
      const key = /wheel title/.test(message) ? "wheelTitle" : /wheel subtitle/.test(message) ? "wheelSub"
        : /name/.test(message) ? "name" : /chance/.test(message) ? "weight" : /daily limit/.test(message) ? "dailyCap" : /description/.test(message) ? "description" : null;
      const el = key && cardEl?.querySelector(`[name=${key}]`);
      if (el) { el.setAttribute("aria-invalid", "true"); el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus({ preventScroll: true }); }
    }

    let spinning = false;
    async function testSpin() {
      const items = activeList().filter((p) => Number(p.weight) > 0);
      if (spinning || !items.length) return;
      spinning = true;
      testBtn.disabled = true;
      const total = items.reduce((s, p) => s + Number(p.weight), 0);
      let r = Math.random() * total;
      const pick = items.find((p) => (r -= Number(p.weight)) < 0) || items[items.length - 1];
      sound.play();
      await wheel.spinTo(pick.id, { duration: sound.durationMs, turns: 5 });
      toast(`Preview landed on: ${pick.name || pick.wheelTitle}`);
      spinning = false;
      testBtn.disabled = false;
    }

    renderAll();
    return { isDirty, destroy: () => { savebar.remove(); sound.stop(); } };
  },
};

/* ---- helpers ----------------------------------------------------------- */

function buildWheelDom() {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 600 600");
  svg.setAttribute("class", "wheel__svg");
  svg.setAttribute("aria-hidden", "true");
  const rotor = document.createElementNS(svgNS, "g");
  rotor.setAttribute("class", "wheel__rotor");
  svg.append(rotor);

  const pointer = document.createElementNS(svgNS, "svg");
  pointer.setAttribute("viewBox", "0 0 60 80");
  pointer.setAttribute("class", "wheel__pointer");
  const path = document.createElementNS(svgNS, "path");
  path.setAttribute("d", "M30 77C25 66 6 50 6 30a24 24 0 0 1 48 0c0 20-19 36-24 47z");
  const dot = document.createElementNS(svgNS, "circle");
  dot.setAttribute("cx", "30"); dot.setAttribute("cy", "29"); dot.setAttribute("r", "9");
  pointer.append(path, dot);

  const hub = h("div.wheel__hub", h("img", { src: "../assets/img/bee.webp", alt: "", width: 420, height: 576 }));
  const el = h("div.wheel", { role: "img", "aria-label": "Wheel preview" }, svg, hub, pointer);
  return { el, rotor, pointer };
}

const clone = (v) => structuredClone(v);
const strip = (list) => list.map(({ id, wheelTitle, wheelSub, name, description, weight, color, dailyCap, active }) =>
  ({ id, wheelTitle, wheelSub, name, description, weight: Number(weight) || 0, color, dailyCap, active }));
const round = (n) => Math.round(n * 100) / 100;
const row = (label, value) => h("div.summary__row", h("span", label), h("strong", value));
