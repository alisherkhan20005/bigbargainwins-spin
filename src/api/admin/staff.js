/**
 * GET  /api/admin/staff  — list cashier accounts
 * POST /api/admin/staff  { displayName, username, password } — add a cashier
 * Owner/admin only (enforced in worker.js).
 */
import { handle, json, readJson, HttpError } from "../../lib/http.js";
import { toStaff, cleanUsername, cleanDisplayName, cleanPassword, passwordColumns } from "../../lib/staff.js";

export const onRequestGet = handle(async ({ env }) => {
  const { results } = await env.DB
    .prepare("SELECT * FROM admins WHERE role = 'cashier' ORDER BY active DESC, display_name COLLATE NOCASE, username")
    .all();
  return json({ staff: results.map(toStaff) });
});

export const onRequestPost = handle(async ({ request, env }) => {
  const body = await readJson(request, 2_000);
  const displayName = cleanDisplayName(body.displayName);
  const username = cleanUsername(body.username);
  const password = cleanPassword(body.password);

  const taken = await env.DB.prepare("SELECT 1 FROM admins WHERE username = ?").bind(username).first();
  if (taken) throw new HttpError(409, "username_taken", "That username is already used. Pick another one.", { field: "username" });

  const { hash, salt, iterations } = await passwordColumns(password);
  const row = await env.DB
    .prepare(
      `INSERT INTO admins (username, password_hash, salt, iterations, role, display_name, active)
       VALUES (?, ?, ?, ?, 'cashier', ?, 1) RETURNING *`,
    )
    .bind(username, hash, salt, iterations, displayName)
    .first();
  return json({ staff: toStaff(row) }, 201);
});
