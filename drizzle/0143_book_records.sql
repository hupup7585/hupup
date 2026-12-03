-- Books Spec (Dec 3, 2026) P2-22, P2-45, P2-57 to P2-60: one register for collection notes, staff reimbursement
-- requests, insurance policies and claims, permits, inspections, certifications, vehicle registrations and
-- certificates. Kept for good: a record is closed, never deleted. Nothing here pays, renews, buys or claims anything.
CREATE TABLE IF NOT EXISTS "book_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"order_id" integer,
	"customer_id" integer,
	"amount_cents" integer,
	"starts_on" date,
	"ends_on" date,
	"follow_up_on" date,
	"status" text DEFAULT 'open' NOT NULL,
	"file_id" integer,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" integer,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "book_records_kind_idx" ON "book_records" ("kind", "status");
