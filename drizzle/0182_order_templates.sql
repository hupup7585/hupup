-- New plan, Abraham's list of Dec 3, 2026 2:52 PM ET (Admin A294): order templates, a named set of items staff can load
-- on New Booking. New empty table, nothing else changed. Read only while the Admin switch orderTemplatesOn is on (Off).
-- A template is taken off the list by setting removed_at, never deleted.
CREATE TABLE IF NOT EXISTS "order_templates" (
  "id" serial PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "items" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "notes" text,
  "created_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "removed_at" timestamp with time zone
);
