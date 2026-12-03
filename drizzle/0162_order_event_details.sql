-- New plan WF-4.4-3 (Website-First p.6, Dec 3, 2026): an order's event details (venue name, on-site contact and phone,
-- event type, surface, power, guest count). Staff only; used while the Owner's switch eventDetailsOn (app_settings,
-- default Off) is on. Starts empty; no data changed.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "event_details" jsonb NOT NULL DEFAULT '{}'::jsonb;
