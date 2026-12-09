/**
 * Admin authentication: PBKDF2 passwords, opaque session tokens (only their
 * SHA-256 is stored), HttpOnly cookies, login lockout, same-origin checks.
 */
import { HttpError, clientIp } from "./http.js";
import { hashPassword, randomHex, safeEqual, sha256Hex, PBKDF2_ITERATIONS } from "./crypto.js";

export const SESSION_COOKIE = "bbw_admin";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;     // 12 hours
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;       // 15 minutes
const LOCKOUT_MAX_FAILS = 8;

/* ---- sessions ----------------------------------------------------------- */

export async function createSession(db, adminId) {
  const token = randomHex(32);
  const now = Date.now();
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    db.prepare("INSERT INTO sessions (token_hash, admin_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .bind(await sha256Hex(token), adminId, now, now + SESSION_TTL_MS),
  ]);
  return token;
}

/** Returns { id, username, role, displayName } for an active account, or null. */
export async function getSessionAdmin(request, db) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = await db
    .prepare(
      `SELECT a.id, a.username, a.role, a.display_name FROM sessions s JOIN admins a ON a.id = s.admin_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND a.active = 1`,
    )
    .bind(await sha256Hex(token), Date.now())
    .first();
  return row ? toAccount(row) : null;
}

/** Public shape of a logged-in account. */
export function toAccount(row) {
  return {
    id: row.id,
    username: row.username,
    role: row.role === "cashier" ? "cashier" : "admin",
    displayName: row.display_name || row.username,
  };
}

/* ---- roles -------------------------------------------------------------- */

/**
 * What a cashier may call. Everything else under /api/admin is owner-only
 * (prizes & chances, settings, page text, CSV export, cashier accounts, password).
 * Checked on the server for every request, so hiding menu items is not the
 * only protection.
 */
const CASHIER_ALLOWED = [
  ["GET", /^\/api\/admin\/me$/],
  ["POST", /^\/api\/admin\/logout$/],
  ["GET", /^\/api\/admin\/stats$/],                       // dashboard (read-only)
  ["GET", /^\/api\/admin\/entries$/],                     // search codes
  ["PATCH", /^\/api\/admin\/entries\/\d+$/],              // mark redeemed (+ note)
  ["GET", /^\/api\/admin\/entries\/\d+\/email$/],         // preview reward email
  ["POST", /^\/api\/admin\/entries\/\d+\/email$/],        // resend reward email
];

export function assertAllowed(account, method, path) {
  if (account.role === "admin") return;
  const p = path.replace(/\/$/, "");
  if (CASHIER_ALLOWED.some(([m, re]) => m === method && re.test(p))) return;
  throw new HttpError(403, "forbidden", "Your cashier account can't do this. Ask the store owner.");
}

export async function destroySession(request, db) {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256Hex(token)).run();
}

export function sessionCookie(token) {
  return `${SESSION_COOKIE}=${token}; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_TTL_MS / 1000}`;
}

export function clearCookie() {
  return `${SESSION_COOKIE}=; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

/* ---- login -------------------------------------------------------------- */

/**
 * Verify credentials. If no admin exists yet, the first login must match the
 * ADMIN_USERNAME / ADMIN_PASSWORD secrets, and that account is then created.
 */
export async function verifyLogin(db, env, username, password) {
  const admin = await db.prepare("SELECT * FROM admins WHERE username = ?").bind(username).first();
  if (admin) {
    const hash = await hashPassword(password, admin.salt, admin.iterations);
    return safeEqual(hash, admin.password_hash) && admin.active !== 0 ? admin : null;
  }

  const { count } = await db.prepare("SELECT COUNT(*) AS count FROM admins").first();
  if (count > 0) {
    await hashPassword(password, "00".repeat(16)); // same timing as a wrong password
    return null;
  }

  // Bootstrap the first admin from secrets.
  if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD) {
    throw new HttpError(500, "not_configured", "Admin login is not configured yet (ADMIN_USERNAME / ADMIN_PASSWORD).");
  }
  const okUser = safeEqual(username.toLowerCase(), env.ADMIN_USERNAME.toLowerCase());
  const okPass = safeEqual(password, env.ADMIN_PASSWORD);
  if (!okUser || !okPass) return null;

  const salt = randomHex(16);
  const hash = await hashPassword(password, salt);
  const res = await db
    .prepare("INSERT INTO admins (username, password_hash, salt, iterations) VALUES (?, ?, ?, ?)")
    .bind(env.ADMIN_USERNAME, hash, salt, PBKDF2_ITERATIONS)
    .run();
  return { id: res.meta.last_row_id, username: env.ADMIN_USERNAME, role: "admin" };
}

export async function setPassword(db, adminId, newPassword) {
  const salt = randomHex(16);
  const hash = await hashPassword(newPassword, salt);
  await db
    .prepare("UPDATE admins SET password_hash = ?, salt = ?, iterations = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
    .bind(hash, salt, PBKDF2_ITERATIONS, adminId)
    .run();
}

/* ---- brute-force protection -------------------------------------------- */

export async function ipKey(request, env) {
  return sha256Hex(`${env.IP_HASH_SALT || "bbw"}|${clientIp(request)}`);
}

export async function assertNotLockedOut(db, key) {
  const since = Date.now() - LOCKOUT_WINDOW_MS;
  const { count } = await db
    .prepare("SELECT COUNT(*) AS count FROM login_attempts WHERE ip_hash = ? AND created_at > ?")
    .bind(key, since)
    .first();
  if (count >= LOCKOUT_MAX_FAILS) {
    throw new HttpError(429, "locked_out", "Too many failed attempts. Please wait 15 minutes and try again.");
  }
}

export async function recordFailedLogin(db, key) {
  const now = Date.now();
  await db.batch([
    db.prepare("INSERT INTO login_attempts (ip_hash, created_at) VALUES (?, ?)").bind(key, now),
    db.prepare("DELETE FROM login_attempts WHERE created_at < ?").bind(now - 24 * 60 * 60 * 1000),
  ]);
}

export async function clearFailedLogins(db, key) {
  await db.prepare("DELETE FROM login_attempts WHERE ip_hash = ?").bind(key).run();
}

/* ---- CSRF: state-changing admin requests must come from our own origin -- */

export function assertSameOrigin(request) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  const origin = request.headers.get("origin");
  const expected = new URL(request.url).origin;
  if (!origin || origin !== expected) {
    throw new HttpError(403, "bad_origin", "Request blocked for security reasons. Reload the admin page and try again.");
  }
}

/* ---- cookies ------------------------------------------------------------ */

function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}
