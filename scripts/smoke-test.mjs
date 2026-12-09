/**
 * End-to-end API smoke test ("spin first, claim after").
 *   npm run dev            (in one terminal)
 *   npm test               (in another)
 *
 * Uses ADMIN_USERNAME / ADMIN_PASSWORD from .dev.vars. Leaves prizes and
 * settings exactly as it found them. Creates a few test spins.
 * Optional: BASE_URL=https://… npm test  (only against a site where test
 * entries are acceptable).
 */
import { readFile } from "node:fs/promises";

const BASE = process.env.BASE_URL || "http://localhost:8788";
const vars = Object.fromEntries(
  (await readFile(new URL("../.dev.vars", import.meta.url), "utf8").catch(() => ""))
    .split(/\r?\n/).filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);
const USER = process.env.ADMIN_USERNAME || vars.ADMIN_USERNAME;
const PASS = process.env.ADMIN_PASSWORD || vars.ADMIN_PASSWORD;

let passed = 0;
let failed = 0;

/** A cookie jar = one browser/device. */
const device = () => ({ cookies: new Map() });
const admin = device();

async function call(jar, method, path, body, { origin = true } = {}) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (origin) headers.origin = BASE;
  if (jar.cookies.size) headers.cookie = [...jar.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [pair] = c.split(";");
    const [k, v] = pair.split("=");
    if (v) jar.cookies.set(k, v); else jar.cookies.delete(k);
  }
  const type = res.headers.get("content-type") || "";
  const data = type.includes("json") ? await res.json() : await res.text();
  return { status: res.status, data, headers: res.headers };
}

