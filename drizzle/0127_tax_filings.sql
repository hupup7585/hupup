-- Books deep check B-31 (Dec 3, 2026): which sales tax return a "Sales tax" payment is for, and a record of each
-- return filed (date, confirmation number, amount paid, who). Records only; nothing is ever paid from here.
ALTER TABLE "book_entries" ADD COLUMN IF NOT EXISTS "tax_period" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "book_tax_filings" (
  "id" serial PRIMARY KEY,
  "period_label" text NOT NULL,
  "period_from" date NOT NULL,
  "period_to" date NOT NULL,
  "filed_on" date NOT NULL,
  "confirmation" text,
  "amount_cents" integer NOT NULL DEFAULT 0,
  "entry_id" integer,
  "filed_by" integer,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "book_tax_filings_period_idx" ON "book_tax_filings" ("period_label");
