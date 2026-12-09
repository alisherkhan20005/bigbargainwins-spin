/**
 * Settings — turn the wheel on/off, anti-abuse limit, admin password.
 */
import { api } from "../api.js";
import { h, toast, markInvalid } from "../ui.js";

export default {
  title: "Settings",

  async mount({ root, ctx }) {
    const data = await api("/settings");
    const c = data.campaign;

    /* ---- campaign ------------------------------------------------------ */
    const campaignForm = h("form", { novalidate: true, onsubmit: saveCampaign },
      h("div.form-grid",
        h("div.field.span-2",
          h("label.switch",
            h("input", { type: "checkbox", name: "active", checked: c.active }),
            h("span.switch__track"),
            h("span", "Wheel is live (people can spin)"),
          ),
          h("span.field__help", "Switch off to pause the promotion. Visitors will see the message below instead of spinning."),
        ),
        h("div.field.span-2",
          h("label.switch",
            h("input", { type: "checkbox", name: "soundEnabled", checked: c.soundEnabled !== false }),
            h("span.switch__track"),
            h("span", "Sound effects"),
          ),
          h("span.field__help", "Spin ticking, button click, win chime and claim sound. Turning this off also turns off the music."),
        ),
        h("div.field.span-2",
          h("label.switch",
            h("input", { type: "checkbox", name: "musicEnabled", checked: c.musicEnabled !== false }),
            h("span.switch__track"),
            h("span", "Background music"),
          ),
          h("span.field__help", "Upbeat music loop. Starts after the visitor's first tap (phones don't allow music before that). Visitors can mute it with the 🔊 button."),
        ),
        h("label.field.span-2",
          h("span.field__label", "Message when paused"),
          h("textarea.textarea", { name: "closedMessage", maxlength: 240, rows: 2, value: c.closedMessage }),
        ),
        h("label.field",
          h("span.field__label", "Max spins per internet connection per day"),
          h("input.input", { name: "ipDailyLimit", type: "number", min: 1, max: 1000, step: 1, value: c.ipDailyLimit }),
          h("span.field__help", "Stops one person spinning many times with made-up phone numbers. Keep it high enough for a busy store Wi-Fi (default 25)."),
        ),
        h("div.field",
          h("span.field__label", "Daily reset"),
          h("p", `Midnight, ${ctx.timezone.replace("_", " ")} time`),
          h("span.field__help", "Each phone number gets one spin per day in this timezone."),
        ),
      ),
      h("div.form-actions", h("button.btn.btn--primary", { type: "submit" }, "Save settings")),
    );

    async function saveCampaign(e) {
      e.preventDefault();
      const f = campaignForm.elements;
      const btn = campaignForm.querySelector("[type=submit]");
      btn.disabled = true;
      try {
        await api("/settings", {
          method: "PUT",
          body: { campaign: { active: f.active.checked, soundEnabled: f.soundEnabled.checked, musicEnabled: f.musicEnabled.checked, closedMessage: f.closedMessage.value, ipDailyLimit: Number(f.ipDailyLimit.value) } },
        });
        toast(f.active.checked ? "Saved — the wheel is live" : "Saved — the wheel is paused");
      } catch (err) {
        toast(err.message, "error");
      } finally {
        btn.disabled = false;
      }
    }

    /* ---- reward emails & expiry ---------------------------------------- */
    const r = data.rewards;
    const serviceBadge = {
      connected: h("span.badge.badge--ok", "Email service connected"),
      "test mode": h("span.badge.badge--wait", "Test mode — emails are not really sent"),
      "not set up": h("span.badge.badge--off", "Email service not set up"),
    }[data.emailService];

    const rewardsForm = h("form", { novalidate: true, onsubmit: saveRewards },
      h("div.form-grid",
        h("label.field",
          h("span.field__label", "Codes valid for (days)"),
          h("input.input", { name: "codeValidDays", type: "number", min: 0, max: 365, step: 1, value: r.codeValidDays }),
          h("span.field__help", "Counted from the day the prize is claimed. 0 = codes never expire."),
        ),
        h("label.field",
          h("span.field__label", "Store phone (shown in emails)"),
          h("input.input", { name: "storePhone", type: "tel", maxlength: 30, value: r.storePhone }),
        ),
        h("label.field.span-2",
          h("span.field__label", "Redeem note (email)"),
          h("textarea.textarea", { name: "redeemNote", maxlength: 200, rows: 2, value: r.redeemNote }),
        ),
        h("div.field.span-2",
          h("label.switch",
            h("input", { type: "checkbox", name: "emailEnabled", checked: r.emailEnabled }),
            h("span.switch__track"), h("span", "Email customers their reward code after claiming"),
          ),
        ),
        h("label.field",
          h("span.field__label", "Sender name"),
          h("input.input", { name: "fromName", maxlength: 60, value: r.fromName }),
        ),
        h("label.field",
          h("span.field__label", "Sender address"),
          h("input.input", { name: "fromAddress", type: "email", maxlength: 120, value: r.fromAddress }),
          h("span.field__help", "Must be on a domain verified with the email service (bigbargainwins.com)."),
        ),
        h("div.field.span-2",
          h("label.switch",
            h("input", { type: "checkbox", name: "notifyEnabled", checked: r.notifyEnabled }),
            h("span.switch__track"), h("span", "Send me a copy of every claim"),
          ),
        ),
        h("label.field.span-2",
          h("span.field__label", "Send claim copies to"),
          h("input.input", { name: "notifyEmail", type: "email", maxlength: 120, value: r.notifyEmail }),
        ),
      ),
      h("div.form-actions", h("button.btn.btn--primary", { type: "submit" }, "Save email settings")),
    );

    async function saveRewards(e) {
      e.preventDefault();
      const f = rewardsForm.elements;
      rewardsForm.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
      const btn = rewardsForm.querySelector("[type=submit]");
      btn.disabled = true;
      try {
        await api("/settings", {
          method: "PUT",
          body: {
            rewards: {
              codeValidDays: Number(f.codeValidDays.value), storePhone: f.storePhone.value, redeemNote: f.redeemNote.value,
              emailEnabled: f.emailEnabled.checked, fromName: f.fromName.value, fromAddress: f.fromAddress.value,
              notifyEnabled: f.notifyEnabled.checked, notifyEmail: f.notifyEmail.value,
            },
          },
        });
        toast("Email settings saved");
      } catch (err) {
        toast(err.message, "error");
        markInvalid(rewardsForm, err.field);
      } finally {
        btn.disabled = false;
      }
    }

    /* ---- password ------------------------------------------------------ */
    const pwForm = h("form", { novalidate: true, onsubmit: savePassword },
      h("input", { type: "text", name: "username", value: ctx.admin.username, autocomplete: "username", hidden: true }),
      h("div.form-grid",
        h("label.field.span-2",
          h("span.field__label", "Current password"),
          h("input.input", { name: "currentPassword", type: "password", autocomplete: "current-password", required: true }),
        ),
        h("label.field",
          h("span.field__label", "New password"),
          h("input.input", { name: "newPassword", type: "password", autocomplete: "new-password", minlength: 10, required: true }),
          h("span.field__help", "At least 10 characters."),
        ),
        h("label.field",
          h("span.field__label", "Repeat new password"),
          h("input.input", { name: "repeatPassword", type: "password", autocomplete: "new-password", required: true }),
        ),
      ),
      h("div.form-actions", h("button.btn", { type: "submit" }, "Change password")),
    );

    async function savePassword(e) {
      e.preventDefault();
      const f = pwForm.elements;
      pwForm.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
      if (f.newPassword.value !== f.repeatPassword.value) {
        markInvalid(pwForm, "repeatPassword");
        return toast("The new passwords don't match.", "error");
      }
      const btn = pwForm.querySelector("[type=submit]");
      btn.disabled = true;
      try {
        await api("/password", { method: "POST", body: { currentPassword: f.currentPassword.value, newPassword: f.newPassword.value } });
        pwForm.reset();
        toast("Password changed. Other devices have been signed out.");
      } catch (err) {
        toast(err.message, "error");
        markInvalid(pwForm, err.field);
      } finally {
        btn.disabled = false;
      }
    }

    root.replaceChildren(
      h("section.card", h("div.card__head", h("h2.card__title", "Spin & Win")), h("div.card__body", campaignForm)),
      h("section.card", h("div.card__head", h("h2.card__title", "Reward emails & expiry"), serviceBadge), h("div.card__body", rewardsForm)),
      h("section.card",
        h("div.card__head", h("h2.card__title", "Admin password"), h("span.muted.small", `Signed in as ${ctx.admin.username}`)),
        h("div.card__body", pwForm),
      ),
    );
  },
};
