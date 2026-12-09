/**
 * Reward emails: the customer's code email and the store's claim copy.
 * Email HTML must use tables + inline styles (Gmail/Outlook ignore <style>
 * and modern CSS). Every dynamic value is HTML-escaped.
 */
import { dayKey, storeTz } from "./time.js";
import { getSetting, getRewards } from "./settings.js";
import { sendEmail, formatFrom } from "./mailer.js";

const NAVY = "#182059";
const PINK = "#f0449a";
const YELLOW = "#f8e450";
const PAPER = "#fdf7f0";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** "2026-11-06" → "Friday, November 6" */
export function formatDayLong(key) {
  if (!key) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" })
    .format(new Date(`${key}T12:00:00Z`));
}

function formatPhoneE164(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return ten.length === 10 ? `+1${ten}` : digits ? `+${digits}` : "";
}

function formatPhoneNice(e164) {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164 || "");
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164 || "";
}

/* ---- customer email ---------------------------------------------------- */

export function buildCustomerEmail({ spin, prize, rewards, site, origin }) {
  const storeName = site.storeName || "BigBargain Binz";
  const storeUrl = site.storeUrl || origin;
  const validUntil = spin.expires_day ? formatDayLong(spin.expires_day) : "";
  const tel = formatPhoneE164(rewards.storePhone);
  const subject = `🎉 Your ${storeName} reward: ${spin.prize_name}`;

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${PINK};font-family:Arial,Helvetica,sans-serif;color:${NAVY};">
<div style="display:none;max-height:0;overflow:hidden;">Your reward code: ${esc(spin.code)}${validUntil ? ` · valid until ${esc(validUntil)}` : ""}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PINK};padding:28px 12px;">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${PAPER};border:3px solid ${NAVY};border-radius:18px;">
    <tr><td align="center" style="padding:26px 24px 8px;">
      <img src="${esc(origin)}/assets/img/logo.png" width="200" alt="${esc(storeName)}" style="display:block;width:200px;max-width:70%;height:auto;border:0;">
    </td></tr>
    <tr><td align="center" style="padding:10px 28px 0;">
      <div style="display:inline-block;background:${NAVY};color:${YELLOW};font-weight:bold;font-size:12px;letter-spacing:3px;text-transform:uppercase;padding:6px 14px;border-radius:6px;">Daily Spin &amp; Win</div>
      <h1 style="margin:18px 0 6px;font-size:26px;line-height:1.2;color:${NAVY};">🎉 You won!</h1>
      <p style="margin:0;font-size:22px;font-weight:bold;line-height:1.3;color:${NAVY};">${esc(spin.prize_name)}</p>
      ${prize?.description ? `<p style="margin:10px 0 0;font-size:15px;line-height:1.5;color:#4a4f78;">${esc(prize.description)}</p>` : ""}
    </td></tr>
    <tr><td align="center" style="padding:22px 28px 6px;">
      <table role="presentation" cellpadding="0" cellspacing="0" style="background:${YELLOW};border:3px solid ${NAVY};border-radius:14px;">
        <tr><td align="center" style="padding:14px 28px;">
          <div style="font-size:13px;font-weight:bold;color:${NAVY};">${esc(site.codeLabel || "Show this code at checkout")}</div>
          <div style="font-size:30px;font-weight:bold;letter-spacing:4px;color:${NAVY};font-family:'Courier New',Courier,monospace;padding-top:4px;">${esc(spin.code)}</div>
        </td></tr>
      </table>
      ${validUntil ? `<p style="margin:12px 0 0;font-size:15px;font-weight:bold;color:${PINK};">⏰ Valid until ${esc(validUntil)}</p>` : ""}
    </td></tr>
    ${rewards.redeemNote ? `<tr><td align="center" style="padding:14px 28px 0;">
      <p style="margin:0;font-size:14px;line-height:1.5;color:${NAVY};background:#fff;border:1px solid #e6dfd6;border-radius:10px;padding:12px 14px;">📍 ${esc(rewards.redeemNote)}</p>
    </td></tr>` : ""}
    <tr><td align="center" style="padding:22px 28px 26px;">
      <a href="${esc(storeUrl)}" style="display:inline-block;background:${PINK};color:${NAVY};font-weight:bold;font-size:17px;text-decoration:none;padding:14px 34px;border:3px solid ${NAVY};border-radius:999px;">Visit ${esc(storeName)}</a>
    </td></tr>
  </table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
    <tr><td align="center" style="padding:16px 20px 0;font-size:12px;line-height:1.6;color:#fff;">
      Please don't reply to this email.${tel ? ` Questions? Call us at <a href="tel:${esc(tel)}" style="color:#fff;font-weight:bold;">${esc(rewards.storePhone)}</a>.` : ""}<br>
      You received this because you claimed a prize on the ${esc(storeName)} Daily Spin &amp; Win.
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;

  const text = [
    `You won: ${spin.prize_name}`,
    prize?.description || "",
    "",
    `${site.codeLabel || "Show this code at checkout"}: ${spin.code}`,
    validUntil ? `Valid until ${validUntil}` : "",
    rewards.redeemNote || "",
    "",
    `Visit ${storeName}: ${storeUrl}`,
    "",
    `Please don't reply to this email.${rewards.storePhone ? ` Questions? Call us at ${rewards.storePhone}.` : ""}`,
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");

  return { subject, html, text };
}

