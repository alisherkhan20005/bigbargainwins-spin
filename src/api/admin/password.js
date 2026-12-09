/** POST /api/admin/password  { currentPassword, newPassword } */
import { handle, json, readJson, HttpError } from "../../lib/http.js";
import { verifyLogin, setPassword, createSession, sessionCookie } from "../../lib/auth.js";

export const onRequestPost = handle(async ({ request, env, data }) => {
  const db = env.DB;
  const body = await readJson(request, 2_000);
  const current = typeof body.currentPassword === "string" ? body.currentPassword : "";
  const next = typeof body.newPassword === "string" ? body.newPassword : "";

  if (next.length < 10) throw new HttpError(400, "weak_password", "New password must be at least 10 characters.", { field: "newPassword" });
  if (next.length > 200) throw new HttpError(400, "weak_password", "New password is too long.", { field: "newPassword" });

  const ok = await verifyLogin(db, env, data.admin.username, current);
  if (!ok) throw new HttpError(400, "bad_password", "Current password is wrong.", { field: "currentPassword" });

  await setPassword(db, data.admin.id, next);
  // Sign out every other device, keep this one signed in with a fresh session.
  await db.prepare("DELETE FROM sessions WHERE admin_id = ?").bind(data.admin.id).run();
  const token = await createSession(db, data.admin.id);
  return json({ ok: true }, 200, { "set-cookie": sessionCookie(token) });
});
