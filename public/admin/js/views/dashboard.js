/**
 * Dashboard — today at a glance, 14-day trend, per-prize breakdown.
 */
import { api } from "../api.js";
import { h, icon, ICONS, fmtInt, pct, formatDay } from "../ui.js";

export default {
  title: "Dashboard",

  async mount({ root, actions, ctx }) {
    const isAdmin = ctx.admin?.role !== "cashier";
    const stats = await api("/stats");
    const refresh = h("button.btn.btn--sm", { type: "button", onclick: () => location.reload() }, icon(ICONS.refresh), "Refresh");
    actions.replaceChildren(
      stats.wheelLive
        ? h("span.badge.badge--live", "Wheel is live")
        : isAdmin ? h("a.badge.badge--off", { href: "#/settings" }, "Wheel is paused") : h("span.badge.badge--off", "Wheel is paused"),
      refresh,
    );
    root.replaceChildren(render(stats, isAdmin));
  },
};

function render({ totals, days, prizes, today }, isAdmin) {
  const kpis = h("div.kpis",
    kpi("Spins today", fmtInt(totals.todaySpins), `${fmtInt(totals.todayClaimed)} claimed · ${fmtInt(totals.todayRedeemed)} redeemed`, true),
    kpi("Prizes claimed", fmtInt(totals.claimed), `${pct(totals.claimed, totals.spins)} of ${fmtInt(totals.spins)} spins`),
    kpi("Players", fmtInt(totals.players), "unique phone numbers"),
    kpi("Codes redeemed", fmtInt(totals.redeemed), `${pct(totals.redeemed, totals.claimed)} of claimed prizes`),
  );

  const max = Math.max(1, ...days.map((d) => d.spins));
  const chart = h("div.card",
    h("div.card__head", h("h2.card__title", "Spins — last 14 days"), h("span.muted.small", `${formatDay(days[0].day)} – ${formatDay(days[days.length - 1].day)}`)),
    h("div.card__body",
      h("div.bars", { role: "img", "aria-label": days.map((d) => `${formatDay(d.day)}: ${d.spins}`).join(", ") },
        days.map((d) => h("div.bars__col",
          h(`div.bars__bar${d.day === today ? ".is-today" : ""}`, { style: { height: `${(d.spins / max) * 100}%` } },
            d.spins ? h("span", d.spins) : null),
          h("span.bars__label", { title: formatDay(d.day) }, Number(d.day.slice(8))),
        )),
      ),
    ),
  );

  const table = h("div.card",
    h("div.card__head", h("h2.card__title", "Prizes won"), isAdmin ? h("a.btn.btn--sm", { href: "#/prizes" }, "Edit prizes") : null),
    h("div.card__body.table-wrap",
      prizes.length
        ? h("table.table",
            h("thead", h("tr", h("th", "Prize"), h("th.num", "Today"), h("th.num", "All time"), h("th.num", "Redeemed"))),
            h("tbody", prizes.map((p) => h("tr",
              h("td", p.name, !p.active ? h("span.badge.badge--off", { class: "ml" }, " off") : null),
              h("td.num.nowrap", p.dailyCap === null ? fmtInt(p.today) : `${fmtInt(p.today)} / ${fmtInt(p.dailyCap)}`),
              h("td.num", fmtInt(p.total)),
              h("td.num", fmtInt(p.redeemed)),
            ))),
          )
        : h("p.empty", "No prizes yet."),
    ),
  );

  return h("div", kpis, h("div.dash-grid", chart, table));
}

function kpi(label, value, sub, accent = false) {
  return h(`div.card.kpi${accent ? ".kpi--accent" : ""}`,
    h("p.kpi__label", label),
    h("p.kpi__value", value),
    h("p.kpi__sub", sub),
  );
}
