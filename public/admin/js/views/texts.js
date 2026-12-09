/**
 * Page text — every word on the public page, grouped by section.
 * The form is generated from the schema the server sends, so new fields
 * only need to be added in one place (src/lib/settings.js).
 */
import { api } from "../api.js";
import { h, toast, markInvalid } from "../ui.js";

export default {
  title: "Page text",

  async mount({ root, actions }) {
    let data = await api("/settings");
    const { schema } = data;
    let savedJson = JSON.stringify(data.site);

    const form = h("form.text-groups", { novalidate: true, onsubmit: (e) => { e.preventDefault(); save(); } });
    const groups = [...new Set(schema.map((f) => f.group))];
    for (const group of groups) {
      const fields = schema.filter((f) => f.group === group);
      form.append(h("section.card",
        h("div.card__head", h("h2.card__title", group)),
        h("div.card__body.form-grid", fields.map((f) => fieldFor(f, getPath(data.site, f.key)))),
      ));
    }

    const saveBtn = h("button.btn.btn--primary", { type: "button", onclick: save }, "Save text");
    const savebar = h("div.savebar",
      h("span.savebar__text", "You have unsaved changes"),
      h("div.main__actions",
        h("button.btn.btn--ghost.btn--sm", { type: "button", onclick: discard }, "Discard"),
        saveBtn,
      ),
    );
    actions.replaceChildren(h("a.btn.btn--sm", { href: "../", target: "_blank", rel: "noopener" }, "View page ↗"));
    root.replaceChildren(form, savebar);

    const collect = () => {
      const site = {};
      for (const f of schema) {
        const el = form.elements.namedItem(f.key);
        const value = f.type === "list" ? el.value.split("\n").map((s) => s.trim()).filter(Boolean) : el.value;
        setPath(site, f.key, value);
      }
      return site;
    };
    const isDirty = () => JSON.stringify(collect()) !== savedJson;
    form.addEventListener("input", (e) => {
      e.target.removeAttribute("aria-invalid");
      savebar.classList.toggle("is-visible", isDirty());
    });

    async function save() {
      saveBtn.disabled = true;
      try {
        data = await api("/settings", { method: "PUT", body: { site: collect() } });
        savedJson = JSON.stringify(data.site);
        savebar.classList.remove("is-visible");
        toast("Page text saved");
      } catch (err) {
        toast(err.message, "error");
        markInvalid(form, err.field);
      } finally {
        saveBtn.disabled = false;
      }
    }

    function discard() {
      for (const f of schema) {
        const v = getPath(data.site, f.key);
        form.elements.namedItem(f.key).value = f.type === "list" ? (v || []).join("\n") : v ?? "";
      }
      savebar.classList.remove("is-visible");
    }

    return { isDirty, destroy: () => savebar.remove() };
  },
};

function fieldFor(f, value) {
  const wide = f.type === "textarea" || f.type === "list";
  const control = wide
    ? h("textarea.textarea", { name: f.key, maxlength: f.type === "list" ? null : f.max, rows: f.type === "list" ? 5 : 3, value: f.type === "list" ? (value || []).join("\n") : value ?? "" })
    : h("input.input", { name: f.key, type: f.type === "url" ? "url" : "text", maxlength: f.max, value: value ?? "" });
  return h(`label.field${wide ? ".span-2" : ""}`,
    h("span.field__label", f.label),
    control,
    f.help ? h("span.field__help", f.help) : null,
  );
}

function getPath(obj, path) { return path.split(".").reduce((o, k) => o?.[k], obj); }
function setPath(obj, path, value) {
  const keys = path.split(".");
  const last = keys.pop();
  keys.reduce((o, k) => (o[k] ??= {}), obj)[last] = value;
}