/* ---- store copy -------------------------------------------------------- */

export function buildOwnerEmail({ spin, rewards, site, origin, timeZone }) {
  const when = new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(spin.claimed_at));
  const validUntil = spin.expires_day ? formatDayLong(spin.expires_day) : "No expiry";
  const subject = `New claim: ${spin.prize_name} — ${spin.code}`;
  const rows = [
    ["Prize", spin.prize_name],
    ["Code", spin.code],
    ["Customer email", spin.email],
    ["Customer phone", formatPhoneNice(spin.phone)],
    ["Claimed", `${when} (Toronto)`],
    ["Valid until", validUntil],
  ];
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:20px;background:#f6efe6;font-family:Arial,Helvetica,sans-serif;color:${NAVY};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:${PAPER};border:2px solid ${NAVY};border-radius:12px;">
  <tr><td style="padding:20px 22px 6px;"><h1 style="margin:0;font-size:20px;">🎡 New Spin &amp; Win claim</h1></td></tr>
  <tr><td style="padding:10px 22px 4px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;">
      ${rows.map(([k, v]) => `<tr><td style="padding:7px 0;color:#4a4f78;width:140px;border-bottom:1px solid #e6dfd6;">${esc(k)}</td><td style="padding:7px 0;font-weight:bold;border-bottom:1px solid #e6dfd6;">${esc(v)}</td></tr>`).join("")}
    </table>
  </td></tr>
  <tr><td style="padding:16px 22px 22px;">
    <a href="${esc(origin)}/admin/#/entries" style="display:inline-block;background:${YELLOW};color:${NAVY};font-weight:bold;text-decoration:none;padding:10px 20px;border:2px solid ${NAVY};border-radius:999px;">Open admin panel</a>
  </td></tr>
</table></body></html>`;
  const text = [`New Spin & Win claim`, ...rows.map(([k, v]) => `${k}: ${v}`), "", `Admin: ${origin}/admin/#/entries`].join("\n");
  return { subject, html, text };
}

/* ---- send after a claim ------------------------------------------------ */

export function siteOrigin(env, request) {
  return env.CANONICAL_HOST ? `https://${env.CANONICAL_HOST}` : new URL(request.url).origin;
}

/**
 * Send the customer email (records status on the spin) and the store copy.
 * Runs in ctx.waitUntil, so the customer never waits for it.
 */
export async function sendClaimEmails(env, spinId, origin, { customer = true, owner = true, idempotencySuffix = "" } = {}) {
  const db = env.DB;
  const [spin, rewards, site] = await Promise.all([
    db.prepare("SELECT * FROM spins WHERE id = ?").bind(spinId).first(),
    getRewards(db),
    getSetting(db, "site", {}),
  ]);
  if (!spin || !spin.claimed_at) return { customer: null, owner: null };
  const prize = spin.prize_id ? await db.prepare("SELECT * FROM prizes WHERE id = ?").bind(spin.prize_id).first() : null;
  const from = formatFrom(rewards.fromName, rewards.fromAddress);
  const result = { customer: null, owner: null };

  if (customer && rewards.emailEnabled) {
    const mail = buildCustomerEmail({ spin, prize, rewards, site, origin });
    const r = await sendEmail(env, { from, to: spin.email, ...mail, idempotencyKey: `claim-${spin.id}${idempotencySuffix}` });
    const status = r.ok ? "sent" : r.skipped ? "skipped" : "failed";
    await db
      .prepare("UPDATE spins SET email_status = ?, email_sent_at = CASE WHEN ? THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE email_sent_at END, email_error = ? WHERE id = ?")
      .bind(status, r.ok ? 1 : 0, r.ok ? null : r.error || null, spin.id)
      .run();
    result.customer = { status, error: r.error };
  }

  if (owner && rewards.notifyEnabled && rewards.notifyEmail) {
    const mail = buildOwnerEmail({ spin, rewards, site, origin, timeZone: storeTz(env) });
    const r = await sendEmail(env, { from, to: rewards.notifyEmail, ...mail, idempotencyKey: `claim-copy-${spin.id}` });
    if (!r.ok && !r.skipped) console.error(`Store copy for spin ${spin.id} failed: ${r.error}`);
    result.owner = { status: r.ok ? "sent" : r.skipped ? "skipped" : "failed", error: r.error };
  }
  return result;
}

/** Is a claimed code past its last valid day (store timezone)? */
export function isExpired(spin, env) {
  return Boolean(spin?.expires_day && dayKey(storeTz(env)) > spin.expires_day);
}
