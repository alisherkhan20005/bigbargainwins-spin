/**
 * Time helpers for the store's timezone (Toronto).
 * The daily limit resets at local midnight in that zone, not the visitor's.
 * Day 2: the server is the source of truth; these are only for display.
 */

/** "YYYY-MM-DD" for the given instant in the given IANA timezone. */
export function dayKey(timeZone, date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
}

/** Milliseconds until the next local midnight in the given timezone. */
export function msUntilMidnight(timeZone, date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(date).map((p) => [p.type, p.value]),
  );
  const elapsed = (+parts.hour * 3600 + +parts.minute * 60 + +parts.second) * 1000 + date.getMilliseconds();
  return Math.max(0, 86_400_000 - elapsed);
}

/** 5 h 03 m 09 s → "05:03:09" */
export function formatCountdown(ms) {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}
