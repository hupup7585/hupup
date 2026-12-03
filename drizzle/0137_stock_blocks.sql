-- New plan (Website-First p.6, inventory: "date-range blocks for maintenance, repair or private use", Dec 3, 2026).
-- The Owner blocks a number of an item's units for a range of days. Counted as booked only while the Owner's switch
-- "Blocked dates take units out of stock" (app_settings stockBlocksOn) is on; default Off, nothing changes. A block is
-- ended (ended_at), never deleted, so its history stays.
CREATE TABLE IF NOT EXISTS "stock_blocks" (
  "id" serial PRIMARY KEY,
  "product_id" integer NOT NULL REFERENCES "products"("id"),
  "qty" integer NOT NULL,
  "from_date" date NOT NULL,
  "to_date" date NOT NULL,
  "reason" text NOT NULL,
  "created_by" integer,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "ended_at" timestamp with time zone,
  "ended_by" integer,
  CONSTRAINT "stock_blocks_qty_positive" CHECK ("qty" > 0),
  CONSTRAINT "stock_blocks_dates" CHECK ("to_date" >= "from_date")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stock_blocks_product_dates_idx" ON "stock_blocks" ("product_id", "from_date", "to_date");
