/**
 * Entries & codes — search spins, mark reward codes as redeemed, export CSV.
 * Staff tip: type the customer's code in the search box, then "Mark redeemed".
 * Visitors spin first and claim afterwards, so some spins have no contact
 * details yet ("Not claimed") — those codes were never shown to anyone.
 */
import { api, exportUrl } from "../api.js";
import { h, fill, icon, ICONS, toast, fmtInt, formatPhone, formatDateTime, formatDay, debounce, redeemDialog } from "../ui.js";

const PAGE_SIZE = 50;

export default {
  title: "Entries & codes",

  async mount({ root, actions, ctx }) {
    const isAdmin = ctx.admin?.role !== "cashier";
    // Cashiers: no CSV export, no prize filter (prize settings are owner-only), masked contact details.
    const { prizes } = isAdmin ? await api("/prizes") : { prizes: [] };
    const state = { q: "", from: "", to: "", status: "claimed", prize: "", page: 1 };

    const exportBtn = isAdmin ? h("a.btn.btn--sm", { href: "#", download: "" }, icon(ICONS.download), "Export CSV") : null;
    if (exportBtn) actions.replaceChildren(exportBtn);

    const search = h("input.input", { type: "search", name: "q", placeholder: "Code, email or phone", autocomplete: "off" });
    const from = h("input.input", { type: "date", name: "from" });
    const to = h("input.input", { type: "date", name: "to" });
    const status = h("select.select", { name: "status" },
      h("option", { value: "claimed" }, "Claimed prizes"), h("option", { value: "unredeemed" }, "Claimed, not redeemed"),
      h("option", { value: "redeemed" }, "Redeemed"), h("option", { value: "redeemed_today" }, "Redeemed today"), h("option", { value: "expired" }, "Expired"),
      h("option", { value: "email_failed" }, "Email failed"),
      isAdmin ? [h("option", { value: "unclaimed" }, "Not claimed"), h("option", { value: "" }, "All spins")] : null);
    const prize = h("select.select", { name: "prize" },
      h("option", { value: "" }, "All prizes"), prizes.map((p) => h("option", { value: p.id }, p.name)));
    const prizeField = isAdmin ? field("Prize", prize) : null;
    const clear = h("button.btn.btn--ghost.btn--sm", { type: "button" }, "Clear");

    const filters = h("form.filters", { role: "search", onsubmit: (e) => e.preventDefault() },
      field("Search", search, "span-all"), field("From", from), field("To", to), field("Status", status), prizeField,
      h("div.field", clear),
    );

    const tableBody = h("div.table-wrap");
    const pager = h("div.pager");
    root.replaceChildren(
      h("div.card", h("div.card__body", filters)),
      h("div.card", tableBody, pager),
    );

    const query = () => new URLSearchParams(Object.entries({ ...state, pageSize: PAGE_SIZE }).filter(([, v]) => v !== "")).toString();

    let reqId = 0;
    async function load() {
      const id = ++reqId;
      if (exportBtn) exportBtn.href = exportUrl(query());
      const data = await api(`/entries?${query()}`);
      if (id !== reqId) return; // a newer search already started
      renderTable(data);
    }

    function renderTable({ entries, total, page }) {
      if (!entries.length) {
        tableBody.replaceChildren(h("p.empty", total === 0 && !state.q ? "No spins yet. They'll show up here as soon as people play." : "No entries match these filters."));
      } else {
        tableBody.replaceChildren(h("table.table",
          h("thead", h("tr", h("th", "When (Toronto)"), h("th", "Email"), h("th", "Phone"), h("th", "Prize"), h("th", "Code"), h("th", "Status"), h("th", "Redeemed by / note"), h("th", "Email"), h("th", h("span.visually-hidden", "Actions")))),
          h("tbody", entries.map(row)),
        ));
        tableBody.firstChild.classList.add("table--cards"); // stacks into cards on phones
      }
      const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      fill(pager,
        h("span.muted", `${fmtInt(total)} ${total === 1 ? "entry" : "entries"}${pages > 1 ? ` · page ${page} of ${pages}` : ""}`),
        pages > 1 ? h("div.pager__btns",
          h("button.btn.btn--sm", { type: "button", disabled: page <= 1, onclick: () => { state.page--; load(); } }, "Previous"),
          h("button.btn.btn--sm", { type: "button", disabled: page >= pages, onclick: () => { state.page++; load(); } }, "Next"),
        ) : null,
      );
    }

    function row(e) {
      const statusCell = h("td", { dataset: { label: "Status" } });
      const noteCell = h("td.note-cell", { dataset: { label: "Redeemed by" } });
      const emailCell = h("td.nowrap", { dataset: { label: "Email sent" } });
      const btnCell = h("td.nowrap.cell-action");
      const codeCell = h("td.nowrap.cell-code", { dataset: { label: "Code" } });
      const tr = h("tr",
        h("td.nowrap", { dataset: { label: "When" } }, formatDateTime(e.createdAt, ctx.timezone)),
        h("td.cell-wrap", { dataset: { label: "Email" } }, e.email || h("span.muted", "—")),
        h("td.nowrap", { dataset: { label: "Phone" } }, e.phone ? (isAdmin ? formatPhone(e.phone) : e.phone) : h("span.muted", "—")),
        h("td.cell-prize", { dataset: { label: "Prize" } }, e.prizeName),
        codeCell, statusCell, noteCell, emailCell, btnCell,
      );

      const paint = (entry) => {
        fill(codeCell, h("div",
          h("strong.mono", entry.code),
          entry.expiresDay ? h("span.entry-sub", `valid until ${formatDay(entry.expiresDay)}`) : null,
        ));
        fill(noteCell, entry.redeemedAt
          ? h("div", h("span", entry.redeemedBy || "—"), entry.redeemNote ? h("span.entry-sub.entry-note", `📝 ${entry.redeemNote}`) : null)
          : h("span.muted", "—"));
        if (!entry.claimedAt) {
          statusCell.replaceChildren(h("span.badge.badge--off", { title: "Spun, but the visitor didn't enter their details" }, "Not claimed"));
          emailCell.replaceChildren(h("span.muted", "—"));
          btnCell.replaceChildren();
          return;
        }
        statusCell.replaceChildren(
          entry.redeemedAt ? h("span.badge.badge--ok", { title: formatDateTime(entry.redeemedAt, ctx.timezone) }, "Redeemed")
            : entry.expired ? h("span.badge.badge--expired", "Expired")
            : h("span.badge.badge--wait", "Not yet"),
        );
        emailCell.replaceChildren(emailBadge(entry));

        const redeemBtn = h(`button.btn.btn--sm${entry.redeemedAt ? ".btn--ghost" : ".btn--primary"}`, {
          type: "button",
          disabled: entry.expired && !entry.redeemedAt,
          title: entry.expired && !entry.redeemedAt ? "This reward has expired" : null,
          onclick: async (ev) => {
            const btn = ev.currentTarget;
            const note = entry.redeemedAt ? "" : await redeemDialog(entry);
            if (note === null) return;
            btn.disabled = true;
            try {
              const res = await api(`/entries/${entry.id}`, { method: "PATCH", body: { redeemed: !entry.redeemedAt, note } });
              paint(res.entry);
              toast(res.entry.redeemedAt ? `${res.entry.code} marked as redeemed` : `${res.entry.code} set back to not redeemed`);
            } catch (err) {
              toast(err.message, "error");
              btn.disabled = false;
            }
          },
        }, entry.redeemedAt ? "Undo" : "Mark redeemed");

        const resendBtn = h("button.link-btn.entry-link", {
          type: "button",
          title: "Send the reward email to the customer again",
          onclick: async (ev) => {
            ev.currentTarget.disabled = true;
            try {
              const res = await api(`/entries/${entry.id}/email`, { method: "POST", body: {} });
              paint(res.entry);
              toast(isAdmin ? `Reward email sent to ${res.entry.email}` : "Reward email sent to the customer");
            } catch (err) {
              toast(err.message, "error");
              ev.currentTarget.disabled = false;
            }
          },
        }, "Resend");

        const previewLink = h("a.entry-link", {
          href: `../api/admin/entries/${entry.id}/email`, target: "_blank", rel: "noopener", title: "Preview the reward email",
        }, "Preview");

        emailCell.replaceChildren(h("div", emailBadge(entry), h("span.entry-sub", resendBtn, " · ", previewLink)));
        // Cashiers can only undo their own redemption for a short time.
        fill(btnCell, !isAdmin && entry.redeemedAt && !entry.canUndo ? null : redeemBtn);
      };
      paint(e);
      return tr;
    }

    function emailBadge(entry) {
      const when = entry.emailSentAt ? formatDateTime(entry.emailSentAt, ctx.timezone) : "";
      switch (entry.emailStatus) {
        case "sent": return h("span.badge.badge--ok", { title: `Sent ${when}` }, "✉ Sent");
        case "failed": return h("span.badge.badge--expired", { title: entry.emailError || "Failed" }, "✉ Failed");
        case "skipped": return h("span.badge.badge--off", { title: entry.emailError || "Email service not set up" }, "✉ Not sent");
        default: return h("span.muted", "—");
      }
    }

    const onFilter = () => {
      Object.assign(state, { q: search.value.trim(), from: from.value, to: to.value, status: status.value, prize: prize.value, page: 1 });
      load().catch((err) => toast(err.message, "error"));
    };
    search.addEventListener("input", debounce(onFilter, 300));
    [from, to, status, prize].forEach((el) => el.addEventListener("change", onFilter));
    clear.addEventListener("click", () => { filters.reset(); status.value = "claimed"; onFilter(); search.focus(); });

    await load();
    search.focus();
  },
};

function field(label, control, extra = "") {
  return h(`label.field${extra ? `.${extra}` : ""}`, h("span.field__label", label), control);
}
