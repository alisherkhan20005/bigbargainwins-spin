/**
 * GET  /api/admin/entries/:id/email  — preview the customer's reward email (HTML)
 * POST /api/admin/entries/:id/email  — send the reward email to the customer again
 */
import { handle, json, HttpError } from "../../../lib/http.js";
import { toEntry, toCashierEntry } from "../../../lib/entries.js";
import { dayKey, storeTz } from "../../../lib/time.js";
import { getSetting, getRewards } from "../../../lib/settings.js";
import { buildCustomerEmail, sendClaimEmails, siteOrigin } from "../../../lib/rewardEmail.js";

async function loadClaimed(env, params) {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(400, "bad_id", "Invalid entry.");
  const spin = await env.DB.prepare("SELECT * FROM spins WHERE id = ?").bind(id).first();
  if (!spin) throw new HttpError(404, "not_found", "Entry not found.");
  if (!spin.claimed_at) throw new HttpError(409, "not_claimed", "This prize hasn't been claimed yet, so there's no email to send.");
  return spin;
}

export const onRequestGet = handle(async ({ request, env, params }) => {
  const spin = await loadClaimed(env, params);
  const [rewards, site] = await Promise.all([getRewards(env.DB), getSetting(env.DB, "site", {})]);
  const prize = spin.prize_id ? await env.DB.prepare("SELECT * FROM prizes WHERE id = ?").bind(spin.prize_id).first() : null;
  const mail = buildCustomerEmail({ spin, prize, rewards, site, origin: siteOrigin(env, request) });
  return new Response(mail.html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      // Email HTML uses inline styles; allow them for this preview only, block everything else.
      "content-security-policy": "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; frame-ancestors 'none'",
    },
  });
});

export const onRequestPost = handle(async ({ request, env, params, data }) => {
  const spin = await loadClaimed(env, params);
  const rewards = await getRewards(env.DB);
  if (!rewards.emailEnabled) throw new HttpError(409, "emails_off", "Reward emails are switched off in Settings.");

  const result = await sendClaimEmails(env, spin.id, siteOrigin(env, request), {
    owner: false,
    idempotencySuffix: `-resend-${Date.now()}`, // a deliberate resend is a new email
  });
  const row = await env.DB.prepare("SELECT * FROM spins WHERE id = ?").bind(spin.id).first();
  const shape = data.admin.role === "cashier"
    ? (r) => toCashierEntry(r, dayKey(storeTz(env)), data.admin.id)
    : (r) => toEntry(r);
  if (result.customer?.status !== "sent") {
    throw new HttpError(502, "email_failed", `Email not sent: ${result.customer?.error || "unknown error"}`, { entry: shape(row) });
  }
  return json({ entry: shape(row) });
});
