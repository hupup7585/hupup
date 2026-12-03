-- Books Spec (Dec 3, 2026), rule 4: a refund prepared by someone other than the Owner waits here until the Owner
-- approves that exact refund. Each request is used once.
CREATE TABLE IF NOT EXISTS "refund_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL REFERENCES "orders"("id"),
	"payment_key" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"reason" text NOT NULL,
	"balance_mode" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by" integer,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" integer,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"refund_id" integer,
	"error" text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "refund_requests_status_idx" ON "refund_requests" ("status");
