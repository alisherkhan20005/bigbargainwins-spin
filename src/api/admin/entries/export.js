/**
 * GET /api/admin/entries/export?…same filters as the list… → CSV download
 * Times are in store time (Toronto). Owner/admin only.
 */
import { handle } from "../../../lib/http.js";
import { entryFilters } from "../../../lib/entries.js";
import { storeTz, dayKey } from "../../../lib/time.js";

const MAX_ROWS = 50_000;
const COLUMNS = [
  "Date", "Spun at", "Claimed", "Claimed at", "Email", "Phone", "Prize", "Code",
  "Valid until", "Redeemed", "Redeemed at", "Redeemed by", "Redeem note", "Email status",
];

export const onRequestGet = handle(async ({ request, env }) => {
  const tz = storeTz(env);
  const today = dayKey(tz);
  const { sql, params } = entryFilters(new URL(request.url).searchParams, today, { tz });
  const { results } = await env.DB
    .prepare(`SELECT * FROM spins ${sql} ORDER BY id DESC LIMIT ${MAX_ROWS}`)
    .bind(...params)
    .all();

  const time = localTime(tz);
  const lines = [COLUMNS.map(cell).join(",")];
  for (const r of results) {
    lines.push([
      r.day, time(r.created_at), r.claimed_at ? "Yes" : "No", time(r.claimed_at),
      r.email || "", phone(r.phone), r.prize_name, r.code, r.expires_day || "",
      r.redeemed_at ? "Yes" : "No", time(r.redeemed_at), r.redeemed_by || "", r.redeemed_note || "",
      r.email_status || "",
    ].map(cell).join(","));
  }

  return new Response("\uFEFF" + lines.join("\r\n"), { // BOM: Excel opens UTF-8 correctly
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="spin-entries-${today}.csv"`,
      "cache-control": "no-store",
    },
  });
});

/** ISO UTC → "2026-11-03 14:05" in store time; spreadsheets read this as a date-time. */
function localTime(timeZone) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  return (iso) => {
    if (!iso) return "";
    const p = Object.fromEntries(fmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
  };
}

/** +14165551234 → "(416) 555-1234" — readable, and no leading "+" for spreadsheets to mangle. */
function phone(e164) {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164 || "");
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164 || "";
}

/** Quote for CSV and neutralise spreadsheet formula injection. */
function cell(value) {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
