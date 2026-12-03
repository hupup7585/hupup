-- Books Spec (Dec 3, 2026), 4.3: completed bank and card statement reconciliations, kept for good with a snapshot of
-- their lines. Reopening needs the Owner and a reason; the snapshot stays.
CREATE TABLE IF NOT EXISTS "book_reconciliations" (
	"id" serial PRIMARY KEY NOT NULL,
	"account" text DEFAULT 'bank' NOT NULL,
	"period_from" date NOT NULL,
	"statement_date" date NOT NULL,
	"beginning_cents" integer NOT NULL,
	"ending_cents" integer NOT NULL,
	"lines_cents" integer NOT NULL,
	"difference_cents" integer NOT NULL,
	"adjustment_cents" integer DEFAULT 0 NOT NULL,
	"adjustment_note" text,
	"snapshot" jsonb NOT NULL,
	"statement_file_id" integer,
	"status" text DEFAULT 'completed' NOT NULL,
	"completed_by" integer,
	"completed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reopened_by" integer,
	"reopened_at" timestamp with time zone,
	"reopen_reason" text
);
