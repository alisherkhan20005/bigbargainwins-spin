/** POST /api/admin/logout */
import { handle, json } from "../../lib/http.js";
import { destroySession, clearCookie } from "../../lib/auth.js";

export const onRequestPost = handle(async ({ request, env }) => {
  await destroySession(request, env.DB);
  return json({ ok: true }, 200, { "set-cookie": clearCookie() });
});
