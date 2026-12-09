/** GET /api/admin/me — who is logged in (used on admin page load). */
import { handle, json } from "../../lib/http.js";
import { storeTz, dayKey } from "../../lib/time.js";

export const onRequestGet = handle(async ({ env, data }) => {
  const tz = storeTz(env);
  const { id, ...account } = data.admin;
  return json({ admin: account, timezone: tz, today: dayKey(tz) });
});