function check(name, condition, detail = "") {
  if (condition) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${detail}`); }
}

const randPhone = () => `416555${String(Math.floor(Math.random() * 10000)).padStart(4, "0")}`;

console.log(`\nTesting ${BASE}\n`);

/* ---------------------------------------------------------------------- */
console.log("Public API");
const cfg = await call(device(), "GET", "/api/config");
check("config loads", cfg.status === 200 && cfg.data.prizes.length >= 2);
check("config hides weights", cfg.data.prizes.every((p) => p.weight === undefined));

/* ---------------------------------------------------------------------- */
console.log("\nAdmin auth");
check("admin needs login", (await call(device(), "GET", "/api/admin/stats")).status === 401);
check("wrong password rejected", (await call(admin, "POST", "/api/admin/login", { username: USER, password: "nope-nope" })).status === 401);
const login = await call(admin, "POST", "/api/admin/login", { username: USER, password: PASS });
check("login works", login.status === 200 && admin.cookies.has("bbw_admin"), JSON.stringify(login.data));
check("blocks cross-site POST (no Origin)", (await call(admin, "PUT", "/api/admin/settings", { site: {} }, { origin: false })).status === 403);

const origPrizes = (await call(admin, "GET", "/api/admin/prizes")).data.prizes;
const origSettings = (await call(admin, "GET", "/api/admin/settings")).data;
await call(admin, "PUT", "/api/admin/settings", { campaign: { ...origSettings.campaign, active: true, ipDailyLimit: 1000 } });

try {
  /* -------------------------------------------------------------------- */
  console.log("\nSpin first");
  const a = device();
  const st0 = await call(a, "GET", "/api/status");
  check("new device: no spin yet, gets a secure cookie", st0.data.spin === null && /HttpOnly/i.test(st0.headers.get("set-cookie") || ""));
  check("can't claim before spinning", (await call(a, "POST", "/api/claim", { email: "a@example.ca", phone: randPhone(), consent: true })).data.error?.code === "no_spin");

  const s1 = await call(a, "POST", "/api/spin");
  check("spin without contact details", s1.status === 201 && s1.data.spin.prizeId > 0 && s1.data.spin.claimed === false);
  check("code stays hidden until claimed", s1.data.spin.code === null);
  const s2 = await call(a, "POST", "/api/spin");
  check("same device can't spin twice today", s2.status === 409 && s2.data.error.spin?.prizeId === s1.data.spin.prizeId);

  console.log("\nClaim after");
  const phone = randPhone();
  const email = `test+${phone}@example.ca`;
  check("rejects bad email", (await call(a, "POST", "/api/claim", { email: "x", phone, consent: true })).data.error?.field === "email");
  check("rejects bad phone", (await call(a, "POST", "/api/claim", { email, phone: "123", consent: true })).data.error?.field === "phone");
  check("requires consent", (await call(a, "POST", "/api/claim", { email, phone, consent: false })).data.error?.field === "consent");
  const c1 = await call(a, "POST", "/api/claim", { email, phone: `(${phone.slice(0, 3)}) ${phone.slice(3, 6)}-${phone.slice(6)}`, consent: true });
  check("claim reveals the reward code", c1.status === 200 && /^BBB-[A-Z2-9]{6}$/.test(c1.data.spin?.code || ""), JSON.stringify(c1.data));
  check("claim says a reward email is on its way", c1.data.emailing === true);
  const st1 = await call(a, "GET", "/api/status");
  check("status remembers the claimed prize", st1.data.spin?.claimed === true && st1.data.spin.code === c1.data.spin.code);

  const b = device();
  await call(b, "POST", "/api/spin");
  const used = await call(b, "POST", "/api/claim", { email: "other@example.ca", phone, consent: true });
  check("one prize per phone per day (other device, same phone)", used.status === 409 && used.data.error.code === "phone_used");
  check("…but that device can claim with another number", (await call(b, "POST", "/api/claim", { email: "other@example.ca", phone: randPhone(), consent: true })).status === 200);

  /* -------------------------------------------------------------------- */
  console.log("\nReward emails & expiry");
  await new Promise((r) => setTimeout(r, 800)); // emails are sent in the background
  const today = (await call(admin, "GET", "/api/admin/me")).data.today;
  const plus = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const mine = (await call(admin, "GET", `/api/admin/entries?status=claimed&q=${phone}`)).data.entries[0];
  check("code expires 3 days after claiming", mine?.expiresDay === plus(today, origSettings.rewards.codeValidDays), JSON.stringify(mine));
  check("customer email recorded as sent", mine?.emailStatus === "sent" && mine.emailSentAt, JSON.stringify(mine));
  check("status shows expiry to the customer", st1.data.spin?.expiresDay === mine?.expiresDay);
  const preview = await call(admin, "GET", `/api/admin/entries/${mine.id}/email`);
  check("email preview contains code + expiry + store phone",
    preview.status === 200 && preview.data.includes(mine.code) && preview.data.includes("Valid until") && preview.data.includes("tel:+1"));
  check("resend email works", (await call(admin, "POST", `/api/admin/entries/${mine.id}/email`, {})).data.entry?.emailStatus === "sent");
  check("rejects an invalid copy-to email",
    (await call(admin, "PUT", "/api/admin/settings", { rewards: { ...origSettings.rewards, notifyEmail: "nope" } })).data.error?.field === "notifyEmail");
  await call(admin, "PUT", "/api/admin/settings", { rewards: { ...origSettings.rewards, codeValidDays: 0 } });
  const d0 = device(); await call(d0, "POST", "/api/spin");
  const c0 = await call(d0, "POST", "/api/claim", { email: "noexp@example.ca", phone: randPhone(), consent: true });
  check("0 days = codes never expire", c0.status === 200 && c0.data.spin.expiresDay === null);
  await call(admin, "PUT", "/api/admin/settings", { rewards: origSettings.rewards });

  /* -------------------------------------------------------------------- */
  console.log("\nPrize control");
  const onlySecond = origPrizes.map((p, i) => ({ ...p, weight: i === 1 ? 5 : p.weight, dailyCap: i === 1 ? null : 0 }));
  check("save prizes", (await call(admin, "PUT", "/api/admin/prizes", { prizes: onlySecond })).status === 200);
  const forced = await call(device(), "POST", "/api/spin");
  check("weights + daily limits respected", forced.data.spin?.prizeId === origPrizes[1].id, JSON.stringify(forced.data));
  check("rejects a wheel with < 2 active prizes",
    (await call(admin, "PUT", "/api/admin/prizes", { prizes: [{ ...origPrizes[0], active: true }] })).status === 400);

  /* -------------------------------------------------------------------- */
  console.log("\nCampaign switch");
  await call(admin, "PUT", "/api/admin/settings", { campaign: { ...origSettings.campaign, active: false, ipDailyLimit: 1000 } });
  const closed = await call(device(), "POST", "/api/spin");
  check("closed campaign blocks spins", closed.status === 403 && closed.data.error.code === "campaign_closed");
  await call(admin, "PUT", "/api/admin/settings", { campaign: { ...origSettings.campaign, active: true, ipDailyLimit: 1000, soundEnabled: false } });
  check("sound can be switched off", (await call(device(), "GET", "/api/config")).data.campaign.soundEnabled === false);

  /* -------------------------------------------------------------------- */
  console.log("\nEntries");
  const list = await call(admin, "GET", `/api/admin/entries?status=claimed&q=${phone}`);
  check("claimed entry searchable by phone", list.data.total === 1 && list.data.entries[0].code === c1.data.spin.code);
  check("search by code", (await call(admin, "GET", `/api/admin/entries?q=${c1.data.spin.code.toLowerCase()}`)).data.total === 1);
  const unclaimed = await call(admin, "GET", "/api/admin/entries?status=unclaimed");
  check("unclaimed spins listed separately", unclaimed.data.total >= 1 && unclaimed.data.entries.every((e) => !e.claimedAt && !e.phone));
  check("unclaimed prize can't be redeemed",
    (await call(admin, "PATCH", `/api/admin/entries/${unclaimed.data.entries[0].id}`, { redeemed: true })).status === 409);
  const id = list.data.entries[0].id;
  const red = await call(admin, "PATCH", `/api/admin/entries/${id}`, { redeemed: true });
  check("mark redeemed", red.status === 200 && red.data.entry.redeemedAt);
  check("undo redeemed", (await call(admin, "PATCH", `/api/admin/entries/${id}`, { redeemed: false })).data.entry.redeemedAt === null);
  const csv = await call(admin, "GET", `/api/admin/entries/export?q=${phone}`);
  check("CSV export", csv.status === 200 && csv.headers.get("content-type").includes("text/csv") && csv.data.includes(c1.data.spin.code));
  check("CSV phone is readable (no leading ' or +)", /"\(416\) 555-\d{4}"/.test(csv.data) && !csv.data.includes("'+1"));
  check("CSV has redeem columns", csv.data.split("\r\n")[0].includes("Redeemed by") && csv.data.split("\r\n")[0].includes("Redeem note"));

  /* -------------------------------------------------------------------- */
  console.log("\nCashier role");
  const cashier = device();
  const cUser = `test-cashier-${Date.now() % 100000}`;
  const created = await call(admin, "POST", "/api/admin/staff", { displayName: "Test Cashier", username: cUser, password: "cashier-pass-1" });
  check("admin creates cashier", created.status === 201 && created.data.staff.username === cUser);
  check("duplicate username rejected", (await call(admin, "POST", "/api/admin/staff", { displayName: "X", username: cUser, password: "cashier-pass-1" })).status === 409);
  check("short password rejected", (await call(admin, "POST", "/api/admin/staff", { displayName: "X", username: `${cUser}x`, password: "short" })).status === 400);
  const cid = created.data.staff.id;
  try {
    check("cashier on Admin tab is refused", (await call(cashier, "POST", "/api/admin/login", { username: cUser, password: "cashier-pass-1", role: "admin" })).status === 403);
    check("admin on Cashier tab is refused", (await call(device(), "POST", "/api/admin/login", { username: USER, password: PASS, role: "cashier" })).status === 403);
    const cl = await call(cashier, "POST", "/api/admin/login", { username: cUser, password: "cashier-pass-1", role: "cashier" });
    check("cashier logs in", cl.status === 200 && cl.data.admin.role === "cashier");
    check("me says cashier", (await call(cashier, "GET", "/api/admin/me")).data.admin.role === "cashier");

    for (const [m, path, body] of [
      ["GET", "/api/admin/prizes"], ["PUT", "/api/admin/prizes", { prizes: origPrizes }],
      ["GET", "/api/admin/settings"], ["PUT", "/api/admin/settings", { campaign: origSettings.campaign }],
      ["GET", "/api/admin/entries/export"], ["GET", "/api/admin/staff"], ["GET", "/api/admin/prizes"],
      ["POST", "/api/admin/staff", { displayName: "x", username: "hacker", password: "12345678" }],
      ["POST", "/api/admin/password", { currentPassword: "cashier-pass-1", newPassword: "whatever-123" }],
      ["PUT", "/api/admin/settings", { site: origSettings.site }],
    ]) {
      check(`cashier blocked: ${m} ${path}`, (await call(cashier, m, path, body)).status === 403);
    }

    const cst = await call(cashier, "GET", "/api/admin/stats");
    check("cashier sees dashboard stats", cst.status === 200 && typeof cst.data.wheelLive === "boolean" && cst.data.totals.todaySpins >= 1);
    check("cashier can preview email", (await call(cashier, "GET", `/api/admin/entries/${id}/email`)).status === 200);
    const cres = await call(cashier, "POST", `/api/admin/entries/${id}/email`, {});
    check("cashier can resend email (masked reply)", cres.status === 200 && cres.data.entry.email.includes("•"));
    const found = await call(cashier, "GET", `/api/admin/entries?q=${c1.data.spin.code.slice(-6)}`);
    const ce = found.data.entries?.[0];
    check("cashier finds code by last 6 chars", found.status === 200 && ce?.code === c1.data.spin.code);
    check("cashier sees masked phone/email", ce && ce.phone.startsWith("•••") && ce.email.includes("•") && !("redeemedById" in ce));
    const cuncl = await call(cashier, "GET", "/api/admin/entries?status=unclaimed");
    check("cashier never sees unclaimed spins", cuncl.data.entries.every((e) => e.claimedAt));

    const r1 = await call(cashier, "PATCH", `/api/admin/entries/${ce.id}`, { redeemed: true, note: "Blue lamp from showcase" });
    check("cashier redeems with note", r1.status === 200 && r1.data.entry.redeemNote === "Blue lamp from showcase" && r1.data.entry.redeemedBy === "Test Cashier" && r1.data.entry.canUndo);
    const r2 = await call(cashier, "PATCH", `/api/admin/entries/${ce.id}`, { redeemed: true, note: "again" });
    check("double redeem blocked", r2.status === 409 && r2.data.error.code === "already_redeemed");
    const adminView = await call(admin, "GET", `/api/admin/entries?q=${c1.data.spin.code}`);
    check("admin sees who redeemed + note", adminView.data.entries[0].redeemedBy === "Test Cashier" && adminView.data.entries[0].redeemNote === "Blue lamp from showcase");
    const today = await call(cashier, "GET", "/api/admin/entries?status=redeemed_today");
    check("redeemed-today list", today.data.entries.some((e) => e.id === ce.id));
    const csv2 = await call(admin, "GET", `/api/admin/entries/export?q=${c1.data.spin.code}`);
    check("CSV includes note + cashier", csv2.data.includes("Blue lamp from showcase") && csv2.data.includes("Test Cashier"));
    check("long note rejected", (await call(admin, "PATCH", `/api/admin/entries/${unclaimed.data.entries[0].id}`, { redeemed: true, note: "x".repeat(301) })).status === 400);
    check("cashier undoes own redemption", (await call(cashier, "PATCH", `/api/admin/entries/${ce.id}`, { redeemed: false })).data.entry.redeemedAt === null);

    // Another person's redemption can't be undone by the cashier.
    await call(admin, "PATCH", `/api/admin/entries/${ce.id}`, { redeemed: true, note: "by owner" });
    check("cashier can't undo owner's redemption", (await call(cashier, "PATCH", `/api/admin/entries/${ce.id}`, { redeemed: false })).status === 403);
    await call(admin, "PATCH", `/api/admin/entries/${ce.id}`, { redeemed: false });

    const off = await call(admin, "PATCH", `/api/admin/staff/${cid}`, { active: false });
    check("turning cashier off logs them out", off.status === 200 && (await call(cashier, "GET", "/api/admin/me")).status === 401);
    check("turned-off cashier can't log in", (await call(cashier, "POST", "/api/admin/login", { username: cUser, password: "cashier-pass-1", role: "cashier" })).status === 401);
    await call(admin, "PATCH", `/api/admin/staff/${cid}`, { active: true, password: "new-cashier-pass" });
    check("password reset works", (await call(cashier, "POST", "/api/admin/login", { username: cUser, password: "new-cashier-pass", role: "cashier" })).status === 200);
  } finally {
    const del = await call(admin, "DELETE", `/api/admin/staff/${cid}`);
    check("admin removes cashier", del.status === 200 && (await call(cashier, "GET", "/api/admin/me")).status === 401);
  }

  const stats = await call(admin, "GET", "/api/admin/stats");
  check("dashboard stats", stats.status === 200 && stats.data.totals.todaySpins >= 3 && stats.data.totals.todayClaimed >= 2 && stats.data.days.length === 14);

  /* -------------------------------------------------------------------- */
  console.log("\nPage text");
  const site = structuredClone(origSettings.site);
  site.badge = "Test badge";
  const saved = await call(admin, "PUT", "/api/admin/settings", { site });
  check("save page text", saved.status === 200 && saved.data.site.badge === "Test badge");
  check("rejects unsafe store URL", (await call(admin, "PUT", "/api/admin/settings", { site: { ...site, storeUrl: "javascript:alert(1)" } })).status === 400);
} finally {
  await call(admin, "PUT", "/api/admin/prizes", { prizes: origPrizes });
  await call(admin, "PUT", "/api/admin/settings", { site: origSettings.site, campaign: origSettings.campaign, rewards: origSettings.rewards });
}

console.log("\nLogout");
await call(admin, "POST", "/api/admin/logout", {});
check("logout ends session", (await call(admin, "GET", "/api/admin/stats")).status === 401);

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
