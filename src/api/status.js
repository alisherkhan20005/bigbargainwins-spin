/**
 * GET /api/status — this device's spin for today (if any).
 * Identifies the device by its HttpOnly visitor cookie (set here on first visit).
 * Returns the reward code only after the prize has been claimed.
 */
import { handle, json } from "../lib/http.js";
import { dayKey, storeTz } from "../lib/time.js";
import { getVisitor, withVisitorCookie, publicSpin } from "../lib/visitor.js";

export const onRequestGet = handle(async ({ request, env }) => {
  const visitor = await getVisitor(request, env);
  const day = dayKey(storeTz(env));
  const row = visitor.setCookie
    ? null
    : await env.DB.prepare("SELECT * FROM spins WHERE visitor_hash = ? AND day = ?").bind(visitor.hash, day).first();
  return withVisitorCookie(json({ day, spin: publicSpin(row) }), visitor);
});
