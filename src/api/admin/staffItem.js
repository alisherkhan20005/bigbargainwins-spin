/**
 * PATCH  /api/admin/staff/:id  { displayName?, password?, active? } — edit a cashier
 * DELETE /api/admin/staff/:id  — remove a cashier (their redemptions keep their name)
 * Owner/admin only (enforced in worker.js).
 */
import { handle, json, readJson } from "../../lib/http.js";
import { toStaff, getCashier, cleanDisplayName, cleanPassword, passwordColumns, endSessions } from "../../lib/staff.js";

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

export const onRequestPatch = handle(async ({ request, env, params }) => {
  const db = env.DB;
  const current = await getCashier(db, params.id);
  const body = await readJson(request, 2_000);

  const sets = [];
  const values = [];
  if (body.displayName !== undefined) { sets.push("display_name = ?"); values.push(cleanDisplayName(body.displayName)); }
  if (body.active !== undefined) { sets.push("active = ?"); values.push(body.active ? 1 : 0); }
  let signOut = body.active === false;
  if (body.password !== undefined) {
    const { hash, salt, iterations } = await passwordColumns(cleanPassword(body.password));
    sets.push("password_hash = ?", "salt = ?", "iterations = ?");
    values.push(hash, salt, iterations);
    signOut = true;
  }
  if (!sets.length) return json({ staff: toStaff(current) });

  const statements = [
    db.prepare(`UPDATE admins SET ${sets.join(", ")}, updated_at = ${NOW} WHERE id = ? AND role = 'cashier'`).bind(...values, current.id),
  ];
  if (signOut) statements.push(endSessions(db, current.id));
  await db.batch(statements);

  const row = await db.prepare("SELECT * FROM admins WHERE id = ?").bind(current.id).first();
  return json({ staff: toStaff(row) });
});

export const onRequestDelete = handle(async ({ env, params }) => {
  const db = env.DB;
  const current = await getCashier(db, params.id);
  await db.batch([
    endSessions(db, current.id),
    db.prepare("DELETE FROM admins WHERE id = ? AND role = 'cashier'").bind(current.id),
  ]);
  return json({ ok: true });
});
