/**
 * Small DOM + UI helpers. `h()` builds elements safely (text is never parsed
 * as HTML), so customer data like emails can't inject markup.
 */

/**
 * h("button.btn.btn--sm", { type: "button", onclick }, "Save")
 * Attributes starting with "on" become event listeners; `dataset`, `style`
 * objects are applied; null/false children are skipped.
 */
export function h(selector, attrs = {}, ...children) {
  const [tag, ...classes] = selector.split(".");
  const el = document.createElement(tag || "div");
  if (classes.length) el.className = classes.join(" ");

  if (attrs === null || typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs)) {
    if (attrs !== null && attrs !== undefined && attrs !== false) children.unshift(attrs);
    attrs = {};
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k === "style") Object.assign(el.style, v); // CSSOM: allowed by our CSP (style attributes are not)
    else if (k === "class") el.className += (el.className ? " " : "") + v;
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = Boolean(v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** replaceChildren that skips null/false (avoids literal "null" text). */
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

/** Inline SVG icon from a path string. */
export function icon(d) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

export const ICONS = {
  up: "M12 19V5M5 12l7-7 7 7",
  down: "M12 5v14M19 12l-7 7-7-7",
  trash: "M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14",
  copy: "M8 8h12v12H8zM4 16V4h12",
  plus: "M12 5v14M5 12h14",
  download: "M12 4v12M6 10l6 6 6-6M4 20h16",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  search: "M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16zM21 21l-4.3-4.3",
};

/* ---- toasts ------------------------------------------------------------ */

export function toast(message, type = "ok") {
  const el = h(`div.toast.toast--${type}`, { role: type === "error" ? "alert" : "status" }, message);
  document.getElementById("toasts").append(el);
  setTimeout(() => el.remove(), type === "error" ? 6000 : 3200);
}

/* ---- confirm dialog ---------------------------------------------------- */

export function confirmDialog({ title, text, ok = "Confirm" }) {
  const dialog = document.getElementById("confirm");
  dialog.querySelector("#confirm-title").textContent = title;
  dialog.querySelector("#confirm-text").textContent = text;
  dialog.querySelector("#confirm-ok").textContent = ok;
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok"), { once: true });
  });
}

/* ---- formatting -------------------------------------------------------- */

export function formatPhone(e164) {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164 || "");
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164 || "";
}

export function formatDateTime(iso, timeZone) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }).format(new Date(iso));
}

export function formatDay(key) {
  const d = new Date(`${key}T12:00:00Z`);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "short", day: "numeric" }).format(d);
}

export const fmtInt = (n) => new Intl.NumberFormat("en-CA").format(n || 0);

export function pct(part, whole, digits = 1) {
  if (!whole) return "0%";
  const v = (part / whole) * 100;
  return `${v < 10 && v > 0 ? v.toFixed(digits) : Math.round(v * 10) / 10}%`;
}

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/** Show a field-level error coming back from the API. */
export function markInvalid(root, field) {
  if (!field) return;
  const input = root.querySelector(`[name="${CSS.escape(field)}"]`);
  if (input) { input.setAttribute("aria-invalid", "true"); input.focus(); }
}

/* ---- redeem dialog (with "item given" note) ---------------------------- */

export const NOTE_MAX = 300;

/**
 * Ask staff to confirm a redemption and describe what the customer got.
 * Resolves to the note string ("" allowed) or null if cancelled.
 */
export function redeemDialog(entry) {
  const note = h("textarea.textarea", {
    name: "note", rows: 3, maxlength: NOTE_MAX,
    placeholder: "e.g. Blue table lamp from the showcase",
  });
  const count = h("span.field__help", `0 / ${NOTE_MAX}`);
  note.addEventListener("input", () => { count.textContent = `${note.value.length} / ${NOTE_MAX}`; });

  const dialog = h("dialog.confirm.redeem-dialog",
    h("form", { method: "dialog" },
      h("h2.confirm__title", "Mark as redeemed?"),
      h("div.redeem-summary",
        h("p.redeem-summary__prize", entry.prizeName),
        h("p.redeem-summary__code.mono", entry.code),
      ),
      h("label.field.mt",
        h("span.field__label", "Note: item given to the customer"),
        note,
        count,
      ),
      h("div.confirm__actions",
        h("button.btn.btn--ghost", { value: "cancel", type: "submit" }, "Cancel"),
        h("button.btn.btn--primary", { value: "ok", type: "submit" }, "✓ Mark redeemed"),
      ),
    ),
  );
  document.body.append(dialog);
  dialog.showModal();
  note.focus();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      const ok = dialog.returnValue === "ok";
      const value = note.value.trim();
      dialog.remove();
      resolve(ok ? value : null);
    }, { once: true });
  });
}
