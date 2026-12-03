-- Books Spec (Dec 3, 2026) P4-1, P4-19: more about each piece of equipment: asset tag, category, serial number,
-- condition, where it is kept, in-service date and salvage value. Add only; every column may be empty.
ALTER TABLE "book_equipment" ADD COLUMN IF NOT EXISTS "asset_tag" text;--> statement-breakpoint
ALTER TABLE "book_equipment" ADD COLUMN IF NOT EXISTS "category" text;--> statement-breakpoint
ALTER TABLE "book_equipment" ADD COLUMN IF NOT EXISTS "serial" text;--> statement-breakpoint
ALTER TABLE "book_equipment" ADD COLUMN IF NOT EXISTS "condition" text;--> statement-breakpoint
ALTER TABLE "book_equipment" ADD COLUMN IF NOT EXISTS "location" text;--> statement-breakpoint
ALTER TABLE "book_equipment" ADD COLUMN IF NOT EXISTS "in_service_date" date;--> statement-breakpoint
ALTER TABLE "book_equipment" ADD COLUMN IF NOT EXISTS "salvage_cents" integer;
