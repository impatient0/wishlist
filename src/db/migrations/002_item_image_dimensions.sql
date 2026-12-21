-- Uploaded image pixel dimensions for aspect-ratio-driven public ad-grid layout (ADR 0003).

ALTER TABLE items ADD COLUMN image_width INTEGER CHECK (image_width IS NULL OR image_width > 0);
ALTER TABLE items ADD COLUMN image_height INTEGER CHECK (image_height IS NULL OR image_height > 0);
