/**
 * Cashier accounts (managed by the owner/admin in Admin → Cashiers).
 * They share the `admins` table with role = 'cashier'.
 */
import { HttpError } from "./http.js";
import { hashPassword, randomHex, PBKDF2_ITERATIONS } from "./crypto.js";

export const MIN_CASHIER_PASSWORD = 8;
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,39}$/;

export function toStaff(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    active: row.active !== 0,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at || null,
  };
}

export function cleanUsername(value) {
  const u = String(value ?? "").trim().toLowerCase();
  if (!USERNAME_RE.test(u)) {
    throw new HttpError(400, "invalid_field", "Username: 3–40 characters, letters, numbers, dot, dash or underscore (no spaces).", { field: "username" });
  }
  return u;
}

export function cleanDisplayName(value) {
  const s = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!s) throw new HttpError(400, "invalid_field", "Enter the cashier's name.", { field: "displayName" });
  if (s.length > 40) throw new HttpError(400, "invalid_field", "Name must be 40 characters or less.", { field: "displayName" });
  return s;
}

export function cleanPassword(value) {
  const p = typeof value === "string" ? value : "";
  if (p.length < MIN_CASHIER_PASSWORD) {
    throw new HttpError(400, "weak_password", `Password must be at least ${MIN_CASHIER_PASSWORD} characters.`, { field: "password" });
  }
  if (p.length > 200) throw new HttpError(400, "weak_password", "Password is too long.", { field: "password" });
  return p;
}

export async function passwordColumns(password) {
  const salt = randomHex(16);
  return { hash: await hashPassword(password, salt), salt, iterations: PBKDF2_ITERATIONS };
}

export async function getCashier(db, id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, "bad_id", "Invalid cashier.");
  const row = await db.prepare("SELECT * FROM admins WHERE id = ? AND role = 'cashier'").bind(n).first();
  if (!row) throw new HttpError(404, "not_found", "Cashier not found.");
  return row;
}

/** Sign a cashier out everywhere (after a password reset, disable or delete). */
export const endSessions = (db, id) => db.prepare("DELETE FROM sessions WHERE admin_id = ?").bind(id);
