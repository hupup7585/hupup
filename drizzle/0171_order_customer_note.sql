-- New plan CR-A-315 (Complete spec p.34, Website-First p.5; approved Dec 3, 2026): a note for the customer, kept apart
-- from the staff-only order notes. Shown to the customer only while the Owner's switch customerNoteOn (app_settings,
-- default Off) is on. Starts empty; no data changed.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "customer_note" text;
