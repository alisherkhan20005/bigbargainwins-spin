/**
 * Prize data access + validation + the weighted draw.
 */
import { HttpError } from "./http.js";
import { str, num, bool } from "./validate.js";
import { randomFloat } from "./crypto.js";

export const PRIZE_COLORS = ["pink", "rose", "magenta", "yellow", "gold", "cream", "navy", "navy-alt"];
export const MAX_PRIZES = 24;
export const MIN_PRIZES = 2;

/** DB row → API shape. `admin` includes the private fields (weight, cap). */
export function toApi(row, { admin = false } = {}) {
  const prize = {
    id: row.id,
    wheelTitle: row.wheel_title,
    wheelSub: row.wheel_sub,
    name: row.name,
    description: row.description,
    color: row.color,
  };
  if (admin) {
    prize.weight = row.weight;
    prize.dailyCap = row.daily_cap;
    prize.active = row.active === 1;
  }
  return prize;
}

export async function listPrizes(db, { activeOnly = false } = {}) {
  const sql = `SELECT * FROM prizes ${activeOnly ? "WHERE active = 1" : ""} ORDER BY position, id`;
  const { results } = await db.prepare(sql).all();
  return results;
}

/** Validate the full prize list sent by the admin "Prizes" screen. */
export function validatePrizeList(list) {
  if (!Array.isArray(list)) throw new HttpError(400, "invalid_prizes", "Prize list is missing.");
  const prizes = list.map((p, i) => {
    const label = `Prize ${i + 1}`;
    const color = String(p?.color ?? "");
    if (!PRIZE_COLORS.includes(color)) throw new HttpError(400, "invalid_field", `${label}: choose a colour.`);
    return {
      id: Number.isInteger(p?.id) && p.id > 0 ? p.id : null,
      wheelTitle: str(p?.wheelTitle, `${label} wheel title`, { max: 18 }),
      wheelSub: str(p?.wheelSub ?? "", `${label} wheel subtitle`, { max: 24, allowEmpty: true }),
      name: str(p?.name, `${label} name`, { max: 120 }),
      description: str(p?.description ?? "", `${label} description`, { max: 300, allowEmpty: true }),
      weight: num(p?.weight, `${label} chance`, { min: 0, max: 100000 }),
      color,
      dailyCap: num(p?.dailyCap, `${label} daily limit`, { min: 0, max: 100000, integer: true, nullable: true }),
      active: bool(p?.active),
    };
  });

  const active = prizes.filter((p) => p.active);
  if (active.length < MIN_PRIZES) throw new HttpError(400, "too_few_prizes", `Keep at least ${MIN_PRIZES} active prizes on the wheel.`);
  if (active.length > MAX_PRIZES) throw new HttpError(400, "too_many_prizes", `The wheel can show up to ${MAX_PRIZES} prizes.`);
  if (!active.some((p) => p.weight > 0)) throw new HttpError(400, "no_weight", "At least one active prize needs a chance above 0.");
  return prizes;
}

/**
 * Weighted random pick. Weights are relative (they don't need to add to 100).
 * @param {{id:number, weight:number}[]} pool
 */
export function pickWeighted(pool) {
  const candidates = pool.filter((p) => p.weight > 0);
  if (!candidates.length) return null;
  const total = candidates.reduce((s, p) => s + p.weight, 0);
  let r = randomFloat() * total;
  for (const p of candidates) {
    r -= p.weight;
    if (r < 0) return p;
  }
  return candidates[candidates.length - 1];
}
