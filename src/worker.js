/**
 * BigBargain Wins — Daily Spin & Win
 * Cloudflare Worker entry: domain redirects → API routes → static pages,
 * with security headers on every response.
 */
import { errorResponse, HttpError } from "./lib/http.js";
import { assertSameOrigin, getSessionAdmin, assertAllowed } from "./lib/auth.js";
import { ensureSchema } from "./db/migrations.js";

import * as config from "./api/config.js";
import * as status from "./api/status.js";
import * as spin from "./api/spin.js";
import * as claim from "./api/claim.js";
import * as login from "./api/admin/login.js";
import * as logout from "./api/admin/logout.js";
import * as me from "./api/admin/me.js";
import * as password from "./api/admin/password.js";
import * as prizes from "./api/admin/prizes.js";
import * as settings from "./api/admin/settings.js";
import * as stats from "./api/admin/stats.js";
import * as entriesList from "./api/admin/entries/list.js";
import * as entriesExport from "./api/admin/entries/export.js";
import * as entriesUpdate from "./api/admin/entries/update.js";
import * as entriesEmail from "./api/admin/entries/email.js";
import * as staff from "./api/admin/staff.js";
import * as staffItem from "./api/admin/staffItem.js";

/* ---- routes ------------------------------------------------------------ */
// [path pattern, module]. Methods come from the module's onRequestGet/Post/Put/Patch exports.
const ROUTES = [
  ["/api/config", config],
  ["/api/status", status],
  ["/api/spin", spin],
  ["/api/claim", claim],
  ["/api/admin/login", login],
  ["/api/admin/logout", logout],
  ["/api/admin/me", me],
  ["/api/admin/password", password],
  ["/api/admin/prizes", prizes],
  ["/api/admin/settings", settings],
  ["/api/admin/stats", stats],
  ["/api/admin/entries", entriesList],
  ["/api/admin/entries/export", entriesExport],
  ["/api/admin/entries/:id/email", entriesEmail],
  ["/api/admin/entries/:id", entriesUpdate],
  ["/api/admin/staff", staff],
  ["/api/admin/staff/:id", staffItem],
].map(([pattern, mod]) => ({
  mod,
  re: new RegExp(`^${pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)")}/?$`),
}));

const METHOD_EXPORT = { GET: "onRequestGet", POST: "onRequestPost", PUT: "onRequestPut", PATCH: "onRequestPatch", DELETE: "onRequestDelete" };
const ADMIN_PUBLIC = new Set(["/api/admin/login"]);

/* ---- security headers -------------------------------------------------- */
const CSP_BASE = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; media-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none'";
const COMMON_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
};

function withHeaders(response, path) {
  const res = new Response(response.body, response); // make headers mutable
  for (const [k, v] of Object.entries(COMMON_HEADERS)) res.headers.set(k, v);

  const isAdmin = path.startsWith("/admin") || path.startsWith("/api/admin");
  // The spin page may be embedded on the client's store site; the admin never.
  // (A handler may set its own stricter CSP, e.g. the email preview.)
  if (!res.headers.has("content-security-policy")) res.headers.set("content-security-policy", `${CSP_BASE}; frame-ancestors ${isAdmin ? "'none'" : "'self' https://bigbargainbinz.com https://www.bigbargainbinz.com"}`);
  if (isAdmin) {
    res.headers.set("x-frame-options", "DENY");
    res.headers.set("x-robots-tag", "noindex, nofollow");
  }
  if (path.startsWith("/assets/fonts/")) res.headers.set("cache-control", "public, max-age=31536000, immutable");
  else if (path.startsWith("/assets/img/") || path.startsWith("/assets/audio/")) res.headers.set("cache-control", "public, max-age=604800");
  return res;
}

/* ---- main handler ------------------------------------------------------ */
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // bigbargainwins.ca, www.* → https://bigbargainwins.com (same path)
    const redirect = canonicalRedirect(url, env);
    if (redirect) return redirect;

    const path = url.pathname;
    const res = path.startsWith("/api/")
      ? await handleApi(request, env, ctx, url)
      : await env.ASSETS.fetch(request);
    return withHeaders(res, path);
  },
};

async function handleApi(request, env, ctx, url) {
  try {
    await ensureSchema(env.DB);

    const path = url.pathname;
    let match = null;
    let route = null;
    for (const r of ROUTES) {
      match = r.re.exec(path);
      if (match) { route = r; break; }
    }
    if (!route) throw new HttpError(404, "not_found", "Not found.");

    const handler = route.mod[METHOD_EXPORT[request.method]];
    if (!handler) throw new HttpError(405, "method_not_allowed", "Method not allowed.");

    const context = { request, env, ctx, params: match.groups || {}, data: {} };

    if (path.startsWith("/api/admin/")) {
      assertSameOrigin(request);
      if (!ADMIN_PUBLIC.has(path.replace(/\/$/, ""))) {
        const admin = await getSessionAdmin(request, env.DB);
        if (!admin) throw new HttpError(401, "unauthorized", "Please log in again.");
        assertAllowed(admin, request.method, path); // cashiers: redeem codes only
        context.data.admin = admin;
      }
      const res = await handler(context);
      const out = new Response(res.body, res);
      out.headers.set("cache-control", "no-store");
      return out;
    }

    return await handler(context);
  } catch (err) {
    return errorResponse(err);
  }
}

function canonicalRedirect(url, env) {
  const canonical = (env.CANONICAL_HOST || "").trim();
  if (!canonical || url.hostname === canonical) return null;
  const hosts = (env.REDIRECT_HOSTS || "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (!hosts.includes(url.hostname.toLowerCase())) return null; // e.g. *.workers.dev and localhost stay as they are
  return Response.redirect(`https://${canonical}${url.pathname}${url.search}`, 301);
}

