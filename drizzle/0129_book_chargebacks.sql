-- Books deep check B-34 (Dec 3, 2026): card chargebacks (disputes) in the books, Sola and Stripe. A lost one is booked
-- once as money out (a "Chargeback" refund entry, and its fee); a won one books nothing.
CREATE TABLE IF NOT EXISTS "book_chargebacks" (
  "id" serial PRIMARY KEY,
  "provider" text NOT NULL,
  "order_id" integer,
  "amount_cents" integer NOT NULL,
  "fee_cents" integer NOT NULL DEFAULT 0,
  "dispute_date" date NOT NULL,
  "reason" text,
  "status" text NOT NULL DEFAULT 'open',
  "stripe_dispute_id" text,
  "booked_at" timestamp with time zone,
  "created_by" integer,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "book_chargebacks_stripe_idx" ON "book_chargebacks" ("stripe_dispute_id");
