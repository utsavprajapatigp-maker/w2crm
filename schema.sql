-- W2 CRM database (Cloudflare D1). Run once: paste into the D1 Console, or
--   npx wrangler d1 execute w2-crm --remote --file=schema.sql
CREATE TABLE IF NOT EXISTS docs (
  col        TEXT NOT NULL,          -- 'sids', 'activities' or 'meta'
  id         TEXT NOT NULL,          -- e.g. S0001-17864
  data       TEXT NOT NULL,          -- the record as JSON
  updated_at TEXT,
  updated_by TEXT,
  PRIMARY KEY (col, id)
);
