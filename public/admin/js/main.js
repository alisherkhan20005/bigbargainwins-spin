/**
 * Admin app entry: login, hash router, shared context, unsaved-change guard.
 */
import { api, setUnauthorizedHandler } from "./api.js";
import { h, toast, confirmDialog } from "./ui.js";
import dashboard from "./views/dashboard.js";
import entries from "./views/entries.js";
import prizes from "./views/prizes.js";
import texts from "./views/texts.js";
import settings from "./views/settings.js";
import redeem from "./views/redeem.js";
import staff from "./views/staff.js";

const VIEWS = { dashboard, redeem, entries, prizes, texts, staff, settings };
// Which pages each role may open (the server enforces the same rules on the API).
const ROLE_VIEWS = {
  admin: Object.keys(VIEWS),
  cashier: ["dashboard", "redeem", "entries"],
};
const HOME = { admin: "dashboard", cashier: "redeem" };
const ROLE_KEY = "bbw-admin-role";
const role = () => (ctx.admin?.role === "cashier" ? "cashier" : "admin");

const $ = (id) => document.getElementById(id);
const dom = {
  login: $("login-screen"),
  loginForm: $("login-form"),
  loginError: $("login-error"),
  app: $("app"),
  title: $("view-title"),
  actions: $("view-actions"),
  view: $("view"),
  adminName: $("admin-name"),
  roleChip: $("role-chip"),
  brandLabel: $("brand-label"),
  loginTitle: $("login-title"),
  loginHint: $("login-hint"),
};

/* ---- login role tabs (Admin / Cashier); the last choice is remembered per device ---- */
const LOGIN_TEXT = {
  admin: { title: "Admin login", hint: "Full access: prizes, settings, entries and cashier accounts." },
  cashier: { title: "Cashier login", hint: "Dashboard, reward codes and redeeming prizes." },
};
function setLoginRole(value) {
  const r = value === "cashier" ? "cashier" : "admin";
  dom.loginForm.role.value = r;
  dom.loginTitle.textContent = LOGIN_TEXT[r].title;
  dom.loginHint.textContent = LOGIN_TEXT[r].hint;
  try { localStorage.setItem(ROLE_KEY, r); } catch { /* private mode */ }
}
dom.loginForm.querySelectorAll("input[name=role]").forEach((el) => el.addEventListener("change", () => {
  setLoginRole(el.value);
  dom.loginError.hidden = true;
  dom.loginForm.username.focus();
}));
try { setLoginRole(localStorage.getItem(ROLE_KEY)); } catch { setLoginRole("admin"); }

const ctx = { timezone: "America/Toronto", today: "", admin: null };
let current = { name: null, instance: null };
let renderToken = 0;

/* ---- boot -------------------------------------------------------------- */

setUnauthorizedHandler(() => showLogin("Your session ended. Please log in again."));
boot();

async function boot() {
  try {
    const me = await api("/me");
    Object.assign(ctx, { admin: me.admin, timezone: me.timezone, today: me.today });
    showApp();
  } catch {
    showLogin();
  } finally {
    document.body.classList.remove("is-loading");
  }
}

function showLogin(message) {
  current.instance?.destroy?.();
  current = { name: null, instance: null };
  dom.app.hidden = true;
  dom.login.hidden = false;
  dom.loginError.hidden = !message;
  dom.loginError.textContent = message || "";
  dom.loginForm.username.focus();
}

function showApp() {
  dom.login.hidden = true;
  dom.app.hidden = false;
  const r = role();
  document.body.dataset.role = r;
  dom.adminName.textContent = ctx.admin.displayName || ctx.admin.username;
  dom.roleChip.textContent = r === "cashier" ? "Cashier" : "Admin";
  dom.brandLabel.textContent = r === "cashier" ? "Cashier" : "Spin & Win admin";
  document.querySelectorAll(".nav-link").forEach((a) => { a.hidden = !ROLE_VIEWS[r].includes(a.dataset.route); });
  route();
}

/* ---- login / logout ---------------------------------------------------- */

dom.loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = dom.loginForm.querySelector("button[type=submit]");
  btn.disabled = true;
  dom.loginError.hidden = true;
  try {
    const res = await api("/login", {
      method: "POST",
      body: { username: dom.loginForm.username.value, password: dom.loginForm.password.value, role: dom.loginForm.role.value },
    });
    dom.loginForm.password.value = "";
    const me = await api("/me");
    Object.assign(ctx, { admin: res.admin, timezone: me.timezone, today: me.today });
    showApp();
  } catch (err) {
    dom.loginError.textContent = err.message;
    dom.loginError.hidden = false;
  } finally {
    btn.disabled = false;
  }
});

$("logout-btn").addEventListener("click", async () => {
  if (!(await guardLeave())) return;
  await api("/logout", { method: "POST", body: {} }).catch(() => {});
  location.hash = "";
  ctx.admin = null;
  delete document.body.dataset.role;
  showLogin();
});

/* ---- router ------------------------------------------------------------ */

window.addEventListener("hashchange", async () => {
  const next = routeName();
  if (next === current.name) {
    if (location.hash !== `#/${next}`) history.replaceState(null, "", `#/${next}`); // e.g. a cashier typing #/settings
    return;
  }
  if (!(await guardLeave())) {
    history.replaceState(null, "", `#/${current.name}`); // stay
    return;
  }
  route();
});

window.addEventListener("beforeunload", (e) => {
  if (current.instance?.isDirty?.()) { e.preventDefault(); e.returnValue = ""; }
});

function routeName() {
  const name = location.hash.replace(/^#\/?/, "").split("?")[0];
  return VIEWS[name] && ROLE_VIEWS[role()].includes(name) ? name : HOME[role()];
}

async function route() {
  const name = routeName();
  const view = VIEWS[name];
  const token = ++renderToken;

  current.instance?.destroy?.();
  current = { name, instance: null };
  document.querySelectorAll(".nav-link").forEach((a) => a.classList.toggle("is-active", a.dataset.route === name));
  if (`#/${name}` !== location.hash) history.replaceState(null, "", `#/${name}`);

  dom.title.textContent = view.title;
  document.title = `${view.title} · Spin & Win admin`;
  dom.actions.replaceChildren();
  dom.view.replaceChildren(h("p.empty", "Loading…"));

  try {
    const instance = await view.mount({ root: dom.view, actions: dom.actions, ctx });
    if (token !== renderToken) { instance?.destroy?.(); return; } // user navigated away meanwhile
    current.instance = instance;
  } catch (err) {
    if (token !== renderToken || err.status === 401) return;
    dom.view.replaceChildren(
      h("div.card", h("div.card__body.empty",
        h("p", err.message || "Couldn't load this page."),
        h("p.mt", h("button.btn.btn--sm", { type: "button", onclick: route }, "Try again")),
      )),
    );
  }
}

async function guardLeave() {
  if (!current.instance?.isDirty?.()) return true;
  return confirmDialog({
    title: "Discard unsaved changes?",
    text: "You have changes on this page that haven't been saved.",
    ok: "Discard changes",
  });
}

// Surface unexpected errors instead of failing silently.
window.addEventListener("unhandledrejection", (e) => {
  if (e.reason?.status === 401) return;
  toast(e.reason?.message || "Something went wrong.", "error");
});
