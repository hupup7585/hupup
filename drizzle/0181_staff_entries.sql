-- New plan, Abraham's list of Dec 3, 2026 2:52 PM ET (Admin group D, staff): shift offers and trades, time-off
-- requests, training and safety records, post-event surveys and event reports, one row each. New empty table, nothing else
-- changed. Read only while each Admin switch is on (all Off).
CREATE TABLE IF NOT EXISTS "staff_entries" (
  "id" serial PRIMARY KEY NOT NULL,
  "kind" text NOT NULL,
  "user_id" integer,
  "order_id" integer,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "status" text DEFAULT 'open' NOT NULL,
  "decided_by" integer,
  "decided_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_entries_kind_idx" ON "staff_entries" ("kind", "status", "created_at");
