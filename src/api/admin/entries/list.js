/**
 * GET /api/admin/entries?q=&from=&to=&status=&prize=&page=1&pageSize=50
 * q matches email, phone digits or an exact reward code.
 * Cashiers get claimed prizes only, with masked contact details.
 */
import { handle, json } from "../../../lib/http.js";
import { entryFilters, toEntry, toCashierEntry } from "../../../lib/entries.js";
import { dayKey, storeTz } from "../../../lib/time.js";

export const onRequestGet = handle(async ({ request, env, data }) => {
  const url = new URL(request.url);
  const tz = storeTz(env);
  const today = dayKey(tz);
  const cashier = data.admin.role === "cashier";
  const { sql, params } = entryFilters(url.searchParams, today, { cashier, tz });
  const pageSize = Math.min(100, Math.max(10, Number(url.searchParams.get("pageSize")) || 50));
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const order = url.searchParams.get("status") === "redeemed_today" ? "redeemed_at DESC" : "id DESC";

  const [{ total }, { results }] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS total FROM spins ${sql}`).bind(...params).first(),
    env.DB.prepare(`SELECT * FROM spins ${sql} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .bind(...params, pageSize, (page - 1) * pageSize).all(),
  ]);

  const entries = cashier
    ? results.map((r) => toCashierEntry(r, today, data.admin.id))
    : results.map((r) => toEntry(r, today));
  return json({ entries, total, page, pageSize, today });
});
