/**
 * Site texts + campaign settings.
 * SITE_FIELDS is the single source of truth: the server validates against it
 * and the admin panel builds its "Page text" form from it.
 */
import { HttpError } from "./http.js";
import { str, num, bool } from "./validate.js";
import { DEFAULT_CAMPAIGN, DEFAULT_REWARDS } from "../db/defaults.js";

export const SITE_FIELDS = [
  { group: "Store", key: "storeName", label: "Store name", max: 80 },
  { group: "Store", key: "storeUrl", label: "Store website (Visit store buttons)", max: 300, type: "url" },
  { group: "Store", key: "headerButton", label: "Header button", max: 30 },

  { group: "Hero", key: "badge", label: "Badge", max: 40 },
  { group: "Hero", key: "titleLine1", label: "Title — line 1", max: 30 },
  { group: "Hero", key: "titleLine2", label: "Title — line 2", max: 30 },
  { group: "Hero", key: "titleHighlight", label: "Title — yellow highlight", max: 30 },
  { group: "Hero", key: "subtitle", label: "Subtitle", max: 140, help: "{count} shows the number of prizes as a word, e.g. Thirteen." },

  { group: "Spin button & status", key: "spinButton", label: "Spin button", max: 40 },
  { group: "Spin button & status", key: "spinningButton", label: "Button while spinning", max: 40 },
  { group: "Spin button & status", key: "statusReady", label: "Status — ready", max: 200, type: "textarea" },
  { group: "Spin button & status", key: "statusDone", label: "Status — already spun today", max: 240, type: "textarea" },
  { group: "Spin button & status", key: "nextSpinButton", label: "Countdown button", max: 60, help: "{time} shows the countdown, e.g. 05:12:09." },

  { group: "Result card", key: "resultLabel", label: "Label", max: 30 },
  { group: "Result card", key: "resultKicker", label: "Kicker", max: 60 },
  { group: "Result card", key: "claimPrompt", label: "Claim prompt (before claiming)", max: 200, type: "textarea" },
  { group: "Result card", key: "claimButton", label: "Claim button", max: 40 },
  { group: "Result card", key: "claimedNote", label: "Message after claiming", max: 120 },
  { group: "Result card", key: "codeLabel", label: "Code label", max: 60 },
  { group: "Result card", key: "validUntil", label: "Expiry line", max: 60, help: "{date} shows the last valid day, e.g. Thursday, November 6." },
  { group: "Result card", key: "emailSentNote", label: "Email sent note", max: 120 },
  { group: "Result card", key: "resultButton", label: "Button", max: 40 },

  { group: "Prize list", key: "prizesTitle", label: "Section title", max: 60 },
  { group: "Prize list", key: "conditionsTitle", label: "Conditions toggle", max: 60 },
  { group: "Prize list", key: "conditions", label: "Prize conditions (one per line)", type: "list", max: 300, maxItems: 10 },

  { group: "Claim popup", key: "signup.title", label: "Title", max: 40 },
  { group: "Claim popup", key: "signup.intro", label: "Intro", max: 300, type: "textarea" },
  { group: "Claim popup", key: "signup.emailLabel", label: "Email label", max: 40 },
  { group: "Claim popup", key: "signup.emailPlaceholder", label: "Email placeholder", max: 60 },
  { group: "Claim popup", key: "signup.phoneLabel", label: "Phone label", max: 40 },
  { group: "Claim popup", key: "signup.phonePlaceholder", label: "Phone placeholder", max: 40 },
  { group: "Claim popup", key: "signup.consent", label: "Terms checkbox text", max: 400, type: "textarea" },
  { group: "Claim popup", key: "signup.submit", label: "Submit button", max: 40 },

  { group: "Footer", key: "footerNote", label: "Footer note", max: 120 },
  { group: "Footer", key: "footerStoreLink", label: "Footer store link", max: 40 },
];

export { DEFAULT_CAMPAIGN };

export async function getSetting(db, key, fallback = null) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return fallback; }
}

export function putSettingStmt(db, key, value) {
  return db
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(key, JSON.stringify(value));
}

export async function getRewards(db) {
  return { ...DEFAULT_REWARDS, ...(await getSetting(db, "rewards", {})) };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateRewards(input) {
  const email = (v, label, field, required) => {
    const s = str(v ?? "", label, { max: 120, allowEmpty: !required }).toLowerCase();
    if (s && !EMAIL_RE.test(s)) throw new HttpError(400, "invalid_field", `${label} must be a valid email address.`, { field });
    return s;
  };
  const out = {
    codeValidDays: num(input?.codeValidDays, "Code valid for (days)", { min: 0, max: 365, integer: true }),
    redeemNote: str(input?.redeemNote ?? "", "Redeem note", { max: 200, allowEmpty: true }),
    emailEnabled: bool(input?.emailEnabled),
    fromName: str(input?.fromName ?? "", "Sender name", { max: 60 }),
    fromAddress: email(input?.fromAddress, "Sender address", "fromAddress", true),
    storePhone: str(input?.storePhone ?? "", "Store phone", { max: 30, allowEmpty: true }),
    notifyEnabled: bool(input?.notifyEnabled),
    notifyEmail: email(input?.notifyEmail, "Copy-to email", "notifyEmail", false),
  };
  if (out.notifyEnabled && !out.notifyEmail) {
    throw new HttpError(400, "invalid_field", "Enter the email address that should receive claim copies.", { field: "notifyEmail" });
  }
  return out;
}

export async function getCampaign(db) {
  return { ...DEFAULT_CAMPAIGN, ...(await getSetting(db, "campaign", {})) };
}

/** Validate the full site-text object coming from the admin panel. */
export function validateSite(input) {
  if (!input || typeof input !== "object") throw new HttpError(400, "invalid_site", "Page text is missing.");
  const out = {};
  for (const f of SITE_FIELDS) {
    const raw = getPath(input, f.key);
    let value;
    if (f.type === "list") {
      const items = Array.isArray(raw) ? raw : [];
      if (items.length > f.maxItems) throw new HttpError(400, "invalid_field", `${f.label}: max ${f.maxItems} lines.`, { field: f.key });
      value = items.map((t) => str(t, f.label, { max: f.max, allowEmpty: true })).filter(Boolean);
    } else {
      value = str(raw ?? "", f.label, { max: f.max, allowEmpty: f.key === "footerNote" });
      if (f.type === "url" && !/^https:\/\/[^\s]+$/i.test(value)) {
        throw new HttpError(400, "invalid_field", `${f.label} must start with https://`, { field: f.key });
      }
    }
    setPath(out, f.key, value);
  }
  return out;
}

export function validateCampaign(input) {
  return {
    active: bool(input?.active),
    closedMessage: str(input?.closedMessage ?? "", "Closed message", { max: 240 }),
    ipDailyLimit: num(input?.ipDailyLimit, "Spins per internet connection per day", { min: 1, max: 1000, integer: true }),
    soundEnabled: input?.soundEnabled === undefined ? true : bool(input.soundEnabled),
    musicEnabled: input?.musicEnabled === undefined ? true : bool(input.musicEnabled),
  };
}

function getPath(obj, path) {
  return path.split(".").reduce((o, k) => o?.[k], obj);
}

function setPath(obj, path, value) {
  const keys = path.split(".");
  const last = keys.pop();
  const target = keys.reduce((o, k) => (o[k] ??= {}), obj);
  target[last] = value;
}
