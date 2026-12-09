# BigBargain Wins: Daily Spin & Win

A spin-to-win landing page with a 13-prize wheel (sparkling lights, spin sound), **spin first, claim after** (like Temu), plus an admin panel for the store owner and cashiers. It runs as a **Cloudflare Worker + D1 database**.

Built by [Ali Sher Khan](https://github.com/alisherkhan20005) for BigBargain Binz, a Canadian discount store, and used by its customers at bigbargainwins.com. Shared with the client's permission. Account IDs and secrets are not in this repository.

| | Local | Live |
|---|---|---|
| Spin page | http://localhost:8788 | https://bigbargainwins.com |
| Admin panel | http://localhost:8788/admin/ | https://bigbargainwins.com/admin/ |

`bigbargainwins.ca`, `www.bigbargainwins.ca` and `www.bigbargainwins.com` all redirect (301) to **https://bigbargainwins.com**.

---

## 1. Run it on your laptop

You need **Node.js 20+** (https://nodejs.org → LTS).

```bash
npm install
copy .dev.vars.example .dev.vars     # Mac/Linux: cp .dev.vars.example .dev.vars
npm run dev                          # → http://localhost:8788
```

There's no database setup step. The Worker creates its tables and the 13 default prizes by itself on the first visit.

**Local admin login:** `admin` / `change-me-please-123` (from `.dev.vars`). The first login creates the account. After that, change the password in **Settings**.

| Command | What it does |
|---|---|
| `npm run dev` | Start the local site |
| `npm test` | API test, 79 checks. Run it in a second terminal while `npm run dev` is running |
| `npm run db:reset:local` | Wipe the local database. It's recreated with default prizes on the next visit (stop the server first) |
| `npx wrangler d1 execute DB --local --command "DELETE FROM spins"` | Delete local test spins only |

---

## 2. Live site (already set up)

The Worker `bigbargainwins-spin` and its D1 database live in the client's Cloudflare account. In this public copy, `wrangler.toml` has placeholders: put your own `account_id` and `database_id` there before deploying.

**To publish any change:** edit the files, then run
```bash
npx wrangler login      # only if you're logged out
npm run deploy
```
Database upgrades (new tables/columns/texts) are applied **automatically** by the Worker on the first request after a deploy. Existing data is kept.

**One-time setup that's already done (for reference):**
- Secrets: `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `IP_HASH_SALT` (`npx wrangler secret put NAME`)
- Routes (added through the Cloudflare API, because the per-Worker role can't add them from the dashboard): `bigbargainwins.com/*`, `www.bigbargainwins.com/*`, `bigbargainwins.ca/*`, `www.bigbargainwins.ca/*` → `bigbargainwins-spin`
- DNS on both domains: `AAAA @ 100::` and `AAAA www 100::`, **Proxied**

Useful: `npm run logs` streams live errors from the Worker.

---


## Reward emails (Resend)

After a customer claims, the Worker emails them their prize + code + "valid until" date, and sends the store a copy of the claim. Settings (sender, store phone, copy-to address, code validity in days, redeem note) are in **Admin → Settings → Reward emails & expiry**. Each entry in **Admin → Entries & codes** shows the email status, with **Resend** and **Preview** links.

Locally, `.dev.vars` has `RESEND_API_KEY=mock`: nothing is sent, and emails are only logged in the terminal.

**One-time live setup**
1. Create a free account at https://resend.com.
2. In Resend, go to **Domains → Add domain** and add `bigbargainwins.com`.
3. In Cloudflare, go to **bigbargainwins.com → DNS → Records** and add exactly the records Resend shows (MX + TXT for `send`, TXT for `resend._domainkey`, and optionally `_dmarc`). They're all **DNS only**, not proxied.
4. In Resend, click **Verify**, and wait until the domain shows **Verified**.
5. In Resend, go to **API Keys → Create** (Sending access, domain `bigbargainwins.com`) and copy the `re_…` key.
6. `npx wrangler secret put RESEND_API_KEY` and paste the key.
7. `npm run deploy`

Codes expire after `codeValidDays` (default 3) counted from the claim day. Expired codes show **Expired** in the admin and can't be marked redeemed. Set the value to 0 for codes that never expire.

## 3. How it works

```
src/                         ← backend (Cloudflare Worker)
├── worker.js                entry: domain redirects → API router → static files + security headers
├── db/
│   ├── migrations.js        self-applying schema + upgrades (v3: spin first, claim after)
│   └── defaults.js          default texts + 13 prizes (first run only)
├── lib/                     http · auth · crypto · validate · time · settings · prizes · entries
│                            mailer (Resend) · rewardEmail (templates + sending) · visitor
└── api/
    ├── config.js            GET  public texts + prizes (no chances exposed)
    ├── status.js            GET  this device's spin today (code only once claimed)
    ├── spin.js              POST draws the prize on the server (no contact details)
    ├── claim.js             POST attach email + phone, reveal the code, send reward emails
    └── admin/               login · logout · me · password · stats · prizes · settings · entries/*

public/                      ← spin page + admin panel (static files)
├── index.html
├── admin/                   index.html · admin.css · js/ (main, api, ui, views/*)
└── assets/                  css/ · js/ (app, api, wheel, sound, confetti, time) · audio/ · img/ · fonts/

scripts/                     smoke test, local DB reset
wrangler.toml                Worker config: assets, D1 binding, routes, redirects
```

### Rules the server enforces
- **The prize is drawn on the server** with crypto-grade randomness. The browser only animates to the result.
- **Spin first, claim after:** visitors spin without details, then enter email + phone to claim. The reward code is only revealed after claiming.
- **One spin per device per Toronto day:** HttpOnly cookie + `UNIQUE (visitor_hash, day)`. Tested: 12 parallel spins from one device gave exactly 1 spin.
- **One claimed prize per phone per Toronto day:** `UNIQUE (phone, day)`. Tested: 12 devices claiming the same phone at once gave exactly 1 success.
- Unclaimed spins appear in **Admin → Entries** under "Not claimed" and can't be redeemed.
- **Daily limits per prize** are checked inside the same INSERT, so they're race-safe.
- **Anti-abuse:** max spins per internet connection per day (Settings, default 25). IPs are stored only as salted hashes.
- **Codes** look like `BBB-7KQ2MX`, with no 0/O/1/I. A code is only shown back when **both** email and phone match.
- **Admin security:** PBKDF2 passwords, HttpOnly + Secure + SameSite=Strict cookie (12 h), only the token's hash is stored, lockout after 8 failed logins / 15 min, same-origin check on every change, strict CSP, admin can't be framed, `noindex`.
- **CSV export** is protected against spreadsheet formula injection.
