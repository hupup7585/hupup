-- New plan WF-5-13..16 and WF-12-2 (Website-First p.7 and p.9, Dec 3, 2026): each item's equipment details (capacity,
-- blower, footprint, power and the like), with the field names the Owner keeps per category (itemDetailFields). Staff
-- only; used while the Owner's switch itemDetailsOn (app_settings, default Off) is on. Starts empty; no data changed.
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "details" jsonb NOT NULL DEFAULT '{}'::jsonb;
