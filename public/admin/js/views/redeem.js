/**
 * Redeem codes — the quick, phone-friendly counter screen.
 * Cashiers only see this page. Type the customer's code (or phone / email),
 * check the prize, tap "Mark redeemed" and note what the customer got.
 */
import { api } from "../api.js";
import { h, fill, icon, ICONS, toast, fmtInt, formatPhone, formatDateTime, formatDay, debounce, redeemDialog } from "../ui.js";

const PAGE_SIZE = 20;
const TABS = [
  ["unredeemed", "Ready to redeem"],
  ["redeemed_today", "Redeemed today"],
  ["claimed", "All"],
];

export default {
  title: "Redeem codes",

  async mount({ root, actions, ctx }) {
    const isCashier = ctx.admin?.role === "cashier";
    const state = { q: "", status: "unredeemed", page: 1 };
    let shown = [];

    const refreshBtn = h("button.btn.btn--sm", { type: "button", onclick: () => reload() }, icon(ICONS.refresh), "Refresh");
    actions.replaceChildren(refreshBtn);

    const search = h("input.input.redeem-search__input", {
      type: "search", name: "q", placeholder: "Type code, phone or email",
      autocomplete: "off", autocapitalize: "characters", spellcheck: "false", enterkeyhint: "search",
      "aria-label": "Search by code, phone or email",
    });
    const tabs = h("div.chips", { role: "tablist", "aria-label": "Show" },
      TABS.map(([value, label]) => h("button.chip", {
        type: "button", role: "tab", dataset: { value }, "aria-selected": String(value === state.status),
        onclick: () => { state.status = value; syncTabs(); reload(); },
      }, label)),
    );
    const list = h("div.redeem-list", { "aria-live": "polite" });
    const more = h("div.redeem-more");
    const countEl = h("p.redeem-count.muted");

    root.replaceChildren(
      h("div.redeem",
        h("form.redeem-search", { role: "search", onsubmit: (e) => { e.preventDefault(); search.blur(); onSearch(); } },
          h("span.redeem-search__icon", icon(ICONS.search)),
          search,
        ),
        tabs,
        countEl,
        list,
        more,
      ),
    );

    function syncTabs() {
      tabs.querySelectorAll(".chip").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.value === state.status)));
    }

    const query = () => new URLSearchParams(Object.entries({ ...state, pageSize: PAGE_SIZE }).filter(([, v]) => v !== "")).toString();

    let reqId = 0;
    async function load({ append = false } = {}) {
      const id = ++reqId;
      const data = await api(`/entries?${query()}`);
      if (id !== reqId) return; // a newer search started
      shown = append ? shown.concat(data.entries) : data.entries;
      render(data.total);
    }
    function reload() {
      state.page = 1;
      return load().catch((err) => toast(err.message, "error"));
    }

    function render(total) {
      countEl.textContent = state.q
        ? `${fmtInt(total)} ${total === 1 ? "match" : "matches"} for "${state.q}"`
        : `${fmtInt(total)} ${total === 1 ? "code" : "codes"}`;
      if (!shown.length) {
        list.replaceChildren(h("div.card", h("p.empty",
          state.q ? "No code found. Check the spelling, or try the customer's phone number." : emptyText())));
      } else {
        list.replaceChildren(...shown.map(card));
      }
      fill(more, shown.length < total
        ? h("button.btn.btn--block", { type: "button", onclick: () => { state.page++; load({ append: true }).catch((e) => toast(e.message, "error")); } }, "Show more")
        : null);
    }

    function emptyText() {
      if (state.status === "unredeemed") return "No codes waiting. 🎉";
      if (state.status === "redeemed_today") return "Nothing redeemed yet today.";
      return "No codes yet.";
    }

    function card(entry) {
      const el = h("article.card.code-card");
      const paint = (e) => {
        el.classList.toggle("is-redeemed", Boolean(e.redeemedAt));
        el.classList.toggle("is-expired", Boolean(e.expired));
        const contact = [isCashier ? e.phone : formatPhone(e.phone), e.email].filter(Boolean).join(" · ");
        fill(el,
          h("div.code-card__top",
            h("div.code-card__prize", e.prizeName),
            e.redeemedAt ? h("span.badge.badge--ok", "✓ Redeemed")
              : e.expired ? h("span.badge.badge--expired", "Expired")
              : h("span.badge.badge--wait", "Ready"),
          ),
          h("div.code-card__code.mono", e.code),
          h("dl.code-card__meta",
            e.expiresDay ? h("div", h("dt", "Valid until"), h("dd", formatDay(e.expiresDay))) : null,
            e.claimedAt ? h("div", h("dt", "Claimed"), h("dd", formatDateTime(e.claimedAt, ctx.timezone))) : null,
            contact ? h("div.span-all", h("dt", "Customer"), h("dd", contact)) : null,
          ),
          e.redeemedAt ? h("div.code-card__redeemed",
            h("p", h("strong", "Redeemed "), formatDateTime(e.redeemedAt, ctx.timezone), e.redeemedBy ? ` by ${e.redeemedBy}` : ""),
            e.redeemNote ? h("p.code-card__note", `📝 ${e.redeemNote}`) : h("p.muted.small", "No note"),
          ) : null,
          h("div.code-card__actions", action(e)),
        );
      };

      const action = (e) => {
        if (!e.redeemedAt) {
          if (e.expired) return h("p.muted.small", `Expired on ${formatDay(e.expiresDay)}. This reward can't be redeemed.`);
          return h("button.btn.btn--primary.btn--block.btn--lg", {
            type: "button",
            onclick: async (ev) => {
              const btn = ev.currentTarget;
              const note = await redeemDialog(e);
              if (note === null) return;
              btn.disabled = true;
              try {
                const res = await api(`/entries/${e.id}`, { method: "PATCH", body: { redeemed: true, note } });
                paint(res.entry);
                toast(`${res.entry.code} redeemed`);
              } catch (err) {
                toast(err.message, "error");
                if (err.code === "already_redeemed") reload(); else btn.disabled = false;
              }
            },
          }, "✓ Mark redeemed");
        }
        const canUndo = isCashier ? e.canUndo : true;
        if (!canUndo) return null;
        return h("button.btn.btn--ghost.btn--sm", {
          type: "button",
          onclick: async (ev) => {
            ev.currentTarget.disabled = true;
            try {
              const res = await api(`/entries/${e.id}`, { method: "PATCH", body: { redeemed: false } });
              paint(res.entry);
              toast(`${res.entry.code} set back to not redeemed`);
            } catch (err) {
              toast(err.message, "error");
              ev.currentTarget.disabled = false;
            }
          },
        }, "Undo");
      };

      paint(entry);
      return el;
    }

    const onSearch = () => {
      const q = search.value.trim();
      if (q === state.q) return;
      state.q = q;
      reload();
    };
    search.addEventListener("input", debounce(onSearch, 300));

    await load();
    if (!matchMedia("(pointer: coarse)").matches) search.focus(); // don't pop the phone keyboard on open
  },
};
