/**
 * Store-timezone helpers. The daily limit resets at local midnight in the
 * store's timezone (Toronto), regardless of where the visitor or server is.
 */
export const DEFAULT_TZ = "America/Toronto";

export function storeTz(env) {
  return env.STORE_TIMEZONE || DEFAULT_TZ;
}

/** "YYYY-MM-DD" for an instant in the given IANA timezone. */
export function dayKey(timeZone, date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** Shift a YYYY-MM-DD key by n days. */
export function addDays(key, n) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** UTC ISO instant when the given store-local day (YYYY-MM-DD) starts. */
export function dayStartUtc(timeZone, key) {
  const guess = Date.parse(`${key}T00:00:00Z`);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  const local = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  return new Date(guess - (local - guess)).toISOString(); // shift by the zone's offset at that moment
}
