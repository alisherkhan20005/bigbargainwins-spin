/**
 * GET /api/config — everything the public page needs to render.
 * Weights and daily limits stay private.
 */
import { handle, json } from "../lib/http.js";
import { getSetting, getCampaign } from "../lib/settings.js";
import { listPrizes, toApi } from "../lib/prizes.js";
import { storeTz } from "../lib/time.js";

export const onRequestGet = handle(async ({ env }) => {
  const [site, campaign, rows] = await Promise.all([
    getSetting(env.DB, "site", {}),
    getCampaign(env.DB),
    listPrizes(env.DB, { activeOnly: true }),
  ]);

  // Not cached: admin changes (prizes, texts, pausing the wheel) show instantly.
  return json({
    site: { ...site, timezone: storeTz(env) },
    campaign: { active: campaign.active, closedMessage: campaign.closedMessage, soundEnabled: campaign.soundEnabled, musicEnabled: campaign.musicEnabled },
    prizes: rows.map((r) => toApi(r)),
  });
});
