-- New plan WF-26 (Website-First p6 §5, Complete Rental p8 §5.4, plan item 36; Dec 3, 2026): each equipment detail
-- (products.details, migration 0160) is internal unless the Owner marks it public. This is the list of the item's
-- detail names marked public. Empty (the default, every item today) = every detail is internal, never on the website.
-- Read only while the Owner's switch equipmentDetailsPublicOn (app_settings, default Off) is on.
-- Additive only: one new column that starts empty; no item is changed.
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "details_public" jsonb NOT NULL DEFAULT '[]'::jsonb;
