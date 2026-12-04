-- Payments: Abraham's approved list of 26 missing items (Dec 3, 2026, 2:52 PM ET). Each is used only while its Admin
-- switch is on (app_settings; every one Off by default). Only adds columns and tables; starts empty; no data changed.
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "payment_policy_id" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "po_number" text;
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "deposit_cents" integer;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "security_deposits" (
  "id" serial PRIMARY KEY NOT NULL,
  "order_id" integer NOT NULL REFERENCES "orders"("id"),
  "amount_cents" integer NOT NULL,
  "method" text NOT NULL,
  "status" text NOT NULL DEFAULT 'held',
  "kept_cents" integer NOT NULL DEFAULT 0,
  "note" text,
  "created_by" integer,
  "decided_by" integer,
  "decided_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "security_deposits_order_idx" ON "security_deposits" ("order_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "gift_cards" (
  "id" serial PRIMARY KEY NOT NULL,
  "code" text NOT NULL UNIQUE,
  "initial_cents" integer NOT NULL,
  "balance_cents" integer NOT NULL,
  "customer_id" integer,
  "sold_on_order_id" integer,
  "status" text NOT NULL DEFAULT 'active',
  "note" text,
  "issued_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "gift_card_uses" (
  "id" serial PRIMARY KEY NOT NULL,
  "gift_card_id" integer NOT NULL REFERENCES "gift_cards"("id"),
  "order_id" integer,
  "cents" integer NOT NULL,
  "note" text,
  "by_user" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "loyalty_entries" (
  "id" serial PRIMARY KEY NOT NULL,
  "customer_id" integer NOT NULL,
  "points" integer NOT NULL,
  "order_id" integer,
  "note" text,
  "by_user" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "loyalty_entries_customer_idx" ON "loyalty_entries" ("customer_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "post_event_charges" (
  "id" serial PRIMARY KEY NOT NULL,
  "order_id" integer NOT NULL REFERENCES "orders"("id"),
  "kind" text NOT NULL,
  "item" text,
  "amount_cents" integer NOT NULL,
  "note" text,
  "status" text NOT NULL DEFAULT 'proposed',
  "proposed_by" integer,
  "decided_by" integer,
  "decided_at" timestamp with time zone,
  "service_id" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "post_event_charges_order_idx" ON "post_event_charges" ("order_id");
