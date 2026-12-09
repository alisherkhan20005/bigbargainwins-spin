/**
 * Self-applying database setup.
 *
 * The Worker brings its own schema: on the first request after a deploy it
 * checks which migrations the D1 database already has and applies the rest.
 * Nobody needs to run D1 commands by hand, so the developer only needs
 * access to the Worker (Cloudflare's per-Worker permissions).
 *
 * Each migration runs as one transaction that starts by recording its version,
 * so two cold-start requests racing each other can't apply it twice.
 *
 * To change the schema later: add a new { version, statements } entry at the
 * end. Never edit an entry that has already been deployed.
 */
import { DEFAULT_SITE, DEFAULT_CAMPAIGN, DEFAULT_PRIZES, SITE_TEXT_V3, SITE_TEXT_V4, DEFAULT_REWARDS, PRIZE_100_GIFT_CARD, PRIZE_SHOWCASE_ITEM } from "./defaults.js";

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const q = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

export const MIGRATIONS = [
  {
    version: 1,
    name: "schema",
    statements: [
      `CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (${NOW})
      )`,
      `CREATE TABLE IF NOT EXISTS prizes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        position INTEGER NOT NULL DEFAULT 0,
        wheel_title TEXT NOT NULL,
        wheel_sub TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        weight REAL NOT NULL DEFAULT 0 CHECK (weight >= 0),
        color TEXT NOT NULL DEFAULT 'pink',
        daily_cap INTEGER CHECK (daily_cap IS NULL OR daily_cap >= 0),
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (${NOW}),
        updated_at TEXT NOT NULL DEFAULT (${NOW})
      )`,
      `CREATE INDEX IF NOT EXISTS idx_prizes_position ON prizes (position)`,
      // UNIQUE (phone, day) is what enforces "one spin per phone per Toronto day", even under races.
      `CREATE TABLE IF NOT EXISTS spins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL DEFAULT (${NOW}),
        day TEXT NOT NULL,
        email TEXT NOT NULL,
        phone TEXT NOT NULL,
        prize_id INTEGER REFERENCES prizes (id) ON DELETE SET NULL,
        prize_name TEXT NOT NULL,
        code TEXT NOT NULL UNIQUE,
        ip_hash TEXT,
        user_agent TEXT,
        redeemed_at TEXT,
        UNIQUE (phone, day)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_spins_day ON spins (day)`,
      `CREATE INDEX IF NOT EXISTS idx_spins_day_prize ON spins (day, prize_id)`,
      `CREATE INDEX IF NOT EXISTS idx_spins_day_ip ON spins (day, ip_hash)`,
      `CREATE INDEX IF NOT EXISTS idx_spins_email ON spins (email)`,
      `CREATE INDEX IF NOT EXISTS idx_spins_created ON spins (created_at)`,
      `CREATE TABLE IF NOT EXISTS admins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        iterations INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (${NOW}),
        updated_at TEXT NOT NULL DEFAULT (${NOW})
      )`,
      `CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        admin_id INTEGER NOT NULL REFERENCES admins (id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at)`,
      `CREATE TABLE IF NOT EXISTS login_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ip_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_login_attempts ON login_attempts (ip_hash, created_at)`,
    ],
  },
  {
    version: 2,
    name: "default content",
    statements: [
      `INSERT OR IGNORE INTO settings (key, value) VALUES ('site', ${q(JSON.stringify(DEFAULT_SITE))})`,
      `INSERT OR IGNORE INTO settings (key, value) VALUES ('campaign', ${q(JSON.stringify(DEFAULT_CAMPAIGN))})`,
      // One statement, guarded, so prizes are only ever seeded into an empty table.
      `INSERT INTO prizes (position, wheel_title, wheel_sub, name, description, weight, color, daily_cap, active)
       SELECT * FROM (VALUES ${DEFAULT_PRIZES.map((p, i) =>
         `(${[i, p.wheelTitle, p.wheelSub, p.name, p.description, p.weight, p.color].map(q).join(", ")}, NULL, 1)`).join(",\n         ")})
       WHERE NOT EXISTS (SELECT 1 FROM prizes)`,
    ],
  },
  {
    version: 3,
    name: "spin first, claim after",
    statements: [
      // SQLite can't change NOT NULL on existing columns, so rebuild the spins
      // table. Existing spins are kept and marked as already claimed.
      `CREATE TABLE spins_v3 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL DEFAULT (${NOW}),
        day TEXT NOT NULL,
        visitor_hash TEXT,                       -- device that spun (hashed cookie)
        email TEXT,                              -- NULL until claimed
        phone TEXT,                              -- NULL until claimed
        claimed_at TEXT,
        prize_id INTEGER REFERENCES prizes (id) ON DELETE SET NULL,
        prize_name TEXT NOT NULL,
        code TEXT NOT NULL UNIQUE,
        ip_hash TEXT,
        user_agent TEXT,
        redeemed_at TEXT,
        UNIQUE (phone, day)                      -- one claimed prize per phone per day (NULLs don't collide)
      )`,
      `INSERT INTO spins_v3 (id, created_at, day, email, phone, claimed_at, prize_id, prize_name, code, ip_hash, user_agent, redeemed_at)
       SELECT id, created_at, day, email, phone, created_at, prize_id, prize_name, code, ip_hash, user_agent, redeemed_at FROM spins`,
      `DROP TABLE spins`,
      `ALTER TABLE spins_v3 RENAME TO spins`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_spins_visitor_day ON spins (visitor_hash, day)`, // one spin per device per day
      `CREATE INDEX IF NOT EXISTS idx_spins_day ON spins (day)`,
      `CREATE INDEX IF NOT EXISTS idx_spins_day_prize ON spins (day, prize_id)`,
      `CREATE INDEX IF NOT EXISTS idx_spins_day_ip ON spins (day, ip_hash)`,
      `CREATE INDEX IF NOT EXISTS idx_spins_email ON spins (email)`,
      `CREATE INDEX IF NOT EXISTS idx_spins_created ON spins (created_at)`,
      // New page texts for the claim step (json_patch only adds/updates these keys).
      `UPDATE settings SET value = json_patch(value, ${q(JSON.stringify(SITE_TEXT_V3))}) WHERE key = 'site'`,
    ],
  },
  {
    version: 4,
    name: "reward emails + code expiry",
    statements: [
      `ALTER TABLE spins ADD COLUMN expires_day TEXT`,      // last valid day (Toronto), NULL = never expires
      `ALTER TABLE spins ADD COLUMN email_status TEXT`,     // sent | failed | skipped | NULL (not attempted)
      `ALTER TABLE spins ADD COLUMN email_sent_at TEXT`,
      `ALTER TABLE spins ADD COLUMN email_error TEXT`,
      `INSERT OR IGNORE INTO settings (key, value) VALUES ('rewards', ${q(JSON.stringify(DEFAULT_REWARDS))})`,
      `UPDATE settings SET value = json_patch(value, ${q(JSON.stringify(SITE_TEXT_V4))}) WHERE key = 'site'`,
    ],
  },
  {
    version: 5,
    name: "final prize revision",
    statements: [
      // "Friday VIP Access" → "Super VIP" (only the wording; chance/colour kept as set in admin).
      `UPDATE prizes SET wheel_title = 'SUPER VIP', name = 'Super VIP Early Access — 9:40 AM',
              description = 'Shop early: VIP doors open for you at 9:40 AM.', updated_at = ${NOW}
       WHERE wheel_title = 'FRIDAY VIP' OR name LIKE 'Friday VIP%'`,
      // Make room for the new 1% (0.2 + 0.8) so all chances still add up to 100.
      `UPDATE prizes SET weight = 22, updated_at = ${NOW} WHERE wheel_title = '$3 OFF' AND weight = 23`,
      // $100 gift card goes right after the $50 one on the wheel.
      `UPDATE prizes SET position = position + 1
       WHERE position > (SELECT position FROM prizes WHERE wheel_title = '$50' AND wheel_sub = 'GIFT CARD' LIMIT 1)
         AND NOT EXISTS (SELECT 1 FROM prizes WHERE wheel_title = '$100')`,
      `INSERT INTO prizes (position, wheel_title, wheel_sub, name, description, weight, color, daily_cap, active)
       SELECT COALESCE((SELECT position + 1 FROM prizes WHERE wheel_title = '$50' AND wheel_sub = 'GIFT CARD' LIMIT 1),
                       (SELECT COALESCE(MAX(position), -1) + 1 FROM prizes)),
              ${[PRIZE_100_GIFT_CARD.wheelTitle, PRIZE_100_GIFT_CARD.wheelSub, PRIZE_100_GIFT_CARD.name, PRIZE_100_GIFT_CARD.description, PRIZE_100_GIFT_CARD.weight, PRIZE_100_GIFT_CARD.color].map(q).join(", ")}, NULL, 1
       WHERE NOT EXISTS (SELECT 1 FROM prizes WHERE wheel_title = '$100')`,
      // Free showcase item goes last on the wheel.
      `INSERT INTO prizes (position, wheel_title, wheel_sub, name, description, weight, color, daily_cap, active)
       SELECT (SELECT COALESCE(MAX(position), -1) + 1 FROM prizes),
              ${[PRIZE_SHOWCASE_ITEM.wheelTitle, PRIZE_SHOWCASE_ITEM.wheelSub, PRIZE_SHOWCASE_ITEM.name, PRIZE_SHOWCASE_ITEM.description, PRIZE_SHOWCASE_ITEM.weight, PRIZE_SHOWCASE_ITEM.color].map(q).join(", ")}, NULL, 1
       WHERE NOT EXISTS (SELECT 1 FROM prizes WHERE wheel_title = 'FREE ITEM' AND wheel_sub = 'FROM SHOWCASE')`,
    ],
  },
  {
    version: 6,
    name: "cashier role + redemption notes",
    statements: [
      // Cashiers live in the same accounts table; existing accounts stay admins.
      `ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT 'admin'`,   // admin | cashier
      `ALTER TABLE admins ADD COLUMN display_name TEXT`,
      `ALTER TABLE admins ADD COLUMN active INTEGER NOT NULL DEFAULT 1`,
      `ALTER TABLE admins ADD COLUMN last_login_at TEXT`,
      // Who redeemed a code, and what they gave the customer.
      `ALTER TABLE spins ADD COLUMN redeemed_by TEXT`,
      `ALTER TABLE spins ADD COLUMN redeemed_by_id INTEGER`,
      `ALTER TABLE spins ADD COLUMN redeemed_note TEXT`,
    ],
  },
];

const LATEST = MIGRATIONS[MIGRATIONS.length - 1].version;
let ready = null; // per-isolate cache: check the DB once, not on every request

/** Make sure the database is fully set up. Cheap after the first call. */
export function ensureSchema(db) {
  ready ??= migrate(db).catch((err) => {
    ready = null; // retry on the next request
    throw err;
  });
  return ready;
}

async function migrate(db) {
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS _schema (version INTEGER PRIMARY KEY, name TEXT, applied_at TEXT NOT NULL DEFAULT (${NOW}))`,
  ).run();
  const row = await db.prepare("SELECT COALESCE(MAX(version), 0) AS v FROM _schema").first();
  if (row.v >= LATEST) return;

  for (const m of MIGRATIONS.filter((m) => m.version > row.v)) {
    try {
      // The version row goes in FIRST with a plain INSERT: if another request
      // already applied this migration, it fails and the whole batch (one
      // transaction) rolls back, so a migration can never run twice.
      await db.batch([
        db.prepare("INSERT INTO _schema (version, name) VALUES (?, ?)").bind(m.version, m.name),
        ...m.statements.map((sql) => db.prepare(sql)),
      ]);
    } catch (err) {
      const done = await db.prepare("SELECT 1 AS ok FROM _schema WHERE version = ?").bind(m.version).first();
      if (!done) throw err; // a real failure — surface it
    }
  }
}
