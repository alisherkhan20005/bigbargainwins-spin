// Deletes the LOCAL development database (your laptop only — never the live one).
// Tables and the default prizes are recreated automatically on the next request.
import { rm } from "node:fs/promises";

const dir = new URL("../.wrangler/state/v3/d1", import.meta.url);
await rm(dir, { recursive: true, force: true });
console.log("Local database removed. Run `npm run dev` — it is recreated with the default prizes on first visit.");
