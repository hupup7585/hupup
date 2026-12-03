-- New plan CR-4 (Complete Rental p6 §4.1, plan item 32; Abraham's rules, Dec 3, 2026, 1:39 PM ET): archive instead of
-- delete. An archived order is hidden from the order lists and keeps everything (items, services, payments, history).
-- Used only while the Owner's switch orderArchiveOn (app_settings, default Off) is on; Unarchive brings it back.
-- Additive only: two new empty columns. No order, line or history row is changed. The ON DELETE rules are not changed
-- here (CASCADE to RESTRICT is a later two-step: docs/cr4-restrict-plan.md).
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "archived_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "archived_by" text;
