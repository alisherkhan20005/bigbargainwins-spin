/**
 * Cashiers — the owner adds cashier logins, resets passwords, turns them
 * off or removes them. Cashiers can only use "Redeem codes".
 */
import { api } from "../api.js";
import { h, fill, icon, ICONS, toast, formatDateTime, confirmDialog, markInvalid } from "../ui.js";

const MIN_PASSWORD = 8;

export default {
  title: "Cashiers",

  async mount({ root, ctx }) {
    const listBody = h("div");
    const formError = h("p.form-error", { role: "alert", hidden: true });

    const addForm = h("form", { novalidate: true, onsubmit: addCashier },
      h("div.form-grid.form-grid--3",
        field("Name", h("input.input", { name: "displayName", maxlength: 40, placeholder: "e.g. Sara", autocomplete: "off", required: true })),
        field("Username", h("input.input", { name: "username", maxlength: 40, placeholder: "e.g. sara", autocomplete: "off", autocapitalize: "none", spellcheck: "false", required: true }),
          "Used to log in. Letters, numbers, dot, dash or underscore."),
        field("Password", h("input.input", { name: "password", type: "text", minlength: MIN_PASSWORD, autocomplete: "new-password", required: true }),
          `At least ${MIN_PASSWORD} characters.`),
      ),
      formError,
      h("div.form-actions", h("button.btn.btn--primary", { type: "submit" }, icon(ICONS.plus), "Add cashier")),
    );

    root.replaceChildren(
      h("div.notice",
        h("span", "Cashiers log in on the same page with the ", h("strong", "Cashier"), " tab. They can see the Dashboard, look up codes in Redeem codes and Entries & codes, mark prizes as redeemed (with a note) and resend reward emails. They can't change prizes, chances, settings or page text, can't export CSV or manage cashiers, and only see part of each customer's phone and email."),
      ),
      h("div.card.mt-lg",
        h("div.card__head", h("h2.card__title", "Your cashiers")),
        h("div.card__body", listBody),
      ),
      h("div.card",
        h("div.card__head", h("h2.card__title", "Add a cashier")),
        h("div.card__body", addForm),
      ),
    );

    async function load() {
      const { staff } = await api("/staff");
      if (!staff.length) {
        listBody.replaceChildren(h("p.empty", "No cashiers yet. Add one below."));
        return;
      }
      listBody.replaceChildren(h("div.staff-list", staff.map(row)));
    }

    function row(s) {
      const el = h("div.staff-row");
      const paint = (x) => {
        fill(el,
          h("div.staff-row__who",
            h("span.staff-row__avatar", (x.displayName || x.username).slice(0, 1).toUpperCase()),
            h("div",
              h("p.staff-row__name", x.displayName, " ", x.active ? h("span.badge.badge--ok", "Active") : h("span.badge.badge--off", "Turned off")),
              h("p.muted.small", "Username: ", h("strong.mono", x.username),
                " · ", x.lastLoginAt ? `last login ${formatDateTime(x.lastLoginAt, ctx.timezone)}` : "never logged in"),
            ),
          ),
          h("div.staff-row__tools",
            h("button.btn.btn--sm", { type: "button", onclick: () => resetPassword(x) }, "New password"),
            h("button.btn.btn--sm", { type: "button", onclick: () => toggle(x) }, x.active ? "Turn off" : "Turn on"),
            h("button.icon-btn.icon-btn--danger", { type: "button", title: "Remove cashier", "aria-label": `Remove ${x.displayName}`, onclick: () => remove(x) }, icon(ICONS.trash)),
          ),
        );
      };

      async function resetPassword(x) {
        const pw = await passwordDialog(x);
        if (pw === null) return;
        try {
          const res = await api(`/staff/${x.id}`, { method: "PATCH", body: { password: pw } });
          paint(res.staff);
          toast(`New password saved for ${x.displayName}. They've been logged out everywhere.`);
        } catch (err) { toast(err.message, "error"); }
      }

      async function toggle(x) {
        if (x.active && !(await confirmDialog({
          title: `Turn off ${x.displayName}?`,
          text: "They'll be logged out right away and can't log in until you turn them back on.",
          ok: "Turn off",
        }))) return;
        try {
          const res = await api(`/staff/${x.id}`, { method: "PATCH", body: { active: !x.active } });
          paint(res.staff);
          toast(res.staff.active ? `${x.displayName} can log in again` : `${x.displayName} is turned off`);
        } catch (err) { toast(err.message, "error"); }
      }

      async function remove(x) {
        if (!(await confirmDialog({
          title: `Remove ${x.displayName}?`,
          text: "Their login is deleted. Codes they already redeemed keep their name.",
          ok: "Remove cashier",
        }))) return;
        try {
          await api(`/staff/${x.id}`, { method: "DELETE" });
          toast(`${x.displayName} removed`);
          load();
        } catch (err) { toast(err.message, "error"); }
      }

      paint(s);
      return el;
    }

    async function addCashier(e) {
      e.preventDefault();
      formError.hidden = true;
      addForm.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
      const btn = addForm.querySelector("button[type=submit]");
      btn.disabled = true;
      try {
        const body = {
          displayName: addForm.displayName.value,
          username: addForm.username.value,
          password: addForm.password.value,
        };
        const res = await api("/staff", { method: "POST", body });
        toast(`${res.staff.displayName} added. They can log in with the Cashier tab.`);
        addForm.reset();
        await load();
      } catch (err) {
        formError.textContent = err.message;
        formError.hidden = false;
        markInvalid(addForm, err.field);
      } finally {
        btn.disabled = false;
      }
    }

    await load();
  },
};

function field(label, control, help) {
  return h("label.field", h("span.field__label", label), control, help ? h("span.field__help", help) : null);
}

/** Ask for a new cashier password. Resolves to the password or null. */
function passwordDialog(x) {
  const input = h("input.input", { name: "password", type: "text", minlength: MIN_PASSWORD, autocomplete: "new-password" });
  const error = h("p.form-error", { role: "alert", hidden: true });
  const dialog = h("dialog.confirm",
    h("form", { method: "dialog" },
      h("h2.confirm__title", `New password for ${x.displayName}`),
      h("p.confirm__text", "They'll be logged out on every device and need the new password to log in."),
      h("label.field.mt", h("span.field__label", "New password"), input, h("span.field__help", `At least ${MIN_PASSWORD} characters.`)),
      error,
      h("div.confirm__actions",
        h("button.btn.btn--ghost", { value: "cancel", type: "submit" }, "Cancel"),
        h("button.btn.btn--primary", { value: "ok", type: "submit" }, "Save password"),
      ),
    ),
  );
  // Keep the dialog open until the password is long enough.
  dialog.querySelector("form").addEventListener("submit", (e) => {
    if (e.submitter?.value === "ok" && input.value.length < MIN_PASSWORD) {
      e.preventDefault();
      error.textContent = `Password must be at least ${MIN_PASSWORD} characters.`;
      error.hidden = false;
      input.setAttribute("aria-invalid", "true");
      input.focus();
    }
  });
  document.body.append(dialog);
  dialog.showModal();
  input.focus();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      const ok = dialog.returnValue === "ok";
      const value = input.value;
      dialog.remove();
      resolve(ok ? value : null);
    }, { once: true });
  });
}
