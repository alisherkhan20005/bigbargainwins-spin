/**
 * POST /api/claim  { email, phone, consent: true }
 *
 * Attaches contact details to this device's spin for today and reveals the
 * reward code. One claimed prize per phone number per Toronto day — enforced by
 * the UNIQUE (phone, day) constraint, so it holds under simultaneous requests.
 */
import { handle, json, readJson, HttpError } from "../lib/http.js";
import { normaliseEmail, normalisePhone } from "../lib/validate.js";
import { dayKey, storeTz, addDays } from "../lib/time.js";
import { getVisitor, withVisitorCookie, publicSpin } from "../lib/visitor.js";
import { getRewards } from "../lib/settings.js";
import { sendClaimEmails, siteOrigin } from "../lib/rewardEmail.js";

export const onRequestPost = handle(async ({ request, env, ctx }) => {
  const db = env.DB;
  const visitor = await getVisitor(request, env);
  const body = await readJson(request, 2_000);

  const email = normaliseEmail(body.email);
  const phone = normalisePhone(body.phone);
  if (!email) throw new HttpError(400, "invalid_email", "Please enter a valid email address.", { field: "email" });
  if (!phone) throw new HttpError(400, "invalid_phone", "Please enter a valid 10-digit mobile number.", { field: "phone" });
  if (body.consent !== true) throw new HttpError(400, "consent_required", "Please accept the terms to claim your prize.", { field: "consent" });

  const day = dayKey(storeTz(env));
  const spin = visitor.setCookie
    ? null
    : await db.prepare("SELECT * FROM spins WHERE visitor_hash = ? AND day = ?").bind(visitor.hash, day).first();

  if (!spin) throw new HttpError(404, "no_spin", "Spin the wheel first, then claim your prize.");
  if (spin.claimed_at) {
    return withVisitorCookie(json({ day, spin: publicSpin(spin), alreadyClaimed: true }), visitor);
  }

  // Friendly check first; the UNIQUE constraint below is the real guarantee.
  const used = await db.prepare("SELECT 1 AS used FROM spins WHERE phone = ? AND day = ?").bind(phone, day).first();
  if (used) throw phoneUsed();

  // Last valid day, counted from the claim day (store timezone). 0 = never expires.
  const rewards = await getRewards(db);
  const expiresDay = rewards.codeValidDays > 0 ? addDays(day, rewards.codeValidDays) : null;

  let updated;
  try {
    updated = await db
      .prepare(
        `UPDATE spins SET email = ?1, phone = ?2, claimed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), expires_day = ?4
         WHERE id = ?3 AND claimed_at IS NULL RETURNING *`,
      )
      .bind(email, phone, spin.id, expiresDay)
      .first();
  } catch (err) {
    if (String(err?.message || err).includes("UNIQUE")) throw phoneUsed();
    throw err;
  }
  if (updated) {
    // Email the code + send the store its copy, after responding (customer never waits).
    const job = sendClaimEmails(env, updated.id, siteOrigin(env, request)).catch((err) => console.error("claim emails", err));
    ctx?.waitUntil ? ctx.waitUntil(job) : await job;
  } else {
    // Claimed by a parallel request from the same device a moment ago.
    updated = await db.prepare("SELECT * FROM spins WHERE id = ?").bind(spin.id).first();
  }

  return withVisitorCookie(json({ day, spin: publicSpin(updated), emailing: Boolean(rewards.emailEnabled) }), visitor);
});

function phoneUsed() {
  return new HttpError(409, "phone_used", "This phone number has already claimed a prize today. Each number can claim one prize per day.", { field: "phone" });
}
