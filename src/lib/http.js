/**
 * HTTP helpers shared by every API route.
 */

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...headers } });
}

export function errorResponse(err) {
  if (err instanceof HttpError) {
    return json({ error: { code: err.code, message: err.message, ...err.extra } }, err.status);
  }
  console.error(err);
  return json({ error: { code: "server_error", message: "Something went wrong. Please try again." } }, 500);
}

/** Parse a JSON body with a size limit and content-type check. */
export async function readJson(request, maxBytes = 64_000) {
  const type = request.headers.get("content-type") || "";
  if (!type.includes("application/json")) {
    throw new HttpError(415, "bad_content_type", "Expected a JSON request.");
  }
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, "too_large", "Request is too large.");
  try {
    const data = JSON.parse(text);
    if (data === null || typeof data !== "object") throw new Error("not an object");
    return data;
  } catch {
    throw new HttpError(400, "bad_json", "Invalid JSON.");
  }
}

/**
 * Wrap a Pages Function handler so thrown HttpErrors become JSON responses.
 * @param {(ctx: EventContext) => Promise<Response>} fn
 */
export const handle = (fn) => async (ctx) => {
  try {
    return await fn(ctx);
  } catch (err) {
    return errorResponse(err);
  }
};

export function clientIp(request) {
  return request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
}
