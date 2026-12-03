-- Payments: the parked items built around Abraham's open questions (Dec 3, 2026). Each column is used only while its
-- Admin switch is on (app_settings; every one Off by default). Only adds columns; starts empty; no data changed.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "deposit_override_cents" integer;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "payment_policy_id" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "cash_hidden" boolean DEFAULT false NOT NULL;
