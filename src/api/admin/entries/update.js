/**
 * PATCH /api/admin/entries/:id  { redeemed: true|false, note?: string }
 * Staff mark a reward code as used at checkout (with a note of what the
 * customer got), or undo it. Cashiers can only undo their own redemption
 * within a short window; the owner can undo any.
 */
import { handle, json, readJson, HttpError } from "../../../lib/http.js";
import { toEntry, toCashierEntry, withinUndoWindow, CASHIER_UNDO_MINUTES } from "../../../lib/entries.js";
import { dayKey, storeTz } from "../../../lib/time.js";
import { formatDayLong } from "../../../lib/rewardEmail.js";

export const NOTE_MAX = 300;

export const onRequestPatch = handle(async ({ request, env, params, data }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(400, "bad_id", "Invalid entry.");
  const body = await readJson(request, 2_000);
  if (typeof body.redeemed !== "boolean") throw new HttpError(400, "invalid_field", "redeemed must be true or false.");
  const note = typeof body.note === "string" ? body.note.trim().replace(/\s+/g, " ") : "";
  if (note.length > NOTE_MAX) throw new HttpError(400, "invalid_field", `Note must be ${NOTE_MAX} characters or less.`, { field: "note" });

  const account = data.admin;
  const cashier = account.role === "cashier";
  const tz = storeTz(env);
  const today = dayKey(tz);
  const current = await env.DB.prepare("SELECT * FROM spins WHERE id = ?").bind(id).first();
  if (!current || (cashier && !current.claimed_at)) throw new HttpError(404, "not_found", "Entry not found.");

  let row;
  if (body.redeemed) {
    if (!current.claimed_at) throw new HttpError(409, "not_claimed", "This prize hasn't been claimed yet, so it can't be redeemed.");
    if (current.redeemed_at) {
      const when = new Intl.DateTimeFormat("en-CA", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
        .format(new Date(current.redeemed_at));
      throw new HttpError(409, "already_redeemed", `Already redeemed on ${when}${current.redeemed_by ? ` by ${current.redeemed_by}` : ""}. Don't give the prize again.`);
    }
    if (current.expires_day && today > current.expires_day) {
      throw new HttpError(409, "expired", `This reward expired on ${formatDayLong(current.expires_day)}.`);
    }
    // "redeemed_at IS NULL" makes two cashiers redeeming at the same moment safe: only one wins.
    row = await env.DB
      .prepare(
        `UPDATE spins SET redeemed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), redeemed_by = ?, redeemed_by_id = ?, redeemed_note = ?
         WHERE id = ? AND redeemed_at IS NULL RETURNING *`,
      )
      .bind(account.displayName, account.id, note || null, id)
      .first();
    if (!row) throw new HttpError(409, "already_redeemed", "This code was just redeemed by someone else. Don't give the prize again.");
  } else {
    if (!current.redeemed_at) {
      row = current;
    } else {
      if (cashier && (current.redeemed_by_id !== account.id || !withinUndoWindow(current.redeemed_at))) {
        throw new HttpError(403, "forbidden", `Cashiers can only undo their own redemption within ${CASHIER_UNDO_MINUTES} minutes. Ask the store owner.`);
      }
      row = await env.DB
        .prepare("UPDATE spins SET redeemed_at = NULL, redeemed_by = NULL, redeemed_by_id = NULL, redeemed_note = NULL WHERE id = ? RETURNING *")
        .bind(id)
        .first();
    }
  }
  return json({ entry: cashier ? toCashierEntry(row, today, account.id) : toEntry(row, today) });
});
