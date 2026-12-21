-- Uploaded image framing and uniform background metadata for broadsheet packing (ADR 0003).

ALTER TABLE items ADD COLUMN image_bg_color TEXT
  CHECK (image_bg_color IS NULL OR (length(image_bg_color) = 7 AND substr(image_bg_color, 1, 1) = '#'));
ALTER TABLE items ADD COLUMN image_content_left REAL
  CHECK (image_content_left IS NULL OR (image_content_left >= 0 AND image_content_left < 1));
ALTER TABLE items ADD COLUMN image_content_top REAL
  CHECK (image_content_top IS NULL OR (image_content_top >= 0 AND image_content_top < 1));
ALTER TABLE items ADD COLUMN image_content_right REAL
  CHECK (image_content_right IS NULL OR (image_content_right > 0 AND image_content_right <= 1));
ALTER TABLE items ADD COLUMN image_content_bottom REAL
  CHECK (image_content_bottom IS NULL OR (image_content_bottom > 0 AND image_content_bottom <= 1));
ALTER TABLE items ADD COLUMN image_analyzed_at TEXT;
