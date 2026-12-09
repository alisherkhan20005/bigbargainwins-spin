/** POST /api/admin/login  { username, password, role: "admin" | "cashier" } */
import { handle, json, readJson, HttpError } from "../../lib/http.js";
import {
  verifyLogin, createSession, sessionCookie, ipKey, toAccount,
  assertNotLockedOut, recordFailedLogin, clearFailedLogins,
} from "../../lib/auth.js";

export const onRequestPost = handle(async ({ request, env }) => {
  const db = env.DB;
  const key = await ipKey(request, env);
  await assertNotLockedOut(db, key);

  const body = await readJson(request, 2_000);
  const username = typeof body.username === "string" ? body.username.trim().slice(0, 80) : "";
  const password = typeof body.password === "string" ? body.password.slice(0, 200) : "";
  const wanted = body.role === "cashier" ? "cashier" : "admin";
  if (!username || !password) throw new HttpError(400, "missing_credentials", "Enter your username and password.");

  const row = await verifyLogin(db, env, username, password);
  if (!row) {
    await recordFailedLogin(db, key);
    throw new HttpError(401, "bad_credentials", "Wrong username or password.");
  }

  const account = toAccount(row);
  // Right password, wrong tab: say which tab to use (the password was correct, so this leaks nothing).
  if (account.role !== wanted) {
    throw new HttpError(403, "wrong_role", account.role === "cashier"
      ? "This is a cashier account. Choose \"Cashier\" above and log in again."
      : "This is the admin account. Choose \"Admin\" above and log in again.");
  }

  await clearFailedLogins(db, key);
  const token = await createSession(db, account.id);
  await db.prepare("UPDATE admins SET last_login_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").bind(account.id).run();
  return json({ admin: account }, 200, { "set-cookie": sessionCookie(token) });
});
