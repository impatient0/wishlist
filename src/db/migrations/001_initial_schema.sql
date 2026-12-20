-- Initial domain, auth, and reservation schema (ADRs 0003 & 0004).

CREATE TABLE items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  link TEXT,
  price_minor INTEGER,
  price_currency TEXT,
  image_kind TEXT,
  image_value TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (length(trim(name)) BETWEEN 1 AND 200),
  CHECK ((price_minor IS NULL) = (price_currency IS NULL)),
  CHECK (price_minor IS NULL OR price_minor >= 0),
  CHECK (price_currency IS NULL OR length(price_currency) = 3),
  CHECK ((image_kind IS NULL) = (image_value IS NULL)),
  CHECK (image_kind IS NULL OR image_kind IN ('upload', 'url'))
);

CREATE TABLE item_tags (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (item_id, tag)
);
CREATE INDEX idx_item_tags_tag ON item_tags(tag);

CREATE TABLE views (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  selection_mode TEXT NOT NULL CHECK (selection_mode IN ('dynamic', 'manual')),
  filter_currency TEXT,
  min_price_minor INTEGER,
  max_price_minor INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (length(trim(name)) BETWEEN 1 AND 120),
  CHECK (min_price_minor IS NULL OR min_price_minor >= 0),
  CHECK (max_price_minor IS NULL OR max_price_minor >= 0),
  CHECK (
    min_price_minor IS NULL
    OR max_price_minor IS NULL
    OR min_price_minor <= max_price_minor
  ),
  CHECK (
    (min_price_minor IS NULL AND max_price_minor IS NULL)
    OR filter_currency IS NOT NULL
  ),
  CHECK (
    selection_mode = 'dynamic'
    OR (filter_currency IS NULL AND min_price_minor IS NULL AND max_price_minor IS NULL)
  )
);

CREATE TABLE view_filter_tags (
  view_id TEXT NOT NULL REFERENCES views(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (view_id, tag)
);

CREATE TABLE view_item_overrides (
  view_id TEXT NOT NULL REFERENCES views(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('include', 'exclude')),
  PRIMARY KEY (view_id, item_id)
);
CREATE INDEX idx_view_item_overrides_item ON view_item_overrides(item_id);

CREATE TABLE fx_rates (
  currency TEXT PRIMARY KEY,
  rate_from_usd REAL NOT NULL CHECK (rate_from_usd > 0),
  updated_at TEXT NOT NULL
);

CREATE TABLE fx_metadata (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  provider TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  base_currency TEXT NOT NULL DEFAULT 'USD'
);

CREATE TABLE owner_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_owner_sessions_expires_at ON owner_sessions(expires_at);

CREATE TABLE visitor_sessions (
  id TEXT PRIMARY KEY,
  recovery_token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE visitor_cookie_tokens (
  token_hash TEXT PRIMARY KEY,
  visitor_session_id TEXT NOT NULL REFERENCES visitor_sessions(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_visitor_cookie_tokens_session ON visitor_cookie_tokens(visitor_session_id);

CREATE TABLE reservations (
  item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  visitor_session_id TEXT NOT NULL REFERENCES visitor_sessions(id) ON DELETE CASCADE,
  reserved_at TEXT NOT NULL
);
CREATE INDEX idx_reservations_visitor_session ON reservations(visitor_session_id);
