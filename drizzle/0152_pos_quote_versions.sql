-- New plan WF-4.4-7 / WF-4.4-8 (Website-First, Dec 3, 2026): Save as Quote on New Booking. Each save of a quote is one
-- version row: what staff typed on New Booking (date, items, customer, address) and the Books quote made from it. The
-- first version's row id is the quote's number for its later versions (quote_id). No stock is held by a quote. Used
-- only while the Owner's switch posQuotesOn (app_settings, default Off) is on. No data changed.
CREATE TABLE IF NOT EXISTS "pos_quote_versions" (
  "id" serial PRIMARY KEY,
  "quote_id" integer,
  "version" integer NOT NULL,
  "book_invoice_id" integer REFERENCES "book_invoices"("id"),
  "event_date" date NOT NULL,
  "customer_name" text NOT NULL,
  "customer_phone" text,
  "form" jsonb NOT NULL,
  "total_cents" integer,
  "created_by" integer,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "pos_quote_versions_version" CHECK ("version" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pos_quote_versions_quote_version_idx" ON "pos_quote_versions" ("quote_id", "version");
