/**
 * Anonymous visitor identity for "spin first, claim after".
 *
 * Each browser gets a random ID in an HttpOnly cookie. Only its salted hash is
 * stored, and the database allows ONE spin per visitor per Toronto day.
 * The claim step then attaches email + phone (one claim per phone per day).
 */
import { randomHex, sha256Hex } from "./crypto.js";

const COOKIE = "bbw_vid";
const MAX_AGE = 400 * 24 * 60 * 60; // browsers cap cookies at 400 days

/** @returns {Promise<{ hash: string, setCookie: string | null }>} */
export async function getVisitor(request, env) {
  let id = readCookie(request, COOKIE);
  let setCookie = null;
  if (!id || !/^[a-f0-9]{32}$/.test(id)) {
    id = randomHex(16);
    setCookie = `${COOKIE}=${id}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=${MAX_AGE}`;
  }
  return { hash: await sha256Hex(`${env.IP_HASH_SALT || "bbw"}|visitor|${id}`), setCookie };
}

/** Attach the visitor cookie (if new) to a Response. */
export function withVisitorCookie(response, visitor) {
  if (visitor.setCookie) response.headers.append("set-cookie", visitor.setCookie);
  return response;
}

function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

/** Spin row → public API shape. The reward code is only revealed once claimed. */
export function publicSpin(row) {
  if (!row) return null;
  const claimed = Boolean(row.claimed_at);
  return {
    day: row.day,
    prizeId: row.prize_id,
    prizeName: row.prize_name,
    claimed,
    code: claimed ? row.code : null,
    expiresDay: claimed ? row.expires_day || null : null,
    emailed: claimed && row.email_status === "sent",
  };
}
