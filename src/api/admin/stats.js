/**
 * GET /api/admin/stats — dashboard numbers.
 */
import { handle, json } from "../../lib/http.js";
import { storeTz, dayKey, addDays } from "../../lib/time.js";
import { getSetting } from "../../lib/settings.js";

export const onRequestGet = handle(async ({ env }) => {
  const db = env.DB;
  const today = dayKey(storeTz(env));
  const weekStart = addDays(today, -13);

  const [totals, todayTotals, byPrizeToday, byPrizeAll, daily, prizes] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS spins, COUNT(claimed_at) AS claimed, COUNT(redeemed_at) AS redeemed, COUNT(DISTINCT phone) AS players FROM spins`),
    db.prepare(`SELECT COUNT(*) AS spins, COUNT(claimed_at) AS claimed, COUNT(redeemed_at) AS redeemed FROM spins WHERE day = ?`).bind(today),
    db.prepare(`SELECT prize_id, COUNT(*) AS n FROM spins WHERE day = ? GROUP BY prize_id`).bind(today),
    db.prepare(`SELECT prize_id, COUNT(*) AS n, COUNT(redeemed_at) AS redeemed FROM spins GROUP BY prize_id`),
    db.prepare(`SELECT day, COUNT(*) AS n FROM spins WHERE day >= ? GROUP BY day`).bind(weekStart),
    db.prepare(`SELECT id, name, weight, daily_cap, active FROM prizes ORDER BY position, id`),
  ]);

  const t = totals.results[0];
  const td = todayTotals.results[0];
  const todayMap = new Map(byPrizeToday.results.map((r) => [r.prize_id, r.n]));
  const allMap = new Map(byPrizeAll.results.map((r) => [r.prize_id, r]));
  const dayMap = new Map(daily.results.map((r) => [r.day, r.n]));

  const campaign = await getSetting(db, "campaign", {});

  return json({
    today,
    wheelLive: campaign.active !== false,
    totals: {
      spins: t.spins, claimed: t.claimed, redeemed: t.redeemed, players: t.players,
      todaySpins: td.spins, todayClaimed: td.claimed, todayRedeemed: td.redeemed,
    },
    days: Array.from({ length: 14 }, (_, i) => {
      const day = addDays(weekStart, i);
      return { day, spins: dayMap.get(day) || 0 };
    }),
    prizes: prizes.results.map((p) => ({
      id: p.id,
      name: p.name,
      active: p.active === 1,
      dailyCap: p.daily_cap,
      today: todayMap.get(p.id) || 0,
      total: allMap.get(p.id)?.n || 0,
      redeemed: allMap.get(p.id)?.redeemed || 0,
    })),
  });
});
