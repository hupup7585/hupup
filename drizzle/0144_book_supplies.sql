-- Books Spec (Dec 3, 2026) P4-16 to P4-18: consumable supplies, kept apart from rental equipment, and every stock
-- movement (received, used, reserved, released, damaged, counted). Moves are never changed or deleted.
CREATE TABLE IF NOT EXISTS "book_supplies" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"unit" text DEFAULT 'each' NOT NULL,
	"reorder_at" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "book_supplies_name_idx" ON "book_supplies" (lower("name"));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "book_supply_moves" (
	"id" serial PRIMARY KEY NOT NULL,
	"supply_id" integer NOT NULL,
	"kind" text NOT NULL,
	"qty" integer NOT NULL,
	"reason" text,
	"order_id" integer,
	"override" boolean DEFAULT false NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "book_supply_moves_supply_idx" ON "book_supply_moves" ("supply_id");
