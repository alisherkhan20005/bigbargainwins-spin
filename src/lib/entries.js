/**
 * Shared filters for the Entries list and CSV export.
 */
import { isoDate } from "./validate.js";
import { dayStartUtc, DEFAULT_TZ } from "./time.js";

/** Build WHERE clause + params from URL search params. */
export function entryFilters(searchParams, today, { cashier = false, tz = DEFAULT_TZ } = {}) {
  const where = [];
  const params = [];
  // Cashiers only ever see prizes customers have claimed (that's when a code is shown).
  if (cashier) where.push("claimed_at IS NOT NULL");

  const q = (searchParams.get("q") || "").trim().slice(0, 100);
  if (q) {
    const digits = q.replace(/\D/g, "");
    const code = q.toUpperCase().replace(/\s+/g, "");
    // Codes look like BBB-7KQ2MX; staff may type just "7KQ2MX" or part of it.
    const parts = ["email LIKE ?", code.length >= 4 ? "code LIKE ?" : "code = ?"];
    params.push(`%${q.toLowerCase()}%`, code.length >= 4 ? `%${code}%` : code);
    if (digits.length >= 3) { parts.push("phone LIKE ?"); params.push(`%${digits}%`); }
    where.push(`(${parts.join(" OR ")})`);
  }

  const from = isoDate(searchParams.get("from"), "From");
  const to = isoDate(searchParams.get("to"), "To");
  if (from) { where.push("day >= ?"); params.push(from); }
  if (to) { where.push("day <= ?"); params.push(to); }

  const status = searchParams.get("status");
  if (status === "redeemed") where.push("redeemed_at IS NOT NULL");
  if (status === "redeemed_today") {
    // redeemed_at is UTC; compare against the instant today started in store time.
    where.push("redeemed_at IS NOT NULL AND redeemed_at >= ?");
    params.push(dayStartUtc(tz, today));
  }
  if (status === "unredeemed") { where.push("claimed_at IS NOT NULL AND redeemed_at IS NULL AND (expires_day IS NULL OR expires_day >= ?)"); params.push(today); }
  if (status === "expired") { where.push("claimed_at IS NOT NULL AND redeemed_at IS NULL AND expires_day < ?"); params.push(today); }
  if (status === "claimed") where.push("claimed_at IS NOT NULL");
  if (status === "email_failed") where.push("email_status = 'failed'");
  if (!cashier) {
    if (status === "unclaimed") where.push("claimed_at IS NULL");
    const prize = Number(searchParams.get("prize"));
    if (Number.isInteger(prize) && prize > 0) { where.push("prize_id = ?"); params.push(prize); }
  }

  return { sql: where.length ? `WHERE ${where.join(" AND ")}` : "", params };
}

export function toEntry(row, today = null) {
  return {
    id: row.id,
    createdAt: row.created_at,
    day: row.day,
    email: row.email,
    phone: row.phone,
    prizeId: row.prize_id,
    prizeName: row.prize_name,
    code: row.code,
    claimedAt: row.claimed_at,
    redeemedAt: row.redeemed_at,
    expiresDay: row.expires_day ?? null,
    expired: Boolean(today && row.expires_day && !row.redeemed_at && today > row.expires_day),
    emailStatus: row.email_status ?? null,
    emailSentAt: row.email_sent_at ?? null,
    emailError: row.email_error ?? null,
    redeemedBy: row.redeemed_by ?? null,
    redeemedById: row.redeemed_by_id ?? null,
    redeemNote: row.redeemed_note ?? null,
  };
}

/**
 * What a cashier gets: enough to match the customer, redeem and resend the
 * email, with contact details masked (they search by the full phone/email/code on the server).
 */
export function toCashierEntry(row, today, cashierId) {
  const e = toEntry(row, today);
  return {
    id: e.id,
    createdAt: e.createdAt,
    day: e.day,
    prizeName: e.prizeName,
    code: e.code,
    claimedAt: e.claimedAt,
    redeemedAt: e.redeemedAt,
    expiresDay: e.expiresDay,
    expired: e.expired,
    redeemedBy: e.redeemedBy,
    redeemNote: e.redeemNote,
    emailStatus: e.emailStatus,
    emailSentAt: e.emailSentAt,
    emailError: e.emailError,
    canUndo: Boolean(e.redeemedAt && e.redeemedById === cashierId && withinUndoWindow(e.redeemedAt)),
    phone: maskPhone(row.phone),
    email: maskEmail(row.email),
  };
}

export const CASHIER_UNDO_MINUTES = 30;
export const withinUndoWindow = (iso) => Date.now() - Date.parse(iso) < CASHIER_UNDO_MINUTES * 60 * 1000;

export function maskPhone(e164) {
  const d = String(e164 || "").replace(/\D/g, "");
  return d.length >= 4 ? `•••-•••-${d.slice(-4)}` : null;
}

export function maskEmail(email) {
  const m = /^([^@]+)@(.+)$/.exec(email || "");
  if (!m) return null;
  return `${m[1].slice(0, 2)}${"•".repeat(Math.max(1, Math.min(6, m[1].length - 2)))}@${m[2]}`;
}
