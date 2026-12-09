/**
 * Admin API client. Every call goes to /api/admin/* with the session cookie.
 * A 401 anywhere sends the user back to the login screen.
 */
const BASE = "../api/admin";

export class ApiError extends Error {
  constructor(status, code, message, field) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

export async function api(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "network", "Can't reach the server. Check your connection and try again.");
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data.error || {};
    if (res.status === 401 && path !== "/login") onUnauthorized();
    throw new ApiError(res.status, err.code || "error", err.message || `Request failed (${res.status}).`, err.field);
  }
  return data;
}

export const exportUrl = (query) => `${BASE}/entries/export?${query}`;
