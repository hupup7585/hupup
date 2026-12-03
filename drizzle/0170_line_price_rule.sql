-- New plan WF-27 (Website-First p7 §6, plan item 16, Dec 3, 2026): each order line keeps which price rule and which
-- version of it priced the line (for example {"id":"laserAddon","name":"Laser add-on","version":3}). Written only while
-- the Owner's switch priceRuleVersionsOn (app_settings, default Off) is on. Starts empty; no data changed.
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "price_rule" jsonb;
