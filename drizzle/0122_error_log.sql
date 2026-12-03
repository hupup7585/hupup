-- O-21 (deep check, Dec 2, 2026): problems the code hit (a job that failed, a payment not booked), kept 60 days so the
-- Owner can read them in System status. Additive only.
CREATE TABLE IF NOT EXISTS "error_log" (
  "id" serial PRIMARY KEY,
  "at" timestamp with time zone NOT NULL DEFAULT now(),
  "where_" text NOT NULL,
  "message" text NOT NULL,
  "order_id" integer
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "error_log_at_idx" ON "error_log" ("at");
