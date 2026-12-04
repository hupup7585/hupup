-- New plan CR-12-9 (Complete spec p.13; approved Dec 3, 2026): what a delivery or pickup photo shows (setup, condition,
-- damage, other). Asked only while photoTypesOn (app_settings, default Off) is on. Existing photos stay empty (no type).
ALTER TABLE "delivery_photos" ADD COLUMN IF NOT EXISTS "photo_type" text;
