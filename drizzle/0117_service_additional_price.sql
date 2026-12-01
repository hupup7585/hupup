-- Setup pricing (Abraham, Dec 1, 2026, 3:49 PM ET): "$90 for first and $35 for additional." Each service in the Services
-- list gets an optional "Additional item price" (blank = no extra charge). Additive only. Setup's is filled with $35.00
-- only while it is still empty (the Owner's own value is never changed).
ALTER TABLE "service_catalog" ADD COLUMN IF NOT EXISTS "additional_price_cents" integer;
--> statement-breakpoint
UPDATE "service_catalog" SET "additional_price_cents" = 3500, "updated_at" = now() WHERE lower(trim("name")) = 'setup' AND "additional_price_cents" IS NULL;
