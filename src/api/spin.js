/**
 * POST /api/spin  {}  — spin first, claim after.
 *
 * The prize is drawn HERE, on the server. The browser only animates the wheel
 * to the result it receives, so nobody can cheat by editing the page.
 * No contact details yet: the visitor claims the prize afterwards (/api/claim).
 *
 * Guarantees:
 *  - one spin per device per Toronto day (UNIQUE (visitor_hash, day), race-safe)
 *  - one claimed prize per phone per Toronto day (enforced at claim time)
 *  - optional per-prize daily limits (checked inside the INSERT itself)
 *  - a cap on spins per internet connection per day (anti-abuse)
 */
import { handle, json, HttpError, clientIp } from "../lib/http.js";
import { dayKey, storeTz } from "../lib/time.js";
import { getCampaign } from "../lib/settings.js";
import { listPrizes, pickWeighted } from "../lib/prizes.js";
import { rewardCode, sha256Hex } from "../lib/crypto.js";
import { getVisitor, withVisitorCookie, publicSpin } from "../lib/visitor.js";

const MAX_ATTEMPTS = 6;

export const onRequestPost = handle(async ({ request, env }) => {
  const db = env.DB;
  const visitor = await getVisitor(request, env);
  const reply = (body, status) => withVisitorCookie(json(body, status), visitor);

  const campaign = await getCampaign(db);
  if (!campaign.active) throw new HttpError(403, "campaign_closed", campaign.closedMessage);

  const day = dayKey(storeTz(env));
  const todaysSpin = () => db.prepare("SELECT * FROM spins WHERE visitor_hash = ? AND day = ?").bind(visitor.hash, day).first();

  // This device already spun today → return that result (claimed or not).
  const existing = await todaysSpin();
  if (existing) return alreadySpun(existing, reply);

  // Cap per internet connection (stops one person clearing cookies to re-spin forever).
  const ipHash = await sha256Hex(`${env.IP_HASH_SALT || "bbw"}|${day}|${clientIp(request)}`);
  const { count: ipCount } = await db
    .prepare("SELECT COUNT(*) AS count FROM spins WHERE day = ? AND ip_hash = ?")
    .bind(day, ipHash)
    .first();
  if (ipCount >= campaign.ipDailyLimit) {
    throw new HttpError(429, "ip_limit", "Too many spins from this connection today. Please try again tomorrow.");
  }

  // Today's pool, minus prizes that already hit their daily limit.
  const [prizes, todays] = await Promise.all([
    listPrizes(db, { activeOnly: true }),
    db.prepare("SELECT prize_id, COUNT(*) AS n FROM spins WHERE day = ? GROUP BY prize_id").bind(day).all(),
  ]);
  const wonToday = new Map(todays.results.map((r) => [r.prize_id, r.n]));
  let pool = prizes.filter((p) => p.daily_cap === null || (wonToday.get(p.id) || 0) < p.daily_cap);

  const userAgent = (request.headers.get("user-agent") || "").slice(0, 300);

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const prize = pickWeighted(pool);
    if (!prize) throw new HttpError(503, "no_prizes", "All of today's prizes have been won. Please come back tomorrow!");

    const code = rewardCode();
    let result;
    try {
      // Conditional insert: only succeeds if the prize is still under its daily cap.
      result = await db
        .prepare(
          `INSERT INTO spins (day, visitor_hash, prize_id, prize_name, code, ip_hash, user_agent)
           SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
           WHERE ?8 IS NULL OR (SELECT COUNT(*) FROM spins WHERE day = ?1 AND prize_id = ?3) < ?8`,
        )
        .bind(day, visitor.hash, prize.id, prize.name, code, ipHash, userAgent, prize.daily_cap)
        .run();
    } catch (err) {
      const msg = String(err?.message || err);
      if (msg.includes("spins.code")) continue; // astronomically rare: retry with a new code
      if (msg.includes("UNIQUE")) {
        const row = await todaysSpin(); // a parallel request from the same device won
        if (row) return alreadySpun(row, reply);
      }
      throw err;
    }

    if (result.meta.changes === 1) {
      const row = await db.prepare("SELECT * FROM spins WHERE id = ?").bind(result.meta.last_row_id).first();
      return reply({ day, spin: publicSpin(row) }, 201);
    }
    // Cap was reached by a parallel request — drop this prize and draw again.
    pool = pool.filter((p) => p.id !== prize.id);
  }

  throw new HttpError(503, "busy", "The wheel is very busy right now. Please try again in a moment.");
});

function alreadySpun(row, reply) {
  return reply({
    error: {
      code: "already_spun",
      message: "You've already spun today. Come back after midnight (Toronto time) for another spin.",
      spin: publicSpin(row),
    },
  }, 409);
}
