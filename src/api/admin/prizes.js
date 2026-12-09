/**
 * GET /api/admin/prizes — full prize list incl. weights, caps, inactive ones
 * PUT /api/admin/prizes  { prizes: [...] } — save the whole list in one transaction
 *   - items with an existing id are updated
 *   - items without an id are created
 *   - existing prizes missing from the list are deleted (past spins keep the prize name)
 */
import { handle, json, readJson } from "../../lib/http.js";
import { listPrizes, toApi, validatePrizeList } from "../../lib/prizes.js";

export const onRequestGet = handle(async ({ env }) => {
  const rows = await listPrizes(env.DB);
  return json({ prizes: rows.map((r) => toApi(r, { admin: true })) });
});

export const onRequestPut = handle(async ({ request, env }) => {
  const db = env.DB;
  const body = await readJson(request, 100_000);
  const prizes = validatePrizeList(body.prizes);

  const existingIds = new Set((await listPrizes(db)).map((r) => r.id));
  const keepIds = new Set(prizes.filter((p) => p.id && existingIds.has(p.id)).map((p) => p.id));
  const stmts = [];

  for (const id of existingIds) {
    if (!keepIds.has(id)) stmts.push(db.prepare("DELETE FROM prizes WHERE id = ?").bind(id));
  }

  prizes.forEach((p, position) => {
    const values = [position, p.wheelTitle, p.wheelSub, p.name, p.description, p.weight, p.color, p.dailyCap, p.active ? 1 : 0];
    if (p.id && keepIds.has(p.id)) {
      stmts.push(
        db.prepare(
          `UPDATE prizes SET position = ?, wheel_title = ?, wheel_sub = ?, name = ?, description = ?, weight = ?,
             color = ?, daily_cap = ?, active = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE id = ?`,
        ).bind(...values, p.id),
      );
    } else {
      stmts.push(
        db.prepare(
          `INSERT INTO prizes (position, wheel_title, wheel_sub, name, description, weight, color, daily_cap, active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(...values),
      );
    }
  });

  await db.batch(stmts); // D1 batches run as a single transaction
  const rows = await listPrizes(db);
  return json({ prizes: rows.map((r) => toApi(r, { admin: true })) });
});
