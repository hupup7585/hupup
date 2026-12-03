-- New plan WF-6-1 (Website-First p.7, "versioned item prices", Dec 3, 2026). Every catalog price change is kept here
-- with who, when and the day it applies from (history only; nothing reads it for pricing). With the Owner's switch
-- "Scheduled price changes" (app_settings priceHistoryOn, default Off) the Owner can also set a price that starts on a
-- later day; the daily job applies it on that day. Booked orders keep the prices they were booked at. No data changed.
CREATE TABLE IF NOT EXISTS "product_prices" (
  "id" serial PRIMARY KEY,
  "product_id" integer NOT NULL REFERENCES "products"("id"),
  "price_cents" integer NOT NULL,
  "effective_from" date NOT NULL,
  "reason" text,
  "created_by" integer,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "applied_at" timestamp with time zone,
  "cancelled_at" timestamp with time zone,
  "cancelled_by" integer,
  CONSTRAINT "product_prices_not_negative" CHECK ("price_cents" >= 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "product_prices_product_idx" ON "product_prices" ("product_id", "effective_from");
