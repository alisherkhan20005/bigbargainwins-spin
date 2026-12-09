/**
 * GET /api/admin/settings — page texts, campaign settings and the form schema
 * PUT /api/admin/settings  { site?, campaign?, rewards? } — save any of them
 */
import { handle, json, readJson, HttpError } from "../../lib/http.js";
import {
  SITE_FIELDS, getSetting, getCampaign, getRewards, putSettingStmt, validateSite, validateCampaign, validateRewards,
} from "../../lib/settings.js";

async function load(env) {
  const db = env.DB;
  const [site, campaign, rewards] = await Promise.all([getSetting(db, "site", {}), getCampaign(db), getRewards(db)]);
  const key = env.RESEND_API_KEY || "";
  return {
    site, campaign, rewards, schema: SITE_FIELDS,
    emailService: key === "mock" ? "test mode" : key ? "connected" : "not set up",
  };
}

export const onRequestGet = handle(async ({ env }) => json(await load(env)));

export const onRequestPut = handle(async ({ request, env }) => {
  const db = env.DB;
  const body = await readJson(request, 50_000);
  const stmts = [];
  if (body.site !== undefined) stmts.push(putSettingStmt(db, "site", validateSite(body.site)));
  if (body.campaign !== undefined) stmts.push(putSettingStmt(db, "campaign", validateCampaign(body.campaign)));
  if (body.rewards !== undefined) stmts.push(putSettingStmt(db, "rewards", validateRewards(body.rewards)));
  if (!stmts.length) throw new HttpError(400, "nothing_to_save", "Nothing to save.");
  await db.batch(stmts);
  return json(await load(env));
});
