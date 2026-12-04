-- New plan, Abraham's list of Dec 3, 2026 2:52 PM ET (Admin, items A195 A198 A216 A222 CR-4-6 CR-5.4-1): one row of
-- staff-only extras per Catalog item (tags, own fields, sale item flag, staff photo link, weight, youngest age, setup
-- steps, inside notes, inspection checklist). New empty table, nothing else changed. Read only while each switch is on.
CREATE TABLE IF NOT EXISTS "item_extras" (
  "product_id" integer PRIMARY KEY NOT NULL,
  "tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "sales_only" boolean DEFAULT false NOT NULL,
  "staff_photo_url" text,
  "weight_lbs" integer,
  "min_age" integer,
  "setup_steps" text,
  "inside_notes" text,
  "inspection" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
