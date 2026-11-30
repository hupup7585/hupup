-- Abraham, Nov 26, 2026, 9:56 / 9:57 PM and Nov 29, 2026, 5:32 PM: tax exempt orders (a school or organization with a
-- New York exempt certificate). Additive only (new columns with defaults); nothing is dropped or renamed.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "tax_exempt" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "exempt_number" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "exempt_file_id" integer;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "exempt_form_sent_at" timestamp with time zone;
