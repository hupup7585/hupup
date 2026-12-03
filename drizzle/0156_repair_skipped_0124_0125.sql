-- Repair (Main, Dec 3, 2026): 0124_lookup_indexes and 0125_error_log were dated earlier than migrations already applied
-- on production (Books 0126-0133 went live first), so the migrator skipped them; error_log was missing (the error log
-- clean-up job failed). The same statements again, all IF NOT EXISTS, dated after every other migration.
-- O-18 (deep check, Dec 2, 2026): indexes for common lookups. Additive only (works with the code before it).
CREATE INDEX IF NOT EXISTS "orders_customer_idx" ON "orders" ("customer_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_pickup_date_idx" ON "orders" ("pickup_date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "book_entries_ref_idx" ON "book_entries" ("ref");
--> statement-breakpoint
-- The database itself refuses the same Sola payment booked twice as automatic income on one order. Made only when no
-- such double is there already (a double on the live books is never changed or deleted: the index then waits, and the
-- next migration run tries again).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "book_entries" WHERE "source" = 'auto' AND "kind" = 'income' AND "ref" IS NOT NULL
    GROUP BY "order_id", "ref" HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS "book_entries_auto_payment_once" ON "book_entries" ("order_id", "ref") WHERE "source" = 'auto' AND "kind" = 'income' AND "ref" IS NOT NULL;
  ELSE
    RAISE NOTICE 'book_entries_auto_payment_once not made: a payment is booked twice already (see Books)';
  END IF;
END $$;
--> statement-breakpoint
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
