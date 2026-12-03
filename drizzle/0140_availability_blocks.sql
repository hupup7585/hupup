-- New plan Main, WF-18 + WF-25 (Website-First p6 §5): dated availability blocks. The Owner takes N units of an item out
-- of the bookable count for a date range, with a reason. Counted only while the availabilityBlocksOn switch is on.
-- Nothing is ever deleted: removing a block marks it ended (ended_at, ended_by, ended_reason). Additive only.
CREATE TABLE IF NOT EXISTS "availability_blocks" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL REFERENCES "products"("id"),
	"qty" integer NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"reason" text NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_by" integer,
	"ended_reason" text,
	CONSTRAINT "availability_blocks_qty_positive" CHECK ("qty" > 0),
	CONSTRAINT "availability_blocks_dates" CHECK ("end_date" >= "start_date"),
	CONSTRAINT "availability_blocks_reason" CHECK (length(btrim("reason")) > 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "availability_blocks_product_idx" ON "availability_blocks" ("product_id", "start_date", "end_date");
