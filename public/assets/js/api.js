/**
 * Public API client for the spin page ("spin first, claim after").
 * The server picks the prize and enforces the limits; this file only talks to
 * it. Endpoints live in /src/api/ (Cloudflare Worker). The device is identified
 * by an HttpOnly cookie the server sets, so no IDs are handled here.
 */

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}

async function request(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "network", "We couldn't reach the server. Please check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const { code = "error", message = "Something went wrong. Please try again.", ...extra } = data.error || {};
    throw new ApiError(res.status, code, message, extra);
  }
  return data;
}

let configPromise = null;

/** { site, campaign: { active, closedMessage, soundEnabled }, prizes: [...] } */
export function getConfig() {
  configPromise ??= request("api/config").catch((err) => {
    configPromise = null;
    throw err;
  });
  return configPromise;
}

/**
 * This device's spin today, or null.
 * Spin shape: { day, prizeId, prizeName, claimed, code }  (code only once claimed)
 */
export async function getStatus() {
  return (await request("api/status")).spin;
}

/**
 * Spin once (no contact details needed). Resolves the spin.
 * Rejects with ApiError — codes: already_spun (err.spin = today's result),
 * campaign_closed, ip_limit, no_prizes.
 */
export async function spin() {
  return (await request("api/spin", { method: "POST" })).spin;
}

/**
 * Claim today's prize with contact details. Resolves { spin, emailing }:
 * the claimed spin (with code + expiresDay) and whether a reward email is on its way.
 * Rejects with ApiError — codes: phone_used / invalid_email / invalid_phone
 * (err.field says which input), no_spin.
 */
export async function claim({ email, phone }) {
  const data = await request("api/claim", { method: "POST", body: { email, phone, consent: true } });
  return { spin: data.spin, emailing: Boolean(data.emailing) };
}
