-- Setup pricing (Abraham, Dec 1, 2026, 3:49 PM and 3:53 PM ET): "$90 for first and $35 for additional"; outside Kiryas
-- Joel the first item is $15 more. Each service in the Services list gets an optional "Additional item price" and an
-- optional "Outside KJ extra for first item" (blank = none). Additive only. Setup's are filled with $35.00 and $15.00
-- only while they are still empty (the Owner's own values are never changed).
ALTER TABLE "service_catalog" ADD COLUMN IF NOT EXISTS "additional_price_cents" integer;
--> statement-breakpoint
ALTER TABLE "service_catalog" ADD COLUMN IF NOT EXISTS "outside_kj_extra_cents" integer;
--> statement-breakpoint
UPDATE "service_catalog" SET "additional_price_cents" = 3500, "updated_at" = now() WHERE lower(trim("name")) = 'setup' AND "additional_price_cents" IS NULL;
--> statement-breakpoint
UPDATE "service_catalog" SET "outside_kj_extra_cents" = 1500, "updated_at" = now() WHERE lower(trim("name")) = 'setup' AND "outside_kj_extra_cents" IS NULL;
