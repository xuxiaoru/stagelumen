/**
 * RiGeBa Lighting AI — self-healing schema
 *
 * Runs a cheap existence check on each request. If the tables are missing
 * (e.g. right after binding D1), they are created automatically.
 * This removes the "remember to run wrangler d1 migrations" step entirely.
 */

import { run, all, one } from './db.js';

const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS customers (
     id TEXT PRIMARY KEY,
     email TEXT UNIQUE NOT NULL,
     name TEXT, company TEXT, country TEXT, phone TEXT,
     source TEXT, tags TEXT,
     created_at TEXT, updated_at TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS leads (
     id TEXT PRIMARY KEY,
     customer_id TEXT,
     name TEXT, email TEXT, company TEXT, country TEXT, phone TEXT,
     sku TEXT, product_name TEXT, category TEXT, application TEXT,
     qty TEXT, budget TEXT, lead_time TEXT, trade_terms TEXT,
     raw_text TEXT, lang TEXT,
     attachments TEXT,          -- JSON [{key,name,size,type}] stored in R2
     consent_at TEXT,           -- GDPR: when the visitor ticked the consent box
     consent_ver TEXT,          -- which privacy-policy revision they agreed to
     intent TEXT, urgency TEXT, score INTEGER DEFAULT 0, stage TEXT,
     ai_summary TEXT, ai_reply TEXT,
     status TEXT DEFAULT 'new', lost_reason TEXT,
     page_url TEXT, referrer TEXT, utm TEXT, ip TEXT, ua TEXT,
     notified INTEGER DEFAULT 0,
     autoreply_sent INTEGER DEFAULT 0,
     created_at TEXT, updated_at TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS lead_notes (
     id TEXT PRIMARY KEY, lead_id TEXT, author TEXT, note TEXT, created_at TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS agent_runs (
     id TEXT PRIMARY KEY, agent TEXT, model TEXT, lead_id TEXT,
     ms INTEGER, ok INTEGER DEFAULT 1, error TEXT, created_at TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
     k TEXT PRIMARY KEY, n INTEGER DEFAULT 0, window_start TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS idx_leads_created ON leads(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_leads_stage   ON leads(stage)`,
  `CREATE INDEX IF NOT EXISTS idx_leads_email   ON leads(email)`,
  `CREATE INDEX IF NOT EXISTS idx_leads_status  ON leads(status)`,
  `CREATE INDEX IF NOT EXISTS idx_notes_lead    ON lead_notes(lead_id)`,

  // ---- analytics: first-party, cookieless traffic + event tracking --------
  `CREATE TABLE IF NOT EXISTS analytics (
     id TEXT PRIMARY KEY,
     ts TEXT,
     type TEXT,            -- 'pageview' | 'event'
     name TEXT,            -- event name: product_view, rfq_click, cta_click, search…
     path TEXT,            -- page path
     model TEXT,           -- product model if relevant
     visitor TEXT,         -- first-party visitor id (no PII)
     ref TEXT,             -- referrer
     country TEXT,         -- edge country
     meta TEXT             -- JSON extras (utm, element, …)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_an_ts     ON analytics(ts)`,
  `CREATE INDEX IF NOT EXISTS idx_an_type   ON analytics(type)`,
  `CREATE INDEX IF NOT EXISTS idx_an_path   ON analytics(path)`,
  `CREATE INDEX IF NOT EXISTS idx_an_model  ON analytics(model)`,
  `CREATE INDEX IF NOT EXISTS idx_an_vis    ON analytics(visitor)`,

  // Short-lived cache for the admin analytics dashboard aggregates. Each
  // dashboard load scans the analytics table several times; without this a
  // few refreshes could consume the whole D1 free-tier daily row-read quota.
  `CREATE TABLE IF NOT EXISTS analytics_cache (
     k TEXT PRIMARY KEY,
     v TEXT,
     updated_at TEXT
   )`,

  // ---- AI chat transcripts ---------------------------------------------
  // Every visitor conversation is stored, for two reasons: a human can pick
  // up a thread the assistant could not close, and unanswered questions are
  // the best possible source of new KB entries. Retention is enforced by the
  // purge button in /admin/ai-chat.html (policy: 180 days).
  `CREATE TABLE IF NOT EXISTS chat_sessions (
     id TEXT PRIMARY KEY,
     visitor TEXT,
     lang TEXT,
     email TEXT,
     intent TEXT, urgency TEXT, score INTEGER DEFAULT 0, stage TEXT,
     lead_id TEXT,
     status TEXT DEFAULT 'open',      -- open | claimed | closed | archived
     note TEXT, handled_by TEXT,
     msg_count INTEGER DEFAULT 0,
     model_hit TEXT,                  -- SKU the buyer is asking about
     product_name TEXT,               -- human-readable product title
     product_image TEXT,              -- product thumbnail path
     page_url TEXT, referrer TEXT, country TEXT, ip TEXT, ua TEXT,
     created_at TEXT, updated_at
   )`,
  `CREATE TABLE IF NOT EXISTS chat_messages (
     id TEXT PRIMARY KEY,
     session_id TEXT,
     role TEXT,                       -- 'visitor' | 'assistant' | 'human'
     content TEXT,
     model TEXT,
     degraded INTEGER DEFAULT 0,
    sources TEXT,                    -- JSON array, may be empty
    attachments TEXT,                -- JSON [{key,name,size,type}] stored in R2
    products TEXT,                   -- JSON [{model,name,image,category}] attached to this turn
    created_at TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS idx_chat_updated ON chat_sessions(updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_chat_status  ON chat_sessions(status)`,
  `CREATE INDEX IF NOT EXISTS idx_chat_stage   ON chat_sessions(stage)`,
  `CREATE INDEX IF NOT EXISTS idx_chat_msg_sid ON chat_messages(session_id)`,
  `CREATE INDEX IF NOT EXISTS idx_chat_msg_ts  ON chat_messages(created_at)`,

  // ---- live agent presence (human-first live chat) ---------------------
  // Single row drives the "Live / Offline" badge on every page. The agent
  // console sends a heartbeat every 30s; a heartbeat older than 10 minutes is
  // treated as offline even if the tab was closed without a clean logout.
  `CREATE TABLE IF NOT EXISTS chat_presence (
     id TEXT PRIMARY KEY,
     online INTEGER DEFAULT 0,
     handled_by TEXT,
     manual_offline INTEGER DEFAULT 0,
     updated_at TEXT
   )`,
];

/**
 * Every table the DDL above is expected to create, derived from STATEMENTS so
 * that adding a table in a future deploy keeps the readiness check in sync
 * automatically. Used to detect a partially-created schema.
 */
const REQUIRED_TABLES = STATEMENTS
  .map((s) => {
    const m = s.match(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+"?([A-Za-z_]\w*)"?/i);
    return m ? m[1] : null;
  })
  .filter(Boolean);

let ready = false;
let readyAt = 0;
let colsChecked = false;

/**
 * Additive column migration.
 *
 * CREATE TABLE IF NOT EXISTS cannot add a column to a table that already
 * exists, so every deploy that introduces a field must ship an explicit
 * ALTER here or the INSERT silently starts failing in production.
 * SQLite ALTER is O(1) and idempotent-safe because we check against PRAGMA.
 */
const COLUMN_MIGRATIONS = [
  { table: 'leads', column: 'autoreply_sent', ddl: 'ALTER TABLE leads ADD COLUMN autoreply_sent INTEGER DEFAULT 0' },
  { table: 'leads', column: 'product_category', ddl: 'ALTER TABLE leads ADD COLUMN product_category TEXT' },
  { table: 'leads', column: 'product_image', ddl: 'ALTER TABLE leads ADD COLUMN product_image TEXT' },
  // Quote basket: JSON array of {model, name, qty, image, category, price}.
  // Added well after launch, so existing rows keep NULL and every reader must
  // fall back to the single sku/product_name columns.
  { table: 'leads', column: 'items', ddl: 'ALTER TABLE leads ADD COLUMN items TEXT' },
  // GDPR: proof of consent. A checkbox that is not recorded is not consent —
  // when a regulator (or a buyer) asks "show me they agreed", these two
  // columns are the answer. consent_ver pins the policy revision they saw.
  { table: 'leads', column: 'consent_at', ddl: 'ALTER TABLE leads ADD COLUMN consent_at TEXT' },
  { table: 'leads', column: 'consent_ver', ddl: 'ALTER TABLE leads ADD COLUMN consent_ver TEXT' },
  // RFQ file attachments, stored in R2; the row only keeps the descriptors.
  { table: 'leads', column: 'attachments', ddl: 'ALTER TABLE leads ADD COLUMN attachments TEXT' },
  // Live chat screenshots / drawings (same R2 bucket, descriptors only).
  { table: 'chat_messages', column: 'attachments', ddl: 'ALTER TABLE chat_messages ADD COLUMN attachments TEXT' },
  // Message recall (agent unsend). 1 = recalled by the agent; content/attachments
  // are scrubbed on recall so AI hand-off and email digests never leak them.
  { table: 'chat_messages', column: 'recalled', ddl: 'ALTER TABLE chat_messages ADD COLUMN recalled INTEGER DEFAULT 0' },
  // Product context so the agent sees which model the buyer is asking about.
  { table: 'chat_sessions', column: 'product_name', ddl: 'ALTER TABLE chat_sessions ADD COLUMN product_name TEXT' },
  { table: 'chat_sessions', column: 'product_image', ddl: 'ALTER TABLE chat_sessions ADD COLUMN product_image TEXT' },
  // Multi-model consultation: each message carries the exact models the buyer
  // had selected when they sent it, so the transcript stays accurate even if
  // they change products later in the same conversation.
  { table: 'chat_messages', column: 'products', ddl: 'ALTER TABLE chat_messages ADD COLUMN products TEXT' },
  // Denormalised queue preview: the visitor's opening message, written once
  // so the agent console can list sessions without scanning chat_messages.
  { table: 'chat_sessions', column: 'preview', ddl: 'ALTER TABLE chat_sessions ADD COLUMN preview TEXT' },
  // Last self-notification email sent for this chat session, as "<ms>:<token>".
  // Drives first-message alert + per-session cooldown without emailing on
  // every single message.
  { table: 'chat_sessions', column: 'alert_sent_at', ddl: 'ALTER TABLE chat_sessions ADD COLUMN alert_sent_at TEXT' },
];

async function ensureColumns(env) {
  if (colsChecked) return true;
  try {
    const tables = ['leads', 'chat_messages', 'chat_sessions'];
    const existing = {};
    for (const t of tables) {
      const cols = await all(env, 'PRAGMA table_info(' + t + ')');
      // all() returns [] on error too; a real table always has >=1 column.
      // Bail out without caching so the migration retries once D1 is healthy.
      if (!cols || !cols.length) return false;
      existing[t] = cols.map((c) => c.name);
    }
    for (const m of COLUMN_MIGRATIONS) {
      if (existing[m.table] && existing[m.table].indexOf(m.column) === -1) {
        const okCol = await run(env, m.ddl);
        if (!okCol) return false; // D1 error (e.g. quota): do not cache, retry later
        console.log('[schema] added column ' + m.table + '.' + m.column);
      }
    }
    colsChecked = true;
    return true;
  } catch (e) {
    console.error('[schema.columns] ' + (e && e.message ? e.message : String(e)));
    return false;
  }
}

export async function ensureSchema(env) {
  // Re-verify every 10 minutes even on a warm isolate: if D1 was erroring
  // (quota/outage) when this isolate first booted, caching `ready` forever
  // would skip pending column migrations until the isolate happens to recycle.
  if (ready && Date.now() - readyAt < 10 * 60000) return true;
  if (!env || !env.DB) return false;
  try {
    // Never short-circuit on a single table: an earlier version returned early
    // as soon as `leads` existed, which silently skipped every table added in a
    // later deploy (rate_limits, analytics). Ask which of our tables are
    // actually missing, and only run the DDL when something is absent.
    const existing = await all(env, "SELECT name FROM sqlite_master WHERE type='table'");
    // all() swallows errors and returns [] — distinguish a genuinely empty DB
    // from a failing one (D1 quota/outage) so we do not cache ready=true and
    // skip migrations for the rest of this isolate's life.
    if (!existing.length) {
      const probe = await one(env, 'SELECT 1 AS x');
      if (!probe) return false;
    }
    const have = {};
    for (const r of (existing || [])) have[r.name] = true;
    const missing = REQUIRED_TABLES.filter((t) => !have[t]);
    if (missing.length) {
      for (const sql of STATEMENTS) {
        const okDdl = await run(env, sql);
        if (!okDdl) return false; // D1 error (e.g. quota): do not cache, retry later
      }
      console.log('[schema] created missing tables: ' + missing.join(', '));
    }
    const colsOk = await ensureColumns(env);
    if (!colsOk) return false;
    ready = true;
    readyAt = Date.now();
    return true;
  } catch (e) {
    console.error('[schema] ' + (e && e.message ? e.message : String(e)));
    return false;
  }
}

/** Exposed so /api/health can report schema state. */
export function schemaReady() {
  return ready;
}
