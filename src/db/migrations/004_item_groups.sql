-- Catalog-level mutually exclusive item groups and choice slots (ADR 0009).

CREATE TABLE item_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_item_id TEXT REFERENCES items(id) ON DELETE SET NULL,
  cover_image_kind TEXT,
  cover_image_value TEXT,
  cover_image_width INTEGER CHECK (cover_image_width IS NULL OR cover_image_width > 0),
  cover_image_height INTEGER CHECK (cover_image_height IS NULL OR cover_image_height > 0),
  cover_image_bg_color TEXT
    CHECK (cover_image_bg_color IS NULL OR (length(cover_image_bg_color) = 7 AND substr(cover_image_bg_color, 1, 1) = '#')),
  cover_image_content_left REAL
    CHECK (cover_image_content_left IS NULL OR (cover_image_content_left >= 0 AND cover_image_content_left < 1)),
  cover_image_content_top REAL
    CHECK (cover_image_content_top IS NULL OR (cover_image_content_top >= 0 AND cover_image_content_top < 1)),
  cover_image_content_right REAL
    CHECK (cover_image_content_right IS NULL OR (cover_image_content_right > 0 AND cover_image_content_right <= 1)),
  cover_image_content_bottom REAL
    CHECK (cover_image_content_bottom IS NULL OR (cover_image_content_bottom > 0 AND cover_image_content_bottom <= 1)),
  cover_image_analyzed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (length(trim(name)) BETWEEN 1 AND 120),
  CHECK ((cover_image_kind IS NULL) = (cover_image_value IS NULL)),
  CHECK (cover_image_kind IS NULL OR cover_image_kind IN ('upload', 'url')),
  CHECK (NOT (cover_item_id IS NOT NULL AND cover_image_kind IS NOT NULL))
);

ALTER TABLE items ADD COLUMN group_id TEXT REFERENCES item_groups(id) ON DELETE SET NULL;
CREATE INDEX idx_items_group_id ON items(group_id);
