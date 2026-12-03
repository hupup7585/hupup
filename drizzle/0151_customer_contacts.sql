-- New plan WF-4.2-3 / WF-4.2-4 (Website-First p.5, Dec 3, 2026): more contacts for a customer (other phones, emails,
-- addresses, and people allowed to act for them) and the customer's type from a list the Owner keeps. Used only while
-- the Owner's switch customerContactsOn (app_settings, default Off) is on. A removed contact is kept (removed_at). The
-- new column is empty; no data changed.
CREATE TABLE IF NOT EXISTS "customer_contacts" (
  "id" serial PRIMARY KEY,
  "customer_id" integer NOT NULL REFERENCES "customers"("id"),
  "kind" text NOT NULL,
  "value" text NOT NULL,
  "label" text,
  "created_by" integer,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "removed_at" timestamp with time zone,
  "removed_by" integer,
  CONSTRAINT "customer_contacts_kind" CHECK ("kind" IN ('phone', 'email', 'address', 'person'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_contacts_customer_idx" ON "customer_contacts" ("customer_id");
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "customer_type" text;
