/**
 * Email sending via Resend (https://resend.com) — plain fetch, no SDK.
 *
 * Secret RESEND_API_KEY:
 *   - real key ("re_…")  → emails are sent
 *   - "mock"             → nothing is sent; the email is logged (local testing)
 *   - missing            → sending is skipped and marked "skipped"
 */
const RESEND_URL = "https://api.resend.com/emails";

/**
 * @param {object} env
 * @param {{ from: string, to: string|string[], subject: string, html: string, text: string, idempotencyKey?: string }} msg
 * @returns {Promise<{ ok: boolean, id?: string, skipped?: boolean, error?: string }>}
 */
export async function sendEmail(env, msg) {
  const key = env.RESEND_API_KEY;
  if (!key) return { ok: false, skipped: true, error: "Email service is not set up yet (RESEND_API_KEY)." };

  if (key === "mock") {
    console.log(`[mock email] to=${[].concat(msg.to).join(",")} subject="${msg.subject}"`);
    return { ok: true, id: `mock-${crypto.randomUUID()}` };
  }

  try {
    const res = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        ...(msg.idempotencyKey ? { "idempotency-key": msg.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: msg.from,
        to: [].concat(msg.to),
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: `${res.status}: ${data.message || data.name || "send failed"}`.slice(0, 300) };
    return { ok: true, id: data.id };
  } catch (err) {
    return { ok: false, error: `Network error: ${String(err?.message || err)}`.slice(0, 300) };
  }
}

/** "BigBargain Binz" <rewards@…>  — quotes stripped so the header can't break. */
export function formatFrom(name, address) {
  const clean = String(name || "").replace(/["<>\r\n]/g, "").trim();
  return clean ? `${clean} <${address}>` : address;
}
