-- Books deep check B-33 (Dec 3, 2026): cash and checks taken to the bank together, as one bank deposit. The entries
-- themselves are never changed; each entry is in one deposit at most.
CREATE TABLE IF NOT EXISTS "book_deposits" (
  "id" serial PRIMARY KEY,
  "deposit_date" date NOT NULL,
  "total_cents" integer NOT NULL,
  "notes" text,
  "created_by" integer,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "book_deposit_items" (
  "id" serial PRIMARY KEY,
  "deposit_id" integer NOT NULL REFERENCES "book_deposits"("id"),
  "entry_id" integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "book_deposit_items_entry_idx" ON "book_deposit_items" ("entry_id");
